import crypto from "node:crypto";
import path from "node:path";
import { createEduPiCloudClient, EduPiCloudError } from "./edupi-cloud-client";
import { stateScopeKey } from "./edupi-cloud-request-scope";
import { callCoreAutonomyRpc } from "./edupi-core-autonomy";
import { workspaceResourcesRequest } from "./edupi-generated-artifacts";
import { runCoreProcess } from "./edupi-core-process-client";
import { readEduPiProactivityActivation } from "./edupi-proactivity-config";
import { g1ScopeForActivation } from "./edupi-runtime-supervisor";
import {
  readEduPiEducationSnapshot,
  readEduPiKernelProjection,
  resolveEduPiBridgeRoots,
  type EduPiBridgeRoots,
} from "./edupi-core-snapshot";
import type { EducationContract } from "./edupi-education-contract";
import {
  DESKTOP_ANTICIPATORY_SCENARIOS,
  extractDesktopAnticipatoryEventsFromWorkspace,
  readDesktopAnticipatoryLedger,
  readDesktopAnticipatoryPrefs,
  reconcileDesktopAnticipatoryLedger,
  runDesktopAnticipatoryExecution,
  type CoreAgentComputerJobSummary,
  type CoreGeneratedArtifactSummary,
  type DesktopAnticipatoryDeliveryReceipt,
  type DesktopAnticipatoryEvent,
  type DesktopAnticipatoryLedger,
  type DesktopAnticipatoryPendingDispatch,
  type DesktopAnticipatoryPrefs,
  type DesktopAnticipatoryScheduledItem,
  type DesktopAnticipatoryTeachingScope,
  type DesktopCoreSyncStatus,
  type DesktopWorkspaceContextSummary,
} from "./edupi-core-v2";

function readAuthorizedTeachingScope(dataRoot: string): DesktopAnticipatoryTeachingScope | null {
  const scope = g1ScopeForActivation(readEduPiProactivityActivation({ dataRoot }));
  return scope ? { classId: scope.classId, subject: scope.subject, grantId: scope.grantId } : null;
}

function sameTeachingScope(
  a: DesktopAnticipatoryTeachingScope | null | undefined,
  b: DesktopAnticipatoryTeachingScope | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.classId === b.classId
    && a.subject === b.subject
    && (a.grantId ?? null) === (b.grantId ?? null);
}

export interface DesktopCoreV2EducationContext {
  connected: boolean;
  roots: EduPiBridgeRoots | null;
  dataRoot: string | null;
  contract: EducationContract | null;
  events: DesktopAnticipatoryEvent[];
  workspaceSummary: DesktopWorkspaceContextSummary;
}

async function listCoreArtifacts(roots: EduPiBridgeRoots): Promise<CoreGeneratedArtifactSummary[] | null> {
  try {
    const response = await runCoreProcess<{
      ok?: boolean;
      artifacts?: CoreGeneratedArtifactSummary[];
    }>({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "generated-artifacts",
        action: "list",
      },
    });
    return response?.ok && Array.isArray(response.artifacts) ? response.artifacts : null;
  } catch {
    return null;
  }
}

async function listCoreAgentComputerJobs(roots: EduPiBridgeRoots): Promise<CoreAgentComputerJobSummary[]> {
  try {
    const response = await runCoreProcess<{
      ok?: boolean;
      projection?: { jobs?: CoreAgentComputerJobSummary[] };
    }>({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "agent-computer",
      },
    });
    return response?.ok && Array.isArray(response.projection?.jobs) ? response.projection.jobs : [];
  } catch {
    return [];
  }
}

async function enqueueCoreAgentComputerJob(
  roots: EduPiBridgeRoots,
  input: {
    idempotencyKey: string;
    title: string;
    jobType: "document" | "ppt";
    instructions: string;
    sourceRefs: string[];
    outputKinds: string[];
  },
): Promise<{ job_id: string; status: string } | null> {
  const response = await runCoreProcess<{
    ok?: boolean;
    job?: { job_id?: string; status?: string };
  }>({
    ...roots,
    timeoutMs: 8000,
    request: {
      protocol: "edupi-desktop-bridge",
      protocol_version: 1,
      producer: "edupi-desktop",
      request_id: crypto.randomUUID(),
      operation: "agent-computer",
      action: "enqueue",
      input,
    },
  });
  if (!response?.ok || !response.job?.job_id) {
    throw new Error("Core 后台内容生成队列入队失败");
  }
  // Kick the real background Pi Agent job pump when running in Desktop server mode.
  if (process.env.EDUPI_CORE_V2_DISABLE_JOB_PUMP !== "1") {
    void import("./edupi-background-jobs")
      .then((mod) => mod.pumpBackgroundJobs())
      .catch(() => {});
  }
  return {
    job_id: response.job.job_id,
    status: response.job.status || "queued",
  };
}

async function bindCoreArtifactToTask(
  roots: EduPiBridgeRoots,
  input: { relativePath: string; taskId: string; sessionId: string },
): Promise<CoreGeneratedArtifactSummary | null> {
  const response = await runCoreProcess<{
    ok?: boolean;
    artifact?: CoreGeneratedArtifactSummary;
  }>({
    ...roots,
    timeoutMs: 5000,
    request: {
      protocol: "edupi-desktop-bridge",
      protocol_version: 1,
      producer: "edupi-desktop",
      request_id: crypto.randomUUID(),
      operation: "generated-artifacts",
      action: "register",
      file_path: path.resolve(roots.dataRoot.root, input.relativePath),
      session_id: input.sessionId,
      task_id: input.taskId,
    },
  });
  return response?.ok && response.artifact ? response.artifact : null;
}

export async function collectDesktopCoreV2EducationContext(options?: {
  signal?: AbortSignal;
  authorizedScope?: DesktopAnticipatoryTeachingScope | null;
}): Promise<DesktopCoreV2EducationContext> {
  try {
    const roots = resolveEduPiBridgeRoots();
    const [snapshot, resources] = await Promise.all([
      readEduPiEducationSnapshot({ roots, signal: options?.signal }),
      workspaceResourcesRequest().catch(() => null),
    ]);
    const extracted = extractDesktopAnticipatoryEventsFromWorkspace(snapshot.workspace, {
      workspacePath: snapshot.dataRoot.root,
      snapshotPayload: snapshot.payload,
      authorizedScope: options?.authorizedScope ?? null,
      teacherMaterials: resources?.teacherMaterials ?? null,
    });
    // Fetch jobs before artifacts so any job observed as completed cannot race with an earlier
    // artifact listing, and supply refreshArtifacts for post-completion confirmation.
    const [agentJobs, kernel] = await Promise.all([
      listCoreAgentComputerJobs(roots),
      readEduPiKernelProjection({ roots, signal: options?.signal }).catch(() => null),
    ]);
    const artifacts = await listCoreArtifacts(roots);
    await reconcileDesktopAnticipatoryLedger({
      contract: extracted.contract,
      agentJobs,
      artifacts,
      refreshArtifacts: () => listCoreArtifacts(roots),
      kernelRuns: kernel?.projection.runs ?? [],
      dataRoot: snapshot.dataRoot.root,
      bindArtifactToTask: (input) => bindCoreArtifactToTask(roots, input),
    });

    return {
      connected: true,
      roots,
      dataRoot: snapshot.dataRoot.root,
      contract: extracted.contract,
      events: extracted.events,
      workspaceSummary: extracted.summary,
    };
  } catch {
    return {
      connected: false,
      roots: null,
      dataRoot: null,
      contract: null,
      events: [],
      workspaceSummary: {
        calendar_count: 0,
        task_count: 0,
        student_count: 0,
        material_count: 0,
        class_names: [],
        material_titles: [],
        material_ids: [],
      },
    };
  }
}

export async function syncDesktopAnticipatoryWithCoreL5(params: {
  prefs: DesktopAnticipatoryPrefs;
  scheduled: DesktopAnticipatoryScheduledItem[];
  dispatched?: DesktopAnticipatoryPendingDispatch[];
  completed?: DesktopAnticipatoryDeliveryReceipt[];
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
          summary: `${item.scenario_title} · 截止 ${item.due_date}，已在 Core v2 配额内待生成（仅本地待审）`,
          urgency: item.days_until <= 1 ? 0.9 : item.days_until <= 3 ? 0.8 : 0.72,
          evidence_quality: 0.9,
          evidence_ids: [item.event_key.slice(0, 150)],
        });
      }
    }

    for (const pending of (params.dispatched || []).slice(0, 10)) {
      observations.push({
        domain: "teaching_preparation",
        topic_key: `core_v2_anticipatory:${pending.scenario_id}`,
        title: `已入队后台生成：${pending.title}`.slice(0, 200),
        summary: pending.job_id
          ? `已加入 Core 后台内容生成队列（${pending.job_id}），完成后核验产物再提示审阅（绝不外发）`
          : `已向 Core 派发备课任务（${pending.task_id || pending.event_key}），等待真实产物校验`,
        urgency: 0.74,
        evidence_quality: 0.92,
        evidence_ids: [(pending.job_id || pending.task_id || pending.event_key).slice(0, 150)],
      });
    }

    for (const receipt of (params.completed || []).slice(0, 10)) {
      observations.push({
        domain: "teaching_preparation",
        topic_key: `core_v2_anticipatory:${receipt.scenario_id}`,
        title: `已核验待审成品：${receipt.title}`.slice(0, 200),
        summary: `已核验产物 ${receipt.relative_path}（${receipt.size_bytes}B），待教师审阅（绝不外发）`,
        urgency: 0.8,
        evidence_quality: 0.96,
        evidence_ids: [receipt.artifact_id.slice(0, 150)],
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

export async function executeDesktopCoreV2Prebuild(options?: {
  eventKey?: string;
  nowIso?: string;
  signal?: AbortSignal;
  authorizedScope?: DesktopAnticipatoryTeachingScope | null;
  requireAuthorizedScope?: boolean;
}) {
  const client = createEduPiCloudClient();
  const selected = await client.state();
  if (selected.mode === "cloud") {
    throw new EduPiCloudError("unsupported_cloud_operation", "云端工作区暂不支持本地 Core v2 提前备好执行。", 409);
  }
  const ensureSameLocalScope = async () => {
    const current = await client.state();
    if (current.mode === "cloud" || stateScopeKey(current) !== stateScopeKey(selected)) {
      throw new EduPiCloudError("scope_changed", "工作区已切换，已取消本地提前备好派发。", 409);
    }
  };

  let effectiveScope: DesktopAnticipatoryTeachingScope | null = options?.authorizedScope ?? null;
  if (options?.requireAuthorizedScope || effectiveScope) {
    let preflightDataRoot: string | null = null;
    try {
      preflightDataRoot = resolveEduPiBridgeRoots().dataRoot.root;
    } catch {
      preflightDataRoot = null;
    }
    if (preflightDataRoot) {
      const liveScope = readAuthorizedTeachingScope(preflightDataRoot);
      if (!liveScope) {
        return {
          ok: true as const,
          context: {
            connected: false,
            roots: null,
            dataRoot: preflightDataRoot,
            contract: null,
            events: [] as DesktopAnticipatoryEvent[],
            workspaceSummary: {
              calendar_count: 0,
              task_count: 0,
              student_count: 0,
              material_count: 0,
              class_names: [],
              material_titles: [],
              material_ids: [],
            },
          },
          dispatched: [] as DesktopAnticipatoryPendingDispatch[],
          completed: [] as DesktopAnticipatoryDeliveryReceipt[],
          skipped_reason: "activation_pending" as string | null,
          core_sync: { synced: false, mode: "offline" as const },
        };
      }
      if (effectiveScope && !sameTeachingScope(liveScope, effectiveScope)) {
        return {
          ok: true as const,
          context: {
            connected: false,
            roots: null,
            dataRoot: preflightDataRoot,
            contract: null,
            events: [] as DesktopAnticipatoryEvent[],
            workspaceSummary: {
              calendar_count: 0,
              task_count: 0,
              student_count: 0,
              material_count: 0,
              class_names: [],
              material_titles: [],
              material_ids: [],
            },
          },
          dispatched: [] as DesktopAnticipatoryPendingDispatch[],
          completed: [] as DesktopAnticipatoryDeliveryReceipt[],
          skipped_reason: "scope_changed" as string | null,
          core_sync: { synced: false, mode: "offline" as const },
        };
      }
      effectiveScope = liveScope;
    }
  }

  const context = await collectDesktopCoreV2EducationContext({
    signal: options?.signal,
    authorizedScope: effectiveScope,
  });
  if (!context.connected || !context.roots || !context.dataRoot) {
    return {
      ok: false as const,
      error: "Core 教育工作区暂未连接，无法执行提前备好",
      context,
      dispatched: [] as DesktopAnticipatoryPendingDispatch[],
      completed: [] as DesktopAnticipatoryDeliveryReceipt[],
      skipped_reason: "core_offline" as string | null,
      core_sync: { synced: false, mode: "offline" as const },
    };
  }

  const roots = context.roots;
  const ensureSameAuthorizedScope = () => {
    if (!options?.requireAuthorizedScope && !effectiveScope) return;
    const liveScope = readAuthorizedTeachingScope(roots.dataRoot.root);
    if (!liveScope || (effectiveScope && !sameTeachingScope(liveScope, effectiveScope))) {
      throw new EduPiCloudError("scope_changed", "自动运行授权范围已改变，已取消本次提前备好派发。", 409);
    }
  };

  await ensureSameLocalScope();
  ensureSameAuthorizedScope();
  const runResult = await runDesktopAnticipatoryExecution({
    events: context.events,
    workspaceSummary: context.workspaceSummary,
    eventKey: options?.eventKey,
    nowIso: options?.nowIso,
    dataRoot: context.dataRoot,
    authorizedScope: effectiveScope,
    startCoreTaskPrep: async (taskId) => {
      await ensureSameLocalScope();
      ensureSameAuthorizedScope();
      const { startPreparation } = await import("./edupi-preparation-runtime");
      return startPreparation({ taskId });
    },
    enqueueAgentComputerJob: async (input) => {
      await ensureSameLocalScope();
      ensureSameAuthorizedScope();
      return enqueueCoreAgentComputerJob(roots, input);
    },
    lookupVerifiedTaskArtifact: async (taskId) => {
      const artifacts = await listCoreArtifacts(roots);
      return (artifacts || []).find((art) => art.task_id === taskId && art.available !== false && art.size_bytes > 0) || null;
    },
  });

  const coreSync = await syncDesktopAnticipatoryWithCoreL5({
    prefs: runResult.plan.prefs,
    scheduled: runResult.plan.scheduled,
    dispatched: runResult.dispatched,
    completed: runResult.completed,
    signal: options?.signal,
  });

  return {
    ok: runResult.ok,
    ...(runResult.ok ? {} : { error: "提前备好任务派发失败，已回滚本次配额" }),
    context,
    dispatched: runResult.dispatched,
    completed: runResult.completed,
    skipped_reason: runResult.skipped_reason,
    plan: runResult.plan,
    ledger: runResult.ledger,
    core_sync: coreSync,
  };
}

/**
 * Reconciles already-dispatched `pending_dispatches` against live Core workCases,
 * agent-computer jobs, kernel preflight runs, and registered artifacts, and binds
 * completed task-originated artifacts back to their `task_id`. Independent of the
 * master/scenario switches that prevent new generation.
 */
export async function reconcilePendingDesktopCoreV2Dispatches(options?: {
  roots?: EduPiBridgeRoots;
  contract?: (Pick<EducationContract, "workCases"> & Partial<Pick<EducationContract, "tasks">>) | null;
  artifacts?: CoreGeneratedArtifactSummary[] | null;
  signal?: AbortSignal;
}): Promise<{
  reconciled: boolean;
  promotedCount: number;
  releasedCount: number;
  remainingPendingCount: number;
  ledger: DesktopAnticipatoryLedger;
}> {
  const roots = options?.roots ?? resolveEduPiBridgeRoots();
  const dataRoot = roots.dataRoot.root;
  const initialLedger = readDesktopAnticipatoryLedger(undefined, dataRoot);
  if (initialLedger.pending_dispatches.length === 0) {
    return {
      reconciled: false,
      promotedCount: 0,
      releasedCount: 0,
      remainingPendingCount: 0,
      ledger: initialLedger,
    };
  }
  // Fetch jobs before any fresh artifact listing so completed jobs never race with an older listing.
  const [snapshotContract, agentJobs, kernel] = await Promise.all([
    options?.contract !== undefined
      ? Promise.resolve(options.contract)
      : readEduPiEducationSnapshot({ roots, signal: options?.signal })
        .then((snap) => extractDesktopAnticipatoryEventsFromWorkspace(snap.workspace, {
          workspacePath: snap.dataRoot.root,
          snapshotPayload: snap.payload,
        }).contract)
        .catch(() => null),
    listCoreAgentComputerJobs(roots),
    readEduPiKernelProjection({ roots, signal: options?.signal }).catch(() => null),
  ]);
  const artifacts = options?.artifacts !== undefined
    ? options.artifacts
    : await listCoreArtifacts(roots);
  const rec = await reconcileDesktopAnticipatoryLedger({
    contract: snapshotContract,
    agentJobs,
    artifacts,
    refreshArtifacts: () => listCoreArtifacts(roots),
    kernelRuns: kernel?.projection.runs ?? [],
    dataRoot,
    bindArtifactToTask: (input) => bindCoreArtifactToTask(roots, input),
  });
  return {
    reconciled: true,
    promotedCount: rec.promoted.length,
    releasedCount: rec.released.length,
    remainingPendingCount: rec.ledger.pending_dispatches.length,
    ledger: rec.ledger,
  };
}

/**
 * Background runtime hook invoked alongside Desktop preparation startup/resume and
 * recurring open-app scans. Reconciles already-dispatched work even when new generation
 * is paused, while strictly scoping any new automatic generation to the teacher's
 * activated class/subject grant and revalidating before enqueueing.
 */
export async function ensureDesktopAnticipatoryPrebuild(options?: {
  authorizedScope?: DesktopAnticipatoryTeachingScope | null;
}): Promise<{
  ok: boolean;
  dispatchedCount: number;
  completedCount: number;
  skippedReason: string | null;
}> {
  try {
    const cloudState = await createEduPiCloudClient().state();
    if (cloudState.mode === "cloud") {
      return { ok: true, dispatchedCount: 0, completedCount: 0, skippedReason: "unsupported_cloud_operation" };
    }
  } catch {
    return { ok: false, dispatchedCount: 0, completedCount: 0, skippedReason: "runtime_unavailable" };
  }
  let roots: EduPiBridgeRoots | null = null;
  try {
    roots = resolveEduPiBridgeRoots();
  } catch {
    roots = null;
  }
  if (!roots) {
    return { ok: false, dispatchedCount: 0, completedCount: 0, skippedReason: "runtime_unavailable" };
  }
  const activeDataRoot = roots.dataRoot.root;
  const reconciled = await reconcilePendingDesktopCoreV2Dispatches({ roots }).catch(() => null);
  const reconciledCount = reconciled?.promotedCount ?? 0;

  const liveScope = readAuthorizedTeachingScope(activeDataRoot);
  if (!liveScope) {
    return { ok: true, dispatchedCount: 0, completedCount: reconciledCount, skippedReason: "activation_pending" };
  }
  if (options?.authorizedScope && !sameTeachingScope(liveScope, options.authorizedScope)) {
    return { ok: true, dispatchedCount: 0, completedCount: reconciledCount, skippedReason: "scope_changed" };
  }
  const prefs = readDesktopAnticipatoryPrefs(undefined, activeDataRoot);
  if (!prefs.enabled) {
    return { ok: true, dispatchedCount: 0, completedCount: reconciledCount, skippedReason: "anticipatory_disabled" };
  }
  try {
    const result = await executeDesktopCoreV2Prebuild({
      authorizedScope: liveScope,
      requireAuthorizedScope: true,
    });
    return {
      ok: result.ok,
      dispatchedCount: result.dispatched.length,
      completedCount: reconciledCount + result.completed.length,
      skippedReason: result.skipped_reason,
    };
  } catch {
    return { ok: false, dispatchedCount: 0, completedCount: reconciledCount, skippedReason: "runtime_unavailable" };
  }
}

type AnticipatorySchedulerState = {
  timer: ReturnType<typeof setInterval>;
  intervalMs: number;
  inFlight: boolean;
};

const schedulerShared = globalThis as typeof globalThis & {
  __edupiCoreV2Scheduler?: AnticipatorySchedulerState | null;
};

const DEFAULT_ANTICIPATORY_SCAN_INTERVAL_MS = 15 * 60_000;

export function stopDesktopAnticipatoryScheduler(): void {
  const existing = schedulerShared.__edupiCoreV2Scheduler;
  if (!existing) return;
  clearInterval(existing.timer);
  schedulerShared.__edupiCoreV2Scheduler = null;
}

export function isDesktopAnticipatorySchedulerRunning(): boolean {
  return Boolean(schedulerShared.__edupiCoreV2Scheduler);
}

/**
 * Starts a single lifecycle-managed recurring scanner while Desktop stays open so newly
 * eligible T-1..T-7 events within the activated teaching scope are processed automatically
 * without requiring an app restart. Continues settling already-dispatched work even if
 * paused, and stops once proactive activation is revoked and no pending dispatches remain.
 */
export function startDesktopAnticipatoryScheduler(options?: {
  intervalMs?: number;
  isAuthorized?: () => Promise<boolean> | boolean;
  runScan?: (scope?: DesktopAnticipatoryTeachingScope | null) => Promise<unknown>;
}): void {
  const intervalMs = Math.max(20, Math.round(options?.intervalMs ?? DEFAULT_ANTICIPATORY_SCAN_INTERVAL_MS));
  const existing = schedulerShared.__edupiCoreV2Scheduler;
  if (existing && existing.intervalMs === intervalMs) return;
  if (existing) stopDesktopAnticipatoryScheduler();

  const state: AnticipatorySchedulerState = {
    intervalMs,
    inFlight: false,
    timer: setInterval(() => {
      if (state.inFlight) return;
      state.inFlight = true;
      void (async () => {
        try {
          if (options?.isAuthorized) {
            const authorized = await options.isAuthorized();
            if (!authorized) {
              stopDesktopAnticipatoryScheduler();
              return;
            }
            if (options.runScan) {
              await options.runScan();
            } else {
              await ensureDesktopAnticipatoryPrebuild();
            }
            return;
          }
          const cloudState = await createEduPiCloudClient().state();
          if (cloudState.mode === "cloud") {
            stopDesktopAnticipatoryScheduler();
            return;
          }
          const roots = resolveEduPiBridgeRoots();
          const liveScope = readAuthorizedTeachingScope(roots.dataRoot.root);
          if (!liveScope) {
            const rec = await reconcilePendingDesktopCoreV2Dispatches({ roots }).catch(() => null);
            if (!rec || rec.remainingPendingCount === 0) {
              stopDesktopAnticipatoryScheduler();
            }
            return;
          }
          if (options?.runScan) {
            await options.runScan(liveScope);
          } else {
            await ensureDesktopAnticipatoryPrebuild({ authorizedScope: liveScope });
          }
        } catch {
          // Best-effort periodic tick; never crash Desktop server process.
        } finally {
          state.inFlight = false;
        }
      })();
    }, intervalMs),
  };
  state.timer.unref?.();
  schedulerShared.__edupiCoreV2Scheduler = state;
}
