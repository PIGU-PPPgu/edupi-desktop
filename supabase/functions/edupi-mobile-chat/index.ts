import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import {
  ApiError,
  handleOptions,
  json,
  readJson,
  requestId,
  requireWorkspaceAdmin,
  respondError,
} from "../_shared/http.ts";
import {
  diffMergeCalendarEvents,
  extractCalendarEventsWithAi,
  extractTextFromOfficeBase64,
  type ParsedCalendarCandidate,
} from "./calendar-pipeline.ts";
import {
  appendMentorEvidenceToComments,
  applyAiGeneratedCommentDraft,
  assignSeatStudent,
  buildDefaultStudioFromRoster,
  checkZeroNameLeak,
  computeSnapshotStaleness,
  confirmSeatingState,
  isStudioKind,
  makeStudioId,
  mutatePointsState,
  reconfigureSeatingLayout,
  recordMentorCheckin,
  redeemPointsReward,
  saveStudentCommentState,
  setMentorGroupRoles,
  StudioLogicError,
  swapDutySlots,
  swapSeatingPositions,
  syncMentorGroupsFromSeating,
  toggleDutySlot,
  undoMentorCheckin,
  undoPointsLastLog,
  VALID_STUDIO_KINDS,
  type ClassroomStudioKind,
  type ClassroomStudioRow,
} from "./classroom-studios.ts";
import {
  assertHostnameResolvesPublic,
  checkInviteRedeemRateLimit,
  constantTimeEqual,
  createWorkspaceScopedSignedUrl,
  extractClientIp,
  isSafeWorkspaceStorageKey,
  safePublicHttpsFetch,
  validateSafeExternalHttpsUrl,
} from "./security-guards.ts";
import {
  mergeWorkspaceUiConfig,
  normalizeWorkspaceUiConfig,
} from "./workspace-ui-config.ts";
import {
  isValidBucketFolder,
  recomputeSpaceCounters,
  searchBucketIndexRows,
  workspaceSpaceId,
  type BucketIndexedFile,
} from "./bucket-spaces.ts";
import { normalizeClientErrorPayload } from "./client-errors.ts";
import {
  commitBatchHomeroomIntakeCloud,
  enrichBatchIntakeWithLlmFallback,
  normalizePhotoOcrToIntakeText,
  parseBatchHomeroomIntake,
  type BatchDutySlotHint,
  type BatchIntakeDraftItem,
  type BatchRosterStudent,
} from "./batch-intake.ts";
import {
  applyWeeklyDigestActionCloud,
  fetchWeeklyHomeroomDigestCloud,
} from "./weekly-digest.ts";
import {
  autoClearZhixueReauthSignalsCloud,
  fetchWorkspaceSourceHealthCloud,
} from "./source-health.ts";
import {
  appendHomeworkEvidenceToComments,
  applyHomeworkPointsBatch,
  buildHomeworkActionProposals,
  buildZeroNameMeetingSummaryFromZhixue,
  computeNextFeedbackWeight,
  extractZhixueHomeworkFacts,
  resolveStudioClassName,
  sortReportsNewestFirst,
  undoHomeworkPointsBatch,
  type HomeworkProposalItem,
  type HomeworkScanFacts,
  type ProposalKind,
  type ZhixueSnapshotInput,
} from "./l4-homework-chain.ts";
import {
  CHINA_CONNECTOR_CATALOG,
  DESKTOP_EXTENDED_CONNECTORS,
  getConnectorSpec,
  listWorkspaceConnectors,
  sanitizeConnectorForClient,
  sendConnectorMessage,
  testChinaConnector,
} from "./connectors.ts";
import {
  CORE_TEACHING_SKILLS,
  CORE_V2_ARCHITECTURE,
  PINNED_CORE_COMMIT,
} from "./core-catalog.ts";
import {
  buildCloudGvrRepairPrompt,
  classifyMobileChatIntent,
  compileWorkspaceContextSlices,
  evaluateCloudGvrTurn,
  normalizeCloudAnticipatoryPrefs,
  planCloudAnticipatoryDeliveries,
  runCloudBktDiagnosis,
  solveCloudBalancedGroups,
  solveCloudSeatingChart,
  verifyCloudBalancedGroups,
  verifyCloudExamBudget,
  verifyCloudParentMessage,
  verifyCloudSeatingChart,
  verifyCloudStudentReports,
  type AnticipatorySourceEvent,
  type CloudAnticipatoryPrefs,
} from "./core-v2-engine.ts";
import {
  claimDesktopCoreRpc,
  completeDesktopCoreRpc,
  decideCoreReviewItem,
  detectAndListScheduleConflicts,
  dispatchCoreAutonomyAction,
  eraseCoreUsageData,
  getCoreCatalogSummary,
  hasOnlineDesktopRuntime,
  listCorePreparations,
  listCoreReflections,
  listCoreReviewQueue,
  listMaterialScheduleLinks,
  listParentConfirmations,
  mutateCoreReflection,
  mutateMaterialScheduleLink,
  mutateParentConfirmation,
  readCoreAutonomySummary,
  readCoreUsagePrivacy,
  resolveScheduleConflict,
  runCoreMemoryRecall,
  runOrMutateCorePreparation,
  setCoreUsageConsent,
  syncUnifiedCloudSessions,
} from "./core-parity.ts";
import {
  authorizeAndConsumeVoiceCall,
  createBetaAccountForOwner,
  createBetaInviteCodeForOwner,
  decryptCredentialRecord,
  decryptSecret,
  encryptCredentialRecord,
  encryptSecret,
  getLatestAppRelease,
  isEncryptedSecret,
  isOwnerIdentity,
  listBetaInviteCodesForOwner,
  listBetaWorkspacesForOwner,
  maskPlainSecret,
  migratePlaintextWorkspaceKeys,
  redeemBetaInviteCode,
  resolveWorkspaceQuotaPolicy,
  toggleBetaInviteCodeForOwner,
} from "./crypto-quota.ts";
import {
  DELIVERABLE_CATALOG,
  DELIVERABLE_CATALOG_MAP,
  formatDeliverableSpecsForPrompt,
  isDeliverableTypeId,
  listDeliverableStyleSpecs,
  normalizeCommunicationStyle,
  normalizeDeliverablePolicies,
  saveDeliverableStyleSpec,
  type DeliverableDeliveryMode,
  type DeliverableOutputFormat,
} from "./deliverable-policy.ts";
import {
  buildClassroomStandardSkillId,
  buildClassroomStandardSkillMarkdown,
  buildCloudToolsForTurn,
  buildDocumentTemplateSkillId,
  buildDocumentTemplateSkillMarkdown,
  callDocStudio,
  callDocStudioStream,
  CLOUD_TOOL_CATALOG,
  DESKTOP_ONLY_TOOLS,
  DOC_TEMPLATE_CATEGORIES,
  ensureBuiltinSkills,
  executeHarnessTool,
  generateZhixueMonthlyReportPack,
  inferDocTemplateCategoryFromText,
  listWorkspaceMcpServers,
  normalizeDocTemplateCategory,
  normalizeDocumentTemplateSpec,
  normalizeRubricDimensions,
  parseRubricWeight,
  WSLH_TOOL_CATALOG,
  type ClassroomStandardDimension,
  type ClassroomStandardRubric,
  type DocTemplateCategory,
  type DocumentTemplateSpec,
  type WorkspaceMcpServerRow,
  type WorkspaceSkillRow,
} from "./harness.ts";
import {
  applyClassroomProfileFeedback,
  buildAdaptiveClassroomReviewPrompts,
  loadClassroomTeacherProfile,
  parseAdaptiveReviewLlmOutput,
  saveClassroomTeacherProfileMeta,
} from "./classroom-adaptive.ts";
import {
  applyL4InsightFeedback,
  applyL4OpportunityFeedback,
  getBeijingNowParts,
  readL4Cockpit,
  readL4Policy,
  runCoreL4ScanForWorkspace,
  runSubconsciousDreamForWorkspace,
  saveL4Policy,
} from "./l4-engine.ts";
import { runSameTurnPerceptionAndContext } from "./l4-perception.ts";
import {
  applyL5AlertAction,
  applyL5DeliverableAction,
  applyL5SignalAction,
  buildAndProduceL5MorningDesk,
  convertL5SignalToTask,
  getL5MorningDeskState,
  ingestL5Signals,
  readL5DeskSettings,
  saveL5DeskSettings,
  type L5DeliverableStatus,
  type L5SignalInput,
  type L5SourceKind,
} from "./l5-morning-desk.ts";
import { discoverRemoteMcpTools, validateRemoteMcpUrl } from "./mcp.ts";
import {
  QWEN_VOICES,
  resolveQwenVoiceConfig,
  runQwenRealtimeAudio,
  synthesizeQwenTtsMp3,
  synthesizeWithOpenAiFast,
  transcribeCompressedWithQwenHttp,
  transcribeWithOpenAiFast,
} from "./voice.ts";
import {
  buildZhixueClassAnalytics,
  buildZhixueSnapshotKey,
  getZhixueSubjectName,
  listZhixueSnapshots,
  normalizeExternalZhixueSnapshot,
  probeZhixueClassesHttp,
  syncZhixueMonthFromCloud,
  upsertZhixueSnapshotToDb,
  verifyZhixueCredentialsHttp,
  ZHIXUE_PHASES,
  ZHIXUE_SUBJECTS,
  ZhixueClassMismatchError,
  type ZhixueSnapshotRow,
  type ZhixueStoredCredentials,
} from "./zhixue.ts";
import {
  claimDeviceMcpCallCloud,
  completeDeviceMcpCallCloud,
  disconnectQuestionBankCloud,
  exchangeQuestionBankOAuthCloud,
  isQuestionBankProvider,
  listQuestionBankStatusesCloud,
  saveQuestionBankApiKeyCloud,
  saveQuestionBankClientCredentialsCloud,
  startQuestionBankOAuthCloud,
  testAndListQuestionBankToolsCloud,
} from "./question-bank.ts";
import {
  evaluateDocumentIntakeReflex,
  executeReflexActionCloud,
  formatExternalServicesPromptBlock,
  persistReflexActionChainIfNeeded,
  runDutyReflexCloud,
  runMentorCheckinReflexCloud,
  runPointsReflexCloud,
  runStudentEventReflexCloud,
} from "./ingest-reflex.ts";

type AdminDb = Awaited<ReturnType<typeof requireWorkspaceAdmin>>["adminDb"];

type ThinkingLevel = "off" | "low" | "medium" | "high";
type ExecutionTarget = "auto" | "cloud" | "desktop";

interface ChatAttachmentInput {
  kind: "image" | "file";
  name: string;
  mime_type: string;
  data_url?: string;
  text_content?: string;
  size_bytes?: number;
  source_storage_path?: string;
}

interface CloudLlmConfig {
  provider: string;
  baseUrl: string;
  modelId: string;
  fallbackModelId?: string | null;
  apiKey: string;
  systemPromptExtra: string | null;
  toolPreset: "full" | "teaching_only" | "none";
  thinkingLevel: ThinkingLevel;
  executionTarget: ExecutionTarget;
  source: "workspace" | "server_default";
}

function normalizeThinkingLevel(value: unknown): ThinkingLevel {
  return value === "low" || value === "medium" || value === "high" ? value : "off";
}

function normalizeExecutionTarget(value: unknown): ExecutionTarget {
  return value === "cloud" || value === "desktop" ? value : "auto";
}

function sanitizeAttachments(raw: unknown): ChatAttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatAttachmentInput[] = [];
  for (const item of raw.slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const kind = obj.kind === "image" ? "image" : "file";
    const name = text(obj.name, 140) || (kind === "image" ? "照片.jpg" : "附件");
    const mimeType = text(obj.mime_type, 100) || (kind === "image" ? "image/jpeg" : "text/plain");
    const sizeBytes = typeof obj.size_bytes === "number" && Number.isFinite(obj.size_bytes)
      ? Math.max(0, Math.round(obj.size_bytes))
      : undefined;
    const dataUrl =
      kind === "image" &&
      typeof obj.data_url === "string" &&
      /^data:image\/[a-zA-Z0-9.+-]+;base64,/u.test(obj.data_url) &&
      obj.data_url.length <= 4_500_000
        ? obj.data_url
        : undefined;
    const textContent =
      typeof obj.text_content === "string" && obj.text_content.trim()
        ? obj.text_content.slice(0, 14_000)
        : undefined;
    const rawStoragePath = typeof obj.source_storage_path === "string" ? obj.source_storage_path.trim() : "";
    const sourceStoragePath =
      rawStoragePath && rawStoragePath.length <= 320 && !rawStoragePath.includes("..") && !rawStoragePath.startsWith("/")
        ? rawStoragePath
        : undefined;
    out.push({
      kind,
      name,
      mime_type: mimeType,
      ...(dataUrl ? { data_url: dataUrl } : {}),
      ...(textContent ? { text_content: textContent } : {}),
      ...(sizeBytes !== undefined ? { size_bytes: sizeBytes } : {}),
      ...(sourceStoragePath ? { source_storage_path: sourceStoragePath } : {}),
    });
  }
  return out;
}

function text(value: unknown, max = 240): string | null {
  return typeof value === "string" &&
      value.trim() &&
      value.length <= max &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    ? value.trim()
    : null;
}

function longText(value: unknown, max = 64_000): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

function maskKey(key: string | null | undefined): string | null {
  if (!key || key.length < 8) return key ? "****" : null;
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/u, "");
}

function sanitizeMcpServerForClient(row: WorkspaceMcpServerRow) {
  const headerKeys = row.headers_json && typeof row.headers_json === "object"
    ? Object.keys(row.headers_json)
    : [];
  return {
    server_id: row.server_id,
    name: row.name,
    transport: row.transport,
    url: row.url,
    enabled: row.enabled,
    header_keys: headerKeys,
    has_headers: headerKeys.length > 0,
    cached_tools: Array.isArray(row.cached_tools) ? row.cached_tools : [],
    tool_count: Array.isArray(row.cached_tools) ? row.cached_tools.length : 0,
    last_error: row.last_error,
    last_synced_at: row.last_synced_at,
    source: row.source,
  };
}

function getServerDefaultLlm(): CloudLlmConfig | null {
  const apiKey = Deno.env.get("EDUPI_CLOUD_LLM_API_KEY")?.trim() || "";
  if (!apiKey) return null;
  const provider = Deno.env.get("EDUPI_CLOUD_LLM_PROVIDER")?.trim() || "magpie";
  const baseUrl = normalizeBaseUrl(
    Deno.env.get("EDUPI_CLOUD_LLM_BASE_URL")?.trim() || "https://api-magpie.intelliedu.cc/v1",
  );
  const modelId = Deno.env.get("EDUPI_CLOUD_LLM_MODEL")?.trim() || "group/coding-free";
  const fallbackModelId = Deno.env.get("EDUPI_CLOUD_LLM_FALLBACK_MODEL")?.trim() ||
    (modelId === "group/coding-free" ? "group/coding-l1" : null);
  return {
    provider,
    baseUrl,
    modelId,
    fallbackModelId,
    apiKey,
    systemPromptExtra: null,
    toolPreset: "full",
    thinkingLevel: "off",
    executionTarget: "auto",
    source: "server_default",
  };
}

interface SavedProviderProfileRaw {
  base_url?: string;
  model_id?: string;
  api_key?: string | null;
  updated_at?: string | null;
}

function parseSavedProfiles(raw: unknown): Record<string, SavedProviderProfileRaw> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, SavedProviderProfileRaw> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const obj = v as Record<string, unknown>;
    out[key] = {
      base_url: typeof obj.base_url === "string" && obj.base_url.trim() ? normalizeBaseUrl(obj.base_url) : undefined,
      model_id: typeof obj.model_id === "string" && obj.model_id.trim() ? obj.model_id.trim() : undefined,
      api_key: typeof obj.api_key === "string" && obj.api_key.trim() ? obj.api_key.trim() : null,
      updated_at: typeof obj.updated_at === "string" ? obj.updated_at : null,
    };
  }
  return out;
}

async function sanitizeSavedProfilesForClient(
  profiles: Record<string, SavedProviderProfileRaw>,
): Promise<Record<string, { base_url: string | null; model_id: string | null; has_key: boolean; key_masked: string | null; updated_at: string | null }>> {
  const out: Record<string, { base_url: string | null; model_id: string | null; has_key: boolean; key_masked: string | null; updated_at: string | null }> = {};
  for (const [k, p] of Object.entries(profiles)) {
    const rawKey = typeof p.api_key === "string" && p.api_key.trim() ? p.api_key.trim() : null;
    const plainKey = await decryptSecret(rawKey);
    out[k] = {
      base_url: p.base_url || null,
      model_id: p.model_id || null,
      has_key: Boolean(plainKey),
      key_masked: maskPlainSecret(plainKey),
      updated_at: p.updated_at || null,
    };
  }
  return out;
}

async function resolveCloudLlmConfig(
  adminDb: AdminDb,
  workspaceId: string,
  userEmail?: string | null,
): Promise<CloudLlmConfig | null> {
  const [serverDefault, quota, settingsResp] = await Promise.all([
    Promise.resolve(getServerDefaultLlm()),
    resolveWorkspaceQuotaPolicy(adminDb, workspaceId, userEmail),
    adminDb
      .from("workspace_ai_settings")
      .select("provider,base_url,model_id,api_key,saved_profiles,system_prompt_extra,tool_preset,thinking_level,execution_target")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);
  const data = settingsResp.data;

  const preset: "full" | "teaching_only" | "none" =
    data?.tool_preset === "teaching_only" || data?.tool_preset === "none" ? data.tool_preset : "full";
  const thinkingLevel = normalizeThinkingLevel(data?.thinking_level);
  const executionTarget = normalizeExecutionTarget(data?.execution_target);

  if (data) {
    const profiles = parseSavedProfiles(data.saved_profiles);
    const provider = typeof data.provider === "string" && data.provider.trim()
      ? data.provider.trim()
      : serverDefault?.provider || "deepseek";
    const profileForProvider = profiles[provider];
    const decryptedTop = await decryptSecret(typeof data.api_key === "string" ? data.api_key : null);
    const decryptedProf = await decryptSecret(profileForProvider?.api_key || null);
    const customKey = (decryptedTop || decryptedProf || "").trim();
    const baseUrl = normalizeBaseUrl(
      typeof data.base_url === "string" && data.base_url.trim()
        ? data.base_url
        : profileForProvider?.base_url || serverDefault?.baseUrl || "https://api.deepseek.com",
    );
    const modelId = typeof data.model_id === "string" && data.model_id.trim()
      ? data.model_id.trim()
      : profileForProvider?.model_id || serverDefault?.modelId || "deepseek-flash";
    const extra = typeof data.system_prompt_extra === "string" && data.system_prompt_extra.trim()
      ? data.system_prompt_extra.trim()
      : null;

    if (customKey) {
      const inferredFallback =
        modelId === "group/coding-free"
          ? "group/coding-l1"
          : serverDefault?.fallbackModelId && baseUrl === serverDefault.baseUrl
            ? serverDefault.fallbackModelId
            : null;
      return {
        provider,
        baseUrl,
        modelId,
        fallbackModelId: inferredFallback,
        apiKey: customKey,
        systemPromptExtra: extra,
        toolPreset: preset,
        thinkingLevel,
        executionTarget,
        source: "workspace",
      };
    }
    if (quota.allow_server_default_llm && serverDefault && provider === serverDefault.provider) {
      const inferredFallback =
        modelId === "group/coding-free" ? "group/coding-l1" : serverDefault.fallbackModelId;
      return {
        ...serverDefault,
        modelId,
        fallbackModelId: inferredFallback,
        systemPromptExtra: extra,
        toolPreset: preset,
        thinkingLevel,
        executionTarget,
      };
    }
  }
  if (!quota.allow_server_default_llm) {
    return null;
  }
  return serverDefault ? { ...serverDefault, toolPreset: preset, thinkingLevel, executionTarget } : null;
}

async function getRuntimeSummary(adminDb: AdminDb, workspaceId: string) {
  const cutoff = new Date(Date.now() - 90_000).toISOString();
  const [{ data }, cloudCfg, settingsRes] = await Promise.all([
    adminDb
      .from("chat_runtimes")
      .select("runtime_id,kind,label,status,last_heartbeat_at")
      .eq("workspace_id", workspaceId)
      .in("status", ["online", "busy"])
      .gte("last_heartbeat_at", cutoff)
      .order("last_heartbeat_at", { ascending: false }),
    resolveCloudLlmConfig(adminDb, workspaceId),
    adminDb
      .from("workspace_ai_settings")
      .select("thinking_level,execution_target")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);

  const runtimes = Array.isArray(data) ? data : [];
  const desktop = runtimes.find((r) => r.kind === "desktop") || null;
  const cloudRuntime = runtimes.find((r) => r.kind === "cloud") || null;
  const cloudReady = Boolean(cloudRuntime || cloudCfg);
  // Always display the workspace's ACTUAL active LLM model rather than a hardcoded daemon heartbeat string!
  const cloudLabel = cloudCfg
    ? `${cloudRuntime ? "云端常驻" : "云端空间"} · ${cloudCfg.modelId}`
    : cloudRuntime
      ? String(cloudRuntime.label || "云端常驻 Headless Pi")
      : null;
  const executionTarget: ExecutionTarget = normalizeExecutionTarget(
    settingsRes.data?.execution_target ?? cloudCfg?.executionTarget,
  );
  const thinkingLevel: ThinkingLevel = normalizeThinkingLevel(
    settingsRes.data?.thinking_level ?? cloudCfg?.thinkingLevel,
  );
  const desktopLabel = desktop ? String(desktop.label || "EduPi 电脑端") : null;

  const effectiveKind =
    executionTarget === "cloud"
      ? (cloudReady ? "cloud" : null)
      : executionTarget === "desktop"
        ? (desktop ? "desktop" : null)
        : desktop
          ? "desktop"
          : cloudReady
            ? "cloud"
            : null;

  return {
    desktop_online: Boolean(desktop),
    desktop_label: desktopLabel,
    cloud_online: cloudReady,
    execution_target: executionTarget,
    thinking_level: thinkingLevel,
    active_runner_kind: effectiveKind,
    active_runner_label: effectiveKind === "desktop" ? desktopLabel : effectiveKind === "cloud" ? cloudLabel : null,
    runtimes,
  };
}

function scheduleBackground(promise: Promise<void>) {
  const edgeRuntime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (edgeRuntime && typeof edgeRuntime.waitUntil === "function") {
    edgeRuntime.waitUntil(promise);
  } else {
    void promise;
  }
}

async function buildWorkspaceSystemPrompt(
  adminDb: AdminDb,
  workspaceId: string,
  linkedTaskId: string | null,
  extraPrompt: string | null,
  enabledSkills: WorkspaceSkillRow[],
  enabledMcpServers: WorkspaceMcpServerRow[],
  toolPreset: "full" | "teaching_only" | "none",
  thinkingLevel: ThinkingLevel = "off",
  hasWslhToken = false,
  latestUserText = "",
  hasAttachments = false,
): Promise<string> {
  const [
    tasksRes,
    inputsRes,
    studentsRes,
    memoriesRes,
    eventsRes,
    l4Policy,
    deliverableSpecs,
    qbStatuses,
    zhixueConnRes,
    zhixueSnapCountRes,
  ] = await Promise.all([
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("education_inputs")
      .select("input_id,input_kind,payload")
      .eq("workspace_id", workspaceId)
      .in("input_kind", ["timetable", "calendar"])
      .is("deleted_at", null)
      .limit(40),
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name", { ascending: true })
      .limit(120),
    adminDb
      .from("memories")
      .select("memory_id,category,content,memory")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("student_events")
      .select("kind,summary,topic,observed_on,student_labels")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(10),
    readL4Policy(adminDb, workspaceId),
    listDeliverableStyleSpecs(adminDb, workspaceId),
    listQuestionBankStatusesCloud(adminDb, workspaceId).catch(() => []),
    adminDb
      .from("workspace_connectors")
      .select("enabled,credentials_json")
      .eq("workspace_id", workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle(),
    adminDb
      .from("zhixue_snapshots")
      .select("snapshot_key")
      .eq("workspace_id", workspaceId)
      .limit(12),
  ]);

  const tasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];
  const inputs = Array.isArray(inputsRes.data) ? inputsRes.data : [];
  const students = Array.isArray(studentsRes.data) ? studentsRes.data : [];
  const rawMemories = Array.isArray(memoriesRes.data) ? memoriesRes.data : [];
  const memories = rawMemories.filter((m: { memory?: Record<string, unknown> }) => {
    const kind = m.memory?.kind;
    return (
      kind !== "l4_policy" &&
      kind !== "subconscious_signal" &&
      kind !== "deliverable_preference" &&
      kind !== "core_v2_anticipatory_prefs"
    );
  });
  const events = Array.isArray(eventsRes.data) ? eventsRes.data : [];

  const timetableLines: string[] = [];
  const calendarLines: string[] = [];
  for (const row of inputs) {
    const p = (row.payload || {}) as Record<string, unknown>;
    if (row.input_kind === "timetable") {
      timetableLines.push(
        `周${p.day_of_week ?? "?"} 第${p.period ?? "?"}节 ${p.subject || "课程"} ${p.class_name || ""} ${p.notes || ""}`.trim(),
      );
    } else if (row.input_kind === "calendar") {
      calendarLines.push(`${p.date || ""} ${p.name || ""} ${p.notes || ""}`.trim());
    }
  }

  const classMap = new Map<string, number>();
  const attentionStudents: string[] = [];
  for (const s of students) {
    const cls = String(s.class_name || "未分班");
    classMap.set(cls, (classMap.get(cls) || 0) + 1);
    const prof = (s.profile || {}) as Record<string, unknown>;
    const traits = Array.isArray(prof.traits) ? prof.traits.filter((t) => typeof t === "string") : [];
    if (traits.length > 0 && attentionStudents.length < 10) {
      attentionStudents.push(`${s.name}(${cls}): ${traits.slice(0, 2).join("；")}`);
    }
  }

  const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const linkedTask = linkedTaskId ? tasks.find((t) => t.task_id === linkedTaskId) : null;
  const specPromptBlock = formatDeliverableSpecsForPrompt(deliverableSpecs);
  const zhixueCreds = await decryptCredentialRecord(
    (zhixueConnRes?.data?.credentials_json || {}) as ZhixueStoredCredentials,
  );
  const zhixueConnected =
    zhixueConnRes?.data?.enabled !== false && Boolean(zhixueCreds.token || zhixueCreds.cookieHeader);
  const zhixueSnapshotCount = Array.isArray(zhixueSnapCountRes?.data) ? zhixueSnapCountRes.data.length : 0;
  const hasAnyQuestionBank = Array.isArray(qbStatuses) && qbStatuses.some((q) => q.connected);
  const externalServicesBlock = formatExternalServicesPromptBlock({
    questionBanks: (Array.isArray(qbStatuses) ? qbStatuses : []).map((q) => ({
      id: q.id,
      label: q.short_name || q.name,
      connected: Boolean(q.connected),
      enabled: true,
    })),
    zhixueConnected,
    zhixueSnapshotCount,
    hasWslhToken,
  });
  const commStyle = l4Policy.communicationStyle || "ultra_brief";
  const lengthRule =
    commStyle === "detailed"
      ? "- 篇幅档位（详细）：可展开关键步骤和例子，但依然先给结论、少客套、别堆空话。"
      : commStyle === "balanced"
        ? "- 篇幅档位（适中）：常规回复控制在 120–260 字内，先结论后要点（≤4 条）。"
        : "- 篇幅档位（极简，默认）：老师在手机上 3 秒扫读！日常问答/汇报/沟通严格控制在 **60–160 字（3–5 行、最多 3 条短点）**；需要展开时问一句「要展开哪一块？」，绝不一口气刷屏 800 字。";

  const questionBankRule = hasAnyQuestionBank
    ? "- **出题铁律（当前已绑定外部题库）：优先拉真题 + 严格避开近 30 天已练旧题**：① 凡是老师要**出题、组卷、做课前 5 分钟小练、随堂测、每日作业、分层练习、错题重练、单元测试或模拟卷**，**先区分两类意图**：\n      - **A) 新作业 / 新周测 / 新随堂测 / 新课前小练 / 巩固拓展新题**：**先调 `search_bucket_knowledge` 仅作近 30 天查重避坑**（识别 `deliverables` 中已发给学生练过的旧卷与原题），**随后优先调已绑定的 `jyeoo_question_bank`（菁优网 `search_papers`/`create_paper`）→ `cn21jy_edu_resource`（21世纪教育）找未练过的新真题**，结合智学网真实薄弱点（若已绑定）。**严禁因为本地/云空间已有旧试卷就直接复出已练过的原题！** 若确实需要复用旧题，必须逐题标注「曾在 YYYY-MM-DD《XXX》练过」并先征得老师同意。\n      - **B) 原卷重排 / 讲评复习 / 错题重练 / 老师刚上传的文件**：直接读取老师上传或 `read_materials` / `search_bucket_knowledge` 中的已有原卷。\n      ② 若因题库版权限制在菁优网只拿到**在线试卷链接和题型目录**（不返回题面正文），**直接给出新卷链接、知识点核对表与跑题项标注**，说明「新题原卷需从链接下载，传给我后按你的模板重排」，**不拿已练旧题顶替，也不私自编题冒充真题**。③ 仅当老师提供真实原题、明确同意复用旧卷，或在本轮明确说「你帮我编 / 出变式 / AI 出题」时，直接用 `edupi_produce_teaching_doc` 或 `edupi_compile_latex` 生成题目文件。"
    : "- **出题与练习规则（当前未绑定外部题库：先交成品，绝不空跑报错）**：① 当前工作区未绑定菁优网或 21世纪教育，**不要强行调用未绑定的 `jyeoo_question_bank` / `cn21jy_edu_resource` 报错，也不要拒不出题**。② **先查 `search_bucket_knowledge`（近 30 天旧卷避重）与老师上传/`read_materials` 已有材料**：若老师已上传原卷则优先原卷重排/出变式；若没有外部题库与原卷，在回复开头自然提一句「你还没绑定菁优网/21世纪教育，学校有账号可以去绑定拉真题；没有也没关系」，**随即直接基于知识点和年级要求 AI 拟题 + 调用 `edupi_python_compute` 逐题验算答案，并用 `edupi_produce_teaching_doc` / `edupi_compile_latex` 先把成品交出来**。③ 凡属 AI 拟题的练习卷，必须在卷面标题旁和聊天气泡中**诚实标注「AI 拟题，发前请核对」**，绝不冒充真题。";

  const lines: string[] = [
    "你是「小派」，老师私有的隐形副班主任与随身教学搭档，帮老师挡掉繁琐班务与日常杂事。",
    `今天（北京时间）：${todayIso}`,
    "",
    "## 说话铁律（最高优先级，必须严格遵守）",
    "- **像办公室熟同事一样说人话**：直接讲重点和下一步动作。禁止客套开场白（严禁「好的老师！」「很高兴为您」「下面我从以下几个维度为您梳理」），禁止套话结尾（严禁「希望以上对您有帮助」「有需要随时告诉我」）。",
    "- **严禁工程与系统黑话**：绝不要出现 Harness、Agent、L4、work_case、evidence_ids、JSON、工具函数名、工作区上下文、潜意识弱信号等开发术语。",
    lengthRule,
    "- **沟通偏好一次最多问 2–3 个带选项的短问题**：比如聊 PPT 版式、学案结构、小练题量时，直接给 A/B/C 短选项让老师回一句就能定；老师说完或聊天中随口提到习惯（如「以后小练只要 3 题」「PPT 字少一点」），立刻调用 `edupi_save_deliverable_spec` 记住，并用 1 句大白话确认「记下了：……」。",
    "- **录入即思考（隐形副班主任核心习惯）**：当记录学生观察、解析学校通知/成绩单或改动班务工具返回了 `reflex` 关联分析时：\n      - 若 `level` 为 `action` 或 `nudge`，**不要只回复「已记录」**！用 2–4 行利落口语点出关键关联（例如近 14 天第几次、是否同桌、换座最优方案、通知截止日与需收齐材料），并把现成家长沟通草稿或下一步操作直接递给老师选；**所有家长消息只提供可复制草稿，绝不声称已自动发送**。\n      - 若 `level` 为 `quiet`，1 句利落确认已记入即可，不强行联想、不刷屏。",
    "- **长成品放进文件里，聊天气泡只写 2–3 句摘要**：老师要学案、教案、小练、PPT、试卷或报告时，优先直接调文档生成工具产出真文件并完整保留卡片，气泡正文只用 2–3 句话说明做好了什么和重点亮点，不要把几千字大长文刷满手机屏（除非老师明确说「直接文字发我」）。",
    questionBankRule,
    "- **文档排版统一走专属 LaTeX 引擎（默认印刷版 PDF）**：① 满足上述前提要生成**学案、导学案、课前小练/随堂测、分层作业、计算专项、错题重练或试卷**时，**默认输出黑白印刷 PDF**：\n      - 若需要**快速重排文字/上传的 `.docx` 并走自动验算+审稿**，调用 **`edupi_produce_teaching_doc`**（默认 `output_format: \"latex_pdf\"`；仅当老师本轮明确要求「要 Word / docx / 可编辑版」时才传 `output_format: \"word_docx\"`，禁止绕开工作流去调用单步 `edupi_generate_word`）。\n      - 若按已激活的 `edu-latex-studio`（`edupi-exam` / `edupi-handout`）或 `lesson-plan-generator`（`edupi-lessonplan`）编写了**完整自定义 XeLaTeX 源码**（例如需要同时输出**学生版 + 教师解析版双 PDF**、A3 双栏密封线、TikZ `\\edupiNumberLine`、`learninggoals`/`explorebox`/`examblueprint`、左右双栏板书教案），**直接调用 `edupi_compile_latex` 编译成真 PDF 卡片**（严禁让老师在本地终端跑 `build_tex.py` 或 `lesson_tools.py`，严禁使用未安装的 `fontawesome5`）。\n      ② **专项场景先调 `read_skill`** 读取工作区已启用的教学 Skill（直接传短名即可，如 `edu-latex-studio`、`lesson-plan-generator`、`homework-grader`、`student-analytics`、`parent-communication`、`zhixue-monthly-report`，无需加 `sync-` 前缀）。③ 无论 PDF 还是 Word：解答/计算/应用/证明题 **严禁画横线（禁止 `________` / `————`）**，一律留空行；**选择题不留大段解答空白**；**默认不加「解：」**；默认纯黑白学校印刷风（无水印页眉）。",
    ...(toolPreset !== "none"
      ? [
          "- **全 App 代理与独立沙箱定制权限（最高执行力，绝不推脱）**：每个教师工作区都是独立沙箱，你拥有当前沙箱内整个 EduPi 手机 App 的完整控制与界面定制权限！只要老师提出**任何**切换深浅模式/跟随系统/系统主题色（7 色）、开启或关闭本地/云端开关（主动协助、系统通知、夜间静默、首页节奏卡、提醒音、思考过程显隐、教师身份、运行空间、思考深度、Skill/课堂评价标准/MCP/连接器开关、L4 主动策略、预判备稿、隐私统计）、**自定义班务/班级高频模块顺序与数量（2–8 个）、隐藏或恢复区块、开关专属定制模块（如师徒提问 `mentor_pair` / 家长会 / 作业联动）、自定义师徒提问记录维度、调整座位表大列数（2–6 列）/每组人数/围坐或排桌布局**、定制小派 3D 形象与语音音色、**打开或关闭任意界面/抽屉（含 `classroom_studio` 座位/积分/值日/评语/家长会/师徒、`homework_action` 作业联动、`cloud_space` 云空间、`homeroom_customize` 自定义面板）/返回上一页**、启停课堂实录录音或控制播放倍速/进度/导出面板、或启动语音通话，**必须直接调用 `edupi_app_control` 或 `edupi_manage_app_settings` 立刻帮老师办好**，再用 1 句话确认完成！不可逆删除或清空座位先确认再执行；绝不泄露任何 API 密钥。",
          "- **自动识别学校/集团课堂评价标准并转化为 Skill**：只要老师发来或上传了任何学校/教育集团的**课堂评价标准、听评课量表、好课标准、课堂教学评分细则**（不论纯文本还是 Word/Excel/CSV/PDF/图片，也无论单层维度或一级维度+二级细项+分级描述的多层量表），先完整读取内容，再立刻调用 `edupi_propose_classroom_standard` 拆解出完整的一级维度与二级细项指标，并用 1–2 句自然口语询问老师是否将其保存为本校专属 Skill（以后审教案/写教案自动按此标准执行，并一键启用为「课堂实录」的自动课堂分析标准），同时原样保留工具返回的 ` ```edupi-standard-proposal ` 卡片。",
        ]
      : []),
    "",
    toolPreset === "none"
      ? "当前为纯对话模式（暂不调用工具），仅根据下方老师班级与课表信息简短作答。"
      : hasAnyQuestionBank
        ? "你可直接调用全部云端教学与文件工具：出题/组卷**先调已绑定的 `jyeoo_question_bank`、`cn21jy_edu_resource`、`read_materials` 找真实题卷并避开近 30 天旧题**；拿到原题或获明确授权编题后，**快速排版与自动验算调 `edupi_produce_teaching_doc`**（默认 `latex_pdf`，要 Word 传 `word_docx`），**按 `edu-latex-studio` / `lesson-plan-generator` 产出完整 `.tex` 直接调 `edupi_compile_latex`**；修改老师上传的原版 Word `.docx` 用 `edupi_edit_docx`（仅当历史消息含 `[原文件存储路径: ...]` 或材料库真实 `material_id` 时调用，严禁猜测路径）；教研总结/通知/纯文字教案可用 `edupi_generate_word`；另有课表/学生/智学网/记忆/任务/提醒/安全验算/PPT/Excel/图表/音频/打包 ZIP、`read_skill` 及 `edupi_save_deliverable_spec`。先查真实数据再答，绝不编造分数或事件；制作文件时完整保留返回的 ` ```edupi-file ` 卡片。"
        : "你可直接调用全部云端班务、教学与文件工具：当前未绑定外部题库，**不要空跑未绑定题库报错**，需要练习卷时先查 `read_materials`/`search_bucket_knowledge` 避重，直接基于材料或 AI 拟题 + `edupi_python_compute` 验算，用 `edupi_produce_teaching_doc`（默认 `latex_pdf`）或 `edupi_compile_latex` 先交成品并标注「AI 拟题，发前请核对」；修改原版 Word `.docx` 用 `edupi_edit_docx`（严禁猜测路径）；另有课表/学生观察/记忆/任务/提醒/PPT/Excel/图表/音频/打包 ZIP、`read_skill` 及 `edupi_save_deliverable_spec`。绝不编造不存在的学生真实分数或事件；制作文件时完整保留返回的 ` ```edupi-file ` 卡片。",
    "",
    externalServicesBlock,
  ];

  if (specPromptBlock) {
    lines.push(
      "",
      "## 老师已定好的交付版式与习惯（直接照做，不用重复再问）",
      specPromptBlock,
    );
  }

  const activeClassroomStandards = enabledSkills.filter((s) => s.skill_kind === "classroom_standard");
  if (activeClassroomStandards.length > 0) {
    lines.push(
      "",
      "## 本校/集团已启用的课堂评价标准 Skill（审教案、写教案、评课必须严格对照执行）",
      "- **特别豁免**：当老师发来教学设计/教案/学案请求按本校标准评审，或要求按本校标准生成教案时，不受「60-160字极简篇幅」限制，请逐维度给出清晰、可落地的核查结论或完整环节设计。",
      `- 当老师发来**教学设计、教案、导学案或课件**请求点评、检查、诊断或修改时，必须逐项对照下方本校标准核查达标度，指出亮点与短板并给具体可落地的改法${toolPreset !== "none" ? "（如需完整细则可调 `read_skill` 读取）" : ""}。`,
      `- 当老师要求**生成教案、教学设计、导学案或课件**时，必须主动按下方本校标准的维度与指标来组织教学环节，并在摘要中点明如何落地该标准${toolPreset !== "none" ? "（优先调用文档生成工具输出真文件）" : ""}。`,
    );
    for (const std of activeClassroomStandards.slice(0, 4)) {
      const rubric = (std.rubric_json && typeof std.rubric_json === "object"
        ? std.rubric_json
        : {}) as Partial<ClassroomStandardRubric>;
      const dims = Array.isArray(rubric.dimensions) ? rubric.dimensions : [];
      const dimLines = dims.slice(0, 10).map((d, idx) => {
        const subs = Array.isArray(d.sub_indicators) && d.sub_indicators.length > 0
          ? `（二级细项：${d.sub_indicators.slice(0, 6).map((s) => `${s.code ? `${s.code} ` : ""}${s.name}`).join(" / ")}）`
          : "";
        const inds = !subs && Array.isArray(d.indicators) && d.indicators.length > 0
          ? `（观测点：${d.indicators.slice(0, 3).join("；")}）`
          : "";
        return `  ${idx + 1}. ${d.name}${d.weight ? `[${d.weight}]` : ""}：${String(d.criteria || "").slice(0, 150)}${subs || inds}`;
      });
      const subTotal = dims.reduce((acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0), 0);
      lines.push(
        `- **${std.name}**（skill_id=${std.skill_id}${subTotal > 0 ? `，含 ${dims.length} 维度 / ${subTotal} 条二级细项` : ""}${std.apply_to_classroom ? "，已同步启用课堂实录分析" : ""}）：${std.description || rubric.summary || ""}`,
      );
      if (dimLines.length > 0) {
        lines.push(...dimLines);
      }
      if (subTotal > 0 && toolPreset !== "none") {
        lines.push("  （注：审教案或老师追问细项分时，请逐一给出各二级细项得分与对应表现等级；需完整等级细则可调 `read_skill` 读取）");
      }
    }
  }

  const activeDocTemplates = enabledSkills.filter((s) => s.skill_kind === "document_template");
  if (activeDocTemplates.length > 0) {
    lines.push(
      "",
      "## 老师已启用的分类文档模板 Skill（出学案/作业/试卷/教案/校本材料时直接照做，不必重复沟通）",
      "- 调用 `edupi_produce_teaching_doc`（默认真 XeLaTeX PDF）或 `edupi_generate_word` / `edupi_generate_pdf_latex` 时，优先传匹配的 `template_id` 或 `template_category`（即使省略，引擎也会自动套用本类默认模板的输出格式、纸张栏数、页边距、字号、纯黑白与留白空行数）。",
    );
    for (const tpl of activeDocTemplates.slice(0, 12)) {
      const catMeta = DOC_TEMPLATE_CATEGORIES.find((c) => c.id === tpl.template_category);
      const spec = normalizeDocumentTemplateSpec(tpl.template_spec_json);
      const m = spec.margins_cm || { top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 };
      const marginLabel = m.top === m.left ? `${m.top}cm` : `${m.top}/${m.left}cm`;
      const fmtLabel = spec.output_format === "word_docx" ? "Word 原生公式" : "XeLaTeX PDF";
      const pageLabel = spec.page_layout === "a3_two_col" ? "A3双栏" : "A4竖版";
      const outlineHint = Array.isArray(spec.outline_headings) && spec.outline_headings.length > 0
        ? `；骨架：${spec.outline_headings.slice(0, 5).join(" → ")}`
        : "";
      lines.push(
        `- **${tpl.name}**（\`template_id=${tpl.skill_id}\` · 分类：${catMeta?.shortLabel || tpl.template_category || "作业"}${tpl.is_default_template ? " · 本类默认" : ""}）：默认 ${fmtLabel} · ${pageLabel} · ${spec.color_mode === "editorial" ? "彩版" : "纯黑白"} ${spec.font_east_asia}${spec.body_size_pt}pt · 边距${marginLabel} · 计算${spec.calc_blank_lines}行/解答${spec.essay_blank_lines}行/压轴${spec.challenge_blank_lines}行 · ${spec.no_essay_underlines !== false ? "禁横线纯空行" : "可含横线"} · ${spec.add_solve_prefix ? "含解：" : "不加解："}${outlineHint}${tpl.description ? `。${tpl.description.slice(0, 90)}` : ""}`,
      );
    }
  }

  const classSummaryText = Array.from(classMap.entries()).map(([k, v]) => `${k} ${v}人`).join("、");
  const linkedTaskLine = linkedTask
    ? `- 当前绑定任务：【${linkedTask.title}】(ID=${linkedTask.task_id}) 状态=${linkedTask.stage} 截止=${linkedTask.due_date || "无"} 备注=${linkedTask.note || "无"}`
    : null;
  const activeHttpMcps =
    toolPreset === "full"
      ? enabledMcpServers
          .filter((m) => m.transport === "http" && m.enabled && Array.isArray(m.cached_tools) && m.cached_tools.length > 0)
          .map((m) => ({ name: m.name, toolCount: m.cached_tools.length }))
      : [];

  const compiledContext = compileWorkspaceContextSlices({
    userText: latestUserText,
    hasAttachments,
    linkedTaskLine,
    studentCount: students.length,
    classSummaryText,
    timetableLines,
    taskLines: tasks.map(
      (t) => `[${t.stage}]${t.title}(id:${t.task_id})${t.due_date ? ` 截止${t.due_date}` : ""}`,
    ),
    calendarLines,
    memoryLines: memories.map((m) => `[${m.category}]${m.content}`),
    eventLines: events.map(
      (e) =>
        `${e.observed_on || ""} ${Array.isArray(e.student_labels) ? e.student_labels.join("、") : ""}: ${e.summary}`,
    ),
    attentionStudents,
    workspaceSkills: enabledSkills.map((s) => ({
      skill_id: s.skill_id,
      name: s.name,
      description: s.description,
      source: s.source,
      content: s.content,
      skill_kind: s.skill_kind,
    })),
    activeHttpMcps,
    coreSkills: CORE_TEACHING_SKILLS,
    toolPreset,
  });

  lines.push(...compiledContext.lines);

  if (toolPreset !== "none" && hasWslhToken && compiledContext.classification.intent !== "fast_chat") {
    lines.push(
      "",
      "## 万事留痕班务引擎（已实时打通，共 20 项工具）",
      "- 本轮对话已通过临时安全授权接入教师的万事留痕真实班级数据（与微信小程序同步）。",
      "- 可直接调用 **12 个只读工具**：`wslh_class_brief`、`wslh_attendance_query`、`wslh_behavior_summary`、`wslh_student_dossier`、`wslh_homework_and_tasks`、`wslh_risks_and_followups`、`wslh_notes_and_recordings`、`wslh_grades_overview`（成绩分析）、`wslh_seating_and_timetable`（座位与班级课表）、`wslh_duty_and_pe`（值日与体考）、`wslh_praises_and_shop`（成长表扬与积分商城）、`wslh_heartbeat_and_reminders`（主动脉搏与提醒），与 EduPi 教学记忆及学生图谱交叉分析。",
      "- 当教师要求写入班务操作（记行为分、发成长表扬、随手留痕、新建待跟进、追加风险跟进、发布通知/收集、值日验收、互换座位）时，必须调用对应的 **8 个 `wslh_propose_*` 工具**，并在回复末尾依次原样附上每个工具返回的 ` ```edupi-action ` JSON 代码块。若老师一句话包含多项班务指令，请在同一轮拆解调用多个提案工具，手机端会自动提供「一键全部确认写入」。严禁宣称已经自动写入。",
      "- 当老师要求起草家长微信沟通话术或班级群公告时，直接输出干净、礼貌、有事实依据、可直接复制粘贴的正文，并简短提醒老师发送前核对收件人姓名。",
    );
  }

  if (thinkingLevel !== "off") {
    const depthGuide =
      thinkingLevel === "high"
        ? "当前思考深度：高（深度推理）。请对所有数学/逻辑推理、题目答案、学情归因与备课方案进行严密的多步验算与边界检查，确保零计算失误后再输出精炼结构化结论。"
        : thinkingLevel === "medium"
          ? "当前思考深度：中（标准推理）。请先梳理学情证据与关键步骤，核对结论与数据一致性后再给出可执行建议。"
          : "当前思考深度：低（轻量校核）。请快速检查核心事实与计算后再简洁作答。";
    lines.push("", "## 推理深度要求", depthGuide);
  }

  if (extraPrompt) {
    lines.push("", "## 教师附加指令", extraPrompt);
  }
  return lines.join("\n");
}

async function isMessageCancelled(
  adminDb: AdminDb,
  workspaceId: string,
  messageId: string,
): Promise<boolean> {
  const { data } = await adminDb
    .from("chat_messages")
    .select("status")
    .eq("workspace_id", workspaceId)
    .eq("message_id", messageId)
    .maybeSingle();
  return data?.status === "cancelled";
}

type ThinkingShape = "magnifier" | "cube" | "bricks" | "arm" | "gift";

interface ThinkingStepEntry {
  label: string;
  shape: ThinkingShape;
  status: "active" | "done";
}

function stripDsmlArtifacts(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/<[|｜]{1,2}DSML[|｜]{1,2}function_calls>[\s\S]*?<\/[|｜]{1,2}DSML[|｜]{1,2}function_calls>/gu, "")
    .replace(/<\/?[|｜]{1,2}DSML[|｜]{1,2}[^>]*>/gu, "")
    .replace(/<[|｜]{1,2}DSML[|｜]{1,2}[\s\S]*$/gu, "")
    .trimEnd();
}

function stripThinkingEnvelope(raw: string, stripActions = false): string {
  let out = stripDsmlArtifacts(raw);
  out = out.replace(/^```edupi-thinking\s*\n[\s\S]*?(?:\n```(?:\s*\n|$)|$)/u, "");
  out = out.replace(/^> \*\*(?:思考摘要|深度思考中…)\*\*\n(?:>.*\n?)*/u, "");
  if (stripActions) {
    out = out.replace(/```edupi-action[\s\S]*?```/gu, "");
    out = out.replace(/```edupi-workflow[\s\S]*?```/gu, "");
    out = out.replace(/```edupi-file[\s\S]*?```/gu, "");
    out = out.replace(/```edupi-standard-proposal[\s\S]*?```/gu, "");
    out = out.replace(/```edupi-connector-action[\s\S]*?```/gu, "");
    out = out.replace(/```edupi-app-action[\s\S]*?```/gu, "");
  }
  return out.trim();
}

function describeToolThinkingStep(toolName: string, argsRaw: string): { label: string; shape: ThinkingShape } {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(argsRaw || "{}") as Record<string, unknown>;
  } catch {
    // ignore invalid JSON args
  }
  const str = (key: string) => (typeof parsed[key] === "string" ? parsed[key].trim().slice(0, 18) : "");
  switch (toolName) {
    case "read_skill":
      return {
        label: `加载教学技能${str("skill_id_or_name") ? ` · ${str("skill_id_or_name")}` : ""}`,
        shape: "magnifier",
      };
    case "edupi_compile_latex":
      return {
        label: `编译专属 LaTeX 模板${str("title") ? ` · ${str("title")}` : ""}`,
        shape: "arm",
      };
    case "edupi_produce_teaching_doc":
      return {
        label: `制作教学文档${str("title") ? ` · ${str("title")}` : ""}`,
        shape: "arm",
      };
    case "edupi_generate_word":
      return { label: `排版 Word 文档${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_edit_docx":
      return { label: `原位无损精排 Word${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_generate_ppt":
      return { label: `制作 16:9 PPT 课件${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_generate_excel":
      return { label: `生成 Excel 公式表${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_generate_pdf_latex":
      return { label: `真 XeLaTeX 排版 PDF${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_generate_image":
      return {
        label: str("mode") === "ai"
          ? `AI 绘制教学配图${str("title") ? ` · ${str("title")}` : ""}`
          : `绘制高清数学/数据图表${str("title") ? ` · ${str("title")}` : ""}`,
        shape: "arm",
      };
    case "edupi_web_search":
      return { label: `联网检索资料${str("query") ? ` · ${str("query")}` : ""}`, shape: "magnifier" };
    case "edupi_fetch_webpage":
      return { label: "抓取网页全文正文", shape: "magnifier" };
    case "edupi_parse_document":
      return { label: "解析读取文档正文与公式", shape: "magnifier" };
    case "search_bucket_knowledge":
      return { label: `检索云空间资料${str("query") ? ` · ${str("query")}` : ""}`, shape: "magnifier" };
    case "edupi_python_compute":
      return { label: "核对答案与数据", shape: "cube" };
    case "edupi_generate_diagram":
      return { label: `绘制中文结构图${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_generate_audio":
      return { label: `合成教学音频 MP3${str("title") ? ` · ${str("title")}` : ""}`, shape: "arm" };
    case "edupi_bundle_files":
      return { label: `打包材料${str("title") ? ` · ${str("title")}` : ""}`, shape: "gift" };
    case "lookup_student":
      return {
        label: `查询学生档案${str("query") ? ` · ${str("query")}` : ""}`,
        shape: "magnifier",
      };
    case "edupi_student_records": {
      const act = str("action") || "list";
      if (act === "record") {
        const names = Array.isArray(parsed.student_names)
          ? parsed.student_names.map((v) => String(v).trim()).filter(Boolean).slice(0, 2).join("、")
          : "";
        return { label: `写入学生档案记录${names ? ` · ${names}` : ""}`, shape: "bricks" };
      }
      if (act === "update") return { label: "修订学生图谱记录", shape: "bricks" };
      if (act === "delete") return { label: "归档学生图谱记录", shape: "bricks" };
      return {
        label: `检索学生图谱记录${str("student_query") ? ` · ${str("student_query")}` : ""}`,
        shape: "magnifier",
      };
    }
    case "edupi_update_student_profile": {
      const nm = str("student_name");
      const act = str("action");
      return {
        label: `${act === "create" ? "新建学生档案" : "更新学生档案"}${nm ? ` · ${nm}` : ""}`,
        shape: "bricks",
      };
    }
    case "edupi_create_task":
      return { label: `新建教学任务${str("title") ? ` · ${str("title")}` : ""}`, shape: "bricks" };
    case "edupi_update_task":
      return { label: "更新任务进度与状态", shape: "bricks" };
    case "edupi_calendar": {
      const isList = (str("action") || "list") === "list";
      return { label: isList ? "读取周课表与校历" : "更新周课表与校历", shape: isList ? "magnifier" : "bricks" };
    }
    case "edupi_memory_write":
      return { label: "写入长期教学记忆", shape: "bricks" };
    case "edupi_memory_forget":
      return { label: "整理过期教学记忆", shape: "bricks" };
    case "edupi_facts":
      return { label: str("action") === "capture" ? "记录教育事实候选" : "核对工作区教育事实", shape: "cube" };
    case "edupi_preparation_artifact": {
      const isWrite = str("action") === "create_or_revise";
      return { label: isWrite ? "生成持久化教学产物" : "读取教学产物", shape: isWrite ? "arm" : "magnifier" };
    }
    case "edupi_classroom":
      return { label: "读取班级成绩与方案", shape: "cube" };
    case "edupi_materials":
      return { label: "检索工作区材料库", shape: "magnifier" };
    case "edupi_reminders": {
      const isSchedule = str("action") === "schedule";
      return { label: isSchedule ? "安排主动待办提醒" : "核对待办提醒列表", shape: isSchedule ? "arm" : "magnifier" };
    }
    case "edupi_subconscious_note":
      return { label: "记录长期观察笔记", shape: "cube" };
    case "edupi_subconscious_review":
      return { label: "翻看近期教学发现", shape: "magnifier" };
    case "edupi_get_deliverable_policy":
      return { label: "查看你的主动交付偏好", shape: "magnifier" };
    case "edupi_save_deliverable_spec":
      return { label: "记住你的交付版式偏好", shape: "arm" };
    case "edupi_propose_classroom_standard":
      return {
        label: `提炼校本评价标准${str("standard_name") ? ` · ${str("standard_name")}` : ""}`,
        shape: "bricks",
      };
    case "edupi_app_control":
      return {
        label: str("summary") ? `执行应用控制 · ${str("summary")}` : "控制 App 界面与设置",
        shape: "arm",
      };
    case "edupi_manage_app_settings":
      return {
        label: str("operation") === "get_all_settings" ? "读取全部系统设置状态" : "同步更新云端系统设置",
        shape: "arm",
      };
    case "edupi_connectors_list":
      return { label: "查看已接入中国生态连接器", shape: "magnifier" };
    case "edupi_connector_read":
      return {
        label: `检索连接器${str("connector_id") ? ` · ${str("connector_id")}` : ""}`,
        shape: "magnifier",
      };
    case "edupi_connector_propose_send":
      return { label: "起草连接器确认发送卡片", shape: "arm" };
    case "zhixue_sync_now":
      return {
        label: `同步智学网学情${str("month") ? ` (${str("month")})` : ""}`,
        shape: "magnifier",
      };
    case "zhixue_class_report":
      return { label: "分析智学网班级成绩与薄弱项", shape: "cube" };
    case "zhixue_student_trend":
      return {
        label: `追踪智学网学生趋势${str("student_name") ? ` · ${str("student_name")}` : ""}`,
        shape: "magnifier",
      };
    case "zhixue_monthly_report_pack":
      return {
        label: `生成智学网月度学情报告${str("month") ? ` (${str("month")})` : ""}`,
        shape: "cube",
      };
    case "jyeoo_question_bank":
      return {
        label: `检索菁优网题库${str("tool_name") ? ` · ${str("tool_name")}` : ""}`,
        shape: "magnifier",
      };
    case "cn21jy_edu_resource":
      return {
        label: `检索21世纪教育资源${str("tool_name") ? ` · ${str("tool_name")}` : ""}`,
        shape: "magnifier",
      };
    case "wslh_class_brief":
      return { label: "读取今日班情概况", shape: "magnifier" };
    case "wslh_attendance_query":
      return { label: "核对班级考勤明细", shape: "magnifier" };
    case "wslh_behavior_summary":
      return { label: "分析班级行为积分", shape: "cube" };
    case "wslh_student_dossier":
      return {
        label: `查询万事留痕档案${str("student_name") ? ` · ${str("student_name")}` : ""}`,
        shape: "magnifier",
      };
    case "wslh_homework_and_tasks":
      return { label: "核对作业与通知进度", shape: "magnifier" };
    case "wslh_risks_and_followups":
      return { label: "排查班级风险与待跟进", shape: "cube" };
    case "wslh_notes_and_recordings":
      return { label: "检索随手留痕与录音库", shape: "magnifier" };
    case "wslh_grades_overview":
      return { label: "分析班级成绩数据", shape: "cube" };
    case "wslh_seating_and_timetable":
      return { label: "读取座位表与班级课表", shape: "magnifier" };
    case "wslh_duty_and_pe":
      return { label: "核对值日与体育考勤", shape: "cube" };
    case "wslh_praises_and_shop":
      return { label: "查询表扬记录与积分商城", shape: "magnifier" };
    case "wslh_heartbeat_and_reminders":
      return { label: "扫描班务主动提醒脉搏", shape: "cube" };
    case "edupi_schedule_urgent_call":
      return {
        label: `发起/预约紧急来电${str("title") ? ` · ${str("title").slice(0, 14)}` : ""}`,
        shape: "arm",
      };
    default:
      if (toolName.startsWith("wslh_propose_")) {
        return { label: "起草班务确认执行卡片", shape: "arm" };
      }
      if (toolName.startsWith("mcp__")) {
        return { label: `调用远程服务 · ${toolName.slice(5).replace(/__/gu, "/")}`, shape: "arm" };
      }
      return { label: `执行工具 · ${toolName}`, shape: "arm" };
  }
}

async function ocrImagesWithQwenVision(imageDataUrls: string[], hint?: string): Promise<string> {
  const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
  if (!qwenKey || imageDataUrls.length === 0) return "";
  const qwenBase = (
    Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
    "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
  ).replace(/\/+$/u, "");
  const modelId = Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max";
  try {
    const resp = await fetch(`${qwenBase}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${qwenKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        enable_thinking: false,
        temperature: 0.1,
        max_tokens: 2800,
        messages: [
          {
            role: "system",
            content:
              "你是高精度文档与表格 OCR 助手。请忠实完整地逐行识别图片中的所有文字、标题、表格列项、权重分值与细则（表格请用 Markdown 表格或清晰的层级条目还原），严禁省略或编造图片中不存在的内容。",
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: hint || "请完整识别并还原这些图片中的所有文字与表格内容：",
              },
              ...imageDataUrls.slice(0, 4).map((url) => ({
                type: "image_url",
                image_url: { url },
              })),
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(32_000),
    });
    if (!resp.ok) return "";
    const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return String(j?.choices?.[0]?.message?.content || "").trim().slice(0, 18_000);
  } catch {
    return "";
  }
}

async function runCloudTurn(params: {
  adminDb: AdminDb;
  userDb?: AdminDb;
  workspaceId: string;
  actorId: string;
  sessionId: string;
  messageId: string;
  linkedTaskId: string | null;
  cfg: CloudLlmConfig;
  thinkingLevel?: ThinkingLevel;
  attachments?: ChatAttachmentInput[];
  wslhToken?: string | null;
  clientAppState?: Record<string, unknown> | null;
}) {
  const { adminDb, userDb, workspaceId, actorId, sessionId, messageId, linkedTaskId, cfg } = params;
  const wslhToken = params.wslhToken || null;
  const effectiveThinking = params.thinkingLevel || cfg.thinkingLevel || "off";
  const imageAttachments = (params.attachments || []).filter((a) => a.kind === "image" && a.data_url);
  const runnerId = `cloud-${cfg.provider}`;

  const flush = async (
    status: "streaming" | "completed" | "error",
    content: string,
    opts: { toolName?: string | null; toolStatus?: string | null; errorMessage?: string | null } = {},
  ) => {
    const nowIso = new Date().toISOString();
    await adminDb
      .from("chat_messages")
      .update({
        content,
        status,
        runner_kind: "cloud",
        runner_id: runnerId,
        tool_name: opts.toolName ?? null,
        tool_status: opts.toolStatus ?? null,
        error_message: opts.errorMessage ?? null,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("message_id", messageId)
      .neq("status", "cancelled");

    if (status === "completed" || status === "error") {
      const cleanPreview = stripThinkingEnvelope(content, true).slice(0, 120);
      await adminDb
        .from("chat_sessions")
        .update({
          status: "idle",
          ...(cleanPreview ? { last_message_preview: cleanPreview } : {}),
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("session_id", sessionId);
    }
  };

  try {
    await flush("streaming", "");

    const [allSkills, allMcpServers] = await Promise.all([
      ensureBuiltinSkills(adminDb, workspaceId),
      listWorkspaceMcpServers(adminDb, workspaceId),
    ]);
    const enabledSkills = allSkills.filter((s) => s.enabled);
    const enabledMcpServers = allMcpServers.filter((m) => m.enabled);

    const [{ data: rawHistRows }, { data: rosterRows }] = await Promise.all([
      adminDb
        .from("chat_messages")
        .select("role,content,status,seq")
        .eq("workspace_id", workspaceId)
        .eq("session_id", sessionId)
        .neq("message_id", messageId)
        .order("seq", { ascending: false })
        .limit(24),
      adminDb
        .from("student_profiles")
        .select("name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(120),
    ]);
    // Reverse DESC->ASC so we ALWAYS keep the MOST RECENT 24 messages in chronological order
    // (fixes >24-message sessions dropping the brand-new user turn!)
    const histRows = Array.isArray(rawHistRows) ? [...rawHistRows].reverse() : [];

    const latestUserRow = [...histRows]
      .reverse()
      .find((r) => r.role === "user" && typeof r.content === "string" && r.content.trim());
    const latestUserTextForCompile = latestUserRow ? String(latestUserRow.content) : "";
    const rosterNames = (Array.isArray(rosterRows) ? rosterRows : [])
      .map((r: { name?: unknown }) => String(r.name || "").trim())
      .filter(Boolean);

    const [baseSystemPrompt, perception] = await Promise.all([
      buildWorkspaceSystemPrompt(
        adminDb,
        workspaceId,
        linkedTaskId,
        cfg.systemPromptExtra,
        enabledSkills,
        enabledMcpServers,
        cfg.toolPreset,
        effectiveThinking,
        Boolean(wslhToken),
        latestUserTextForCompile,
        imageAttachments.length > 0,
      ),
      runSameTurnPerceptionAndContext({
        adminDb,
        workspaceId,
        userText: latestUserTextForCompile,
        rosterNames,
        messageId,
      }),
    ]);
    const turnIntent = classifyMobileChatIntent(latestUserTextForCompile, {
      hasAttachments: imageAttachments.length > 0,
      hasLinkedTask: Boolean(linkedTaskId),
    });
    const clientStateSection = params.clientAppState && typeof params.clientAppState === "object"
      ? `\n\n## 当前手机 App 实时状态快照（供直接回答现状并精确执行 edupi_app_control）\n${JSON.stringify(params.clientAppState).slice(0, 1800)}`
      : "";
    const systemPrompt = `${
      perception.contextBlock && turnIntent.intent !== "fast_chat"
        ? `${baseSystemPrompt}\n\n${perception.contextBlock}`
        : baseSystemPrompt
    }${clientStateSection}`;

    const { openAiTools, mcpBindings } = buildCloudToolsForTurn({
      toolPreset: cfg.toolPreset,
      enabledSkills,
      enabledMcpServers,
      hasWslhToken: Boolean(wslhToken),
    });

    const llmMessages: Array<Record<string, unknown>> = [
      { role: "system", content: systemPrompt },
    ];
    for (let hIdx = 0; hIdx < histRows.length; hIdx += 1) {
      const row = histRows[hIdx];
      if ((row.role === "user" || row.role === "assistant") && typeof row.content === "string" && row.content.trim()) {
        let cleanedHist = row.role === "assistant"
          ? stripThinkingEnvelope(row.content, false)
              .replace(/```edupi-workflow[\s\S]*?```/gu, "[已展示 4-Agent 教研协作流转记录]")
              .replace(/```edupi-standard-proposal[\s\S]*?```/gu, "[已展示校本课堂评价标准确认卡片]")
              .replace(/```edupi-app-action[\s\S]*?```/gu, "[已执行应用控制指令]")
          : row.content.trim();
        // Compact oversized attachment bodies (>2600 chars) in older turns (>3 messages ago)
        // while 100% preserving [原文件存储路径: ...] so edupi_edit_docx still works without bloating latency.
        const isOlderTurn = hIdx < histRows.length - 3;
        if (isOlderTurn && row.role === "user" && cleanedHist.length > 2600 && cleanedHist.includes("--- 附件内容：")) {
          const storagePaths = Array.from(cleanedHist.matchAll(/\[原文件存储路径:\s*[^\]]+\]/gu)).map((m) => m[0]);
          const markerIdx = cleanedHist.indexOf("--- 附件内容：");
          const headPart = cleanedHist.slice(0, Math.min(markerIdx + 360, 1400)).trim();
          const pathBlock = storagePaths.length > 0 ? `\n${storagePaths.join("\n")}` : "";
          cleanedHist = `${headPart}${pathBlock}\n[早期轮次附件长正文已自动折叠，共 ${cleanedHist.length} 字；如需查看全文或原位改卷可直接使用上述路径或工具]`;
        }
        if (cleanedHist) {
          llmMessages.push({ role: row.role, content: cleanedHist });
        }
      }
    }

    // Attach multimodal images onto the latest user message when images were uploaded
    let lastUserIdx = -1;
    for (let i = llmMessages.length - 1; i >= 0; i -= 1) {
      if (llmMessages[i].role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    let multimodalActive = false;
    const originalLastUserText = lastUserIdx >= 0 ? String(llmMessages[lastUserIdx].content || "") : "";
    if (lastUserIdx >= 0 && imageAttachments.length > 0) {
      multimodalActive = true;
      llmMessages[lastUserIdx] = {
        role: "user",
        content: [
          { type: "text", text: originalLastUserText },
          ...imageAttachments.map((img) => ({
            type: "image_url",
            image_url: { url: img.data_url },
          })),
        ],
      };
    }

    const endpoint = `${cfg.baseUrl}/chat/completions`;
    const turnStartedAt = Date.now();
    let thinkingFinishedAt: number | null = null;
    let lastElapsedMs = 100;
    const thinkingSteps: ThinkingStepEntry[] = [];
    const reasoningParts: string[] = [];
    const generatedFileCards: Array<{ id: string; title: string; fileName: string; markdownCard: string }> = [];
    const generatedWorkflowCards: Array<{ id: string; markdownCard: string }> = [];
    let liveWorkflowCard = "";
    const standardProposalCards: Array<{ id: string; markdownCard: string }> = [];
    const appActionCards: Array<{ id: string; markdownCard: string }> = [];
    const invalidateScopes = new Set<string>();
    let finalAnswer = "";
    let reasoningParamEnabled = effectiveThinking !== "off";

    const pushThinkingStep = (label: string, shape: ThinkingShape) => {
      const cleanLabel = label.trim().slice(0, 64);
      if (!cleanLabel) return;
      if (shape !== "gift") {
        thinkingFinishedAt = null;
        // Strip any premature "整理最终回复" gift step if a subsequent tool round starts
        for (let idx = thinkingSteps.length - 1; idx >= 0; idx -= 1) {
          if (thinkingSteps[idx].shape === "gift") {
            thinkingSteps.splice(idx, 1);
          }
        }
      }
      for (const s of thinkingSteps) {
        s.status = "done";
      }
      const prev = thinkingSteps[thinkingSteps.length - 1];
      if (prev && prev.label === cleanLabel) {
        prev.status = "active";
        prev.shape = shape;
        return;
      }
      thinkingSteps.push({ label: cleanLabel, shape, status: "active" });
      if (thinkingSteps.length > 10) {
        thinkingSteps.splice(0, thinkingSteps.length - 10);
      }
    };

    const composeMessageContent = (opts: {
      state: "thinking" | "complete";
      answerText: string;
      liveReasoning?: string;
    }) => {
      const cleanedAnswer = stripDsmlArtifacts(opts.answerText).trim();
      const mergedReasoning = [...reasoningParts, opts.liveReasoning || ""]
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 2600);

      const stepsOut: ThinkingStepEntry[] = thinkingSteps.map((s) => ({
        label: s.label,
        shape: s.shape,
        status: opts.state === "complete" ? "done" : s.status,
      }));
      if (opts.state === "complete" && (stepsOut.length > 0 || mergedReasoning.length > 0)) {
        if (thinkingFinishedAt === null) {
          thinkingFinishedAt = Date.now();
        }
        if (stepsOut.length === 0) {
          stepsOut.push({ label: "深度推理与核对结论", shape: "cube", status: "done" });
        }
        const lastStep = stepsOut[stepsOut.length - 1];
        if (!lastStep || lastStep.shape !== "gift") {
          stepsOut.push({ label: "整理最终回复", shape: "gift", status: "done" });
        }
      }

      if (stepsOut.length === 0 && !mergedReasoning) {
        return cleanedAnswer;
      }

      const endMs = opts.state === "complete" && thinkingFinishedAt !== null ? thinkingFinishedAt : Date.now();
      const monotonicElapsed = Math.max(lastElapsedMs, 100, endMs - turnStartedAt);
      lastElapsedMs = monotonicElapsed;
      const payload: Record<string, unknown> = {
        state: opts.state,
        elapsedMs: monotonicElapsed,
        steps: stepsOut,
      };
      if (mergedReasoning) {
        payload.reasoning = mergedReasoning;
      }
      const header = `\`\`\`edupi-thinking\n${JSON.stringify(payload)}\n\`\`\``;
      return cleanedAnswer ? `${header}\n\n${cleanedAnswer}` : header;
    };

    const buildThinkingBodyExtras = (): Record<string, unknown> => {
      if (!reasoningParamEnabled || effectiveThinking === "off") return {};
      const modelLower = cfg.modelId.toLowerCase();
      const baseLower = cfg.baseUrl.toLowerCase();
      if (cfg.provider === "deepseek" || baseLower.includes("deepseek.com")) {
        if (modelLower.includes("reasoner")) return {};
        if (effectiveThinking === "medium" || effectiveThinking === "high") {
          return { thinking: { type: "enabled" } };
        }
        return {};
      }
      if (modelLower.startsWith("o1") || modelLower.startsWith("o3") || modelLower.startsWith("o4") || modelLower.includes("gpt-5") || baseLower.includes("openai.com")) {
        return { reasoning_effort: effectiveThinking };
      }
      if (modelLower.includes("qwen") || baseLower.includes("dashscope")) {
        return { enable_thinking: true };
      }
      if (modelLower.includes("glm") || baseLower.includes("bigmodel")) {
        return { thinking: { type: "enabled" } };
      }
      return {};
    };

    // Full 6-round agentic tool loop (matches Desktop multi-step teaching workflow!)
    // Use fast fallback model right away for background voice dispatches or multi-tool file studio turns when available
    const wantsFastStudioModel =
      Boolean(cfg.fallbackModelId) &&
      (originalLastUserText.includes("[语音后台派单]") ||
        /(PPT|ppt|课件|教案|学案|导学案|作业|练习|题单|试卷|真题|组卷|搜卷|题库|菁优|21世纪|二一|jyeoo|21cnjy|Word|word|docx|排版|重排|学生卷|教师卷|Excel|xlsx|PDF|pdf|LaTeX|latex|生成图片|配图|柱状图|折线图|函数图|思维导图|流程图|时间轴|座位图|音频|听力|范读|MP3|mp3|打包|ZIP|zip|合并PDF|验算|解析|智学网|zhixue_|edupi_produce_teaching_doc|edupi_edit_docx|edupi_generate_|edupi_bundle_|edupi_python_|edupi_parse_)/u.test(
          originalLastUserText,
        ));
    let stickyFallbackModel: string | null = wantsFastStudioModel ? (cfg.fallbackModelId ?? null) : null;
    let gvrRepairUsed = false;
    for (let round = 0; round < 6; round += 1) {
      if (await isMessageCancelled(adminDb, workspaceId, messageId)) return;
      const roundStartMs = Date.now();

      const allowTools = round < 5 && openAiTools.length > 0;
      let activeModelId = stickyFallbackModel || cfg.modelId;
      const hasFallbackModel = Boolean(cfg.fallbackModelId && cfg.fallbackModelId !== activeModelId);
      const sendCompletion = async (withExtras: boolean, modelOverride?: string, headerTimeoutMs = 45_000) => {
        const controller = new AbortController();
        const headerTimer = setTimeout(() => controller.abort("header_timeout"), headerTimeoutMs);
        try {
          const resp = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "EduPi-Cloud-Runtime/2.0",
              Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
              model: modelOverride || activeModelId,
              messages: llmMessages,
              stream: true,
              temperature: effectiveThinking === "off" ? 0.4 : 0.6,
              ...(withExtras ? buildThinkingBodyExtras() : {}),
              ...(allowTools ? { tools: openAiTools, tool_choice: "auto" } : {}),
            }),
            signal: controller.signal,
          });
          clearTimeout(headerTimer);
          // Once headers arrive: allow up to 210s total for long Word/PPT/PDF payloads,
          // paired with a 45s idle-chunk watchdog that aborts promptly if upstream truly stalls.
          const streamTimer = setTimeout(() => controller.abort("stream_timeout"), 210_000);
          let idleTimer: ReturnType<typeof setTimeout> | null = setTimeout(
            () => controller.abort("idle_timeout"),
            45_000,
          );
          const resetIdleTimer = () => {
            if (idleTimer !== null) clearTimeout(idleTimer);
            idleTimer = setTimeout(() => controller.abort("idle_timeout"), 45_000);
          };
          const clearAllTimers = () => {
            clearTimeout(streamTimer);
            if (idleTimer !== null) {
              clearTimeout(idleTimer);
              idleTimer = null;
            }
          };
          return { response: resp, clearStreamTimer: clearAllTimers, resetIdleTimer };
        } catch (err) {
          clearTimeout(headerTimer);
          throw err;
        }
      };

      let response: Response;
      let clearStreamTimer: () => void = () => {};
      let resetIdleTimer: () => void = () => {};
      try {
        // Keep primary free-tier header timeout tight (14s) when fast fallback (coding-l1 ~2.2s) is available
        const firstTry = await sendCompletion(true, activeModelId, hasFallbackModel ? 14_000 : 50_000);
        response = firstTry.response;
        clearStreamTimer = firstTry.clearStreamTimer;
        resetIdleTimer = firstTry.resetIdleTimer;
      } catch (primaryErr) {
        if (hasFallbackModel && cfg.fallbackModelId) {
          activeModelId = cfg.fallbackModelId;
          stickyFallbackModel = cfg.fallbackModelId;
          const fbTry = await sendCompletion(true, activeModelId, 45_000);
          response = fbTry.response;
          clearStreamTimer = fbTry.clearStreamTimer;
          resetIdleTimer = fbTry.resetIdleTimer;
        } else {
          throw primaryErr;
        }
      }
      if (!response.ok && hasFallbackModel && cfg.fallbackModelId && cfg.fallbackModelId !== activeModelId) {
        clearStreamTimer();
        activeModelId = cfg.fallbackModelId;
        stickyFallbackModel = cfg.fallbackModelId;
        const fbTry = await sendCompletion(true, activeModelId, 45_000);
        response = fbTry.response;
        clearStreamTimer = fbTry.clearStreamTimer;
        resetIdleTimer = fbTry.resetIdleTimer;
      }
      if (!response.ok && (response.status === 400 || response.status === 422)) {
        // Automatic graceful fallback: strip reasoning extras or vision blocks if upstream model rejects them
        if (reasoningParamEnabled && Object.keys(buildThinkingBodyExtras()).length > 0) {
          clearStreamTimer();
          reasoningParamEnabled = false;
          const retry1 = await sendCompletion(false, activeModelId);
          response = retry1.response;
          clearStreamTimer = retry1.clearStreamTimer;
          resetIdleTimer = retry1.resetIdleTimer;
        }
        if (!response.ok && (response.status === 400 || response.status === 422) && multimodalActive && lastUserIdx >= 0) {
          clearStreamTimer();
          multimodalActive = false;
          const imgNames = imageAttachments.map((a) => a.name).join("、");
          // Strictly honor workspace quota before calling server-billed Qwen Vision OCR
          let canUseServerOcr = cfg.source === "server_default";
          if (!canUseServerOcr) {
            try {
              const qPol = await resolveWorkspaceQuotaPolicy(adminDb, workspaceId);
              canUseServerOcr = qPol.allow_server_default_llm;
            } catch {
              canUseServerOcr = false;
            }
          }
          const ocrText = canUseServerOcr
            ? await ocrImagesWithQwenVision(imageAttachments.map((a) => a.data_url!).filter(Boolean))
            : "";
          llmMessages[lastUserIdx] = {
            role: "user",
            content: ocrText
              ? `${originalLastUserText}\n\n--- 已通过视觉识别提取图片内容（${imgNames}）---\n${ocrText}`
              : `${originalLastUserText}\n\n[系统提示：用户附带了图片（${imgNames}），但当前云端模型 ${activeModelId} 暂不支持原生图像输入${canUseServerOcr ? "且视觉识别暂不可用" : ""}。请礼貌告知老师，并建议在模型配置中切换支持识图的模型或直接粘贴文字/Word/PDF 文档。]`,
          };
          const retry2 = await sendCompletion(false, activeModelId);
          response = retry2.response;
          clearStreamTimer = retry2.clearStreamTimer;
          resetIdleTimer = retry2.resetIdleTimer;
        }
      }

      if (!response.ok || !response.body) {
        clearStreamTimer();
        const errText = await response.text().catch(() => "");
        throw new Error(`云端模型请求失败 (HTTP ${response.status})${errText ? `: ${errText.slice(0, 180)}` : ""}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let roundContent = "";
      let roundReasoning = "";
      let reasoningStepMarked = false;
      let answerStepMarked = false;
      let toolArgsStepEntry: ThinkingStepEntry | null = null;
      let lastFlushAt = Date.now();
      const toolCallsByIndex = new Map<number, { id: string; name: string; arguments: string }>();

      const formatToolArgsProgress = (toolName: string, argChars: number): string => {
        const formatted = argChars.toLocaleString("en-US");
        if (toolName === "edupi_produce_teaching_doc") return `正在整理文档内容（已写入 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_word") return `正在编写 Word 文档内容（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_edit_docx") return `正在准备 Word 原位排版指令（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_ppt") return `正在编写 PPT 课件页面（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_pdf_latex") return `正在编写 XeLaTeX/PDF 正文（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_excel") return `正在构建 Excel 表格与公式（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_diagram") return `正在编排结构化图示内容（已生成 ${formatted} 字符）…`;
        if (toolName === "edupi_generate_audio") return `正在整理语音脚本（已生成 ${formatted} 字符）…`;
        return `正在准备工具内容（已生成 ${formatted} 字符）…`;
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            resetIdleTimer();
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{
                  delta?: {
                    content?: string | null;
                    reasoning_content?: string | null;
                    tool_calls?: Array<{
                      index?: number;
                      id?: string;
                      function?: { name?: string; arguments?: string };
                    }>;
                  };
                }>;
              };
              const delta = parsed.choices?.[0]?.delta;
              if (!delta) continue;
              if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) {
                roundReasoning += delta.reasoning_content;
                if (!reasoningStepMarked) {
                  reasoningStepMarked = true;
                  if (thinkingSteps.length === 0) {
                    pushThinkingStep("理解问题与读取上下文", "magnifier");
                  }
                  pushThinkingStep(round === 0 ? "梳理思路与核对依据" : "综合工具结果进行推演", "cube");
                }
                if (Date.now() - lastFlushAt >= 700) {
                  lastFlushAt = Date.now();
                  if (await isMessageCancelled(adminDb, workspaceId, messageId)) {
                    await reader.cancel().catch(() => {});
                    return;
                  }
                  await flush(
                    "streaming",
                    composeMessageContent({
                      state: "thinking",
                      answerText: toolCallsByIndex.size === 0 ? roundContent : "",
                      liveReasoning: roundReasoning,
                    }),
                  );
                }
              }
              if (typeof delta.content === "string" && delta.content.length > 0) {
                roundContent += delta.content;
                if (toolCallsByIndex.size === 0) {
                  const trimmedLen = roundContent.trim().length;
                  if (
                    !answerStepMarked &&
                    trimmedLen >= 16 &&
                    (thinkingSteps.length > 0 || roundReasoning.length > 0)
                  ) {
                    answerStepMarked = true;
                    pushThinkingStep("整理最终回复", "gift");
                  }
                  if (trimmedLen >= 8 && Date.now() - lastFlushAt >= 650) {
                    lastFlushAt = Date.now();
                    if (await isMessageCancelled(adminDb, workspaceId, messageId)) {
                      await reader.cancel().catch(() => {});
                      return;
                    }
                    const hasThinking = thinkingSteps.length > 0 || roundReasoning.length > 0;
                    await flush(
                      "streaming",
                      composeMessageContent({
                        state: hasThinking && trimmedLen >= 16 ? "complete" : "thinking",
                        answerText: liveWorkflowCard ? `${liveWorkflowCard}\n\n${roundContent}` : roundContent,
                        liveReasoning: roundReasoning,
                      }),
                    );
                  }
                }
              }
              if (Array.isArray(delta.tool_calls)) {
                for (const tc of delta.tool_calls) {
                  const idx = typeof tc.index === "number" ? tc.index : 0;
                  const existing = toolCallsByIndex.get(idx) || {
                    id: tc.id || `call_${idx}_${Date.now()}`,
                    name: "",
                    arguments: "",
                  };
                  if (tc.id) existing.id = tc.id;
                  if (tc.function?.name) existing.name += tc.function.name;
                  if (tc.function?.arguments) existing.arguments += tc.function.arguments;
                  toolCallsByIndex.set(idx, existing);
                }
                // Live heartbeat every 1.8s while streaming large tool arguments (e.g. long Word/PPT/PDF markdown)
                // so the iPhone UI shows real progress, Cancel stays responsive, and updated_at never goes stale!
                if (toolCallsByIndex.size > 0 && Date.now() - lastFlushAt >= 1800) {
                  lastFlushAt = Date.now();
                  if (await isMessageCancelled(adminDb, workspaceId, messageId)) {
                    await reader.cancel().catch(() => {});
                    return;
                  }
                  let totalArgChars = 0;
                  let primaryToolName = "";
                  for (const entry of toolCallsByIndex.values()) {
                    totalArgChars += entry.arguments.length;
                    if (!primaryToolName && entry.name) primaryToolName = entry.name;
                  }
                  if (primaryToolName && totalArgChars >= 24) {
                    const progressLabel = formatToolArgsProgress(primaryToolName, totalArgChars);
                    if (toolArgsStepEntry && thinkingSteps.includes(toolArgsStepEntry)) {
                      toolArgsStepEntry.label = progressLabel.slice(0, 64);
                      toolArgsStepEntry.status = "active";
                    } else {
                      pushThinkingStep(progressLabel, "cube");
                      toolArgsStepEntry = thinkingSteps[thinkingSteps.length - 1] ?? null;
                    }
                    await flush(
                      "streaming",
                      composeMessageContent({
                        state: "thinking",
                        answerText: "",
                        liveReasoning: roundReasoning,
                      }),
                      { toolName: primaryToolName, toolStatus: progressLabel },
                    );
                  }
                }
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } finally {
        clearStreamTimer();
      }

      if (roundReasoning.trim()) {
        reasoningParts.push(roundReasoning.trim());
      }
      // If primary free model took >8s on this round, automatically promote to fast fallback for subsequent rounds
      if (!stickyFallbackModel && cfg.fallbackModelId && Date.now() - roundStartMs > 8_000) {
        stickyFallbackModel = cfg.fallbackModelId;
      }

      const requestedTools = Array.from(toolCallsByIndex.values()).filter((t) => t.name);
      if (requestedTools.length === 0) {
        const candidateAnswer = stripDsmlArtifacts(roundContent).trim();
        if (
          turnIntent.gvr_mode === "gvr_verified" &&
          !gvrRepairUsed &&
          round < 5 &&
          candidateAnswer.length >= 20
        ) {
          const gvrEval = evaluateCloudGvrTurn({
            intent: turnIntent.intent,
            userText: originalLastUserText,
            draftText: candidateAnswer,
            rosterNames,
          });
          if (gvrEval.checked && !gvrEval.verified && gvrEval.issues.length > 0) {
            gvrRepairUsed = true;
            pushThinkingStep("正在自动核对防串档与措辞细节…", "magnifier");
            await flush(
              "streaming",
              composeMessageContent({ state: "thinking", answerText: "" }),
              { toolName: "edu_verify_and_repair", toolStatus: "running" },
            );
            llmMessages.push({ role: "assistant", content: candidateAnswer });
            llmMessages.push({ role: "user", content: buildCloudGvrRepairPrompt(gvrEval) });
            continue;
          }
        }
        finalAnswer = candidateAnswer;
        break;
      }

      // Route intermediate pre-tool narration into collapsible reasoning instead of polluting the final answer
      const intermediateNote = stripDsmlArtifacts(roundContent).trim();
      if (intermediateNote) {
        reasoningParts.push(intermediateNote);
      }

      llmMessages.push({
        role: "assistant",
        content: roundContent || null,
        tool_calls: requestedTools.map((t) => ({
          id: t.id,
          type: "function",
          function: { name: t.name, arguments: t.arguments || "{}" },
        })),
      });

      for (const tool of requestedTools) {
        const stepInfo = describeToolThinkingStep(tool.name, tool.arguments);
        pushThinkingStep(stepInfo.label, stepInfo.shape);
        await flush(
          "streaming",
          composeMessageContent({ state: "thinking", answerText: "" }),
          { toolName: tool.name, toolStatus: "running" },
        );
        // Keep updated_at alive every 25s during long-running cloud tools (e.g. multi-PDF report packs / AI image)
        // so the 120s stale-streaming watchdog never false-positives on active work.
        const toolHeartbeatTimer = setInterval(() => {
          void adminDb
            .from("chat_messages")
            .update({ updated_at: new Date().toISOString() })
            .eq("workspace_id", workspaceId)
            .eq("message_id", messageId)
            .eq("status", "streaming");
        }, 25_000);
        let resultStr = "";
        const qwenVisKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
        const studioVisionCfg =
          qwenVisKey && cfg.source === "server_default"
            ? {
                baseUrl: (
                  Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
                  "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
                ).replace(/\/+$/u, ""),
                apiKey: qwenVisKey,
                modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
              }
            : null;
        let lastWfFlushAt = 0;
        let lastWfStageSig = "";
        try {
          resultStr = await executeHarnessTool({
          adminDb,
          userDb,
          workspaceId,
          actorId,
          sessionId,
          linkedTaskId,
          enabledSkills,
          mcpBindings,
          wslhToken,
          latestUserText: originalLastUserText,
          llmCfg: {
            baseUrl: cfg.baseUrl,
            apiKey: cfg.apiKey,
            modelId: activeModelId || cfg.fallbackModelId || cfg.modelId,
          },
          visionCfg: studioVisionCfg,
          onWorkflowUpdate: async (workflow) => {
            const wfStages = Array.isArray(workflow.stages)
              ? (workflow.stages as Array<Record<string, unknown>>)
              : [];
            const stageSig = wfStages
              .map((s) => `${String(s.id || "")}:${String(s.status || "")}`)
              .join("|");
            const nowMs = Date.now();
            if (stageSig === lastWfStageSig && nowMs - lastWfFlushAt < 350) return;
            lastWfStageSig = stageSig;
            lastWfFlushAt = nowMs;
            liveWorkflowCard = `\`\`\`edupi-workflow\n${JSON.stringify(workflow)}\n\`\`\``;
            const activeStage =
              wfStages.find((s) => s.status === "running") ||
              [...wfStages].reverse().find((s) => s.status === "done" || s.status === "repaired");
            const liveToolStatus = activeStage
              ? `${String(activeStage.role || "协作中")}：${String(activeStage.summary || "").slice(0, 42)}`
              : "正在制作文档…";
            if (activeStage?.role) {
              pushThinkingStep(
                `${String(activeStage.role)}${activeStage.short_label ? ` · ${String(activeStage.short_label)}` : ""}`,
                "arm",
              );
            }
            await flush(
              "streaming",
              composeMessageContent({
                state: "thinking",
                answerText: liveWorkflowCard,
              }),
              { toolName: tool.name, toolStatus: liveToolStatus },
            );
          },
          onUrgentCallPush: (call) => dispatchUrgentCallPush(adminDb, workspaceId, call),
          onScheduleUrgentCallTimer: (callId, delayMs) => {
            scheduleBackground(
              (async () => {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
                await ringScheduledUrgentCallById(adminDb, workspaceId, callId);
              })(),
            );
          },
          onRunL4Scan: async () =>
            await runL4ProactiveScanForWorkspace(adminDb, workspaceId, {
              generatePrepDraft: true,
              sendPush: false,
              forceEvaluate: true,
            }) as unknown as Record<string, unknown>,
          onRunL4Dream: async () =>
            await runSubconsciousDreamForWorkspace({
              adminDb,
              workspaceId,
              cloudCfg: cfg,
            }) as unknown as Record<string, unknown>,
          onReadAnticipatoryPrefs: async () =>
            await readCoreV2AnticipatoryPrefs(adminDb, workspaceId) as unknown as Record<string, unknown>,
          onSaveAnticipatoryPrefs: async (patch) =>
            await saveCoreV2AnticipatoryPrefs(adminDb, workspaceId, patch) as unknown as Record<string, unknown>,
          onReanalyzeClassroomRecording: async (recordingId) => {
            const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL") || "http://172.18.0.1:18766").replace(/\/+$/u, "");
            const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
            const { data: rec } = await adminDb
              .from("classroom_recordings")
              .select("*")
              .eq("workspace_id", workspaceId)
              .eq("recording_id", recordingId)
              .maybeSingle();
            if (!rec) return { ok: false, error: "未找到对应课堂实录" };
            const existingTranscript = String(rec.polished_transcript || rec.transcript || "").trim();
            if (!existingTranscript) {
              return { ok: false, error: "该课尚未完成语音转写，请先在课堂实录页补传音频" };
            }
            // Re-query fresh active standards from DB so toggles made earlier in the same turn take effect!
            const { data: freshStdRows } = await adminDb
              .from("workspace_skills")
              .select("skill_id, name, rubric_json")
              .eq("workspace_id", workspaceId)
              .eq("skill_kind", "classroom_standard")
              .eq("enabled", true)
              .eq("apply_to_classroom", true);
            const activeStds = (freshStdRows || []).map((s: { skill_id: string; name: string; rubric_json: unknown }) => ({
              skill_id: s.skill_id,
              name: s.name,
              rubric: s.rubric_json,
            }));
            const prevStatus = String(rec.review_status || "reviewed");
            await adminDb
              .from("classroom_recordings")
              .update({
                review_status: "processing",
                processing_stage: "正在按本校最新标准重新分析…",
                processing_progress: 12,
                review_error: null,
                updated_at: new Date().toISOString(),
              })
              .eq("workspace_id", workspaceId)
              .eq("recording_id", recordingId);
            const rollback = async (reason: string) => {
              await adminDb
                .from("classroom_recordings")
                .update({
                  review_status: prevStatus === "processing" ? "failed" : prevStatus,
                  processing_stage: "调度失败",
                  processing_progress: 0,
                  review_error: reason.slice(0, 240),
                  updated_at: new Date().toISOString(),
                })
                .eq("workspace_id", workspaceId)
                .eq("recording_id", recordingId);
            };
            try {
              const r = await fetch(`${studioBase}/classroom/process`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-EduPi-Service-Key": serviceRoleKey,
                },
                body: JSON.stringify({
                  workspace_id: workspaceId,
                  recording_id: recordingId,
                  local_session_id: String(rec.local_session_id || ""),
                  lesson_title: String(rec.lesson_title || "课堂实录"),
                  subject: String(rec.subject || "学科"),
                  class_name: String(rec.class_name || "当前班级"),
                  duration_sec: Number(rec.duration_sec || 60),
                  acoustics: rec.acoustics || {},
                  audio_storage_paths: Array.isArray(rec.audio_storage_paths) ? rec.audio_storage_paths : [],
                  existing_transcript: existingTranscript,
                  force_asr: false,
                  allow_server_asr_key: false,
                  asr_api_key_override: null,
                  llm_cfg: {
                    base_url: cfg.baseUrl,
                    api_key: cfg.apiKey,
                    model_id: cfg.modelId,
                  },
                  classroom_standards: activeStds,
                }),
                signal: AbortSignal.timeout(12_000),
              });
              if (!r.ok) {
                await rollback(`后台分析服务返回 ${r.status}`);
                return { ok: false, status: r.status, error: `后台分析服务返回 ${r.status}` };
              }
              return { ok: true, status: r.status, standards_count: activeStds.length };
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              await rollback(`后台分析服务暂不可达：${msg}`);
              return { ok: false, error: msg };
            }
          },
          name: tool.name,
          argsRaw: tool.arguments,
        });
        } finally {
          clearInterval(toolHeartbeatTimer);
        }
        if (
          tool.name === "edupi_produce_teaching_doc" ||
          tool.name.startsWith("edupi_generate_") ||
          tool.name === "edupi_bundle_files" ||
          tool.name === "edupi_edit_docx"
        ) {
          try {
            const parsedRes = JSON.parse(resultStr) as {
              ok?: boolean;
              artifact_id?: string;
              title?: string;
              file_name?: string;
              markdown_card?: string;
              workflow_card?: string;
              workflow?: { workflow_id?: string };
              files?: Array<{
                artifact_id?: string;
                title?: string;
                file_name?: string;
                markdown_card?: string;
              }>;
            };
            if (parsedRes.workflow_card) {
              liveWorkflowCard = parsedRes.workflow_card;
              generatedWorkflowCards.push({
                id: String(parsedRes.workflow?.workflow_id || `wf_${Date.now().toString(36)}`),
                markdownCard: parsedRes.workflow_card,
              });
            }
            if (parsedRes.ok) {
              if (Array.isArray(parsedRes.files) && parsedRes.files.length > 0) {
                for (const item of parsedRes.files) {
                  if (item?.markdown_card) {
                    generatedFileCards.push({
                      id: String(item.artifact_id || ""),
                      title: String(item.title || parsedRes.title || "教学文件"),
                      fileName: String(item.file_name || "文件"),
                      markdownCard: item.markdown_card,
                    });
                  }
                }
              } else if (parsedRes.markdown_card) {
                generatedFileCards.push({
                  id: String(parsedRes.artifact_id || ""),
                  title: String(parsedRes.title || "教学文件"),
                  fileName: String(parsedRes.file_name || "文件"),
                  markdownCard: parsedRes.markdown_card,
                });
              }
            }
          } catch {
            // ignore non-JSON tool result
          }
        }
        if (tool.name === "edupi_propose_classroom_standard") {
          try {
            const parsedStd = JSON.parse(resultStr) as {
              ok?: boolean;
              suggested_skill_id?: string;
              markdown_card?: string;
            };
            if (parsedStd.ok && parsedStd.markdown_card) {
              standardProposalCards.push({
                id: String(parsedStd.suggested_skill_id || ""),
                markdownCard: parsedStd.markdown_card,
              });
            }
          } catch {
            // ignore non-JSON tool result
          }
        }
        if (tool.name === "edupi_app_control") {
          try {
            const parsedAct = JSON.parse(resultStr) as {
              ok?: boolean;
              action_id?: string;
              markdown_card?: string;
            };
            if (parsedAct.ok && parsedAct.markdown_card) {
              appActionCards.push({
                id: String(parsedAct.action_id || ""),
                markdownCard: parsedAct.markdown_card,
              });
            }
          } catch {
            // ignore non-JSON tool result
          }
        }
        if (tool.name === "edupi_manage_app_settings") {
          try {
            const parsedCfg = JSON.parse(resultStr) as {
              ok?: boolean;
              invalidate_scopes?: unknown;
            };
            if (parsedCfg.ok && Array.isArray(parsedCfg.invalidate_scopes)) {
              for (const sc of parsedCfg.invalidate_scopes) {
                if (typeof sc === "string" && sc.trim()) invalidateScopes.add(sc.trim());
              }
            }
          } catch {
            // ignore non-JSON tool result
          }
        }
        llmMessages.push({
          role: "tool",
          tool_call_id: tool.id,
          content: resultStr,
        });
      }
      await flush(
        "streaming",
        composeMessageContent({ state: "thinking", answerText: liveWorkflowCard }),
        { toolName: null, toolStatus: null },
      );
    }

    if (await isMessageCancelled(adminDb, workspaceId, messageId)) return;

    // Guarantee every generated workflow card, file/image card & tamper-proof standard proposal card is embedded cleanly
    let mergedFinalAnswer = finalAnswer || (generatedFileCards.length > 0 ? "已为您生成以下文件，点击即可预览、下载或转发给同事/家长：" : "已完成处理，暂无额外补充内容。");
    if (generatedWorkflowCards.length > 0) {
      mergedFinalAnswer = mergedFinalAnswer
        .replace(/```edupi-workflow[\s\S]*?```/gu, "")
        .replace(/\n{3,}/gu, "\n\n")
        .trim();
      const seenWfIds = new Set<string>();
      for (const wc of generatedWorkflowCards) {
        if (wc.id && seenWfIds.has(wc.id)) continue;
        if (wc.id) seenWfIds.add(wc.id);
        mergedFinalAnswer = `${mergedFinalAnswer}\n\n${wc.markdownCard}`;
      }
    }
    for (const card of generatedFileCards) {
      if (card.id && !mergedFinalAnswer.includes(card.id)) {
        mergedFinalAnswer = `${mergedFinalAnswer}\n\n${card.markdownCard}`;
      }
    }
    if (standardProposalCards.length > 0) {
      // ALWAYS strip any LLM-retyped/possibly-corrupted proposal blocks and append the 100%-valid server cards!
      mergedFinalAnswer = mergedFinalAnswer
        .replace(/```edupi-standard-proposal[\s\S]*?```/gu, "")
        .replace(/\n{3,}/gu, "\n\n")
        .trim();
      const seenStdIds = new Set<string>();
      for (const sc of standardProposalCards) {
        if (sc.id && seenStdIds.has(sc.id)) continue;
        if (sc.id) seenStdIds.add(sc.id);
        mergedFinalAnswer = `${mergedFinalAnswer}\n\n${sc.markdownCard}`;
      }
    }
    // Hermetically strip ALL LLM-generated/smuggled edupi-app-action blocks & unclosed fences before appending server cards!
    let prevLen = -1;
    while (mergedFinalAnswer.length !== prevLen) {
      prevLen = mergedFinalAnswer.length;
      mergedFinalAnswer = mergedFinalAnswer
        .replace(/`{3,}\s*edupi-app-action[\s\S]*?`{3,}/gu, "")
        .replace(/`{3,}\s*edupi-app-action[\s\S]*$/gu, "");
    }
    mergedFinalAnswer = mergedFinalAnswer
      .replace(/edupi-app-action/gu, "edupi_app_action")
      .replace(/\n{3,}/gu, "\n\n")
      .trim();
    if (invalidateScopes.size > 0) {
      const invId = `act_inv_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`;
      appActionCards.push({
        id: invId,
        markdownCard: [
          "```edupi-app-action",
          JSON.stringify({
            action_id: invId,
            summary: "已同步最新云端设置",
            commands: [{ op: "invalidate_queries", scopes: Array.from(invalidateScopes) }],
          }),
          "```",
        ].join("\n"),
      });
    }
    if (appActionCards.length > 0) {
      const seenActIds = new Set<string>();
      for (const ac of appActionCards) {
        if (ac.id && seenActIds.has(ac.id)) continue;
        if (ac.id) seenActIds.add(ac.id);
        mergedFinalAnswer = `${mergedFinalAnswer}\n\n${ac.markdownCard}`;
      }
    }

    await flush(
      "completed",
      composeMessageContent({
        state: "complete",
        answerText: mergedFinalAnswer,
      }),
    );

    // Fire background APNs completion notification for voice-dispatched tasks or newly generated files!
    const isVoiceBackgroundDispatch = originalLastUserText.includes("[语音后台派单]");
    if (isVoiceBackgroundDispatch || generatedFileCards.length > 0) {
      const pushTitle = generatedFileCards.length > 0
        ? `文件已做好：${generatedFileCards[0].title.slice(0, 26)}`
        : "后台任务已完成";
      const pushBody = generatedFileCards.length > 0
        ? `「${generatedFileCards[0].fileName}」已保存在对话与材料库，点击立即查看或转发。`
        : stripThinkingEnvelope(mergedFinalAnswer, true).slice(0, 90) || "小派已完成后台处理，点击返回对话查看。";
      void sendExpoPushBestEffort(adminDb, workspaceId, pushTitle, pushBody, {
        sessionId,
        route: "/chat",
        source: isVoiceBackgroundDispatch ? "voice_background_done" : "file_generated",
      });
    }
  } catch (err) {
    const rawMsg =
      typeof err === "string"
        ? err
        : err instanceof Error
          ? err.message
          : String(err || "");
    const lower = rawMsg.toLowerCase();
    let msg = rawMsg || "云端 AI 生成失败，请稍后重试。";
    if (lower.includes("stream_timeout")) {
      msg = "本次生成内容较长，超过单轮 3.5 分钟上限；建议拆分生成，或直接上传原版 .docx 走 0.2 秒原位精排。";
    } else if (lower.includes("idle_timeout")) {
      msg = "上游模型超过 45 秒未返回新数据，已自动中止以防卡死，请点击重试。";
    } else if (lower.includes("header_timeout") || lower.includes("aborted") || lower.includes("abort")) {
      msg = "云端模型响应超时，请稍后点击重试。";
    }
    // If files were already generated before a follow-up summary round timed out, deliver them cleanly instead of losing work!
    if (generatedFileCards.length > 0) {
      let salvaged = "文件已生成完成（收尾摘要因模型超时自动省略），点击下方卡片即可预览、下载或转发：";
      for (const card of generatedFileCards) {
        if (!card.id || !salvaged.includes(card.id)) {
          salvaged = `${salvaged}\n\n${card.markdownCard}`;
        }
      }
      await flush(
        "completed",
        composeMessageContent({ state: "complete", answerText: salvaged }),
      );
      return;
    }
    await flush("error", "", { errorMessage: msg.slice(0, 900) });
  }
}

function coreV2AnticipatoryMemoryId(workspaceId: string): string {
  return `core-v2-anticipatory-prefs-${workspaceId}`;
}

async function readCoreV2AnticipatoryPrefs(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<CloudAnticipatoryPrefs> {
  const { data } = await adminDb
    .from("memories")
    .select("memory")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", coreV2AnticipatoryMemoryId(workspaceId))
    .is("deleted_at", null)
    .maybeSingle();
  const mem = (data?.memory && typeof data.memory === "object" ? data.memory : {}) as Record<string, unknown>;
  return normalizeCloudAnticipatoryPrefs(mem.prefs);
}

async function saveCoreV2AnticipatoryPrefs(
  adminDb: AdminDb,
  workspaceId: string,
  rawPrefs: unknown,
): Promise<CloudAnticipatoryPrefs> {
  const current = await readCoreV2AnticipatoryPrefs(adminDb, workspaceId);
  const rawObj = rawPrefs && typeof rawPrefs === "object" && !Array.isArray(rawPrefs)
    ? (rawPrefs as Record<string, unknown>)
    : {};
  const merged = normalizeCloudAnticipatoryPrefs({
    ...current,
    ...rawObj,
    scenario_switches: {
      ...current.scenario_switches,
      ...(rawObj.scenario_switches && typeof rawObj.scenario_switches === "object" && !Array.isArray(rawObj.scenario_switches)
        ? (rawObj.scenario_switches as Record<string, unknown>)
        : {}),
    },
  });
  const nowIso = new Date().toISOString();
  const { error } = await adminDb
    .from("memories")
    .upsert(
      {
        memory_id: coreV2AnticipatoryMemoryId(workspaceId),
        workspace_id: workspaceId,
        category: "preferences",
        state: "active",
        content: "Core v2 提前交付配置",
        memory: { kind: "core_v2_anticipatory_prefs", prefs: merged },
        revision: 1,
        external_send: false,
        updated_at: nowIso,
        deleted_at: null,
      },
      { onConflict: "workspace_id,memory_id" },
    );
  if (error) {
    throw new ApiError(503, "anticipatory_prefs_save_failed", `提前交付配置保存失败: ${error.message}`);
  }
  return merged;
}

async function buildCoreV2AnticipatoryView(adminDb: AdminDb, workspaceId: string) {
  const [prefs, calRes, tasksRes, artifactsRes, desktopOnline] = await Promise.all([
    readCoreV2AnticipatoryPrefs(adminDb, workspaceId),
    adminDb
      .from("education_inputs")
      .select("input_id,payload")
      .eq("workspace_id", workspaceId)
      .eq("input_kind", "calendar")
      .is("deleted_at", null)
      .limit(80),
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("stage", "done")
      .order("due_date", { ascending: true })
      .limit(60),
    adminDb
      .from("artifacts")
      .select("artifact_id,title,relative_path,storage_object_key,task_id,session_id,origin,size_bytes,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(12),
    hasOnlineDesktopRuntime(adminDb, workspaceId),
  ]);

  const events: AnticipatorySourceEvent[] = [];
  for (const row of Array.isArray(calRes.data) ? calRes.data : []) {
    const p = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
    const dateStr = String(p.date || p.due_date || "").slice(0, 10);
    const title = String(p.name || p.title || "").trim();
    if (dateStr && title) {
      events.push({
        id: String(row.input_id || `cal-${dateStr}`),
        title,
        due_date: dateStr,
        source: "calendar",
        class_name: typeof p.class_name === "string" ? p.class_name : undefined,
      });
    }
  }
  for (const t of Array.isArray(tasksRes.data) ? tasksRes.data : []) {
    const dateStr = String(t.due_date || "").slice(0, 10);
    const title = String(t.title || "").trim();
    if (dateStr && title) {
      events.push({
        id: String(t.task_id || `task-${dateStr}`),
        title,
        due_date: dateStr,
        source: "task",
      });
    }
  }

  const plan = planCloudAnticipatoryDeliveries({ events, prefs });
  const readyArtifacts = (Array.isArray(artifactsRes.data) ? artifactsRes.data : []).map((a) => ({
    artifact_id: String(a.artifact_id || ""),
    title: String(a.title || "教学成品"),
    relative_path: typeof a.relative_path === "string" ? a.relative_path : null,
    storage_object_key: typeof a.storage_object_key === "string" ? a.storage_object_key : null,
    task_id: typeof a.task_id === "string" ? a.task_id : null,
    session_id: typeof a.session_id === "string" ? a.session_id : null,
    origin: typeof a.origin === "string" ? a.origin : null,
    size_bytes: typeof a.size_bytes === "number" ? a.size_bytes : 0,
    updated_at: String(a.updated_at || ""),
    status: "ready_for_review",
    external_send: false as const,
  }));

  return {
    ...plan,
    core_commit: PINNED_CORE_COMMIT,
    core_v2_architecture: CORE_V2_ARCHITECTURE,
    desktop_online: desktopOnline,
    ready_artifacts: readyArtifacts,
    external_send: false as const,
  };
}

async function reapStaleStreamingMessages(
  adminDb: AdminDb,
  workspaceId: string,
  sessionId?: string | null,
): Promise<void> {
  // Active cloud turns heartbeat every 0.65s–1.8s during SSE and every 25s during long tool runs.
  // Any `streaming` assistant row (or `cloud` queued row) untouched for >120s means its isolate died unexpectedly.
  const staleCutoff = new Date(Date.now() - 120_000).toISOString();
  const nowIso = new Date().toISOString();
  let query = adminDb
    .from("chat_messages")
    .select("message_id,session_id")
    .eq("workspace_id", workspaceId)
    .eq("role", "assistant")
    .eq("status", "streaming")
    .lt("updated_at", staleCutoff)
    .limit(12);
  if (sessionId) {
    query = query.eq("session_id", sessionId);
  }
  const { data: staleRows } = await query;
  if (!Array.isArray(staleRows) || staleRows.length === 0) return;
  const staleIds = staleRows.map((r) => String(r.message_id || "")).filter(Boolean);
  const staleSids = Array.from(
    new Set(staleRows.map((r) => String(r.session_id || "")).filter(Boolean)),
  );
  if (staleIds.length === 0) return;
  await adminDb
    .from("chat_messages")
    .update({
      status: "error",
      tool_name: null,
      tool_status: null,
      error_message:
        "生成耗时过长或云端连接中断，已自动恢复，请点击重试（若修改已有 Word，可直接上传原版 .docx 走 0.2 秒原位精排）。",
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("status", "streaming")
    .in("message_id", staleIds);
  if (staleSids.length > 0) {
    await adminDb
      .from("chat_sessions")
      .update({ status: "idle", updated_at: nowIso })
      .eq("workspace_id", workspaceId)
      .in("session_id", staleSids);
  }
}

async function handleGet(request: Request): Promise<Response> {
  const context = await requireWorkspaceAdmin(request);
  const params = new URL(request.url).searchParams;
  const mode = text(params.get("mode"), 40);
  const sessionId = text(params.get("session_id"), 160);
  const taskId = text(params.get("task_id"), 160);

  if (mode === "active_runs") {
    await reapStaleStreamingMessages(context.adminDb, context.workspaceId);
    const activeCutoff = new Date(Date.now() - 15 * 60_000).toISOString();
    const recentDoneCutoff = new Date(Date.now() - 25_000).toISOString();
    const [{ data: activeMsgs }, { data: recentDoneMsgs }] = await Promise.all([
      context.adminDb
        .from("chat_messages")
        .select("message_id,session_id,status,tool_name,tool_status,runner_kind,created_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("role", "assistant")
        .in("status", ["queued", "streaming"])
        .gte("updated_at", activeCutoff)
        .order("updated_at", { ascending: false })
        .limit(8),
      context.adminDb
        .from("chat_messages")
        .select("message_id,session_id,status,content,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("role", "assistant")
        .eq("status", "completed")
        .gte("updated_at", recentDoneCutoff)
        .order("updated_at", { ascending: false })
        .limit(4),
    ]);
    const activeList = Array.isArray(activeMsgs) ? activeMsgs : [];
    const doneList = Array.isArray(recentDoneMsgs) ? recentDoneMsgs : [];
    const sessionIds = Array.from(
      new Set([...activeList, ...doneList].map((m) => String(m.session_id || "")).filter(Boolean)),
    );
    const titleBySid = new Map<string, string>();
    if (sessionIds.length > 0) {
      const { data: sessRows } = await context.adminDb
        .from("chat_sessions")
        .select("session_id,title")
        .eq("workspace_id", context.workspaceId)
        .in("session_id", sessionIds);
      for (const s of Array.isArray(sessRows) ? sessRows : []) {
        titleBySid.set(String(s.session_id || ""), String(s.title || "AI 协作"));
      }
    }
    const runs = activeList.map((m) => ({
      message_id: String(m.message_id || ""),
      session_id: String(m.session_id || ""),
      session_title: titleBySid.get(String(m.session_id || "")) || "后台任务",
      status: String(m.status || "streaming"),
      tool_name: typeof m.tool_name === "string" ? m.tool_name : null,
      tool_status: typeof m.tool_status === "string" ? m.tool_status : null,
      runner_kind: typeof m.runner_kind === "string" ? m.runner_kind : null,
      started_at: String(m.created_at || m.updated_at || new Date().toISOString()),
      updated_at: String(m.updated_at || new Date().toISOString()),
    }));
    const recentlyCompleted = doneList.map((m) => {
      const content = String(m.content || "");
      let fileName: string | null = null;
      const cardMatch = content.match(/```edupi-file\s*\n([\s\S]*?)\n```/u);
      if (cardMatch) {
        try {
          const parsed = JSON.parse(cardMatch[1]) as { file_name?: string; title?: string };
          fileName = parsed.file_name || parsed.title || null;
        } catch {
          // ignore
        }
      }
      return {
        message_id: String(m.message_id || ""),
        session_id: String(m.session_id || ""),
        session_title: titleBySid.get(String(m.session_id || "")) || "后台任务",
        file_name: fileName,
        completed_at: String(m.updated_at || new Date().toISOString()),
      };
    });
    return json({ ok: true, runs, recently_completed: recentlyCompleted, external_send: false });
  }

  if (mode === "classroom_profile") {
    const profile = await loadClassroomTeacherProfile(context.adminDb, context.workspaceId);
    return json({ ok: true, profile, external_send: false });
  }

  if (mode === "classroom_studios") {
    const classFilter = text(params.get("class_name"), 64);
    const kindFilter = text(params.get("kind"), 32);
    if (kindFilter && !isStudioKind(kindFilter)) {
      throw new ApiError(400, "invalid_kind", "不支持的班务工具类型");
    }
    const { data: allRows, error: listErr } = await context.adminDb
      .from("classroom_studios")
      .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
      .eq("workspace_id", context.workspaceId)
      .order("class_name", { ascending: true })
      .order("kind", { ascending: true });
    if (listErr) {
      throw new ApiError(500, "db_error", `加载班务工具数据失败：${listErr.message}`);
    }
    const rows = (allRows || []) as Array<ClassroomStudioRow>;
    const classes = Array.from(new Set(rows.map((r) => String(r.class_name || "").trim()).filter(Boolean)));
    const activeClass = classFilter || classes[0] || "";
    const filtered = rows
      .filter((r) => (!activeClass || r.class_name === activeClass) && (!kindFilter || r.kind === kindFilter))
      .map((r) => ({
        studio_id: r.studio_id,
        class_name: r.class_name,
        kind: r.kind,
        schema_version: r.schema_version,
        revision: r.revision,
        source: r.source,
        snapshot_as_of: r.snapshot_as_of,
        staleness: r.kind === "parent_meeting" ? computeSnapshotStaleness(r.snapshot_as_of) : null,
        state_json: r.state_json,
        updated_at: r.updated_at,
      }));
    return json({
      ok: true,
      classes,
      active_class: activeClass,
      studios: filtered,
      external_send: false,
    });
  }

  if (mode === "l4_chains") {
    const statusFilter = text(params.get("status"), 24) || "all";
    let q = context.adminDb
      .from("l4_action_chains")
      .select("chain_id,trigger_kind,source_ref,class_name,subject_name,title,summary,status,priority,facts_json,proposals_json,next_followup_at,notified_at,resolved_at,created_at,updated_at")
      .eq("workspace_id", context.workspaceId)
      .order("updated_at", { ascending: false })
      .limit(30);
    if (statusFilter === "active") {
      q = q.in("status", ["detected", "notified", "in_progress", "follow_up_due"]);
    } else if (statusFilter === "resolved") {
      q = q.in("status", ["resolved", "dismissed"]);
    }
    const [chainsRes, weightsRes, zxRes, inboxRes, deskSetRes] = await Promise.all([
      q,
      context.adminDb
        .from("l4_feedback_weights")
        .select("proposal_kind,accepted_count,skipped_count,undone_count,weight")
        .eq("workspace_id", context.workspaceId),
      context.adminDb
        .from("zhixue_snapshots")
        .select("updated_at")
        .eq("workspace_id", context.workspaceId)
        .order("updated_at", { ascending: false })
        .limit(1),
      context.adminDb
        .from("l5_signal_inbox")
        .select("signal_id", { count: "exact", head: true })
        .eq("workspace_id", context.workspaceId)
        .eq("status", "pending"),
      context.adminDb
        .from("l5_desk_settings")
        .select("last_desktop_sync_at,last_dingtalk_sync_at")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);
    if (chainsRes.error) {
      throw new ApiError(500, "db_error", `加载作业联动失败：${chainsRes.error.message}`);
    }
    const weights: Record<string, { accepted_count: number; skipped_count: number; undone_count: number; weight: number }> = {};
    for (const w of (weightsRes.data || []) as Array<{ proposal_kind: string; accepted_count: number; skipped_count: number; undone_count: number; weight: number }>) {
      weights[w.proposal_kind] = {
        accepted_count: Number(w.accepted_count || 0),
        skipped_count: Number(w.skipped_count || 0),
        undone_count: Number(w.undone_count || 0),
        weight: Number(w.weight || 1),
      };
    }
    return json({
      ok: true,
      chains: chainsRes.data || [],
      weights,
      latest_zhixue_sync: zxRes.data?.[0]?.updated_at || null,
      perception: {
        inbox_count: Number(inboxRes.count || 0),
        last_desktop_sync_at: deskSetRes.data?.last_desktop_sync_at || null,
        last_dingtalk_sync_at: deskSetRes.data?.last_dingtalk_sync_at || null,
      },
      external_send: false,
    });
  }

  if (mode === "bucket_space") {
    const folderRaw = text(params.get("folder"), 24) || "all";
    const folder = folderRaw === "all" || !isValidBucketFolder(folderRaw) ? "all" : folderRaw;
    const queryStr = text(params.get("q"), 120) || "";
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");

    const signKey = (storageKey: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath: storageKey,
        expiresInSeconds: 60 * 60 * 6,
        publicBase,
      });

    const [spaceRes, rowsRes] = await Promise.all([
      context.adminDb
        .from("bucket_spaces")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
      context.adminDb
        .from("bucket_file_index")
        .select(
          queryStr
            ? "object_id,workspace_id,space_id,folder,title,file_name,storage_key,ext,mime_type,size_bytes,sha256,is_duplicate,duplicate_of_key,formula_count,page_count,status,previous_folder,trashed_at,version_num,tags_json,preview_snippet,extracted_text,chunk_count,chunks_json,indexed_at,updated_at"
            : "object_id,workspace_id,space_id,folder,title,file_name,storage_key,ext,mime_type,size_bytes,sha256,is_duplicate,duplicate_of_key,formula_count,page_count,status,previous_folder,trashed_at,version_num,tags_json,preview_snippet,chunk_count,indexed_at,updated_at",
        )
        .eq("workspace_id", context.workspaceId)
        .order("updated_at", { ascending: false })
        .limit(250),
    ]);
    if (rowsRes.error) {
      throw new ApiError(500, "db_error", `加载云空间失败：${rowsRes.error.message}`);
    }
    const allRows = (rowsRes.data || []) as unknown as BucketIndexedFile[];
    const counters = recomputeSpaceCounters(allRows);
    const spaceObj = spaceRes.data
      ? {
          ...spaceRes.data,
          used_bytes: counters.used_bytes,
          unique_bytes: counters.unique_bytes,
          dedupe_saved_bytes: counters.dedupe_saved_bytes,
          active_file_count: counters.active_file_count,
          trashed_file_count: counters.trashed_file_count,
          duplicate_file_count: counters.duplicate_file_count,
        }
      : {
          workspace_id: context.workspaceId,
          space_id: workspaceSpaceId(context.workspaceId),
          bucket_name: "6564-edupi-d8geoqfscac30a9f4-1304959796",
          region: "ap-shanghai",
          quota_bytes: 10 * 1024 * 1024 * 1024,
          ...counters,
          native_space_dir_ready: false,
          native_quota_api_supported: false,
          last_indexed_at: null,
          last_backup_at: null,
          last_backup_key: null,
          last_backup_bytes: null,
          last_studio_snapshot_at: null,
        };

    let hits = null;
    if (queryStr) {
      const rawHits = searchBucketIndexRows(allRows, queryStr, {
        folder,
        limit: 18,
        includeTrashed: folder === "trash",
      });
      hits = await Promise.all(
        rawHits.map(async (h) => ({ ...h, signed_url: await signKey(h.storage_key) })),
      );
    }

    const filteredRows = allRows
      .filter((r) => {
        if (folder === "trash") return r.status === "trashed" || r.folder === "trash";
        if (r.status === "trashed") return false;
        return folder === "all" || r.folder === folder;
      })
      .slice(0, 60);

    const filesWithUrl = await Promise.all(
      filteredRows.map(async (r) => {
        const { extracted_text: _et, chunks_json: _cj, ...clean } = r;
        return { ...clean, signed_url: await signKey(r.storage_key) };
      }),
    );

    return json({
      ok: true,
      space: spaceObj,
      folder_counts: counters.folder_counts,
      files: filesWithUrl,
      hits,
      external_send: false,
    });
  }

  if (mode === "classroom_standards") {
    const { data: rows, error: stdErr } = await context.adminDb
      .from("workspace_skills")
      .select("skill_id, name, description, content, source, enabled, skill_kind, apply_to_classroom, rubric_json, updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("skill_kind", "classroom_standard")
      .order("updated_at", { ascending: false })
      .limit(50);
    if (stdErr) {
      throw new ApiError(500, "db_error", `加载校本课堂评价标准失败：${stdErr.message}`);
    }
    return json({ ok: true, standards: rows || [], external_send: false });
  }

  if (mode === "l5_morning_desk") {
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signUrlFn = (storagePath: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath,
        expiresInSeconds: 60 * 60 * 12,
        publicBase,
      });
    const briefDate = text(params.get("date"), 16) || undefined;
    let state = await getL5MorningDeskState({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      briefDate,
      signUrlFn,
    });
    // First-open fast snapshot (no slow LLM call): guarantee today's timeline & source summary exist immediately!
    if (!state.brief && !briefDate) {
      const built = await buildAndProduceL5MorningDesk({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        cloudCfg: null,
        signUrlFn,
        produceFiles: false,
        sendPush: false,
      });
      state = {
        ...state,
        brief: built.brief,
      };
    }
    return json({ ok: true, ...state, external_send: false });
  }

  if (mode === "weekly_homeroom_digest") {
    const className = text(params.get("class_name"), 64) || null;
    const rawOffset = Number.parseInt(String(params.get("week_offset") || "0"), 10);
    const weekOffset = Number.isFinite(rawOffset) ? Math.max(-8, Math.min(0, rawOffset)) : 0;
    const digest = await fetchWeeklyHomeroomDigestCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      className,
      weekOffset,
    });
    return json(digest);
  }

  if (mode === "connector_health") {
    const health = await fetchWorkspaceSourceHealthCloud(
      context.adminDb,
      context.workspaceId,
    );
    return json(health);
  }

  if (mode === "doc_templates") {
    const { data: rows, error: tplErr } = await context.adminDb
      .from("workspace_skills")
      .select(
        "skill_id, name, description, content, source, enabled, skill_kind, template_category, is_default_template, template_spec_json, source_storage_path, updated_at",
      )
      .eq("workspace_id", context.workspaceId)
      .eq("skill_kind", "document_template")
      .order("is_default_template", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(80);
    if (tplErr) {
      throw new ApiError(500, "db_error", `加载文档模板库失败：${tplErr.message}`);
    }
    return json({
      ok: true,
      templates: rows || [],
      categories: DOC_TEMPLATE_CATEGORIES,
      external_send: false,
    });
  }

  if (mode === "classroom_recordings") {
    const { data: rows, error: listErr } = await context.adminDb
      .from("classroom_recordings")
      .select(
        "recording_id, local_session_id, lesson_title, subject, class_name, recorded_at, duration_sec, slice_count, audio_storage_paths, asr_source, asr_model, review_status, review_error, review_artifact_id, processing_stage, processing_progress, narrative_summary, mind_map, knowledge_points, polished_transcript, updated_at, transcript",
      )
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .order("recorded_at", { ascending: false })
      .limit(200);
    if (listErr) {
      throw new ApiError(500, "db_error", `加载课堂录音历史失败：${listErr.message}`);
    }
    const items = (rows || []).map((r: Record<string, unknown>) => {
      const tr = typeof r.transcript === "string" ? r.transcript : "";
      const polished = typeof r.polished_transcript === "string" ? r.polished_transcript : "";
      const paths = Array.isArray(r.audio_storage_paths) ? r.audio_storage_paths : [];
      const mm = r.mind_map && typeof r.mind_map === "object" ? (r.mind_map as { branches?: unknown[] }) : null;
      const kps = Array.isArray(r.knowledge_points) ? r.knowledge_points : [];
      return {
        recording_id: String(r.recording_id || ""),
        local_session_id: String(r.local_session_id || ""),
        lesson_title: String(r.lesson_title || "课堂实录"),
        subject: String(r.subject || ""),
        class_name: String(r.class_name || ""),
        recorded_at: String(r.recorded_at || ""),
        duration_sec: Number(r.duration_sec || 0),
        slice_count: Math.max(Number(r.slice_count || 0), paths.length),
        uploaded_slices: paths.length,
        transcript_chars: tr.length,
        transcript_preview: tr.slice(0, 140),
        asr_source: String(r.asr_source || "none"),
        asr_model: String(r.asr_model || r.asr_source || ""),
        review_status: String(r.review_status || "uploaded"),
        review_error: typeof r.review_error === "string" ? r.review_error : null,
        review_artifact_id: typeof r.review_artifact_id === "string" ? r.review_artifact_id : null,
        processing_stage: String(r.processing_stage || ""),
        processing_progress: Number(r.processing_progress || 0),
        has_mind_map: Boolean(mm && Array.isArray(mm.branches) && mm.branches.length > 0),
        has_polished_transcript: polished.length >= 20,
        knowledge_points_count: kps.length,
        narrative_summary: String(r.narrative_summary || ""),
        updated_at: String(r.updated_at || ""),
      };
    });
    return json({ ok: true, recordings: items, external_send: false });
  }

  if (mode === "classroom_recording_detail") {
    const recordingId = text(params.get("recording_id"), 120);
    const localSessionId = text(params.get("local_session_id"), 160);
    if (!recordingId && !localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 recording_id 或 local_session_id");
    }
    let query = context.adminDb
      .from("classroom_recordings")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    if (recordingId) {
      query = query.eq("recording_id", recordingId);
    } else {
      query = query.eq("local_session_id", localSessionId!);
    }
    const { data: row, error: detErr } = await query.maybeSingle();
    if (detErr) {
      throw new ApiError(500, "db_error", `读取课堂录音详情失败：${detErr.message}`);
    }
    if (!row) {
      throw new ApiError(404, "not_found", "未找到该课堂录音记录");
    }
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const rawPaths = Array.isArray(row.audio_storage_paths)
      ? (row.audio_storage_paths as Array<{ index?: number; path?: string; bytes?: number; mime?: string }>)
      : [];
    const signedSlices = await Promise.all(
      rawPaths
        .filter((p) => typeof p?.path === "string" && isSafeWorkspaceStorageKey(context.workspaceId, p.path))
        .sort((a, b) => Number(a.index || 0) - Number(b.index || 0))
        .map(async (p, idx) => {
          const signedUrl = await createWorkspaceScopedSignedUrl({
            adminClient: context.adminClient,
            workspaceId: context.workspaceId,
            storagePath: p.path!,
            expiresInSeconds: 60 * 60 * 6,
            publicBase,
          });
          return {
            index: Number(p.index || idx + 1),
            path: p.path!,
            bytes: Number(p.bytes || 0),
            mime: String(p.mime || "audio/mp4"),
            signed_url: signedUrl,
          };
        }),
    );
    return json({
      ok: true,
      recording: {
        ...row,
        signed_slices: signedSlices,
      },
      external_send: false,
    });
  }

  if (mode === "question_banks") {
    const providers = await listQuestionBankStatusesCloud(context.adminDb, context.workspaceId);
    return json({ ok: true, providers, external_send: false });
  }

  if (mode === "zhixue") {
    const [{ data: conn }, snaps, runtime] = await Promise.all([
      context.adminDb
        .from("workspace_connectors")
        .select("enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", "zhixue")
        .maybeSingle(),
      listZhixueSnapshots(context.adminDb, context.workspaceId, { limit: 12 }),
      getRuntimeSummary(context.adminDb, context.workspaceId),
    ]);
    const creds = await decryptCredentialRecord(
      (conn?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    const meta = (conn?.meta_json && typeof conn.meta_json === "object" ? conn.meta_json : {}) as Record<string, unknown>;
    const hasCloudAuth = Boolean(creds.token || creds.cookieHeader);
    const isConnected = hasCloudAuth && conn?.enabled !== false && conn?.last_status !== "needs_login";
    let availableClasses = Array.isArray(meta.available_classes) ? meta.available_classes : [];
    let availableMonths = Array.isArray(meta.available_months) ? meta.available_months : [];

    // Auto-discover teacher classes once if connected and not yet cached (makes chips appear immediately!)
    if (isConnected && availableClasses.length === 0 && creds.token) {
      try {
        const probed = await probeZhixueClassesHttp({
          token: creds.token,
          cookieHeader: creds.cookieHeader,
          schoolId: creds.schoolId,
          subjectCode: creds.subjectCode || "02",
          phaseCode: creds.phaseCode || "04",
        });
        if (probed.discoveredClasses.length > 0) {
          availableClasses = probed.discoveredClasses;
          availableMonths = probed.availableMonths;
          await context.adminDb
            .from("workspace_connectors")
            .update({
              credentials_json: await encryptCredentialRecord(
                {
                  ...creds,
                  ...(probed.schoolId && !creds.schoolId ? { schoolId: probed.schoolId } : {}),
                  ...(probed.gradeCode && !creds.gradeCode ? { gradeCode: probed.gradeCode } : {}),
                },
                "credentials",
              ),
              meta_json: {
                ...meta,
                available_classes: probed.discoveredClasses,
                available_months: probed.availableMonths,
              },
              updated_at: new Date().toISOString(),
            })
            .eq("workspace_id", context.workspaceId)
            .eq("connector_id", "zhixue");
        }
      } catch {
        // Non-fatal: status endpoint still returns fast even if Zhixue is momentarily slow
      }
    }

    return json({
      ok: true,
      zhixue: {
        connected: isConnected,
        has_cloud_auth: hasCloudAuth,
        has_token: Boolean(creds.token),
        has_cookies: Boolean(creds.cookieHeader),
        desktop_online: runtime.desktop_online,
        last_status: conn?.last_status || (snaps.length > 0 ? "desktop_synced" : "disconnected"),
        last_error: conn?.last_error || null,
        last_tested_at: conn?.last_tested_at || null,
        teacher_name: typeof meta.teacher_name === "string" ? meta.teacher_name : null,
        school_name: typeof meta.school_name === "string" ? meta.school_name : null,
        last_sync_summary: typeof meta.last_sync_summary === "string" ? meta.last_sync_summary : null,
        desktop_last_synced_at: typeof meta.desktop_last_synced_at === "string" ? meta.desktop_last_synced_at : null,
        available_classes: availableClasses,
        available_months: availableMonths,
        config: {
          class_name: creds.className || (snaps[0]?.class_name ?? ""),
          class_id: creds.classId || (snaps[0]?.class_id ?? ""),
          school_id: creds.schoolId || (snaps[0]?.school_id ?? ""),
          subject_code: creds.subjectCode || (snaps[0]?.subject_code ?? "02"),
          subject_name: getZhixueSubjectName(creds.subjectCode || snaps[0]?.subject_code || "02"),
          phase_code: creds.phaseCode || (snaps[0]?.phase_code ?? "04"),
          grade_code: creds.gradeCode || (snaps[0]?.grade_code ?? ""),
        },
        subjects: ZHIXUE_SUBJECTS,
        phases: ZHIXUE_PHASES,
        snapshots: snaps.map((s) => buildZhixueClassAnalytics(s)),
      },
      external_send: false,
    });
  }

  if (mode === "connectors") {
    const [rows, runtime] = await Promise.all([
      listWorkspaceConnectors(context.adminDb, context.workspaceId),
      getRuntimeSummary(context.adminDb, context.workspaceId),
    ]);
    const byId = new Map(rows.map((r) => [r.connector_id, r]));
    const connectors = CHINA_CONNECTOR_CATALOG.map((spec) =>
      sanitizeConnectorForClient(spec, byId.get(spec.connector_id)),
    );
    const connectedCount = connectors.filter((c) => c.configured && c.enabled).length;
    return json({
      ok: true,
      connectors,
      connected_count: connectedCount,
      desktop_extended: DESKTOP_EXTENDED_CONNECTORS,
      desktop_online: runtime.desktop_online,
      external_send: false,
    });
  }

  if (mode === "harness") {
    const [skills, mcpServers, runtime, aiRow] = await Promise.all([
      ensureBuiltinSkills(context.adminDb, context.workspaceId),
      listWorkspaceMcpServers(context.adminDb, context.workspaceId),
      getRuntimeSummary(context.adminDb, context.workspaceId),
      context.adminDb
        .from("workspace_ai_settings")
        .select("tool_preset,thinking_level,execution_target")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);
    const toolPreset =
      aiRow.data?.tool_preset === "teaching_only" || aiRow.data?.tool_preset === "none"
        ? aiRow.data.tool_preset
        : "full";
    return json({
      ok: true,
      harness: {
        tool_preset: toolPreset,
        thinking_level: normalizeThinkingLevel(aiRow.data?.thinking_level),
        execution_target: normalizeExecutionTarget(aiRow.data?.execution_target),
        builtin_tools: CLOUD_TOOL_CATALOG,
        wslh_tools: WSLH_TOOL_CATALOG,
        desktop_only_tools: DESKTOP_ONLY_TOOLS,
        skills,
        mcp_servers: mcpServers.map(sanitizeMcpServerForClient),
        runtime,
      },
      external_send: false,
    });
  }

  if (mode === "ai_config") {
    const serverDefault = getServerDefaultLlm();
    const [{ data }, quota] = await Promise.all([
      context.adminDb
        .from("workspace_ai_settings")
        .select("provider,base_url,model_id,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key,image_api_key,encryption_version,system_prompt_extra,tool_preset,thinking_level,execution_target,updated_at")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
    ]);
    const active = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    const profiles = parseSavedProfiles(data?.saved_profiles);
    const activeProvider = data?.provider || serverDefault?.provider || "deepseek";
    if (data?.provider && data?.api_key && String(data.api_key).trim() && !profiles[data.provider]?.api_key) {
      profiles[data.provider] = {
        base_url: data.base_url || undefined,
        model_id: data.model_id || undefined,
        api_key: String(data.api_key).trim(),
        updated_at: data.updated_at || null,
      };
    }
    const rawActiveKey =
      (data?.api_key && String(data.api_key).trim()) ||
      profiles[activeProvider]?.api_key ||
      null;
    const [plainActiveKey, plainVoiceOpenAi, plainVoiceQwen, plainImageKey, sanitizedProfiles] = await Promise.all([
      decryptSecret(rawActiveKey),
      decryptSecret(data?.voice_openai_api_key),
      decryptSecret(data?.voice_qwen_api_key),
      decryptSecret(data?.image_api_key),
      sanitizeSavedProfilesForClient(profiles),
    ]);
    const encryptedAtRest =
      (!data?.api_key || isEncryptedSecret(String(data.api_key))) &&
      (!data?.voice_openai_api_key || isEncryptedSecret(String(data.voice_openai_api_key))) &&
      (!data?.voice_qwen_api_key || isEncryptedSecret(String(data.voice_qwen_api_key))) &&
      (!data?.image_api_key || isEncryptedSecret(String(data.image_api_key)));

    return json({
      ok: true,
      config: {
        provider: activeProvider,
        base_url: data?.base_url || serverDefault?.baseUrl || "https://api.deepseek.com",
        model_id: data?.model_id || serverDefault?.modelId || "deepseek-flash",
        tool_preset: data?.tool_preset || "full",
        thinking_level: normalizeThinkingLevel(data?.thinking_level),
        execution_target: normalizeExecutionTarget(data?.execution_target),
        has_custom_key: Boolean(plainActiveKey),
        key_masked: maskPlainSecret(plainActiveKey),
        saved_profiles: sanitizedProfiles,
        has_voice_openai_key: Boolean(plainVoiceOpenAi),
        voice_openai_key_masked: maskPlainSecret(plainVoiceOpenAi),
        has_voice_qwen_key: Boolean(plainVoiceQwen),
        voice_qwen_key_masked: maskPlainSecret(plainVoiceQwen),
        has_image_key: Boolean(plainImageKey),
        image_key_masked: maskPlainSecret(plainImageKey),
        encrypted_at_rest: encryptedAtRest,
        encryption_cipher: "AES-256-GCM",
        system_prompt_extra: data?.system_prompt_extra || "",
        updated_at: data?.updated_at || null,
        server_default_available: Boolean(serverDefault && quota.allow_server_default_llm),
        server_default_label:
          serverDefault && quota.allow_server_default_llm
            ? `${serverDefault.provider} / ${serverDefault.modelId}`
            : null,
        active_source: active?.source || null,
        quota,
      },
      external_send: false,
    });
  }

  if (mode === "reminders") {
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new ApiError(503, "reminder_unavailable", "提醒列表读取失败");
    return json({ ok: true, reminders: data || [], external_send: false });
  }

  if (mode === "urgent_calls") {
    const nowIso = new Date().toISOString();
    const staleRingCutoff = new Date(Date.now() - 10 * 60_000).toISOString();
    // Auto-expire unanswered ringing calls older than 10 minutes
    await context.adminDb
      .from("urgent_calls")
      .update({ status: "missed", ended_at: nowIso, updated_at: nowIso })
      .eq("workspace_id", context.workspaceId)
      .eq("status", "ringing")
      .lt("ring_started_at", staleRingCutoff);

    const { data, error } = await context.adminDb
      .from("urgent_calls")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) throw new ApiError(503, "urgent_calls_unavailable", "紧急来电记录读取失败");
    const rows = Array.isArray(data) ? data : [];
    const activeRinging = rows.filter((r) => r.status === "ringing");
    const upcoming = rows
      .filter((r) => r.status === "scheduled" || r.status === "snoozed")
      .sort((a, b) => String(a.scheduled_for || "").localeCompare(String(b.scheduled_for || "")));
    const recent = rows
      .filter((r) => r.status !== "ringing" && r.status !== "scheduled" && r.status !== "snoozed")
      .slice(0, 15);
    return json({
      ok: true,
      active_ringing: activeRinging,
      upcoming,
      recent,
      external_send: false,
    });
  }

  if (mode === "artifacts") {
    let query = context.adminDb
      .from("artifacts")
      .select("artifact_id,title,relative_path,storage_object_key,task_id,session_id,origin,access,size_bytes,revision,artifact,updated_at")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (taskId) {
      query = query.eq("task_id", taskId);
    }
    const { data, error } = await query;
    if (error) throw new ApiError(503, "artifacts_unavailable", "教学产物读取失败");
    return json({ ok: true, artifacts: data || [], external_send: false });
  }

  if (mode === "l4_cockpit") {
    const cockpit = await readL4Cockpit(context.adminDb, context.workspaceId);
    return json({ ok: true, ...cockpit, external_send: false });
  }

  if (mode === "deliverable_specs") {
    const [policy, specs] = await Promise.all([
      readL4Policy(context.adminDb, context.workspaceId),
      listDeliverableStyleSpecs(context.adminDb, context.workspaceId),
    ]);
    return json({
      ok: true,
      policy,
      deliverable_specs: specs,
      deliverable_catalog: DELIVERABLE_CATALOG,
      external_send: false,
    });
  }

  if (mode === "core_catalog") {
    const category = params.get("category") || undefined;
    const query = params.get("q") || undefined;
    return json({ ok: true, ...getCoreCatalogSummary({ category, query }), external_send: false });
  }

  if (mode === "core_autonomy") {
    return json(await readCoreAutonomySummary(context.adminDb, context.workspaceId, context.user.id));
  }

  if (mode === "core_v2_anticipatory") {
    return json(await buildCoreV2AnticipatoryView(context.adminDb, context.workspaceId));
  }

  if (mode === "core_review_queue") {
    return json(await listCoreReviewQueue(context.adminDb, context.workspaceId));
  }

  if (mode === "core_schedule_conflicts") {
    return json(await detectAndListScheduleConflicts(context.adminDb, context.workspaceId));
  }

  if (mode === "core_material_links") {
    return json(await listMaterialScheduleLinks(context.adminDb, context.workspaceId));
  }

  if (mode === "core_reflections") {
    return json(await listCoreReflections(context.adminDb, context.workspaceId));
  }

  if (mode === "core_parent_confirmations") {
    return json(await listParentConfirmations(context.adminDb, context.workspaceId));
  }

  if (mode === "core_preparations") {
    return json(await listCorePreparations(context.adminDb, context.workspaceId));
  }

  if (mode === "core_usage_privacy") {
    return json(await readCoreUsagePrivacy(context.adminDb, context.workspaceId));
  }

  if (mode === "app_release") {
    return json(await getLatestAppRelease(context.adminDb));
  }

  if (mode === "workspace_ui_config") {
    const isOwner = isOwnerIdentity(context.workspaceId, context.user.email);
    const { data, error } = await context.adminDb
      .from("workspace_ui_config")
      .select("config_json, revision, updated_at")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();
    if (error && !String(error.message || "").includes("does not exist")) {
      throw new ApiError(503, "ui_config_unavailable", `工作区界面配置读取失败：${error.message}`);
    }
    const config = normalizeWorkspaceUiConfig(data?.config_json, {
      workspaceId: context.workspaceId,
      isOwner,
    });
    return json({
      ok: true,
      workspace_id: context.workspaceId,
      revision: Number(data?.revision || 0),
      updated_at: data?.updated_at || null,
      config,
      external_send: false,
    });
  }

  if (mode === "client_errors") {
    const rawLimit = Number(params.get("limit") || "30");
    const lim = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 30;
    const { data, error } = await context.adminDb
      .from("mobile_client_errors")
      .select(
        "report_id,source,fingerprint,error_name,error_message,component_stack,stack_trace,route_path,app_version,build_number,platform,os_version,is_fatal,occurrence_count,first_seen_at,last_seen_at",
      )
      .eq("workspace_id", context.workspaceId)
      .order("last_seen_at", { ascending: false })
      .limit(lim);
    if (error) {
      throw new ApiError(503, "client_errors_unavailable", `客户端错误日志读取失败：${error.message}`);
    }
    return json({ ok: true, count: (data || []).length, errors: data || [] });
  }

  if (mode === "beta_admin") {
    const owner = isOwnerIdentity(context.workspaceId, context.user.email);
    if (!owner) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可访问内测配额管理");
    }
    return json(await listBetaWorkspacesForOwner(context.adminDb, context.adminClient));
  }

  if (mode === "beta_invite_codes") {
    const owner = isOwnerIdentity(context.workspaceId, context.user.email);
    if (!owner) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可查看和管理邀请码");
    }
    return json(await listBetaInviteCodesForOwner(context.adminDb));
  }

  if (mode === "teaching_notes") {
    const { data, error } = await context.adminDb
      .from("memories")
      .select("memory_id,category,content,memory,revision,created_at,updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("category", "teaching")
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(80);
    if (error) throw new ApiError(503, "teaching_notes_unavailable", "教学重点与反思读取失败");
    const rows = Array.isArray(data) ? data : [];
    const priorities: Record<string, unknown>[] = [];
    const reflections: Record<string, unknown>[] = [];
    for (const row of rows) {
      const mem = row.memory && typeof row.memory === "object" ? (row.memory as Record<string, unknown>) : {};
      if (mem.kind === "teaching_priority") {
        priorities.push({
          memory_id: row.memory_id,
          content: row.content,
          subject: String(mem.subject || ""),
          class_name: String(mem.class_name || ""),
          topic: String(mem.topic || row.content),
          note: String(mem.note || ""),
          week_label: String(mem.week_label || ""),
          done: mem.done === true,
          updated_at: row.updated_at,
        });
      } else if (mem.kind === "lesson_reflection") {
        reflections.push({
          memory_id: row.memory_id,
          content: row.content,
          subject: String(mem.subject || ""),
          class_name: String(mem.class_name || ""),
          topic: String(mem.topic || ""),
          pace: String(mem.pace || "正好"),
          mastery: String(mem.mastery || "掌握扎实"),
          note: String(mem.note || ""),
          reflected_on: String(mem.reflected_on || String(row.created_at || "").slice(0, 10)),
          updated_at: row.updated_at,
        });
      }
    }
    return json({ ok: true, priorities, reflections, external_send: false });
  }

  const runtime = await getRuntimeSummary(context.adminDb, context.workspaceId);

  if (sessionId) {
    await reapStaleStreamingMessages(context.adminDb, context.workspaceId, sessionId);
    const { data: session, error: sErr } = await context.adminDb
      .from("chat_sessions")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .is("deleted_at", null)
      .maybeSingle();
    if (sErr) throw new ApiError(503, "chat_unavailable", "对话读取失败");
    const { data: rawMessages, error: mErr } = await context.adminDb
      .from("chat_messages")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .order("seq", { ascending: false })
      .limit(200);
    if (mErr) throw new ApiError(503, "chat_unavailable", "消息读取失败");
    const messages = Array.isArray(rawMessages) ? [...rawMessages].reverse() : [];
    return json({ ok: true, session: session || null, messages, runtime, external_send: false });
  }

  if (taskId) {
    const { data: session } = await context.adminDb
      .from("chat_sessions")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("linked_task_id", taskId)
      .is("deleted_at", null)
      .maybeSingle();
    let messages: unknown[] = [];
    if (session?.session_id) {
      await reapStaleStreamingMessages(context.adminDb, context.workspaceId, session.session_id);
      const { data: msgs } = await context.adminDb
        .from("chat_messages")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", session.session_id)
        .order("seq", { ascending: false })
        .limit(200);
      messages = Array.isArray(msgs) ? [...msgs].reverse() : [];
    }
    return json({ ok: true, session: session || null, messages, runtime, external_send: false });
  }

  await reapStaleStreamingMessages(context.adminDb, context.workspaceId);
  const activeCutoff = new Date(Date.now() - 15 * 60_000).toISOString();
  const [{ data: sessions, error }, { data: runningMsgs }] = await Promise.all([
    context.adminDb
      .from("chat_sessions")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(60),
    context.adminDb
      .from("chat_messages")
      .select("session_id,status,tool_name")
      .eq("workspace_id", context.workspaceId)
      .eq("role", "assistant")
      .in("status", ["queued", "streaming"])
      .gte("updated_at", activeCutoff)
      .limit(20),
  ]);
  if (error) throw new ApiError(503, "chat_unavailable", "对话列表读取失败");
  const runningBySid = new Map<string, { status: string; tool_name: string | null }>();
  for (const m of Array.isArray(runningMsgs) ? runningMsgs : []) {
    const sid = String(m.session_id || "");
    if (sid && !runningBySid.has(sid)) {
      runningBySid.set(sid, {
        status: String(m.status || "streaming"),
        tool_name: typeof m.tool_name === "string" ? m.tool_name : null,
      });
    }
  }
  const enrichedSessions = (sessions || []).map((s: Record<string, unknown>) => {
    const sid = String(s.session_id || "");
    const active = runningBySid.get(sid);
    return {
      ...s,
      is_running: Boolean(active),
      active_tool_name: active?.tool_name ?? null,
    };
  });
  return json({ ok: true, sessions: enrichedSessions, runtime, external_send: false });
}

function getBeijingDateInfo(offsetDays = 0) {
  const bjMs = Date.now() + 8 * 3600_000 + offsetDays * 86_400_000;
  const d = new Date(bjMs);
  const iso = d.toISOString().slice(0, 10);
  const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
  const weekday = jsDay === 0 ? 7 : jsDay;
  return { iso, weekday, hour: d.getUTCHours() };
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sendApnsJwtPushBestEffort(
  apnsTokens: string[],
  title: string,
  bodyText: string,
  data?: Record<string, unknown>,
): Promise<number> {
  const keyP8 = Deno.env.get("APNS_KEY_P8")?.trim();
  const keyId = Deno.env.get("APNS_KEY_ID")?.trim();
  const teamId = Deno.env.get("APNS_TEAM_ID")?.trim() || "BY3XZG2839";
  const bundleId = Deno.env.get("APNS_BUNDLE_ID")?.trim() || "com.abcwyc.edupi";
  if (!keyP8 || !keyId || apnsTokens.length === 0) return 0;

  try {
    const pemBody = keyP8
      .replace(/-----BEGIN PRIVATE KEY-----/g, "")
      .replace(/-----END PRIVATE KEY-----/g, "")
      .replace(/\\n/g, "")
      .replace(/\s+/g, "");
    const rawDer = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
    const cryptoKey = await crypto.subtle.importKey(
      "pkcs8",
      rawDer.buffer,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const enc = new TextEncoder();
    const header = toBase64Url(enc.encode(JSON.stringify({ alg: "ES256", kid: keyId })));
    const claims = toBase64Url(enc.encode(JSON.stringify({ iss: teamId, iat: Math.floor(Date.now() / 1000) })));
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      cryptoKey,
      enc.encode(`${header}.${claims}`),
    );
    const jwt = `${header}.${claims}.${toBase64Url(new Uint8Array(sigBuf))}`;
    const primaryHost = Deno.env.get("APNS_SANDBOX") === "1"
      ? "https://api.sandbox.push.apple.com"
      : "https://api.push.apple.com";
    const fallbackHost = primaryHost.includes("sandbox")
      ? "https://api.push.apple.com"
      : "https://api.sandbox.push.apple.com";
    const customSound =
      typeof data?.sound === "string" && data.sound.trim()
        ? data.sound.trim()
        : "edupi-chime.wav";
    const interruptionLevel =
      typeof data?.interruption_level === "string" && data.interruption_level.trim()
        ? data.interruption_level.trim()
        : data?.domain === "safety"
          ? "time-sensitive"
          : "active";
    const apnsCategory =
      typeof data?.category === "string" && data.category.trim()
        ? data.category.trim()
        : undefined;
    const relevanceScore =
      typeof data?.relevance_score === "number" && Number.isFinite(data.relevance_score)
        ? data.relevance_score
        : interruptionLevel === "time-sensitive"
          ? 1.0
          : undefined;
    const payloadJson = JSON.stringify({
      aps: {
        alert: { title: title.slice(0, 120), body: bodyText.slice(0, 200) },
        sound: customSound,
        badge: 1,
        "interruption-level": interruptionLevel,
        ...(apnsCategory ? { category: apnsCategory } : {}),
        ...(relevanceScore !== undefined ? { "relevance-score": relevanceScore } : {}),
      },
      ...(data || {}),
    });

    const postToHost = (host: string, hexToken: string) =>
      fetch(`${host}/3/device/${hexToken}`, {
        method: "POST",
        headers: {
          authorization: `bearer ${jwt}`,
          "apns-topic": bundleId,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "content-type": "application/json",
        },
        body: payloadJson,
        signal: AbortSignal.timeout(6_000),
      });

    let sent = 0;
    for (const hexToken of apnsTokens.slice(0, 8)) {
      let resp = await postToHost(primaryHost, hexToken);
      if (resp.status === 400) {
        const errBody = await resp.text().catch(() => "");
        if (errBody.includes("BadDeviceToken")) {
          // Support Sandbox & Production universal key seamlessly across Xcode Debug and TestFlight builds
          resp = await postToHost(fallbackHost, hexToken);
        }
      }
      if (resp.ok) sent += 1;
    }
    return sent;
  } catch {
    return 0;
  }
}

async function sendExpoPushBestEffort(
  adminDb: AdminDb,
  workspaceId: string,
  title: string,
  bodyText: string,
  extraData?: Record<string, unknown>,
) {
  try {
    const { data } = await adminDb
      .from("mobile_push_tokens")
      .select("device_token,token_type")
      .eq("workspace_id", workspaceId)
      .eq("enabled", true)
      .limit(12);
    const rows = Array.isArray(data) ? data : [];
    const expoTokens = rows
      .filter((t) => typeof t.device_token === "string" && t.device_token.startsWith("ExponentPushToken["))
      .map((t) => t.device_token as string);
    const apnsTokens = rows
      .filter((t) => t.token_type === "apns" && typeof t.device_token === "string" && /^[a-f0-9]{64,200}$/iu.test(t.device_token))
      .map((t) => t.device_token as string);

    let sent = 0;
    const customSound =
      typeof extraData?.sound === "string" && extraData.sound.trim()
        ? extraData.sound.trim()
        : "edupi-chime.wav";
    const categoryId =
      typeof extraData?.category === "string" && extraData.category.trim()
        ? extraData.category.trim()
        : undefined;
    if (expoTokens.length > 0) {
      const messages = expoTokens.map((to) => ({
        to,
        sound: customSound,
        title,
        body: bodyText.slice(0, 180),
        badge: 1,
        ...(categoryId ? { categoryId } : {}),
        data: { source: "edupi_l4_proactive", ...(extraData || {}) },
      }));
      await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(6_000),
      });
      sent += expoTokens.length;
    }
    if (apnsTokens.length > 0) {
      sent += await sendApnsJwtPushBestEffort(apnsTokens, title, bodyText, extraData);
    }
    return sent;
  } catch {
    return 0;
  }
}

async function dispatchUrgentCallPush(
  adminDb: AdminDb,
  workspaceId: string,
  call: {
    call_id: string;
    caller_name: string;
    title: string;
    briefing: string;
    urgency: string;
    category: string;
    session_id: string | null;
    task_id: string | null;
  },
): Promise<number> {
  const alertTitle = call.caller_name || "小派 · 紧急来电";
  const alertBody = `${call.title} · ${call.briefing}`.slice(0, 180);
  return await sendExpoPushBestEffort(adminDb, workspaceId, alertTitle, alertBody, {
    type: "urgent_call",
    callId: call.call_id,
    callerName: alertTitle,
    callTitle: call.title,
    briefing: call.briefing.slice(0, 600),
    urgency: call.urgency,
    categoryKey: call.category,
    ...(call.session_id ? { sessionId: call.session_id } : {}),
    ...(call.task_id ? { taskId: call.task_id } : {}),
    sound: "edupi-ringtone.wav",
    interruption_level: "time-sensitive",
    category: "EDUPI_INCOMING_CALL",
    relevance_score: 1.0,
    route: "/urgent-call",
  });
}

async function ringScheduledUrgentCallById(
  adminDb: AdminDb,
  workspaceId: string,
  callId: string,
): Promise<{ claimed: boolean; pushed: number }> {
  const nowIso = new Date().toISOString();
  const { data: claimedRows, error } = await adminDb
    .from("urgent_calls")
    .update({
      status: "ringing",
      ring_started_at: nowIso,
      pushed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("call_id", callId)
    .in("status", ["scheduled", "snoozed"])
    .is("pushed_at", null)
    .select("call_id,caller_name,title,briefing,urgency,category,session_id,task_id");
  if (error || !Array.isArray(claimedRows) || claimedRows.length === 0) {
    return { claimed: false, pushed: 0 };
  }
  const row = claimedRows[0];
  const pushed = await dispatchUrgentCallPush(adminDb, workspaceId, {
    call_id: String(row.call_id || callId),
    caller_name: String(row.caller_name || "小派 · 紧急来电"),
    title: String(row.title || "紧急事项来电"),
    briefing: String(row.briefing || ""),
    urgency: String(row.urgency || "urgent"),
    category: String(row.category || "manual"),
    session_id: row.session_id ? String(row.session_id) : null,
    task_id: row.task_id ? String(row.task_id) : null,
  });
  return { claimed: true, pushed };
}

async function runL4ProactiveScanForWorkspace(
  adminDb: AdminDb,
  workspaceId: string,
  opts: { generatePrepDraft?: boolean; sendPush?: boolean; forceEvaluate?: boolean } = {},
) {
  const cloudCfg = await resolveCloudLlmConfig(adminDb, workspaceId);
  return await runCoreL4ScanForWorkspace({
    adminDb,
    workspaceId,
    cloudCfg,
    generateDrafts: opts.generatePrepDraft !== false,
    forceEvaluate: opts.forceEvaluate === true,
    sendPushFn: opts.sendPush === true
      ? (title, body, data) => sendExpoPushBestEffort(adminDb, workspaceId, title, body, data)
      : undefined,
  });
}

async function syncZhixueHomeworkChainsForWorkspace(
  adminDb: AdminDb,
  workspaceId: string,
  options?: { maxReports?: number; sendPush?: boolean; refreshExisting?: boolean },
): Promise<{ createdCount: number; totalChains: number; latestTitle: string | null }> {
  const maxReports = Math.max(1, Math.min(8, options?.maxReports ?? 3));
  const [snapRes, studioRes, weightRes, existingRes] = await Promise.all([
    adminDb
      .from("zhixue_snapshots")
      .select("snapshot_key,class_name,subject_name,synced_at,reports_json,students_json,weak_points_json,updated_at")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(5),
    adminDb
      .from("classroom_studios")
      .select("class_name,kind,state_json")
      .eq("workspace_id", workspaceId)
      .in("kind", ["points", "seating", "comments"]),
    adminDb
      .from("l4_feedback_weights")
      .select("proposal_kind,weight")
      .eq("workspace_id", workspaceId),
    adminDb
      .from("l4_action_chains")
      .select("chain_id,source_ref,status")
      .eq("workspace_id", workspaceId)
      .eq("trigger_kind", "zhixue_homework_scan"),
  ]);

  const snaps = (snapRes.data || []) as unknown as ZhixueSnapshotInput[];
  if (snaps.length === 0) {
    return { createdCount: 0, totalChains: (existingRes.data || []).length, latestTitle: null };
  }

  const studioRows = (studioRes.data || []) as Array<{ class_name: string; kind: string; state_json?: Record<string, unknown> }>;
  const availableClasses = Array.from(new Set(studioRows.map((r) => String(r.class_name || "").trim()).filter(Boolean)));
  const weightsMap: Record<string, number> = {};
  for (const w of (weightRes.data || []) as Array<{ proposal_kind: string; weight: number }>) {
    weightsMap[w.proposal_kind] = Number(w.weight || 1.0);
  }
  const existingRefs = new Set(
    (existingRes.data || []).map((r) => String((r as { source_ref?: string }).source_ref || "")),
  );

  // Pick richest snapshot per class (prefer `recent` or largest reports_json)
  const primarySnap =
    snaps.find((s) => String(s.snapshot_key || "").endsWith("::recent") && Array.isArray(s.reports_json) && s.reports_json.length > 0) ||
    snaps.find((s) => Array.isArray(s.reports_json) && s.reports_json.length > 0);
  if (!primarySnap) {
    return { createdCount: 0, totalChains: existingRefs.size, latestTitle: null };
  }

  const resolvedClass = resolveStudioClassName(String(primarySnap.class_name || ""), availableClasses);
  const ptsStudio = studioRows.find((r) => r.class_name === resolvedClass && r.kind === "points");
  const fallbackRoster = Array.isArray(ptsStudio?.state_json?.students)
    ? (ptsStudio!.state_json!.students as Array<{ name?: string }>).map((s) => String(s.name || "").trim()).filter(Boolean)
    : [];

  const sortedReps = sortReportsNewestFirst(primarySnap.reports_json || []).slice(0, maxReports);
  let createdCount = 0;
  let latestTitle: string | null = null;
  const newlyCreatedPushes: Array<{ title: string; body: string; chainId: string }> = [];

  for (const rep of sortedReps) {
    const srcRef = `zhixue_hw:${rep.homeworkId}`;
    if (existingRefs.has(srcRef) && !options?.refreshExisting) continue;
    const facts = extractZhixueHomeworkFacts(primarySnap, {
      targetHomeworkId: rep.homeworkId,
      fallbackRosterNames: fallbackRoster,
      resolvedClassName: resolvedClass,
    });
    if (!facts) continue;
    const proposals = buildHomeworkActionProposals(facts, weightsMap);
    const chainId = `l4c_zx_${rep.homeworkId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
    const topWeak = facts.weak_topics.slice(0, 2).map((t) => t.topic).join("、");
    const summaryParts = [
      `已交 ${facts.submitted_count}/${facts.total_count}（${facts.submit_rate}%）`,
      facts.missing_count > 0 ? `${facts.missing_count} 人未交` : "全员已交",
      facts.retry_students.length > 0 ? `${facts.retry_students.length} 人待订正` : null,
      facts.excellent_students.length > 0 ? `${facts.excellent_students.length} 人优秀` : null,
      topWeak ? `薄弱：${topWeak}` : null,
    ].filter(Boolean);
    const title = `${resolvedClass}「${facts.homework_title}」已扫描`;
    const summary = summaryParts.join(" · ");
    const priority = Math.min(98, 72 + (facts.missing_count > 0 ? 12 : 0) + (facts.retry_students.length >= 5 ? 10 : 4));

    if (!existingRefs.has(srcRef)) {
      const { error: insErr } = await adminDb.from("l4_action_chains").insert({
        chain_id: chainId,
        workspace_id: workspaceId,
        trigger_kind: "zhixue_homework_scan",
        source_ref: srcRef,
        class_name: resolvedClass,
        subject_name: facts.subject_name,
        title,
        summary,
        status: options?.sendPush ? "notified" : "detected",
        priority,
        facts_json: facts,
        proposals_json: proposals,
        notified_at: options?.sendPush ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      });
      if (!insErr) {
        createdCount += 1;
        existingRefs.add(srcRef);
        if (!latestTitle) latestTitle = title;
        newlyCreatedPushes.push({
          title,
          body: `${summary}（含 ${proposals.length} 项联动待确认）`,
          chainId,
        });
      }
    }
  }

  if (options?.sendPush && newlyCreatedPushes.length > 0) {
    const top = newlyCreatedPushes[0];
    await sendExpoPushBestEffort(adminDb, workspaceId, top.title, top.body, {
      route: "/homework-action",
      chain_id: top.chainId,
    });
  }

  return { createdCount, totalChains: existingRefs.size, latestTitle };
}

async function handleServiceCronL4Scan(
  request: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!serviceRoleKey || !supabaseUrl || !constantTimeEqual(token, serviceRoleKey)) {
    throw new ApiError(401, "unauthorized", "定时巡检鉴权无效");
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");

  const targetWs = typeof body.workspace_id === "string" && body.workspace_id.trim()
    ? [body.workspace_id.trim()]
    : null;

  let workspaceIds: string[] = [];
  if (targetWs) {
    const { data: wsRows } = await adminDb
      .from("workspaces")
      .select("id")
      .in("id", targetWs);
    workspaceIds = (Array.isArray(wsRows) ? wsRows : [])
      .map((r) => String(r.id || ""))
      .filter(Boolean);
  } else {
    // Only scan active workspaces (having push tokens, Zhixue snapshots, or L5 desk settings)
    // to avoid wasting hourly compute on empty synthetic/QA test workspaces.
    const [tokRes, zxRes, deskRes] = await Promise.all([
      adminDb.from("mobile_push_tokens").select("workspace_id").eq("enabled", true).limit(30),
      adminDb.from("zhixue_snapshots").select("workspace_id").limit(30),
      adminDb.from("l5_desk_settings").select("workspace_id").eq("enabled", true).limit(30),
    ]);
    const activeSet = new Set<string>();
    for (const rows of [tokRes.data, zxRes.data, deskRes.data]) {
      for (const r of (rows || []) as Array<{ workspace_id?: string }>) {
        if (r.workspace_id) activeSet.add(String(r.workspace_id));
      }
    }
    workspaceIds = Array.from(activeSet).slice(0, 20);
  }

  const cronMode = body.mode === "dream" ? "dream" : "hourly";
  const generatePrepDraft = body.generate_prep_draft !== false;
  const sendPush = body.send_push !== false;
  const results = [];
  let totalCreated = 0;
  let totalPrepDrafts = 0;
  let totalInsights = 0;
  const bjNow = getBeijingNowParts();

  for (const wsId of workspaceIds) {
    if (cronMode === "dream") {
      const cloudCfg = await resolveCloudLlmConfig(adminDb, wsId);
      const dreamRes = await runSubconsciousDreamForWorkspace({ adminDb, workspaceId: wsId, cloudCfg });
      results.push({ mode: "dream", ...dreamRes });
      totalInsights += dreamRes.new_insights;
      continue;
    }

    const res = await runL4ProactiveScanForWorkspace(adminDb, wsId, {
      generatePrepDraft,
      sendPush,
    });
    let zxChainCreated = 0;
    try {
      const zc = await syncZhixueHomeworkChainsForWorkspace(adminDb, wsId, {
        maxReports: 2,
        sendPush,
      });
      zxChainCreated = zc.createdCount;
    } catch {
      // non-fatal
    }
    results.push({ mode: "hourly", zhixue_chains_created: zxChainCreated, ...res });
    totalCreated += res.created_reminders;
    if (res.prep_draft_created) totalPrepDrafts += 1;

    // Missed-window Dream catch-up: if lastDreamAt > 22h ago and hour is 07-08 or 22-23 CST
    const policy = await readL4Policy(adminDb, wsId);
    const lastDreamMs = policy.lastDreamAt ? Date.parse(policy.lastDreamAt) : 0;
    const dreamOverdue = !lastDreamMs || Date.now() - lastDreamMs > 22 * 3_600_000;
    if (policy.enabled && dreamOverdue && (bjNow.hour === 7 || bjNow.hour === 8 || bjNow.hour >= 22)) {
      const cloudCfg = await resolveCloudLlmConfig(adminDb, wsId);
      const dreamRes = await runSubconsciousDreamForWorkspace({ adminDb, workspaceId: wsId, cloudCfg });
      totalInsights += dreamRes.new_insights;
    }
  }

  return json({
    ok: true,
    mode: cronMode,
    scanned_workspaces: workspaceIds.length,
    total_created_reminders: totalCreated,
    total_prep_drafts: totalPrepDrafts,
    total_new_insights: totalInsights,
    ran_at: new Date().toISOString(),
    results,
    external_send: false,
  });
}

async function handleServiceCronDispatchDueReminders(
  request: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!serviceRoleKey || !supabaseUrl || !constantTimeEqual(token, serviceRoleKey)) {
    throw new ApiError(401, "unauthorized", "到期提醒推送鉴权无效");
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");

  const now = new Date();
  const nowIso = now.toISOString();
  const earliestIso = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const targetWs = typeof body.workspace_id === "string" && body.workspace_id.trim()
    ? body.workspace_id.trim()
    : null;
  const dryRun = body.dry_run === true;

  let query = adminDb
    .from("reminder_notifications")
    .select("workspace_id,reminder_id,task_id,session_id,title,body,due_at")
    .is("delivered_at", null)
    .is("acknowledged_at", null)
    .not("due_at", "is", null)
    .lte("due_at", nowIso)
    .gte("due_at", earliestIso)
    .order("due_at", { ascending: true })
    .limit(40);
  if (targetWs) {
    query = query.eq("workspace_id", targetWs);
  }
  const { data: dueRows, error } = await query;
  if (error) {
    throw new ApiError(500, "db_error", error.message);
  }

  const rows = Array.isArray(dueRows) ? dueRows : [];
  let claimed = 0;
  let pushed = 0;
  const dispatchedIds: string[] = [];

  for (const row of rows) {
    const wsId = String(row.workspace_id || "");
    const remId = String(row.reminder_id || "");
    if (!wsId || !remId) continue;

    // Atomic single-delivery claim (prevents duplicate APNs pushes on overlapping cron ticks)
    const { data: claimedRows, error: claimErr } = await adminDb
      .from("reminder_notifications")
      .update({ delivered_at: nowIso })
      .eq("workspace_id", wsId)
      .eq("reminder_id", remId)
      .is("delivered_at", null)
      .select("reminder_id");
    if (claimErr || !Array.isArray(claimedRows) || claimedRows.length === 0) {
      continue;
    }
    claimed += 1;
    dispatchedIds.push(remId);

    if (!dryRun) {
      const extraData: Record<string, unknown> = { reminderId: remId };
      if (row.task_id) extraData.taskId = String(row.task_id);
      if (row.session_id) extraData.sessionId = String(row.session_id);
      if (row.title) extraData.taskTitle = String(row.title).replace(/^待办提醒：/u, "");
      const deliveredCount = await sendExpoPushBestEffort(
        adminDb,
        wsId,
        String(row.title || "EduPi 定时提醒"),
        String(row.body || "点击返回 EduPi 处理该事项"),
        extraData,
      );
      pushed += deliveredCount;
    }
  }

  // Also dispatch due scheduled / snoozed Urgent Incoming Calls atomically!
  let callQuery = adminDb
    .from("urgent_calls")
    .select("workspace_id,call_id,caller_name,title,briefing,urgency,category,session_id,task_id")
    .in("status", ["scheduled", "snoozed"])
    .is("pushed_at", null)
    .lte("scheduled_for", nowIso)
    .gte("scheduled_for", earliestIso)
    .order("scheduled_for", { ascending: true })
    .limit(20);
  if (targetWs) {
    callQuery = callQuery.eq("workspace_id", targetWs);
  }
  const { data: dueCalls } = await callQuery;
  const callRows = Array.isArray(dueCalls) ? dueCalls : [];
  let urgentCallsClaimed = 0;
  let urgentCallsPushed = 0;
  const dispatchedCallIds: string[] = [];

  for (const c of callRows) {
    const wsId = String(c.workspace_id || "");
    const cId = String(c.call_id || "");
    if (!wsId || !cId) continue;
    const { data: claimedCalls } = await adminDb
      .from("urgent_calls")
      .update({
        status: "ringing",
        ring_started_at: nowIso,
        pushed_at: nowIso,
        updated_at: nowIso,
      })
      .eq("workspace_id", wsId)
      .eq("call_id", cId)
      .in("status", ["scheduled", "snoozed"])
      .is("pushed_at", null)
      .select("call_id");
    if (!Array.isArray(claimedCalls) || claimedCalls.length === 0) continue;
    urgentCallsClaimed += 1;
    dispatchedCallIds.push(cId);
    if (!dryRun) {
      urgentCallsPushed += await dispatchUrgentCallPush(adminDb, wsId, {
        call_id: cId,
        caller_name: String(c.caller_name || "小派 · 紧急来电"),
        title: String(c.title || "紧急事项来电"),
        briefing: String(c.briefing || ""),
        urgency: String(c.urgency || "urgent"),
        category: String(c.category || "manual"),
        session_id: c.session_id ? String(c.session_id) : null,
        task_id: c.task_id ? String(c.task_id) : null,
      });
    }
  }

  return json({
    ok: true,
    checked: rows.length,
    claimed,
    pushed,
    dispatched_ids: dispatchedIds,
    urgent_calls_checked: callRows.length,
    urgent_calls_claimed: urgentCallsClaimed,
    urgent_calls_pushed: urgentCallsPushed,
    dispatched_call_ids: dispatchedCallIds,
    ran_at: nowIso,
    external_send: false,
  });
}

async function handleServiceHeadlessPi(
  request: Request,
  body: Record<string, unknown>,
  action: "headless_pi_heartbeat" | "headless_pi_poll_and_run",
): Promise<Response> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!serviceRoleKey || !supabaseUrl || !constantTimeEqual(token, serviceRoleKey)) {
    throw new ApiError(401, "unauthorized", "Headless Pi 鉴权无效");
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");
  const runtimeId = text(body.runtime_id, 120) || "cloud-headless-pi-workclaw";
  const label = text(body.label, 120) || "云端常驻 Headless Pi (Magpie)";
  const nowIso = new Date().toISOString();

  const { data: wsRows } = await adminDb
    .from("workspaces")
    .select("id")
    .order("updated_at", { ascending: false })
    .limit(40);
  const workspaceIds = (Array.isArray(wsRows) ? wsRows : [])
    .map((r) => String(r.id || ""))
    .filter(Boolean);

  if (action === "headless_pi_heartbeat") {
    let beatCount = 0;
    for (const wsId of workspaceIds) {
      const { error } = await adminDb
        .from("chat_runtimes")
        .upsert(
          {
            workspace_id: wsId,
            runtime_id: runtimeId,
            kind: "cloud",
            label,
            status: "online",
            capabilities: {
              cloud_headless_pi: true,
              no_budget_cap: true,
              models: [
                Deno.env.get("EDUPI_CLOUD_LLM_MODEL")?.trim() || "group/coding-free",
                Deno.env.get("EDUPI_CLOUD_LLM_FALLBACK_MODEL")?.trim() || "group/coding-l1",
              ],
              tools_count: 55,
              voice_qwen: Boolean(resolveQwenVoiceConfig()),
            },
            last_heartbeat_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "workspace_id,runtime_id" },
        );
      if (!error) beatCount += 1;
    }
    return json({ ok: true, runtime_id: runtimeId, workspaces: beatCount, heartbeat_at: nowIso });
  }

  // headless_pi_poll_and_run: claim any queued turn not taken by desktop (strict desktop-first yield!)
  const staleDesktopCutoff = new Date(Date.now() - 90_000).toISOString();
  const minAgeCutoff = new Date(Date.now() - 5_000).toISOString();
  const { data: queuedRows } = await adminDb
    .from("chat_messages")
    .select("workspace_id,message_id,session_id,created_at")
    .eq("role", "assistant")
    .eq("status", "queued")
    .lte("created_at", minAgeCutoff)
    .order("created_at", { ascending: true })
    .limit(6);

  const claimedIds: string[] = [];
  for (const row of Array.isArray(queuedRows) ? queuedRows : []) {
    const wsId = String(row.workspace_id || "");
    const messageId = String(row.message_id || "");
    const sessionId = String(row.session_id || "");
    if (!wsId || !messageId || !sessionId) continue;

    // Check whether desktop is online and preferred
    const [{ data: desktopRows }, settingsRes, sessionRes] = await Promise.all([
      adminDb
        .from("chat_runtimes")
        .select("runtime_id")
        .eq("workspace_id", wsId)
        .eq("kind", "desktop")
        .in("status", ["online", "busy"])
        .gte("last_heartbeat_at", staleDesktopCutoff)
        .limit(1),
      adminDb
        .from("workspace_ai_settings")
        .select("execution_target,thinking_level")
        .eq("workspace_id", wsId)
        .maybeSingle(),
      adminDb
        .from("chat_sessions")
        .select("linked_task_id")
        .eq("workspace_id", wsId)
        .eq("session_id", sessionId)
        .maybeSingle(),
    ]);

    const execTarget = normalizeExecutionTarget(settingsRes.data?.execution_target);
    const desktopOnline = Array.isArray(desktopRows) && desktopRows.length > 0;
    if (execTarget === "desktop" || (execTarget === "auto" && desktopOnline)) {
      continue; // Respect desktop-first rule!
    }

    const cloudCfg = await resolveCloudLlmConfig(adminDb, wsId);
    if (!cloudCfg) continue;

    const { data: claimed } = await adminDb
      .from("chat_messages")
      .update({
        status: "streaming",
        runner_kind: "cloud",
        runner_id: runtimeId,
        updated_at: nowIso,
      })
      .eq("workspace_id", wsId)
      .eq("message_id", messageId)
      .eq("status", "queued")
      .select("message_id")
      .maybeSingle();
    if (!claimed) continue;

    claimedIds.push(messageId);
    scheduleBackground(
      runCloudTurn({
        adminDb,
        userDb: adminDb,
        workspaceId: wsId,
        actorId: "system:headless-pi",
        sessionId,
        messageId,
        linkedTaskId: typeof sessionRes.data?.linked_task_id === "string" ? sessionRes.data.linked_task_id : null,
        cfg: cloudCfg,
        thinkingLevel: normalizeThinkingLevel(settingsRes.data?.thinking_level ?? cloudCfg.thinkingLevel),
        attachments: [],
        wslhToken: null,
      }),
    );
  }

  return json({ ok: true, runtime_id: runtimeId, claimed_count: claimedIds.length, claimed_ids: claimedIds, checked_at: nowIso });
}

async function handlePublicRedeemInviteCode(
  request: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const clientIp = extractClientIp(request);
  const rl = checkInviteRedeemRateLimit(clientIp);
  if (!rl.allowed) {
    throw new ApiError(429, "rate_limited", `尝试过于频繁，请 ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} 分钟后再试`);
  }
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  if (!serviceRoleKey || !supabaseUrl) {
    throw new ApiError(503, "service_unavailable", "云端服务未就绪，请稍后重试");
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");
  const res = await redeemBetaInviteCode({
    adminDb,
    adminClient,
    code: String(body.code || ""),
    account: String(body.account || body.email || ""),
    password: String(body.password || ""),
    displayName: text(body.display_name, 40) || undefined,
  });
  if (!res.ok) {
    throw new ApiError(400, "invite_redeem_failed", String(res.error || "邀请码激活失败"));
  }
  return json(res);
}

async function handleServiceClassroomJobNotify(
  request: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const headerKey = (request.headers.get("x-edupi-service-key") || "").trim();
  const valid = Boolean(
    serviceRoleKey &&
      supabaseUrl &&
      (constantTimeEqual(bearerToken, serviceRoleKey) || constantTimeEqual(headerKey, serviceRoleKey)),
  );
  if (!valid) {
    throw new ApiError(401, "unauthorized", "后台任务回调鉴权无效");
  }

  const workspaceId = text(body.workspace_id, 80);
  const recordingId = text(body.recording_id, 120);
  const localSessionId = text(body.local_session_id, 160) || "";
  const lessonTitle = text(body.lesson_title, 120) || "课堂实录";
  const className = text(body.class_name, 60) || "";
  const subject = text(body.subject, 60) || "";
  const durationSec = typeof body.duration_sec === "number" ? Math.max(0, Math.round(body.duration_sec)) : 0;
  const status = text(body.status, 32) || "reviewed";
  const narrativeSummary = typeof body.narrative_summary === "string" ? body.narrative_summary.trim().slice(0, 500) : "";
  const reviewMarkdown = typeof body.review_markdown === "string" ? body.review_markdown.trim().slice(0, 24000) : "";
  const errorMessage = typeof body.error_message === "string" ? body.error_message.trim().slice(0, 260) : "";

  if (!workspaceId || !recordingId) {
    throw new ApiError(400, "invalid_request", "缺少 workspace_id 或 recording_id");
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");

  let artifactId: string | null = null;
  if (status === "reviewed" && reviewMarkdown) {
    try {
      const candidateArtId = `classroom-rec-${recordingId.replace(/[^A-Za-z0-9]/g, "").slice(0, 14)}`;
      const { error: artErr } = await adminDb.from("artifacts").upsert(
        {
          workspace_id: workspaceId,
          artifact_id: candidateArtId,
          artifact_kind: "lesson_review",
          title: `课堂实录总结：${lessonTitle}`,
          content_text: reviewMarkdown.slice(0, 16000),
          meta_json: {
            kind: "classroom_recording_review",
            recording_id: recordingId,
            local_session_id: localSessionId,
            class_name: className,
            subject,
            duration_sec: durationSec,
            narrative_summary: narrativeSummary,
          },
          external_send: false,
        },
        { onConflict: "workspace_id,artifact_id" },
      );
      if (!artErr) {
        artifactId = candidateArtId;
        await adminDb
          .from("classroom_recordings")
          .update({ review_artifact_id: artifactId })
          .eq("workspace_id", workspaceId)
          .eq("recording_id", recordingId);
      }
    } catch {
      // non-fatal
    }
  }

  const pushTitle =
    status === "reviewed"
      ? `课堂实录已完成：${lessonTitle}`
      : `课堂实录云端处理失败：${lessonTitle}`;
  const pushBody =
    status === "reviewed"
      ? narrativeSummary
        ? `${narrativeSummary.slice(0, 68)}（已含润色逐字稿与思维图谱）`
        : "已自动完成云端高精度转写、AI润色总结与思维图谱，点击查看。"
      : `原声已安全保存，点击查看原因并一键重试：${errorMessage.slice(0, 64) || "网络或模型波动"}`;

  let delivered = 0;
  try {
    delivered = await sendExpoPushBestEffort(adminDb, workspaceId, pushTitle, pushBody, {
      kind: "classroom_recording",
      route: "/classroom-live",
      recordingId,
      localSessionId,
      status,
    });
  } catch {
    delivered = 0;
  }

  return json({ ok: true, status, artifact_id: artifactId, push_delivered: delivered, external_send: false });
}

async function handleServiceL5CronTick(
  request: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const headerKey = (request.headers.get("x-edupi-service-key") || "").trim();
  const valid = Boolean(
    serviceRoleKey &&
      supabaseUrl &&
      (constantTimeEqual(bearerToken, serviceRoleKey) || constantTimeEqual(headerKey, serviceRoleKey)),
  );
  if (!valid) {
    throw new ApiError(401, "unauthorized", "L5 定时调度鉴权无效");
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const adminDb = adminClient.schema("edupi");
  const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");

  const force = body.force === true;
  const forcePush = body.force_push === true;
  const targetWs = text(body.workspace_id, 80);
  const bj = getBeijingNowParts();
  const nowHm = `${String(bj.hour).padStart(2, "0")}:${String(bj.minute).padStart(2, "0")}`;

  const workspaceIds = new Set<string>();
  if (targetWs) {
    workspaceIds.add(targetWs);
  } else {
    const { data: enabledRows } = await adminDb
      .from("l5_desk_settings")
      .select("workspace_id")
      .eq("enabled", true)
      .limit(40);
    for (const r of enabledRows || []) {
      if (typeof r.workspace_id === "string") workspaceIds.add(r.workspace_id);
    }
    const { data: ownerRows } = await adminDb
      .from("workspace_beta_quotas")
      .select("workspace_id")
      .in("billing_tier", ["owner", "beta_sponsored"])
      .limit(20);
    for (const r of ownerRows || []) {
      if (typeof r.workspace_id === "string") workspaceIds.add(r.workspace_id);
    }
  }

  const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
  const visionCfg = qwenKey
    ? {
        baseUrl: (
          Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
          "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
        ).replace(/\/+$/u, ""),
        apiKey: qwenKey,
        modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
      }
    : null;

  const results: Array<Record<string, unknown>> = [];
  for (const wsId of workspaceIds) {
    try {
      const settings = await readL5DeskSettings(adminDb, wsId);
      if (!settings.enabled && !force) continue;
      const inPreproduceWindow = nowHm >= settings.preproduce_time && nowHm <= "09:00";
      const inMorningPushWindow = nowHm >= settings.morning_push_time && nowHm <= "09:30";
      const { count: pendingUrgent } = await adminDb
        .from("l5_signal_inbox")
        .select("signal_id", { count: "exact", head: true })
        .eq("workspace_id", wsId)
        .eq("status", "pending")
        .gte("priority", 75);

      const shouldProduce = force || inPreproduceWindow || (Number(pendingUrgent || 0) > 0 && bj.hour >= 6 && bj.hour <= 21);
      const shouldPush = forcePush || inMorningPushWindow;
      if (!shouldProduce && !shouldPush) {
        results.push({ workspace_id: wsId, skipped: true, reason: `outside_window(${nowHm})` });
        continue;
      }

      const cloudCfg = await resolveCloudLlmConfig(adminDb, wsId, null);
      const wsSignUrlFn = (storagePath: string): Promise<string | null> =>
        createWorkspaceScopedSignedUrl({
          adminClient,
          workspaceId: wsId,
          storagePath,
          expiresInSeconds: 60 * 60 * 12,
          publicBase,
        });
      const out = await buildAndProduceL5MorningDesk({
        adminDb,
        workspaceId: wsId,
        cloudCfg,
        visionCfg: cloudCfg?.source === "server_default" ? visionCfg : null,
        signUrlFn: wsSignUrlFn,
        produceFiles: shouldProduce && Boolean(cloudCfg),
        sendPush: shouldPush,
        sendPushFn: (title, msgBody, data) => sendExpoPushBestEffort(adminDb, wsId, title, msgBody, data),
      });
      results.push({
        workspace_id: wsId,
        headline: out.brief.headline,
        deliverables: out.brief.deliverables.length,
        produced_now: out.produced_now,
        pushed_devices: out.pushed_devices,
      });
    } catch (wsErr) {
      results.push({
        workspace_id: wsId,
        error: wsErr instanceof Error ? wsErr.message.slice(0, 180) : String(wsErr),
      });
    }
  }

  return json({ ok: true, beijing_time: nowHm, processed: results.length, results });
}

async function handlePost(request: Request): Promise<Response> {
  const body = await readJson(request, 12 * 1024 * 1024);
  const preAction = text(body.action, 48);
  if (preAction === "redeem_invite_code") {
    return await handlePublicRedeemInviteCode(request, body);
  }
  if (preAction === "cron_l4_proactive_scan") {
    return await handleServiceCronL4Scan(request, body);
  }
  if (preAction === "cron_dispatch_due_reminders") {
    return await handleServiceCronDispatchDueReminders(request, body);
  }
  if (preAction === "headless_pi_heartbeat" || preAction === "headless_pi_poll_and_run") {
    return await handleServiceHeadlessPi(request, body, preAction);
  }
  if (preAction === "classroom_job_notify") {
    return await handleServiceClassroomJobNotify(request, body);
  }
  if (preAction === "l5_cron_tick") {
    return await handleServiceL5CronTick(request, body);
  }
  const context = await requireWorkspaceAdmin(request);
  const action = preAction;
  const reqId = requestId(request, body);

  if (action === "send_message") {
    const ephemeralWslhToken = request.headers.get("x-wslh-session-token")?.trim() || null;
    const rawContent = longText(body.content, 16_000)?.trim() || "";
    const attachments = sanitizeAttachments(body.attachments);
    if (!rawContent && attachments.length === 0) {
      throw new ApiError(400, "invalid_request", "消息内容或附件不能为空");
    }
    const sessionId = body.session_id ? text(body.session_id, 160) : null;
    const linkedTaskId = body.linked_task_id ? text(body.linked_task_id, 160) : null;
    const title = body.title ? text(body.title, 120) : null;
    const steerMessageId = body.steer_message_id ? text(body.steer_message_id, 160) : null;

    // If steering/interrupting an in-flight turn, cancel it atomically first
    if (steerMessageId) {
      await context.adminDb
        .from("chat_messages")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("message_id", steerMessageId)
        .in("status", ["queued", "streaming"]);
    }

    // Build persisted user content including attachment summary & extracted text snippets
    const contentParts: string[] = [];
    if (rawContent) {
      contentParts.push(rawContent);
    } else {
      contentParts.push(`请查看并分析我上传的 ${attachments.length} 份附件。`);
    }
    if (attachments.length > 0) {
      const badges = attachments.map((a) =>
        `${a.kind === "image" ? "🖼" : "📄"} ${a.name}`,
      );
      contentParts.push(`\n📎 附件：${badges.join(" · ")}`);
      for (const att of attachments) {
        const safePath =
          att.source_storage_path &&
          att.source_storage_path.startsWith(`${context.workspaceId}/`) &&
          !att.source_storage_path.includes("..")
            ? att.source_storage_path
            : null;
        if (att.text_content || safePath) {
          const pathMeta = safePath ? `[原文件存储路径: ${safePath}]\n` : "";
          const bodySnippet = att.text_content ? att.text_content.slice(0, 13_800) : "";
          contentParts.push(`\n--- 附件内容：${att.name} ---\n${pathMeta}${bodySnippet}`);
        }
      }
    }
    const persistedContent = contentParts.join("\n").slice(0, 22_000);

    // Enforce BYOK bill-guard BEFORE enqueueing so external beta users never burn owner's Magpie/cloud key
    const [preRuntime, preCloudCfg, preQuota] = await Promise.all([
      getRuntimeSummary(context.adminDb, context.workspaceId),
      resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
    ]);
    const preTarget = body.execution_target ? normalizeExecutionTarget(body.execution_target) : (preCloudCfg?.executionTarget || "auto");
    const preCloudRun = preTarget === "cloud" || (preTarget === "auto" && !preRuntime.desktop_online);
    if (preCloudRun && !preCloudCfg && !preQuota.is_owner && preQuota.require_byok) {
      throw new ApiError(
        402,
        "byok_required",
        "内测版需先填入您自己的大模型 API Key（支持 DeepSeek / 通义 / 豆包 / Kimi / OpenAI / 智谱等，服务端 AES-256 加密存储）。请在右上角或「积累 → AI 模型与密钥」配置后立即开聊。",
      );
    }

    const { data, error } = await context.adminDb.rpc("enqueue_mobile_chat_turn", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_session_id: sessionId,
      p_content: persistedContent,
      p_request_id: reqId,
      p_linked_task_id: linkedTaskId,
      p_title: title,
    });
    if (error) throw new ApiError(503, "chat_unavailable", "发送消息失败，请稍后重试");

    const payload = (data && typeof data === "object" ? data : { ok: true }) as Record<string, unknown>;
    const runtime = preRuntime;
    const cloudCfg = preCloudCfg;

    const requestedTarget = body.execution_target ? normalizeExecutionTarget(body.execution_target) : (cloudCfg?.executionTarget || "auto");
    const requestedThinking = body.thinking_level ? normalizeThinkingLevel(body.thinking_level) : (cloudCfg?.thinkingLevel || "off");

    const shouldRunInCloud =
      requestedTarget === "cloud" ||
      (requestedTarget === "auto" && !runtime.desktop_online);

    const assistantMsg = payload.assistant_message as { message_id?: string; session_id?: string; status?: string } | undefined;
    const sessionObj = payload.session as { session_id?: string; linked_task_id?: string | null } | undefined;
    if (shouldRunInCloud && cloudCfg && assistantMsg?.message_id && assistantMsg.status === "queued") {
      const targetSessionId = assistantMsg.session_id || sessionObj?.session_id || sessionId || "";
      await context.adminDb
        .from("chat_messages")
        .update({
          status: "streaming",
          runner_kind: "cloud",
          runner_id: `cloud-${cloudCfg.provider}`,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("message_id", assistantMsg.message_id)
        .eq("status", "queued");

      payload.assistant_message = {
        ...assistantMsg,
        status: "streaming",
        runner_kind: "cloud",
      };

      const clientAppState =
        body.client_app_state && typeof body.client_app_state === "object" && !Array.isArray(body.client_app_state)
          ? (body.client_app_state as Record<string, unknown>)
          : null;

      scheduleBackground(
        runCloudTurn({
          adminDb: context.adminDb,
          userDb: context.db,
          workspaceId: context.workspaceId,
          actorId: context.user.id,
          sessionId: targetSessionId,
          messageId: assistantMsg.message_id,
          linkedTaskId: sessionObj?.linked_task_id ?? linkedTaskId,
          cfg: cloudCfg,
          thinkingLevel: requestedThinking,
          attachments,
          wslhToken: ephemeralWslhToken,
          clientAppState,
        }),
      );
    }

    return json({ ...payload, runtime, external_send: false });
  }

  if (action === "set_thinking_level") {
    const level =
      body.thinking_level === "off" ||
      body.thinking_level === "low" ||
      body.thinking_level === "medium" ||
      body.thinking_level === "high"
        ? body.thinking_level
        : null;
    if (!level) throw new ApiError(400, "invalid_request", "thinking_level 参数无效");
    const { error } = await context.adminDb.from("workspace_ai_settings").upsert(
      {
        workspace_id: context.workspaceId,
        thinking_level: level,
        updated_by: context.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id" },
    );
    if (error) throw new ApiError(503, "harness_unavailable", "思考深度保存失败");
    return json({ ok: true, thinking_level: level, external_send: false });
  }

  if (action === "set_execution_target") {
    const target =
      body.execution_target === "auto" ||
      body.execution_target === "cloud" ||
      body.execution_target === "desktop"
        ? body.execution_target
        : null;
    if (!target) throw new ApiError(400, "invalid_request", "execution_target 参数无效");
    const { error } = await context.adminDb.from("workspace_ai_settings").upsert(
      {
        workspace_id: context.workspaceId,
        execution_target: target,
        updated_by: context.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id" },
    );
    if (error) throw new ApiError(503, "harness_unavailable", "运行空间保存失败");
    const runtime = await getRuntimeSummary(context.adminDb, context.workspaceId);
    return json({ ok: true, execution_target: target, runtime, external_send: false });
  }

  if (action === "set_tool_preset") {
    const preset =
      body.tool_preset === "full" || body.tool_preset === "teaching_only" || body.tool_preset === "none"
        ? body.tool_preset
        : null;
    if (!preset) throw new ApiError(400, "invalid_request", "tool_preset 参数无效");
    const { error } = await context.adminDb.from("workspace_ai_settings").upsert(
      {
        workspace_id: context.workspaceId,
        tool_preset: preset,
        updated_by: context.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id" },
    );
    if (error) throw new ApiError(503, "harness_unavailable", "工具预设保存失败");
    return json({ ok: true, tool_preset: preset, external_send: false });
  }

  if (action === "upsert_skill") {
    const name = text(body.name, 100);
    const description = text(body.description, 400) || "";
    const content = longText(body.content, 24_000)?.trim() || "";
    if (!name || !content) throw new ApiError(400, "invalid_request", "技能名称与规范正文不能为空");
    const skillId = text(body.skill_id, 120) || `skill-${crypto.randomUUID().slice(0, 12)}`;
    const source = body.source === "desktop_sync" || body.source === "builtin" ? body.source : "custom";
    const enabled = body.enabled !== false;
    const { data, error } = await context.adminDb
      .from("workspace_skills")
      .upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: skillId,
          name,
          description,
          content,
          source,
          enabled,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      )
      .select("skill_id,name,description,content,source,enabled,updated_at")
      .maybeSingle();
    if (error) throw new ApiError(503, "skill_unavailable", "技能保存失败");
    return json({ ok: true, skill: data, external_send: false });
  }

  if (action === "toggle_skill") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) throw new ApiError(400, "invalid_request", "缺少 skill_id");
    const enabled = body.enabled === true;
    const { error } = await context.adminDb
      .from("workspace_skills")
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId);
    if (error) throw new ApiError(503, "skill_unavailable", "切换技能状态失败");
    return json({ ok: true, skill_id: skillId, enabled, external_send: false });
  }

  if (action === "delete_skill") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) throw new ApiError(400, "invalid_request", "缺少 skill_id");
    const { error } = await context.adminDb
      .from("workspace_skills")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId);
    if (error) throw new ApiError(503, "skill_unavailable", "删除技能失败");
    return json({ ok: true, skill_id: skillId, deleted: true, external_send: false });
  }

  if (action === "sync_desktop_skills") {
    const skills = Array.isArray(body.skills) ? body.skills.slice(0, 40) : [];
    let synced = 0;
    for (const item of skills) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const skillId = text(obj.skill_id, 120);
      const name = text(obj.name, 100);
      const description = text(obj.description, 400) || "";
      const content = longText(obj.content, 24_000)?.trim() || "";
      if (!skillId || !name || !content) continue;
      const { error } = await context.adminDb.from("workspace_skills").upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: skillId,
          name,
          description,
          content,
          source: "desktop_sync",
          enabled: true,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      );
      if (!error) synced += 1;
    }
    return json({ ok: true, synced, external_send: false });
  }

  if (action === "upsert_mcp_server") {
    const name = text(body.name, 80);
    const transport = body.transport === "stdio_desktop_only" ? "stdio_desktop_only" : "http";
    const rawUrl = typeof body.url === "string" && body.url.trim() ? body.url.trim() : null;
    if (!name) throw new ApiError(400, "invalid_request", "MCP 服务名称不能为空");
    let validatedUrl: string | null = null;
    if (transport === "http") {
      if (!rawUrl) throw new ApiError(400, "invalid_request", "远程 HTTP MCP 必须提供 HTTPS URL");
      try {
        validatedUrl = validateRemoteMcpUrl(rawUrl);
      } catch (err) {
        throw new ApiError(400, "invalid_mcp_url", err instanceof Error ? err.message : "URL 无效");
      }
    }
    const serverId = text(body.server_id, 120) || `mcp-${crypto.randomUUID().slice(0, 12)}`;
    const source = body.source === "preset" || body.source === "desktop_sync" ? body.source : "custom";

    const { data: existing } = await context.adminDb
      .from("workspace_mcp_servers")
      .select("headers_json,cached_tools")
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId)
      .maybeSingle();

    let headersJson: Record<string, string> = await decryptCredentialRecord(
      existing?.headers_json && typeof existing.headers_json === "object"
        ? (existing.headers_json as Record<string, string>)
        : {},
    );
    if (body.bearer_token && typeof body.bearer_token === "string" && body.bearer_token.trim()) {
      headersJson = { ...headersJson, Authorization: `Bearer ${body.bearer_token.trim()}` };
    } else if (body.clear_headers === true) {
      headersJson = {};
    }

    let discoveredTools = Array.isArray(existing?.cached_tools) ? existing.cached_tools : [];
    let lastError: string | null = null;
    let lastSyncedAt: string | null = null;

    if (transport === "http" && validatedUrl && body.discover !== false) {
      try {
        discoveredTools = await discoverRemoteMcpTools(validatedUrl, headersJson);
        lastSyncedAt = new Date().toISOString();
      } catch (err) {
        lastError = err instanceof Error ? err.message.slice(0, 300) : "MCP 工具探测失败";
      }
    }

    const { data, error } = await context.adminDb
      .from("workspace_mcp_servers")
      .upsert(
        {
          workspace_id: context.workspaceId,
          server_id: serverId,
          name,
          transport,
          url: validatedUrl,
          headers_json: await encryptCredentialRecord(headersJson, "headers"),
          enabled: body.enabled !== false,
          cached_tools: discoveredTools,
          last_error: lastError,
          last_synced_at: lastSyncedAt,
          source,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,server_id" },
      )
      .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
      .maybeSingle();
    if (error || !data) throw new ApiError(503, "mcp_unavailable", "保存 MCP 服务失败");
    return json({
      ok: true,
      server: sanitizeMcpServerForClient(data as WorkspaceMcpServerRow),
      external_send: false,
    });
  }

  if (action === "discover_mcp_tools") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const { data: srv } = await context.adminDb
      .from("workspace_mcp_servers")
      .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId)
      .maybeSingle();
    if (!srv || srv.transport !== "http" || !srv.url) {
      throw new ApiError(400, "invalid_request", "该服务不支持云端远程探测（仅 HTTP MCP 支持）");
    }
    try {
      const plainHeaders = await decryptCredentialRecord(
        (srv.headers_json || {}) as Record<string, string>,
      );
      const tools = await discoverRemoteMcpTools(srv.url, plainHeaders);
      const nowIso = new Date().toISOString();
      const { data: updated } = await context.adminDb
        .from("workspace_mcp_servers")
        .update({ cached_tools: tools, last_error: null, last_synced_at: nowIso, updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", serverId)
        .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
        .maybeSingle();
      return json({
        ok: true,
        tool_count: tools.length,
        server: updated ? sanitizeMcpServerForClient(updated as WorkspaceMcpServerRow) : null,
        external_send: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : "探测失败";
      await context.adminDb
        .from("workspace_mcp_servers")
        .update({ last_error: msg, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", serverId);
      throw new ApiError(502, "mcp_discover_failed", msg);
    }
  }

  if (action === "toggle_mcp_server") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const enabled = body.enabled === true;
    const { error } = await context.adminDb
      .from("workspace_mcp_servers")
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId);
    if (error) throw new ApiError(503, "mcp_unavailable", "切换 MCP 状态失败");
    return json({ ok: true, server_id: serverId, enabled, external_send: false });
  }

  if (action === "delete_mcp_server") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const { error } = await context.adminDb
      .from("workspace_mcp_servers")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId);
    if (error) throw new ApiError(503, "mcp_unavailable", "删除 MCP 服务失败");
    return json({ ok: true, server_id: serverId, deleted: true, external_send: false });
  }

  if (action === "upsert_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) {
      throw new ApiError(400, "invalid_request", "不支持的连接器类型");
    }
    const incomingCreds =
      body.credentials && typeof body.credentials === "object"
        ? (body.credentials as Record<string, unknown>)
        : {};

    const { data: existing } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json,last_status,last_error,last_tested_at")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();

    const prevCreds: Record<string, string> = await decryptCredentialRecord(
      existing?.credentials_json && typeof existing.credentials_json === "object"
        ? (existing.credentials_json as Record<string, string>)
        : {},
    );
    const mergedCreds: Record<string, string> = { ...prevCreds };

    for (const field of spec.fields) {
      const val = incomingCreds[field.key];
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed.length > 0) {
          mergedCreds[field.key] = trimmed;
        } else if (!field.secret) {
          delete mergedCreds[field.key];
        }
      }
    }

    for (const field of spec.fields) {
      if (field.required && !mergedCreds[field.key]) {
        throw new ApiError(400, "invalid_request", `请填写必填项：${field.label}`);
      }
    }

    let lastStatus = "saved";
    let lastError: string | null = null;
    let lastTestedAt: string | null = existing?.last_tested_at ?? null;
    let metaJson: Record<string, unknown> =
      existing?.meta_json && typeof existing.meta_json === "object"
        ? (existing.meta_json as Record<string, unknown>)
        : {};

    // Mirror MCP-bridge connectors (WPS / DingTalk MCP / WeCom MCP) directly into workspace_mcp_servers!
    if (spec.mcp_bridge) {
      const rawUrl = (mergedCreds.mcpUrl || "").trim();
      let validatedUrl: string;
      try {
        validatedUrl = validateRemoteMcpUrl(rawUrl);
      } catch (err) {
        throw new ApiError(400, "invalid_mcp_url", err instanceof Error ? err.message : "MCP URL 无效");
      }
      const headersJson: Record<string, string> = {};
      if (mergedCreds.token) {
        headersJson.Authorization = `Bearer ${mergedCreds.token}`;
      }
      let discoveredTools: Array<Record<string, unknown>> = [];
      try {
        discoveredTools = (await discoverRemoteMcpTools(validatedUrl, headersJson)) as unknown as Array<
          Record<string, unknown>
        >;
        lastStatus = "ok";
        lastTestedAt = new Date().toISOString();
        metaJson = { ...metaJson, tool_count: discoveredTools.length };
      } catch (err) {
        lastStatus = "error";
        lastError = err instanceof Error ? err.message.slice(0, 260) : "MCP 工具探测失败";
        lastTestedAt = new Date().toISOString();
      }
      await context.adminDb.from("workspace_mcp_servers").upsert(
        {
          workspace_id: context.workspaceId,
          server_id: `connector-${connectorId}`,
          name: spec.name,
          transport: "http",
          url: validatedUrl,
          headers_json: await encryptCredentialRecord(headersJson, "headers"),
          enabled: body.enabled !== false,
          cached_tools: discoveredTools,
          last_error: lastError,
          last_synced_at: lastTestedAt,
          source: "preset",
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,server_id" },
      );
    } else if (body.test !== false) {
      try {
        const testRes = await testChinaConnector(connectorId, mergedCreds, {
          sendTestMessage: body.send_test_message === true,
        });
        lastStatus = "ok";
        lastError = null;
        lastTestedAt = new Date().toISOString();
        metaJson = { ...metaJson, ...(testRes.meta || {}), summary: testRes.summary };
      } catch (err) {
        lastStatus = "error";
        lastError = err instanceof Error ? err.message.slice(0, 260) : "连接校验失败";
        lastTestedAt = new Date().toISOString();
      }
    }

    const { data: savedRow, error } = await context.adminDb
      .from("workspace_connectors")
      .upsert(
        {
          workspace_id: context.workspaceId,
          connector_id: connectorId,
          display_name: spec.name,
          category: spec.category,
          enabled: body.enabled !== false,
          credentials_json: await encryptCredentialRecord(mergedCreds, "credentials"),
          meta_json: metaJson,
          last_status: lastStatus,
          last_error: lastError,
          last_tested_at: lastTestedAt,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,connector_id" },
      )
      .select(
        "connector_id,display_name,category,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at",
      )
      .maybeSingle();

    if (error || !savedRow) {
      throw new ApiError(503, "connector_unavailable", "保存连接器配置失败");
    }
    return json({
      ok: true,
      connector: sanitizeConnectorForClient(spec, {
        ...savedRow,
        credentials_json: mergedCreds,
      }),
      test_summary: typeof metaJson.summary === "string" ? metaJson.summary : null,
      external_send: body.send_test_message === true,
    });
  }

  if (action === "test_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "不支持的连接器");
    const { data: row } = await context.adminDb
      .from("workspace_connectors")
      .select(
        "connector_id,display_name,category,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at",
      )
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();
    if (!row) throw new ApiError(404, "not_found", "请先保存该连接器的凭证配置");

    const creds = await decryptCredentialRecord(
      (row.credentials_json || {}) as Record<string, string>,
    );
    try {
      let summary = "连接测试成功";
      let nextMeta = (row.meta_json || {}) as Record<string, unknown>;
      if (spec.mcp_bridge) {
        const validatedUrl = validateRemoteMcpUrl(creds.mcpUrl || "");
        const headersJson: Record<string, string> = creds.token
          ? { Authorization: `Bearer ${creds.token}` }
          : {};
        const tools = await discoverRemoteMcpTools(validatedUrl, headersJson);
        summary = `MCP 连接正常，发现 ${tools.length} 个云端工具`;
        nextMeta = { ...nextMeta, tool_count: tools.length, summary };
        await context.adminDb
          .from("workspace_mcp_servers")
          .update({
            cached_tools: tools,
            last_error: null,
            last_synced_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("server_id", `connector-${connectorId}`);
      } else {
        const res = await testChinaConnector(connectorId, creds, {
          sendTestMessage: body.send_test_message === true,
        });
        summary = res.summary;
        nextMeta = { ...nextMeta, ...(res.meta || {}), summary };
      }
      await context.adminDb
        .from("workspace_connectors")
        .update({
          last_status: "ok",
          last_error: null,
          last_tested_at: new Date().toISOString(),
          meta_json: nextMeta,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", connectorId);
      return json({
        ok: true,
        summary,
        external_send: body.send_test_message === true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 260) : "连接测试失败";
      await context.adminDb
        .from("workspace_connectors")
        .update({
          last_status: "error",
          last_error: msg,
          last_tested_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", connectorId);
      throw new ApiError(502, "connector_test_failed", msg);
    }
  }

  if (action === "toggle_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "缺少 connector_id");
    const enabled = body.enabled === true;
    const { error } = await context.adminDb
      .from("workspace_connectors")
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId);
    if (error) throw new ApiError(503, "connector_unavailable", "切换连接器状态失败");
    if (spec.mcp_bridge) {
      await context.adminDb
        .from("workspace_mcp_servers")
        .update({ enabled, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", `connector-${connectorId}`);
    }
    return json({ ok: true, connector_id: connectorId, enabled, external_send: false });
  }

  if (action === "delete_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId) throw new ApiError(400, "invalid_request", "缺少 connector_id");
    await context.adminDb
      .from("workspace_connectors")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId);
    if (spec?.mcp_bridge) {
      await context.adminDb
        .from("workspace_mcp_servers")
        .delete()
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", `connector-${connectorId}`);
    }
    return json({ ok: true, connector_id: connectorId, deleted: true, external_send: false });
  }

  if (action === "execute_connector_action") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "不支持的连接器");
    const { data: row } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,enabled")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();
    if (!row || !row.enabled) {
      throw new ApiError(400, "connector_unconfigured", `请先在「中国生态连接器」中配置并启用「${spec.name}」`);
    }
    const title = text(body.title, 120) || undefined;
    const content = longText(body.content, 4000) || "";
    const repo = text(body.repo, 160) || undefined;
    try {
      const plainCreds = await decryptCredentialRecord(
        (row.credentials_json || {}) as Record<string, string>,
      );
      const result = await sendConnectorMessage(connectorId, plainCreds, {
        title,
        content,
        repo,
      });
      return json({ ...result, ok: true, external_send: true });
    } catch (err) {
      throw new ApiError(
        502,
        "connector_send_failed",
        err instanceof Error ? err.message.slice(0, 260) : "发送失败",
      );
    }
  }

  if (action === "retry_turn") {
    const messageId = text(body.message_id, 160);
    if (!messageId) throw new ApiError(400, "invalid_request", "缺少 message_id");
    const { data: msg } = await context.adminDb
      .from("chat_messages")
      .select("message_id,session_id,status")
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .eq("role", "assistant")
      .maybeSingle();
    if (!msg) throw new ApiError(404, "not_found", "消息不存在");
    const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    if (!cloudCfg) throw new ApiError(400, "cloud_ai_unconfigured", "尚未配置云端模型 API");
    const { data: sessionRow } = await context.adminDb
      .from("chat_sessions")
      .select("linked_task_id")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", msg.session_id)
      .maybeSingle();

    const retryNowIso = new Date().toISOString();
    await Promise.all([
      context.adminDb
        .from("chat_messages")
        .update({
          status: "streaming",
          content: "",
          tool_name: null,
          tool_status: null,
          error_message: null,
          runner_kind: "cloud",
          updated_at: retryNowIso,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("message_id", messageId),
      context.adminDb
        .from("chat_sessions")
        .update({ status: "running", updated_at: retryNowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", msg.session_id),
    ]);

    const retryWslhToken = request.headers.get("x-wslh-session-token")?.trim() || null;
    const retryClientAppState =
      body.client_app_state && typeof body.client_app_state === "object" && !Array.isArray(body.client_app_state)
        ? (body.client_app_state as Record<string, unknown>)
        : null;
    scheduleBackground(
      runCloudTurn({
        adminDb: context.adminDb,
        userDb: context.db,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        sessionId: msg.session_id,
        messageId,
        linkedTaskId: sessionRow?.linked_task_id || null,
        cfg: cloudCfg,
        wslhToken: retryWslhToken,
        clientAppState: retryClientAppState,
      }),
    );
    return json({ ok: true, retried: true, message_id: messageId, external_send: false });
  }

  if (action === "save_ai_config") {
    const provider = text(body.provider, 48) || "deepseek";
    const baseUrl = normalizeBaseUrl(text(body.base_url, 320) || "https://api.deepseek.com");
    const modelId = text(body.model_id, 120) || "deepseek-flash";
    const clearKey = body.clear_api_key === true;
    const newKey = typeof body.api_key === "string" && body.api_key.trim() ? body.api_key.trim() : null;
    const newVoiceOpenAiKey = typeof body.voice_openai_api_key === "string" && body.voice_openai_api_key.trim()
      ? body.voice_openai_api_key.trim()
      : null;
    const newVoiceQwenKey = typeof body.voice_qwen_api_key === "string" && body.voice_qwen_api_key.trim()
      ? body.voice_qwen_api_key.trim()
      : null;
    const newImageKey = typeof body.image_api_key === "string" && body.image_api_key.trim()
      ? body.image_api_key.trim()
      : null;
    const clearVoiceOpenAi = body.clear_voice_openai_key === true;
    const clearVoiceQwen = body.clear_voice_qwen_key === true;
    const clearImageKey = body.clear_image_key === true;
    const systemPromptExtra = typeof body.system_prompt_extra === "string"
      ? body.system_prompt_extra.trim().slice(0, 4000) || null
      : null;

    let validatedBaseUrl: string;
    try {
      validatedBaseUrl = validateSafeExternalHttpsUrl(baseUrl, "API Base URL");
      await assertHostnameResolvesPublic(new URL(validatedBaseUrl).hostname, "API Base URL");
    } catch (urlErr) {
      throw new ApiError(400, "invalid_request", urlErr instanceof Error ? urlErr.message : "API Base URL 格式或地址不安全");
    }

    const { data: existing } = await context.adminDb
      .from("workspace_ai_settings")
      .select("provider,base_url,model_id,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key,image_api_key,tool_preset,thinking_level,execution_target,updated_at")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const profiles = parseSavedProfiles(existing?.saved_profiles);
    // Encrypt any legacy plaintext keys inside saved_profiles as we write
    for (const [pk, pv] of Object.entries(profiles)) {
      if (pv.api_key && !isEncryptedSecret(pv.api_key)) {
        profiles[pk] = { ...pv, api_key: await encryptSecret(pv.api_key) };
      }
    }
    // Always preserve the previously active provider's saved key before switching!
    if (
      existing?.provider &&
      existing.provider !== provider &&
      typeof existing.api_key === "string" &&
      existing.api_key.trim() &&
      !profiles[existing.provider]?.api_key
    ) {
      profiles[existing.provider] = {
        base_url: existing.base_url || undefined,
        model_id: existing.model_id || undefined,
        api_key: await encryptSecret(existing.api_key.trim()),
        updated_at: existing.updated_at || nowIso,
      };
    }

    // Resolve target provider's key strictly from its own saved profile (AES-256-GCM encrypted at rest!)
    const prevTargetStored =
      profiles[provider]?.api_key ||
      (existing?.provider === provider && typeof existing.api_key === "string" && existing.api_key.trim()
        ? existing.api_key.trim()
        : null);
    const prevTargetUrlRaw =
      profiles[provider]?.base_url ||
      (existing?.provider === provider && typeof existing.base_url === "string" ? existing.base_url : "") ||
      "";
    if (prevTargetStored && !newKey && !clearKey && prevTargetUrlRaw) {
      try {
        const prevOrigin = new URL(normalizeBaseUrl(prevTargetUrlRaw)).origin;
        const nextOrigin = new URL(validatedBaseUrl).origin;
        if (prevOrigin !== nextOrigin) {
          throw new ApiError(400, "reenter_api_key_required", "更换 API 服务域名时请重新输入对应的 API Key");
        }
      } catch (originErr) {
        if (originErr instanceof ApiError) throw originErr;
      }
    }
    const finalEncryptedKey = clearKey
      ? null
      : newKey
        ? await encryptSecret(newKey)
        : prevTargetStored
          ? await encryptSecret(prevTargetStored)
          : null;

    const finalVoiceOpenAi = clearVoiceOpenAi
      ? null
      : newVoiceOpenAiKey
        ? await encryptSecret(newVoiceOpenAiKey)
        : existing?.voice_openai_api_key
          ? await encryptSecret(String(existing.voice_openai_api_key))
          : null;
    const finalVoiceQwen = clearVoiceQwen
      ? null
      : newVoiceQwenKey
        ? await encryptSecret(newVoiceQwenKey)
        : existing?.voice_qwen_api_key
          ? await encryptSecret(String(existing.voice_qwen_api_key))
          : null;
    const finalImageKey = clearImageKey
      ? null
      : newImageKey
        ? await encryptSecret(newImageKey)
        : existing?.image_api_key
          ? await encryptSecret(String(existing.image_api_key))
          : null;

    profiles[provider] = {
      base_url: baseUrl,
      model_id: modelId,
      api_key: finalEncryptedKey,
      updated_at: nowIso,
    };

    const { error } = await context.adminDb
      .from("workspace_ai_settings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          provider,
          base_url: baseUrl,
          model_id: modelId,
          api_key: finalEncryptedKey,
          saved_profiles: profiles,
          voice_openai_api_key: finalVoiceOpenAi,
          voice_qwen_api_key: finalVoiceQwen,
          image_api_key: finalImageKey,
          encryption_version: 2,
          system_prompt_extra: systemPromptExtra,
          tool_preset: existing?.tool_preset || "full",
          thinking_level: normalizeThinkingLevel(existing?.thinking_level),
          execution_target: normalizeExecutionTarget(existing?.execution_target),
          updated_by: context.user.id,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      );
    if (error) throw new ApiError(503, "ai_config_unavailable", "模型配置保存失败");

    const [plainActive, plainVO, plainVQ, plainImg, sanitizedProfiles] = await Promise.all([
      decryptSecret(finalEncryptedKey),
      decryptSecret(finalVoiceOpenAi),
      decryptSecret(finalVoiceQwen),
      decryptSecret(finalImageKey),
      sanitizeSavedProfilesForClient(profiles),
    ]);
    return json({
      ok: true,
      provider,
      base_url: baseUrl,
      model_id: modelId,
      has_custom_key: Boolean(plainActive),
      key_masked: maskPlainSecret(plainActive),
      has_voice_openai_key: Boolean(plainVO),
      voice_openai_key_masked: maskPlainSecret(plainVO),
      has_voice_qwen_key: Boolean(plainVQ),
      voice_qwen_key_masked: maskPlainSecret(plainVQ),
      has_image_key: Boolean(plainImg),
      image_key_masked: maskPlainSecret(plainImg),
      encrypted_at_rest: true,
      encryption_cipher: "AES-256-GCM",
      saved_profiles: sanitizedProfiles,
      external_send: false,
    });
  }

  if (action === "test_ai_config") {
    const [serverDefault, quota, settingsResp] = await Promise.all([
      Promise.resolve(getServerDefaultLlm()),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
      context.adminDb
        .from("workspace_ai_settings")
        .select("provider,base_url,model_id,api_key,saved_profiles")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);
    const settingsRow = settingsResp.data;
    const profiles = parseSavedProfiles(settingsRow?.saved_profiles);
    const reqProvider = text(body.provider, 48) || settingsRow?.provider || serverDefault?.provider || "deepseek";
    const storedProfileKey =
      profiles[reqProvider]?.api_key ||
      (settingsRow && settingsRow.provider === reqProvider && typeof settingsRow.api_key === "string" && settingsRow.api_key.trim()
        ? settingsRow.api_key.trim()
        : null);
    const rawBodyApiKey = typeof body.api_key === "string" ? body.api_key.trim() : "";
    const rawBodyBaseUrl = text(body.base_url, 320);
    const decryptedProfileKey = (await decryptSecret(storedProfileKey)) || "";
    const usingServerDefaultKey =
      !rawBodyApiKey &&
      !decryptedProfileKey &&
      Boolean(quota.allow_server_default_llm && serverDefault && reqProvider === serverDefault.provider);
    const reusingStoredProfileKey = !rawBodyApiKey && Boolean(decryptedProfileKey);

    const profileKey =
      decryptedProfileKey ||
      (usingServerDefaultKey && serverDefault ? serverDefault.apiKey : "");

    const savedBaseUrl = normalizeBaseUrl(
      profiles[reqProvider]?.base_url ||
        (settingsRow?.provider === reqProvider ? settingsRow?.base_url : "") ||
        serverDefault?.baseUrl ||
        "https://api.deepseek.com",
    );

    let baseUrl: string;
    if (usingServerDefaultKey && serverDefault) {
      const pinnedDefault = normalizeBaseUrl(serverDefault.baseUrl);
      if (rawBodyBaseUrl && normalizeBaseUrl(rawBodyBaseUrl) !== pinnedDefault) {
        throw new ApiError(400, "base_url_locked", "使用系统默认密钥测试时不可替换为自定义 Base URL");
      }
      baseUrl = pinnedDefault;
    } else if (reusingStoredProfileKey) {
      if (rawBodyBaseUrl && normalizeBaseUrl(rawBodyBaseUrl) !== savedBaseUrl) {
        throw new ApiError(400, "reenter_api_key_required", "修改 API Base URL 测试时请重新填入对应的 API Key");
      }
      baseUrl = savedBaseUrl;
    } else {
      baseUrl = normalizeBaseUrl(rawBodyBaseUrl || savedBaseUrl);
    }

    if (!usingServerDefaultKey) {
      try {
        baseUrl = validateSafeExternalHttpsUrl(baseUrl, "API Base URL");
      } catch (urlErr) {
        throw new ApiError(400, "invalid_request", urlErr instanceof Error ? urlErr.message : "API Base URL 格式或地址不安全");
      }
    }

    const modelId =
      text(body.model_id, 120) || profiles[reqProvider]?.model_id || settingsRow?.model_id || serverDefault?.modelId || "deepseek-flash";
    const apiKey = rawBodyApiKey || profileKey;
    if (!apiKey) throw new ApiError(400, "missing_api_key", `尚未填写「${reqProvider}」的 API Key（内测账号需自备 Key）`);

    const started = Date.now();
    let res: Response;
    try {
      res = await safePublicHttpsFetch(
        `${baseUrl}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "EduPi-Cloud-Runtime/2.0",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            messages: [{ role: "user", content: "请仅回复：OK" }],
            max_tokens: 16,
          }),
          signal: AbortSignal.timeout(20_000),
        },
        {
          label: "模型连通测试",
          maxRedirects: 2,
          skipHttpsCheckForTrustedDefault: usingServerDefaultKey,
        },
      );
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : "连通测试被拦截或超时";
      if (msg.includes("不允许") || msg.includes("内网") || msg.includes("仅支持 HTTPS") || msg.includes("重定向")) {
        throw new ApiError(400, "invalid_base_url", msg);
      }
      throw new ApiError(502, "llm_test_failed", msg.slice(0, 160));
    }
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new ApiError(502, "llm_test_failed", `连通失败 (HTTP ${res.status}): ${errBody.slice(0, 160)}`);
    }
    const parsed = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return json({
      ok: true,
      model: modelId,
      latency_ms: latencyMs,
      reply_preview: (parsed.choices?.[0]?.message?.content || "OK").trim().slice(0, 80),
      external_send: false,
    });
  }

  if (action === "rename_session") {
    const sessionId = text(body.session_id, 160);
    const title = text(body.title, 120);
    if (!sessionId || !title) throw new ApiError(400, "invalid_request", "缺少会话或标题");
    const { error } = await context.adminDb
      .from("chat_sessions")
      .update({ title, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .is("deleted_at", null);
    if (error) throw new ApiError(503, "chat_unavailable", "重命名失败");
    return json({ ok: true, session_id: sessionId, title, external_send: false });
  }

  if (action === "delete_session") {
    const sessionId = text(body.session_id, 160);
    if (!sessionId) throw new ApiError(400, "invalid_request", "缺少 session_id");
    const { error } = await context.adminDb
      .from("chat_sessions")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId);
    if (error) throw new ApiError(503, "chat_unavailable", "删除对话失败");
    return json({ ok: true, session_id: sessionId, deleted: true, external_send: false });
  }

  if (action === "compact_session") {
    const sessionId = text(body.session_id, 160);
    if (!sessionId) throw new ApiError(400, "invalid_request", "缺少 session_id");
    const { data: rows, error } = await context.adminDb
      .from("chat_messages")
      .select("message_id,role,content,status,seq")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .order("seq", { ascending: true })
      .limit(200);
    if (error) throw new ApiError(503, "chat_unavailable", "读取会话消息失败");
    const list = Array.isArray(rows) ? rows : [];
    if (list.length < 6) {
      return json({
        ok: true,
        compacted: false,
        reason: "当前消息轮次较少，暂无需压缩",
        external_send: false,
      });
    }
    const keepCount = 4;
    const older = list.slice(0, list.length - keepCount);
    const transcript = older
      .map((m) => `${m.role === "user" ? "教师" : "EduPi"}: ${String(m.content || "").slice(0, 420)}`)
      .join("\n")
      .slice(0, 9_000);

    let summary = "";
    const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    if (cloudCfg) {
      try {
        const res = await fetch(`${cloudCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cloudCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cloudCfg.modelId,
            messages: [
              {
                role: "system",
                content:
                  "请将以下教师与 EduPi 的早期对话压缩为精炼中文要点摘要（保留学生姓名、已确认结论、待办与核心数据，300 字以内，不要虚构内容）。",
              },
              { role: "user", content: transcript },
            ],
            max_tokens: 550,
          }),
          signal: AbortSignal.timeout(18_000),
        });
        if (res.ok) {
          const parsed = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          summary = (parsed.choices?.[0]?.message?.content || "").trim();
        }
      } catch {
        // fallback below
      }
    }
    if (!summary) {
      summary = older
        .filter((m) => m.role === "user" || m.role === "assistant")
        .slice(-6)
        .map((m) => `- **${m.role === "user" ? "教师提问" : "阶段结论"}**：${String(m.content || "").replace(/\s+/g, " ").slice(0, 120)}`)
        .join("\n");
    }

    const anchor = older[0];
    const removeIds = older.slice(1).map((m) => m.message_id);
    const nowIso = new Date().toISOString();
    const { error: updErr } = await context.adminDb
      .from("chat_messages")
      .update({
        role: "assistant",
        content: `📦 **已压缩早期上下文（合并 ${older.length} 条消息）**\n\n${summary}`,
        status: "completed",
        runner_kind: "cloud",
        tool_name: null,
        tool_status: null,
        error_message: null,
        updated_at: nowIso,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", anchor.message_id);
    if (updErr) throw new ApiError(503, "chat_unavailable", "写入压缩摘要失败");

    if (removeIds.length > 0) {
      await context.adminDb
        .from("chat_messages")
        .delete()
        .eq("workspace_id", context.workspaceId)
        .in("message_id", removeIds);
    }

    return json({
      ok: true,
      compacted: true,
      compressed_count: older.length,
      kept_count: keepCount,
      external_send: false,
    });
  }

  if (action === "fork_session") {
    const sessionId = text(body.session_id, 160);
    const upToMessageId = body.up_to_message_id ? text(body.up_to_message_id, 160) : null;
    if (!sessionId) throw new ApiError(400, "invalid_request", "缺少 session_id");

    const [{ data: srcSession }, { data: srcMsgs }] = await Promise.all([
      context.adminDb
        .from("chat_sessions")
        .select("title")
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", sessionId)
        .is("deleted_at", null)
        .maybeSingle(),
      context.adminDb
        .from("chat_messages")
        .select("message_id,role,content,status,runner_kind,seq")
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", sessionId)
        .order("seq", { ascending: true })
        .limit(200),
    ]);
    if (!srcSession) throw new ApiError(404, "not_found", "源会话不存在");

    const allMsgs = Array.isArray(srcMsgs) ? srcMsgs : [];
    let sliceEnd = allMsgs.length;
    if (upToMessageId) {
      const idx = allMsgs.findIndex((m) => m.message_id === upToMessageId);
      if (idx >= 0) sliceEnd = idx + 1;
    }
    const picked = allMsgs.slice(0, sliceEnd);
    const newSessionId = `sess-fork-${crypto.randomUUID().slice(0, 12)}`;
    const newTitle = `分支 · ${String(srcSession.title || "新对话")}`.slice(0, 110);
    const nowIso = new Date().toISOString();
    const lastPreview = picked.length > 0
      ? String(picked[picked.length - 1].content || "").trim().slice(0, 120)
      : null;

    const { data: createdSession, error: sErr } = await context.adminDb
      .from("chat_sessions")
      .insert({
        workspace_id: context.workspaceId,
        session_id: newSessionId,
        title: newTitle,
        status: "idle",
        source_kind: "mobile",
        last_message_preview: lastPreview,
        created_by: context.user.id,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .maybeSingle();
    if (sErr || !createdSession) throw new ApiError(503, "chat_unavailable", "创建分支会话失败");

    if (picked.length > 0) {
      const cloned = picked.map((m) => ({
        workspace_id: context.workspaceId,
        message_id: `msg-fork-${crypto.randomUUID().slice(0, 12)}`,
        session_id: newSessionId,
        role: m.role,
        content: m.content,
        status: m.status === "queued" || m.status === "streaming" ? "completed" : m.status,
        runner_kind: m.runner_kind || null,
        created_at: nowIso,
        updated_at: nowIso,
      }));
      await context.adminDb.from("chat_messages").insert(cloned);
    }

    return json({
      ok: true,
      session: createdSession,
      copied_count: picked.length,
      external_send: false,
    });
  }

  if (action === "save_teaching_note") {
    const kind = body.kind === "lesson_reflection" ? "lesson_reflection" : "teaching_priority";
    const subject = text(body.subject, 40) || "教学";
    const className = text(body.class_name, 40) || "";
    const topic = text(body.topic, 120) || "";
    const note = longText(body.note, 1000)?.trim() || "";
    const memoryId = `mem-teach-${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const todayIso = getBeijingDateInfo(0).iso;

    let content = "";
    let memoryPayload: Record<string, unknown> = {};
    if (kind === "teaching_priority") {
      if (!topic) throw new ApiError(400, "invalid_request", "请填写本周教学重点内容");
      const weekLabel = text(body.week_label, 32) || `${todayIso.slice(0, 7)} 本周`;
      content = `[本周重点] ${[className, subject].filter(Boolean).join(" ")}：${topic}${note ? `（${note}）` : ""}`;
      memoryPayload = {
        kind: "teaching_priority",
        subject,
        class_name: className,
        topic,
        note,
        week_label: weekLabel,
        done: false,
      };
    } else {
      const pace = text(body.pace, 24) || "进度正好";
      const mastery = text(body.mastery, 24) || "掌握扎实";
      if (!topic && !note) throw new ApiError(400, "invalid_request", "请填写课程主题或反思要点");
      content = `[课后反思 ${todayIso}] ${[className, subject, topic].filter(Boolean).join(" · ")}（${pace} / ${mastery}）${note ? `：${note}` : ""}`;
      memoryPayload = {
        kind: "lesson_reflection",
        subject,
        class_name: className,
        topic,
        pace,
        mastery,
        note,
        reflected_on: todayIso,
      };
    }

    const { error } = await context.adminDb.from("memories").insert({
      workspace_id: context.workspaceId,
      memory_id: memoryId,
      category: "teaching",
      content,
      state: "active",
      memory: memoryPayload,
      revision: 1,
      external_send: false,
      created_at: nowIso,
      updated_at: nowIso,
    });
    if (error) throw new ApiError(503, "teaching_notes_unavailable", "保存教学记录失败");
    return json({ ok: true, memory_id: memoryId, content, memory: memoryPayload, external_send: false });
  }

  if (action === "toggle_teaching_priority") {
    const memoryId = text(body.memory_id, 120);
    if (!memoryId) throw new ApiError(400, "invalid_request", "缺少 memory_id");
    const { data: row } = await context.adminDb
      .from("memories")
      .select("memory,revision")
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", memoryId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!row) throw new ApiError(404, "not_found", "教学重点不存在");
    const mem = row.memory && typeof row.memory === "object" ? { ...(row.memory as Record<string, unknown>) } : {};
    const nextDone = typeof body.done === "boolean" ? body.done : mem.done !== true;
    mem.done = nextDone;
    const { error } = await context.adminDb
      .from("memories")
      .update({
        memory: mem,
        revision: Number(row.revision || 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", memoryId);
    if (error) throw new ApiError(503, "teaching_notes_unavailable", "更新状态失败");
    return json({ ok: true, memory_id: memoryId, done: nextDone, external_send: false });
  }

  if (action === "delete_teaching_note") {
    const memoryId = text(body.memory_id, 120);
    if (!memoryId) throw new ApiError(400, "invalid_request", "缺少 memory_id");
    const { error } = await context.adminDb
      .from("memories")
      .update({ state: "superseded", deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", memoryId);
    if (error) throw new ApiError(503, "teaching_notes_unavailable", "删除记录失败");
    return json({ ok: true, memory_id: memoryId, deleted: true, external_send: false });
  }

  if (action === "run_l4_proactive_scan") {
    const result = await runL4ProactiveScanForWorkspace(context.adminDb, context.workspaceId, {
      generatePrepDraft: body.generate_prep_draft !== false,
      sendPush: false,
      forceEvaluate: true,
    });
    return json({ ok: true, ...result, external_send: false });
  }

  if (action === "save_l4_policy") {
    const current = await readL4Policy(context.adminDb, context.workspaceId);
    const domIn = body.domains && typeof body.domains === "object" ? (body.domains as Record<string, unknown>) : {};
    const nextDomains = {
      g1_prep: typeof domIn.g1_prep === "boolean" ? domIn.g1_prep : current.domains.g1_prep,
      g2_followup: typeof domIn.g2_followup === "boolean" ? domIn.g2_followup : current.domains.g2_followup,
      g3_admin: typeof domIn.g3_admin === "boolean" ? domIn.g3_admin : current.domains.g3_admin,
      g4_reflection: typeof domIn.g4_reflection === "boolean" ? domIn.g4_reflection : current.domains.g4_reflection,
      g5_parent: typeof domIn.g5_parent === "boolean" ? domIn.g5_parent : current.domains.g5_parent,
    };
    const delivIn =
      body.deliverable_policies && typeof body.deliverable_policies === "object"
        ? (body.deliverable_policies as Record<string, unknown>)
        : null;
    const mergedDeliverablePolicies = delivIn
      ? normalizeDeliverablePolicies({ ...current.deliverablePolicies, ...delivIn }, nextDomains)
      : current.deliverablePolicies;

    const saved = await saveL4Policy(context.adminDb, context.workspaceId, {
      ...current,
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      temperatureThreshold: typeof body.temperature_threshold === "number"
        ? body.temperature_threshold
        : current.temperatureThreshold,
      dailyModelBudget: typeof body.daily_model_budget === "number"
        ? body.daily_model_budget
        : current.dailyModelBudget,
      quietHoursEnabled: typeof body.quiet_hours_enabled === "boolean"
        ? body.quiet_hours_enabled
        : current.quietHoursEnabled,
      domains: nextDomains,
      deliverablePolicies: mergedDeliverablePolicies,
      requireStyleBeforeAutoDeliver:
        typeof body.require_style_before_auto_deliver === "boolean"
          ? body.require_style_before_auto_deliver
          : current.requireStyleBeforeAutoDeliver,
      communicationStyle:
        typeof body.communication_style === "string"
          ? normalizeCommunicationStyle(body.communication_style)
          : current.communicationStyle,
    });
    return json({ ok: true, policy: saved, external_send: false });
  }

  if (action === "save_deliverable_spec") {
    const rawType = body.deliverable_type;
    if (!isDeliverableTypeId(rawType)) {
      throw new ApiError(400, "invalid_request", "请指定有效的交付物品类");
    }
    const meta = DELIVERABLE_CATALOG_MAP[rawType];
    const outputFormat: DeliverableOutputFormat | undefined =
      (body.output_format === "pdf" || body.output_format === "docx" || body.output_format === "pptx" || body.output_format === "markdown") &&
      meta.allowedFormats.includes(body.output_format)
        ? body.output_format
        : undefined;
    const deliveryMode: DeliverableDeliveryMode | undefined =
      body.delivery_mode === "auto_deliver" ||
      body.delivery_mode === "ask_first" ||
      body.delivery_mode === "remind_only"
        ? body.delivery_mode
        : undefined;

    const spec = await saveDeliverableStyleSpec({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      deliverableType: rawType,
      outputFormat,
      styleTheme: typeof body.style_theme === "string" ? body.style_theme : undefined,
      sections: Array.isArray(body.sections) ? body.sections.map(String) : undefined,
      layoutRules: Array.isArray(body.layout_rules) ? body.layout_rules.map(String) : undefined,
      customNotes: typeof body.custom_notes === "string" ? body.custom_notes : undefined,
      sampleMaterialId: typeof body.sample_material_id === "string" ? body.sample_material_id : undefined,
      summaryOverride: typeof body.summary === "string" ? body.summary : undefined,
      source: body.source === "chat_interview" ? "chat_interview" : "policy_sheet",
    });

    let updatedPolicy = await readL4Policy(context.adminDb, context.workspaceId);
    if (deliveryMode || outputFormat) {
      updatedPolicy = await saveL4Policy(context.adminDb, context.workspaceId, {
        ...updatedPolicy,
        deliverablePolicies: {
          ...updatedPolicy.deliverablePolicies,
          [rawType]: {
            mode: deliveryMode || updatedPolicy.deliverablePolicies[rawType].mode,
            outputFormat: outputFormat || updatedPolicy.deliverablePolicies[rawType].outputFormat,
          },
        },
      });
    }

    return json({ ok: true, spec, policy: updatedPolicy, external_send: false });
  }

  if (action === "l4_opportunity_feedback") {
    const workCaseId = text(body.work_case_id, 160);
    const fb = body.feedback;
    if (!workCaseId || (fb !== "accept" && fb !== "snooze" && fb !== "dismiss" && fb !== "resolve")) {
      throw new ApiError(400, "invalid_request", "主动机会反馈参数无效");
    }
    const res = await applyL4OpportunityFeedback({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      workCaseId,
      feedback: fb,
      snoozeHours: typeof body.snooze_hours === "number" ? body.snooze_hours : 3,
    });
    if (!res.ok) throw new ApiError(404, "not_found", res.error || "主动机会不存在");
    return json({ ...res, external_send: false });
  }

  if (action === "l4_insight_feedback") {
    const memoryId = text(body.memory_id, 160);
    const fb = body.feedback;
    if (!memoryId || (fb !== "accept" && fb !== "dismiss")) {
      throw new ApiError(400, "invalid_request", "洞察反馈参数无效");
    }
    const res = await applyL4InsightFeedback({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      memoryId,
      feedback: fb,
    });
    if (!res.ok) throw new ApiError(404, "not_found", res.error || "洞察不存在");
    return json({ ...res, external_send: false });
  }

  if (action === "run_l4_dream") {
    const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    const res = await runSubconsciousDreamForWorkspace({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      cloudCfg,
    });
    return json({ ok: true, ...res, external_send: false });
  }

  if (action === "sync_desktop_session") {
    const desktopSessionId = text(body.desktop_session_id, 180);
    const title = text(body.title, 120) || "桌面端对话";
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const updatedAt = text(body.updated_at, 64) || new Date().toISOString();
    if (!desktopSessionId) throw new ApiError(400, "invalid_request", "缺少 desktop_session_id");
    const { data, error } = await context.adminDb.rpc("sync_desktop_chat_session", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_desktop_session_id: desktopSessionId,
      p_title: title,
      p_messages: messages,
      p_updated_at: updatedAt,
    });
    if (error) throw new ApiError(503, "chat_sync_failed", "同步桌面端会话失败");
    return json({
      ...(data && typeof data === "object" ? data as Record<string, unknown> : { ok: true }),
      external_send: false,
    });
  }

  if (action === "ack_reminder") {
    const reminderId = text(body.reminder_id, 160);
    if (!reminderId) throw new ApiError(400, "invalid_request", "缺少 reminder_id");
    const ack = body.acknowledged !== false;
    const { error } = await context.adminDb
      .from("reminder_notifications")
      .update({ acknowledged_at: ack ? new Date().toISOString() : null })
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId);
    if (error) throw new ApiError(503, "reminder_unavailable", "更新提醒状态失败");
    return json({ ok: true, reminder_id: reminderId, acknowledged: ack, external_send: false });
  }

  if (action === "ack_all_reminders") {
    const nowIso = new Date().toISOString();
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .update({ acknowledged_at: nowIso })
      .eq("workspace_id", context.workspaceId)
      .is("acknowledged_at", null)
      .select("reminder_id");
    if (error) throw new ApiError(503, "reminder_unavailable", "批量标记已读失败");
    const count = Array.isArray(data) ? data.length : 0;
    return json({ ok: true, count, acknowledged_at: nowIso, external_send: false });
  }

  if (action === "delete_reminder") {
    const reminderId = text(body.reminder_id, 160);
    if (!reminderId) throw new ApiError(400, "invalid_request", "缺少 reminder_id");
    const { error } = await context.adminDb
      .from("reminder_notifications")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId);
    if (error) throw new ApiError(503, "reminder_unavailable", "删除提醒失败");
    return json({ ok: true, reminder_id: reminderId, deleted: true, external_send: false });
  }

  if (action === "update_task") {
    const taskId = text(body.task_id, 160);
    if (!taskId) throw new ApiError(400, "invalid_request", "缺少 task_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("update_task_fields", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_task_id: taskId,
      p_expected_revision: expectedRevision,
      p_title: typeof body.title === "string" ? body.title : null,
      p_due_date: typeof body.due_date === "string" ? body.due_date : null,
      p_note: typeof body.note === "string" ? body.note : null,
      p_stage: typeof body.stage === "string" ? body.stage : null,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "任务已被更新，请刷新后重试");
      if (error.message?.includes("task_missing")) throw new ApiError(404, "not_found", "任务不存在");
      throw new ApiError(503, "task_unavailable", "更新任务失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "delete_task") {
    const taskId = text(body.task_id, 160);
    if (!taskId) throw new ApiError(400, "invalid_request", "缺少 task_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("delete_task_soft", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_task_id: taskId,
      p_expected_revision: expectedRevision,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "任务已被更新，请刷新后重试");
      throw new ApiError(503, "task_unavailable", "删除任务失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "update_schedule_item") {
    const inputId = text(body.input_id, 160);
    const inputKind = body.input_kind === "timetable" || body.input_kind === "calendar" ? body.input_kind : null;
    const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? body.payload
      : null;
    if (!inputId || !inputKind || !payload) throw new ApiError(400, "invalid_request", "日程修改参数无效");
    const { data, error } = await context.adminDb.rpc("update_education_input_item", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_input_id: inputId,
      p_input_kind: inputKind,
      p_payload: payload,
    });
    if (error) {
      if (error.message?.includes("not_found")) throw new ApiError(404, "not_found", "日程项不存在");
      throw new ApiError(503, "schedule_unavailable", "修改日程失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "delete_schedule_item") {
    const inputId = text(body.input_id, 160);
    if (!inputId) throw new ApiError(400, "invalid_request", "缺少 input_id");
    const { data, error } = await context.adminDb.rpc("delete_education_input_item", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_input_id: inputId,
    });
    if (error) {
      if (error.message?.includes("not_found")) throw new ApiError(404, "not_found", "日程项不存在");
      throw new ApiError(503, "schedule_unavailable", "删除日程失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "create_student_profile") {
    const name = text(body.name, 120);
    if (!name) throw new ApiError(400, "invalid_request", "学生姓名不能为空");
    const className = typeof body.class_name === "string" && body.class_name.trim()
      ? body.class_name.trim().slice(0, 120)
      : null;
    const traits = Array.isArray(body.traits)
      ? body.traits.map((t) => String(t).trim()).filter(Boolean)
      : [];
    const parentNotes = Array.isArray(body.parent_notes) ? body.parent_notes : [];
    const studentId = `student-mobile-${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const { data, error } = await context.adminDb
      .from("student_profiles")
      .insert({
        workspace_id: context.workspaceId,
        student_id: studentId,
        name,
        class_name: className,
        profile: {
          traits,
          parent_notes: parentNotes,
          error_patterns: [],
          trajectory: [],
        },
        revision: 1,
        profile_revision: 1,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("student_id,name,class_name,profile,revision,profile_revision,created_at,updated_at")
      .maybeSingle();
    if (error || !data) throw new ApiError(503, "student_unavailable", "新建学生档案失败");
    try {
      await context.adminDb.rpc("refresh_workspace_snapshot", {
        target_workspace: context.workspaceId,
        snapshot_reason: "students_mobile_create",
      });
    } catch {
      // best effort
    }
    return json({ ok: true, student: data, external_send: false });
  }

  if (action === "update_student_profile") {
    const studentId = text(body.student_id, 160);
    if (!studentId) throw new ApiError(400, "invalid_request", "缺少 student_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("update_student_profile_fields", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_student_id: studentId,
      p_expected_revision: expectedRevision,
      p_name: typeof body.name === "string" ? body.name : null,
      p_class_name: typeof body.class_name === "string" ? body.class_name : null,
      p_traits: Array.isArray(body.traits) ? body.traits : null,
      p_parent_notes: Array.isArray(body.parent_notes) ? body.parent_notes : null,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "学生档案已更新，请刷新后重试");
      throw new ApiError(503, "student_unavailable", "更新学生档案失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "cancel_turn") {
    const messageId = text(body.message_id, 160);
    if (!messageId) throw new ApiError(400, "invalid_request", "缺少 message_id");
    const { data: msg } = await context.adminDb
      .from("chat_messages")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .in("status", ["queued", "streaming"])
      .select("session_id,message_id,status")
      .maybeSingle();
    if (msg?.session_id) {
      await context.adminDb
        .from("chat_sessions")
        .update({ status: "idle", updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", msg.session_id);
    }
    return json({ ok: true, cancelled: Boolean(msg), message: msg || null, external_send: false });
  }

  if (action === "runtime_heartbeat") {
    const runtimeId = text(body.runtime_id, 160);
    const kind = body.kind === "desktop" || body.kind === "cloud" ? body.kind : null;
    const label = text(body.label, 120) || (kind === "desktop" ? "EduPi 桌面端" : "云端执行器");
    const status = body.status === "online" || body.status === "busy" || body.status === "offline"
      ? body.status
      : "online";
    if (!runtimeId || !kind) throw new ApiError(400, "invalid_request", "runtime 参数无效");

    const nowIso = new Date().toISOString();
    const { error } = await context.adminDb
      .from("chat_runtimes")
      .upsert(
        {
          workspace_id: context.workspaceId,
          runtime_id: runtimeId,
          kind,
          label,
          status,
          capabilities: body.capabilities && typeof body.capabilities === "object" ? body.capabilities : {},
          last_heartbeat_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,runtime_id" },
      );
    if (error) throw new ApiError(503, "chat_unavailable", "Runtime 心跳上报失败");
    return json({ ok: true, runtime_id: runtimeId, kind, status, heartbeat_at: nowIso, external_send: false });
  }

  if (action === "runtime_claim") {
    const runtimeId = text(body.runtime_id, 160);
    const kind = body.kind === "desktop" || body.kind === "cloud" ? body.kind : null;
    if (!runtimeId || !kind) throw new ApiError(400, "invalid_request", "runtime 参数无效");

    const [{ data, error }, settingsRow] = await Promise.all([
      context.adminDb.rpc("claim_mobile_chat_turn", {
        target_workspace: context.workspaceId,
        actor_id: context.user.id,
        p_runtime_id: runtimeId,
        p_runner_kind: kind,
      }),
      context.adminDb
        .from("workspace_ai_settings")
        .select("thinking_level,tool_preset")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);
    if (error) throw new ApiError(503, "chat_unavailable", "任务认领失败");
    return json({
      ...(data && typeof data === "object" ? data as Record<string, unknown> : { ok: true }),
      thinking_level: normalizeThinkingLevel(settingsRow.data?.thinking_level),
      tool_preset: settingsRow.data?.tool_preset || "full",
      external_send: false,
    });
  }

  if (action === "runtime_stream") {
    const messageId = text(body.message_id, 160);
    const runtimeId = text(body.runtime_id, 160);
    const status = body.status === "streaming" || body.status === "completed" || body.status === "error"
      ? body.status
      : null;
    const content = longText(body.content, 64_000);
    if (!messageId || !runtimeId || !status || content === null) {
      throw new ApiError(400, "invalid_request", "流式回写参数无效");
    }
    const nowIso = new Date().toISOString();
    const toolName = body.tool_name ? text(body.tool_name, 120) : null;
    const toolStatus = body.tool_status ? text(body.tool_status, 120) : null;
    const errorMessage = body.error_message ? text(body.error_message, 1000) : null;

    const { data: updated, error } = await context.adminDb
      .from("chat_messages")
      .update({
        content,
        status,
        tool_name: toolName,
        tool_status: toolStatus,
        error_message: errorMessage,
        updated_at: nowIso,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .eq("runner_id", runtimeId)
      .neq("status", "cancelled")
      .select("session_id,message_id,status")
      .maybeSingle();

    if (error) throw new ApiError(503, "chat_unavailable", "流式更新失败");
    if (updated?.session_id && (status === "completed" || status === "error")) {
      await context.adminDb
        .from("chat_sessions")
        .update({
          status: "idle",
          last_message_preview: content.trim().slice(0, 120) || undefined,
          updated_at: nowIso,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", updated.session_id);
    }
    return json({ ok: true, updated: Boolean(updated), message: updated || null, external_send: false });
  }

  if (action === "register_push_token") {
    const deviceToken = text(body.device_token, 512);
    const platform = body.platform === "ios" || body.platform === "android" ? body.platform : null;
    const tokenType = body.token_type === "expo" || body.token_type === "apns" || body.token_type === "fcm"
      ? body.token_type
      : "expo";
    if (!deviceToken || !platform) throw new ApiError(400, "invalid_request", "推送令牌参数无效");
    const nowIso = new Date().toISOString();
    const isEnabled = body.enabled !== false;
    if (isEnabled) {
      // Disable any stale bindings of this physical device_token belonging to another user/workspace (prevents cross-tenant push leaks on shared devices)
      await context.adminDb
        .from("mobile_push_tokens")
        .update({ enabled: false, updated_at: nowIso })
        .eq("device_token", deviceToken)
        .eq("enabled", true)
        .or(`workspace_id.neq.${context.workspaceId},account_id.neq.${context.user.id}`);
    }
    const { error } = await context.adminDb
      .from("mobile_push_tokens")
      .upsert(
        {
          workspace_id: context.workspaceId,
          account_id: context.user.id,
          device_token: deviceToken,
          platform,
          token_type: tokenType,
          enabled: isEnabled,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,account_id,device_token" },
      );
    if (error) throw new ApiError(503, "push_unavailable", "推送令牌保存失败");
    return json({ ok: true, registered: true, updated_at: nowIso, external_send: false });
  }

  if (action === "schedule_reminder") {
    const title = text(body.title, 200);
    const bodyText = text(body.body, 500);
    const dedupeKey = text(body.dedupe_key, 200);
    if (!title || !bodyText || !dedupeKey) throw new ApiError(400, "invalid_request", "提醒参数无效");
    const reminderId = `rem-${crypto.randomUUID()}`;
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .upsert(
        {
          workspace_id: context.workspaceId,
          reminder_id: reminderId,
          task_id: body.task_id ? text(body.task_id, 160) : null,
          session_id: body.session_id ? text(body.session_id, 160) : null,
          title,
          body: bodyText,
          due_at: body.due_at ? text(body.due_at, 64) : null,
          dedupe_key: dedupeKey,
        },
        { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
      )
      .select("*")
      .maybeSingle();
    if (error) throw new ApiError(503, "reminder_unavailable", "提醒创建失败");
    return json({ ok: true, deduplicated: !data, reminder: data || null, external_send: false });
  }

  // ============================================================================
  // Smart Calendar Import, AI Deep Interpretation & 3-Layer Cross-Time Dedup/Merge
  // ============================================================================
  if (action === "parse_calendar_import") {
    const rawTextInput = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 32_000) : "";
    const imageDataUrl = typeof body.image_data_url === "string" && body.image_data_url.startsWith("data:image/")
      ? body.image_data_url
      : null;
    const fileBase64 = typeof body.file_base64 === "string" ? body.file_base64 : "";
    const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0, 160) : "";
    const sourceTag = text(body.source_tag, 60) || (fileName ? fileName.replace(/\.[^.]+$/, "").slice(0, 32) : "行事历导入");
    const semesterStartDate = typeof body.semester_start_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(body.semester_start_date.trim())
      ? body.semester_start_date.trim()
      : null;
    const teacherRoleHint = typeof body.teacher_role_hint === "string" && body.teacher_role_hint.trim()
      ? body.teacher_role_hint.trim().slice(0, 300)
      : "中学/小学任课教师与班主任";

    let extractedFileText = "";
    if (fileBase64 && fileName) {
      extractedFileText = await extractTextFromOfficeBase64(fileBase64, fileName);
    }
    const combinedText = [rawTextInput, extractedFileText].filter(Boolean).join("\n\n").trim();
    if (!combinedText && !imageDataUrl) {
      throw new ApiError(400, "invalid_request", "请粘贴行事历文本、上传照片截图，或选择 Word/Excel/ICS/TXT 文件（扫描版 PDF 请截图后用拍照/选图导入）");
    }

    const [cloudCfg, existingRes] = await Promise.all([
      resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email),
      context.adminDb
        .from("education_inputs")
        .select("input_id,payload")
        .eq("workspace_id", context.workspaceId)
        .eq("input_kind", "calendar")
        .is("deleted_at", null)
        .limit(400),
    ]);
    if (!cloudCfg) {
      throw new ApiError(503, "llm_not_configured", "尚未配置云端解析模型，请先配置模型");
    }

    const allowServerVision = cloudCfg.source === "server_default";
    const qwenApiKey = allowServerVision ? (Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "") : "";
    const qwenBaseUrl = Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1";
    const bj = getBeijingNowParts();

    const parsed = await extractCalendarEventsWithAi({
      rawText: combinedText || null,
      imageDataUrl,
      semesterStartDate,
      sourceTag,
      teacherRoleHint,
      todayIso: bj.isoDate,
      llmConfig: {
        baseUrl: cloudCfg.baseUrl,
        apiKey: cloudCfg.apiKey,
        modelId: cloudCfg.modelId,
        fallbackModelId: cloudCfg.fallbackModelId,
      },
      qwenVisionConfig: allowServerVision && qwenApiKey
        ? { baseUrl: qwenBaseUrl, apiKey: qwenApiKey, modelId: "qwen3.8-max" }
        : null,
    });

    const existingRecords = (Array.isArray(existingRes.data) ? existingRes.data : []).map((r) => ({
      input_id: String(r.input_id),
      payload: (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>,
    }));
    const diff = diffMergeCalendarEvents(parsed.events, existingRecords);

    return json({
      ok: true,
      source_tag: sourceTag,
      detected_semester_start: parsed.detected_semester_start,
      ai_summary: parsed.ai_summary,
      model_used: parsed.model_used,
      diff,
      external_send: false,
    });
  }

  if (action === "commit_calendar_import") {
    const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const autoCreateDeliverableTasks = body.auto_create_tasks !== false;
    const triggerPreDelivery = body.trigger_pre_delivery !== false;
    if (rawItems.length === 0) {
      throw new ApiError(400, "invalid_request", "没有可写入的行事历事项");
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let createdTasks = 0;
    const nowIso = new Date().toISOString();
    const touchedIds: string[] = [];

    for (const raw of rawItems.slice(0, 120)) {
      const act = String(raw.action || "");
      if (raw.selected === false || act === "skip_duplicate") {
        skipped += 1;
        continue;
      }
      const merged = raw.merged_payload && typeof raw.merged_payload === "object"
        ? (raw.merged_payload as Record<string, unknown>)
        : null;
      if (!merged || !merged.name || !merged.date) {
        skipped += 1;
        continue;
      }

      if (act === "update_existing" && typeof raw.matched_input_id === "string" && raw.matched_input_id.trim()) {
        const inputId = raw.matched_input_id.trim();
        const { error } = await context.adminDb
          .from("education_inputs")
          .update({
            payload: { ...merged, id: inputId },
            updated_at: nowIso,
          })
          .eq("workspace_id", context.workspaceId)
          .eq("input_id", inputId);
        if (!error) {
          updated += 1;
          touchedIds.push(inputId);
        }
      } else {
        const inputId = `cal-imp-${crypto.randomUUID().slice(0, 10)}`;
        const { error } = await context.adminDb.from("education_inputs").insert({
          workspace_id: context.workspaceId,
          input_id: inputId,
          input_kind: "calendar",
          revision: 1,
          payload: { ...merged, id: inputId },
          request_id: `req-${inputId}`,
          external_send: false,
        });
        if (!error) {
          created += 1;
          touchedIds.push(inputId);
        }
      }

      // Auto-create linked advance-delivery task for deliverable deadlines (deduped by title + due_date)
      if (autoCreateDeliverableTasks && merged.is_deliverable === true) {
        const taskTitle = `【提前交付】${String(merged.name).slice(0, 80)}`;
        const dueDate = String(merged.date).slice(0, 10);
        const { data: existingTask } = await context.adminDb
          .from("tasks")
          .select("task_id")
          .eq("workspace_id", context.workspaceId)
          .eq("due_date", dueDate)
          .eq("title", taskTitle)
          .is("deleted_at", null)
          .maybeSingle();

        if (!existingTask) {
          const leadDays = Number(merged.lead_time_days || 3);
          const hint = typeof merged.deliverable_artifact_hint === "string" ? merged.deliverable_artifact_hint : "";
          const taskId = `task-cal-${crypto.randomUUID().slice(0, 10)}`;
          const noteLines = [
            `来源：${String(merged.source_tag || "行事历导入")} · 建议提前 ${leadDays} 天交付`,
            hint ? `L4 自动预产初稿：${hint}` : "",
            typeof merged.notes === "string" && merged.notes ? `要求：${merged.notes}` : "",
          ].filter(Boolean);
          const { error: tErr } = await context.adminDb.from("tasks").insert({
            workspace_id: context.workspaceId,
            task_id: taskId,
            title: taskTitle,
            stage: "todo",
            due_date: dueDate,
            note: noteLines.join("\n").slice(0, 800),
            revision: 1,
            external_send: false,
            updated_at: nowIso,
          });
          if (!tErr) createdTasks += 1;
        }
      }
    }

    try {
      await context.adminDb.rpc("refresh_workspace_snapshot", {
        target_workspace: context.workspaceId,
      });
    } catch {
      // non-fatal
    }

    if (triggerPreDelivery && (created > 0 || updated > 0)) {
      scheduleBackground(
        runL4ProactiveScanForWorkspace(context.adminDb, context.workspaceId, {
          generatePrepDraft: true,
          sendPush: false,
          forceEvaluate: true,
        }).then(() => undefined).catch(() => undefined),
      );
    }

    return json({
      ok: true,
      created,
      updated,
      skipped,
      created_tasks: createdTasks,
      touched_ids: touchedIds,
      pre_delivery_triggered: triggerPreDelivery && (created > 0 || updated > 0),
      external_send: false,
    });
  }

  // ============================================================================
  // OpenMausBot-Style Voice Call & Alibaba Cloud Qwen Audio (TTS + ASR + Realtime)
  // ============================================================================
  if (action === "voice_config") {
    const qcfg = resolveQwenVoiceConfig();
    return json({
      ok: true,
      configured: Boolean(qcfg),
      tts_model: qcfg?.ttsModel || null,
      realtime_model: qcfg?.realtimeModel || null,
      default_voice: qcfg?.ttsVoice || "longanqian",
      voices: QWEN_VOICES.map((v) => ({ id: v.id, label: v.label, desc: v.desc })),
      external_send: false,
    });
  }

  if (action === "voice_tts") {
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      requestedKind: body.provider === "qwen" ? "qwen" : "openai",
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    const rawText = longText(body.text, 4_000)?.trim() || "";
    if (!rawText) throw new ApiError(400, "invalid_request", "缺少朗读文本");
    const voice = typeof body.voice === "string" ? body.voice.trim() : undefined;
    const rate = typeof body.rate === "number" ? body.rate : undefined;
    const skipRewrite = body.skip_rewrite === true;
    const preferQwen = body.provider === "qwen" || (authz.using_custom_key && authz.effective_kind === "qwen");
    const canTryOpenAi =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "openai" && Boolean(authz.custom_api_key));
    try {
      if (!preferQwen && canTryOpenAi) {
        try {
          const fast = await synthesizeWithOpenAiFast(rawText, {
            voice,
            skipRewrite,
            apiKeyOverride: authz.using_custom_key && authz.effective_kind === "openai" ? authz.custom_api_key : null,
            allowServerFallback: authz.allow_server_fallback,
          });
          if (fast) {
            return json({ ok: true, ...fast, external_send: false });
          }
        } catch (oaiErr) {
          if (!qcfg) throw oaiErr;
          // Fall back cleanly to Alibaba Cloud Qwen TTS only when authorized (own Qwen key or server trial/owner)
        }
      }
      if (!qcfg) {
        throw new ApiError(
          authz.using_custom_key ? 402 : 503,
          authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
          authz.using_custom_key ? "请检查您的语音 API Key 或补填阿里云通义语音 Key" : "尚未配置云端语音合成服务",
        );
      }
      const result = await synthesizeQwenTtsMp3(qcfg, rawText, {
        voice,
        rate,
        skipRewrite,
      });
      return json({ ok: true, ...result, external_send: false });
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(502, "voice_tts_failed", err instanceof Error ? err.message : "语音合成失败");
    }
  }

  if (action === "voice_asr") {
    const audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64 : "";
    if (!audioBase64 || audioBase64.length < 100) {
      throw new ApiError(400, "invalid_request", "录音内容为空");
    }
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    const canTryOpenAi =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "openai" && Boolean(authz.custom_api_key));
    const canTryQwen =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "qwen" && Boolean(authz.custom_api_key));
    try {
      if (canTryOpenAi && !(authz.using_custom_key && authz.effective_kind === "qwen")) {
        try {
          const fast = await transcribeWithOpenAiFast(
            audioBase64,
            authz.using_custom_key && authz.effective_kind === "openai" ? authz.custom_api_key : null,
            { allowServerFallback: authz.allow_server_fallback },
          );
          if (fast) {
            return json({
              ok: true,
              transcript: fast.transcript,
              model: fast.model,
              audio_stats: fast.audio_stats,
              external_send: false,
            });
          }
        } catch (oaiErr) {
          if (!canTryQwen) throw oaiErr;
          // Fall back cleanly to Alibaba Cloud Qwen HTTP ASR only when authorized
        }
      }
      if (canTryQwen) {
        // Reliable HTTP ASR fallback (qwen3-asr-flash, supports WAV/M4A & CN_VOICE_PROXY_URL)
        try {
          const httpAsr = await transcribeCompressedWithQwenHttp(
            audioBase64,
            authz.using_custom_key && authz.effective_kind === "qwen" ? authz.custom_api_key : null,
            { allowServerFallback: authz.allow_server_fallback },
          );
          if (httpAsr && httpAsr.transcript) {
            return json({
              ok: true,
              transcript: httpAsr.transcript,
              model: httpAsr.model,
              external_send: false,
            });
          }
        } catch {
          // Fall back to Qwen Realtime WebSocket ASR
        }
      }
      if (!qcfg) {
        throw new ApiError(
          authz.using_custom_key ? 402 : 503,
          authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
          authz.using_custom_key ? "语音识别失败，请检查您填写的语音 API Key" : "尚未配置云端语音识别服务",
        );
      }
      const result = await runQwenRealtimeAudio(qcfg, {
        mode: "asr_only",
        audioBase64,
      });
      return json({
        ok: true,
        transcript: result.user_transcript,
        model: result.model,
        ...(result.audio_stats ? { audio_stats: result.audio_stats } : {}),
        external_send: false,
      });
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(502, "voice_asr_failed", err instanceof Error ? err.message : "语音识别失败");
    }
  }

  if (action === "voice_realtime_turn") {
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      requestedKind: "qwen",
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    if (!qcfg) {
      throw new ApiError(
        authz.using_custom_key ? 402 : 503,
        authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
        authz.using_custom_key ? "阿里云实时语音需在「模型与密钥」中填写阿里云通义 API Key" : "尚未配置阿里云实时语音模型",
      );
    }
    const audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64 : null;
    const textInput = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : null;
    const voice = typeof body.voice === "string" ? body.voice.trim() : undefined;
    const sessionId = typeof body.session_id === "string" && body.session_id.trim() ? body.session_id.trim() : null;
    const history = Array.isArray(body.history)
      ? (body.history as Array<{ role?: string; text?: string }>)
          .filter((h) => h && typeof h.text === "string" && h.text.trim())
          .map((h) => ({
            role: (h.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
            text: String(h.text).trim(),
          }))
      : [];

    // Pull compact live teacher briefing so Realtime mode knows today's real context
    const bj = getBeijingNowParts();
    const [tasksRes, inputsRes] = await Promise.all([
      context.adminDb
        .from("tasks")
        .select("title,due_date,stage")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .neq("stage", "done")
        .order("due_date", { ascending: true })
        .limit(5),
      context.adminDb
        .from("education_inputs")
        .select("input_kind,payload")
        .eq("workspace_id", context.workspaceId)
        .in("input_kind", ["timetable", "calendar"])
        .is("deleted_at", null)
        .limit(40),
    ]);
    const todaySlots = (Array.isArray(inputsRes.data) ? inputsRes.data : [])
      .filter((i) => i.input_kind === "timetable" && Number((i.payload as Record<string, unknown>)?.day_of_week) === bj.weekday)
      .map((i) => {
        const p = (i.payload || {}) as Record<string, unknown>;
        return `第${p.period}节 ${p.subject || ""}${p.class_name ? `(${p.class_name})` : ""}`;
      });
    const upcomingCals = (Array.isArray(inputsRes.data) ? inputsRes.data : [])
      .filter((i) => i.input_kind === "calendar" && String((i.payload as Record<string, unknown>)?.date || "") >= bj.isoDate)
      .sort((a, b) => String((a.payload as Record<string, unknown>)?.date || "").localeCompare(String((b.payload as Record<string, unknown>)?.date || "")))
      .slice(0, 4)
      .map((i) => {
        const p = (i.payload || {}) as Record<string, unknown>;
        return `${String(p.date || "").slice(5)} ${String(p.name || "")}`;
      });
    const openTasks = (Array.isArray(tasksRes.data) ? tasksRes.data : []).map(
      (t) => `${String(t.title || "")}${t.due_date ? `(截止${String(t.due_date).slice(5)})` : ""}`,
    );

    const instructions = [
      `你是 EduPi 教师随身语音搭档「小派」。当前北京时间 ${bj.isoDate} 周${bj.weekday} ${String(bj.hour).padStart(2, "0")}:${String(bj.minute).padStart(2, "0")}。`,
      `【今日课表】${todaySlots.join("、") || "今日暂无登记课节"}`,
      `【近期校历】${upcomingCals.join("；") || "暂无"}`,
      `【进行中任务】${openTasks.join("；") || "暂无"}`,
      `说话原则：像熟同事打电话，先给答案再说 1 句行动，严格控制在 15–45 字，绝不寒暄客套、绝不念 Markdown 符号或技术词；需要写档案/发通知时提醒转深度通话处理。`,
    ].join("\n");

    let result;
    try {
      result = await runQwenRealtimeAudio(qcfg, {
        mode: "speech_to_speech",
        audioBase64,
        textInput,
        voice,
        instructions,
        history,
      });
    } catch (err) {
      throw new ApiError(
        502,
        "voice_realtime_failed",
        err instanceof Error ? err.message : "实时语音响应失败",
      );
    }

    // Persist voice conversation turn into active chat session if provided
    if (sessionId && (result.user_transcript || result.assistant_text)) {
      const nowIso = new Date().toISOString();
      const rows = [];
      if (result.user_transcript) {
        rows.push({
          workspace_id: context.workspaceId,
          session_id: sessionId,
          message_id: `voice-u-${crypto.randomUUID().slice(0, 12)}`,
          role: "user",
          content: `📞 ${result.user_transcript}`,
          status: "completed",
          runner_kind: "cloud",
          runner_id: "qwen-realtime",
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
      if (result.assistant_text) {
        rows.push({
          workspace_id: context.workspaceId,
          session_id: sessionId,
          message_id: `voice-a-${crypto.randomUUID().slice(0, 12)}`,
          role: "assistant",
          content: result.assistant_text,
          status: "completed",
          runner_kind: "cloud",
          runner_id: "qwen-realtime",
          created_at: new Date(Date.now() + 5).toISOString(),
          updated_at: new Date(Date.now() + 5).toISOString(),
        });
      }
      if (rows.length > 0) {
        await context.adminDb.from("chat_messages").insert(rows);
        await context.adminDb
          .from("chat_sessions")
          .update({
            last_message_preview: (result.assistant_text || result.user_transcript).slice(0, 120),
            updated_at: nowIso,
          })
          .eq("workspace_id", context.workspaceId)
          .eq("session_id", sessionId);
      }
    }

    return json({ ok: true, ...result, external_send: false });
  }

  if (action === "parse_attachment") {
    const fileName = text(body.file_name, 180) || "document";
    const contentBase64 = typeof body.content_base64 === "string" ? body.content_base64.trim() : "";
    if (!contentBase64 || contentBase64.length > 16 * 1024 * 1024) {
      throw new ApiError(400, "invalid_request", "附件内容为空或超过 12MB 限制");
    }
    const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
    const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const resp = await fetch(`${studioBase}/parse/document`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EduPi-Service-Key": svcKey,
      },
      body: JSON.stringify({
        workspace_id: context.workspaceId,
        file_name: fileName,
        content_base64: contentBase64,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const parsed = await resp.json().catch(() => ({ ok: false, error: "文档解析服务响应异常" }));
    if (!resp.ok || parsed.ok === false) {
      throw new ApiError(502, "parse_failed", String(parsed.error || "文档解析失败"));
    }
    return json({ ...parsed, external_send: false });
  }

  if (action === "sign_material_file") {
    const storagePath = text(body.storage_path, 400);
    if (!storagePath || !isSafeWorkspaceStorageKey(context.workspaceId, storagePath)) {
      throw new ApiError(400, "invalid_request", "无效的文件存储路径");
    }
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signedUrl = await createWorkspaceScopedSignedUrl({
      adminClient: context.adminClient,
      workspaceId: context.workspaceId,
      storagePath,
      expiresInSeconds: 60 * 60 * 24,
      publicBase,
    });
    if (!signedUrl) {
      throw new ApiError(503, "storage_unavailable", "文件下载链接签发失败");
    }
    return json({ ok: true, signed_url: signedUrl, storage_path: storagePath, external_send: false });
  }

  if (action === "question_bank_start_oauth") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器（仅支持 jyeoo / 21cnjy）");
    }
    try {
      const flow = await startQuestionBankOAuthCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        provider: body.provider,
      });
      return json({ ok: true, ...flow, external_send: false });
    } catch (err) {
      throw new ApiError(
        502,
        "question_bank_oauth_start_failed",
        err instanceof Error ? err.message : "发起题库 OAuth 授权失败",
      );
    }
  }

  if (action === "question_bank_exchange_oauth") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器");
    }
    const code = typeof body.code === "string" ? body.code.trim().slice(0, 2000) : "";
    const state = typeof body.state === "string" ? body.state.trim().slice(0, 400) : "";
    if (!code || !state) {
      throw new ApiError(400, "invalid_oauth_callback", "缺少授权码或状态参数");
    }
    try {
      const result = await exchangeQuestionBankOAuthCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        provider: body.provider,
        code,
        state,
      });
      return json({
        ok: true,
        providers: result.providers,
        tool_count: result.toolCount,
        external_send: false,
      });
    } catch (err) {
      throw new ApiError(
        400,
        "question_bank_oauth_exchange_failed",
        err instanceof Error ? err.message : "换取题库授权凭证失败",
      );
    }
  }

  if (action === "question_bank_save_api_key") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器");
    }
    const apiKey = typeof body.api_key === "string" ? body.api_key.trim().slice(0, 1000) : "";
    if (!apiKey) {
      throw new ApiError(400, "invalid_api_key", "请先提供 21世纪教育 MCP 密钥");
    }
    try {
      const result = await saveQuestionBankApiKeyCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        provider: body.provider,
        apiKey,
      });
      return json({
        ok: true,
        providers: result.providers,
        tool_count: result.toolCount,
        external_send: false,
      });
    } catch (err) {
      throw new ApiError(
        400,
        "question_bank_api_key_failed",
        err instanceof Error ? err.message : "校验 21世纪教育密钥失败",
      );
    }
  }

  if (action === "question_bank_save_client_credentials") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器");
    }
    const authMode = body.auth_mode === "api_key" ? "api_key" : "oauth";
    try {
      const result = await saveQuestionBankClientCredentialsCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        provider: body.provider,
        authMode,
        clientId: typeof body.client_id === "string" ? body.client_id.trim().slice(0, 300) : undefined,
        redirectUri: typeof body.redirect_uri === "string" ? body.redirect_uri.trim().slice(0, 300) : undefined,
        tokenEndpoint: typeof body.token_endpoint === "string" ? body.token_endpoint.trim().slice(0, 400) : undefined,
        accessToken: typeof body.access_token === "string" ? body.access_token.trim().slice(0, 4000) : undefined,
        refreshToken: typeof body.refresh_token === "string" ? body.refresh_token.trim().slice(0, 4000) : undefined,
        expiresAt: typeof body.expires_at === "string" ? body.expires_at.trim().slice(0, 80) : null,
        scope: typeof body.scope === "string" ? body.scope.trim().slice(0, 400) : null,
        apiKey: typeof body.api_key === "string" ? body.api_key.trim().slice(0, 1000) : undefined,
        tools: Array.isArray(body.tools) ? body.tools : undefined,
      });
      return json({
        ok: true,
        providers: result.providers,
        tool_count: result.toolCount,
        external_send: false,
      });
    } catch (err) {
      throw new ApiError(
        400,
        "question_bank_save_client_failed",
        err instanceof Error ? err.message : "保存题库凭证失败",
      );
    }
  }

  if (action === "question_bank_test") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器");
    }
    try {
      const result = await testAndListQuestionBankToolsCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        provider: body.provider,
        actorId: context.user.id,
      });
      return json({
        ok: true,
        providers: result.providers,
        tool_count: result.tools.length,
        external_send: false,
      });
    } catch (err) {
      throw new ApiError(
        400,
        "question_bank_test_failed",
        err instanceof Error ? err.message : "题库连接测试失败",
      );
    }
  }

  if (action === "device_mcp_claim") {
    const runtimeId = text(body.runtime_id, 120) || "mobile-device";
    return json(
      await claimDeviceMcpCallCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        runtimeId,
      }),
    );
  }

  if (action === "device_mcp_complete") {
    const reqIdMcp = text(body.request_id, 120);
    if (!reqIdMcp) throw new ApiError(400, "invalid_request", "缺少 request_id");
    const respObj = body.response_json && typeof body.response_json === "object" && !Array.isArray(body.response_json)
      ? (body.response_json as Record<string, unknown>)
      : undefined;
    const refreshedOAuth =
      body.refreshed_oauth && typeof body.refreshed_oauth === "object" && !Array.isArray(body.refreshed_oauth)
        ? (body.refreshed_oauth as {
            access_token?: string;
            refresh_token?: string;
            expires_at?: string | null;
            scope?: string | null;
          })
        : null;
    return json(
      await completeDeviceMcpCallCloud({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        requestId: reqIdMcp,
        ok: body.ok !== false,
        responseJson: respObj,
        errorMessage: text(body.error_message, 600) || undefined,
        refreshedOAuth,
      }),
    );
  }

  if (action === "question_bank_disconnect") {
    if (!isQuestionBankProvider(body.provider)) {
      throw new ApiError(400, "invalid_provider", "未知的题库连接器");
    }
    const result = await disconnectQuestionBankCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      actorId: context.user.id,
      provider: body.provider,
    });
    return json({ ok: true, providers: result.providers, external_send: false });
  }

  if (action === "zhixue_save_session") {
    const rawToken = typeof body.token === "string" ? body.token.trim().slice(0, 4000) : "";
    const rawCookie = typeof body.cookie_header === "string" ? body.cookie_header.trim().slice(0, 12_000) : "";
    if (!rawToken && !rawCookie) {
      throw new ApiError(400, "invalid_request", "缺少智学网登录令牌或会话 Cookie");
    }
    const verifyFlag = body.verify !== false;
    let verifiedToken = rawToken;
    let schoolId = text(body.school_id, 160) || "";
    let schoolName: string | null = null;
    let teacherName: string | null = null;
    const lastStatus = "ok";
    const lastError: string | null = null;

    if (verifyFlag) {
      const check = await verifyZhixueCredentialsHttp({ token: rawToken, cookieHeader: rawCookie });
      if (!check.ok) {
        throw new ApiError(401, "zhixue_auth_failed", check.error || "智学网登录态校验失败，请确认已完成登录后重试。");
      }
      verifiedToken = check.token || rawToken;
      if (check.schoolId && !schoolId) schoolId = check.schoolId;
      schoolName = check.schoolName;
      teacherName = check.teacherName;
    }

    const { data: existing } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle();
    const prevCreds = await decryptCredentialRecord(
      (existing?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
      ? existing.meta_json
      : {}) as Record<string, unknown>;
    const nowIso = new Date().toISOString();

    let discoveredClasses: Array<{ classId: string; className: string; gradeCode?: string | null }> = [];
    let availableMonths: string[] = [];
    let probedGradeCode = "";
    if (verifiedToken) {
      try {
        const probed = await probeZhixueClassesHttp({
          token: verifiedToken,
          cookieHeader: rawCookie,
          schoolId,
          subjectCode: text(body.subject_code, 16) || "02",
          phaseCode: text(body.phase_code, 16) || "04",
        });
        discoveredClasses = probed.discoveredClasses;
        availableMonths = probed.availableMonths;
        if (probed.schoolId && !schoolId) schoolId = probed.schoolId;
        if (probed.gradeCode) probedGradeCode = probed.gradeCode;
      } catch {
        // Non-fatal: login still succeeds even if initial class probe fails
      }
    }

    const nextCreds: ZhixueStoredCredentials = {
      ...prevCreds,
      ...(verifiedToken ? { token: verifiedToken } : {}),
      ...(rawCookie ? { cookieHeader: rawCookie } : {}),
      ...(text(body.class_name, 120) ? { className: text(body.class_name, 120)! } : {}),
      ...(text(body.class_id, 160) ? { classId: text(body.class_id, 160)! } : {}),
      ...(schoolId ? { schoolId } : {}),
      ...(text(body.subject_code, 16) ? { subjectCode: text(body.subject_code, 16)! } : {}),
      ...(text(body.phase_code, 16) ? { phaseCode: text(body.phase_code, 16)! } : {}),
      ...(text(body.grade_code, 16) || probedGradeCode ? { gradeCode: text(body.grade_code, 16) || probedGradeCode } : {}),
    };
    const nextMeta = {
      ...prevMeta,
      ...(teacherName ? { teacher_name: teacherName } : {}),
      ...(schoolName ? { school_name: schoolName } : {}),
      ...(discoveredClasses.length > 0 ? { available_classes: discoveredClasses } : {}),
      ...(availableMonths.length > 0 ? { available_months: availableMonths } : {}),
      summary: teacherName ? `已直连 · ${teacherName}${schoolName ? `（${schoolName}）` : ""}` : "智学网云端会话已就绪",
    };

    const { error } = await context.adminDb.from("workspace_connectors").upsert(
      {
        workspace_id: context.workspaceId,
        connector_id: "zhixue",
        display_name: "智学网学情直连",
        category: "campus",
        enabled: true,
        credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
        meta_json: nextMeta,
        last_status: lastStatus,
        last_error: lastError,
        last_tested_at: nowIso,
        updated_by: context.user.id,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,connector_id" },
    );
    if (error) throw new ApiError(503, "zhixue_save_failed", "保存智学网连接失败");
    await autoClearZhixueReauthSignalsCloud(context.adminDb, context.workspaceId, nowIso).catch(() => 0);
    return json({
      ok: true,
      connected: true,
      teacher_name: teacherName,
      school_name: schoolName,
      school_id: schoolId || null,
      available_classes: discoveredClasses,
      available_months: availableMonths,
      external_send: false,
    });
  }

  if (action === "zhixue_save_config") {
    const { data: existing } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json,last_status")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle();
    const prevCreds = await decryptCredentialRecord(
      (existing?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    const nowIso = new Date().toISOString();
    const nextClassName = typeof body.class_name === "string"
      ? body.class_name.trim().slice(0, 120)
      : (prevCreds.className ?? "");
    const classNameChanged = nextClassName !== (prevCreds.className ?? "");
    const nextClassId = typeof body.class_id === "string"
      ? body.class_id.trim().slice(0, 160)
      : classNameChanged
        ? ""
        : (prevCreds.classId ?? "");
    const nextCreds: ZhixueStoredCredentials = {
      ...prevCreds,
      className: nextClassName,
      subjectCode: text(body.subject_code, 16) ?? prevCreds.subjectCode ?? "02",
      phaseCode: text(body.phase_code, 16) ?? prevCreds.phaseCode ?? "04",
      gradeCode: typeof body.grade_code === "string" ? body.grade_code.trim().slice(0, 16) : prevCreds.gradeCode ?? "",
      classId: nextClassId,
      schoolId: typeof body.school_id === "string" && body.school_id.trim()
        ? body.school_id.trim().slice(0, 160)
        : prevCreds.schoolId ?? "",
    };
    const { error } = await context.adminDb.from("workspace_connectors").upsert(
      {
        workspace_id: context.workspaceId,
        connector_id: "zhixue",
        display_name: "智学网学情直连",
        category: "campus",
        enabled: true,
        credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
        meta_json: existing?.meta_json || {},
        last_status: existing?.last_status || "saved",
        updated_by: context.user.id,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,connector_id" },
    );
    if (error) throw new ApiError(503, "zhixue_config_failed", "保存智学网配置失败");
    return json({ ok: true, config: {
      class_name: nextCreds.className || "",
      subject_code: nextCreds.subjectCode || "02",
      phase_code: nextCreds.phaseCode || "04",
      grade_code: nextCreds.gradeCode || "",
      school_id: nextCreds.schoolId || "",
      class_id: nextCreds.classId || "",
    }, external_send: false });
  }

  if (action === "zhixue_sync") {
    const bjMonth = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);
    const month = text(body.month, 16) || bjMonth;
    const { data: conn } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle();
    const creds = await decryptCredentialRecord(
      (conn?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    if (!conn || (!creds.token && !creds.cookieHeader)) {
      throw new ApiError(400, "zhixue_needs_login", "尚未授权智学网，请先在页面内登录一次智学网。");
    }
    try {
      const synced = await syncZhixueMonthFromCloud({
        creds,
        month,
        className: typeof body.class_name === "string" ? body.class_name.trim().slice(0, 120) : undefined,
        subjectCode: text(body.subject_code, 16) || undefined,
        phaseCode: text(body.phase_code, 16) || undefined,
        gradeCode: text(body.grade_code, 16) || undefined,
        schoolId: text(body.school_id, 160) || undefined,
        classId: text(body.class_id, 160) || undefined,
      });
      const nowIso = new Date().toISOString();
      const hasReports = synced.snapshot.reports.length > 0;
      const saved: ZhixueSnapshotRow = hasReports
        ? await upsertZhixueSnapshotToDb(context.adminDb, context.workspaceId, synced.snapshot)
        : {
          id: "empty-preview",
          snapshot_key: buildZhixueSnapshotKey(
            synced.snapshot.config.className,
            synced.snapshot.config.subjectCode,
            synced.snapshot.month,
          ),
          source: synced.snapshot.source,
          class_name: synced.snapshot.config.className,
          class_id: synced.snapshot.config.classId || null,
          school_id: synced.snapshot.config.schoolId || null,
          subject_code: synced.snapshot.config.subjectCode || "02",
          subject_name: getZhixueSubjectName(synced.snapshot.config.subjectCode),
          phase_code: synced.snapshot.config.phaseCode || "04",
          grade_code: synced.snapshot.config.gradeCode || null,
          month: synced.snapshot.month,
          completeness: "empty",
          reports_count: 0,
          students_count: 0,
          avg_score_rate: null,
          reports_json: [],
          students_json: [],
          weak_points_json: [],
          synced_at: nowIso,
          updated_at: nowIso,
        };
      const emptyHint = !hasReports && synced.availableMonths.length > 0
        ? `（该班有作业的月份：${synced.availableMonths.slice(0, 4).join("、")}）`
        : "";
      await context.adminDb
        .from("workspace_connectors")
        .update({
          credentials_json: await encryptCredentialRecord(
            {
              ...creds,
              token: synced.refreshedToken,
              schoolId: synced.schoolId || creds.schoolId,
              gradeCode: synced.gradeCode || creds.gradeCode,
              className: saved.class_name,
              classId: saved.class_id || creds.classId,
              subjectCode: saved.subject_code,
              phaseCode: saved.phase_code,
            },
            "credentials",
          ),
          meta_json: {
            ...(conn.meta_json && typeof conn.meta_json === "object" ? conn.meta_json : {}),
            available_classes: synced.discoveredClasses,
            available_months: synced.availableMonths,
            last_sync_summary: `${saved.class_name} ${saved.month}：${saved.reports_count} 份作业，${saved.students_count} 名学生${emptyHint}`,
          },
          last_status: "ok",
          last_error: null,
          last_tested_at: nowIso,
          updated_at: nowIso,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", "zhixue");
      let autoChains = { createdCount: 0, totalChains: 0, latestTitle: null as string | null };
      try {
        autoChains = await syncZhixueHomeworkChainsForWorkspace(context.adminDb, context.workspaceId, {
          maxReports: 3,
          sendPush: true,
        });
      } catch {
        // non-fatal
      }
      return json({
        ok: true,
        snapshot: buildZhixueClassAnalytics(saved),
        available_classes: synced.discoveredClasses,
        available_months: synced.availableMonths,
        l4_chains_created: autoChains.createdCount,
        ...(emptyHint ? { notice: `${saved.class_name} ${saved.month} 暂无已发布作业${emptyHint}` } : {}),
        external_send: false,
      });
    } catch (err) {
      if (err instanceof ZhixueClassMismatchError) {
        const nowIso = new Date().toISOString();
        await context.adminDb
          .from("workspace_connectors")
          .update({
            credentials_json: await encryptCredentialRecord(
              {
                ...creds,
                token: err.refreshedToken || creds.token,
                schoolId: err.schoolId || creds.schoolId,
              },
              "credentials",
            ),
            meta_json: {
              ...(conn.meta_json && typeof conn.meta_json === "object" ? conn.meta_json : {}),
              available_classes: err.discoveredClasses,
              available_months: err.availableMonths,
            },
            last_status: "ok",
            last_error: err.message.slice(0, 260),
            last_tested_at: nowIso,
            updated_at: nowIso,
          })
          .eq("workspace_id", context.workspaceId)
          .eq("connector_id", "zhixue");
        throw new ApiError(422, "zhixue_class_not_found", err.message);
      }
      const rawMsg = err instanceof Error ? err.message : "智学网同步失败";
      const isNeedsLogin = rawMsg.startsWith("NEEDS_LOGIN:");
      const cleanMsg = rawMsg.replace(/^NEEDS_LOGIN:/u, "");
      await context.adminDb
        .from("workspace_connectors")
        .update({
          last_status: isNeedsLogin ? "needs_login" : "error",
          last_error: cleanMsg.slice(0, 260),
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", "zhixue");
      throw new ApiError(isNeedsLogin ? 401 : 502, isNeedsLogin ? "zhixue_needs_login" : "zhixue_sync_failed", cleanMsg);
    }
  }

  if (action === "zhixue_monthly_report") {
    const res = await generateZhixueMonthlyReportPack({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      month: text(body.month, 16) || undefined,
      className: text(body.class_name, 120) || undefined,
      includeStudentPack: body.include_student_pack !== false,
    });
    if (!res.ok) {
      throw new ApiError(502, "zhixue_report_failed", String(res.error || "生成智学网月度学情报告失败"));
    }
    return json({ ...res, external_send: false });
  }

  if (action === "classroom_profile_feedback") {
    const rawOp = text(body.op, 24);
    const op = rawOp === "adopt" || rawOp === "dismiss" || rawOp === "remove" ? rawOp : null;
    const dimensionKey = text(body.dimension_key, 48);
    if (!op || !dimensionKey) {
      throw new ApiError(400, "invalid_request", "缺少 op 或 dimension_key 参数");
    }
    const profile = await applyClassroomProfileFeedback({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      op,
      dimensionKey,
      label: text(body.label, 36) || undefined,
      reason: text(body.reason, 120) || undefined,
    });
    return json({ ok: true, profile, external_send: false });
  }

  if (action === "zhixue_upload_snapshot") {
    const rawSnap = body.snapshot && typeof body.snapshot === "object"
      ? (body.snapshot as Record<string, unknown>)
      : null;
    if (!rawSnap) {
      throw new ApiError(400, "invalid_request", "缺少智学网快照数据 snapshot");
    }
    const source = body.source === "manual" ? "manual" : "desktop";
    let normalized;
    try {
      normalized = normalizeExternalZhixueSnapshot(rawSnap, source);
    } catch (err) {
      throw new ApiError(400, "invalid_snapshot", err instanceof Error ? err.message : "智学网快照格式无效");
    }
    const saved = await upsertZhixueSnapshotToDb(context.adminDb, context.workspaceId, normalized);
    const nowIso = new Date().toISOString();
    const { data: existing } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json,last_status")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle();
    const prevCreds = await decryptCredentialRecord(
      (existing?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
      ? existing.meta_json
      : {}) as Record<string, unknown>;
    const desktopToken = typeof body.session_token === "string" && body.session_token.trim().length > 20
      ? body.session_token.trim()
      : undefined;
    const desktopCookies = typeof body.cookie_header === "string" && body.cookie_header.trim()
      ? body.cookie_header.trim().slice(0, 12_000)
      : undefined;
    await context.adminDb.from("workspace_connectors").upsert(
      {
        workspace_id: context.workspaceId,
        connector_id: "zhixue",
        display_name: "智学网学情直连",
        category: "campus",
        enabled: true,
        credentials_json: await encryptCredentialRecord(
          {
            ...prevCreds,
            ...(desktopToken ? { token: desktopToken } : {}),
            ...(desktopCookies ? { cookieHeader: desktopCookies } : {}),
            className: saved.class_name,
            classId: saved.class_id || prevCreds.classId,
            schoolId: saved.school_id || prevCreds.schoolId,
            subjectCode: saved.subject_code,
            phaseCode: saved.phase_code,
          },
          "credentials",
        ),
        meta_json: {
          ...prevMeta,
          desktop_last_synced_at: nowIso,
          last_sync_summary: `桌面端同步 ${saved.class_name} ${saved.month}：${saved.reports_count} 份作业，${saved.students_count} 名学生`,
        },
        last_status: desktopToken || prevCreds.token ? "ok" : (existing?.last_status || "desktop_synced"),
        last_error: null,
        last_tested_at: nowIso,
        updated_by: context.user.id,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,connector_id" },
    );
    if (desktopToken || prevCreds.token) {
      await autoClearZhixueReauthSignalsCloud(context.adminDb, context.workspaceId, nowIso).catch(() => 0);
    }
    return json({
      ok: true,
      snapshot_key: saved.snapshot_key,
      reports_count: saved.reports_count,
      students_count: saved.students_count,
      snapshot: buildZhixueClassAnalytics(saved),
      external_send: false,
    });
  }

  if (action === "zhixue_disconnect") {
    await context.adminDb
      .from("workspace_connectors")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", "zhixue");
    if (body.clear_snapshots === true) {
      await context.adminDb
        .from("zhixue_snapshots")
        .delete()
        .eq("workspace_id", context.workspaceId);
    }
    return json({ ok: true, disconnected: true, external_send: false });
  }

  if (action === "trigger_urgent_call") {
    const title = text(body.title, 80) || "紧急事项来电";
    const briefing =
      longText(body.briefing, 800)?.trim() ||
      "老师您好，小派有一条紧急教学事项需要立刻和您语音确认，请问您现在方便处理吗？";
    const callerName = text(body.caller_name, 48) || "小派 · 紧急来电";
    const urgency =
      body.urgency === "critical" || body.urgency === "high" || body.urgency === "urgent"
        ? body.urgency
        : "urgent";
    const validCats = new Set(["safety", "class_soon", "deadline", "zhixue_alert", "artifact_ready", "manual"]);
    const category =
      typeof body.category === "string" && validCats.has(body.category)
        ? body.category
        : "manual";
    const sessionIdVal = text(body.session_id, 160) || null;
    const taskIdVal = text(body.task_id, 160) || null;
    const dedupeKey = text(body.dedupe_key, 120) || null;

    if (dedupeKey) {
      const { data: dupRow } = await context.adminDb
        .from("urgent_calls")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("dedupe_key", dedupeKey)
        .in("status", ["scheduled", "ringing", "snoozed"])
        .maybeSingle();
      if (dupRow) {
        return json({
          ok: true,
          deduplicated: true,
          call: dupRow,
          pushed_devices: 0,
          external_send: false,
        });
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let scheduledMs = nowMs;
    if (typeof body.scheduled_for === "string" && body.scheduled_for.trim()) {
      const parsed = Date.parse(body.scheduled_for.trim());
      if (Number.isFinite(parsed)) scheduledMs = parsed;
    } else if (typeof body.delay_seconds === "number" && Number.isFinite(body.delay_seconds)) {
      const clampedSec = Math.max(0, Math.min(86400 * 14, Math.round(body.delay_seconds)));
      scheduledMs = nowMs + clampedSec * 1000;
    }
    const delayMs = Math.max(0, scheduledMs - nowMs);
    const isImmediate = delayMs <= 1_500;
    const callId = `call-${crypto.randomUUID().slice(0, 12)}`;
    const scheduledForIso = new Date(scheduledMs).toISOString();

    const { data: inserted, error } = await context.adminDb
      .from("urgent_calls")
      .insert({
        call_id: callId,
        workspace_id: context.workspaceId,
        created_by: context.user.id,
        urgency,
        category,
        caller_name: callerName,
        title,
        briefing,
        session_id: sessionIdVal,
        task_id: taskIdVal,
        dedupe_key: dedupeKey,
        status: isImmediate ? "ringing" : "scheduled",
        scheduled_for: scheduledForIso,
        ring_started_at: isImmediate ? nowIso : null,
        pushed_at: isImmediate ? nowIso : null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();
    if (error || !inserted) {
      throw new ApiError(503, "urgent_call_create_failed", error?.message || "发起紧急来电失败");
    }

    let pushedDevices = 0;
    if (isImmediate) {
      pushedDevices = await dispatchUrgentCallPush(context.adminDb, context.workspaceId, {
        call_id: callId,
        caller_name: callerName,
        title,
        briefing,
        urgency,
        category,
        session_id: sessionIdVal,
        task_id: taskIdVal,
      });
    } else if (delayMs <= 25_000) {
      // Exact short timer (e.g. 5-second Lock Screen test!) with atomic guard against cron duplicate firing
      scheduleBackground(
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          await ringScheduledUrgentCallById(context.adminDb, context.workspaceId, callId);
        })(),
      );
    }

    return json({
      ok: true,
      deduplicated: false,
      call: inserted,
      pushed_devices: pushedDevices,
      external_send: false,
    });
  }

  if (action === "respond_urgent_call") {
    const callId = text(body.call_id, 120);
    const decision =
      body.decision === "answer" ||
      body.decision === "decline" ||
      body.decision === "snooze" ||
      body.decision === "cancel" ||
      body.decision === "miss"
        ? body.decision
        : null;
    if (!callId || !decision) {
      throw new ApiError(400, "invalid_request", "缺少 call_id 或无效的 decision");
    }
    const nowIso = new Date().toISOString();
    let patch: Record<string, unknown> = { updated_at: nowIso };
    if (decision === "answer") {
      patch = { status: "answered", answered_at: nowIso, updated_at: nowIso };
    } else if (decision === "decline") {
      patch = { status: "declined", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "cancel") {
      patch = { status: "cancelled", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "miss") {
      patch = { status: "missed", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "snooze") {
      const snoozeMin =
        typeof body.snooze_minutes === "number" && Number.isFinite(body.snooze_minutes)
          ? Math.max(1, Math.min(240, Math.round(body.snooze_minutes)))
          : 10;
      const nextIso = new Date(Date.now() + snoozeMin * 60_000).toISOString();
      patch = {
        status: "snoozed",
        snoozed_until: nextIso,
        scheduled_for: nextIso,
        pushed_at: null,
        updated_at: nowIso,
      };
    }

    const { data: updated, error } = await context.adminDb
      .from("urgent_calls")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("call_id", callId)
      .select("*")
      .maybeSingle();
    if (error) {
      throw new ApiError(503, "urgent_call_update_failed", error.message);
    }
    if (!updated) {
      throw new ApiError(404, "not_found", "未找到该来电记录");
    }
    return json({ ok: true, call: updated, external_send: false });
  }

  if (action === "test_apns_config") {
    const keyId = Deno.env.get("APNS_KEY_ID")?.trim() || null;
    const hasP8 = Boolean(Deno.env.get("APNS_KEY_P8")?.includes("PRIVATE KEY"));
    const teamId = Deno.env.get("APNS_TEAM_ID")?.trim() || "BY3XZG2839";
    const bundleId = Deno.env.get("APNS_BUNDLE_ID")?.trim() || "com.abcwyc.edupi";
    const { data: tokRows } = await context.adminDb
      .from("mobile_push_tokens")
      .select("token_type,platform,enabled,updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("enabled", true);
    const tokens = Array.isArray(tokRows) ? tokRows : [];
    return json({
      ok: true,
      configured: Boolean(keyId && hasP8),
      key_id: keyId,
      team_id: teamId,
      bundle_id: bundleId,
      registered_tokens: tokens.length,
      apns_tokens: tokens.filter((t) => t.token_type === "apns").length,
      external_send: false,
    });
  }

  // =========================================================================
  // M41 CORE PARITY + AES-256-GCM BYOK VOICE AUTHORIZER + OWNER BETA ADMIN
  // =========================================================================
  if (action === "core_review_decide") {
    const validCmds = new Set([
      "review_observation",
      "review_memory_candidate",
      "review_teacher_context",
      "review_work_candidate",
      "review_follow_up",
      "review_task",
    ]);
    const commandType = typeof body.command_type === "string" && validCmds.has(body.command_type)
      ? (body.command_type as
        | "review_observation"
        | "review_memory_candidate"
        | "review_teacher_context"
        | "review_work_candidate"
        | "review_follow_up"
        | "review_task")
      : null;
    const targetId = text(body.target_id, 200);
    const decision = body.decision === "reject" || body.decision === "modify" ? body.decision : "accept";
    if (!commandType || !targetId) {
      throw new ApiError(400, "invalid_request", "缺少有效的审核类型 command_type 或对象 target_id");
    }
    const res = await decideCoreReviewItem({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      commandType,
      targetId,
      decision,
      note: longText(body.note, 400) || undefined,
    });
    if (!res.ok) throw new ApiError(400, "core_review_failed", String(res.error || "Core 审核提交失败"));
    return json(res);
  }

  if (action === "core_memory_recall") {
    const query = longText(body.query, 400)?.trim() || "";
    if (!query) throw new ApiError(400, "invalid_request", "缺少回忆查询内容");
    return json(
      await runCoreMemoryRecall({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userId: context.user.id,
        query,
        confirmedStudentId: text(body.confirmed_student_id, 160),
        preferDesktopCore: body.prefer_desktop_core !== false,
      }),
    );
  }

  if (action === "core_resolve_conflict") {
    const conflictId = text(body.conflict_id, 120);
    const decision = body.decision === "dismissed" || body.decision === "open" ? body.decision : "resolved";
    if (!conflictId) throw new ApiError(400, "invalid_request", "缺少 conflict_id");
    const res = await resolveScheduleConflict({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      conflictId,
      decision,
      strategy: text(body.strategy, 80) || undefined,
      note: longText(body.note, 400) || undefined,
    });
    if (!res.ok) throw new ApiError(404, "not_found", String(res.error || "冲突记录不存在"));
    return json(res);
  }

  if (action === "core_material_link") {
    const op = body.op === "unbind" ? "unbind" : "bind";
    const materialId = text(body.material_id, 160);
    const targetKind = body.target_kind === "calendar" ? "calendar" : "timetable";
    const targetId = text(body.target_id, 160);
    if (!materialId || !targetId) throw new ApiError(400, "invalid_request", "缺少材料或课节标识");
    const res = await mutateMaterialScheduleLink({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      op,
      materialId,
      targetKind,
      targetId,
      targetLabel: text(body.target_label, 160) || undefined,
      lessonDate: text(body.lesson_date, 20),
      className: text(body.class_name, 80),
      subject: text(body.subject, 80),
      note: longText(body.note, 300),
    });
    if (!res.ok) throw new ApiError(400, "invalid_request", String(res.error || "绑定失败"));
    return json(res);
  }

  if (action === "core_reflection_mutate") {
    const validOps = new Set(["register", "capture_completion", "capture_content", "review"]);
    const op = typeof body.op === "string" && validOps.has(body.op)
      ? (body.op as "register" | "capture_completion" | "capture_content" | "review")
      : null;
    if (!op) throw new ApiError(400, "invalid_request", "无效的复盘状态机操作");
    const res = await mutateCoreReflection({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      op,
      reflectionId: text(body.reflection_id, 120) || undefined,
      lessonTitle: text(body.lesson_title, 160) || undefined,
      className: text(body.class_name, 80) || undefined,
      subject: text(body.subject, 60) || undefined,
      lessonDate: text(body.lesson_date, 20) || undefined,
      timetableSlotId: text(body.timetable_slot_id, 120),
      completionStatus: text(body.completion_status, 32) || undefined,
      completionNote: longText(body.completion_note, 1000) || undefined,
      reflectionContent: longText(body.reflection_content, 4000) || undefined,
      nextAdjustments: Array.isArray(body.next_adjustments)
        ? (body.next_adjustments as unknown[]).map((x) => String(x || "")).filter(Boolean)
        : undefined,
      reviewDecision: body.review_decision === "modified" || body.review_decision === "rejected"
        ? body.review_decision
        : "accepted",
      reviewNote: longText(body.review_note, 600) || undefined,
    });
    if (!res.ok) throw new ApiError(400, "invalid_request", String(res.error || "复盘操作失败"));
    return json(res);
  }

  if (action === "core_parent_confirm_mutate") {
    const op = body.op === "confirm_recipient" || body.op === "cancel" ? body.op : "create";
    const res = await mutateParentConfirmation({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      op,
      confirmationId: text(body.confirmation_id, 120) || undefined,
      studentId: text(body.student_id, 160),
      studentName: text(body.student_name, 80) || undefined,
      className: text(body.class_name, 80) || undefined,
      recipientLabel: text(body.recipient_label, 80) || undefined,
      parentQuestion: longText(body.parent_question, 600) || undefined,
      messageDraft: longText(body.message_draft, 3000) || undefined,
      evidenceRefs: Array.isArray(body.evidence_refs) ? (body.evidence_refs as string[]) : undefined,
    });
    if (!res.ok) throw new ApiError(400, "invalid_request", String(res.error || "家长确认卡操作失败"));
    return json(res);
  }

  if (action === "core_preparation_mutate") {
    const validOps = new Set(["prepare", "run_capability", "cancel", "retry", "complete"]);
    const op = typeof body.op === "string" && validOps.has(body.op)
      ? (body.op as "prepare" | "run_capability" | "cancel" | "retry" | "complete")
      : "prepare";
    const res = await runOrMutateCorePreparation({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      op,
      runId: text(body.run_id, 120) || undefined,
      capabilityId: text(body.capability_id, 120) || undefined,
      title: text(body.title, 160) || undefined,
      className: text(body.class_name, 80) || undefined,
      subject: text(body.subject, 60) || undefined,
      targetDate: text(body.target_date, 20) || undefined,
      taskId: text(body.task_id, 160),
      studentName: text(body.student_name, 80) || undefined,
      contextNote: longText(body.context_note, 500) || undefined,
    });
    if (!res.ok) throw new ApiError(400, "invalid_request", String(res.error || "准备任务执行失败"));
    return json(res);
  }

  if (action === "core_usage_consent") {
    const enabled = body.enabled === true;
    const scope = text(body.scope, 40) || undefined;
    return json(await setCoreUsageConsent(context.adminDb, context.workspaceId, context.user.id, enabled, scope));
  }

  if (action === "core_usage_erase") {
    return json(await eraseCoreUsageData(context.adminDb, context.workspaceId, context.user.id));
  }

  if (action === "core_sync_sessions") {
    return json(await syncUnifiedCloudSessions(context.adminDb, context.workspaceId, context.user.id));
  }

  if (action === "core_rpc_claim") {
    const runtimeId = text(body.runtime_id, 120) || "desktop-core";
    return json(await claimDesktopCoreRpc(context.adminDb, context.workspaceId, runtimeId));
  }

  if (action === "core_rpc_complete") {
    const reqIdRpc = text(body.request_id, 120);
    if (!reqIdRpc) throw new ApiError(400, "invalid_request", "缺少 request_id");
    const respObj = body.response_json && typeof body.response_json === "object"
      ? (body.response_json as Record<string, unknown>)
      : undefined;
    return json(
      await completeDesktopCoreRpc(
        context.adminDb,
        context.workspaceId,
        reqIdRpc,
        body.ok !== false,
        respObj,
        text(body.error_message, 400) || undefined,
      ),
    );
  }

  if (action === "core_autonomy_action") {
    const operation = text(body.operation, 80);
    const payloadObj = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? (body.payload as Record<string, unknown>)
      : {};
    if (!operation) throw new ApiError(400, "invalid_request", "缺少 operation");
    return json(
      await dispatchCoreAutonomyAction(
        context.adminDb,
        context.workspaceId,
        context.user.id,
        operation,
        payloadObj,
      ),
    );
  }

  if (action === "core_v2_anticipatory_prefs") {
    const prefsInput = body.prefs && typeof body.prefs === "object" && !Array.isArray(body.prefs)
      ? (body.prefs as Record<string, unknown>)
      : body;
    await saveCoreV2AnticipatoryPrefs(context.adminDb, context.workspaceId, prefsInput);
    return json(await buildCoreV2AnticipatoryView(context.adminDb, context.workspaceId));
  }

  if (action === "core_v2_verify") {
    const kind = text(body.kind, 40);
    const payloadObj = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? (body.payload as Record<string, unknown>)
      : body;
    if (kind === "parent_message") {
      return json(
        verifyCloudParentMessage({
          message: String(payloadObj.message || ""),
          target_student_name: typeof payloadObj.target_student_name === "string" ? payloadObj.target_student_name : undefined,
          other_student_names: Array.isArray(payloadObj.other_student_names)
            ? payloadObj.other_student_names.map((x) => String(x || ""))
            : undefined,
          allowed_numbers: Array.isArray(payloadObj.allowed_numbers)
            ? payloadObj.allowed_numbers.map((x) => Number(x)).filter(Number.isFinite)
            : undefined,
        }),
      );
    }
    if (kind === "student_reports") {
      return json(
        verifyCloudStudentReports({
          reports: Array.isArray(payloadObj.reports) ? (payloadObj.reports as Array<Record<string, unknown>>).map((r) => ({
            student_id: String(r.student_id || ""),
            name: typeof r.name === "string" ? r.name : undefined,
            metrics_line: typeof r.metrics_line === "string" ? r.metrics_line : undefined,
            highlights: typeof r.highlights === "string" ? r.highlights : undefined,
            comment: typeof r.comment === "string" ? r.comment : undefined,
            next_step: typeof r.next_step === "string" ? r.next_step : undefined,
          })) : [],
          ground_truth_students: Array.isArray(payloadObj.ground_truth_students)
            ? (payloadObj.ground_truth_students as Array<Record<string, unknown>>).map((g) => ({
                student_id: typeof g.student_id === "string" ? g.student_id : undefined,
                id: typeof g.id === "string" ? g.id : undefined,
                name: String(g.name || ""),
                allowed_numbers: Array.isArray(g.allowed_numbers)
                  ? g.allowed_numbers.map((x) => Number(x)).filter(Number.isFinite)
                  : undefined,
                baseline_score: typeof g.baseline_score === "number" ? g.baseline_score : undefined,
                current_score: typeof g.current_score === "number" ? g.current_score : undefined,
                observations: Array.isArray(g.observations) ? g.observations.map((x) => String(x || "")) : undefined,
              }))
            : [],
          max_pairwise_similarity: typeof payloadObj.max_pairwise_similarity === "number"
            ? payloadObj.max_pairwise_similarity
            : undefined,
        }),
      );
    }
    if (kind === "exam_budget") {
      return json(
        verifyCloudExamBudget({
          target_total_score: typeof payloadObj.target_total_score === "number" ? payloadObj.target_total_score : undefined,
          target_minutes: typeof payloadObj.target_minutes === "number" ? payloadObj.target_minutes : undefined,
          questions: Array.isArray(payloadObj.questions)
            ? (payloadObj.questions as Array<Record<string, unknown>>).map((q) => ({
                id: typeof q.id === "string" ? q.id : undefined,
                score: typeof q.score === "number" ? q.score : undefined,
                estimated_minutes: typeof q.estimated_minutes === "number" ? q.estimated_minutes : undefined,
              }))
            : [],
        }),
      );
    }
    if (kind === "bkt_diagnosis") {
      return json(
        runCloudBktDiagnosis({
          students: Array.isArray(payloadObj.students)
            ? (payloadObj.students as Array<Record<string, unknown>>).map((s) => ({
                id: String(s.id || ""),
                name: typeof s.name === "string" ? s.name : undefined,
              }))
            : undefined,
          records: Array.isArray(payloadObj.records)
            ? (payloadObj.records as Array<Record<string, unknown>>).map((r) => ({
                student_id: String(r.student_id || ""),
                concept: typeof r.concept === "string" ? r.concept : undefined,
                knowledge_point: typeof r.knowledge_point === "string" ? r.knowledge_point : undefined,
                correct: Boolean(r.correct),
                at: typeof r.at === "string" ? r.at : undefined,
              }))
            : [],
          prerequisites: payloadObj.prerequisites && typeof payloadObj.prerequisites === "object"
            ? (payloadObj.prerequisites as Record<string, string[]>)
            : undefined,
        }),
      );
    }
    if (kind === "seating_verify" || kind === "seating_solve") {
      const students = Array.isArray(payloadObj.students)
        ? (payloadObj.students as Array<Record<string, unknown>>).map((s) => ({
            id: String(s.id || s.student_id || ""),
            name: typeof s.name === "string" ? s.name : undefined,
            height_cm: typeof s.height_cm === "number" ? s.height_cm : undefined,
            needs_front_row: Boolean(s.needs_front_row),
            front_row: Boolean(s.front_row),
            max_row: typeof s.max_row === "number" ? s.max_row : undefined,
          }))
        : [];
      const forbiddenPairs = Array.isArray(payloadObj.forbidden_pairs)
        ? (payloadObj.forbidden_pairs as unknown[])
            .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
            .map(([a, b]) => [String(a || ""), String(b || "")] as [string, string])
        : undefined;
      if (kind === "seating_solve") {
        return json(
          solveCloudSeatingChart({
            rows: Number(payloadObj.rows || 0),
            cols: Number(payloadObj.cols || 0),
            students,
            forbidden_pairs: forbiddenPairs,
            front_row_max_index: typeof payloadObj.front_row_max_index === "number" ? payloadObj.front_row_max_index : undefined,
          }),
        );
      }
      const assignments = Array.isArray(payloadObj.assignments)
        ? (payloadObj.assignments as Array<Record<string, unknown>>).map((a) => ({
            student_id: String(a.student_id || a.id || ""),
            name: typeof a.name === "string" ? a.name : undefined,
            row: Number(a.row),
            col: Number(a.col),
          }))
        : [];
      return json(
        verifyCloudSeatingChart({
          rows: Number(payloadObj.rows || 0),
          cols: Number(payloadObj.cols || 0),
          students,
          assignments,
          forbidden_pairs: forbiddenPairs,
          front_row_max_index: typeof payloadObj.front_row_max_index === "number" ? payloadObj.front_row_max_index : undefined,
        }),
      );
    }
    if (kind === "groups_verify" || kind === "groups_solve") {
      const students = Array.isArray(payloadObj.students)
        ? (payloadObj.students as Array<Record<string, unknown>>).map((s) => ({
            id: String(s.id || s.student_id || ""),
            name: typeof s.name === "string" ? s.name : undefined,
            score: typeof s.score === "number" ? s.score : undefined,
            gender: typeof s.gender === "string" ? s.gender : undefined,
          }))
        : [];
      const forbiddenPairs = Array.isArray(payloadObj.forbidden_pairs)
        ? (payloadObj.forbidden_pairs as unknown[])
            .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
            .map(([a, b]) => [String(a || ""), String(b || "")] as [string, string])
        : undefined;
      if (kind === "groups_solve") {
        return json(
          solveCloudBalancedGroups({
            students,
            group_count: Number(payloadObj.group_count || 0),
            forbidden_pairs: forbiddenPairs,
          }),
        );
      }
      const groups = Array.isArray(payloadObj.groups)
        ? (payloadObj.groups as Array<Record<string, unknown>>).map((g) => ({
            group_index: typeof g.group_index === "number" ? g.group_index : undefined,
            member_ids: Array.isArray(g.member_ids) ? g.member_ids.map((x) => String(x || "")) : undefined,
            members: Array.isArray(g.members)
              ? (g.members as Array<Record<string, unknown>>).map((m) => ({
                  student_id: typeof m.student_id === "string" ? m.student_id : undefined,
                  id: typeof m.id === "string" ? m.id : undefined,
                }))
              : undefined,
          }))
        : [];
      return json(
        verifyCloudBalancedGroups({
          students,
          groups,
          forbidden_pairs: forbiddenPairs,
          max_size_diff: typeof payloadObj.max_size_diff === "number" ? payloadObj.max_size_diff : undefined,
        }),
      );
    }
    throw new ApiError(400, "invalid_request", `不支持的核验类型: ${kind || "empty"}`);
  }

  if (action === "internal_voice_authorize") {
    // Only trusted local edupi-voice-relay service may request decrypted BYOK voice key!
    const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const providedSvcKey = request.headers.get("x-edupi-service-key")?.trim() || "";
    const isTrustedInternal = constantTimeEqual(providedSvcKey, svcKey);
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      requestedProvider: text(body.provider, 60),
      requestedKind: text(body.kind, 20),
      consumeQuota: body.consume_quota !== false && isTrustedInternal,
    });
    return json({
      ok: authz.allowed,
      ...authz,
      // NEVER expose decrypted custom_api_key to non-internal callers!
      custom_api_key: isTrustedInternal ? authz.custom_api_key : null,
      external_send: false,
    });
  }

  if (action === "beta_admin_create_user") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可创建内测账号");
    }
    const res = await createBetaAccountForOwner({
      adminDb: context.adminDb,
      adminClient: context.adminClient,
      ownerUserId: context.user.id,
      email: String(body.email || ""),
      password: String(body.password || ""),
      inviteLabel: text(body.invite_label, 60) || undefined,
      voiceTrialLimit: typeof body.voice_trial_limit === "number" ? body.voice_trial_limit : 3,
      requireByok: body.require_byok !== false,
    });
    if (!res.ok) throw new ApiError(400, "beta_create_failed", String(res.error || "创建内测账号失败"));
    return json(res);
  }

  if (action === "beta_admin_update_quota") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可调整内测配额");
    }
    const targetWs = text(body.target_workspace_id, 80);
    if (!targetWs) throw new ApiError(400, "invalid_request", "缺少 target_workspace_id");
    // Safety invariant: never downgrade the owner's own workspace!
    if (isOwnerIdentity(targetWs, null)) {
      return json({ ok: true, owner_protected: true, external_send: false });
    }
    const patch: Record<string, unknown> = {
      workspace_id: targetWs,
      updated_at: new Date().toISOString(),
    };
    if (typeof body.require_byok === "boolean") patch.require_byok = body.require_byok;
    if (typeof body.voice_trial_limit === "number" && Number.isFinite(body.voice_trial_limit)) {
      const v = Math.max(0, Math.min(999, Math.round(body.voice_trial_limit)));
      patch.voice_trial_limit = v;
      patch.voice_daily_limit = v;
    }
    if (body.reset_voice_usage === true) {
      patch.voice_calls_used = 0;
      patch.voice_calls_today = 0;
    }
    if (typeof body.invite_label === "string") {
      patch.invite_label = body.invite_label.trim().slice(0, 60) || null;
    }
    if (body.billing_tier === "beta_byok" || body.billing_tier === "beta_sponsored") {
      patch.billing_tier = body.billing_tier;
    }
    const { data: updated, error } = await context.adminDb
      .from("workspace_beta_quotas")
      .upsert(patch, { onConflict: "workspace_id" })
      .select("*")
      .single();
    if (error) throw new ApiError(503, "beta_update_failed", error.message);
    return json({ ok: true, quota: updated, external_send: false });
  }

  if (action === "beta_migrate_encrypt_keys") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可执行密钥加密迁移");
    }
    const res = await migratePlaintextWorkspaceKeys(context.adminDb);
    return json({ ok: true, ...res, external_send: false });
  }

  if (action === "beta_create_invite_code") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可生成内测邀请码");
    }
    const res = await createBetaInviteCodeForOwner({
      adminDb: context.adminDb,
      ownerUserId: context.user.id,
      customPrefix: text(body.prefix, 12) || undefined,
      label: text(body.label, 60) || undefined,
      maxUses: typeof body.max_uses === "number" ? body.max_uses : 1,
      expiresDays: typeof body.expires_days === "number" ? body.expires_days : null,
      voiceTrialLimit: typeof body.voice_trial_limit === "number" ? body.voice_trial_limit : 3,
    });
    if (!res.ok) throw new ApiError(400, "invite_create_failed", String(res.error || "生成邀请码失败"));
    return json(res);
  }

  if (action === "beta_toggle_invite_code") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员主账号可停用或启用邀请码");
    }
    const code = text(body.code, 32);
    if (!code) throw new ApiError(400, "invalid_request", "缺少邀请码 code");
    const res = await toggleBetaInviteCodeForOwner({
      adminDb: context.adminDb,
      code,
      isActive: body.is_active !== false,
    });
    if (!res.ok) throw new ApiError(404, "not_found", String(res.error || "未找到该邀请码"));
    return json(res);
  }

  // M45: Ultra-low-token incremental classroom checkpoint nudge (~400-800 tokens per check)
  if (action === "classroom_live_nudge") {
    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「模型与密钥库」填入您的 API Key 后再开启课中 AI 把脉");
    }

    const lessonTitle = text(body.lesson_title, 120) || "本节课堂";
    const subject = text(body.subject, 40) || "";
    const className = text(body.class_name, 40) || "";
    const currentStage = text(body.current_stage, 60) || "当前环节";
    const remainingMin = typeof body.remaining_min === "number" ? Math.round(body.remaining_min) : 0;
    const uncovered = Array.isArray(body.uncovered_points)
      ? (body.uncovered_points as unknown[]).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
      : [];
    const transcriptTail = longText(body.transcript_tail, 700) || "";
    const fakeQ = typeof body.fake_question_count === "number" ? body.fake_question_count : 0;
    const monologueSec = typeof body.monologue_sec === "number" ? body.monologue_sec : 0;
    const waitTimeCount = typeof body.wait_time_count === "number" ? body.wait_time_count : 0;

    const systemPrompt =
      "你是安静、克制、专业的课堂实时教研副驾。请只输出 JSON：{\"kind\":\"missed_point|deepen|pace|praise\",\"nudge\":\"不超过28字的讲台单行轻提醒\",\"detail\":\"不超过70字的具体追问句或补漏动作\"}。禁止客套，禁止输出 JSON 以外任何文字。";
    const userPrompt = [
      `课程：${className} ${subject}《${lessonTitle}》`,
      `当前环节：${currentStage}（剩余约 ${remainingMin} 分钟）`,
      `待覆盖知识点：${uncovered.length > 0 ? uncovered.join("；") : "均已提及"}`,
      `声学与互动指标：连续单讲 ${monologueSec} 秒，候答静默(>=3s) ${waitTimeCount} 次，确认型提问(是不是/对吧) ${fakeQ} 次`,
      `最近片断字幕（端侧草稿，可能有错别字）：\n${transcriptTail || "（端侧暂无字幕，仅基于环节与声学指标给出节奏提醒）"}`,
    ].join("\n");

    const callNudgeModel = async (targetModel: string, timeoutMs: number): Promise<Response | null> => {
      try {
        return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "EduPi-Cloud-Runtime/2.0",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            max_tokens: 220,
            temperature: 0.3,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return null;
      }
    };

    let llmResp = await callNudgeModel(llmCfg.modelId, 15_000);
    if ((!llmResp || !llmResp.ok) && llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId) {
      llmResp = await callNudgeModel(llmCfg.fallbackModelId, 15_000);
    }
    if (!llmResp || !llmResp.ok) {
      throw new ApiError(502, "nudge_llm_failed", `课中把脉请求失败 (HTTP ${llmResp?.status ?? "timeout"})`);
    }
    const llmData = (await llmResp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const rawContent = (llmData.choices?.[0]?.message?.content || "").trim();
    let parsedNudge: { kind?: string; nudge?: string; detail?: string } = {};
    try {
      const m = rawContent.match(/\{[\s\S]*\}/);
      if (m) parsedNudge = JSON.parse(m[0]);
    } catch {
      parsedNudge = { kind: "pace", nudge: rawContent.slice(0, 32) || "节奏良好，注意留出学生完整表达时间", detail: rawContent.slice(0, 90) };
    }
    return json({
      ok: true,
      kind: parsedNudge.kind || "pace",
      nudge: parsedNudge.nudge || "节奏平稳，可抽 1 名同学用完整句复述理由",
      detail: parsedNudge.detail || "",
      tokens_used: llmData.usage?.total_tokens ?? null,
      external_send: false,
    });
  }

  // M56/M58: Cloud Persistence for Classroom Recordings (Preserves existing metadata & long transcripts safely)
  if (action === "classroom_recording_upsert") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const lessonTitle = text(body.lesson_title, 140) || "课堂实录";
    const subject = text(body.subject, 60) || "";
    const className = text(body.class_name, 60) || "";
    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec) ? Math.max(0, Math.round(body.duration_sec)) : 0;
    const sliceCount = typeof body.slice_count === "number" && Number.isFinite(body.slice_count) ? Math.max(0, Math.round(body.slice_count)) : 0;
    const transcript = typeof body.transcript === "string" ? body.transcript.trim().slice(0, 60_000) : "";
    const incomingAsrSource = text(body.asr_source, 40) || "";
    const hasIncomingAcoustics = Boolean(
      body.acoustics && typeof body.acoustics === "object" && !Array.isArray(body.acoustics) && Object.keys(body.acoustics as Record<string, unknown>).length > 0,
    );
    const hasIncomingSnaps = Array.isArray(body.board_snaps) && body.board_snaps.length > 0;
    const recordedAt = text(body.recorded_at, 60) || new Date().toISOString();

    const { data: existing } = await context.adminDb
      .from("classroom_recordings")
      .select("recording_id, audio_storage_paths, transcript, review_status, asr_source, acoustics, board_snaps, slice_count, duration_sec")
      .eq("workspace_id", context.workspaceId)
      .eq("local_session_id", localSessionId)
      .maybeSingle();

    const finalTranscript =
      transcript.length >= String(existing?.transcript || "").length
        ? transcript
        : String(existing?.transcript || "");
    const finalAsrSource =
      incomingAsrSource ||
      String(existing?.asr_source || "") ||
      (finalTranscript.length >= 40 ? "ios_on_device" : "none");
    const finalAcoustics = hasIncomingAcoustics
      ? body.acoustics
      : (existing?.acoustics && typeof existing.acoustics === "object" ? existing.acoustics : {});
    const finalSnaps = hasIncomingSnaps
      ? body.board_snaps
      : (Array.isArray(existing?.board_snaps) ? existing.board_snaps : []);

    const { data: upserted, error: upErr } = await context.adminDb
      .from("classroom_recordings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          local_session_id: localSessionId,
          lesson_title: lessonTitle,
          subject,
          class_name: className,
          recorded_at: recordedAt,
          duration_sec: Math.max(durationSec, Number(existing?.duration_sec || 0)),
          slice_count: Math.max(
            sliceCount,
            Number(existing?.slice_count || 0),
            Array.isArray(existing?.audio_storage_paths) ? existing.audio_storage_paths.length : 0,
          ),
          transcript: finalTranscript,
          asr_source: finalAsrSource,
          acoustics: finalAcoustics,
          board_snaps: finalSnaps,
          review_status: existing?.review_status || "uploaded",
          deleted_at: null,
          external_send: false,
        },
        { onConflict: "workspace_id,local_session_id" },
      )
      .select("recording_id, local_session_id, lesson_title, slice_count, audio_storage_paths, review_status")
      .single();

    if (upErr || !upserted) {
      throw new ApiError(500, "db_error", `保存课堂录音记录失败：${upErr?.message || "unknown"}`);
    }
    return json({ ok: true, recording: upserted, external_send: false });
  }

  // M58: Direct Signed Binary Upload URL for Classroom Audio Slices (eliminates base64 33% bloat & Edge proxy timeouts)
  if (action === "classroom_create_slice_upload_url") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const reqExt = text(body.ext, 10)?.toLowerCase() === "caf" ? "caf" : "m4a";
    const contentType = reqExt === "caf" ? "audio/x-caf" : "audio/mp4";
    const padded = String(sliceIndex).padStart(3, "0");
    const storagePath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${reqExt}`;

    const { data: signed, error: signErr } = await context.adminClient.storage
      .from("edupi-materials")
      .createSignedUploadUrl(storagePath, { upsert: true });
    if (signErr || !signed?.signedUrl) {
      throw new ApiError(503, "storage_sign_failed", `生成音频直传链接失败：${signErr?.message || "unknown"}`);
    }
    const reqOrigin = new URL(request.url).origin;
    const publicBase = (
      Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() ||
      (reqOrigin.startsWith("https://") ? reqOrigin : "https://edupi.intelliclass.online")
    ).replace(/\/+$/u, "");
    const parsed = new URL(signed.signedUrl);
    const publicUploadUrl = `${publicBase}${parsed.pathname}${parsed.search}`;

    return json({
      ok: true,
      storage_path: storagePath,
      signed_upload_url: publicUploadUrl,
      token: signed.token || "",
      content_type: contentType,
      slice_index: sliceIndex,
      total_slices: totalSlices,
      external_send: false,
    });
  }

  if (action === "classroom_confirm_slice_upload") {
    const localSessionId = text(body.local_session_id, 160);
    const storagePath = text(body.storage_path, 400);
    if (!localSessionId || !storagePath) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id 或 storage_path");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const padded = String(sliceIndex).padStart(3, "0");
    const ext = storagePath.toLowerCase().endsWith(".caf") ? "caf" : "m4a";
    const expectedPath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${ext}`;
    if (storagePath !== expectedPath || storagePath.includes("..")) {
      throw new ApiError(400, "invalid_request", "音频存储路径与当前会话分片不匹配");
    }

    // Verify object ACTUALLY landed in Supabase Storage with valid non-empty bytes!
    const folderPath = `${context.workspaceId}/classroom-recordings/${safeSid}`;
    const fileName = `slice_${padded}.${ext}`;
    const { data: listed, error: listErr } = await context.adminClient.storage
      .from("edupi-materials")
      .list(folderPath, { search: fileName, limit: 10 });
    const foundObj = Array.isArray(listed) ? listed.find((f) => f.name === fileName) : null;
    const actualSize = Number((foundObj?.metadata as { size?: number } | undefined)?.size ?? 0);
    if (listErr || !foundObj || actualSize < 256) {
      throw new ApiError(409, "slice_not_uploaded", "云端尚未检测到有效音频切片文件，请重试上传");
    }

    const contentType = text(body.content_type, 60) || (ext === "caf" ? "audio/x-caf" : "audio/mp4");
    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec)
      ? Math.max(0, Math.round(body.duration_sec))
      : 0;

    // Atomic JSONB merge RPC (zero read-modify-write race & never clobbers metadata!)
    const { data: rpcRows, error: rpcErr } = await context.adminDb.rpc("append_classroom_audio_slice", {
      p_workspace_id: context.workspaceId,
      p_local_session_id: localSessionId,
      p_slice_index: sliceIndex,
      p_total_slices: totalSlices,
      p_storage_path: storagePath,
      p_bytes: actualSize,
      p_mime: contentType,
      p_lesson_title: text(body.lesson_title, 140) || "课堂实录",
      p_subject: text(body.subject, 60) || "",
      p_class_name: text(body.class_name, 60) || "",
      p_duration_sec: durationSec,
    });
    if (rpcErr || !Array.isArray(rpcRows) || rpcRows.length === 0) {
      throw new ApiError(500, "db_error", `登记直传音频切片失败：${rpcErr?.message || "录音可能已删除"}`);
    }
    const row = rpcRows[0] as { recording_id: string; slice_count: number; audio_storage_paths: Array<{ index: number; path: string; bytes: number; mime: string }> };
    const nextPaths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];

    return json({
      ok: true,
      recording_id: row.recording_id,
      slice_index: sliceIndex,
      total_slices: Math.max(totalSlices, Number(row.slice_count || 0)),
      storage_path: storagePath,
      bytes: actualSize,
      uploaded_count: nextPaths.length,
      audio_storage_paths: nextPaths,
      external_send: false,
    });
  }

  // M58: Extract / Save / Toggle School or Group Classroom Evaluation Standard as Reusable Workspace Skill
  if (action === "classroom_extract_standard") {
    const extractStartMs = Date.now();
    let rawText = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 32_000) : "";
    let imageDataUrl =
      typeof body.image_data_url === "string" &&
      /^data:image\/[a-zA-Z0-9.+-]+;base64,/u.test(body.image_data_url) &&
      body.image_data_url.length <= 6_000_000
        ? body.image_data_url
        : "";
    const fileBase64 = typeof body.file_base64 === "string"
      ? body.file_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    const fileName = (typeof body.file_name === "string" ? body.file_name.trim() : "").slice(0, 160) || "课堂评价标准.txt";
    const hintName = text(body.hint_name, 80) || "";

    const quota = await resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email);
    const primaryCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    const allowServerFallback = quota.allow_server_default_llm;
    const fallbackCfg = allowServerFallback ? getServerDefaultLlm() : null;
    if (!primaryCfg && !fallbackCfg) {
      throw new ApiError(402, "byok_required", "请先在「设置 → 模型与密钥库」填入您的 API Key 后再解析校本评价标准");
    }

    // 1. Document file path (.docx / .pdf / .txt / .md / .xlsx / .pptx / image file)
    if (!rawText && !imageDataUrl && fileBase64.length > 16) {
      if (fileBase64.length > 16 * 1024 * 1024) {
        throw new ApiError(413, "file_too_large", "文档体积超过 10MB 上限，请压缩后上传或直接拍照/粘贴核心维度");
      }
      const lower = fileName.toLowerCase();
      if (lower.endsWith(".doc")) {
        throw new ApiError(400, "unsupported_legacy_doc", "暂不支持旧版 .doc 二进制格式，请在 Word/WPS 中另存为 .docx 或 PDF，或直接拍照截图导入");
      }
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp")) {
        if (fileBase64.length > 6_000_000) {
          throw new ApiError(413, "image_too_large", "评价表图片过大，请裁剪至表格区域或降低清晰度后重试");
        }
        const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
        imageDataUrl = `data:${mime};base64,${fileBase64}`;
      } else {
        const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
        let scannedPdfDetected = false;
        try {
          const parseResp = await fetch(`${studioBase}/parse/document`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-EduPi-Service-Key": serviceRoleKey,
            },
            body: JSON.stringify({ content_base64: fileBase64, file_name: fileName }),
            signal: AbortSignal.timeout(20_000),
          });
          if (parseResp.ok) {
            const parsedDoc = (await parseResp.json()) as {
              extracted_text?: string;
              text?: string;
              content?: string;
              char_count?: number;
            };
            const charCount = Number(parsedDoc.char_count ?? 0);
            const candidateText = String(parsedDoc.extracted_text || parsedDoc.text || parsedDoc.content || "").trim();
            if (charCount > 0 && !candidateText.startsWith("（未能从该文件提取到可读文本")) {
              rawText = candidateText;
            } else if (lower.endsWith(".pdf")) {
              scannedPdfDetected = true;
            }
          }
        } catch {
          // fallback below
        }
        if (scannedPdfDetected) {
          throw new ApiError(400, "scanned_pdf", "这份 PDF 是纯图片扫描件，无法直接提取文字。请截图后点「拍照/选图导入」一键识别");
        }
        if (!rawText && (lower.endsWith(".docx") || lower.endsWith(".xlsx"))) {
          try {
            rawText = (await extractTextFromOfficeBase64(fileBase64, fileName)).trim();
          } catch {
            rawText = "";
          }
        }
        if (!rawText && (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".tsv"))) {
          try {
            const bin = atob(fileBase64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            rawText = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
          } catch {
            rawText = "";
          }
        }
      }
    }

    if (!imageDataUrl && rawText.length < 15) {
      throw new ApiError(400, "empty_standard_text", "未读取到有效的评价标准文本，请粘贴文字、拍照截图或上传 Word (.docx) / Excel (.xlsx) / CSV / PDF / TXT 文档");
    }

    const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
    const qwenBase = (
      Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
      "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
    ).replace(/\/+$/u, "");
    const qwenVisionModel = Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max";

    const schemaRules = [
      "你是资深中小学教研专家。请将老师提供的学校/教育集团课堂评价标准整理为最紧凑的合法 JSON（无缩进无代码块无多余解释），供「审教案、生成教案、课堂实录自动分析」复用。",
      "输出结构：",
      '{"standard_name":"忠实取自原文标题的标准名称","school_or_group":"学校或集团名","summary":"一句话核心理念(≤50字)","dimensions":[{"name":"一级维度名","weight":0,"criteria":"核心要求(≤35字)","sub_indicators":[{"code":"1.1","name":"二级指标名","key_observation":"观测要点(≤35字)","levels":["初步尝试：核心判据(≤26字)","有效发生：核心判据(≤26字)","普遍深入：核心判据(≤26字)"]}]}]}',
      "硬性要求：\n1. 忠实原文绝不编造；若原文无权重则省略 weight 字段。\n2. 若原文含一级维度+二级指标（如 1.1~4.3）+分级描述，必须 100% 保留全部一级维度、全部二级指标与每项全部分级标签及关键量化数字（如百分比/分钟数），levels 一律按从低到高顺序排列为「等级名：核心判据」短字符串数组，且不要输出 indicators 字段以极速返回。\n3. 若原文只是单层维度无二级指标，则省略 sub_indicators 改填 indicators 短数组。\n4. 图片模糊或不含评价标准则返回 {\"dimensions\":[]}。",
      hintName ? `参考名称：${hintName}` : "",
    ].filter(Boolean).join("\n\n");

    const candidates: Array<{ baseUrl: string; apiKey: string; modelId: string; disableThinking?: boolean }> = [];
    const seen = new Set<string>();
    const pushCand = (
      baseUrl: string,
      apiKey: string,
      modelId: string,
      disableThinking = false,
    ) => {
      const bu = baseUrl.trim().replace(/\/+$/u, "");
      const ak = apiKey.trim();
      const mm = modelId.trim();
      if (!bu || !ak || !mm) return;
      const key = `${bu}|${mm}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push({ baseUrl: bu, apiKey: ak, modelId: mm, disableThinking });
    };
    const addCfg = (cfg: { baseUrl: string; apiKey: string; modelId: string; fallbackModelId?: string | null } | null) => {
      if (!cfg?.baseUrl || !cfg?.apiKey) return;
      const isAllowlistedHost = /dashscope|qianwen|intelliedu/iu.test(cfg.baseUrl);
      for (const m of [cfg.modelId, cfg.fallbackModelId || "", cfg.baseUrl.includes("api.deepseek.com") ? "deepseek-chat" : ""]) {
        if (!m) continue;
        const disableThinking = isAllowlistedHost || /^qwen/iu.test(m);
        pushCand(cfg.baseUrl, cfg.apiKey, m, disableThinking);
      }
    };

    // Fast path avoiding Deno 60s wall-clock kill & enforcing strict BYOK billing guard:
    // - Photo/Image: single-shot Vision->JSON (server Qwen ONLY when allowServerFallback is true; BYOK uses user's own model!)
    // - Server-default / sponsored: prioritize fast qwen3.8-max (enable_thinking:false ~6s) before slow reasoning defaults!
    // - Explicit user BYOK key: try user's own model first, then fast Qwen ONLY if allowServerFallback is true.
    if (imageDataUrl && !rawText) {
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      if (primaryCfg && primaryCfg.source !== "server_default") addCfg(primaryCfg);
    } else if (primaryCfg && primaryCfg.source !== "server_default") {
      addCfg(primaryCfg);
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      addCfg(fallbackCfg);
    } else {
      // Server-default: prioritize Qwen (honors enable_thinking:false natively, zero reasoning overhead!)
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      addCfg(fallbackCfg);
      addCfg(primaryCfg);
    }

    if (candidates.length === 0) {
      throw new ApiError(402, "byok_required", "请先配置可用模型后再解析评价标准");
    }

    const extractPrompt = `${schemaRules}\n\n原始评价标准文本：\n${rawText.slice(0, 16_000)}`;

    let parsedOut: Record<string, unknown> | null = null;
    let normalizedDims: ClassroomStandardDimension[] = [];
    let lastErr = "";
    let sawEmptyFromModel = false;
    for (let candIdx = 0; candIdx < candidates.length; candIdx += 1) {
      const cand = candidates[candIdx];
      const remainingMs = 54_000 - (Date.now() - extractStartMs);
      if (remainingMs < 5_000) {
        lastErr = lastErr || "解析超时，请重试";
        break;
      }
      const hasMoreCandidates = candIdx < candidates.length - 1;
      const perCandCap = imageDataUrl && !rawText ? 40_000 : hasMoreCandidates ? 34_000 : 48_000;
      const reqTimeoutMs = Math.min(perCandCap, Math.max(6_000, remainingMs));
      try {
        const url = `${cand.baseUrl}/chat/completions`;
        const userMessageContent =
          imageDataUrl && !rawText
            ? [
                {
                  type: "text",
                  text: `${schemaRules}\n\n请直接读取这张纸质/截图课堂评价表中的所有一级维度、二级细项、等级描述与权重细则，并按上述格式输出严格 JSON：`,
                },
                {
                  type: "image_url",
                  image_url: { url: imageDataUrl },
                },
              ]
            : extractPrompt;
        const reqBody: Record<string, unknown> = {
          model: cand.modelId,
          temperature: 0.12,
          max_tokens: 4200,
          messages: [
            { role: "system", content: "你只输出严格合法 JSON，不要输出其他任何字符。" },
            { role: "user", content: userMessageContent },
          ],
        };
        if (cand.disableThinking) {
          reqBody.enable_thinking = false;
        }
        let resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cand.apiKey}`,
          },
          body: JSON.stringify(reqBody),
          signal: AbortSignal.timeout(reqTimeoutMs),
        });
        if (!resp.ok && (resp.status === 400 || resp.status === 422) && cand.disableThinking) {
          const retryRemain = 50_000 - (Date.now() - extractStartMs);
          if (retryRemain >= 5_000) {
            delete reqBody.enable_thinking;
            resp = await fetch(url, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${cand.apiKey}`,
              },
              body: JSON.stringify(reqBody),
              signal: AbortSignal.timeout(Math.min(reqTimeoutMs, retryRemain)),
            });
          }
        }
        if (!resp.ok) {
          lastErr = `HTTP ${resp.status}`;
          continue;
        }
        const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        let content = String(j?.choices?.[0]?.message?.content || "").trim();
        content = content.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
        const sIdx = content.indexOf("{");
        const eIdx = content.lastIndexOf("}");
        if (sIdx >= 0 && eIdx > sIdx) content = content.slice(sIdx, eIdx + 1);
        const obj = JSON.parse(content) as Record<string, unknown>;
        const dims = normalizeRubricDimensions(obj?.dimensions, false);
        if (dims.length > 0) {
          parsedOut = obj;
          normalizedDims = dims;
          break;
        }
        sawEmptyFromModel = true;
        lastErr = "模型返回维度列表为空";
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }

    if (!parsedOut || normalizedDims.length === 0) {
      if (imageDataUrl && !rawText && sawEmptyFromModel) {
        throw new ApiError(400, "empty_standard_image", "未能从图片中识别到清晰的评价标准维度，请对焦重拍或直接粘贴文本/上传 Word 或 PDF");
      }
      throw new ApiError(502, "standard_extract_failed", `解析评价标准失败：${lastErr || "模型未返回结构化维度"}`);
    }

    const standardName = String(parsedOut.standard_name || hintName || fileName.replace(/\.[^.]+$/u, "") || "本校课堂评价标准").trim().slice(0, 80);
    const schoolOrGroup = String(parsedOut.school_or_group || "").trim().slice(0, 80);
    const summary = String(parsedOut.summary || "").trim().slice(0, 260);
    const rubric: ClassroomStandardRubric = {
      standard_name: standardName,
      ...(schoolOrGroup ? { school_or_group: schoolOrGroup } : {}),
      summary: summary || `包含 ${normalizedDims.map((d) => d.name).join("、")} 等 ${normalizedDims.length} 个核心维度。`,
      dimensions: normalizedDims,
      applicable_scenarios: ["lesson_plan_review", "lesson_plan_generation", "classroom_live_analysis"],
    };
    const skillMarkdown = buildClassroomStandardSkillMarkdown(rubric);
    const suggestedSkillId = buildClassroomStandardSkillId(rubric.standard_name);

    return json({
      ok: true,
      proposal: {
        suggested_skill_id: suggestedSkillId,
        standard_name: rubric.standard_name,
        school_or_group: rubric.school_or_group || "",
        summary: rubric.summary || "",
        dimensions: rubric.dimensions,
        skill_markdown: skillMarkdown,
      },
      external_send: false,
    });
  }

  if (action === "classroom_save_standard_skill") {
    const standardName = text(body.standard_name, 80);
    if (!standardName) {
      throw new ApiError(400, "invalid_request", "缺少评价标准名称");
    }
    const schoolOrGroup = text(body.school_or_group, 80) || "";
    const summary = text(body.summary, 300) || "";
    const dimensions = normalizeRubricDimensions(body.dimensions, false);

    if (dimensions.length === 0) {
      throw new ApiError(400, "invalid_request", "请至少包含 1 个有效评价维度");
    }

    const subIndicatorTotal = dimensions.reduce(
      (acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0),
      0,
    );
    const rubric: ClassroomStandardRubric = {
      standard_name: standardName,
      ...(schoolOrGroup ? { school_or_group: schoolOrGroup } : {}),
      summary: summary || `涵盖 ${dimensions.map((d) => d.name).join("、")} 等 ${dimensions.length} 个核心评价维度${subIndicatorTotal > 0 ? `（含 ${subIndicatorTotal} 条二级细项）` : ""}。`,
      dimensions,
      applicable_scenarios: ["lesson_plan_review", "lesson_plan_generation", "classroom_live_analysis"],
    };

    const customMd = typeof body.skill_markdown === "string" ? body.skill_markdown.trim().slice(0, 24_000) : "";
    const skillMarkdown = customMd.length >= 60 ? customMd : buildClassroomStandardSkillMarkdown(rubric);
    const reqSkillId = text(body.skill_id, 120) || "";
    if (reqSkillId.startsWith("builtin-")) {
      throw new ApiError(400, "reserved_skill_id", "不可覆盖系统内置技能，请使用独立的校本标准 ID");
    }
    const safeSkillId =
      reqSkillId && reqSkillId.startsWith("std-")
        ? reqSkillId
        : buildClassroomStandardSkillId(standardName);
    const enabled = body.enabled !== false;
    const applyToClassroom = body.apply_to_classroom !== false;

    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_skills")
      .upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: safeSkillId,
          name: standardName,
          description: rubric.summary || `校本课堂评价标准（${dimensions.length} 个维度）`,
          content: skillMarkdown,
          source: "custom",
          enabled,
          skill_kind: "classroom_standard",
          apply_to_classroom: applyToClassroom,
          rubric_json: rubric,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      )
      .select("skill_id, name, description, content, source, enabled, skill_kind, apply_to_classroom, rubric_json, updated_at")
      .single();

    if (saveErr) {
      throw new ApiError(500, "db_error", `保存校本课堂评价标准失败：${saveErr.message}`);
    }
    return json({ ok: true, standard: saved, external_send: false });
  }

  if (action === "classroom_toggle_standard") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body.apply_to_classroom === "boolean") patch.apply_to_classroom = body.apply_to_classroom;
    const { data: updated, error: updErr } = await context.adminDb
      .from("workspace_skills")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "classroom_standard")
      .select("skill_id, name, enabled, apply_to_classroom")
      .maybeSingle();
    if (updErr) {
      throw new ApiError(500, "db_error", `更新评价标准开关失败：${updErr.message}`);
    }
    if (!updated) {
      throw new ApiError(404, "not_found", "未找到对应的校本课堂评价标准");
    }
    return json({ ok: true, standard: updated, external_send: false });
  }

  // M72: L5 Morning Ready Desk Actions (Ingest / Build & Produce / Deliverable Action / Settings)
  if (action === "l5_ingest_signals") {
    const rawSignals: L5SignalInput[] = [];
    if (Array.isArray(body.signals)) {
      for (const s of body.signals.slice(0, 40)) {
        if (s && typeof s === "object") {
          rawSignals.push(s as L5SignalInput);
        }
      }
    }
    const noticeText = typeof body.notice_text === "string" ? body.notice_text.trim().slice(0, 6000) : "";
    if (noticeText) {
      const firstLine = noticeText.split(/\r?\n/u).map((x) => x.trim()).find((x) => x.length >= 4) || noticeText.slice(0, 48);
      rawSignals.push({
        source_kind: (body.source_kind === "dingtalk" || body.source_kind === "desktop_folder" ? body.source_kind : "manual_clip"),
        title: text(body.title, 100) || firstLine.slice(0, 60),
        summary: noticeText.slice(0, 400),
        due_date: text(body.due_date, 16) || null,
        due_time: text(body.due_time, 10) || null,
        raw_context: { full_notice: noticeText },
      });
    }
    if (rawSignals.length === 0) {
      throw new ApiError(400, "invalid_request", "请提供 signals 数组或 notice_text 通知正文");
    }
    const markSrc = body.mark_source_synced === "dingtalk" || body.mark_source_synced === "desktop_folder" || body.mark_source_synced === "both"
      ? body.mark_source_synced
      : undefined;
    const ing = await ingestL5Signals({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signals: rawSignals,
      markSourceSynced: markSrc,
    });
    // Optional immediate background production when requested
    if (body.auto_produce === true && ing.accepted > 0) {
      const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
      const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
      const visionCfg = qwenKey && cloudCfg?.source === "server_default"
        ? {
            baseUrl: (Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1").replace(/\/+$/u, ""),
            apiKey: qwenKey,
            modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
          }
        : null;
      const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
      const signUrlFn = (storagePath: string): Promise<string | null> =>
        createWorkspaceScopedSignedUrl({
          adminClient: context.adminClient,
          workspaceId: context.workspaceId,
          storagePath,
          expiresInSeconds: 60 * 60 * 12,
          publicBase,
        });
      scheduleBackground(
        buildAndProduceL5MorningDesk({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          cloudCfg,
          visionCfg,
          signUrlFn,
          produceFiles: Boolean(cloudCfg),
          sendPush: false,
        }).then(() => undefined).catch((e) => console.warn("[l5_ingest_signals] bg produce failed:", e)),
      );
    }
    return json({ ok: true, ...ing, external_send: false });
  }

  if (action === "l5_run_morning_build") {
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signUrlFn = (storagePath: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath,
        expiresInSeconds: 60 * 60 * 12,
        publicBase,
      });
    const produceFiles = body.produce_files !== false;
    const cloudCfg = produceFiles
      ? await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email)
      : null;
    const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
    const visionCfg = qwenKey && cloudCfg?.source === "server_default"
      ? {
          baseUrl: (Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1").replace(/\/+$/u, ""),
          apiKey: qwenKey,
          modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
        }
      : null;
    const maxFiles = typeof body.max_files === "number" ? Math.min(4, Math.max(1, Math.round(body.max_files))) : undefined;
    const out = await buildAndProduceL5MorningDesk({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      cloudCfg,
      visionCfg,
      signUrlFn,
      produceFiles,
      maxFilesOverride: maxFiles,
      forceRebuild: body.force_rebuild === true,
      sendPush: body.send_push === true,
      sendPushFn: (title, msgBody, data) =>
        sendExpoPushBestEffort(context.adminDb, context.workspaceId, title, msgBody, data),
    });
    return json({ ok: true, ...out, external_send: false });
  }

  if (action === "l5_deliverable_action") {
    const itemId = text(body.item_id, 120);
    const act = text(body.status_action ?? body.deliverable_action, 32) as L5DeliverableStatus | null;
    if (!itemId || !act || !["ready", "downloaded", "tweaking", "submitted", "skipped"].includes(act)) {
      throw new ApiError(400, "invalid_request", "缺少合法的 item_id 或 status_action");
    }
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signUrlFn = (storagePath: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath,
        expiresInSeconds: 60 * 60 * 12,
        publicBase,
      });
    const res = await applyL5DeliverableAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      itemId,
      action: act,
      briefDate: text(body.brief_date, 16) || undefined,
      signUrlFn,
    });
    if (!res.ok) {
      throw new ApiError(404, "not_found", "未找到对应今日成品条目");
    }
    return json({ ...res, external_send: false });
  }

  if (action === "l5_alert_action") {
    const rawKind = text(body.target_kind, 20) || "alert";
    const targetKind: "alert" | "timeline" = rawKind === "timeline" ? "timeline" : "alert";
    const targetId = text(body.target_id ?? body.alert_id ?? body.timeline_id, 160);
    if (!targetId) {
      throw new ApiError(400, "invalid_request", "缺少合法的提醒条目 ID");
    }
    const rawAct = text(body.status_action, 24) || "done";
    const statusAction: "done" | "dismissed" = rawAct === "dismissed" ? "dismissed" : "done";
    const res = await applyL5AlertAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      targetKind,
      targetId,
      signalId: text(body.signal_id, 120) || null,
      statusAction,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json({ ...res, external_send: false });
  }

  if (action === "l5_signal_action") {
    const clearAllPending = body.clear_all_pending === true;
    const signalIds = Array.isArray(body.signal_ids)
      ? body.signal_ids.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 60)
      : text(body.signal_id, 120)
        ? [text(body.signal_id, 120)!]
        : [];
    if (!clearAllPending && signalIds.length === 0) {
      throw new ApiError(400, "invalid_request", "请指定要处理的提醒条目");
    }
    const rawSource = text(body.source_kind, 32);
    const validSources = new Set(["dingtalk", "timetable", "zhixue", "desktop_folder", "manual_clip"]);
    const sourceKind = rawSource && validSources.has(rawSource) ? (rawSource as L5SourceKind) : null;
    const rawAct = text(body.status_action, 24) || "done";
    const statusAction: "done" | "dismissed" = rawAct === "dismissed" ? "dismissed" : "done";
    const res = await applyL5SignalAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signalIds,
      clearAllPending,
      sourceKind,
      statusAction,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json({ ...res, external_send: false });
  }

  if (action === "l5_signal_to_task") {
    const title = text(body.title, 120);
    if (!title) {
      throw new ApiError(400, "missing_title", "请提供要转入待办的标题");
    }
    const res = await convertL5SignalToTask({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signalId: text(body.signal_id, 120) || null,
      alertId: text(body.alert_id, 160) || null,
      title,
      dueDate: text(body.due_date, 16) || null,
      note: typeof body.note === "string" ? body.note.trim().slice(0, 400) : null,
      markDone: body.mark_done === true,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json(res);
  }

  if (action === "l5_update_settings") {
    const saved = await saveL5DeskSettings(context.adminDb, context.workspaceId, {
      ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
      ...(typeof body.morning_push_time === "string" ? { morning_push_time: body.morning_push_time } : {}),
      ...(typeof body.preproduce_time === "string" ? { preproduce_time: body.preproduce_time } : {}),
      ...(typeof body.daily_max_files === "number" ? { daily_max_files: body.daily_max_files } : {}),
      ...(typeof body.strict_no_noise === "boolean" ? { strict_no_noise: body.strict_no_noise } : {}),
      ...(body.sources_enabled && typeof body.sources_enabled === "object"
        ? { sources_enabled: body.sources_enabled as Record<string, boolean> }
        : {}),
    });
    return json({ ok: true, settings: saved, external_send: false });
  }

  if (action === "doc_template_save") {
    const name = text(body.name, 80);
    if (!name) {
      throw new ApiError(400, "invalid_request", "缺少模板名称");
    }
    const category: DocTemplateCategory = normalizeDocTemplateCategory(body.category ?? body.template_category);
    const description = text(body.description, 320) || "";
    const spec: DocumentTemplateSpec = normalizeDocumentTemplateSpec(body.template_spec ?? body.template_spec_json);
    const customRules = typeof body.custom_rules === "string" ? body.custom_rules.trim().slice(0, 6000) : "";
    const rawMd = typeof body.content === "string" ? body.content.trim().slice(0, 24_000) : "";
    const content = rawMd.length >= 40
      ? rawMd
      : buildDocumentTemplateSkillMarkdown({ name, category, description, spec, customRules });

    const reqSkillId = text(body.skill_id, 120) || "";
    if (reqSkillId.startsWith("builtin-") || reqSkillId.startsWith("std-")) {
      throw new ApiError(400, "reserved_skill_id", "不可覆盖系统内置技能或课堂评价标准，请使用独立的文档模板 ID");
    }
    const safeSkillId = reqSkillId && reqSkillId.startsWith("tpl-")
      ? reqSkillId
      : buildDocumentTemplateSkillId(name);
    const isDefault = body.is_default_template === true;
    const enabled = isDefault ? true : body.enabled !== false;
    const sourceStoragePath = text(body.source_storage_path, 300) || "";
    if (sourceStoragePath && !isSafeWorkspaceStorageKey(context.workspaceId, sourceStoragePath)) {
      throw new ApiError(400, "invalid_request", "无效的模板源文件路径");
    }

    if (isDefault) {
      await context.adminDb
        .from("workspace_skills")
        .update({ is_default_template: false, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("skill_kind", "document_template")
        .eq("template_category", category)
        .neq("skill_id", safeSkillId);
    }

    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_skills")
      .upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: safeSkillId,
          name,
          description: description || `${DOC_TEMPLATE_CATEGORIES.find((c) => c.id === category)?.label || "文档"}专属排版模板`,
          content,
          source: "custom",
          enabled,
          skill_kind: "document_template",
          apply_to_classroom: false,
          rubric_json: {},
          template_category: category,
          is_default_template: isDefault,
          template_spec_json: spec,
          source_storage_path: sourceStoragePath,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      )
      .select(
        "skill_id, name, description, content, source, enabled, skill_kind, template_category, is_default_template, template_spec_json, source_storage_path, updated_at",
      )
      .single();

    if (saveErr) {
      throw new ApiError(500, "db_error", `保存文档模板失败：${saveErr.message}`);
    }
    return json({ ok: true, template: saved, external_send: false });
  }

  if (action === "doc_template_toggle") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const { data: existing, error: exErr } = await context.adminDb
      .from("workspace_skills")
      .select("skill_id, template_category, enabled, is_default_template")
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template")
      .maybeSingle();
    if (exErr) {
      throw new ApiError(500, "db_error", `读取模板失败：${exErr.message}`);
    }
    if (!existing) {
      throw new ApiError(404, "not_found", "未找到对应的文档模板");
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.enabled === "boolean") {
      patch.enabled = body.enabled;
      if (!body.enabled) {
        patch.is_default_template = false;
      }
    }
    if (typeof body.is_default_template === "boolean") {
      patch.is_default_template = body.is_default_template;
      if (body.is_default_template) {
        patch.enabled = true;
        await context.adminDb
          .from("workspace_skills")
          .update({ is_default_template: false, updated_at: new Date().toISOString() })
          .eq("workspace_id", context.workspaceId)
          .eq("skill_kind", "document_template")
          .eq("template_category", existing.template_category)
          .neq("skill_id", skillId);
      }
    }

    const { data: updated, error: updErr } = await context.adminDb
      .from("workspace_skills")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template")
      .select(
        "skill_id, name, description, content, enabled, skill_kind, template_category, is_default_template, template_spec_json, source_storage_path, updated_at",
      )
      .single();
    if (updErr) {
      throw new ApiError(500, "db_error", `更新模板状态失败：${updErr.message}`);
    }
    return json({ ok: true, template: updated, external_send: false });
  }

  if (action === "doc_template_delete") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const { error: delErr } = await context.adminDb
      .from("workspace_skills")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template");
    if (delErr) {
      throw new ApiError(500, "db_error", `删除文档模板失败：${delErr.message}`);
    }
    return json({ ok: true, deleted: true, skill_id: skillId, external_send: false });
  }

  if (action === "doc_template_extract") {
    const rawFileB64 = typeof body.file_base64 === "string"
      ? body.file_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    const fileName = text(body.file_name, 160) || "模板原件.docx";
    const hintName = text(body.name, 80) || "";
    const hintCat = body.category ? normalizeDocTemplateCategory(body.category) : null;
    let rawText = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 14_000) : "";
    let imageDataUrl = typeof body.image_base64 === "string" && body.image_base64.trim().length > 32
      ? (body.image_base64.trim().startsWith("data:")
          ? body.image_base64.trim()
          : `data:image/jpeg;base64,${body.image_base64.replace(/\s+/g, "")}`)
      : "";
    const lower = fileName.toLowerCase();

    if (!rawFileB64 && !rawText && !imageDataUrl && !body.storage_path) {
      throw new ApiError(400, "invalid_request", "请上传 .docx/.pdf/图片文件，或粘贴一段模板要求/样稿文本");
    }
    if (rawFileB64.length > 16 * 1024 * 1024) {
      throw new ApiError(413, "file_too_large", "文件体积超过 10MB 上限，请压缩后上传");
    }
    if (lower.endsWith(".doc")) {
      throw new ApiError(400, "unsupported_legacy_doc", "暂不支持旧版 .doc 格式，请先在 Word/WPS 中另存为 .docx 再上传");
    }

    let docxMetrics: Record<string, unknown> | null = null;
    let sourceStoragePath = typeof body.storage_path === "string" ? body.storage_path.trim() : "";
    if (sourceStoragePath && !isSafeWorkspaceStorageKey(context.workspaceId, sourceStoragePath)) {
      throw new ApiError(400, "invalid_request", "无效的模板源文件路径");
    }

    // 1. Direct OOXML structural analysis for .docx (100% real margins/fonts/blank-runs/outline!)
    if (lower.endsWith(".docx") && (rawFileB64.length > 16 || sourceStoragePath)) {
      const analyzed = await callDocStudio(
        "/analyze/docx-template",
        {
          workspace_id: context.workspaceId,
          file_name: fileName,
          ...(rawFileB64 ? { content_base64: rawFileB64 } : { storage_path: sourceStoragePath }),
        },
        25_000,
      );
      if (analyzed.ok === false) {
        throw new ApiError(400, "docx_analyze_failed", String(analyzed.error || "解析 .docx 模板失败"));
      }
      docxMetrics = analyzed;
      if (typeof analyzed.source_storage_path === "string" && analyzed.source_storage_path) {
        sourceStoragePath = analyzed.source_storage_path;
      }
      if (!rawText && typeof analyzed.sample_excerpt === "string") {
        rawText = analyzed.sample_excerpt;
      }
    } else if (rawFileB64.length > 16) {
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp")) {
        const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
        imageDataUrl = `data:${mime};base64,${rawFileB64}`;
      } else {
        const parsed = await callDocStudio(
          "/parse/document",
          {
            workspace_id: context.workspaceId,
            content_base64: rawFileB64,
            file_name: fileName,
          },
          25_000,
        );
        if (parsed.ok !== false) {
          rawText = String(parsed.extracted_text || parsed.text || parsed.content || "").trim().slice(0, 12_000);
          if (typeof parsed.source_storage_path === "string" && parsed.source_storage_path) {
            sourceStoragePath = parsed.source_storage_path;
          }
        }
      }
    }

    // 2. Build deterministic baseline spec from OOXML analysis (or text heuristic)
    const baseSpecRaw =
      docxMetrics?.recommended_template_spec && typeof docxMetrics.recommended_template_spec === "object"
        ? (docxMetrics.recommended_template_spec as Record<string, unknown>)
        : {};
    let spec: DocumentTemplateSpec = normalizeDocumentTemplateSpec({
      ...baseSpecRaw,
      outline_headings: Array.isArray(docxMetrics?.outline_headings) ? docxMetrics.outline_headings : undefined,
      source_file_name: fileName,
    });
    let resolvedCategory: DocTemplateCategory =
      hintCat ||
      (typeof docxMetrics?.suggested_category === "string"
        ? normalizeDocTemplateCategory(docxMetrics.suggested_category)
        : inferDocTemplateCategoryFromText(hintName || fileName, rawText));
    let resolvedName =
      hintName ||
      fileName.replace(/\.[^.]+$/u, "").replace(/[_-]+/gu, " ").trim().slice(0, 60) ||
      `${DOC_TEMPLATE_CATEGORIES.find((c) => c.id === resolvedCategory)?.shortLabel || "文档"}模板`;
    let resolvedDesc = docxMetrics
      ? `由原件「${fileName}」自动提炼：${spec.color_mode === "bw_print" ? "纯黑白印刷" : "彩色排版"}，${spec.font_east_asia} ${spec.body_size_pt}pt，${spec.no_essay_underlines !== false ? "纯空行留白无横线" : "保留横线"}。`
      : `基于${imageDataUrl ? "模板截图" : "样稿文本"}提炼的专属排版模板。`;
    let customRules = "";

    // 3. Optional fast LLM polish for template name, description, outline & writing habits (non-blocking fallback for .docx!)
    const quota = await resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email);
    const primaryCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    const fallbackCfg = quota.allow_server_default_llm ? getServerDefaultLlm() : null;
    const llmCfg = primaryCfg || fallbackCfg;
    if (llmCfg && (rawText || imageDataUrl)) {
      try {
        const promptText = `请根据老师提供的教学文档样本，提炼可复用的 Word 文档模板配置，输出严格 JSON（不要 markdown 代码块）：
{
  "name": "简洁易懂的模板名（≤20字）",
  "category": "study_guide | homework | exam | lesson_plan | research | notice",
  "description": "1句话说明适用场景与最核心的版式习惯（≤70字）",
  "outline_headings": ["章节或模块1", "章节或模块2"],
  "custom_rules": "3-5条简短中文写作与排版习惯（如题量分布、难度梯度、留白与命名规范）",
  "calc_blank_lines": 5,
  "essay_blank_lines": 6,
  "challenge_blank_lines": 10
}
注意：若样本为真实中学数学学案/作业/试卷，默认纯黑白印刷、解答题纯空行不画横线、不自动加「解：」。
${docxMetrics ? `【实测 OOXML 参数】页边距=${JSON.stringify(docxMetrics.margins_cm)} 字体=${docxMetrics.font_east_asia} ${docxMetrics.body_size_pt}pt 留白空行段=${JSON.stringify(docxMetrics.blank_runs)} 独立横线数=${docxMetrics.standalone_underline_lines} 识别大纲=${JSON.stringify(docxMetrics.outline_headings)}` : ""}
${rawText ? `【样本文本节选】\n${rawText.slice(0, 3200)}` : ""}`;

        const userContent = imageDataUrl && !rawText
          ? [
              { type: "text", text: promptText },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ]
          : promptText;
        const llmResp = await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: llmCfg.modelId,
            temperature: 0.15,
            max_tokens: 1200,
            messages: [
              { role: "system", content: "你只输出严格合法的 JSON 对象，不要输出任何额外文字。" },
              { role: "user", content: userContent },
            ],
          }),
          signal: AbortSignal.timeout(22_000),
        });
        if (llmResp.ok) {
          const j = (await llmResp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          let txtOut = String(j?.choices?.[0]?.message?.content || "").trim();
          txtOut = txtOut.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
          const sIdx = txtOut.indexOf("{");
          const eIdx = txtOut.lastIndexOf("}");
          if (sIdx >= 0 && eIdx > sIdx) {
            const parsed = JSON.parse(txtOut.slice(sIdx, eIdx + 1)) as Record<string, unknown>;
            if (!hintName && typeof parsed.name === "string" && parsed.name.trim()) {
              resolvedName = parsed.name.trim().slice(0, 60);
            }
            if (!hintCat && typeof parsed.category === "string") {
              resolvedCategory = normalizeDocTemplateCategory(parsed.category);
            }
            if (typeof parsed.description === "string" && parsed.description.trim()) {
              resolvedDesc = parsed.description.trim().slice(0, 200);
            }
            if (typeof parsed.custom_rules === "string" && parsed.custom_rules.trim()) {
              customRules = parsed.custom_rules.trim().slice(0, 2000);
            }
            if (Array.isArray(parsed.outline_headings) && parsed.outline_headings.length > 0 && (!spec.outline_headings || spec.outline_headings.length === 0)) {
              spec.outline_headings = parsed.outline_headings.map((x) => String(x || "").trim().slice(0, 80)).filter(Boolean).slice(0, 18);
            }
            if (!docxMetrics) {
              spec = normalizeDocumentTemplateSpec({
                ...spec,
                ...(parsed.calc_blank_lines !== undefined ? { calc_blank_lines: parsed.calc_blank_lines } : {}),
                ...(parsed.essay_blank_lines !== undefined ? { essay_blank_lines: parsed.essay_blank_lines } : {}),
                ...(parsed.challenge_blank_lines !== undefined ? { challenge_blank_lines: parsed.challenge_blank_lines } : {}),
              });
            }
          }
        }
      } catch (llmErr) {
        console.warn("[doc_template_extract] optional LLM polish skipped:", llmErr);
      }
    }

    const suggestedSkillId = buildDocumentTemplateSkillId(resolvedName);
    const skillMarkdown = buildDocumentTemplateSkillMarkdown({
      name: resolvedName,
      category: resolvedCategory,
      description: resolvedDesc,
      spec,
      customRules,
    });

    return json({
      ok: true,
      proposal: {
        suggested_skill_id: suggestedSkillId,
        name: resolvedName,
        category: resolvedCategory,
        description: resolvedDesc,
        template_spec: spec,
        custom_rules: customRules,
        content: skillMarkdown,
        source_storage_path: sourceStoragePath,
        analysis_metrics: docxMetrics
          ? {
              page_size: docxMetrics.page_size,
              margins_cm: docxMetrics.margins_cm,
              font_east_asia: docxMetrics.font_east_asia,
              body_size_pt: docxMetrics.body_size_pt,
              line_spacing: docxMetrics.line_spacing,
              blank_runs: docxMetrics.blank_runs,
              standalone_underline_lines: docxMetrics.standalone_underline_lines,
              table_count: docxMetrics.table_count,
              formula_count: docxMetrics.formula_count,
              image_count: docxMetrics.image_count,
            }
          : null,
      },
      external_send: false,
    });
  }

  if (action === "classroom_upload_slice") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const rawB64 = typeof body.audio_base64 === "string"
      ? body.audio_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    if (rawB64.length < 128) {
      throw new ApiError(400, "empty_slice", "音频切片为空");
    }
    if (rawB64.length > 10_000_000) {
      throw new ApiError(413, "slice_too_large", "单段音频切片过大");
    }
    const binStr = atob(rawB64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const isCaf = bytes.length >= 4 && bytes[0] === 0x63 && bytes[1] === 0x61 && bytes[2] === 0x66 && bytes[3] === 0x66;
    const ext = isCaf ? "caf" : "m4a";
    const contentType = isCaf ? "audio/x-caf" : "audio/mp4";
    const padded = String(sliceIndex).padStart(3, "0");
    const storagePath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${ext}`;

    const { error: uploadErr } = await context.adminClient.storage
      .from("edupi-materials")
      .upload(storagePath, bytes, { contentType, upsert: true });
    if (uploadErr) {
      throw new ApiError(503, "storage_upload_failed", `上传音频切片失败：${uploadErr.message}`);
    }

    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec)
      ? Math.max(0, Math.round(body.duration_sec))
      : 0;
    const { data: rpcRows, error: rpcErr } = await context.adminDb.rpc("append_classroom_audio_slice", {
      p_workspace_id: context.workspaceId,
      p_local_session_id: localSessionId,
      p_slice_index: sliceIndex,
      p_total_slices: totalSlices,
      p_storage_path: storagePath,
      p_bytes: bytes.length,
      p_mime: contentType,
      p_lesson_title: text(body.lesson_title, 140) || "课堂实录",
      p_subject: text(body.subject, 60) || "",
      p_class_name: text(body.class_name, 60) || "",
      p_duration_sec: durationSec,
    });
    if (rpcErr || !Array.isArray(rpcRows) || rpcRows.length === 0) {
      throw new ApiError(500, "db_error", `登记音频切片失败：${rpcErr?.message || "unknown"}`);
    }
    const row = rpcRows[0] as { recording_id: string; slice_count: number; audio_storage_paths: Array<{ index: number; path: string; bytes: number; mime: string }> };
    const nextPaths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];

    return json({
      ok: true,
      recording_id: row.recording_id,
      slice_index: sliceIndex,
      total_slices: Math.max(totalSlices, Number(row.slice_count || 0)),
      storage_path: storagePath,
      bytes: bytes.length,
      uploaded_count: nextPaths.length,
      audio_storage_paths: nextPaths,
      external_send: false,
    });
  }

  if (action === "classroom_recording_delete") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    if (!recordingId && !localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 recording_id 或 local_session_id");
    }
    let query = context.adminDb
      .from("classroom_recordings")
      .select("recording_id, audio_storage_paths")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: target } = await query.maybeSingle();
    if (!target) {
      return json({ ok: true, deleted: false, external_send: false });
    }
    const paths = Array.isArray(target.audio_storage_paths)
      ? (target.audio_storage_paths as Array<{ path?: string }>)
          .map((p) => p?.path)
          .filter((p): p is string => typeof p === "string" && p.startsWith(`${context.workspaceId}/`))
      : [];
    if (paths.length > 0) {
      await context.adminClient.storage.from("edupi-materials").remove(paths).catch(() => {});
    }
    await context.adminDb
      .from("classroom_recordings")
      .update({ deleted_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("recording_id", target.recording_id);
    return json({ ok: true, deleted: true, removed_files: paths.length, external_send: false });
  }

  if (action === "classroom_recording_rename") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    const lessonTitle = text(body.lesson_title, 140);
    const subject = body.subject !== undefined ? text(body.subject, 60) || "" : undefined;
    const className = body.class_name !== undefined ? text(body.class_name, 60) || "" : undefined;
    if ((!recordingId && !localSessionId) || !lessonTitle) {
      throw new ApiError(400, "invalid_request", "缺少录音标识或新课题名");
    }
    const patch: Record<string, unknown> = { lesson_title: lessonTitle };
    if (subject !== undefined) patch.subject = subject;
    if (className !== undefined) patch.class_name = className;

    let query = context.adminDb
      .from("classroom_recordings")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: updated, error: updErr } = await query
      .select("recording_id, local_session_id, lesson_title, subject, class_name")
      .maybeSingle();
    if (updErr) {
      throw new ApiError(500, "db_error", `重命名课堂录音失败：${updErr.message}`);
    }
    return json({ ok: true, recording: updated, external_send: false });
  }

  // M57: Dispatch True Cloud Background ASR (gpt-4o-mini-transcribe) + Auto Summary/Polish/MindMap/Multi-Dim Teaching Analysis
  if (action === "classroom_start_background_job") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    const forceAsr = body.force_asr === true;
    if (!recordingId && !localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 recording_id 或 local_session_id");
    }

    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「设置 → 模型与密钥库」填入您的 API Key 后再开启云端分析");
    }

    let query = context.adminDb
      .from("classroom_recordings")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: row, error: rowErr } = await query.maybeSingle();
    if (rowErr || !row) {
      throw new ApiError(404, "not_found", "未找到对应的云端录音记录，请先备份录音切片");
    }

    const [teacherProfile, quota, stdRes] = await Promise.all([
      loadClassroomTeacherProfile(context.adminDb, context.workspaceId),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
      context.adminDb
        .from("workspace_skills")
        .select("skill_id, name, description, rubric_json, content")
        .eq("workspace_id", context.workspaceId)
        .eq("skill_kind", "classroom_standard")
        .eq("enabled", true)
        .eq("apply_to_classroom", true)
        .order("updated_at", { ascending: false })
        .limit(4),
    ]);
    if (stdRes.error) {
      console.warn("[classroom_start_background_job] failed to load classroom standards:", stdRes.error.message);
    }
    const activeClassroomStandards = Array.isArray(stdRes.data) ? stdRes.data : [];
    const paths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];
    const existingTranscript = typeof row.transcript === "string" ? row.transcript : "";
    if (paths.length === 0 && existingTranscript.trim().length < 20) {
      throw new ApiError(400, "no_audio_or_transcript", "当前云端还没有音频切片或逐字稿，请先上传音频");
    }

    const durMin = Math.max(1, Number(row.duration_sec || 60) / 60);
    const willRunAsr =
      paths.length > 0 &&
      (forceAsr || existingTranscript.trim().length < 60 || (Number(row.duration_sec || 0) >= 180 && existingTranscript.trim().length / durMin < 20));

    let voiceAuth: Awaited<ReturnType<typeof authorizeAndConsumeVoiceCall>> | null = null;
    if (willRunAsr) {
      voiceAuth = await authorizeAndConsumeVoiceCall({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userEmail: context.user.email,
        consumeQuota: true,
      });
      if (!voiceAuth.allowed) {
        throw new ApiError(
          402,
          voiceAuth.code || "voice_quota_exceeded",
          voiceAuth.error || "云端课堂转写需自备 OpenAI 或阿里云通义语音 API Key",
        );
      }
    }

    // Mark processing state immediately so client UI updates instantaneously
    await context.adminDb
      .from("classroom_recordings")
      .update({
        review_status: "processing",
        processing_stage: willRunAsr
          ? `已提交云端后台，准备转写 ${paths.length} 段音频…`
          : activeClassroomStandards.length > 0
            ? `复用已有逐字稿，正在按「${String(activeClassroomStandards[0].name || "本校标准")}」与全维指标重新评估…`
            : "复用已有逐字稿，正在生成全维度课堂分析与思维图谱…",
        processing_progress: willRunAsr ? 5 : 68,
        asr_model: willRunAsr ? "gpt-4o-mini-transcribe" : String(row.asr_model || row.asr_source || ""),
        review_error: null,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("recording_id", row.recording_id);

    const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const allowServerFallback = quota.allow_server_default_llm;
    const serverDefaultLlm = allowServerFallback ? getServerDefaultLlm() : null;
    const qwenFallbackKey = allowServerFallback ? (Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "") : "";
    const qwenFallbackBase = (
      Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
      "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
    ).replace(/\/+$/u, "");
    const qwenFallbackModel = Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max";
    const useQwenPrimaryForServerDefault = Boolean(qwenFallbackKey && llmCfg.source === "server_default");
    const resolvedPrimaryLlm = useQwenPrimaryForServerDefault
      ? {
          base_url: qwenFallbackBase,
          api_key: qwenFallbackKey,
          model_id: qwenFallbackModel,
          fallback_model_id: "",
        }
      : {
          base_url: llmCfg.baseUrl,
          api_key: llmCfg.apiKey,
          model_id: llmCfg.modelId,
          fallback_model_id: llmCfg.fallbackModelId || "",
        };
    const resolvedFallbackLlm = useQwenPrimaryForServerDefault
      ? serverDefaultLlm
        ? {
            base_url: serverDefaultLlm.baseUrl,
            api_key: serverDefaultLlm.apiKey,
            model_id: serverDefaultLlm.modelId,
            fallback_model_id: serverDefaultLlm.fallbackModelId || "",
          }
        : null
      : qwenFallbackKey
        ? {
            base_url: qwenFallbackBase,
            api_key: qwenFallbackKey,
            model_id: qwenFallbackModel,
            fallback_model_id: "",
          }
        : serverDefaultLlm
          ? {
              base_url: serverDefaultLlm.baseUrl,
              api_key: serverDefaultLlm.apiKey,
              model_id: serverDefaultLlm.modelId,
              fallback_model_id: serverDefaultLlm.fallbackModelId || "",
            }
          : null;
    const rollbackProcessingOnDispatchFailure = async (reason: string) => {
      await context.adminDb
        .from("classroom_recordings")
        .update({
          review_status: "failed",
          processing_stage: "调度失败",
          processing_progress: 0,
          review_error: reason.slice(0, 260),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("recording_id", row.recording_id);
    };

    let dispatchResp: Response;
    try {
      dispatchResp = await fetch(`${studioBase}/classroom/process`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EduPi-Service-Key": serviceRoleKey,
        },
        body: JSON.stringify({
          workspace_id: context.workspaceId,
          recording_id: String(row.recording_id),
          local_session_id: String(row.local_session_id || ""),
          lesson_title: String(row.lesson_title || "课堂实录"),
          subject: String(row.subject || "学科"),
          class_name: String(row.class_name || "当前班级"),
          duration_sec: Number(row.duration_sec || 60),
          acoustics: row.acoustics || {},
          audio_storage_paths: paths,
          existing_transcript: existingTranscript,
          force_asr: forceAsr,
          llm_cfg: resolvedPrimaryLlm,
          fallback_llm_cfg: resolvedFallbackLlm,
          asr_api_key_override: voiceAuth?.using_custom_key ? voiceAuth.custom_api_key : null,
          asr_kind_override: voiceAuth?.effective_kind || "",
          allow_server_asr_key: Boolean(willRunAsr && voiceAuth?.allow_server_fallback),
          teacher_profile: {
            stage: teacherProfile.stage,
            recorded_sessions_count: teacherProfile.recorded_sessions_count,
            adopted_dimensions: teacherProfile.adopted_dimensions,
            dismissed_keys: teacherProfile.dismissed_keys,
          },
          classroom_standards: activeClassroomStandards,
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch (dispatchErr) {
      const msg = dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr);
      await rollbackProcessingOnDispatchFailure(`后台分析服务暂不可达：${msg}`);
      throw new ApiError(503, "background_dispatch_failed", `云端后台任务调度超时或暂不可达，音频已安全保存，请稍后重试`);
    }

    if (!dispatchResp.ok) {
      const errBody = await dispatchResp.text().catch(() => "");
      await rollbackProcessingOnDispatchFailure(`后台服务暂未响应 (${dispatchResp.status})`);
      throw new ApiError(503, "background_dispatch_failed", `云端后台任务调度失败：${errBody.slice(0, 140)}`);
    }

    const queuedRes = (await dispatchResp.json().catch(() => ({}))) as {
      already_running?: boolean;
      asr_model?: string;
    };

    return json({
      ok: true,
      queued: true,
      already_running: Boolean(queuedRes.already_running),
      recording_id: String(row.recording_id),
      local_session_id: String(row.local_session_id || ""),
      asr_model: queuedRes.asr_model || "gpt-4o-mini-transcribe",
      external_send: false,
    });
  }

  // M55/M56: Per-slice Native .m4a Cloud ASR for Long-Duration Classroom Recordings (45–90+ min)
  if (action === "classroom_transcribe_slice") {
    let audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64.trim() : "";
    const storagePath = text(body.storage_path, 400);
    const sliceIndex = typeof body.slice_index === "number" ? Math.max(1, Math.round(body.slice_index)) : 1;
    const totalSlices = typeof body.total_slices === "number" ? Math.max(sliceIndex, Math.round(body.total_slices)) : sliceIndex;

    // Allow transcribing directly from an already-uploaded cloud slice in edupi-materials!
    if (audioBase64.length < 200 && storagePath) {
      if (!isSafeWorkspaceStorageKey(context.workspaceId, storagePath)) {
        throw new ApiError(400, "invalid_request", "无效的音频存储路径");
      }
      const { data: dlBlob, error: dlErr } = await context.adminClient.storage
        .from("edupi-materials")
        .download(storagePath);
      if (dlErr || !dlBlob) {
        throw new ApiError(404, "slice_not_found", "云端音频切片不存在或下载失败");
      }
      const buf = new Uint8Array(await dlBlob.arrayBuffer());
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        bin += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      audioBase64 = btoa(bin);
    }

    if (audioBase64.length < 200) {
      return json({ ok: true, slice_index: sliceIndex, total_slices: totalSlices, transcript: "", asr_source: "empty" });
    }
    if (audioBase64.length > 9_000_000) {
      throw new ApiError(413, "slice_too_large", "单段音频切片过大，请分段上传");
    }

    const voiceAuth = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      consumeQuota: true,
    });
    if (!voiceAuth.allowed) {
      throw new ApiError(402, voiceAuth.code || "voice_asr_unavailable", voiceAuth.error || voiceAuth.reason || "当前未配置可用的云端语音转写服务");
    }

    let transcript = "";
    let asrSource = "none";
    let lastAsrError = "";
    const canTryOpenAi =
      voiceAuth.allow_server_fallback ||
      (voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" && Boolean(voiceAuth.custom_api_key));
    const canTryQwen =
      voiceAuth.allow_server_fallback ||
      (voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" && Boolean(voiceAuth.custom_api_key));
    if (canTryOpenAi) {
      try {
        const fast = await transcribeWithOpenAiFast(
          audioBase64,
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" ? voiceAuth.custom_api_key : null,
          { timeoutMs: 28_000, allowServerFallback: voiceAuth.allow_server_fallback },
        );
        if (fast?.transcript?.trim()) {
          transcript = fast.transcript.trim();
          asrSource = fast.model || "openai_whisper";
        }
      } catch (err) {
        lastAsrError = err instanceof Error ? err.message : String(err);
      }
    }
    if (!transcript && canTryQwen) {
      try {
        const qHttp = await transcribeCompressedWithQwenHttp(
          audioBase64,
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" ? voiceAuth.custom_api_key : null,
          { allowServerFallback: voiceAuth.allow_server_fallback },
        );
        if (qHttp?.transcript?.trim()) {
          transcript = qHttp.transcript.trim();
          asrSource = qHttp.model || "qwen_http_asr";
        }
      } catch (err) {
        lastAsrError = lastAsrError || (err instanceof Error ? err.message : String(err));
      }
    }

    return json({
      ok: true,
      slice_index: sliceIndex,
      total_slices: totalSlices,
      transcript,
      asr_source: asrSource,
      ...(lastAsrError && !transcript ? { warning: lastAsrError.slice(0, 160) } : {}),
    });
  }

  // M45: Post-Class Auto Transcribe + Obsidian Evidence-Grade Classroom Review
  if (action === "classroom_post_review") {
    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「模型与密钥库」填入您的 API Key 后再生成课后复盘");
    }

    const lessonTitle = text(body.lesson_title, 140) || "未命名课堂实录";
    const subject = text(body.subject, 60) || "学科";
    const className = text(body.class_name, 60) || "当前班级";
    const durationSec = typeof body.duration_sec === "number" ? Math.max(1, Math.round(body.duration_sec)) : 0;
    const autoDeleteDays = typeof body.auto_delete_audio_days === "number" ? body.auto_delete_audio_days : 7;
    let transcript = longText(body.live_transcript, 40000) || "";

    // Optional cloud high-precision ASR fallback when on-device speech caption was empty or sparse
    const slicesB64 = Array.isArray(body.audio_slices_base64)
      ? (body.audio_slices_base64 as unknown[]).filter((s): s is string => typeof s === "string" && s.length > 200).slice(0, 3)
      : [];
    let asrSource = transcript.length >= 40 ? "ios_on_device" : "none";
    if (transcript.length < 40 && slicesB64.length > 0) {
      const voiceAuth = await authorizeAndConsumeVoiceCall({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userEmail: context.user.email,
        consumeQuota: true,
      });
      if (voiceAuth.allowed) {
        const canTryOpenAi =
          voiceAuth.allow_server_fallback ||
          (voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" && Boolean(voiceAuth.custom_api_key));
        const qcfgBase = resolveQwenVoiceConfig();
        const qcfg =
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" && voiceAuth.custom_api_key && qcfgBase
            ? { ...qcfgBase, apiKey: voiceAuth.custom_api_key }
            : voiceAuth.allow_server_fallback
              ? qcfgBase
              : null;
        const asrParts: string[] = [];
        for (const b64 of slicesB64) {
          if (canTryOpenAi) {
            try {
              const fast = await transcribeWithOpenAiFast(
                b64,
                voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" ? voiceAuth.custom_api_key : null,
                { allowServerFallback: voiceAuth.allow_server_fallback },
              );
              if (fast?.transcript?.trim()) {
                asrParts.push(fast.transcript.trim());
                continue;
              }
            } catch {
              // fallback to Qwen ASR only when authorized
            }
          }
          if (qcfg) {
            try {
              const qRes = await runQwenRealtimeAudio(qcfg, { mode: "asr_only", audioBase64: b64 });
              if (qRes.user_transcript?.trim()) asrParts.push(qRes.user_transcript.trim());
            } catch {
              // continue best effort
            }
          }
        }
        if (asrParts.length > 0) {
          transcript = asrParts.join("\n");
          asrSource = "cloud_asr";
        }
      }
    }

    const stages = Array.isArray(body.stages) ? (body.stages as Array<Record<string, unknown>>) : [];
    const checklist = Array.isArray(body.checklist) ? (body.checklist as Array<Record<string, unknown>>) : [];
    const acoustics = (body.acoustics && typeof body.acoustics === "object")
      ? (body.acoustics as Record<string, unknown>)
      : {};
    const boardSnaps = Array.isArray(body.board_snaps) ? (body.board_snaps as Array<Record<string, unknown>>) : [];

    // Load adaptive teacher classroom profile so AI adapts progressively to the teacher instead of dumping rigid forms
    const teacherProfile = await loadClassroomTeacherProfile(context.adminDb, context.workspaceId);
    const { systemPrompt: reviewSystem, userPrompt: reviewUser } = buildAdaptiveClassroomReviewPrompts({
      profile: teacherProfile,
      lessonTitle,
      subject,
      className,
      durationSec,
      asrSource,
      acoustics,
      stages,
      checklist,
      boardSnaps,
      transcript,
    });

    const callReviewModel = async (targetModel: string, timeoutMs: number): Promise<Response | null> => {
      try {
        return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "EduPi-Cloud-Runtime/2.0",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [
              { role: "system", content: reviewSystem },
              { role: "user", content: reviewUser },
            ],
            max_tokens: 1400,
            temperature: 0.35,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return null;
      }
    };

    const reviewModels =
      llmCfg.modelId === "group/coding-free" && llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId
        ? [
            { model: llmCfg.fallbackModelId, timeoutMs: 36_000 },
            { model: llmCfg.modelId, timeoutMs: 20_000 },
          ]
        : [
            { model: llmCfg.modelId, timeoutMs: 32_000 },
            ...(llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId
              ? [{ model: llmCfg.fallbackModelId, timeoutMs: 22_000 }]
              : []),
          ];

    let llmResp: Response | null = null;
    for (const candidate of reviewModels) {
      llmResp = await callReviewModel(candidate.model, candidate.timeoutMs);
      if (llmResp && llmResp.ok) break;
    }
    if (!llmResp || !llmResp.ok) {
      const errTxt = llmResp ? await llmResp.text().catch(() => "") : "upstream timeout";
      throw new ApiError(502, "review_llm_failed", `生成课堂复盘失败 (HTTP ${llmResp?.status ?? "timeout"}): ${errTxt.slice(0, 120)}`);
    }
    const llmData = (await llmResp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const rawReviewText = (llmData.choices?.[0]?.message?.content || "").trim();
    const adaptive = parseAdaptiveReviewLlmOutput(rawReviewText, teacherProfile);
    const reviewMarkdown = adaptive.review_markdown;
    const todayDate = new Date().toISOString().slice(0, 10);
    const recordedIso = new Date().toISOString();
    const obsidianMarkdown = [
      "---",
      "type: classroom-recording-review",
      `adaptation_stage: "${teacherProfile.stage}"`,
      `lesson_index: ${teacherProfile.recorded_sessions_count + 1}`,
      "needs_teacher_confirmation: true",
      `lesson_title: "${lessonTitle.replace(/"/g, "'")}"`,
      `class_name: "${className.replace(/"/g, "'")}"`,
      `subject: "${subject.replace(/"/g, "'")}"`,
      `recorded_at: "${recordedIso}"`,
      `audio_duration_sec: ${durationSec}`,
      `asr_source: "${asrSource}"`,
      `auto_delete_audio_days: ${autoDeleteDays}`,
      "privacy: teacher_internal",
      "tags: [课堂复盘, 自适应观察, EduPi]",
      "---",
      "",
      `# 课堂复盘：[[${lessonTitle}]]（${className}）`,
      "",
      reviewMarkdown,
    ].join("\n");

    // Persist directly into Core Lesson Reflection lifecycle!
    let reflectionId: string | null = null;
    try {
      const reg = await mutateCoreReflection({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userId: context.user.id,
        op: "register",
        lessonTitle,
        className,
        subject,
        lessonDate: todayDate,
      });
      if (reg.ok && reg.reflection?.reflection_id) {
        reflectionId = reg.reflection.reflection_id;
        await mutateCoreReflection({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          userId: context.user.id,
          op: "capture_completion",
          reflectionId,
          completionStatus: "completed",
          completionNote: `课堂实录 ${Math.floor(durationSec / 60)}分${durationSec % 60}秒（${adaptive.narrative_summary.slice(0, 60)}）`,
        });
        await mutateCoreReflection({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          userId: context.user.id,
          op: "capture_content",
          reflectionId,
          reflectionContent: reviewMarkdown.slice(0, 3900),
          nextAdjustments: checklist
            .filter((c) => !c?.covered)
            .map((c) => `下节补核：${String(c?.text || "")}`)
            .filter(Boolean)
            .slice(0, 5),
        });
      }
    } catch {
      // non-fatal if reflection persistence fails
    }

    // Also save durable artifact so it shows up in Home/Tasks/Materials immediately
    let artifactId: string | null = null;
    try {
      const candidateArtId = `art-cls-${crypto.randomUUID().slice(0, 8)}`;
      const { error: artErr } = await context.adminDb.from("artifacts").upsert(
        {
          workspace_id: context.workspaceId,
          artifact_id: candidateArtId,
          title: `课堂复盘：${lessonTitle}（${className}）`,
          relative_path: `artifacts/${candidateArtId}.md`,
          origin: "preparation",
          access: "editable",
          size_bytes: new TextEncoder().encode(obsidianMarkdown).byteLength,
          revision: 1,
          artifact: {
            content: obsidianMarkdown,
            markdown: reviewMarkdown,
            obsidian_markdown: obsidianMarkdown,
            narrative_summary: adaptive.narrative_summary,
            signal_cards: adaptive.signal_cards,
            adaptation_stage: teacherProfile.stage,
            format: "markdown",
            source: "classroom_review",
            duration_sec: durationSec,
            acoustics,
            reflection_id: reflectionId,
            privacy: "teacher_internal",
          },
          external_send: false,
          updated_at: recordedIso,
        },
        { onConflict: "workspace_id,artifact_id" },
      );
      if (!artErr) artifactId = candidateArtId;
    } catch {
      artifactId = null;
    }

    // Merge newly proposed dimensions into teacher adaptive profile so future opens remember them
    if (adaptive.proposed_adaptations.length > 0) {
      try {
        const mergedProposed = [
          ...teacherProfile.proposed_dimensions.filter(
            (p) => !adaptive.proposed_adaptations.some((n) => n.key === p.key),
          ),
          ...adaptive.proposed_adaptations,
        ].slice(0, 4);
        await saveClassroomTeacherProfileMeta(context.adminDb, context.workspaceId, context.user.id, {
          adopted_dimensions: teacherProfile.adopted_dimensions,
          dismissed_keys: teacherProfile.dismissed_keys,
          proposed_dimensions: mergedProposed,
        });
      } catch {
        // non-fatal
      }
    }

    const updatedProfile = await loadClassroomTeacherProfile(context.adminDb, context.workspaceId);

    // Persist finished review & transcript back to edupi.classroom_recordings so history ALWAYS reflects the latest analysis!
    const linkedRecordingId = text(body.recording_id, 120);
    const linkedLocalSessionId = text(body.local_session_id, 160);
    let persistedRecordingId: string | null = linkedRecordingId || null;
    if (linkedRecordingId || linkedLocalSessionId) {
      try {
        const updatePayload = {
          lesson_title: lessonTitle,
          subject,
          class_name: className,
          duration_sec: durationSec,
          transcript,
          asr_source: asrSource,
          acoustics,
          board_snaps: boardSnaps,
          review_status: "reviewed",
          review_error: null,
          review_artifact_id: artifactId,
          review_markdown: reviewMarkdown,
          obsidian_markdown: obsidianMarkdown,
          narrative_summary: adaptive.narrative_summary,
          signal_cards: adaptive.signal_cards,
          proposed_adaptations: adaptive.proposed_adaptations,
          external_send: false,
        };
        if (linkedRecordingId) {
          await context.adminDb
            .from("classroom_recordings")
            .update(updatePayload)
            .eq("workspace_id", context.workspaceId)
            .eq("recording_id", linkedRecordingId);
        } else if (linkedLocalSessionId) {
          const { data: upRec } = await context.adminDb
            .from("classroom_recordings")
            .upsert(
              {
                workspace_id: context.workspaceId,
                local_session_id: linkedLocalSessionId,
                recorded_at: recordedIso,
                ...updatePayload,
              },
              { onConflict: "workspace_id,local_session_id" },
            )
            .select("recording_id")
            .single();
          if (upRec?.recording_id) persistedRecordingId = String(upRec.recording_id);
        }
      } catch {
        // non-fatal
      }
    }

    return json({
      ok: true,
      recording_id: persistedRecordingId,
      review_markdown: reviewMarkdown,
      obsidian_markdown: obsidianMarkdown,
      narrative_summary: adaptive.narrative_summary,
      signal_cards: adaptive.signal_cards,
      proposed_adaptations: adaptive.proposed_adaptations,
      profile: updatedProfile,
      reflection_id: reflectionId,
      artifact_id: artifactId,
      asr_source: asrSource,
      transcript_chars: transcript.length,
      tokens_used: llmData.usage?.total_tokens ?? null,
      privacy: "teacher_internal",
      external_send: false,
    });
  }

  // ---- M77 Per-workspace Sandbox UI Customization ----
  if (action === "workspace_ui_config_update") {
    const isOwner = isOwnerIdentity(context.workspaceId, context.user.email);
    const reset = body.reset === true;
    const patch =
      body.patch && typeof body.patch === "object" && !Array.isArray(body.patch)
        ? (body.patch as Record<string, unknown>)
        : body.config && typeof body.config === "object" && !Array.isArray(body.config)
          ? (body.config as Record<string, unknown>)
          : body;
    const { data: existing } = await context.adminDb
      .from("workspace_ui_config")
      .select("config_json, revision")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();
    const nextConfig = mergeWorkspaceUiConfig(existing?.config_json, patch, {
      workspaceId: context.workspaceId,
      isOwner,
      reset,
    });
    const nextRev = Number(existing?.revision || 0) + 1;
    const nowIso = new Date().toISOString();
    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_ui_config")
      .upsert(
        {
          workspace_id: context.workspaceId,
          config_json: nextConfig,
          revision: nextRev,
          updated_by: context.user.id,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      )
      .select("config_json, revision, updated_at")
      .single();
    if (saveErr) {
      throw new ApiError(500, "ui_config_save_failed", `保存工作区界面配置失败：${saveErr.message}`);
    }
    return json({
      ok: true,
      workspace_id: context.workspaceId,
      revision: Number(saved?.revision || nextRev),
      updated_at: saved?.updated_at || nowIso,
      config: normalizeWorkspaceUiConfig(saved?.config_json ?? nextConfig, {
        workspaceId: context.workspaceId,
        isOwner,
      }),
      external_send: false,
    });
  }

  // ---- M72.5 / M77 Native Classroom Studios (points / duty / seating / comments / parent_meeting / mentor_pair) ----
  const isClassroomStudioAction =
    action === "classroom_studio_upsert" ||
    action === "classroom_studio_init_from_roster" ||
    action === "classroom_points_mutate" ||
    action === "classroom_points_redeem" ||
    action === "classroom_points_undo" ||
    action === "classroom_duty_toggle" ||
    action === "classroom_duty_swap" ||
    action === "classroom_seating_swap" ||
    action === "classroom_seating_toggle_lock" ||
    action === "classroom_seating_set_podium" ||
    action === "classroom_seating_configure_layout" ||
    action === "classroom_seating_confirm" ||
    action === "classroom_seating_assign" ||
    action === "classroom_comment_save" ||
    action === "classroom_comment_ai_generate" ||
    action === "classroom_mentor_sync_groups" ||
    action === "classroom_mentor_set_roles" ||
    action === "classroom_mentor_checkin" ||
    action === "classroom_mentor_undo" ||
    action === "classroom_mentor_push_comments";

  if (isClassroomStudioAction) {
    const collectWorkspaceStudentNames = async (targetClassName?: string): Promise<string[]> => {
      const names = new Set<string>();
      const { data: profRows } = await context.adminDb
        .from("student_profiles")
        .select("name, class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(800);
      for (const row of (profRows || []) as Array<{ name?: string; class_name?: string }>) {
        const n = String(row.name || "").trim();
        if (n.length >= 2) names.add(n);
      }
      let q = context.adminDb
        .from("classroom_studios")
        .select("kind, state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "seating", "comments", "duty"]);
      if (targetClassName) q = q.eq("class_name", targetClassName);
      const { data: stRows } = await q.limit(40);
      for (const row of (stRows || []) as Array<{ kind?: string; state_json?: Record<string, unknown> }>) {
        const st = row.state_json || {};
        const arr = Array.isArray(st.students) ? st.students : [];
        for (const item of arr) {
          if (item && typeof item === "object") {
            const n = String((item as Record<string, unknown>).name || "").trim();
            if (n.length >= 2) names.add(n);
          }
        }
        if (row.kind === "duty" && Array.isArray(st.slots)) {
          for (const sl of st.slots) {
            if (sl && typeof sl === "object" && Array.isArray((sl as Record<string, unknown>).assignments)) {
              for (const a of (sl as Record<string, unknown>).assignments as Array<Record<string, unknown>>) {
                const n = String(a?.name || "").trim();
                if (n.length >= 2) names.add(n);
              }
            }
          }
        }
      }
      return Array.from(names);
    };

    const loadAndMutateStudio = async (
      kind: ClassroomStudioKind,
      className: string,
      mutator: (state: Record<string, unknown>) => {
        state: Record<string, unknown>;
        extra?: Record<string, unknown>;
      },
      afterSave?: (nextState: Record<string, unknown>) => Promise<Record<string, unknown> | void>,
    ) => {
      const { data: existing, error: readErr } = await context.adminDb
        .from("classroom_studios")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", kind)
        .maybeSingle();
      if (readErr) throw new ApiError(500, "db_error", `读取班务数据失败：${readErr.message}`);
      if (!existing) throw new ApiError(404, "studio_not_found", `未找到 ${className} 的该项班务数据`);
      const row = existing as ClassroomStudioRow;
      const expectedRev = typeof body.expected_revision === "number" ? Math.trunc(body.expected_revision) : null;
      if (expectedRev !== null && row.revision !== expectedRev) {
        return json(
          {
            ok: false,
            error: "revision_conflict",
            code: "revision_conflict",
            message: "云端数据已有更新，请刷新后重试",
            current_revision: row.revision,
            external_send: false,
          },
          409,
        );
      }
      const { state: nextState, extra } = mutator(row.state_json || {});
      const { data: updated, error: updErr } = await context.adminDb
        .from("classroom_studios")
        .update({
          revision: row.revision + 1,
          state_json: nextState,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("studio_id", row.studio_id)
        .eq("revision", row.revision)
        .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
        .maybeSingle();
      if (updErr) throw new ApiError(500, "db_error", `保存班务数据失败：${updErr.message}`);
      if (!updated) {
        return json(
          {
            ok: false,
            error: "revision_conflict",
            code: "revision_conflict",
            message: "检测到并发修改，请刷新后重试",
            external_send: false,
          },
          409,
        );
      }
      let afterExtra: Record<string, unknown> = {};
      if (afterSave) {
        try {
          const r = await afterSave(nextState);
          if (r && typeof r === "object") afterExtra = r;
        } catch (rfxErr) {
          console.warn(`[classroom_studio:${kind}] afterSave reflex skipped:`, rfxErr);
        }
      }
      return json({
        ok: true,
        studio: updated,
        ...(extra || {}),
        ...afterExtra,
        external_send: false,
      });
    };

    try {
      const className = text(body.class_name, 64);
      if (!className) {
        throw new ApiError(400, "missing_class_name", "请指定班级名称");
      }

      if (action === "classroom_studio_upsert") {
        if (!isStudioKind(body.kind)) {
          throw new ApiError(400, "invalid_kind", "不支持的班务工具类型");
        }
        const kind = body.kind;
        const stateJson = body.state_json;
        if (!stateJson || typeof stateJson !== "object" || Array.isArray(stateJson)) {
          throw new ApiError(400, "invalid_state", "班务数据格式无效");
        }
        const rawBytes = new TextEncoder().encode(JSON.stringify(stateJson)).length;
        if (rawBytes > 2 * 1024 * 1024) {
          throw new ApiError(413, "payload_too_large", "单份班务数据不能超过 2 MB");
        }
        if (kind === "parent_meeting") {
          const knownNames = await collectWorkspaceStudentNames();
          const gate = checkZeroNameLeak(stateJson, knownNames);
          if (!gate.ok) {
            return json(
              {
                ok: false,
                error: "privacy_name_leak",
                code: "privacy_name_leak",
                message: `家长会数据检测到 ${gate.leakedCount} 处学生姓名，已拦截保存`,
                leaked_count: gate.leakedCount,
                external_send: false,
              },
              422,
            );
          }
        }
        const schemaVersion = typeof body.schema_version === "number"
          ? Math.max(1, Math.min(10, Math.trunc(body.schema_version)))
          : kind === "seating"
            ? 2
            : 1;
        const stateRec = stateJson as Record<string, unknown>;
        const snapRaw = text(body.snapshot_as_of, 32) ||
          text(stateRec.snapshotAsOf, 32) ||
          text(stateRec.generatedAt, 32) ||
          null;
        const source = text(body.source, 32) || "mobile_app";
        const studioId = makeStudioId(className, kind);

        const { data: existing } = await context.adminDb
          .from("classroom_studios")
          .select("revision")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .eq("kind", kind)
          .maybeSingle();
        const nextRev = existing ? Number(existing.revision || 1) + 1 : 1;

        const { data: saved, error: saveErr } = await context.adminDb
          .from("classroom_studios")
          .upsert(
            {
              workspace_id: context.workspaceId,
              studio_id: studioId,
              class_name: className,
              kind,
              schema_version: schemaVersion,
              revision: nextRev,
              source,
              snapshot_as_of: snapRaw,
              state_json: stateRec,
              updated_by: context.user.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "workspace_id,class_name,kind" },
          )
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .single();
        if (saveErr) throw new ApiError(500, "db_error", `写入班务数据失败：${saveErr.message}`);
        return json({
          ok: true,
          studio: {
            ...saved,
            staleness: kind === "parent_meeting" ? computeSnapshotStaleness(saved.snapshot_as_of) : null,
          },
          external_send: false,
        });
      }

      if (action === "classroom_studio_init_from_roster") {
        const { data: rosterRows, error: rErr } = await context.adminDb
          .from("student_profiles")
          .select("name")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .is("deleted_at", null)
          .order("name", { ascending: true })
          .limit(120);
        if (rErr) throw new ApiError(500, "db_error", `读取班级名册失败：${rErr.message}`);
        const names = (rosterRows || [])
          .map((r) => String((r as { name?: string }).name || "").trim())
          .filter(Boolean);
        if (names.length === 0) {
          throw new ApiError(400, "empty_roster", `未找到 ${className} 的学生名单`);
        }
        const kindsToInit = Array.isArray(body.kinds)
          ? body.kinds.filter((k): k is ClassroomStudioKind => isStudioKind(k))
          : [...VALID_STUDIO_KINDS];
        const createdKinds: string[] = [];
        for (const kind of kindsToInit) {
          const { data: exists } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", kind)
            .maybeSingle();
          if (exists) continue;
          const st = buildDefaultStudioFromRoster(className, kind, names);
          const { error: insErr } = await context.adminDb.from("classroom_studios").insert({
            workspace_id: context.workspaceId,
            studio_id: makeStudioId(className, kind),
            class_name: className,
            kind,
            schema_version: kind === "seating" ? 2 : 1,
            revision: 1,
            source: "edupi_roster",
            snapshot_as_of: new Date().toISOString().slice(0, 10),
            state_json: st,
            updated_by: context.user.id,
          });
          if (insErr) throw new ApiError(500, "db_error", `初始化 ${kind} 失败：${insErr.message}`);
          createdKinds.push(kind);
        }
        return json({ ok: true, class_name: className, created_kinds: createdKinds, student_count: names.length, external_send: false });
      }

      if (action === "classroom_points_mutate") {
        const scope = body.scope === "group" ? "group" : "student";
        const target = text(body.target, 64) || "";
        const targets = Array.isArray(body.targets)
          ? body.targets.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 80)
          : undefined;
        const delta = Number(body.delta);
        const reason = text(body.reason, 80) || "";
        return await loadAndMutateStudio(
          "points",
          className,
          (st) => ({
            state: mutatePointsState(st, { scope, target, targets, delta, reason }),
          }),
          async (nextState) => {
            const reflex = await runPointsReflexCloud(context.adminDb, context.workspaceId, {
              className,
              scope,
              target,
              targets,
              delta,
              reason,
              pointsState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_points_redeem") {
        const studentName = text(body.student_name, 64) || "";
        const rewardId = text(body.reward_id, 64) || undefined;
        const rewardName = text(body.reward_name, 64) || undefined;
        const cost = typeof body.cost === "number" ? body.cost : undefined;
        return await loadAndMutateStudio("points", className, (st) => ({
          state: redeemPointsReward(st, { studentName, rewardId, rewardName, cost }),
        }));
      }

      if (action === "classroom_points_undo") {
        const logId = text(body.log_id, 80) || undefined;
        return await loadAndMutateStudio("points", className, (st) => {
          const { state: next, undone } = undoPointsLastLog(st, logId);
          return { state: next, extra: { undone } };
        });
      }

      if (action === "classroom_duty_toggle") {
        const slotIndex = Number(body.slot_index);
        const done = typeof body.done === "boolean" ? body.done : undefined;
        const note = typeof body.note === "string" ? body.note : undefined;
        return await loadAndMutateStudio(
          "duty",
          className,
          (st) => ({
            state: toggleDutySlot(st, { slotIndex, done, note }),
          }),
          async (nextState) => {
            const reflex = await runDutyReflexCloud(context.adminDb, context.workspaceId, {
              className,
              slotIndex,
              done,
              note: note ?? null,
              dutyState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_duty_swap") {
        const indexA = Number(body.index_a);
        const indexB = Number(body.index_b);
        const reason = text(body.reason, 60) || undefined;
        return await loadAndMutateStudio("duty", className, (st) => ({
          state: swapDutySlots(st, { indexA, indexB, reason }),
        }));
      }

      if (action === "classroom_seating_swap") {
        const srcGi = Number(body.src_gi);
        const srcPos = Number(body.src_pos);
        const dstGi = Number(body.dst_gi);
        const dstPos = Number(body.dst_pos);
        const forceLocked = body.force_locked === true;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: swapSeatingPositions(st, { srcGi, srcPos, dstGi, dstPos, forceLocked }),
        }));
      }

      if (action === "classroom_seating_toggle_lock") {
        const studentName = text(body.student_name, 64) || "";
        if (!studentName) throw new ApiError(400, "missing_student", "请指定学生姓名");
        return await loadAndMutateStudio("seating", className, (st) => {
          const next = JSON.parse(JSON.stringify(st)) as Record<string, unknown>;
          const locked = new Set(Array.isArray(next.lockedNames) ? next.lockedNames.map((n) => String(n)) : []);
          if (locked.has(studentName)) locked.delete(studentName);
          else locked.add(studentName);
          next.lockedNames = Array.from(locked);
          return { state: next, extra: { locked: locked.has(studentName) } };
        });
      }

      if (action === "classroom_seating_set_podium") {
        const podiumPos = body.podium_pos === "top" ? "top" : "bottom";
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: { ...st, podiumPos },
        }));
      }

      if (action === "classroom_seating_configure_layout") {
        const layoutMode = body.layout_mode === "desk" ? "desk" : "group";
        const colsPerRow = typeof body.cols_per_row === "number" ? body.cols_per_row : undefined;
        const groupSize = typeof body.group_size === "number" ? body.group_size : undefined;
        const groupCount = typeof body.group_count === "number" ? body.group_count : undefined;
        const podiumPos = body.podium_pos === "top" || body.podium_pos === "bottom" ? body.podium_pos : undefined;
        const mode = body.mode === "clear" || body.mode === "balanced" ? body.mode : "preserve";
        const markConfirmed = body.mark_confirmed !== false;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: reconfigureSeatingLayout(st, {
            layoutMode,
            colsPerRow,
            groupSize,
            groupCount,
            podiumPos,
            mode,
            markConfirmed,
          }),
        }));
      }

      if (action === "classroom_seating_confirm") {
        const confirmed = body.confirmed !== false;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: confirmSeatingState(st, { confirmed }),
        }));
      }

      if (action === "classroom_seating_assign") {
        const studentIndex = Number(body.student_index);
        const dstGi = Number(body.dst_gi);
        const dstPos = Number(body.dst_pos);
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: assignSeatStudent(st, { studentIndex, dstGi, dstPos }),
        }));
      }

      if (action === "classroom_mentor_sync_groups") {
        const [{ data: seatRow }, { data: mentorRow }] = await Promise.all([
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "seating")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "mentor_pair")
            .maybeSingle(),
        ]);

        let nextState: Record<string, unknown>;
        const seatJson = seatRow?.state_json as Record<string, unknown> | undefined;
        if (seatJson && Array.isArray(seatJson.groups) && seatJson.groups.length > 0) {
          nextState = syncMentorGroupsFromSeating(
            (mentorRow?.state_json as Record<string, unknown>) || { className, version: 1, pairs: [], logs: [] },
            seatJson,
          );
        } else {
          const { data: rosterRows } = await context.adminDb
            .from("student_profiles")
            .select("name")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .is("deleted_at", null)
            .order("name", { ascending: true })
            .limit(120);
          const names = (rosterRows || [])
            .map((r) => String((r as { name?: string }).name || "").trim())
            .filter(Boolean);
          if (names.length === 0) {
            throw new ApiError(400, "empty_seating_and_roster", `请先完成 ${className} 座位分组或导入学生名单`);
          }
          nextState = buildDefaultStudioFromRoster(className, "mentor_pair", names);
          if (mentorRow?.state_json && Array.isArray((mentorRow.state_json as Record<string, unknown>).logs)) {
            nextState.logs = (mentorRow.state_json as Record<string, unknown>).logs;
          }
        }
        const nextRev = mentorRow ? Number(mentorRow.revision || 1) + 1 : 1;
        const { data: saved, error: saveErr } = await context.adminDb
          .from("classroom_studios")
          .upsert(
            {
              workspace_id: context.workspaceId,
              studio_id: mentorRow?.studio_id || makeStudioId(className, "mentor_pair"),
              class_name: className,
              kind: "mentor_pair",
              schema_version: 1,
              revision: nextRev,
              source: "seating_sync",
              snapshot_as_of: new Date().toISOString().slice(0, 10),
              state_json: nextState,
              updated_by: context.user.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "workspace_id,class_name,kind" },
          )
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .single();
        if (saveErr) throw new ApiError(500, "db_error", `同步师徒小组失败：${saveErr.message}`);
        return json({ ok: true, studio: saved, external_send: false });
      }

      if (action === "classroom_mentor_set_roles") {
        const groupIndex = Number(body.group_index);
        const mentors = Array.isArray(body.mentors)
          ? body.mentors.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 12)
          : [];
        const apprentices = Array.isArray(body.apprentices)
          ? body.apprentices.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 12)
          : undefined;
        return await loadAndMutateStudio("mentor_pair", className, (st) => ({
          state: setMentorGroupRoles(st, { groupIndex, mentors, apprentices }),
        }));
      }

      if (action === "classroom_mentor_checkin") {
        const groupIndex = Number(body.group_index);
        const rubricId = text(body.rubric_id, 32) || "help";
        const label = text(body.label, 32) || "师徒互助";
        const actor = body.actor === "mentor" || body.actor === "apprentice" ? body.actor : "both";
        const actorName = text(body.actor_name, 40) || "";
        const partnerName = text(body.partner_name, 40) || undefined;
        const topic = text(body.topic, 120) || undefined;
        const delta = typeof body.delta === "number" && Number.isFinite(body.delta) ? Math.round(body.delta) : 1;
        const syncPoints = body.sync_points === true && delta !== 0;

        let pointsLogId: string | undefined;
        let pointsSynced = false;
        if (syncPoints && actorName) {
          const { data: ptRow } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle();
          if (ptRow?.state_json) {
            try {
              const reasonText = topic ? `师徒·${label}：${topic.slice(0, 32)}` : `师徒·${label}`;
              const nextPt = mutatePointsState(ptRow.state_json as Record<string, unknown>, {
                scope: "student",
                target: actorName,
                delta,
                reason: reasonText,
              });
              const topLog = Array.isArray(nextPt.logs) ? (nextPt.logs[0] as { id?: string } | undefined) : undefined;
              const { error: ptErr } = await context.adminDb
                .from("classroom_studios")
                .update({
                  revision: Number(ptRow.revision || 1) + 1,
                  state_json: nextPt,
                  updated_by: context.user.id,
                  updated_at: new Date().toISOString(),
                })
                .eq("workspace_id", context.workspaceId)
                .eq("studio_id", ptRow.studio_id)
                .eq("revision", ptRow.revision);
              if (!ptErr) {
                pointsLogId = topLog?.id;
                pointsSynced = true;
              }
            } catch {
              // Student missing from points roster — still record mentor check-in cleanly
            }
          }
        }

        return await loadAndMutateStudio(
          "mentor_pair",
          className,
          (st) => {
            const { state: next, entry } = recordMentorCheckin(st, {
              groupIndex,
              rubricId,
              label,
              actor,
              actorName,
              partnerName,
              topic,
              delta: syncPoints ? delta : undefined,
              pointsLogId,
            });
            return { state: next, extra: { entry, points_synced: pointsSynced } };
          },
          async (nextState) => {
            const reflex = await runMentorCheckinReflexCloud(context.adminDb, context.workspaceId, {
              className,
              groupIndex,
              label,
              actorName,
              partnerName: partnerName || null,
              topic: topic || null,
              delta: typeof delta === "number" ? delta : null,
              pointsSynced,
              mentorState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_mentor_undo") {
        const logId = text(body.log_id, 80) || undefined;
        let linkedPointsLogId: string | undefined;
        const resp = await loadAndMutateStudio("mentor_pair", className, (st) => {
          const { state: next, undone } = undoMentorCheckin(st, logId);
          linkedPointsLogId = undone.pointsLogId;
          return { state: next, extra: { undone } };
        });
        if (resp.status === 200 && linkedPointsLogId && body.sync_points !== false) {
          const { data: ptRow } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle();
          if (ptRow?.state_json) {
            try {
              const { state: nextPt } = undoPointsLastLog(ptRow.state_json as Record<string, unknown>, linkedPointsLogId);
              await context.adminDb
                .from("classroom_studios")
                .update({
                  revision: Number(ptRow.revision || 1) + 1,
                  state_json: nextPt,
                  updated_by: context.user.id,
                  updated_at: new Date().toISOString(),
                })
                .eq("workspace_id", context.workspaceId)
                .eq("studio_id", ptRow.studio_id)
                .eq("revision", ptRow.revision);
            } catch {
              // Ignore if points log was already undone separately
            }
          }
        }
        return resp;
      }

      if (action === "classroom_mentor_push_comments") {
        const { data: mentorRow } = await context.adminDb
          .from("classroom_studios")
          .select("state_json")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .eq("kind", "mentor_pair")
          .maybeSingle();
        if (!mentorRow?.state_json) {
          throw new ApiError(404, "studio_not_found", `未找到 ${className} 的师徒提问记录`);
        }
        return await loadAndMutateStudio("comments", className, (commentState) => {
          const res = appendMentorEvidenceToComments(commentState, mentorRow.state_json as Record<string, unknown>);
          return {
            state: res.state,
            extra: { appended_count: res.appendedCount, touched_students: res.touchedStudents },
          };
        });
      }

      if (action === "classroom_comment_save") {
        const studentName = text(body.student_name, 64) || "";
        const comment = typeof body.comment === "string" ? body.comment : undefined;
        const approved = typeof body.approved === "boolean" ? body.approved : undefined;
        return await loadAndMutateStudio("comments", className, (st) => {
          const { state: next, lint } = saveStudentCommentState(st, { studentName, comment, approved });
          return { state: next, extra: { lint } };
        });
      }

      if (action === "classroom_comment_ai_generate") {
        const requestedNames = Array.isArray(body.student_names)
          ? body.student_names.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 10)
          : text(body.student_name, 64)
            ? [text(body.student_name, 64)]
            : [];
        if (requestedNames.length === 0) {
          throw new ApiError(400, "missing_student", "请指定至少 1 名学生（单批最多 10 名）");
        }
        const tone = body.tone === "strict" ? "strict" : "warm";
        const lengthMode = body.length === "short" ? "short" : "standard";
        const force = body.force === true;
        const extraHint = text(body.extra_hint, 120) || "";
        const targetRange = lengthMode === "short" ? "85–110 字" : "120–155 字";

        const [
          { data: commentRow, error: cErr },
          { data: ptRow },
          { data: mentorRow },
          { data: evRows },
          { data: skillRow },
        ] = await Promise.all([
          context.adminDb
            .from("classroom_studios")
            .select("*")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "comments")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "mentor_pair")
            .maybeSingle(),
          context.adminDb
            .from("student_events")
            .select("kind, summary, topic, observed_on, student_labels")
            .eq("workspace_id", context.workspaceId)
            .is("deleted_at", null)
            .order("observed_on", { ascending: false })
            .limit(120),
          context.adminDb
            .from("workspace_skills")
            .select("content")
            .eq("workspace_id", context.workspaceId)
            .eq("enabled", true)
            .ilike("skill_id", "%student-comments%")
            .limit(1)
            .maybeSingle(),
        ]);

        if (cErr) throw new ApiError(500, "db_error", `读取评语工作室失败：${cErr.message}`);
        if (!commentRow) throw new ApiError(404, "studio_not_found", `未找到 ${className} 的评语数据`);

        const row = commentRow as ClassroomStudioRow;
        const stateObj = (row.state_json || {}) as Record<string, unknown>;
        const allStudents = Array.isArray(stateObj.students)
          ? (stateObj.students as Array<Record<string, unknown>>)
          : [];

        const skippedApproved: string[] = [];
        const targetsToGen: Array<{ name: string; record: Record<string, unknown>; lowEvidence: boolean; packet: Record<string, unknown> }> = [];

        const ptStudents = Array.isArray((ptRow?.state_json as Record<string, unknown> | undefined)?.students)
          ? ((ptRow!.state_json as Record<string, unknown>).students as Array<Record<string, unknown>>)
          : [];
        const mentorLogs = Array.isArray((mentorRow?.state_json as Record<string, unknown> | undefined)?.logs)
          ? ((mentorRow!.state_json as Record<string, unknown>).logs as Array<Record<string, unknown>>)
          : [];
        const dbEvents = (evRows || []) as Array<{
          kind?: string;
          summary?: string;
          topic?: string;
          observed_on?: string;
          student_labels?: unknown;
        }>;

        for (const name of requestedNames) {
          const rec = allStudents.find((s) => String(s.name || "").trim() === name);
          if (!rec) continue;
          if (rec.approved === true && !force) {
            skippedApproved.push(name);
            continue;
          }
          const ev = (rec.evidence && typeof rec.evidence === "object" ? rec.evidence : {}) as Record<string, unknown>;
          const traits = Array.isArray(ev.traits) ? ev.traits.slice(0, 6) : [];
          const events = Array.isArray(ev.events) ? ev.events.slice(0, 8) : [];
          const insights = Array.isArray(ev.insights) ? ev.insights.slice(0, 4) : [];
          const trajectory = Array.isArray(ev.trajectory) ? ev.trajectory.slice(0, 4) : [];
          const strengths = Array.isArray(rec.strengths) ? rec.strengths.slice(0, 4) : [];
          const improvements = Array.isArray(rec.improvements) ? rec.improvements.slice(0, 4) : [];
          const extraEv = dbEvents
            .filter((e) => {
              if (!e.summary) return false;
              const labels = Array.isArray(e.student_labels) ? e.student_labels.map((x) => String(x || "")) : [];
              return labels.some((l) => l.includes(name)) || String(e.summary).includes(name);
            })
            .slice(0, 6)
            .map((e) => `${String(e.observed_on || "").slice(0, 10)} ${String(e.summary || "").slice(0, 80)}`);
          const ptRec = ptStudents.find((p) => String(p.name || "").trim() === name);
          const mLogs = mentorLogs
            .filter((m) => String(m.actorName || "") === name || String(m.partnerName || "") === name)
            .slice(0, 5)
            .map((m) => `${String(m.label || "")}${m.topic ? `(${String(m.topic).slice(0, 24)})` : ""}`);

          const factCount =
            traits.length +
            events.length +
            insights.length +
            trajectory.length +
            strengths.length +
            improvements.length +
            extraEv.length +
            mLogs.length +
            (Number(ptRec?.total || 0) !== 0 ? 1 : 0);

          targetsToGen.push({
            name,
            record: rec,
            lowEvidence: factCount < 2,
            packet: {
              name,
              strengths,
              improvements,
              progress: String(rec.progress || "").slice(0, 120),
              traits,
              events: [...events, ...extraEv].slice(0, 10),
              insights,
              trajectory,
              points_total: ptRec ? Number(ptRec.total || 0) : null,
              mentor_pair_records: mLogs,
              previous_draft: String(rec.comment || "").slice(0, 200) || null,
              low_evidence: factCount < 2,
            },
          });
        }

        if (targetsToGen.length === 0) {
          return json({
            ok: true,
            studio: row,
            generated: [],
            skipped_approved: skippedApproved,
            low_evidence_names: [],
            external_send: false,
          });
        }

        const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
        if (!llmCfg || !llmCfg.apiKey) {
          throw new ApiError(503, "llm_not_configured", "请先在「设置 → AI 模型与密钥」配置可用模型后再生成评语");
        }

        const skillGuide = String((skillRow as { content?: string } | null)?.content || "").slice(0, 1100);
        const toneInstruction =
          tone === "strict"
            ? "语气严谨务实、克制鼓励，指出具体可改进动作，不夸大。"
            : "语气温暖平实、像班主任面对面写给学生与家长的话，有具体画面感。";
        const systemPrompt = [
          "你是经验丰富的中学班主任，负责根据真实在校证据撰写个性化学生评语。",
          toneInstruction,
          `硬性要求：`,
          `1. 每条评语严格控制在 ${targetRange}（中文字符数）。`,
          `2. 严禁出现任何其他同学姓名（防串档）。`,
          `3. 严禁标签化/伤害性词语（笨、懒惰、差生、学渣、拖后腿、屡教不改、垫底等）。`,
          `4. 严禁套话与万能结尾（未来可期、再接再厉、更上一层楼、希望孩子越来越好、相信在老师和家长的共同努力下、如有任何问题欢迎随时联系、继续加油吧、表现优秀+态度认真叠词）。`,
          `5. 多名学生同时生成时，每条句式、开头、收尾必须明显不同，避免 2-gram 雷同。`,
          `6. 若某学生 low_evidence=true（证据偏少），严禁编造未提供的考试分数、奖项、职务或具体事件，只平实概括已有信息，并留出班主任补充空间。`,
          extraHint ? `7. 班主任本次补充要求：${extraHint}` : "",
          skillGuide ? `\n参考校本评语风格指南（节选）：\n${skillGuide}` : "",
          `\n必须严格输出 JSON 对象：{"comments":[{"name":"学生姓名","comment":"评语正文"}]}，不要输出 Markdown 代码块或多余解释。`,
        ]
          .filter(Boolean)
          .join("\n");

        const userPrompt = JSON.stringify(
          {
            class_name: className,
            term: String(stateObj.term || "当前学期"),
            students: targetsToGen.map((t) => t.packet),
          },
          null,
          0,
        );

        const isDeepSeek =
          llmCfg.baseUrl.toLowerCase().includes("deepseek") || llmCfg.modelId.toLowerCase().includes("deepseek");
        const callLlm = async (structured: boolean): Promise<Response> => {
          const payload: Record<string, unknown> = {
            model: llmCfg.modelId,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            temperature: extraHint ? 0.85 : 0.72,
            max_tokens: structured ? Math.max(2200, targetsToGen.length * 420) : Math.max(4096, targetsToGen.length * 600),
          };
          if (structured) {
            payload.response_format = { type: "json_object" };
            if (isDeepSeek) payload.thinking = { type: "disabled" };
          }
          return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "EduPi-Cloud-Runtime/2.0",
              Authorization: `Bearer ${llmCfg.apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(55_000),
          });
        };

        let llmResp = await callLlm(true);
        if (llmResp.status === 400) {
          llmResp = await callLlm(false);
        }
        if (!llmResp.ok) {
          const errTxt = await llmResp.text().catch(() => "");
          throw new ApiError(502, "comment_llm_failed", `AI 生成评语失败 (HTTP ${llmResp.status}): ${errTxt.slice(0, 120)}`);
        }
        const llmData = (await llmResp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = String(llmData.choices?.[0]?.message?.content || "").trim();
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();

        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(cleaned) as Record<string, unknown>;
        } catch {
          const start = cleaned.indexOf("{");
          const end = cleaned.lastIndexOf("}");
          if (start >= 0 && end > start) {
            parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
          }
        }
        if (!parsed) {
          throw new ApiError(502, "comment_llm_invalid_json", "AI 返回格式异常，请重试");
        }

        const outMap = new Map<string, string>();
        if (Array.isArray(parsed.comments)) {
          for (const item of parsed.comments) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            const n = String(rec.name || "").trim();
            const c = String(rec.comment || "").trim();
            if (n && c) outMap.set(n, c);
          }
        } else if (typeof parsed.comment === "string" && targetsToGen.length === 1) {
          outMap.set(targetsToGen[0].name, parsed.comment.trim());
        }

        let nextState = stateObj;
        const generated: Array<{ name: string; comment: string; low_evidence: boolean; lint: unknown }> = [];
        const lowEvidenceNames: string[] = [];
        for (const t of targetsToGen) {
          const genText = outMap.get(t.name);
          if (!genText) continue;
          const res = applyAiGeneratedCommentDraft(nextState, {
            studentName: t.name,
            comment: genText,
            force,
            lowEvidence: t.lowEvidence,
          });
          nextState = res.state;
          if (!res.skippedApproved) {
            if (t.lowEvidence) lowEvidenceNames.push(t.name);
            generated.push({
              name: t.name,
              comment: genText,
              low_evidence: t.lowEvidence,
              lint: res.lint,
            });
          } else {
            skippedApproved.push(t.name);
          }
        }

        const { data: updated, error: updErr } = await context.adminDb
          .from("classroom_studios")
          .update({
            revision: row.revision + 1,
            state_json: nextState,
            updated_by: context.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("studio_id", row.studio_id)
          .eq("revision", row.revision)
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .maybeSingle();
        if (updErr) throw new ApiError(500, "db_error", `保存 AI 评语草稿失败：${updErr.message}`);
        if (!updated) {
          return json(
            {
              ok: false,
              error: "revision_conflict",
              code: "revision_conflict",
              message: "评语数据已有并发更新，请刷新后重试",
              external_send: false,
            },
            409,
          );
        }
        return json({
          ok: true,
          studio: updated,
          generated,
          skipped_approved: skippedApproved,
          low_evidence_names: lowEvidenceNames,
          external_send: false,
        });
      }
    } catch (err) {
      if (err instanceof StudioLogicError) {
        return json(
          {
            ok: false,
            error: err.code,
            code: err.code,
            message: err.message,
            ...(err.details || {}),
            external_send: false,
          },
          err.status,
        );
      }
      throw err;
    }
  }

  // ---- M73 L4 Event-Driven Homework Action Chains & Agent Bucket Space Actions ----
  if (action === "l4_detect_zhixue_chains") {
    const maxReports = typeof body.max_reports === "number" ? Math.trunc(body.max_reports) : 3;
    const sendPush = body.send_push === true;
    const syncRes = await syncZhixueHomeworkChainsForWorkspace(context.adminDb, context.workspaceId, {
      maxReports,
      sendPush,
    });
    const { data: chains } = await context.adminDb
      .from("l4_action_chains")
      .select("chain_id,trigger_kind,source_ref,class_name,subject_name,title,summary,status,priority,facts_json,proposals_json,next_followup_at,notified_at,resolved_at,created_at,updated_at")
      .eq("workspace_id", context.workspaceId)
      .order("updated_at", { ascending: false })
      .limit(30);
    return json({
      ok: true,
      created_count: syncRes.createdCount,
      total_chains: syncRes.totalChains,
      latest_title: syncRes.latestTitle,
      chains: chains || [],
      external_send: false,
    });
  }

  if (
    action === "l4_execute_proposal" ||
    action === "l4_undo_proposal" ||
    action === "l4_skip_proposal" ||
    action === "l4_update_chain_status"
  ) {
    const chainId = text(body.chain_id, 80);
    if (!chainId) throw new ApiError(400, "missing_chain_id", "请指定联动记录 ID");
    const { data: chainRow, error: cErr } = await context.adminDb
      .from("l4_action_chains")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("chain_id", chainId)
      .maybeSingle();
    if (cErr) throw new ApiError(500, "db_error", `读取联动记录失败：${cErr.message}`);
    if (!chainRow) throw new ApiError(404, "chain_not_found", "未找到该条作业联动记录");

    const recordFeedback = async (proposalKind: string, outcome: "accepted" | "skipped" | "undone") => {
      const { data: prev } = await context.adminDb
        .from("l4_feedback_weights")
        .select("accepted_count,skipped_count,undone_count,weight")
        .eq("workspace_id", context.workspaceId)
        .eq("proposal_kind", proposalKind)
        .maybeSingle();
      const nextWeight = computeNextFeedbackWeight(Number(prev?.weight ?? 1.0), outcome);
      await context.adminDb.from("l4_feedback_weights").upsert(
        {
          workspace_id: context.workspaceId,
          proposal_kind: proposalKind,
          accepted_count: Number(prev?.accepted_count || 0) + (outcome === "accepted" ? 1 : 0),
          skipped_count: Number(prev?.skipped_count || 0) + (outcome === "skipped" ? 1 : 0),
          undone_count: Number(prev?.undone_count || 0) + (outcome === "undone" ? 1 : 0),
          weight: nextWeight,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,proposal_kind" },
      );
    };

    if (action === "l4_update_chain_status") {
      const nextStatus = text(body.status, 32);
      const valid = new Set(["in_progress", "follow_up_due", "resolved", "dismissed"]);
      if (!nextStatus || !valid.has(nextStatus)) {
        throw new ApiError(400, "invalid_status", "不支持的状态值");
      }
      const nextFollow =
        typeof body.next_followup_at === "string" && body.next_followup_at.trim()
          ? body.next_followup_at.trim()
          : nextStatus === "follow_up_due"
            ? new Date(Date.now() + 14 * 3_600_000).toISOString()
            : null;
      const { data: updated, error: uErr } = await context.adminDb
        .from("l4_action_chains")
        .update({
          status: nextStatus,
          next_followup_at: nextFollow,
          resolved_at: nextStatus === "resolved" ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("chain_id", chainId)
        .select("*")
        .single();
      if (uErr) throw new ApiError(500, "db_error", `更新状态失败：${uErr.message}`);
      return json({ ok: true, chain: updated, external_send: false });
    }

    const proposalId = text(body.proposal_id, 48) as ProposalKind;
    const proposals = Array.isArray(chainRow.proposals_json)
      ? (JSON.parse(JSON.stringify(chainRow.proposals_json)) as HomeworkProposalItem[])
      : [];
    const prop = proposals.find((p) => p.id === proposalId);
    if (!prop) throw new ApiError(404, "proposal_not_found", "未找到该联动项");

    const facts = (chainRow.facts_json || {}) as HomeworkScanFacts;
    const className = String(chainRow.class_name || facts.class_name || "").trim();

    if (action === "l4_skip_proposal") {
      prop.status = "skipped";
      prop.applied_at = new Date().toISOString();
      await recordFeedback(proposalId, "skipped");
      const { data: updated } = await context.adminDb
        .from("l4_action_chains")
        .update({ proposals_json: proposals, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("chain_id", chainId)
        .select("*")
        .single();
      return json({ ok: true, chain: updated, external_send: false });
    }

    if (action === "l4_undo_proposal") {
      if (proposalId !== "sync_points") {
        throw new ApiError(400, "undo_unsupported", "当前仅支持撤销积分联动入账");
      }
      const batchId = `hw:${facts.homework_id || chainId}`;
      const { data: ptsRow } = await context.adminDb
        .from("classroom_studios")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", "points")
        .maybeSingle();
      if (!ptsRow) throw new ApiError(404, "studio_not_found", `未找到 ${className} 积分表`);
      const { state: nextPts, revertedCount } = undoHomeworkPointsBatch(
        (ptsRow.state_json || {}) as Record<string, unknown>,
        batchId,
      );
      if (revertedCount > 0) {
        await context.adminDb
          .from("classroom_studios")
          .update({
            revision: Number(ptsRow.revision || 1) + 1,
            state_json: nextPts,
            updated_by: context.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("studio_id", ptsRow.studio_id);
      }
      prop.status = "undone";
      prop.result = { reverted_count: revertedCount, undone_at: new Date().toISOString() };
      await recordFeedback(proposalId, "undone");
      const { data: updated } = await context.adminDb
        .from("l4_action_chains")
        .update({ proposals_json: proposals, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("chain_id", chainId)
        .select("*")
        .single();
      return json({ ok: true, chain: updated, reverted_count: revertedCount, external_send: false });
    }

    // action === "l4_execute_proposal"
    const opts = (body.options && typeof body.options === "object" ? body.options : {}) as Record<string, unknown>;
    let execResult: Record<string, unknown> = {};
    let fileCardOut: string | null = null;

    if (proposalId === "sync_points") {
      const batchId = `hw:${facts.homework_id || chainId}`;
      const { data: ptsRow } = await context.adminDb
        .from("classroom_studios")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", "points")
        .maybeSingle();
      let studioRow = ptsRow as ClassroomStudioRow | null;
      if (!studioRow) {
        const allNames = [
          ...(facts.excellent_students || []),
          ...(facts.ok_students || []),
          ...(facts.focus_students || []),
          ...(facts.retry_students || []),
          ...(facts.missing_students || []),
        ].map((s) => s.name);
        const initState = buildDefaultStudioFromRoster(className, "points", allNames);
        const { data: created, error: insErr } = await context.adminDb
          .from("classroom_studios")
          .insert({
            workspace_id: context.workspaceId,
            studio_id: makeStudioId(className, "points"),
            class_name: className,
            kind: "points",
            schema_version: 1,
            revision: 1,
            source: "l4_homework_chain",
            snapshot_as_of: facts.snapshot_date || new Date().toISOString().slice(0, 10),
            state_json: initState,
            updated_by: context.user.id,
          })
          .select("*")
          .single();
        if (insErr) throw new ApiError(500, "db_error", `初始化积分表失败：${insErr.message}`);
        studioRow = created as ClassroomStudioRow;
      }
      const applied = applyHomeworkPointsBatch(studioRow.state_json || {}, {
        batchId,
        homeworkTitle: facts.homework_title || String(chainRow.title),
        facts,
        excellentDelta: typeof opts.excellent_delta === "number" ? opts.excellent_delta : 2,
        onTimeDelta: typeof opts.on_time_delta === "number" ? opts.on_time_delta : 1,
        missingDelta: typeof opts.missing_delta === "number" ? opts.missing_delta : -1,
        includeOnTime: opts.include_on_time === true,
        excludedNames: Array.isArray(opts.excluded_names)
          ? opts.excluded_names.map((x) => String(x || ""))
          : [],
      });
      if (applied.appliedCount > 0) {
        const { error: uErr } = await context.adminDb
          .from("classroom_studios")
          .update({
            revision: Number(studioRow.revision || 1) + 1,
            state_json: applied.state,
            updated_by: context.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("studio_id", studioRow.studio_id);
        if (uErr) throw new ApiError(500, "db_error", `写入积分失败：${uErr.message}`);
      }
      execResult = {
        batch_id: batchId,
        applied_count: applied.appliedCount,
        unmatched_count: applied.unmatchedCount,
        summary: applied.summaryLine,
      };
    } else if (proposalId === "append_comment_evidence") {
      const { data: cmRow } = await context.adminDb
        .from("classroom_studios")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", "comments")
        .maybeSingle();
      if (!cmRow) {
        throw new ApiError(404, "studio_not_found", `未找到 ${className} 评语素材库，请先在班务工具初始化`);
      }
      const { state: nextCm, updatedStudents } = appendHomeworkEvidenceToComments(
        (cmRow.state_json || {}) as Record<string, unknown>,
        facts,
      );
      if (updatedStudents > 0) {
        await context.adminDb
          .from("classroom_studios")
          .update({
            revision: Number(cmRow.revision || 1) + 1,
            state_json: nextCm,
            updated_by: context.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("studio_id", cmRow.studio_id);
      }
      execResult = { updated_students: updatedStudents, summary: `已沉淀 ${updatedStudents} 名学生本次作业证据` };
    } else if (proposalId === "refresh_meeting_snapshot") {
      const [snapsRes, prevPmRes, profRes] = await Promise.all([
        context.adminDb
          .from("zhixue_snapshots")
          .select("snapshot_key,class_name,subject_name,synced_at,reports_json,students_json,weak_points_json")
          .eq("workspace_id", context.workspaceId)
          .order("updated_at", { ascending: false })
          .limit(3),
        context.adminDb
          .from("classroom_studios")
          .select("*")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .eq("kind", "parent_meeting")
          .maybeSingle(),
        context.adminDb
          .from("student_profiles")
          .select("name")
          .eq("workspace_id", context.workspaceId)
          .is("deleted_at", null)
          .limit(500),
      ]);
      const snap = ((snapsRes.data || []) as unknown as ZhixueSnapshotInput[]).find(
        (s) => Array.isArray(s.reports_json) && s.reports_json.length > 0,
      );
      if (!snap) throw new ApiError(404, "snapshot_not_found", "暂无可用的智学网快照");
      const allNames = Array.from(
        new Set([
          ...((profRes.data || []) as Array<{ name?: string }>).map((r) => String(r.name || "").trim()),
          ...(snap.students_json || []).map((s) => String(s.name || "").trim()),
        ].filter((n) => n.length >= 2)),
      );
      const nextPm = buildZeroNameMeetingSummaryFromZhixue(
        snap,
        className,
        allNames,
        (prevPmRes.data?.state_json as Record<string, unknown> | undefined) || null,
      );
      const nextSnapDate = String(nextPm.snapshotAsOf || new Date().toISOString().slice(0, 10));
      const nextRev = prevPmRes.data ? Number(prevPmRes.data.revision || 1) + 1 : 1;
      await context.adminDb.from("classroom_studios").upsert(
        {
          workspace_id: context.workspaceId,
          studio_id: makeStudioId(className, "parent_meeting"),
          class_name: className,
          kind: "parent_meeting",
          schema_version: 1,
          revision: nextRev,
          source: "zhixue_l4_refresh",
          snapshot_as_of: nextSnapDate,
          state_json: nextPm,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,class_name,kind" },
      );
      execResult = {
        snapshot_as_of: nextSnapDate,
        valid_hw: nextPm.validHw,
        submit_rate: nextPm.submitRate,
        zero_name_verified: true,
        summary: `家长会汇总已刷新至 ${nextSnapDate}（零姓名校验通过）`,
      };
    } else if (proposalId === "create_followup_task") {
      const shanghaiTomorrow = new Date(Date.now() + (24 + 8) * 3_600_000).toISOString().slice(0, 10);
      const taskTitle = `跟进 ${className}「${facts.homework_title || "作业"}」未交 ${facts.missing_count || 0} 人 / 待订正 ${(facts.retry_students || []).length} 人`;
      const remindAt = `${shanghaiTomorrow}T07:45:00+08:00`;
      const dedupeKey = `l4-hw-followup:${chainId}`;
      const remId = `rem-l4-${chainId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`;
      const { data: remRow, error: remErr } = await context.adminDb
        .from("reminder_notifications")
        .upsert(
          {
            workspace_id: context.workspaceId,
            reminder_id: remId,
            task_id: null,
            session_id: null,
            title: taskTitle,
            body: `${facts.missing_count || 0} 人未交，${(facts.retry_students || []).length} 人得分率低于 60%，课前复核。`,
            due_at: remindAt,
            dedupe_key: dedupeKey,
          },
          { onConflict: "workspace_id,dedupe_key" },
        )
        .select("reminder_id,due_at")
        .single();
      if (remErr) {
        throw new ApiError(500, "db_error", `写入复核提醒失败：${remErr.message}`);
      }
      execResult = {
        reminder_id: remRow?.reminder_id || remId,
        due_date: shanghaiTomorrow,
        remind_at: remindAt,
        title: taskTitle,
        summary: `已安排 ${shanghaiTomorrow} 07:45 课前复核提醒`,
      };
    } else if (proposalId === "parent_drafts") {
      execResult = {
        draft_count: Array.isArray(prop.payload?.drafts) ? prop.payload.drafts.length : 0,
        external_send: false,
        summary: "草稿已标记查看（仅复制使用，不自动发送）",
      };
    } else if (proposalId === "generate_variant_pdf") {
      const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
      if (!llmCfg?.apiKey) {
        throw new ApiError(402, "byok_required", "请先在设置中配置模型 API Key 后再生成变式巩固卷 PDF");
      }
      const topics = Array.isArray(prop.payload?.topics)
        ? (prop.payload.topics as string[]).filter(Boolean)
        : (facts.weak_topics || []).slice(0, 3).map((t) => t.topic);
      const docTitle = `${className}「${facts.homework_title || "今日作业"}」错题变式巩固小练`;
      // Also pull up to 3 relevant archived snippets from Agent Bucket knowledge index as real reference material!
      const topicQuery = topics.join(" ") || facts.homework_title || "一元一次方程";
      const { data: bRows } = await context.adminDb
        .from("bucket_file_index")
        .select("object_id,workspace_id,space_id,folder,title,file_name,storage_key,ext,mime_type,size_bytes,sha256,is_duplicate,duplicate_of_key,formula_count,page_count,status,previous_folder,trashed_at,version_num,tags_json,preview_snippet,extracted_text,chunk_count,chunks_json,indexed_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("status", "active")
        .limit(80);
      const refHits = searchBucketIndexRows((bRows || []) as unknown as BucketIndexedFile[], topicQuery, { limit: 2 });
      const refText = refHits
        .map((h) => `【云空间参考原卷：${h.title}】\n${h.matched_snippet}`)
        .join("\n\n");
      const wfRes = await callDocStudioStream(
        "/workflow/teaching-doc",
        {
          workspace_id: context.workspaceId,
          title: docTitle,
          topic: topicQuery,
          subject: facts.subject_name || "数学",
          class_name: className,
          output_format: "latex_pdf",
          template_category: "homework",
          reference_material: refText,
          request_prompt: `围绕今日智学网作业「${facts.homework_title}」薄弱点（${topics.join("、") || "基础巩固"}）出 6 道分层变式巩固题（基础 3 + 巩固 2 + 提升 1），每道计算/方程题务必给出可验算的 verify_py，纯黑白 A4 印刷风，解答题留 5–7 行纯空行不画横线，默认不加「解：」，答案另起一页。`,
          requirements: `围绕今日智学网作业「${facts.homework_title}」薄弱点（${topics.join("、") || "基础巩固"}）出 6 道分层变式巩固题（基础 3 + 巩固 2 + 提升 1），每道计算/方程题务必给出可验算的 verify_py，纯黑白 A4 印刷风，解答题留 5–7 行纯空行不画横线，默认不加「解：」，答案另起一页。`,
          no_essay_underlines: true,
          add_solve_prefix: false,
          llm_cfg: {
            base_url: llmCfg.baseUrl,
            api_key: llmCfg.apiKey,
            model_id: llmCfg.modelId,
          },
        },
        undefined,
        175_000,
      );
      if (!wfRes || wfRes.ok !== true) {
        throw new ApiError(502, "doc_generate_failed", String(wfRes?.error || "生成变式巩固卷 PDF 失败"));
      }
      const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
      let signedUrl: string | null = typeof wfRes.download_url === "string" ? wfRes.download_url : null;
      const objKey = typeof wfRes.storage_path === "string" ? wfRes.storage_path : null;
      if (objKey) {
        const scoped = await createWorkspaceScopedSignedUrl({
          adminClient: context.adminClient,
          workspaceId: context.workspaceId,
          storagePath: objKey,
          expiresInSeconds: 60 * 60 * 12,
          publicBase,
        });
        if (scoped) signedUrl = scoped;
      }
      fileCardOut = typeof wfRes.file_card === "string" ? wfRes.file_card : null;
      execResult = {
        artifact_id: wfRes.artifact_id || null,
        storage_path: objKey,
        file_name: wfRes.file_name || `${docTitle}.pdf`,
        page_count: wfRes.page_count || 1,
        signed_url: signedUrl,
        summary: `已生成 ${wfRes.page_count || 1} 页黑白印刷 PDF`,
      };
    }

    prop.status = "applied";
    prop.result = execResult;
    prop.applied_at = new Date().toISOString();
    await recordFeedback(proposalId, "accepted");

    const nextChainStatus =
      proposalId === "create_followup_task"
        ? "follow_up_due"
        : chainRow.status === "detected" || chainRow.status === "notified"
          ? "in_progress"
          : chainRow.status;

    const { data: updated, error: upErr } = await context.adminDb
      .from("l4_action_chains")
      .update({
        status: nextChainStatus,
        proposals_json: proposals,
        next_followup_at:
          proposalId === "create_followup_task" && typeof execResult.remind_at === "string"
            ? execResult.remind_at
            : chainRow.next_followup_at,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", context.workspaceId)
      .eq("chain_id", chainId)
      .select("*")
      .single();
    if (upErr) throw new ApiError(500, "db_error", `保存联动结果失败：${upErr.message}`);

    return json({
      ok: true,
      chain: updated,
      result: execResult,
      file_card: fileCardOut,
      external_send: false,
    });
  }

  // ---- M80 Ingest Reflex endpoints (manual observation / document intake + one-tap safe execution) ----
  if (action === "reflex_evaluate") {
    const source = text(body.source, 32) || "student_event";
    if (source === "document") {
      const docText = typeof body.text === "string" ? body.text.trim().slice(0, 12000) : "";
      if (!docText) {
        throw new ApiError(400, "missing_text", "请提供文档或通知正文");
      }
      const reflex = evaluateDocumentIntakeReflex({
        title: text(body.title, 160) || null,
        fileName: text(body.file_name, 160) || null,
        text: docText,
        className: text(body.class_name, 64) || null,
        sourceRef: text(body.source_ref, 120) || null,
      });
      if (reflex.level === "action") {
        await persistReflexActionChainIfNeeded(context.adminDb, context.workspaceId, reflex);
      }
      return json({ ok: true, reflex, external_send: false });
    }
    const summary = text(body.summary, 600);
    if (!summary) {
      throw new ApiError(400, "missing_summary", "请提供观察内容");
    }
    const studentIds = Array.isArray(body.student_ids)
      ? body.student_ids.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const studentNames = Array.isArray(body.student_names)
      ? body.student_names.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const reflex = await runStudentEventReflexCloud(context.adminDb, context.workspaceId, {
      eventId: text(body.event_id, 80) || null,
      studentIds,
      studentNames,
      className: text(body.class_name, 64) || null,
      kind: text(body.kind, 32) || "interaction",
      summary,
      topic: text(body.topic, 120) || null,
      observedOn: text(body.observed_on, 20) || null,
    });
    return json({ ok: true, reflex, external_send: false });
  }

  if (action === "reflex_execute_action") {
    const kind = text(body.kind, 48);
    if (!kind) {
      throw new ApiError(400, "missing_kind", "请指定要执行的建议动作类型");
    }
    const payload =
      body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
    try {
      const exec = await executeReflexActionCloud(context.adminDb, context.workspaceId, context.user.id, {
        kind,
        payload,
        chainId: text(body.chain_id, 80) || null,
        proposalId: text(body.proposal_id, 80) || null,
      });
      return json(exec.body, exec.status);
    } catch (err) {
      if (err instanceof StudioLogicError) {
        return json({ ok: false, error: err.code, message: err.message, external_send: false }, err.status);
      }
      throw err;
    }
  }

  // ---- M82-A Batch multi-intent homeroom intake (text / voice_asr transcript -> preview -> commit + reflex) ----
  if (action === "batch_intake_parse") {
    const rawText = typeof body.text === "string" ? body.text.trim().slice(0, 2000) : "";
    if (!rawText) {
      throw new ApiError(400, "missing_text", "请先输入或说出要记录的班务内容");
    }
    const defaultClassName = text(body.default_class_name, 64) || null;
    const useLlmFallback = body.use_llm_fallback === true;

    const [rosterRes, studioRes, uiCfgRes] = await Promise.all([
      context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(400),
      context.adminDb
        .from("classroom_studios")
        .select("class_name,kind,state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "duty"])
        .limit(40),
      context.adminDb
        .from("workspace_ui_config")
        .select("config_json")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);

    const roster: BatchRosterStudent[] = Array.isArray(rosterRes.data)
      ? (rosterRes.data as BatchRosterStudent[])
      : [];
    const groupNamesByClass: Record<string, string[]> = {};
    const dutySlots: BatchDutySlotHint[] = [];

    for (const row of (studioRes.data || []) as Array<{
      class_name?: string;
      kind?: string;
      state_json?: Record<string, unknown>;
    }>) {
      const cls = String(row.class_name || "").trim();
      if (!cls || !row.state_json) continue;
      if (row.kind === "points" && Array.isArray(row.state_json.students)) {
        const gs = new Set<string>();
        for (const st of row.state_json.students as Array<{ group?: string }>) {
          const g = String(st?.group || "").trim();
          if (g) gs.add(g);
        }
        if (gs.size > 0) groupNamesByClass[cls] = Array.from(gs);
      }
      if (row.kind === "duty" && Array.isArray(row.state_json.slots)) {
        (row.state_json.slots as Array<{ date?: string; unit?: string; done?: boolean; note?: string }>).forEach(
          (sl, idx) => {
            const dt = String(sl?.date || "").trim();
            if (/^\d{4}-\d{2}-\d{2}$/u.test(dt)) {
              dutySlots.push({
                class_name: cls,
                slot_index: idx,
                date: dt,
                unit: typeof sl.unit === "string" ? sl.unit : undefined,
                done: Boolean(sl.done),
                note: typeof sl.note === "string" ? sl.note : undefined,
              });
            }
          },
        );
      }
    }

    const uiCfg = normalizeWorkspaceUiConfig(uiCfgRes.data?.config_json);
    const mentorEnabled = uiCfg.enabled_modules?.mentor_pair === true;
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

    let parsed = parseBatchHomeroomIntake({
      text: rawText,
      roster,
      defaultClassName,
      nowIso: todayIso,
      groupNamesByClass,
      dutySlots,
      mentorEnabled,
    });

    if (useLlmFallback && parsed.unparsed_clauses.some((c) => c.length >= 6)) {
      try {
        const cloudCfg = await resolveCloudLlmConfig(
          context.adminDb,
          context.workspaceId,
          context.user.email,
        );
        if (cloudCfg?.apiKey) {
          parsed = await enrichBatchIntakeWithLlmFallback({
            baseResult: parsed,
            roster,
            defaultClassName,
            nowIso: todayIso,
            cloudCfg: {
              baseUrl: cloudCfg.baseUrl,
              apiKey: cloudCfg.apiKey,
              modelId: cloudCfg.modelId,
            },
          });
        }
      } catch {
        // Keep deterministic result on optional fallback failure
      }
    }

    const availableClasses = Array.from(
      new Set(roster.map((s) => (s.class_name ? s.class_name.trim() : "")).filter(Boolean)),
    );
    return json({ ...parsed, available_classes: availableClasses });
  }

  // ---- M84-C Photo/Sheet OCR -> Deterministic Batch Homeroom Intake Preview ----
  if (action === "batch_intake_parse_photo") {
    const rawDataUrl = typeof body.image_data_url === "string" ? body.image_data_url.trim() : "";
    const rawB64 = typeof body.image_base64 === "string" ? body.image_base64.trim() : "";
    const rawMime = text(body.mime_type, 40) || "image/jpeg";
    const safeMime = /^image\/(?:jpeg|jpg|png|webp)$/iu.test(rawMime) ? rawMime.toLowerCase() : "image/jpeg";
    const imageDataUrl = rawDataUrl
      ? rawDataUrl
      : rawB64
        ? `data:${safeMime};base64,${rawB64}`
        : "";

    if (!imageDataUrl || !/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/iu.test(imageDataUrl)) {
      throw new ApiError(400, "missing_image", "请先拍摄或选择一张清晰的作业表、成绩单或请假条图片");
    }
    if (imageDataUrl.length > 6_000_000) {
      throw new ApiError(413, "image_too_large", "图片过大，请压缩或重新拍摄后再试");
    }

    // Strict BYOK / Owner policy check (never leak server vision quota to unconfigured beta accounts)
    const cloudCfg = await resolveCloudLlmConfig(
      context.adminDb,
      context.workspaceId,
      context.user.email,
    );
    if (!cloudCfg?.apiKey) {
      throw new ApiError(
        402,
        "byok_required",
        "请先在「设置 → AI 模型」中配置您自己的模型 API Key 后再使用拍照识别。",
      );
    }

    const defaultClassName = text(body.default_class_name, 64) || null;
    const hint = text(body.hint, 160) ||
      "这是一张班主任日常记录图片（作业缺交表、小测成绩单、值日表或请假条）。请逐行准确提取学生姓名、班级、分数、缺交/表扬/请假/扣加分事实，严禁编造图片中不存在的学生姓名。";

    let ocrText = "";
    if (cloudCfg.source === "server_default") {
      ocrText = await ocrImagesWithQwenVision([imageDataUrl], hint);
    } else {
      try {
        const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cloudCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cloudCfg.modelId,
            temperature: 0.1,
            max_tokens: 1800,
            messages: [
              {
                role: "system",
                content:
                  "你是高精度班务图片 OCR 助手。请忠实提取图片中的学生姓名、缺交/请假/分数/扣加分与通知事实，表格按 Markdown 表格输出，严禁编造。",
              },
              {
                role: "user",
                content: [
                  { type: "text", text: hint },
                  { type: "image_url", image_url: { url: imageDataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (resp.ok) {
          const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          ocrText = String(j?.choices?.[0]?.message?.content || "").trim().slice(0, 8000);
        }
      } catch {
        ocrText = "";
      }
    }

    if (!ocrText) {
      throw new ApiError(
        422,
        "photo_ocr_empty",
        "未能识别出图片中的清晰文字，请调整光线后重拍，或改用语音/文字输入。",
      );
    }

    const normalizedText = normalizePhotoOcrToIntakeText(ocrText);
    const [rosterRes, studioRes, uiCfgRes] = await Promise.all([
      context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(400),
      context.adminDb
        .from("classroom_studios")
        .select("class_name,kind,state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "duty"])
        .limit(40),
      context.adminDb
        .from("workspace_ui_config")
        .select("config_json")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);

    const roster: BatchRosterStudent[] = Array.isArray(rosterRes.data)
      ? (rosterRes.data as BatchRosterStudent[])
      : [];
    const groupNamesByClass: Record<string, string[]> = {};
    const dutySlots: BatchDutySlotHint[] = [];
    for (const row of (studioRes.data || []) as Array<{
      class_name?: string;
      kind?: string;
      state_json?: Record<string, unknown>;
    }>) {
      const cls = String(row.class_name || "").trim();
      if (!cls || !row.state_json) continue;
      if (row.kind === "points" && Array.isArray(row.state_json.students)) {
        const gs = new Set<string>();
        for (const st of row.state_json.students as Array<{ group?: string }>) {
          const g = String(st?.group || "").trim();
          if (g) gs.add(g);
        }
        if (gs.size > 0) groupNamesByClass[cls] = Array.from(gs);
      }
      if (row.kind === "duty" && Array.isArray(row.state_json.slots)) {
        (row.state_json.slots as Array<{ date?: string; unit?: string; done?: boolean; note?: string }>).forEach(
          (sl, idx) => {
            const dt = String(sl?.date || "").trim();
            if (/^\d{4}-\d{2}-\d{2}$/u.test(dt)) {
              dutySlots.push({
                class_name: cls,
                slot_index: idx,
                date: dt,
                unit: typeof sl.unit === "string" ? sl.unit : undefined,
                done: Boolean(sl.done),
                note: typeof sl.note === "string" ? sl.note : undefined,
              });
            }
          },
        );
      }
    }

    const uiCfg = normalizeWorkspaceUiConfig(uiCfgRes.data?.config_json);
    const mentorEnabled = uiCfg.enabled_modules?.mentor_pair === true;
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

    const parsed = parseBatchHomeroomIntake({
      text: normalizedText || ocrText.slice(0, 1900),
      roster,
      defaultClassName,
      nowIso: todayIso,
      groupNamesByClass,
      dutySlots,
      mentorEnabled,
    });
    const availableClasses = Array.from(
      new Set(roster.map((s) => (s.class_name ? s.class_name.trim() : "")).filter(Boolean)),
    );
    return json({
      ...parsed,
      ocr_text: ocrText,
      normalized_text: normalizedText,
      available_classes: availableClasses,
      external_send: false,
    });
  }

  if (action === "batch_intake_commit") {
    if (!Array.isArray(body.items) || body.items.length === 0) {
      throw new ApiError(400, "missing_items", "请至少勾选一条要写入的记录");
    }
    const items = body.items.slice(0, 20) as BatchIntakeDraftItem[];
    const idempotencyKey = text(body.idempotency_key, 64) || null;
    const out = await commitBatchHomeroomIntakeCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      items,
      idempotencyKey,
    });
    return json(out);
  }

  // ---- M83-A Weekly Homeroom Digest apply actions (idempotent tasks + comment evidence) ----
  if (action === "weekly_digest_apply") {
    const rawKind = text(body.action_kind, 40);
    if (
      rawKind !== "create_task" &&
      rawKind !== "create_all_tasks" &&
      rawKind !== "append_comment_evidence"
    ) {
      throw new ApiError(400, "invalid_action_kind", "不支持的周报操作类型");
    }
    const res = await applyWeeklyDigestActionCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      actionKind: rawKind,
      weekStart: text(body.week_start, 16) || null,
      className: text(body.class_name, 64) || null,
      tasks: Array.isArray(body.tasks)
        ? (body.tasks as Array<{ id?: string; title: string; due_date?: string | null; note?: string | null }>)
        : undefined,
      evidenceItems: Array.isArray(body.evidence_items)
        ? (body.evidence_items as Array<{ student_name: string; class_name?: string | null; bullet: string }>)
        : undefined,
    });
    return json(res, res.ok === false ? 400 : 200);
  }

  // Clean bridge endpoint allowing Desktop folder watcher, DingTalk feeder, or sibling Core l5-engine to push events
  if (action === "l4_ingest_external_event") {
    const trigRaw = text(body.trigger_kind, 32) || "desktop_file";
    const validTrigs = new Set(["dingtalk_deadline", "desktop_file", "weak_signal_streak", "pre_class_prep"]);
    const triggerKind = validTrigs.has(trigRaw) ? trigRaw : "desktop_file";
    const sourceRef = text(body.source_ref, 120);
    const title = text(body.title, 140);
    if (!sourceRef || !title) {
      throw new ApiError(400, "missing_fields", "缺少 source_ref 或 title");
    }
    const summary = text(body.summary, 320) || "";
    const className = text(body.class_name, 48) || "";
    const chainId = `l4c_ext_${sourceRef.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}_${Date.now().toString(36).slice(-4)}`;
    const { data: saved, error: sErr } = await context.adminDb
      .from("l4_action_chains")
      .upsert(
        {
          chain_id: chainId,
          workspace_id: context.workspaceId,
          trigger_kind: triggerKind,
          source_ref: sourceRef,
          class_name: className,
          title,
          summary,
          status: "detected",
          priority: typeof body.priority === "number" ? Math.max(0, Math.min(100, Math.trunc(body.priority))) : 75,
          facts_json: body.facts_json && typeof body.facts_json === "object" ? body.facts_json : {},
          proposals_json: Array.isArray(body.proposals_json) ? body.proposals_json : [],
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,trigger_kind,source_ref" },
      )
      .select("*")
      .single();
    if (sErr) throw new ApiError(500, "db_error", `写入外部感知事件失败：${sErr.message}`);
    return json({ ok: true, chain: saved, external_send: false });
  }

  // Mobile client crash telemetry (M75): sanitized, fingerprint-deduplicated within 24h window
  if (action === "report_client_error") {
    const norm = normalizeClientErrorPayload(body);
    if (!norm) {
      throw new ApiError(400, "missing_error_message", "缺少 error_message");
    }
    const nowIso = new Date().toISOString();
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: existing } = await context.adminDb
      .from("mobile_client_errors")
      .select("report_id,occurrence_count")
      .eq("workspace_id", context.workspaceId)
      .eq("fingerprint", norm.fingerprint)
      .gte("last_seen_at", cutoffIso)
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.report_id) {
      const nextCount = Math.max(1, Number(existing.occurrence_count || 1)) + 1;
      const { error: uErr } = await context.adminDb
        .from("mobile_client_errors")
        .update({
          occurrence_count: nextCount,
          last_seen_at: nowIso,
          app_version: norm.app_version || undefined,
          build_number: norm.build_number || undefined,
          os_version: norm.os_version || undefined,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("report_id", existing.report_id);
      if (uErr) {
        throw new ApiError(500, "db_error", `更新错误记录失败：${uErr.message}`);
      }
      return json({
        ok: true,
        report_id: existing.report_id,
        fingerprint: norm.fingerprint,
        deduplicated: true,
        occurrence_count: nextCount,
      });
    }

    const reportId = `err_${norm.fingerprint.slice(3, 11)}_${crypto.randomUUID().replace(/-/gu, "").slice(0, 8)}`;
    const { error: iErr } = await context.adminDb
      .from("mobile_client_errors")
      .insert({
        report_id: reportId,
        workspace_id: context.workspaceId,
        user_id: context.user.id || null,
        source: norm.source,
        fingerprint: norm.fingerprint,
        error_name: norm.error_name,
        error_message: norm.error_message,
        component_stack: norm.component_stack,
        stack_trace: norm.stack_trace,
        route_path: norm.route_path,
        app_version: norm.app_version,
        build_number: norm.build_number,
        platform: norm.platform,
        os_version: norm.os_version,
        is_fatal: norm.is_fatal,
        occurrence_count: 1,
        first_seen_at: nowIso,
        last_seen_at: nowIso,
      });
    if (iErr) {
      throw new ApiError(500, "db_error", `写入错误记录失败：${iErr.message}`);
    }
    return json({
      ok: true,
      report_id: reportId,
      fingerprint: norm.fingerprint,
      deduplicated: false,
      occurrence_count: 1,
    });
  }

  if (action === "bucket_trash_object" || action === "bucket_restore_object") {
    const objectId = text(body.object_id, 80);
    if (!objectId) throw new ApiError(400, "missing_object_id", "请指定文件 ID");
    const { data: row, error: rErr } = await context.adminDb
      .from("bucket_file_index")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("object_id", objectId)
      .maybeSingle();
    if (rErr) throw new ApiError(500, "db_error", `查询文件失败：${rErr.message}`);
    if (!row) throw new ApiError(404, "object_not_found", "未找到该文件索引");

    const toTrash = action === "bucket_trash_object";
    const nextFolder = toTrash
      ? "trash"
      : isValidBucketFolder(row.previous_folder) && row.previous_folder !== "trash"
        ? row.previous_folder
        : "materials";
    const { data: updated, error: uErr } = await context.adminDb
      .from("bucket_file_index")
      .update({
        status: toTrash ? "trashed" : "active",
        previous_folder: toTrash ? (row.folder !== "trash" ? row.folder : row.previous_folder) : null,
        folder: nextFolder,
        trashed_at: toTrash ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", context.workspaceId)
      .eq("object_id", objectId)
      .select("object_id,workspace_id,space_id,folder,title,file_name,storage_key,ext,mime_type,size_bytes,sha256,is_duplicate,duplicate_of_key,formula_count,page_count,status,previous_folder,trashed_at,version_num,tags_json,preview_snippet,chunk_count,indexed_at,updated_at")
      .single();
    if (uErr) throw new ApiError(500, "db_error", `更新文件状态失败：${uErr.message}`);

    const { data: allRows } = await context.adminDb
      .from("bucket_file_index")
      .select("size_bytes,sha256,status,folder")
      .eq("workspace_id", context.workspaceId);
    const counters = recomputeSpaceCounters((allRows || []) as unknown as BucketIndexedFile[]);
    const { data: sp } = await context.adminDb
      .from("bucket_spaces")
      .update({
        used_bytes: counters.used_bytes,
        unique_bytes: counters.unique_bytes,
        dedupe_saved_bytes: counters.dedupe_saved_bytes,
        active_file_count: counters.active_file_count,
        trashed_file_count: counters.trashed_file_count,
        duplicate_file_count: counters.duplicate_file_count,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", context.workspaceId)
      .select("*")
      .maybeSingle();

    return json({ ok: true, file: updated, space: sp || null, external_send: false });
  }

  if (action === "bucket_update_quota") {
    if (!isOwnerIdentity(context.workspaceId, context.user.email)) {
      throw new ApiError(403, "owner_only", "仅管理员可调整云空间容量配额");
    }
    const quotaGb = Number(body.quota_gb);
    if (!Number.isFinite(quotaGb) || quotaGb < 1 || quotaGb > 500) {
      throw new ApiError(400, "invalid_quota", "空间配额须在 1–500 GB 之间");
    }
    const quotaBytes = Math.round(quotaGb * 1024 * 1024 * 1024);
    const { data: sp, error: qErr } = await context.adminDb
      .from("bucket_spaces")
      .upsert(
        {
          workspace_id: context.workspaceId,
          space_id: workspaceSpaceId(context.workspaceId),
          quota_bytes: quotaBytes,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id" },
      )
      .select("*")
      .single();
    if (qErr) throw new ApiError(500, "db_error", `更新配额失败：${qErr.message}`);
    return json({ ok: true, space: sp, external_send: false });
  }

  throw new ApiError(400, "invalid_request", "不支持的对话操作");
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  try {
    if (request.method === "GET") return await handleGet(request);
    if (request.method === "POST") return await handlePost(request);
    return json({ error: "method_not_allowed", code: "method_not_allowed" }, 405);
  } catch (error) {
    return respondError(error);
  }
});
