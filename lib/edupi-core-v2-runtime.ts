import crypto from "node:crypto";
import { callCoreAutonomyRpc } from "./edupi-core-autonomy";
import { runCoreProcess } from "./edupi-core-process-client";
import {
  readEduPiEducationSnapshot,
  resolveEduPiBridgeRoots,
  type EduPiBridgeRoots,
} from "./edupi-core-snapshot";
import {
  DESKTOP_ANTICIPATORY_SCENARIOS,
  extractDesktopAnticipatoryEventsFromWorkspace,
  readDesktopAnticipatoryPrefs,
  runDesktopAnticipatoryExecution,
  type DesktopAnticipatoryDeliveryReceipt,
  type DesktopAnticipatoryEvent,
  type DesktopAnticipatoryPrefs,
  type DesktopAnticipatoryScheduledItem,
  type DesktopCoreSyncStatus,
  type DesktopWorkspaceContextSummary,
} from "./edupi-core-v2";

export interface DesktopCoreV2EducationContext {
  connected: boolean;
  roots: EduPiBridgeRoots | null;
  dataRoot: string | null;
  events: DesktopAnticipatoryEvent[];
  workspaceSummary: DesktopWorkspaceContextSummary;
}

export async function collectDesktopCoreV2EducationContext(options?: {
  signal?: AbortSignal;
}): Promise<DesktopCoreV2EducationContext> {
  try {
    const roots = resolveEduPiBridgeRoots();
    const snapshot = await readEduPiEducationSnapshot({ roots, signal: options?.signal });
    const extracted = extractDesktopAnticipatoryEventsFromWorkspace(snapshot.workspace, {
      workspacePath: snapshot.dataRoot.root,
      snapshotPayload: snapshot.payload,
    });
    return {
      connected: true,
      roots,
      dataRoot: snapshot.dataRoot.root,
      events: extracted.events,
      workspaceSummary: extracted.summary,
    };
  } catch {
    return {
      connected: false,
      roots: null,
      dataRoot: null,
      events: [],
      workspaceSummary: {
        calendar_count: 0,
        task_count: 0,
        student_count: 0,
        material_count: 0,
        class_names: [],
        material_titles: [],
      },
    };
  }
}

export async function syncDesktopAnticipatoryWithCoreL5(params: {
  prefs: DesktopAnticipatoryPrefs;
  scheduled: DesktopAnticipatoryScheduledItem[];
  executed?: DesktopAnticipatoryDeliveryReceipt[];
  signal?: AbortSignal;
}): Promise<DesktopCoreSyncStatus> {
  const pausedScenarios = DESKTOP_ANTICIPATORY_SCENARIOS
    .filter((sc) => !params.prefs.enabled || params.prefs.scenario_switches[sc.id] === false)
    .map((sc) => sc.id);

  const heldTopics: string[] = [];
  let workspaceSize: number | undefined;
  let ranCycle = false;

  try {
    const observations: Array<Record<string, unknown>> = [];

    if (params.prefs.enabled) {
      for (const item of params.scheduled.slice(0, 10)) {
        observations.push({
          domain: "teaching_preparation",
          topic_key: `core_v2_anticipatory:${item.scenario_id}`,
          title: `${item.title}（提前 ${item.days_until} 天备稿）`.slice(0, 200),
          summary: `${item.scenario_title} · 截止 ${item.due_date}，已在 Core v2 配额内待预生成（仅本地待审）`,
          urgency: item.days_until <= 1 ? 0.9 : item.days_until <= 3 ? 0.8 : 0.72,
          evidence_quality: 0.9,
          evidence_ids: [item.event_key.slice(0, 150)],
        });
      }
    }

    for (const receipt of (params.executed || []).slice(0, 10)) {
      observations.push({
        domain: "teaching_preparation",
        topic_key: `core_v2_anticipatory:${receipt.scenario_id}`,
        title: `已生成待审成品：${receipt.title}`.slice(0, 200),
        summary: receipt.relative_path
          ? `已落地并读回校验 ${receipt.relative_path}（${receipt.size_bytes}B），待教师审阅（绝不外发）`
          : `已向 Core 派发备课任务 ${receipt.task_id || receipt.event_key}`,
        urgency: 0.78,
        evidence_quality: 0.95,
        evidence_ids: [(receipt.artifact_id || receipt.event_key).slice(0, 150)],
      });
    }

    if (observations.length > 0) {
      const cycleResult = await callCoreAutonomyRpc<{ metrics?: { workspace_size?: number } }>(
        "l5_workspace_cycle",
        { observations, include_web_intel: false },
        { signal: params.signal },
      );
      ranCycle = true;
      if (typeof cycleResult?.metrics?.workspace_size === "number") {
        workspaceSize = cycleResult.metrics.workspace_size;
      }
    }

    for (const scenarioId of pausedScenarios) {
      const topicKey = `core_v2_anticipatory:${scenarioId}`;
      await callCoreAutonomyRpc(
        "l5_workspace_feedback",
        {
          domain: "teaching_preparation",
          topic_key: topicKey,
          decision: "hold",
          note: params.prefs.enabled
            ? `teacher_paused_scenario:${scenarioId}`
            : "teacher_paused_all_anticipatory_prebuild",
        },
        { signal: params.signal },
      );
      heldTopics.push(topicKey);
    }

    const mode: DesktopCoreSyncStatus["mode"] =
      ranCycle && heldTopics.length > 0
        ? "l5_mixed"
        : ranCycle
          ? "l5_cycle"
          : heldTopics.length > 0
            ? "l5_hold"
            : "l5_cycle";

    return {
      synced: true,
      mode,
      ...(workspaceSize !== undefined ? { workspace_size: workspaceSize } : {}),
      ...(heldTopics.length > 0 ? { held_topics: heldTopics } : {}),
    };
  } catch (error) {
    return {
      synced: false,
      mode: "offline",
      error: error instanceof Error ? error.message : "Core L5 暂不可达",
    };
  }
}

async function registerArtifactWithCore(
  roots: EduPiBridgeRoots,
  input: { filePath: string; sessionId: string; taskId?: string | null },
): Promise<{ artifact_id?: string; relative_path?: string } | null> {
  const response = await runCoreProcess<{
    ok?: boolean;
    artifact?: { artifact_id?: string; relative_path?: string };
  }>({
    ...roots,
    timeoutMs: 8000,
    request: {
      protocol: "edupi-desktop-bridge",
      protocol_version: 1,
      producer: "edupi-desktop",
      request_id: crypto.randomUUID(),
      operation: "generated-artifacts",
      action: "register",
      file_path: input.filePath,
      session_id: input.sessionId,
      ...(input.taskId ? { task_id: input.taskId } : {}),
    },
  });
  if (!response?.ok) {
    throw new Error("Core 产物登记失败");
  }
  return response.artifact || null;
}

export async function executeDesktopCoreV2Prebuild(options?: {
  eventKey?: string;
  nowIso?: string;
  signal?: AbortSignal;
}) {
  const context = await collectDesktopCoreV2EducationContext({ signal: options?.signal });
  if (!context.connected || !context.roots || !context.dataRoot) {
    return {
      ok: false as const,
      error: "Core 教育工作区暂未连接，无法执行提前备好",
      context,
      executed: [] as DesktopAnticipatoryDeliveryReceipt[],
      skipped_reason: "core_offline" as string | null,
      core_sync: { synced: false, mode: "offline" as const },
    };
  }

  const roots = context.roots;
  const runResult = await runDesktopAnticipatoryExecution({
    dataRoot: context.dataRoot,
    events: context.events,
    workspaceSummary: context.workspaceSummary,
    eventKey: options?.eventKey,
    nowIso: options?.nowIso,
    startCoreTaskPrep: async (taskId) => {
      const { startPreparation } = await import("./edupi-preparation-runtime");
      return startPreparation({ taskId });
    },
    registerArtifact: (input) => registerArtifactWithCore(roots, input),
  });

  const coreSync = await syncDesktopAnticipatoryWithCoreL5({
    prefs: runResult.plan.prefs,
    scheduled: runResult.plan.scheduled,
    executed: runResult.executed,
    signal: options?.signal,
  });

  return {
    ok: true as const,
    context,
    executed: runResult.executed,
    skipped_reason: runResult.skipped_reason,
    plan: runResult.plan,
    ledger: runResult.ledger,
    core_sync: coreSync,
  };
}

/**
 * Background runtime hook invoked alongside Desktop preparation startup/resume.
 * Honors master switch, per-scenario switches, and daily budget circuit breaker.
 */
export async function ensureDesktopAnticipatoryPrebuild(): Promise<{
  ok: boolean;
  executedCount: number;
  skippedReason: string | null;
}> {
  const prefs = readDesktopAnticipatoryPrefs();
  if (!prefs.enabled) {
    return { ok: true, executedCount: 0, skippedReason: "anticipatory_disabled" };
  }
  try {
    const result = await executeDesktopCoreV2Prebuild();
    return {
      ok: result.ok,
      executedCount: result.executed.length,
      skippedReason: result.skipped_reason,
    };
  } catch {
    return { ok: false, executedCount: 0, skippedReason: "runtime_unavailable" };
  }
}
