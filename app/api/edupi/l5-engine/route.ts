import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { captureEducationWriteScope } from "@/lib/edupi-cloud-request-scope";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import { isL5EngineApiRequestAllowed } from "@/lib/edupi-l5-api-auth";
import {
  collectDesktopFolderSignals,
  collectDingTalkSignals,
  collectFeishuSignals,
  collectZhixueCacheSignals,
  mapL5BridgeSignalToLocalPerceptionEvent,
  probeFeishuAuth,
  readL5BridgeConfig,
  saveL5BridgeConfig,
  startWatchedFolderObserver,
  type WatchedFolderObserverHandle,
} from "@/lib/edupi-l5-bridge";
import {
  buildSanitizedL5QuestionBankContext,
  bumpL5SkillResourceEpoch,
  ensureEduPiL5DaemonTarget,
  resolveAutoSupervisedL5Config,
} from "@/lib/edupi-l5-daemon-supervisor";
import { readL5SelfObservationSummary } from "@/lib/edupi-l5-dogfood-summary";
import {
  drainL5OfflinePerceptionSpool,
  emitL5PerceptionEvents,
} from "@/lib/edupi-l5-perception-emitter";
import {
  emptyOfflineL5Inbox,
  fetchL5EngineArtifact,
  fetchL5EngineInbox,
  fetchL5EngineTrace,
  L5_ARTIFACT_FILENAME_RE,
  L5_AUTO_TASK_ALLOWED_CATEGORIES,
  l5ArtifactContentType,
  postL5EngineAction,
  type L5EngineInboxSnapshot,
  type L5FeishuPerceptionStatus,
  type L5QuestionBankContext,
  type L5QuestionBankHint,
  type L5QuestionBankProviderId,
  type L5QuestionBankProviderStatus,
} from "@/lib/edupi-l5-engine-client";
import {
  issueTaskBoardCommand,
  taskBoardContentHash,
  type TaskBoardCommand,
} from "@/lib/edupi-task-board-command";
import { registerApprovedL5TaskArtifacts } from "@/lib/edupi-l5-task-link";
import { hasJsonContentType } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const ALLOWED_DECISIONS = new Set(["approve", "modify", "dismiss"]);
const ALLOWED_PERCEPTION_SOURCES = new Set([
  "zhixue_score_alert",
  "academic_portal_notice",
  "im_message",
  "web_intel_alert",
]);
const ALLOWED_DELIVERABLE_CATEGORIES = new Set([
  "parent_meeting_pack",
  "admin_followup_table",
  "exam_prep_review",
  "lesson_prep",
  "parent_dm_reply",
  "weekly_class_brief",
]);
const ALLOWED_MEMORY_SCOPES = new Set(["global", ...ALLOWED_DELIVERABLE_CATEGORIES]);
const ALLOWED_AUTONOMY_TIERS = new Set([
  "off",
  "suggest_only",
  "prepare_draft",
  "auto_task_low_risk",
]);
const ALLOWED_AUTO_TASK_CATEGORIES = new Set<string>(L5_AUTO_TASK_ALLOWED_CATEGORIES);
const ALLOWED_CHAIN_OPERATIONS = new Set([
  "skip_stage",
  "complete_stage",
  "reset_stage",
  "suppress_chain",
]);
const ALLOWED_SKILL_OPERATIONS = new Set([
  "propose",
  "approve",
  "reject",
  "disable",
  "delete",
]);
const SAFE_SKILL_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

function sanitizeSkillProposalsForResponse(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const rec = item as Record<string, unknown>;
    const slug = typeof rec.slug === "string" && SAFE_SKILL_SLUG_RE.test(rec.slug) ? rec.slug : null;
    const active =
      rec.status === "approved" && typeof rec.activeFilePath === "string" && rec.activeFilePath.trim() && slug
        ? `${slug}/SKILL.md`
        : null;
    return { ...rec, activeFilePath: active };
  });
}

function sanitizeSingleSkillProposalForResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const arr = sanitizeSkillProposalsForResponse([raw]) as unknown[];
  return arr[0];
}

const REDACTED_DELETED_STUDENT_SUMMARY =
  "该历史运行涉及已删除学生，为保护隐私已隐藏详细内容";

function sanitizeSuspendPayloadArtifacts(
  sp: Record<string, unknown>,
  allowedDir: string | null
): Record<string, unknown> {
  if (sp.redactedDeletedStudent === true) {
    return {
      workflowNotice: "",
      teacherId: typeof sp.teacherId === "string" ? sp.teacherId : "",
      preparedCount: 0,
      interceptedCount: 0,
      readyPackDocxPath: null,
      readyPackPptxPath: null,
      readyPackXlsxPath: null,
      readyPackMarkdownPath: null,
      docxVerified: false,
      gvrVerified: false,
      redactedDeletedStudent: true,
      status: "redacted_deleted_student",
      readySummary: REDACTED_DELETED_STUDENT_SUMMARY,
      studentOutlineBulletCounts: {},
      external_send: false,
      fact_write: false,
    };
  }
  return {
    ...sp,
    readyPackDocxPath: sanitizeArtifactPath(
      sp.readyPackDocxPath as string | null | undefined,
      ".docx",
      allowedDir
    ),
    readyPackPptxPath: sanitizeArtifactPath(
      sp.readyPackPptxPath as string | null | undefined,
      ".pptx",
      allowedDir
    ),
    readyPackXlsxPath: sanitizeArtifactPath(
      sp.readyPackXlsxPath as string | null | undefined,
      ".xlsx",
      allowedDir
    ),
    readyPackMarkdownPath: sanitizeArtifactPath(
      sp.readyPackMarkdownPath as string | null | undefined,
      ".md",
      allowedDir
    ),
  };
}

function isServerVerifiedAutoTaskEligible(sp: Record<string, unknown>): boolean {
  if (sp.external_send !== false || sp.fact_write !== false) return false;
  if (sp.redactedDeletedStudent === true) return false;
  const elig =
    sp.autoTaskEligibility &&
    typeof sp.autoTaskEligibility === "object" &&
    !Array.isArray(sp.autoTaskEligibility)
      ? (sp.autoTaskEligibility as Record<string, unknown>)
      : null;
  if (
    !elig ||
    elig.eligible !== true ||
    elig.external_send !== false ||
    elig.fact_write !== false
  ) {
    return false;
  }
  if (sp.gvrVerified !== true) return false;
  if (!Array.isArray(sp.deliverableTypes) || sp.deliverableTypes.length === 0) return false;
  for (const cat of sp.deliverableTypes) {
    if (typeof cat !== "string" || !ALLOWED_AUTO_TASK_CATEGORIES.has(cat)) return false;
  }
  if (!Array.isArray(elig.categories) || elig.categories.length === 0) return false;
  for (const cat of elig.categories) {
    if (typeof cat !== "string" || !ALLOWED_AUTO_TASK_CATEGORIES.has(cat)) return false;
  }
  if (sp.primaryCategory !== undefined && sp.primaryCategory !== null) {
    if (typeof sp.primaryCategory !== "string" || !ALLOWED_AUTO_TASK_CATEGORIES.has(sp.primaryCategory)) {
      return false;
    }
  }
  if (sp.copyableDrafts !== undefined) {
    if (!Array.isArray(sp.copyableDrafts)) return false;
    for (const draft of sp.copyableDrafts) {
      if (!draft || typeof draft !== "object" || Array.isArray(draft)) return false;
      const dCat = (draft as Record<string, unknown>).category;
      if (typeof dCat !== "string" || !ALLOWED_AUTO_TASK_CATEGORIES.has(dCat)) return false;
    }
  }
  const math =
    sp.mathVerification &&
    typeof sp.mathVerification === "object" &&
    !Array.isArray(sp.mathVerification)
      ? (sp.mathVerification as Record<string, unknown>)
      : null;
  if (!math || math.ok !== true || math.mismatchCount !== 0) {
    return false;
  }
  const review =
    sp.reviewReport &&
    typeof sp.reviewReport === "object" &&
    !Array.isArray(sp.reviewReport)
      ? (sp.reviewReport as Record<string, unknown>)
      : null;
  if (!review || (review.verdict !== "pass" && review.verdict !== "revise_suggested")) {
    return false;
  }
  return true;
}
const ALLOWED_PREF_KINDS = new Set([
  "feedback_note",
  "tone",
  "structure_style",
  "max_parent_outline_bullets",
  "max_dm_reply_chars",
  "forbidden_phrase",
  "preferred_angle",
  "suppress_exam_suggestions_friday_afternoon",
]);
const ALLOWED_TONES = new Set([
  "balanced",
  "warm_encouraging",
  "direct_concise",
  "structured_formal",
]);
const ALLOWED_STRUCTURE_STYLES = new Set([
  "balanced",
  "conclusion_first",
  "evidence_first",
  "action_checklist",
]);
const ALLOWED_PREF_DELETE_KEYS = new Set([
  "forbidden_phrase",
  "preferred_angle",
  "tone_style",
  "structure_style",
  "max_parent_outline_bullets",
  "max_dm_reply_chars",
  "suppress_exam_suggestions_friday_afternoon",
  "dismissed_category",
  "raw_feedback_note",
]);
const VALUE_REQUIRED_DELETE_KEYS = new Set([
  "forbidden_phrase",
  "preferred_angle",
  "dismissed_category",
  "raw_feedback_note",
]);

function parseStrictSafeInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function optString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

const ALLOWED_QB_PROVIDER_IDS = new Set<L5QuestionBankProviderId>(["jyeoo", "yoyoai", "21cnjy"]);

function sanitizeQuestionBankContextInput(raw: unknown): L5QuestionBankContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const providers: L5QuestionBankProviderStatus[] = [];
  if (obj.providers !== undefined) {
    if (!Array.isArray(obj.providers) || obj.providers.length > 4) return null;
    for (const item of obj.providers) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const p = item as Record<string, unknown>;
      const id = typeof p.id === "string" ? p.id.trim() : "";
      if (!ALLOWED_QB_PROVIDER_IDS.has(id as L5QuestionBankProviderId)) return null;
      if (typeof p.label !== "string" || !p.label.trim() || p.label.trim().length > 48) return null;
      if (typeof p.connected !== "boolean") return null;
      const statusText = optString(p.statusText, 80);
      providers.push({
        id: id as L5QuestionBankProviderId,
        label: p.label.trim(),
        connected: p.connected,
        ...(statusText ? { statusText } : {}),
      });
    }
  }
  const candidateHints: L5QuestionBankHint[] = [];
  if (obj.candidateHints !== undefined) {
    if (!Array.isArray(obj.candidateHints) || obj.candidateHints.length > 12) return null;
    for (const item of obj.candidateHints) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const h = item as Record<string, unknown>;
      const providerId = typeof h.providerId === "string" ? h.providerId.trim() : "";
      if (!ALLOWED_QB_PROVIDER_IDS.has(providerId as L5QuestionBankProviderId)) return null;
      const topic = typeof h.topic === "string" ? h.topic.trim() : "";
      const title = typeof h.title === "string" ? h.title.trim() : "";
      if (!topic || topic.length > 64 || !title || title.length > 160) return null;
      const difficulty = optString(h.difficulty, 32);
      const sourceId = optString(h.sourceId, 64);
      candidateHints.push({
        providerId: providerId as L5QuestionBankProviderId,
        topic,
        title,
        ...(difficulty ? { difficulty } : {}),
        ...(sourceId ? { sourceId } : {}),
      });
    }
  }
  return { providers, candidateHints };
}

function buildContentDispositionAttachment(fileName: string): string {
  const lower = fileName.toLowerCase();
  const ext = lower.endsWith(".md")
    ? "md"
    : lower.endsWith(".pptx")
      ? "pptx"
      : lower.endsWith(".xlsx")
        ? "xlsx"
        : "docx";
  const asciiFallback = /^[\x20-\x7e]+$/.test(fileName) && !/["\\;]/.test(fileName)
    ? fileName
    : `edupi-l5-ready-pack.${ext}`;
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function sanitizeArtifactPath(
  candidate: string | null | undefined,
  expectedExt: ".docx" | ".pptx" | ".xlsx" | ".md",
  allowedReadyPacksDir: string | null
): string | null {
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  const base = path.basename(trimmed);
  if (!L5_ARTIFACT_FILENAME_RE.test(base) || !base.endsWith(expectedExt) || base.includes("..")) {
    return null;
  }
  if (allowedReadyPacksDir) {
    const resolvedDir = path.resolve(allowedReadyPacksDir);
    const resolvedTarget = path.resolve(trimmed);
    if (path.dirname(resolvedTarget) !== resolvedDir) return null;
    try {
      const stat = fs.lstatSync(resolvedTarget);
      if (stat.isSymbolicLink() || !stat.isFile()) return null;
    } catch {
      return null;
    }
    return resolvedTarget;
  }
  // In non-supervised external_url mode, return basename only so browser download works via
  // `/api/edupi/l5-engine?artifact=...` while Tauri `open_path` refuses arbitrary external paths.
  return base;
}

function sanitizeInboxArtifacts(
  inbox: L5EngineInboxSnapshot,
  allowedReadyPacksDir: string | null
): L5EngineInboxSnapshot {
  return {
    ...inbox,
    pendingApprovals: inbox.pendingApprovals.map((item) =>
      item.suspendPayload
        ? {
            ...item,
            suspendPayload: sanitizeSuspendPayloadArtifacts(
              item.suspendPayload as unknown as Record<string, unknown>,
              allowedReadyPacksDir
            ) as unknown as typeof item.suspendPayload,
          }
        : item
    ),
    recentCompleted: inbox.recentCompleted.map((item) =>
      item.output
        ? {
            ...item,
            output: (item.output as unknown as Record<string, unknown>).redactedDeletedStudent === true
              ? ({
                  redactedDeletedStudent: true,
                  status: "redacted_deleted_student",
                  readyPackDocxPath: null,
                  readyPackPptxPath: null,
                  readyPackXlsxPath: null,
                  readyPackMarkdownPath: null,
                  external_send: false,
                  fact_write: false,
                } as unknown as typeof item.output)
              : {
                  ...item.output,
                  readyPackDocxPath: sanitizeArtifactPath(
                    item.output.readyPackDocxPath,
                    ".docx",
                    allowedReadyPacksDir
                  ),
                  readyPackPptxPath: sanitizeArtifactPath(
                    item.output.readyPackPptxPath,
                    ".pptx",
                    allowedReadyPacksDir
                  ),
                  readyPackXlsxPath: sanitizeArtifactPath(
                    item.output.readyPackXlsxPath,
                    ".xlsx",
                    allowedReadyPacksDir
                  ),
                  readyPackMarkdownPath: sanitizeArtifactPath(
                    item.output.readyPackMarkdownPath,
                    ".md",
                    allowedReadyPacksDir
                  ),
                },
          }
        : item
    ),
  };
}

function deterministicUuidForL5Run(runId: string): string {
  const bytes = crypto.createHash("sha256").update(`edupi-l5-approve:${runId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4 shape
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function sanitizeOptionalDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === trimmed
    ? trimmed
    : null;
}

function allowedReadyPacksDirForCurrentConfig(): string | null {
  const resolved = resolveAutoSupervisedL5Config();
  return resolved.mode === "supervised" ? path.join(resolved.stateDir, "ready-packs") : null;
}

const LOCAL_CATCHUP_COOLDOWN_MS = 15 * 60_000;
let lastLocalCatchupAtMs = 0;

// Bounded in-process state tracking two-phase background auto_task_low_risk commits:
// 1) Task creation (`BACKGROUND_AUTO_TASK_CREATED_RUN_IDS`, idempotent via `create-${clientUuid}`),
// 2) Per-file artifact linking (`BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN`),
// 3) Full completion (`BACKGROUND_AUTO_COMMITTED_RUN_IDS`, set only when BOTH task creation
//    and all artifact links succeed with zero warnings).
const BACKGROUND_AUTO_TASK_CREATED_RUN_IDS = new Set<string>();
const BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN = new Map<string, Set<string>>();
const BACKGROUND_AUTO_COMMITTED_RUN_IDS = new Set<string>();
const BACKGROUND_AUTO_COMMITTING_RUN_IDS = new Set<string>();
const MAX_TRACKED_AUTO_COMMIT_RUN_IDS = 200;

function rememberBoundedRunId(set: Set<string>, runId: string): void {
  set.add(runId);
  if (set.size > MAX_TRACKED_AUTO_COMMIT_RUN_IDS) {
    const oldest = set.values().next().value;
    if (oldest) set.delete(oldest);
  }
}

function recordLinkedArtifactsForRun(
  runId: string,
  clientUuid: string,
  requestedNames: readonly string[],
  linkedArtifacts: ReadonlyArray<{ relativePath: string }>
): void {
  if (requestedNames.length === 0 || linkedArtifacts.length === 0) return;
  const prefix = clientUuid.replace(/[^a-f0-9]/gi, "").slice(0, 8) || "approved";
  let set = BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.get(runId);
  if (!set) {
    set = new Set<string>();
    BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.set(runId, set);
    if (BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.size > MAX_TRACKED_AUTO_COMMIT_RUN_IDS) {
      const oldest = BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.keys().next().value;
      if (oldest) BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.delete(oldest);
    }
  }
  for (const name of requestedNames) {
    const uniqueName = name.startsWith(`${prefix}-`) ? name : `${prefix}-${name}`;
    if (
      linkedArtifacts.some(
        (art) => art.relativePath === uniqueName || art.relativePath.endsWith(`/${uniqueName}`)
      )
    ) {
      set.add(name);
    }
  }
}

function buildL5AutoCommittedTaskPayload(
  autoRunId: string,
  sanitizedSp: Record<string, unknown>
): {
  clientUuid: string;
  taskId: string;
  title: string;
  dueDate: string | null;
  artifactNames: string[];
  command: TaskBoardCommand;
} {
  const clientUuid = deterministicUuidForL5Run(autoRunId);
  const taskId = `teacher-task-${clientUuid}`;
  const summaryLines = Array.isArray(sanitizedSp.readySummary)
    ? sanitizedSp.readySummary
        .filter((x): x is string => typeof x === "string")
        .map((line) => line.trim())
        .filter(Boolean)
    : typeof sanitizedSp.readySummary === "string"
      ? sanitizedSp.readySummary
          .split(/\r?\n/u)
          .map((line) => line.trim())
          .filter(Boolean)
      : [];
  const firstLine = (summaryLines[0] || "L5 低风险主动备货待办")
    .replace(/^\[[^\]]+\]\s*/, "")
    .trim();
  const title = optString(firstLine, 160) || "L5 低风险主动备货待办";
  const dueMatch = summaryLines.join(" ").match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const dueDate = dueMatch ? sanitizeOptionalDate(dueMatch[1]) : null;
  const artifactNames = [
    sanitizedSp.readyPackDocxPath,
    sanitizedSp.readyPackPptxPath,
    sanitizedSp.readyPackXlsxPath,
    sanitizedSp.readyPackMarkdownPath,
  ]
    .filter((p): p is string => typeof p === "string" && p.length > 0)
    .map((p) => path.basename(p));
  const note = [
    `来源：L5 低风险自动建任务（可撤销，runId: ${autoRunId}，external_send=false）`,
    ...(artifactNames.length > 0 ? [`已核验成品：${artifactNames.join(" / ")}`] : []),
  ]
    .join("\n")
    .slice(0, 1000);
  const task = {
    task_id: taskId,
    title,
    due_date: dueDate,
    note,
    preparation_source: null,
  };
  const sourceId = `desktop-task-create-${clientUuid}`;
  const command = {
    command_type: "create_task",
    source: {
      source_id: sourceId,
      source_kind: "teacher_message",
      source_hash: taskBoardContentHash(task),
      evidence_ids: [`evidence-${sourceId}`],
    },
    task,
  } as TaskBoardCommand;
  return { clientUuid, taskId, title, dueDate, artifactNames, command };
}

async function autoCommitEligibleBackgroundRuns(params: {
  request: Request;
  inbox: L5EngineInboxSnapshot;
  clientOpts: { baseUrl: string; authToken?: string; signal?: AbortSignal };
}): Promise<void> {
  if (process.env.EDUPI_L5_DISABLE_BG_AUTO_TASK === "1") return;
  const pending = Array.isArray(params.inbox.pendingApprovals) ? params.inbox.pendingApprovals : [];
  if (pending.length === 0) return;
  const eligibleItems = pending.filter((item) => {
    const runId = item?.runId?.trim();
    if (
      !runId ||
      BACKGROUND_AUTO_COMMITTED_RUN_IDS.has(runId) ||
      BACKGROUND_AUTO_COMMITTING_RUN_IDS.has(runId)
    ) {
      return false;
    }
    const sp = item.suspendPayload as unknown as Record<string, unknown> | null;
    return Boolean(sp && isServerVerifiedAutoTaskEligible(sp));
  });
  if (eligibleItems.length === 0) return;

  try {
    const scope = await captureEducationWriteScope(params.request);
    if (scope.mode !== "local") return; // Strictly local workspace only; NEVER cloud!
  } catch {
    return;
  }

  for (const item of eligibleItems.slice(0, 3)) {
    const autoRunId = item.runId.trim();
    if (
      BACKGROUND_AUTO_COMMITTED_RUN_IDS.has(autoRunId) ||
      BACKGROUND_AUTO_COMMITTING_RUN_IDS.has(autoRunId)
    ) {
      continue;
    }
    const sanitizedSp = item.suspendPayload as unknown as Record<string, unknown>;
    BACKGROUND_AUTO_COMMITTING_RUN_IDS.add(autoRunId);
    try {
      const { clientUuid, taskId, artifactNames, command } = buildL5AutoCommittedTaskPayload(
        autoRunId,
        sanitizedSp
      );

      if (!BACKGROUND_AUTO_TASK_CREATED_RUN_IDS.has(autoRunId)) {
        await issueTaskBoardCommand(command, {
          envelopeOptions: { idempotencyKey: `create-${clientUuid}` },
        });
        rememberBoundedRunId(BACKGROUND_AUTO_TASK_CREATED_RUN_IDS, autoRunId);
      }

      const alreadyLinked = BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.get(autoRunId);
      const remainingArtifacts = alreadyLinked
        ? artifactNames.filter((name) => !alreadyLinked.has(name))
        : artifactNames;
      if (remainingArtifacts.length === 0) {
        rememberBoundedRunId(BACKGROUND_AUTO_COMMITTED_RUN_IDS, autoRunId);
        BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.delete(autoRunId);
        continue;
      }

      const artifactReg = await registerApprovedL5TaskArtifacts({
        taskId,
        clientUuid,
        artifactNames: remainingArtifacts,
        clientOpts: params.clientOpts,
      });
      recordLinkedArtifactsForRun(autoRunId, clientUuid, remainingArtifacts, artifactReg.artifacts);
      if (artifactReg.warnings.length === 0) {
        rememberBoundedRunId(BACKGROUND_AUTO_COMMITTED_RUN_IDS, autoRunId);
        BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.delete(autoRunId);
      }
      // If any artifact returned a warning or threw, keep autoRunId out of
      // BACKGROUND_AUTO_COMMITTED_RUN_IDS so the next inbox fetch or SSE tick retries
      // linking the remaining deliverables against the existing deterministic taskId.
    } catch {
      // Transient failure: leave uncompleted phase retryable on the next tick.
    } finally {
      BACKGROUND_AUTO_COMMITTING_RUN_IDS.delete(autoRunId);
    }
  }
}

const FEISHU_AUTH_CACHE_TTL_MS = 30_000;
let cachedFeishuAuthProbe: {
  atMs: number;
  envBin: string;
  auth: Awaited<ReturnType<typeof probeFeishuAuth>>;
} | null = null;

function invalidateFeishuPerceptionStatusCache(): void {
  cachedFeishuAuthProbe = null;
}

async function resolveFeishuPerceptionStatus(options: { forceRefresh?: boolean } = {}): Promise<L5FeishuPerceptionStatus | undefined> {
  const isTestRuntime =
    process.env.NODE_ENV === "test" ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-"));
  const explicitBin = process.env.EDUPI_LARK_BIN?.trim() || "";
  const explicitCfg = process.env.EDUPI_L5_BRIDGE_CONFIG_PATH?.trim() || "";
  // Never probe host lark-cli or host ~/.pi config during unrelated automated tests unless explicitly wired.
  if (isTestRuntime && !explicitBin && !explicitCfg) {
    return undefined;
  }
  try {
    // Always read bridge config fresh (~300B) so toggles made via /api/edupi/l5-desk take effect immediately.
    const cfg = readL5BridgeConfig();
    if (!cfg.feishuEnabled) {
      return {
        enabled: false,
        available: false,
        authenticated: false,
        botAvailable: false,
        userAvailable: false,
        authExpired: false,
        error: null,
        readOnly: true,
        lastSyncedAt: cfg.feishuLastSyncedAt ?? null,
      };
    }
    const now = Date.now();
    let auth: Awaited<ReturnType<typeof probeFeishuAuth>>;
    if (
      !options.forceRefresh &&
      cachedFeishuAuthProbe &&
      cachedFeishuAuthProbe.envBin === explicitBin &&
      now - cachedFeishuAuthProbe.atMs < FEISHU_AUTH_CACHE_TTL_MS
    ) {
      auth = cachedFeishuAuthProbe.auth;
    } else {
      auth = await probeFeishuAuth();
      cachedFeishuAuthProbe = { atMs: now, envBin: explicitBin, auth };
    }
    return {
      enabled: true,
      available: auth.available,
      authenticated: auth.authenticated,
      botAvailable: auth.botAvailable,
      userAvailable: auth.userAvailable,
      authExpired: auth.authExpired === true,
      error: auth.error,
      readOnly: true,
      lastSyncedAt: cfg.feishuLastSyncedAt ?? null,
    };
  } catch {
    return undefined;
  }
}

function buildSanitizedInboxSnapshot(
  inbox: L5EngineInboxSnapshot,
  resolved: ReturnType<typeof resolveAutoSupervisedL5Config>,
  feishuPerception?: L5FeishuPerceptionStatus
): L5EngineInboxSnapshot {
  const allowedReadyPacksDir =
    resolved.mode === "supervised" ? path.join(resolved.stateDir, "ready-packs") : null;
  const sanitizedInbox = sanitizeInboxArtifacts(inbox, allowedReadyPacksDir);
  if (resolved.mode === "supervised") {
    sanitizedInbox.l4Observation = readL5SelfObservationSummary({ stateDir: resolved.stateDir });
  }
  if (feishuPerception) {
    sanitizedInbox.feishuPerception = feishuPerception;
  }
  if (Array.isArray(sanitizedInbox.skillProposals)) {
    sanitizedInbox.skillProposals = sanitizeSkillProposalsForResponse(
      sanitizedInbox.skillProposals
    ) as L5EngineInboxSnapshot["skillProposals"];
  } else if (sanitizedInbox.skillProposals !== undefined) {
    sanitizedInbox.skillProposals = undefined;
  }
  return sanitizedInbox;
}

function isScopedInboxQuery(query: {
  className?: string;
  subject?: string;
  includeAllScopes?: boolean;
}): boolean {
  return Boolean(!query.includeAllScopes && (query.className || query.subject));
}

async function resolveAllScopesInboxForAutoCommit(params: {
  scopedSnapshot: L5EngineInboxSnapshot;
  isScopedRequest: boolean;
  clientOpts: { baseUrl: string; authToken?: string; signal?: AbortSignal };
  resolved: ReturnType<typeof resolveAutoSupervisedL5Config>;
}): Promise<L5EngineInboxSnapshot> {
  if (!params.isScopedRequest || !params.scopedSnapshot.connected) {
    return params.scopedSnapshot;
  }
  try {
    const allScopesRaw = await fetchL5EngineInbox({
      ...params.clientOpts,
      includeAllScopes: true,
    });
    if (allScopesRaw.connected) {
      return buildSanitizedInboxSnapshot(allScopesRaw, params.resolved);
    }
  } catch {
    // Never fail or block the scoped UI snapshot if the background all-scopes lookup fails
  }
  return params.scopedSnapshot;
}

function parseInboxScopeQuery(url: URL): {
  className?: string;
  subject?: string;
  includeAllScopes?: boolean;
} {
  const className = optString(url.searchParams.get("className"), 48);
  const subject = optString(url.searchParams.get("subject"), 32);
  const rawAll = url.searchParams.get("includeAllScopes");
  const includeAllScopes = rawAll === "1" || rawAll === "true";
  return {
    ...(className ? { className } : {}),
    ...(subject ? { subject } : {}),
    ...(includeAllScopes ? { includeAllScopes: true } : {}),
  };
}

function computeInboxStreamSignature(inbox: L5EngineInboxSnapshot): string {
  return JSON.stringify({
    c: inbox.connected,
    r: inbox.lastCycleRunId ?? null,
    at: inbox.lastCycleAt ?? null,
    err: inbox.lastError ?? null,
    inf: Boolean(inbox.inFlight),
    p: Array.isArray(inbox.pendingApprovals)
      ? inbox.pendingApprovals.map((x) => {
          const u = Array.isArray(x.suspendPayload?.urgentReminders)
            ? x.suspendPayload!.urgentReminders.map((ur) => ur.id).join(",")
            : "";
          const ov = Array.isArray(x.suspendPayload?.deferredOverflow)
            ? x.suspendPayload!.deferredOverflow.length
            : 0;
          return `${x.runId}:${u}:${ov}:${x.suspendPayload?.redactedDeletedStudent ? "1" : "0"}`;
        })
      : [],
    sp: Array.isArray(inbox.skillProposals) ? inbox.skillProposals.map((x) => `${x.proposalId}:${x.status}`) : [],
    sm: Array.isArray(inbox.styleMemories) ? inbox.styleMemories.map((m) => `${m.id}:${m.hitCount}`) : [],
    ch: Array.isArray(inbox.activeChains)
      ? inbox.activeChains.map(
          (x) =>
            `${x.chainId}:${x.completedStages}:${(x.stages || []).map((st) => `${st.stageKey}=${st.status}`).join(",")}`
        )
      : [],
    ab: inbox.workspaceAttentionBudget
      ? `${inbox.workspaceAttentionBudget.usedLast24h}/${inbox.workspaceAttentionBudget.maxSurfaceNowPerDay}/${inbox.workspaceAttentionBudget.remainingLast24h}`
      : null,
    cal: inbox.predictionCalibration
      ? `${inbox.predictionCalibration.totalPredictions}:${inbox.predictionCalibration.settledCount}`
      : null,
    sc: inbox.inboxScope
      ? `${inbox.inboxScope.className ?? ""}|${inbox.inboxScope.subject ?? ""}|${inbox.inboxScope.includeAllScopes ? "1" : "0"}`
      : null,
    fp: inbox.feishuPerception
      ? `${inbox.feishuPerception.enabled ? "1" : "0"}:${inbox.feishuPerception.available ? "1" : "0"}:${inbox.feishuPerception.authenticated ? "1" : "0"}:${inbox.feishuPerception.authExpired ? "1" : "0"}:${inbox.feishuPerception.lastSyncedAt ?? ""}`
      : null,
  });
}

const watchedFolderObserverState = globalThis as typeof globalThis & {
  __edupiL5FolderObserver?: {
    key: string;
    handle: WatchedFolderObserverHandle;
    target: { baseUrl: string; authToken?: string };
  };
  __edupiL5FolderObserverExitHook?: boolean;
};

function ensureLocalFolderWatcher(target: { baseUrl: string; authToken?: string }): void {
  if (
    process.env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1" ||
    process.env.NODE_ENV === "test" ||
    typeof startWatchedFolderObserver !== "function"
  ) {
    return;
  }
  try {
    const cfg = readL5BridgeConfig();
    if (!Array.isArray(cfg.watchedFolders) || cfg.watchedFolders.length === 0) return;
    const key = `${cfg.watchedFolders.join("|")}=>${cfg.outputFolder || ""}`;
    const existing = watchedFolderObserverState.__edupiL5FolderObserver;
    if (existing && existing.key === key) {
      existing.target = target;
      return;
    }
    if (existing) {
      existing.handle.close();
      watchedFolderObserverState.__edupiL5FolderObserver = undefined;
    }
    const handle = startWatchedFolderObserver({
      folders: cfg.watchedFolders,
      outputFolder: cfg.outputFolder,
      debounceMs: 2_500,
      onRelevantChange: () => {
        const latestTarget = watchedFolderObserverState.__edupiL5FolderObserver?.target;
        if (!latestTarget) return;
        try {
          const freshCfg = readL5BridgeConfig();
          const folderSignals = collectDesktopFolderSignals(freshCfg).signals;
          const events = folderSignals
            .map(mapL5BridgeSignalToLocalPerceptionEvent)
            .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev));
          if (events.length > 0) {
            void emitL5PerceptionEvents(events, { target: latestTarget, triggerCruise: true }).catch(() => {});
          }
        } catch {
          // Never propagate background folder-watch errors
        }
      },
    });
    // Always retain the observer handle and target even when initial watchedCount === 0
    // because startWatchedFolderObserver runs a self-healing poller for late-mounted folders;
    // discarding it would orphan the live timer and drop recovery callbacks.
    watchedFolderObserverState.__edupiL5FolderObserver = { key, handle, target };
    if (!watchedFolderObserverState.__edupiL5FolderObserverExitHook) {
      watchedFolderObserverState.__edupiL5FolderObserverExitHook = true;
      process.once("exit", () => {
        watchedFolderObserverState.__edupiL5FolderObserver?.handle.close();
      });
    }
  } catch {
    // Non-fatal: periodic catchup remains active
  }
}

function triggerDebouncedLocalPerceptionCatchup(target: { baseUrl: string; authToken?: string }): boolean {
  if (
    process.env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1" ||
    (process.env.NODE_ENV === "test" && process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION !== "1")
  ) {
    return false;
  }
  const now = Date.now();
  if (
    process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION !== "1" &&
    now - lastLocalCatchupAtMs < LOCAL_CATCHUP_COOLDOWN_MS
  ) {
    return false;
  }
  lastLocalCatchupAtMs = now;
  void (async () => {
    try {
      const cfg = readL5BridgeConfig();
      const folderSignals = collectDesktopFolderSignals(cfg).signals;
      const [dtSignals, fsRes] = await Promise.all([
        cfg.dingtalkEnabled
          ? collectDingTalkSignals(cfg.lookbackHours)
              .then((res) => res.signals)
              .catch(() => [])
          : Promise.resolve([]),
        cfg.feishuEnabled
          ? collectFeishuSignals(cfg.lookbackHours).catch(() => ({
              auth: { available: false, authenticated: false, botAvailable: false, userAvailable: false, authExpired: false, error: null },
              signals: [],
            }))
          : Promise.resolve({
              auth: { available: false, authenticated: false, botAvailable: false, userAvailable: false, authExpired: false, error: null },
              signals: [],
            }),
      ]);
      const fsSignals = fsRes.signals;
      if (cfg.feishuEnabled && fsRes.auth.authenticated) {
        try {
          saveL5BridgeConfig({ feishuLastSyncedAt: new Date().toISOString() });
        } catch {
          // non-fatal
        }
      }
      const zxSignals =
        typeof collectZhixueCacheSignals === "function"
          ? collectZhixueCacheSignals(process.env.EDUPI_DATA_ROOT || process.env.EDUPI_PROJECT_ROOT).signals
          : [];
      const events = [...folderSignals, ...dtSignals, ...fsSignals, ...zxSignals]
        .map(mapL5BridgeSignalToLocalPerceptionEvent)
        .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev));
      if (events.length > 0) {
        await emitL5PerceptionEvents(events, { target, triggerCruise: true });
      }
    } catch {
      // Never propagate background catch-up errors
    }
  })();
  return true;
}

export async function GET(request: Request) {
  if (!isL5EngineApiRequestAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "禁止访问", external_send: false, fact_write: false },
      { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  try {
    const url = new URL(request.url);
    const isWake = url.searchParams.get("wake") === "1";
    const target = await ensureEduPiL5DaemonTarget(process.env, { verifyHealth: isWake });
    const isAutomatedTestRuntime =
      process.env.NODE_ENV === "test" ||
      Boolean(process.env.NODE_TEST_CONTEXT) ||
      process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-")) ||
      process.env.EDUPI_L5_DISABLE_BACKGROUND_WATCHERS === "1";
    const allowBackgroundWatchers =
      !isAutomatedTestRuntime || process.env.EDUPI_L5_ALLOW_TEST_BACKGROUND_WATCHERS === "1";

    if (isWake) {
      if (target) {
        // Immediately drain any offline-spooled perception & implicit-feedback events on wake
        void drainL5OfflinePerceptionSpool({
          target,
          triggerCruise: true,
        }).catch(() => {});
        if (allowBackgroundWatchers) {
          ensureLocalFolderWatcher(target);
        }
      }
      const allowBackgroundCatchup =
        allowBackgroundWatchers || process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION === "1";
      const catchupTriggered =
        Boolean(target) && allowBackgroundCatchup && url.searchParams.get("catchup") !== "0"
          ? triggerDebouncedLocalPerceptionCatchup(target!)
          : false;
      return NextResponse.json(
        {
          ok: true,
          woke: true,
          connected: Boolean(target),
          catchupTriggered,
          external_send: false,
          fact_write: false,
        },
        { headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    if (!target) {
      return NextResponse.json(emptyOfflineL5Inbox(), { headers: AUTONOMY_NO_STORE_HEADERS });
    }
    const clientOpts = {
      signal: request.signal,
      baseUrl: target.baseUrl,
      authToken: target.authToken,
    };

    const artifactName = optString(url.searchParams.get("artifact"), 180);
    if (artifactName) {
      if (!L5_ARTIFACT_FILENAME_RE.test(artifactName) || artifactName.includes("..")) {
        return NextResponse.json(
          { ok: false, error: "无效的成品文件名", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const artifact = await fetchL5EngineArtifact(artifactName, clientOpts);
      if (!artifact.ok || !artifact.bytes) {
        return NextResponse.json(
          { ok: false, error: artifact.error || "成品文件不存在", external_send: false, fact_write: false },
          { status: artifact.status || 404, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const download = url.searchParams.get("download") === "1";
      const headers = new Headers(AUTONOMY_NO_STORE_HEADERS);
      headers.set("Content-Type", l5ArtifactContentType(artifact.fileName || artifactName));
      headers.set("X-Content-Type-Options", "nosniff");
      if (download) {
        headers.set(
          "Content-Disposition",
          buildContentDispositionAttachment(artifact.fileName || artifactName)
        );
      }
      return new NextResponse(Buffer.from(artifact.bytes), { status: 200, headers });
    }

    const traceId = optString(url.searchParams.get("traceId"), 120);
    if (traceId) {
      const traceRes = await fetchL5EngineTrace(traceId, clientOpts);
      return NextResponse.json(
        { ...traceRes, external_send: false, fact_write: false },
        { status: traceRes.ok ? 200 : 404, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }

    const resolved = resolveAutoSupervisedL5Config();
    const inboxScopeQuery = parseInboxScopeQuery(url);
    const isScopedRequest = isScopedInboxQuery(inboxScopeQuery);

    // Lightweight SSE push stream (`GET /api/edupi/l5-engine?stream=1`):
    // Recover any offline-spooled Desktop perception events whenever the daemon is live
    // (covers cold startup, Dashboard wake, and SSE reconnects without requiring external cron).
    void drainL5OfflinePerceptionSpool({
      target,
      triggerCruise: true,
    }).catch(() => {});

    // Streams sanitized inbox updates immediately on change (serialized 4s loopback polling,
    // max 55s per stream) and cleanly closes on client abort without leaking timers or publishing
    // stale snapshots across slow background commits.
    if (url.searchParams.get("stream") === "1") {
      const encoder = new TextEncoder();
      let cleanupRef: (() => void) | null = null;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          let inFlight = false;
          let lastSig = "";
          let tickTimer: ReturnType<typeof setTimeout> | null = null;
          let closeTimer: ReturnType<typeof setTimeout> | null = null;

          const cleanup = () => {
            if (closed) return;
            closed = true;
            if (tickTimer) {
              clearTimeout(tickTimer);
              tickTimer = null;
            }
            if (closeTimer) {
              clearTimeout(closeTimer);
              closeTimer = null;
            }
            try {
              controller.close();
            } catch {
              // ignore already closed
            }
          };
          cleanupRef = cleanup;

          const scheduleNext = () => {
            if (closed || request.signal.aborted) return;
            if (tickTimer) {
              clearTimeout(tickTimer);
            }
            tickTimer = setTimeout(() => {
              tickTimer = null;
              void pushOnce(false);
            }, 4000);
          };

          const pushOnce = async (force = false) => {
            if (closed || request.signal.aborted) {
              cleanup();
              return;
            }
            if (inFlight) return;
            inFlight = true;
            try {
              const [rawInbox, feishuPerception] = await Promise.all([
                fetchL5EngineInbox({
                  baseUrl: target.baseUrl,
                  authToken: target.authToken,
                  signal: request.signal,
                  ...inboxScopeQuery,
                }),
                resolveFeishuPerceptionStatus(),
              ]);
              if (closed || request.signal.aborted) return;
              const snap = buildSanitizedInboxSnapshot(rawInbox, resolved, feishuPerception);
              const sig = computeInboxStreamSignature(snap);
              if (force || sig !== lastSig) {
                lastSig = sig;
                controller.enqueue(encoder.encode(`event: inbox\ndata: ${JSON.stringify(snap)}\n\n`));
              } else {
                controller.enqueue(encoder.encode(`: keepalive\n\n`));
              }
              if (process.env.EDUPI_L5_DISABLE_BG_AUTO_TASK !== "1") {
                const autoCommitInbox = await resolveAllScopesInboxForAutoCommit({
                  scopedSnapshot: snap,
                  isScopedRequest,
                  clientOpts: {
                    baseUrl: target.baseUrl,
                    authToken: target.authToken,
                    signal: request.signal,
                  },
                  resolved,
                });
                if (closed || request.signal.aborted) return;
                await autoCommitEligibleBackgroundRuns({
                  request,
                  inbox: autoCommitInbox,
                  clientOpts: { baseUrl: target.baseUrl, authToken: target.authToken },
                });
              }
            } catch {
              if (!closed && !request.signal.aborted) {
                try {
                  controller.enqueue(encoder.encode(`: poll-retry\n\n`));
                } catch {
                  cleanup();
                }
              }
            } finally {
              inFlight = false;
              if (!closed && !request.signal.aborted) {
                scheduleNext();
              }
            }
          };

          request.signal.addEventListener("abort", cleanup, { once: true });
          void pushOnce(true);
          closeTimer = setTimeout(cleanup, 55_000);
        },
        cancel() {
          cleanupRef?.();
        },
      });

      const sseHeaders = new Headers(AUTONOMY_NO_STORE_HEADERS);
      sseHeaders.set("Content-Type", "text/event-stream; charset=utf-8");
      sseHeaders.set("Cache-Control", "no-cache, no-transform");
      sseHeaders.set("Connection", "keep-alive");
      sseHeaders.set("X-Accel-Buffering", "no");
      return new NextResponse(stream, { status: 200, headers: sseHeaders });
    }

    const [inbox, feishuPerception] = await Promise.all([
      fetchL5EngineInbox({ ...clientOpts, ...inboxScopeQuery }),
      resolveFeishuPerceptionStatus(),
    ]);
    const sanitizedInbox = buildSanitizedInboxSnapshot(inbox, resolved, feishuPerception);
    if (process.env.EDUPI_L5_DISABLE_BG_AUTO_TASK !== "1") {
      const autoCommitInbox = await resolveAllScopesInboxForAutoCommit({
        scopedSnapshot: sanitizedInbox,
        isScopedRequest,
        clientOpts,
        resolved,
      });
      await autoCommitEligibleBackgroundRuns({
        request,
        inbox: autoCommitInbox,
        clientOpts,
      });
    }
    return NextResponse.json(sanitizedInbox, {
      headers: AUTONOMY_NO_STORE_HEADERS,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        connected: false,
        error: err instanceof Error ? err.message : "读取 L5 备货收件箱失败",
        external_send: false,
        fact_write: false,
      },
      { status: 500, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
}

async function checkRunRedactionStatus(
  runId: string,
  clientOpts: { signal?: AbortSignal; baseUrl: string; authToken?: string }
): Promise<"redacted" | "clear" | "unavailable"> {
  try {
    const inbox = await fetchL5EngineInbox({ ...clientOpts, includeAllScopes: true, timeoutMs: 2_500 });
    if (!inbox.connected) return "unavailable";
    const pendingMatch = inbox.pendingApprovals.find((item) => item.runId === runId);
    if (pendingMatch) {
      return pendingMatch.suspendPayload?.redactedDeletedStudent === true ? "redacted" : "clear";
    }
    const completedMatch = inbox.recentCompleted.find((item) => item.runId === runId);
    if (completedMatch) {
      const out = completedMatch.output as unknown as Record<string, unknown> | null | undefined;
      return out?.redactedDeletedStudent === true ? "redacted" : "clear";
    }
    // Fail closed for runs outside the visible inbox window whose redaction status cannot be verified
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function POST(request: Request) {
  if (!isL5EngineApiRequestAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "禁止访问", external_send: false, fact_write: false },
      { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      { ok: false, error: "请求格式必须为 JSON", external_send: false, fact_write: false },
      { status: 415, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await parseJsonWithinLimit(request, 256 * 1024);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "无效的请求体", external_send: false, fact_write: false },
        { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "无法解析 JSON 请求体", external_send: false, fact_write: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  const action = optString(body.action, 40);

  if (action === "set_feishu_perception") {
    if (typeof body.enabled !== "boolean") {
      return NextResponse.json(
        { ok: false, error: "enabled 必须为布尔值", external_send: false, fact_write: false },
        { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    try {
      saveL5BridgeConfig({ feishuEnabled: body.enabled });
      invalidateFeishuPerceptionStatusCache();
      const feishuPerception = await resolveFeishuPerceptionStatus({ forceRefresh: true });
      return NextResponse.json(
        {
          ok: true,
          feishuPerception,
          external_send: false,
          fact_write: false,
        },
        { headers: AUTONOMY_NO_STORE_HEADERS }
      );
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : "保存飞书只读感知设置失败",
          external_send: false,
          fact_write: false,
        },
        { status: 500, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
  }

  if (action === "sync_feishu_perception") {
    try {
      const cfg = readL5BridgeConfig();
      if (!cfg.feishuEnabled) {
        invalidateFeishuPerceptionStatusCache();
        const feishuPerception = await resolveFeishuPerceptionStatus({ forceRefresh: true });
        return NextResponse.json(
          {
            ok: true,
            skipped: true,
            reason: "disabled",
            feishuPerception,
            scanned: { chats: 0, messages: 0, tasks: 0, events: 0 },
            collected: 0,
            emitted: 0,
            buffered: 0,
            external_send: false,
            fact_write: false,
          },
          { headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const target = await ensureEduPiL5DaemonTarget().catch(() => null);
      const fsRes = await collectFeishuSignals(cfg.lookbackHours);
      const syncedAt = new Date().toISOString();
      if (fsRes.auth.authenticated) {
        saveL5BridgeConfig({ lastSyncedAt: syncedAt, feishuLastSyncedAt: syncedAt });
      }
      const events = fsRes.signals
        .map(mapL5BridgeSignalToLocalPerceptionEvent)
        .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev));
      const localIngest =
        events.length > 0
          ? await emitL5PerceptionEvents(events, {
              target,
              triggerCruise: body.triggerCruise !== false,
            })
          : { attempted: 0, emitted: 0, buffered: 0, skipped: 0, failed: 0 };
      invalidateFeishuPerceptionStatusCache();
      const feishuPerception: L5FeishuPerceptionStatus = {
        enabled: true,
        available: fsRes.auth.available,
        authenticated: fsRes.auth.authenticated,
        botAvailable: fsRes.auth.botAvailable,
        userAvailable: fsRes.auth.userAvailable,
        authExpired: fsRes.auth.authExpired === true,
        error: fsRes.auth.error,
        readOnly: true,
        lastSyncedAt: fsRes.auth.authenticated ? syncedAt : cfg.feishuLastSyncedAt ?? null,
      };
      return NextResponse.json(
        {
          ok: true,
          feishuPerception,
          scanned: fsRes.scanned,
          collected: fsRes.signals.length,
          emitted: localIngest.emitted,
          buffered: localIngest.buffered,
          external_send: false,
          fact_write: false,
        },
        { headers: AUTONOMY_NO_STORE_HEADERS }
      );
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : "飞书只读同步失败",
          external_send: false,
          fact_write: false,
        },
        { status: 500, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
  }

  try {
    const target = await ensureEduPiL5DaemonTarget();
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "L5 引擎服务暂不可用", external_send: false, fact_write: false },
        { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    const clientOpts = {
      signal: request.signal,
      baseUrl: target.baseUrl,
      authToken: target.authToken,
    };

    if (action === "approve") {
      const runId = optString(body.runId, 160);
      const decision = optString(body.decision, 24);
      if (!runId || !decision || !ALLOWED_DECISIONS.has(decision)) {
        return NextResponse.json(
          {
            ok: false,
            error: "需要有效的 runId 与 decision（approve/modify/dismiss）",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const feedback = optString(body.feedback, 1000) ?? "";
      const dismissedCategory = optString(body.dismissedCategory, 80);
      const rewrite = typeof body.rewrite === "boolean" ? body.rewrite : undefined;
      const renderDocx = typeof body.renderDocx === "boolean" ? body.renderDocx : undefined;
      if (body.permanentMute !== undefined && typeof body.permanentMute !== "boolean") {
        return NextResponse.json(
          {
            ok: false,
            error: "permanentMute 必须为布尔值",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const permanentMute =
        decision === "dismiss" && body.permanentMute === true ? true : undefined;
      if (decision !== "dismiss" || permanentMute === true) {
        const redactionStatus = await checkRunRedactionStatus(runId, clientOpts);
        if (redactionStatus === "redacted") {
          return NextResponse.json(
            {
              ok: false,
              error: "该历史运行涉及已删除学生，仅允许普通忽略，禁止采纳、修改或静默品类",
              external_send: false,
              fact_write: false,
            },
            { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        if (redactionStatus === "unavailable") {
          return NextResponse.json(
            {
              ok: false,
              error: "无法核验该运行的隐私脱敏状态，已安全拦截变更操作",
              external_send: false,
              fact_write: false,
            },
            { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
      }
      const result = await postL5EngineAction(
        "/approve",
        {
          runId,
          decision,
          feedback,
          ...(dismissedCategory ? { dismissedCategory } : {}),
          ...(permanentMute ? { permanentMute: true } : {}),
          ...(rewrite !== undefined ? { rewrite } : {}),
          ...(renderDocx !== undefined ? { renderDocx } : {}),
        },
        clientOpts
      );
      const allowedDir = allowedReadyPacksDirForCurrentConfig();
      const responseBody: Record<string, unknown> = { ...result.body };
      const rewritten =
        responseBody.rewrittenRun &&
        typeof responseBody.rewrittenRun === "object" &&
        !Array.isArray(responseBody.rewrittenRun)
          ? (responseBody.rewrittenRun as Record<string, unknown>)
          : null;
      if (rewritten?.suspendPayload && typeof rewritten.suspendPayload === "object") {
        const sp = rewritten.suspendPayload as Record<string, unknown>;
        responseBody.rewrittenRun = {
          ...rewritten,
          suspendPayload: {
            ...sp,
            readyPackDocxPath: sanitizeArtifactPath(
              sp.readyPackDocxPath as string | null | undefined,
              ".docx",
              allowedDir
            ),
            readyPackPptxPath: sanitizeArtifactPath(
              sp.readyPackPptxPath as string | null | undefined,
              ".pptx",
              allowedDir
            ),
            readyPackXlsxPath: sanitizeArtifactPath(
              sp.readyPackXlsxPath as string | null | undefined,
              ".xlsx",
              allowedDir
            ),
            readyPackMarkdownPath: sanitizeArtifactPath(
              sp.readyPackMarkdownPath as string | null | undefined,
              ".md",
              allowedDir
            ),
          },
        };
      }
      if (responseBody.output && typeof responseBody.output === "object" && !Array.isArray(responseBody.output)) {
        const outRec = responseBody.output as Record<string, unknown>;
        responseBody.output = {
          ...outRec,
          ...(outRec.readyPackDocxPath !== undefined
            ? {
                readyPackDocxPath: sanitizeArtifactPath(
                  outRec.readyPackDocxPath as string | null | undefined,
                  ".docx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackPptxPath !== undefined
            ? {
                readyPackPptxPath: sanitizeArtifactPath(
                  outRec.readyPackPptxPath as string | null | undefined,
                  ".pptx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackXlsxPath !== undefined
            ? {
                readyPackXlsxPath: sanitizeArtifactPath(
                  outRec.readyPackXlsxPath as string | null | undefined,
                  ".xlsx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackMarkdownPath !== undefined
            ? {
                readyPackMarkdownPath: sanitizeArtifactPath(
                  outRec.readyPackMarkdownPath as string | null | undefined,
                  ".md",
                  allowedDir
                ),
              }
            : {}),
        };
      }

      // Optional workspace commit on teacher approval: strictly routed through Desktop's
      // authoritative local Core single-writer task command (L5 daemon itself stays fact_write=false).
      if (decision === "approve" && result.status === 200 && body.createTask === true) {
        try {
          const scope = await captureEducationWriteScope(request);
          if (scope.mode === "cloud") {
            responseBody.linkedTask = null;
            responseBody.linkedTaskError = "云端工作区暂不自动回挂本地 L5 成品任务";
          } else {
            const clientUuid = deterministicUuidForL5Run(runId);
            const taskId = `teacher-task-${clientUuid}`;
            const rawTitle = optString(body.taskTitle, 200) || "已采纳的 L5 主动备货材料";
            const dueDate = sanitizeOptionalDate(body.dueDate);
            const outObj =
              responseBody.output && typeof responseBody.output === "object"
                ? (responseBody.output as Record<string, unknown>)
                : null;
            const docxName =
              typeof outObj?.readyPackDocxPath === "string"
                ? path.basename(outObj.readyPackDocxPath)
                : "";
            const pptxName =
              typeof outObj?.readyPackPptxPath === "string"
                ? path.basename(outObj.readyPackPptxPath)
                : "";
            const xlsxName =
              typeof outObj?.readyPackXlsxPath === "string"
                ? path.basename(outObj.readyPackXlsxPath)
                : "";
            const mdName =
              typeof outObj?.readyPackMarkdownPath === "string"
                ? path.basename(outObj.readyPackMarkdownPath)
                : "";
            const noteParts = [
              `来源：L5 主动就绪收件箱采纳（runId: ${runId}，external_send=false）`,
              ...(docxName ? [`Word 成品：${docxName}`] : []),
              ...(pptxName ? [`PPT 演示稿：${pptxName}`] : []),
              ...(xlsxName ? [`Excel 公式表：${xlsxName}`] : []),
              ...(mdName ? [`Markdown 预览：${mdName}`] : []),
              ...(optString(body.taskNote, 500) ? [optString(body.taskNote, 500)!] : []),
            ];
            const task = {
              task_id: taskId,
              title: rawTitle,
              due_date: dueDate,
              note: noteParts.join("\n").slice(0, 1000),
              preparation_source: null,
            };
            const sourceId = `desktop-task-create-${clientUuid}`;
            const command = {
              command_type: "create_task",
              source: {
                source_id: sourceId,
                source_kind: "teacher_message",
                source_hash: taskBoardContentHash(task),
                evidence_ids: [`evidence-${sourceId}`],
              },
              task,
            } as TaskBoardCommand;
            const cmdRes = await issueTaskBoardCommand(command, {
              envelopeOptions: { idempotencyKey: `create-${clientUuid}` },
            });
            const artifactReg = await registerApprovedL5TaskArtifacts({
              taskId,
              clientUuid,
              artifactNames: [docxName, pptxName, xlsxName, mdName].filter(Boolean),
              clientOpts,
            }).catch((regErr) => ({
              artifacts: [],
              warnings: [regErr instanceof Error ? regErr.message : "产物关联暂不可用"],
            }));
            responseBody.linkedTask = {
              taskId,
              title: rawTitle,
              replayed: Boolean(cmdRes.replayed),
              artifacts: artifactReg.artifacts,
              ...(artifactReg.warnings.length > 0
                ? { artifactWarning: artifactReg.warnings.join("；") }
                : {}),
            };
          }
        } catch (linkErr) {
          responseBody.linkedTask = null;
          responseBody.linkedTaskError =
            linkErr instanceof Error ? linkErr.message : "任务回挂暂不可用";
        }
      }

      return NextResponse.json(responseBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "run_cycle") {
      const payload: Record<string, unknown> = {};
      const runTag = optString(body.runTag, 80);
      const nowIso = optString(body.nowIso, 48);
      if (runTag) payload.runTag = runTag;
      if (nowIso) payload.nowIso = nowIso;
      if (typeof body.renderDocx === "boolean") payload.renderDocx = body.renderDocx;
      if (body.questionBankContext !== undefined) {
        const sanitizedQb = sanitizeQuestionBankContextInput(body.questionBankContext);
        if (!sanitizedQb) {
          return NextResponse.json(
            {
              ok: false,
              error: "无效的题库只读上下文（仅允许 jyeoo/yoyoai/21cnjy 且不含密钥）",
              external_send: false,
              fact_write: false,
            },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        payload.questionBankContext = sanitizedQb;
      } else {
        const resolvedCfg = resolveAutoSupervisedL5Config();
        if (resolvedCfg.mode === "supervised" && resolvedCfg.dataRoot) {
          const autoQb = buildSanitizedL5QuestionBankContext(resolvedCfg.dataRoot);
          if (autoQb && autoQb.providers.some((p) => p.connected)) {
            payload.questionBankContext = autoQb;
          }
        }
      }
      const result = await postL5EngineAction("/cycle", payload, clientOpts);
      const allowedDir = allowedReadyPacksDirForCurrentConfig();
      const cycleBody: Record<string, unknown> = { ...result.body };
      if (
        cycleBody.suspendPayload &&
        typeof cycleBody.suspendPayload === "object" &&
        !Array.isArray(cycleBody.suspendPayload)
      ) {
        const sanitizedSp = sanitizeSuspendPayloadArtifacts(
          cycleBody.suspendPayload as Record<string, unknown>,
          allowedDir
        );
        cycleBody.suspendPayload = sanitizedSp;

        // Opt-in low-risk local auto-task commit (strictly undoable local single-writer, NEVER cloud, NEVER external_send).
        if (
          body.autoCommitLowRiskTask === true &&
          result.status === 200 &&
          cycleBody.ok === true &&
          cycleBody.status === "suspended" &&
          typeof cycleBody.runId === "string" &&
          cycleBody.runId.trim().length > 0 &&
          isServerVerifiedAutoTaskEligible(sanitizedSp)
        ) {
          try {
            const scope = await captureEducationWriteScope(request);
            if (scope.mode === "cloud") {
              cycleBody.autoCommittedTask = null;
              cycleBody.autoCommittedTaskError = "云端工作区不自动创建本地 L5 任务";
            } else {
              const autoRunId = cycleBody.runId.trim();
              const { clientUuid, taskId, title, dueDate, artifactNames, command } =
                buildL5AutoCommittedTaskPayload(autoRunId, sanitizedSp);
              const cmdRes = await issueTaskBoardCommand(command, {
                envelopeOptions: { idempotencyKey: `create-${clientUuid}` },
              });
              rememberBoundedRunId(BACKGROUND_AUTO_TASK_CREATED_RUN_IDS, autoRunId);
              const artifactReg = await registerApprovedL5TaskArtifacts({
                taskId,
                clientUuid,
                artifactNames,
                clientOpts,
              }).catch((regErr) => ({
                artifacts: [],
                warnings: [regErr instanceof Error ? regErr.message : "产物关联暂不可用"],
              }));
              recordLinkedArtifactsForRun(autoRunId, clientUuid, artifactNames, artifactReg.artifacts);
              if (artifactReg.warnings.length === 0) {
                rememberBoundedRunId(BACKGROUND_AUTO_COMMITTED_RUN_IDS, autoRunId);
                BACKGROUND_AUTO_LINKED_ARTIFACTS_BY_RUN.delete(autoRunId);
              }
              cycleBody.autoCommittedTask = {
                taskId,
                title,
                dueDate,
                undoable: true,
                idempotent: true,
                created: !cmdRes.replayed,
                replayed: Boolean(cmdRes.replayed),
                artifacts: artifactReg.artifacts,
                warnings: artifactReg.warnings,
                external_send: false,
              };
            }
          } catch (autoErr) {
            cycleBody.autoCommittedTask = null;
            cycleBody.autoCommittedTaskError =
              autoErr instanceof Error ? autoErr.message : "低风险自动建任务暂不可用";
          }
        }
      }
      return NextResponse.json(cycleBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "manage_preference") {
      const operation = optString(body.operation, 32);
      const badReq = (error: string) =>
        NextResponse.json(
          { ok: false, error, external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      if (body.className !== undefined && body.className !== null && typeof body.className !== "string") {
        return badReq("无效的班级范围");
      }
      if (body.subject !== undefined && body.subject !== null && typeof body.subject !== "string") {
        return badReq("无效的学科范围");
      }
      const prefClassName = optString(body.className, 48);
      const prefSubject = optString(body.subject, 32);

      if (operation === "upsert") {
        const kind = optString(body.kind, 64);
        if (!kind || !ALLOWED_PREF_KINDS.has(kind)) {
          return badReq("不支持的偏好类型");
        }
        if (body.scope !== undefined && body.scope !== null && typeof body.scope !== "string") {
          return badReq("不支持的偏好作用域");
        }
        const scope = optString(body.scope, 48);
        if (scope && !ALLOWED_MEMORY_SCOPES.has(scope)) {
          return badReq("不支持的偏好作用域");
        }
        if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
          return badReq("偏好备注必须为文本");
        }
        const rawNote = typeof body.note === "string" ? body.note.trim() : "";
        if (rawNote.length > 400) {
          return badReq("偏好备注长度不能超过 400 字");
        }
        let value: string | number | boolean | null | undefined;
        if (kind === "feedback_note") {
          if (!rawNote && body.value !== undefined && typeof body.value !== "string") {
            return badReq("请输入 2～400 字的偏好说明");
          }
          const text = rawNote || (typeof body.value === "string" ? body.value.trim() : "");
          if (text.length < 2 || text.length > 400) {
            return badReq("请输入 2～400 字的偏好说明");
          }
          value = text;
        } else if (kind === "tone") {
          const t = optString(body.value, 40);
          if (!t || !ALLOWED_TONES.has(t)) return badReq("无效的语气偏好");
          value = t;
        } else if (kind === "structure_style") {
          const s = optString(body.value, 40);
          if (!s || !ALLOWED_STRUCTURE_STYLES.has(s)) return badReq("无效的结构偏好");
          value = s;
        } else if (kind === "max_parent_outline_bullets") {
          if (body.value === null || body.value === "") {
            value = null;
          } else {
            const n = parseStrictSafeInt(body.value);
            if (n === null || n < 1 || n > 10) {
              return badReq("分生提纲要点上限需为 1～10 的整数");
            }
            value = n;
          }
        } else if (kind === "max_dm_reply_chars") {
          if (body.value === null || body.value === "") {
            value = null;
          } else {
            const n = parseStrictSafeInt(body.value);
            if (n === null || n < 60 || n > 500) {
              return badReq("私信回复字数上限需为 60～500 的整数");
            }
            value = n;
          }
        } else if (kind === "forbidden_phrase") {
          const phrase = typeof body.value === "string" ? body.value.trim() : "";
          if (phrase.length < 2 || phrase.length > 24) {
            return badReq("禁用词长度需为 2～24 字");
          }
          value = phrase;
        } else if (kind === "preferred_angle") {
          const angle = typeof body.value === "string" ? body.value.trim() : "";
          if (angle.length < 2 || angle.length > 60) {
            return badReq("常用切入点长度需为 2～60 字");
          }
          value = angle;
        } else if (kind === "suppress_exam_suggestions_friday_afternoon") {
          if (typeof body.value !== "boolean") {
            return badReq("周五下午测验静默开关需为布尔值");
          }
          value = body.value;
        }

        const result = await postL5EngineAction(
          "/preferences",
          {
            action: "upsert",
            kind,
            ...(value !== undefined ? { value } : {}),
            ...(scope ? { scope } : {}),
            ...(rawNote ? { note: rawNote } : {}),
            ...(prefClassName ? { className: prefClassName } : {}),
            ...(prefSubject ? { subject: prefSubject } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      if (operation === "delete") {
        const hasMemoryId = body.memoryId !== undefined && body.memoryId !== null;
        if (body.prefKey !== undefined && body.prefKey !== null && typeof body.prefKey !== "string") {
          return badReq("无效的偏好键");
        }
        if (
          body.prefValue !== undefined &&
          body.prefValue !== null &&
          typeof body.prefValue !== "string"
        ) {
          return badReq("偏好值必须为文本");
        }
        const prefKey = optString(body.prefKey, 64);
        const prefValue = optString(body.prefValue, 400);
        if (prefValue && !prefKey) {
          return badReq("指定偏好值时必须提供偏好键");
        }
        if (!hasMemoryId && !prefKey) {
          return badReq("需要指定待删除的记忆 ID 或偏好项");
        }
        let memoryId: number | undefined;
        if (hasMemoryId) {
          const parsedId = parseStrictSafeInt(body.memoryId);
          if (parsedId === null || parsedId <= 0) {
            return badReq("无效的记忆 ID");
          }
          memoryId = parsedId;
        }
        if (prefKey) {
          if (!ALLOWED_PREF_DELETE_KEYS.has(prefKey)) {
            return badReq("不支持删除该偏好键");
          }
          if (VALUE_REQUIRED_DELETE_KEYS.has(prefKey) && !prefValue) {
            return badReq("删除该偏好项时必须提供具体值");
          }
        }
        const result = await postL5EngineAction(
          "/preferences",
          {
            action: "delete",
            ...(memoryId !== undefined ? { memoryId } : {}),
            ...(prefKey ? { prefKey } : {}),
            ...(prefValue ? { prefValue } : {}),
            ...(prefClassName ? { className: prefClassName } : {}),
            ...(prefSubject ? { subject: prefSubject } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      if (operation === "restore_category") {
        // Allow both canonical Wave C categories and previously persisted legacy identifiers
        // (e.g. "parent_meeting", "exam_prep"); daemon validates against known + stored dismissals.
        const category = optString(body.category, 80);
        if (!category || !/^[a-zA-Z0-9_:-]{1,80}$/.test(category)) {
          return badReq("无效的待恢复类别");
        }
        const result = await postL5EngineAction(
          "/preferences",
          {
            action: "restore_category",
            category,
            ...(prefClassName ? { className: prefClassName } : {}),
            ...(prefSubject ? { subject: prefSubject } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      return badReq("不支持的偏好操作（upsert/delete/restore_category）");
    }

    if (action === "ingest_perception") {
      const triggerCruise =
        typeof body.triggerCruise === "boolean" ? body.triggerCruise : undefined;
      if (Array.isArray(body.events)) {
        if (body.events.length === 0 || body.events.length > 50) {
          return NextResponse.json(
            {
              ok: false,
              error: "批量外部感知事件数量需在 1～50 条之间",
              external_send: false,
              fact_write: false,
            },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        const validEvents: Array<Record<string, unknown>> = [];
        for (const item of body.events) {
          const ev =
            item && typeof item === "object" && !Array.isArray(item)
              ? (item as Record<string, unknown>)
              : null;
          const evSource = ev ? optString(ev.source, 48) : undefined;
          const evContent = ev ? optString(ev.content, 2000) : undefined;
          if (!ev || !evSource || !ALLOWED_PERCEPTION_SOURCES.has(evSource) || !evContent) {
            return NextResponse.json(
              {
                ok: false,
                error: "批量感知事件中包含无效条目（需合法 source + content）",
                external_send: false,
                fact_write: false,
              },
              { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
            );
          }
          validEvents.push(ev);
        }
        const result = await postL5EngineAction(
          "/perception/ingest",
          {
            events: validEvents,
            ...(triggerCruise !== undefined ? { triggerCruise } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }
      const rawEvent =
        body.event && typeof body.event === "object" && !Array.isArray(body.event)
          ? (body.event as Record<string, unknown>)
          : null;
      const source = rawEvent ? optString(rawEvent.source, 48) : undefined;
      const content = rawEvent ? optString(rawEvent.content, 2000) : undefined;
      if (!rawEvent || !source || !ALLOWED_PERCEPTION_SOURCES.has(source) || !content) {
        return NextResponse.json(
          {
            ok: false,
            error: "需要合法的外部感知事件（source + content）",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const result = await postL5EngineAction(
        "/perception/ingest",
        {
          event: rawEvent,
          ...(triggerCruise !== undefined ? { triggerCruise } : {}),
        },
        clientOpts
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "set_autonomy") {
      const category = optString(body.category, 64);
      const tier = optString(body.tier, 32);
      const note = optString(body.note, 240);
      if (!category || !ALLOWED_DELIVERABLE_CATEGORIES.has(category)) {
        return NextResponse.json(
          { ok: false, error: "无效的备货类别", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (!tier || !ALLOWED_AUTONOMY_TIERS.has(tier)) {
        return NextResponse.json(
          { ok: false, error: "无效的自治档位", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (tier === "auto_task_low_risk" && !ALLOWED_AUTO_TASK_CATEGORIES.has(category)) {
        return NextResponse.json(
          {
            ok: false,
            error: "该类别涉及家长沟通或教务上报，严禁开启低风险自动建任务",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const result = await postL5EngineAction(
        "/autonomy",
        { category, tier, ...(note ? { note } : {}) },
        clientOpts
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "update_budget") {
      const patch: Record<string, number> = {};
      const bounds: Array<[string, number, number]> = [
        ["dailyTokenCap", 1000, 50_000_000],
        ["monthlyTokenCap", 1000, 500_000_000],
        ["dailyStrongCallCap", 0, 5000],
        ["degradeToCheapAtPct", 10, 100],
      ];
      for (const [key, min, max] of bounds) {
        if (body[key] === undefined) continue;
        const n = parseStrictSafeInt(body[key]);
        if (n === null || n < min || n > max) {
          return NextResponse.json(
            {
              ok: false,
              error: `预算参数 ${key} 需为 ${min}～${max} 之间的整数`,
              external_send: false,
              fact_write: false,
            },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        patch[key] = n;
      }
      if (Object.keys(patch).length === 0) {
        return NextResponse.json(
          { ok: false, error: "至少需要提供一个预算配置项", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (
        patch.dailyTokenCap !== undefined &&
        patch.monthlyTokenCap !== undefined &&
        patch.monthlyTokenCap < patch.dailyTokenCap
      ) {
        return NextResponse.json(
          { ok: false, error: "月度 Token 上限不能低于每日上限", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const result = await postL5EngineAction("/budget", patch, clientOpts);
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "manage_chain") {
      const operation = optString(body.operation, 32);
      const chainId = optString(body.chainId, 160);
      const stageKey = optString(body.stageKey, 80);
      if (!chainId || !operation || !ALLOWED_CHAIN_OPERATIONS.has(operation)) {
        return NextResponse.json(
          { ok: false, error: "需要有效的 chainId 与操作类型", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (operation !== "suppress_chain" && !stageKey) {
        return NextResponse.json(
          { ok: false, error: "阶段操作需要提供 stageKey", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const result = await postL5EngineAction(
        "/chains",
        { action: operation, chainId, ...(stageKey ? { stageKey } : {}) },
        clientOpts
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "replay_run") {
      const sourceRunId = optString(body.sourceRunId, 160);
      if (!sourceRunId) {
        return NextResponse.json(
          { ok: false, error: "需要有效的 sourceRunId", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const redactionStatus = await checkRunRedactionStatus(sourceRunId, clientOpts);
      if (redactionStatus === "redacted") {
        return NextResponse.json(
          {
            ok: false,
            error: "该历史运行涉及已删除学生，为保护隐私禁止重放",
            external_send: false,
            fact_write: false,
          },
          { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (redactionStatus === "unavailable") {
        return NextResponse.json(
          {
            ok: false,
            error: "无法核验该运行的隐私脱敏状态，已安全拦截重放操作",
            external_send: false,
            fact_write: false,
          },
          { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const replayPayload: Record<string, unknown> = { sourceRunId };
      const runId = optString(body.runId, 120);
      const revisionFeedback = optString(body.revisionFeedback, 800);
      if (runId) replayPayload.runId = runId;
      if (revisionFeedback) replayPayload.revisionFeedback = revisionFeedback;
      if (typeof body.renderDocx === "boolean") replayPayload.renderDocx = body.renderDocx;
      if (body.questionBankContext !== undefined) {
        const sanitizedQb = sanitizeQuestionBankContextInput(body.questionBankContext);
        if (!sanitizedQb) {
          return NextResponse.json(
            { ok: false, error: "无效的题库只读上下文", external_send: false, fact_write: false },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        replayPayload.questionBankContext = sanitizedQb;
      }
      const result = await postL5EngineAction("/replay", replayPayload, clientOpts);
      const allowedDir = allowedReadyPacksDirForCurrentConfig();
      const replayBody: Record<string, unknown> = { ...result.body };
      if (
        replayBody.suspendPayload &&
        typeof replayBody.suspendPayload === "object" &&
        !Array.isArray(replayBody.suspendPayload)
      ) {
        replayBody.suspendPayload = sanitizeSuspendPayloadArtifacts(
          replayBody.suspendPayload as Record<string, unknown>,
          allowedDir
        );
      }
      return NextResponse.json(replayBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "manage_skill") {
      const operation = optString(body.operation, 24);
      if (!operation || !ALLOWED_SKILL_OPERATIONS.has(operation)) {
        return NextResponse.json(
          { ok: false, error: "不支持的技能操作类型", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const payload: Record<string, unknown> = { action: operation };
      if (operation === "propose") {
        if (body.category !== undefined && body.category !== null && typeof body.category !== "string") {
          return NextResponse.json(
            { ok: false, error: "无效的技能作用域类别", external_send: false, fact_write: false },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        const rawCat = typeof body.category === "string" && body.category.trim() ? optString(body.category, 64) : undefined;
        if (rawCat !== undefined && !ALLOWED_MEMORY_SCOPES.has(rawCat)) {
          return NextResponse.json(
            { ok: false, error: "无效的技能作用域类别", external_send: false, fact_write: false },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        if (rawCat) payload.category = rawCat;
        const title = optString(body.title, 80);
        const description = optString(body.description, 240);
        if (title) payload.title = title;
        if (description) payload.description = description;
        if (body.rules !== undefined) {
          if (!Array.isArray(body.rules) || body.rules.length === 0 || body.rules.length > 12) {
            return NextResponse.json(
              { ok: false, error: "规则条目需为 1～12 条文本", external_send: false, fact_write: false },
              { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
            );
          }
          const rules = body.rules
            .map((r) => optString(r, 240))
            .filter((r): r is string => Boolean(r && r.length >= 2));
          if (rules.length === 0) {
            return NextResponse.json(
              { ok: false, error: "至少需要 1 条有效规则文本", external_send: false, fact_write: false },
              { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
            );
          }
          payload.rules = rules;
        }
      } else {
        const proposalId = optString(body.proposalId, 120);
        if (!proposalId) {
          return NextResponse.json(
            { ok: false, error: "需要有效的 proposalId", external_send: false, fact_write: false },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        payload.proposalId = proposalId;
      }
      const result = await postL5EngineAction("/skills", payload, clientOpts);
      if (result.status >= 200 && result.status < 300 && operation !== "propose") {
        bumpL5SkillResourceEpoch();
      }
      const skillBody: Record<string, unknown> = { ...result.body };
      if (skillBody.proposal !== undefined) {
        skillBody.proposal = sanitizeSingleSkillProposalForResponse(skillBody.proposal);
      }
      if (Array.isArray(skillBody.proposals)) {
        skillBody.proposals = sanitizeSkillProposalsForResponse(skillBody.proposals);
      }
      if (Array.isArray(skillBody.createdProposals)) {
        skillBody.createdProposals = sanitizeSkillProposalsForResponse(skillBody.createdProposals);
      }
      return NextResponse.json(skillBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "distill_preferences") {
      if (!Array.isArray(body.cues) || body.cues.length === 0 || body.cues.length > 20) {
        return NextResponse.json(
          { ok: false, error: "习惯线索需为 1～20 条文本", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const cues = body.cues
        .map((c) => optString(c, 400))
        .filter((c): c is string => Boolean(c && c.length >= 2));
      if (cues.length === 0) {
        return NextResponse.json(
          { ok: false, error: "未检测到有效习惯线索文本", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (body.category !== undefined && body.category !== null && typeof body.category !== "string") {
        return NextResponse.json(
          { ok: false, error: "无效的蒸馏作用域类别", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const rawCat = typeof body.category === "string" && body.category.trim() ? optString(body.category, 64) : undefined;
      if (rawCat !== undefined && !ALLOWED_MEMORY_SCOPES.has(rawCat)) {
        return NextResponse.json(
          { ok: false, error: "无效的蒸馏作用域类别", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const title = optString(body.title, 80);
      const result = await postL5EngineAction(
        "/preferences/distill",
        {
          cues,
          ...(rawCat ? { category: rawCat } : {}),
          ...(body.createProposal === true ? { createProposal: true } : {}),
          ...(title ? { title } : {}),
        },
        clientOpts
      );
      const distillBody: Record<string, unknown> = { ...result.body };
      if (distillBody.proposal !== undefined) {
        distillBody.proposal = sanitizeSingleSkillProposalForResponse(distillBody.proposal);
      }
      if (Array.isArray(distillBody.proposals)) {
        distillBody.proposals = sanitizeSkillProposalsForResponse(distillBody.proposals);
      }
      return NextResponse.json(distillBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "record_implicit_feedback") {
      const ALLOWED_IMPLICIT_SOURCES = new Set([
        "inline_edit",
        "chat_distill",
        "rsi_mirror",
        "teacher_feedback",
        "morning_desk",
        "continue_in_chat",
      ]);
      const source = optString(body.source, 40);
      if (!source || !ALLOWED_IMPLICIT_SOURCES.has(source)) {
        return NextResponse.json(
          { ok: false, error: "无效的隐式反馈来源", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const rawCat =
        typeof body.category === "string" && body.category.trim()
          ? optString(body.category, 64)
          : "global";
      if (rawCat && !ALLOWED_MEMORY_SCOPES.has(rawCat)) {
        return NextResponse.json(
          { ok: false, error: "无效的反馈类别", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const decision = optString(body.decision, 20);
      if (decision && !ALLOWED_DECISIONS.has(decision)) {
        return NextResponse.json(
          { ok: false, error: "无效的决策类型", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (body.className !== undefined && body.className !== null && typeof body.className !== "string") {
        return NextResponse.json(
          { ok: false, error: "无效的班级范围", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (body.subject !== undefined && body.subject !== null && typeof body.subject !== "string") {
        return NextResponse.json(
          { ok: false, error: "无效的学科范围", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      if (body.requestId !== undefined && body.requestId !== null) {
        if (typeof body.requestId !== "string" || body.requestId.trim().length > 512) {
          return NextResponse.json(
            { ok: false, error: "无效的幂等请求标识 requestId", external_send: false, fact_write: false },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
      }
      const fbClassName = optString(body.className, 48);
      const fbSubject = optString(body.subject, 32);
      const requestId = optString(body.requestId, 512);
      const runId = optString(body.runId, 120);
      const originalText = optString(body.originalText, 4000);
      const editedText = optString(body.editedText, 4000);
      const feedbackText = optString(body.feedbackText, 1000);
      const result = await postL5EngineAction(
        "/feedback/implicit",
        {
          source,
          ...(rawCat ? { category: rawCat } : {}),
          ...(fbClassName ? { className: fbClassName } : {}),
          ...(fbSubject ? { subject: fbSubject } : {}),
          ...(requestId ? { requestId } : {}),
          ...(runId ? { runId } : {}),
          ...(originalText ? { originalText } : {}),
          ...(editedText ? { editedText } : {}),
          ...(feedbackText ? { feedbackText } : {}),
          ...(decision ? { decision } : {}),
        },
        clientOpts
      );
      const fbBody: Record<string, unknown> = { ...result.body };
      if (Array.isArray(fbBody.proposals)) {
        fbBody.proposals = sanitizeSkillProposalsForResponse(fbBody.proposals);
      }
      if (Array.isArray(fbBody.createdProposals)) {
        fbBody.createdProposals = sanitizeSkillProposalsForResponse(fbBody.createdProposals);
      }
      return NextResponse.json(fbBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "archive_stale") {
      const maxAgeHours =
        typeof body.maxAgeHours === "number" && Number.isFinite(body.maxAgeHours)
          ? Math.max(0, Math.min(720, Math.round(body.maxAgeHours)))
          : 72;
      const result = await postL5EngineAction(
        "/runs/archive-stale",
        { maxAgeHours },
        clientOpts
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    return NextResponse.json(
      { ok: false, error: "不支持的操作类型", external_send: false, fact_write: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "L5 引擎服务暂不可用",
        external_send: false,
        fact_write: false,
      },
      { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
}
