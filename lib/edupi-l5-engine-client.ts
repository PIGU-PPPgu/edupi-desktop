/**
 * Loopback-only HTTP client for EduPi Core L5 Engine Resident Daemon (`packages/l5-engine`).
 *
 * Security invariants:
 * - Strictly loopback only (`127.0.0.1` / `localhost` / `::1`)
 * - Graceful offline fallback (`connected: false`) so Desktop UI never crashes when daemon is off
 * - Hard `external_send: false`, `fact_write: false`
 */

export interface L5TokenTierStats {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostRmb: number;
  durationMs: number;
}

export interface L5TokenSummary {
  maxTokensPerCycle?: number;
  totalTokens?: number;
  totalCostRmb?: number;
  withinBudget?: boolean;
  byTier?: Record<string, L5TokenTierStats>;
}

export type L5DeliverableCategory =
  | "parent_meeting_pack"
  | "admin_followup_table"
  | "exam_prep_review"
  | "lesson_prep"
  | "parent_dm_reply"
  | "weekly_class_brief";

export interface L5CopyableDraftItem {
  id: string;
  category: string;
  label: string;
  recipientHint?: string;
  text: string;
  external_send: false;
}

export interface L5TeacherStyleProfile {
  tone: string;
  structureStyle: string;
  maxParentOutlineBullets: number | null;
  maxDmReplyChars: number | null;
  forbiddenPhrases: string[];
  preferredAngles: string[];
  suppressExamSuggestionsFridayAfternoon: boolean;
  dismissedCategories: string[];
}

export interface L5StyleMemoryItem {
  id: number;
  teacherId: string;
  scope: string;
  polarity: "prefer" | "avoid" | "rule";
  summary: string;
  sourceFeedback: string;
  decision: string;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface L5MathVerificationItem {
  kind: string;
  expression: string;
  status: "verified" | "mismatch" | "unverifiable";
  engine: "pure_js_exact" | "sympy_sandbox";
  detail: string;
}

export interface L5MathVerificationReport {
  ok: boolean;
  mode: "sympy_sandbox" | "pure_js_exact" | "skipped_no_math";
  sympyAvailable: boolean;
  sympyVersion?: string | null;
  checkedCount: number;
  verifiedCount: number;
  mismatchCount: number;
  unverifiableCount: number;
  items: L5MathVerificationItem[];
}

export interface L5AppliedSkill {
  id: string;
  title: string;
  source: "builtin_core" | "teacher_crystallized";
  category: string;
  cue: string;
}

export type L5QuestionBankProviderId = "jyeoo" | "yoyoai" | "21cnjy";

export interface L5QuestionBankProviderStatus {
  id: L5QuestionBankProviderId;
  label: string;
  connected: boolean;
  statusText?: string;
}

export interface L5QuestionBankHint {
  providerId: L5QuestionBankProviderId;
  topic: string;
  title: string;
  difficulty?: string;
  sourceId?: string;
}

export interface L5QuestionBankContext {
  providers: L5QuestionBankProviderStatus[];
  candidateHints: L5QuestionBankHint[];
}

export interface L5SkillCatalogSummary {
  totalCount: number;
  builtinCount: number;
  crystallizedCount: number;
}

export interface L5SuspendPayload {
  workflowNotice: string;
  teacherId: string;
  primaryCategory?: string | null;
  deliverableTypes?: string[];
  copyableDrafts?: L5CopyableDraftItem[];
  appliedStyleMemoryIds?: number[];
  revision?: number;
  parentRunId?: string | null;
  revisionFeedback?: string | null;
  preparedCount: number;
  interceptedCount: number;
  readyPackDocxPath: string | null;
  readyPackMarkdownPath?: string | null;
  readyPackPptxPath?: string | null;
  readyPackXlsxPath?: string | null;
  docxVerified: boolean;
  pptxVerified?: boolean;
  xlsxVerified?: boolean;
  pptxSlideCount?: number;
  xlsxSheetCount?: number;
  xlsxFormulaCount?: number;
  mathVerification?: L5MathVerificationReport;
  appliedSkills?: L5AppliedSkill[];
  questionBankHints?: L5QuestionBankHint[];
  readySummary: string[];
  studentOutlineBulletCounts: Record<string, number>;
  gvrVerified: boolean;
  gvrIssues?: string[];
  tokenSummary?: L5TokenSummary;
  external_send: false;
  fact_write: false;
}

export interface L5PendingApprovalItem {
  runId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  suspendPayload: L5SuspendPayload | null;
}

export interface L5LearnedPreferences {
  maxParentOutlineBullets: number | null;
  suppressExamSuggestionsFridayAfternoon: boolean;
  dismissedCategories: string[];
  recentFeedbackNotes: string[];
}

export interface L5TraceSummary {
  traceId: string;
  spanId: string;
  name: string;
  spanType: string;
  status: string;
  startedAt: string;
  endedAt: string | null;
}

export interface L5TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string | null;
  name: string;
  spanType: string;
  startedAt: string;
  endedAt?: string | null;
  error?: unknown;
}

export interface L5EngineInboxSnapshot {
  ok: boolean;
  connected: boolean;
  mode?: string;
  modelInfo?: {
    mode: string;
    apiProtocol?: string;
    cheapModelId: string;
    strongModelId: string;
    hasCustomHeaders?: boolean;
    fallbackReason?: string;
  };
  quietHoursActive?: boolean;
  inFlight?: boolean;
  lastCycleAt?: string | null;
  pendingApprovals: L5PendingApprovalItem[];
  recentCompleted: Array<{
    runId: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    output?: {
      status?: string;
      deliverableTypes?: string[];
      copyableDrafts?: L5CopyableDraftItem[];
      appliedStyleMemoryIds?: number[];
      revision?: number;
      parentRunId?: string | null;
      revisionFeedback?: string | null;
      preparedCount?: number;
      interceptedCount?: number;
      readyPackDocxPath?: string | null;
      readyPackMarkdownPath?: string | null;
      readyPackPptxPath?: string | null;
      readyPackXlsxPath?: string | null;
      docxVerified?: boolean;
      pptxVerified?: boolean;
      xlsxVerified?: boolean;
      pptxSlideCount?: number;
      xlsxSheetCount?: number;
      xlsxFormulaCount?: number;
      mathVerification?: L5MathVerificationReport;
      appliedSkills?: L5AppliedSkill[];
      questionBankHints?: L5QuestionBankHint[];
      interceptedItems?: Array<{ id: string; title: string; reason: string }>;
      studentOutlineBulletCounts?: Record<string, number>;
    } | null;
  }>;
  learnedPreferences: L5LearnedPreferences;
  styleProfile?: L5TeacherStyleProfile;
  styleMemories?: L5StyleMemoryItem[];
  skillCatalogSummary?: L5SkillCatalogSummary;
  questionBankProviders?: L5QuestionBankProviderStatus[];
  perceptionSummary?: {
    coreCalendarCount: number;
    coreStudentCount: number;
    externalInboxTotal: number;
    externalBySource: Record<string, number>;
    webIntelAlertsMerged: number;
    zhixueLiveSnapshotStudents?: number;
    zhixueLiveAlertsMerged?: number;
    zhixueLiveSyncedAt?: string | null;
    zhixueLiveStale?: boolean;
    zhixueMemoryAlertsMerged?: number;
    zhixueMemoryAsOf?: string | null;
    zhixueMemoryStale?: boolean;
  };
  recentTraces: L5TraceSummary[];
  sqliteStats?: {
    workflowSnapshots: number;
    threads: number;
    messages: number;
    spans: number;
    teacherPreferences: number;
    styleMemories?: number;
  };
  external_send: false;
  fact_write: false;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function resolveL5EngineBaseUrl(
  env: Record<string, string | undefined> = process.env
): string {
  const raw = (env.EDUPI_L5_ENGINE_URL || "http://127.0.0.1:30361").trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("l5_engine_url_invalid_protocol");
  }
  const normalizedHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!LOOPBACK_HOSTS.has(normalizedHost)) {
    throw new Error("l5_engine_url_loopback_only");
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error("l5_engine_url_credentials_forbidden");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function emptyOfflineL5Inbox(): L5EngineInboxSnapshot {
  return {
    ok: true,
    connected: false,
    pendingApprovals: [],
    recentCompleted: [],
    learnedPreferences: {
      maxParentOutlineBullets: null,
      suppressExamSuggestionsFridayAfternoon: false,
      dismissedCategories: [],
      recentFeedbackNotes: [],
    },
    recentTraces: [],
    external_send: false,
    fact_write: false,
  };
}

function daemonAuthHeaders(authToken?: string, extra?: Record<string, string>): Record<string, string> {
  return {
    ...(extra ?? {}),
    ...(authToken ? { "x-edupi-l5-token": authToken } : {}),
  };
}

export async function fetchL5EngineInbox(options: {
  signal?: AbortSignal;
  timeoutMs?: number;
  baseUrl?: string;
  authToken?: string;
} = {}): Promise<L5EngineInboxSnapshot> {
  const baseUrl = options.baseUrl || resolveL5EngineBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${baseUrl}/inbox`, {
      method: "GET",
      headers: daemonAuthHeaders(options.authToken),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return emptyOfflineL5Inbox();
    const data = (await res.json()) as Partial<L5EngineInboxSnapshot>;
    return {
      ...emptyOfflineL5Inbox(),
      ...data,
      ok: true,
      connected: true,
      pendingApprovals: Array.isArray(data.pendingApprovals) ? data.pendingApprovals : [],
      recentCompleted: Array.isArray(data.recentCompleted) ? data.recentCompleted : [],
      recentTraces: Array.isArray(data.recentTraces) ? data.recentTraces : [],
      ...(data.styleProfile && typeof data.styleProfile === "object"
        ? { styleProfile: data.styleProfile }
        : {}),
      ...(Array.isArray(data.styleMemories) ? { styleMemories: data.styleMemories } : {}),
      external_send: false,
      fact_write: false,
    };
  } catch {
    return emptyOfflineL5Inbox();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export async function fetchL5EngineTrace(
  traceId: string,
  options: { signal?: AbortSignal; timeoutMs?: number; baseUrl?: string; authToken?: string } = {}
): Promise<{ ok: boolean; trace?: { traceId: string; spans: L5TraceSpan[] }; error?: string }> {
  const baseUrl = options.baseUrl || resolveL5EngineBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${baseUrl}/traces/${encodeURIComponent(traceId)}`, {
      method: "GET",
      headers: daemonAuthHeaders(options.authToken),
      signal: controller.signal,
      cache: "no-store",
    });
    const data = (await res.json()) as { ok?: boolean; trace?: { traceId: string; spans: L5TraceSpan[] }; error?: string };
    return { ok: res.ok && Boolean(data.ok), trace: data.trace, error: data.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "trace_unavailable" };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export const L5_ARTIFACT_FILENAME_RE = /^[\p{L}\p{N}._-]+\.(docx|pptx|xlsx|md)$/u;

export function l5ArtifactContentType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (lower.endsWith(".pptx")) {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  return "text/markdown; charset=utf-8";
}

export function isZipBackedL5Artifact(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith(".docx") || lower.endsWith(".pptx") || lower.endsWith(".xlsx");
}

export function hasPkZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export async function fetchL5EngineArtifact(
  fileName: string,
  options: { signal?: AbortSignal; timeoutMs?: number; baseUrl?: string; authToken?: string } = {}
): Promise<{
  ok: boolean;
  status: number;
  bytes?: Uint8Array;
  contentType?: string;
  fileName?: string;
  error?: string;
}> {
  const clean = fileName.trim();
  if (!L5_ARTIFACT_FILENAME_RE.test(clean) || clean.includes("..")) {
    return { ok: false, status: 400, error: "invalid_artifact_filename" };
  }
  const baseUrl = options.baseUrl || resolveL5EngineBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${baseUrl}/artifacts/${encodeURIComponent(clean)}`, {
      method: "GET",
      headers: daemonAuthHeaders(options.authToken),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: "artifact_not_found" };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (isZipBackedL5Artifact(clean) && !hasPkZipMagic(bytes)) {
      return { ok: false, status: 502, error: "invalid_office_archive_magic" };
    }
    return {
      ok: true,
      status: 200,
      bytes,
      contentType: l5ArtifactContentType(clean),
      fileName: clean,
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : "artifact_unavailable",
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export async function postL5EngineAction(
  pathname: "/cycle" | "/approve" | "/preferences" | "/perception/ingest",
  payload: Record<string, unknown>,
  options: { signal?: AbortSignal; timeoutMs?: number; baseUrl?: string; authToken?: string } = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const baseUrl = options.baseUrl || resolveL5EngineBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 120_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${baseUrl}${pathname}`, {
      method: "POST",
      headers: daemonAuthHeaders(options.authToken, { "content-type": "application/json" }),
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });
    const body = (await res.json()) as Record<string, unknown>;
    return {
      status: res.status,
      body: { ...body, external_send: false, fact_write: false },
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
