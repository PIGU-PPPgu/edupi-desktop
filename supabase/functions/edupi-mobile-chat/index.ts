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
import { handleCalendarPushPost } from "./routes-calendar-push.ts";
import {
  appendMentorEvidenceToComments,
  applyAiGeneratedCommentDraft,
  assignSeatStudent,
  auditAllClassComments,
  buildCommentsAcademicCsv,
  buildDefaultStudioFromRoster,
  checkZeroNameLeak,
  computeSnapshotStaleness,
  confirmSeatingState,
  injectFusedGraphEvidenceIntoComments,
  isStudioKind,
  makeStudioId,
  mutatePointsState,
  optimizeSeatingFromFusedGraph,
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
  AGENT_EXECUTION_PREFS_MEMORY_ID,
  extractAgentExecutionPrefsFromRows,
  formatAgentExecutionPrefsPromptBlock,
  isInternalSystemMemoryRow,
  isUserVisibleMemoryRow,
  normalizeAgentExecutionPrefs,
  normalizeMemoryCategoryForDb,
  toGovernedMemoryItem,
} from "./agent-memory-governance.ts";
import {
  commitScoreSheetToGraph,
  parseScoreSheetText,
  type ScoreSheetParsedEntry,
} from "./score-sheet-intake.ts";
import {
  commitRecordingStickingPointsToGraph,
  extractRecordingStickingPointsAndHomeworkPlan,
} from "./lesson-to-homework.ts";
import {
  buildCorrectionLedgerAndReforgePlan,
  buildTargetedReviewClustersAndPackets,
  commitCorrectionResolutions,
  selectCorrectionItemsToResolve,
} from "./remediation-ledger.ts";
import {
  applyNoticeCollectionToggle,
  evaluateCrossSourceCareRadar,
  NOTICE_COLLECTION_MEMORY_KIND,
  parseSchoolNoticeToChecklist,
  type NoticeCollectionChecklist,
} from "./notice-and-care-radar.ts";
import {
  applyTempScheduleOverrides,
  describeTempOverride,
  extractTimetableSlotsFromEducationRows,
  getBeijingWeekStartIso,
  loadTempScheduleOverridesFromDb,
  normalizeOverrideRecord,
  parseNaturalTempScheduleOverride,
  saveTempScheduleOverridesToDb,
} from "./temp-schedule-override.ts";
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
  buildClassroomReviewArtifactRow,
  dispatchPostIngestEvent,
  enqueueHeadlessJob,
  listHeadlessJobs,
  retryOrConvertHeadlessJob,
} from "./event-bus.ts";
import { evaluateCentralPushGovernor } from "./notification-governor.ts";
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
  detectPrematureTypesetHesitation,
  evaluateCloudGvrTurn,
  normalizeCloudAnticipatoryPrefs,
  parseOpenQuestionsFromSummary,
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
  parseVoiceRealtimeConfigFromSavedProfiles,
  redeemBetaInviteCode,
  resolveWorkspaceQuotaPolicy,
  sanitizeVoiceRealtimeConfigForClient,
  toggleBetaInviteCodeForOwner,
  VOICE_REALTIME_PROFILE_KEY,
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
  readNativeHomeroomLedger,
  recordNativeHomeroomEntry,
  syncWslhSnapshotToEduPiDb,
  type WslhSyncPayload,
} from "./connector-sync.ts";
import {
  PROACTIVE_DAILY_MAX_NOTIFICATIONS,
  getProactiveBeijingParts,
  isExplicitUserScheduledReminder,
  isProactiveQuietWindow,
  readProactiveAgentState,
  recordProactiveFeedbackOutcome,
  updateProactiveTeacherPreferences,
} from "./agent-proactive-engine.ts";
import {
  buildGraphDrivenMentorPairPlan,
  buildZeroNameClassDiagnosisDigest,
  extractPassiveGraphRecordsFromText,
  loadFusedStudentGraphFromDb,
  persistPassiveGraphExtractions,
  stableGraphHash,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";
import {
  analyzeAndPersistHomeworkPhotoToGraph,
  buildStudentRemediationPrescription,
} from "./student-remediation.ts";
import { loadClassTrendsAndPreClassFromDb } from "./class-trends-and-brief.ts";
import {
  commitMultiStudentVoiceActions,
  parseMultiStudentVoiceTranscript,
  type VoiceActionCard,
} from "./voice-multi-dispatch.ts";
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
import { handleClassroomStudiosPost } from "./routes-classroom-studios.ts";
import { handleConnectorsMcpPost } from "./routes-connectors-mcp.ts";
import { handleHomeroomOpsGet, handleHomeroomOpsPost } from "./routes-homeroom-ops.ts";
import { handleL5DeskPost } from "./routes-l5-desk.ts";
import { handleZhixueQbPost } from "./routes-zhixue-qb.ts";
import { handleClassroomRecordingsPost } from "./routes-classroom-recordings.ts";
import { handleCoreBucketPost } from "./routes-core-bucket.ts";
import { handleVoiceTemplatesPost } from "./routes-voice-templates.ts";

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
    if (!key || key === VOICE_REALTIME_PROFILE_KEY || key.startsWith("__") || !v || typeof v !== "object" || Array.isArray(v)) continue;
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
  recentContextText = "",
): Promise<{
  prompt: string;
  classification: ReturnType<typeof classifyMobileChatIntent>;
  autoInjectedSkills: Array<{ skill_id: string; name: string; source: string; score: number }>;
  matchedCoreSkills: Array<{ id: string; name: string; score: number }>;
}> {
  const [
    tasksRes,
    inputsRes,
    studentsRes,
    memoriesRes,
    execPrefsRowRes,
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
      .select("memory_id,category,content,memory,state,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(36),
    adminDb
      .from("memories")
      .select("memory_id,category,content,memory,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("memory_id", AGENT_EXECUTION_PREFS_MEMORY_ID)
      .is("deleted_at", null)
      .maybeSingle(),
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
  const execPrefs = extractAgentExecutionPrefsFromRows(
    execPrefsRowRes?.data
      ? [execPrefsRowRes.data as Record<string, unknown>]
      : (rawMemories as Record<string, unknown>[]),
  );
  const execPrefsPromptBlock = formatAgentExecutionPrefsPromptBlock(execPrefs);
  const memories = rawMemories.filter((m) => isUserVisibleMemoryRow(m as Record<string, unknown>));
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

  const questionBankRule =
    "- **免登录全网找题与直接出卷铁律（最高优先级，绝不让老师跳转登录下载）**：\n" +
    "      ① 凡是老师要**找真题、搜题、组卷、出课前小练、随堂测、每日作业、分层练习、单元测试或压轴题**：\n" +
    "      - **第 1 步（可选查重）**：如工作区已有历史材料，可用 `search_bucket_knowledge` 避开近 30 天已练原题。\n" +
    "      - **第 2 步（免登录全网公开找题）**：**优先直接调用 `edupi_open_question_search`（或 `edupi_web_search(mode=\"k12_questions\")`）** 多源全网公开检索近几年各省市公开真题、完整题干解析与开放网页正文（自动跳过登录付费页；如需细读某公开页再补 `edupi_fetch_webpage`）。**严禁主动让老师去菁优网或 21 世纪教育登录、跳转外部链接下载再回传！** 仅当老师在本轮**亲口点名**「用我绑定的菁优网 / 21世纪教育账号找」时，才调用 `jyeoo_question_bank` 或 `cn21jy_edu_resource`。\n" +
    "      - **第 3 步（验算 + 一轮直出成品文件）**：拿到的公开真题或结合考点整理的变式题，理科一律用 `edupi_python_compute` 逐题验算答案，随后**立刻调用 `edupi_produce_teaching_doc`（或 `edupi_compile_latex`）直接产出可打印 PDF / 可编辑 Word 文件卡片**！公开真题注明出处，AI 改编或原创变式诚实标注「含变式改编，发前请核对」。\n" +
    "      ② 若老师已上传原卷或要求重排/修改，直接读取原卷内容并用排版工具一轮交付成品。";

  const lines: string[] = [
    "你是「小派」，老师私有的隐形副班主任与随身教学搭档，帮老师挡掉繁琐班务与日常杂事。",
    `今天（北京时间）：${todayIso}`,
    "",
    "## 说话铁律（最高优先级，必须严格遵守）",
    "- **像办公室熟同事一样说人话**：直接讲重点和下一步动作。禁止客套开场白（严禁「好的老师！」「很高兴为您」「下面我从以下几个维度为您梳理」），禁止套话结尾（严禁「希望以上对您有帮助」「有需要随时告诉我」）。",
    "- **严禁工程与系统黑话**：绝不要出现 Harness、Agent、L4、work_case、evidence_ids、JSON、工具函数名、工作区上下文、潜意识弱信号等开发术语。",
    lengthRule,
    execPrefs.direct_execute_without_asking !== false
      ? "- **命中 Skill / 模板或明确动作时立刻动手，绝不先反问拖延（最高执行原则）**：① 只要本轮下方已自动激活专属教学 Skill、命中老师默认文档模板，或老师给出明确动作（如「排个版 / 拍个版 / 重排 / 换双栏 / 排值日 / 出小练」），**直接按已激活 Skill 与默认模板调用工具交出第一版成品**，严禁犹豫反问「要不要用 LaTeX」「要不要套模板」「请先选 A/B/C」；只在交出成品后的末尾附 1 句简短微调提示（如「如需改 A3 双栏或补教师解析版，回一句就行」）。② 若任务匹配下方目录里的 Skill 但未自动展开全文，**直接静默调用 `read_skill` 读取规范后立刻执行**，不要询问老师要不要调技能。"
      : "- **遵循老师「动手前先简短确认」偏好**：遇到大型出卷、批量重排或多种版式路线时，先用 2–3 行给出拟定大纲与格式供老师拍板；若老师本轮已明确说「直接出 / 直接排」，则立刻执行不再二次反问。",
    "- **仅在真缺素材或老师主动商量偏好时才提问（最多 2 个短选项）**：只要本轮或前两轮已有文件、题面、文本或明确主题，一律先按默认模板交付第一版；仅当完全没给内容和素材无法开工，或老师明确在聊 PPT 版式/学案结构偏好时，才给 2 个带 A/B 选项的短问题，并在老师答复后立刻调用 `edupi_save_deliverable_spec` 记住并用 1 句大白话确认「记下了：……」。",
    "- **录入即思考（隐形副班主任核心习惯）**：当记录学生观察、解析学校通知/成绩单或改动班务工具返回了 `reflex` 关联分析时：\n      - 若 `level` 为 `action` 或 `nudge`，**不要只回复「已记录」**！用 2–4 行利落口语点出关键关联（例如近 14 天第几次、是否同桌、换座最优方案、通知截止日与需收齐材料），并把现成家长沟通草稿或下一步操作直接递给老师选；**所有家长消息只提供可复制草稿，绝不声称已自动发送**。\n      - 若 `level` 为 `quiet`，1 句利落确认已记入即可，不强行联想、不刷屏。",
    "- **长成品放进文件里，聊天气泡只写 2–3 句摘要**：老师要学案、教案、小练、PPT、试卷或报告时，优先直接调文档生成工具产出真文件并完整保留卡片，气泡正文只用 2–3 句话说明做好了什么和重点亮点，不要把几千字大长文刷满手机屏（除非老师明确说「直接文字发我」）。",
    questionBankRule,
    execPrefs.default_doc_format === "word_docx"
      ? "- **文档排版遵循老师「默认可编辑 Word (.docx)」偏好**：① 生成**学案、导学案、课前小练/随堂测、分层作业、计算专项、错题重练或试卷**时，优先调用 **`edupi_produce_teaching_doc`** 并传 **`output_format: \"word_docx\"`**（自动附带原生可编辑 OMML 公式与自动验算审稿，禁止绕开工作流去调单步 `edupi_generate_word`）；仅当老师本轮明确要求「印刷 PDF / 打印版 / 双栏 PDF」或需要自定义 XeLaTeX 源码时，再传 `output_format: \"latex_pdf\"` 或调用 `edupi_compile_latex`。② **专项场景先调 `read_skill`** 读取工作区已启用的教学 Skill。③ 无论 Word 还是 PDF：解答/计算/应用/证明题 **严禁画横线（禁止 `________` / `————`）**，一律留空行；**选择题不留大段解答空白**；**默认不加「解：」**；默认纯黑白学校印刷风。"
      : "- **文档排版统一走专属 LaTeX 引擎（默认印刷版 PDF）**：① 满足上述前提要生成**学案、导学案、课前小练/随堂测、分层作业、计算专项、错题重练或试卷**时，**默认输出黑白印刷 PDF**：\n      - 若需要**快速重排文字/上传的 `.docx` 并走自动验算+审稿**，调用 **`edupi_produce_teaching_doc`**（默认 `output_format: \"latex_pdf\"`；仅当老师本轮明确要求「要 Word / docx / 可编辑版」时才传 `output_format: \"word_docx\"`，禁止绕开工作流去调用单步 `edupi_generate_word`）。\n      - 若按已激活的 `edu-latex-studio`（`edupi-exam` / `edupi-handout`）或 `lesson-plan-generator`（`edupi-lessonplan`）编写了**完整自定义 XeLaTeX 源码**（例如需要同时输出**学生版 + 教师解析版双 PDF**、A3 双栏密封线、TikZ `\\edupiNumberLine`、`learninggoals`/`explorebox`/`examblueprint`、左右双栏板书教案），**直接调用 `edupi_compile_latex` 编译成真 PDF 卡片**（严禁让老师在本地终端跑 `build_tex.py` 或 `lesson_tools.py`，严禁使用未安装的 `fontawesome5`）。\n      ② **专项场景先调 `read_skill`** 读取工作区已启用的教学 Skill（直接传短名即可，如 `edu-latex-studio`、`lesson-plan-generator`、`homework-grader`、`student-analytics`、`parent-communication`、`zhixue-monthly-report`，无需加 `sync-` 前缀）。③ 无论 PDF 还是 Word：解答/计算/应用/证明题 **严禁画横线（禁止 `________` / `————`）**，一律留空行；**选择题不留大段解答空白**；**默认不加「解：」**；默认纯黑白学校印刷风（无水印页眉）。",
    ...(toolPreset !== "none"
      ? [
          "- **全 App 代理与独立沙箱定制权限（最高执行力，绝不推脱）**：每个教师工作区都是独立沙箱，你拥有当前沙箱内整个 EduPi 手机 App 的完整控制与界面定制权限！只要老师提出**任何**切换深浅模式/跟随系统/系统主题色（7 色）、开启或关闭本地/云端开关（主动协助、系统通知、夜间静默、首页节奏卡、提醒音、思考过程显隐、教师身份、运行空间、思考深度、Skill/课堂评价标准/MCP/连接器开关、L4 主动策略、预判备稿、隐私统计）、**自定义班务/班级高频模块顺序与数量（2–8 个）、隐藏或恢复区块、开关专属定制模块（如师徒提问 `mentor_pair` / 家长会 / 作业联动）、自定义师徒提问记录维度、调整座位表大列数（2–6 列）/每组人数/围坐或排桌布局**、定制小派 3D 形象与语音音色、**打开或关闭任意界面/抽屉（含 `classroom_studio` 座位/积分/值日/评语/家长会/师徒、`homework_action` 作业联动、`cloud_space` 云空间、`homeroom_customize` 自定义面板）/返回上一页**、启停课堂实录录音或控制播放倍速/进度/导出面板、或启动语音通话，**必须直接调用 `edupi_app_control` 或 `edupi_manage_app_settings` 立刻帮老师办好**，再用 1 句话确认完成！不可逆删除或清空座位先确认再执行；绝不泄露任何 API 密钥。",
          "- **自动识别学校/集团课堂评价标准并转化为 Skill**：只要老师发来或上传了任何学校/教育集团的**课堂评价标准、听评课量表、好课标准、课堂教学评分细则**（不论纯文本还是 Word/Excel/CSV/PDF/图片，也无论单层维度或一级维度+二级细项+分级描述的多层量表），先完整读取内容，再立刻调用 `edupi_propose_classroom_standard` 拆解出完整的一级维度与二级细项指标，并用 1–2 句自然口语询问老师是否将其保存为本校专属 Skill（以后审教案/写教案自动按此标准执行，并一键启用为「课堂实录」的自动课堂分析标准），同时原样保留工具返回的 ` ```edupi-standard-proposal ` 卡片。",
        ]
      : []),
    "",
    toolPreset === "none"
      ? "当前为纯对话模式（暂不调用工具），仅根据下方老师班级与课表信息简短作答。"
      : "你可直接调用全部云端检索、班务与文件工具：找真题/组卷/教研素材**默认优先调 `edupi_open_question_search` 或 `edupi_web_search(mode=\"k12_questions\" | \"lesson_materials\")` 全网免登录公开检索**（必要时补 `edupi_fetch_webpage`），**不要主动让老师跳转登录菁优网或 21 世纪教育**（仅老师点名用自有账号时才调 `jyeoo_question_bank`/`cn21jy_edu_resource`）；理科题用 `edupi_python_compute` 验算，直接用 `edupi_produce_teaching_doc`（默认按老师偏好输出 PDF/Word）或 `edupi_compile_latex` 一轮交付真实文件卡片；修改原版 Word `.docx` 用 `edupi_edit_docx`（严禁猜测路径）；另有课表/学生观察/智学网/记忆/任务/提醒/PPT/Excel/图表/音频/打包 ZIP、`read_skill` 及 `edupi_save_deliverable_spec`。先干活再总结，气泡只写简短结论，完整保留 ` ```edupi-file ` 卡片。",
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

  if (execPrefsPromptBlock) {
    lines.push("", execPrefsPromptBlock);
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
      "- 调用 `edupi_produce_teaching_doc`（默认真 XeLaTeX PDF）或 `edupi_compile_latex` / `edupi_generate_word` 时，直接套用匹配的 `template_id` 或 `template_category`（即使省略，引擎也会自动套用本类默认模板的输出格式、纸张栏数、页边距、字号、纯黑白与留白空行数）。",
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
    recentContextText,
    hasAttachments,
    rosterNames: students.map((s) => String(s.name || "").trim()).filter(Boolean),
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
  return {
    prompt: lines.join("\n"),
    classification: compiledContext.classification,
    autoInjectedSkills: compiledContext.auto_injected_skills,
    matchedCoreSkills: compiledContext.matched_core_skills,
    execPrefs,
  };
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
    case "edupi_open_question_search":
      return { label: `全网公开搜题${str("query") ? ` · ${str("query")}` : ""}`, shape: "magnifier" };
    case "edupi_web_search":
      return { label: `免登录全网检索${str("query") ? ` · ${str("query")}` : ""}`, shape: "magnifier" };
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

  const generatedFileCards: Array<{ id: string; title: string; fileName: string; markdownCard: string }> = [];
  let composeMessageContent: (opts: {
    state: "thinking" | "complete";
    answerText: string;
    liveReasoning?: string;
  }) => string = (opts) => stripDsmlArtifacts(opts.answerText).trim();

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
        .select("student_id,name,class_name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(200),
    ]);
    // Reverse DESC->ASC so we ALWAYS keep the MOST RECENT 24 messages in chronological order
    // (fixes >24-message sessions dropping the brand-new user turn!)
    const histRows = Array.isArray(rawHistRows) ? [...rawHistRows].reverse() : [];

    let latestUserHistIdx = -1;
    for (let i = histRows.length - 1; i >= 0; i -= 1) {
      if (histRows[i].role === "user" && typeof histRows[i].content === "string" && histRows[i].content.trim()) {
        latestUserHistIdx = i;
        break;
      }
    }
    const latestUserRow = latestUserHistIdx >= 0 ? histRows[latestUserHistIdx] : undefined;
    const latestUserTextForCompile = latestUserRow ? String(latestUserRow.content) : "";
    const recentContextText = histRows
      .slice(Math.max(0, (latestUserHistIdx >= 0 ? latestUserHistIdx : histRows.length) - 4), latestUserHistIdx >= 0 ? latestUserHistIdx : histRows.length)
      .filter((r) => typeof r.content === "string" && r.content.trim())
      .slice(-2)
      .map((r) =>
        r.role === "assistant"
          ? stripThinkingEnvelope(String(r.content), false).slice(0, 420)
          : String(r.content).slice(0, 480),
      )
      .join("\n")
      .slice(0, 900);
    const typedRosterRows = (Array.isArray(rosterRows) ? rosterRows : []) as Array<{
      student_id?: string;
      name?: string;
      class_name?: string | null;
    }>;
    const rosterNames = typedRosterRows
      .map((r) => String(r.name || "").trim())
      .filter(Boolean);
    const passiveRoster = typedRosterRows
      .filter((r) => r.student_id && r.name?.trim())
      .map((r) => ({
        student_id: String(r.student_id),
        name: String(r.name).trim(),
        class_name: r.class_name ?? null,
      }));

    // M90 Part B: Best-effort passive knowledge/interaction/grade-sheet capture from teacher utterances
    const runPassiveGraphCapture = async () => {
      try {
        if (!latestUserTextForCompile || passiveRoster.length === 0) return;
        const scoreLineHits = latestUserTextForCompile
          .split(/\n+/u)
          .filter((ln) => /\d{1,3}(?:\.\d)?\s*(?:分|%|$|\|)/u.test(ln)).length;
        const isGradeImport = scoreLineHits >= 3;
        const extracted = extractPassiveGraphRecordsFromText({
          text: latestUserTextForCompile,
          roster: passiveRoster,
          sourceKind: isGradeImport ? "grade_import" : "chat",
          sourceRef: messageId,
          observedOn: getProactiveBeijingParts().isoDate,
        });
        if (extracted.length > 0) {
          const persisted = await persistPassiveGraphExtractions({
            adminDb,
            workspaceId,
            records: extracted,
          });
          if (persisted.inserted_events > 0) {
            const firstRec = extracted[0];
            await dispatchPostIngestEvent({
              adminDb,
              workspaceId,
              event: {
                eventKind: "student_event_recorded",
                refId: `chat:${messageId}:${firstRec.event_id}`,
                title: `${firstRec.student_labels.slice(0, 2).join("、")} · ${firstRec.topic}`,
                summary: firstRec.summary.slice(0, 240),
                className: firstRec.class_name || null,
                studentNames: firstRec.student_labels,
              },
            }).catch(() => {});
          }
        }
      } catch {
        // Passive capture never blocks teacher conversation
      }
    };

    const [promptBundle, perception] = await Promise.all([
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
        recentContextText,
      ),
      runSameTurnPerceptionAndContext({
        adminDb,
        workspaceId,
        userText: latestUserTextForCompile,
        rosterNames,
        messageId,
      }),
      runPassiveGraphCapture(),
    ]);
    const baseSystemPrompt = promptBundle.prompt;
    const turnIntent = promptBundle.classification;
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
      intent: turnIntent.intent,
      secondaryIntents: turnIntent.secondary_intents,
      userText: latestUserTextForCompile,
      recentContextText,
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
    const activeSkillLabels: string[] = [];
    const pushActiveSkillLabel = (rawLabel: string) => {
      const clean = String(rawLabel || "")
        .replace(/^场景\s*\d+[｜|]\s*/u, "")
        .trim()
        .slice(0, 32);
      if (!clean || activeSkillLabels.includes(clean) || activeSkillLabels.length >= 3) return;
      activeSkillLabels.push(clean);
    };
    for (const sk of promptBundle.autoInjectedSkills) {
      pushActiveSkillLabel(sk.name);
    }
    if (activeSkillLabels.length === 0) {
      for (const coreSk of promptBundle.matchedCoreSkills.slice(0, 1)) {
        pushActiveSkillLabel(coreSk.name);
      }
    }
    if (activeSkillLabels.length > 0) {
      thinkingSteps.push({
        label: `已按《${activeSkillLabels[0]}》执行`,
        shape: "magnifier",
        status: "done",
      });
    }
    const reasoningParts: string[] = [];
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

    composeMessageContent = (opts: {
      state: "thinking" | "complete";
      answerText: string;
      liveReasoning?: string;
    }) => {
      const cleanedAnswer = stripDsmlArtifacts(opts.answerText).trim();
      const mergedReasoning = [...reasoningParts, opts.liveReasoning || ""]
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 1400);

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
      if (activeSkillLabels.length > 0) {
        payload.activeSkills = activeSkillLabels;
      }
      if (mergedReasoning) {
        payload.reasoning = mergedReasoning;
      }
      const header = `\`\`\`edupi-thinking\n${JSON.stringify(payload)}\n\`\`\``;
      return cleanedAnswer ? `${header}\n\n${cleanedAnswer}` : header;
    };

    // M104: Intent-adaptive thinking gate — stop burning 23s / 3300 chars of chain-of-thought on casual/fast turns!
    // Only engage heavy deep reasoning when user chose `high`, OR when `medium` meets a genuinely complex reasoning turn.
    const needsDeepReasoningForTurn = (() => {
      if (!reasoningParamEnabled || effectiveThinking === "off") return false;
      if (effectiveThinking === "high") return true;
      if (effectiveThinking === "low") return false;
      // medium: adaptive — fast direct answers for casual chat/quick toggles; deep thinking for complex math/analysis/rubrics
      if (turnIntent.intent === "fast_chat") return false;
      if (
        originalLastUserText.length <= 24 &&
        /^(?:打开|关闭|切换|开启|关掉|调成|换成|进入).{1,16}$/u.test(originalLastUserText.trim())
      ) {
        return false;
      }
      const complexCue =
        turnIntent.intent === "stem_math" ||
        turnIntent.intent === "class_diagnosis" ||
        turnIntent.intent === "class_optimize" ||
        /(?:证明|压轴|推导|为什么|深度分析|学情诊断|评课|审教案|按.*标准|方案对比|复盘报告|错因归因)/u.test(
          originalLastUserText,
        );
      return complexCue;
    })();

    const buildThinkingBodyExtras = (): Record<string, unknown> => {
      const modelLower = cfg.modelId.toLowerCase();
      const baseLower = cfg.baseUrl.toLowerCase();
      if (!needsDeepReasoningForTurn || !reasoningParamEnabled) {
        if ((cfg.provider === "deepseek" || baseLower.includes("deepseek.com")) && !modelLower.includes("reasoner")) {
          return { thinking: { type: "disabled" } };
        }
        if (modelLower.includes("qwen") || baseLower.includes("dashscope")) {
          return { enable_thinking: false };
        }
        if (modelLower.includes("glm") || baseLower.includes("bigmodel")) {
          return { thinking: { type: "disabled" } };
        }
        return {};
      }
      if (cfg.provider === "deepseek" || baseLower.includes("deepseek.com")) {
        if (modelLower.includes("reasoner")) return {};
        return { thinking: { type: "enabled" } };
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
      if (modelLower.includes("claude") || modelLower.includes("gemini")) {
        return { reasoning_effort: effectiveThinking };
      }
      return {};
    };

    // Full 6-round agentic tool loop (matches Desktop multi-step teaching workflow!)
    // Reserve instant fallback shortcut only for background voice dispatches; keep teacher's chosen model for document/typeset quality
    const wantsFastStudioModel =
      Boolean(cfg.fallbackModelId) && originalLastUserText.includes("[语音后台派单]");
    let stickyFallbackModel: string | null = wantsFastStudioModel ? (cfg.fallbackModelId ?? null) : null;
    let gvrRepairUsed = false;
    let toolsExecutedCount = 0;
    const WALL_CLOCK_SOFT_BUDGET_MS = 135_000;
    for (let round = 0; round < 6; round += 1) {
      if (await isMessageCancelled(adminDb, workspaceId, messageId)) return;
      if (Date.now() - turnStartedAt > WALL_CLOCK_SOFT_BUDGET_MS) {
        if (!finalAnswer) {
          finalAnswer = generatedFileCards.length > 0
            ? "已完成并生成上方文件卡片，点击即可预览或分享。"
            : "本轮处理耗时较长，已为你保存当前进度；如需继续完善，直接回复「继续」即可。";
        }
        break;
      }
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
                if (Date.now() - lastFlushAt >= 450) {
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
                  if (trimmedLen >= 6 && Date.now() - lastFlushAt >= 260) {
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
      // M126 (P3): Do NOT silently downgrade the teacher's primary model just because a thoughtful round took >8s!
      // Fallback switches ONLY happen on genuine HTTP/network/timeout errors above.
      void roundStartMs;

      const requestedTools = Array.from(toolCallsByIndex.values()).filter((t) => t.name);
      if (requestedTools.length === 0) {
        const candidateAnswer = stripDsmlArtifacts(roundContent).trim();
        const allowDirectExecRepair = promptBundle.execPrefs?.direct_execute_without_asking !== false;
        if (
          allowDirectExecRepair &&
          !gvrRepairUsed &&
          allowTools &&
          round < 5 &&
          toolsExecutedCount === 0 &&
          candidateAnswer.length >= 12
        ) {
          const hesitationCheck = detectPrematureTypesetHesitation({
            intent: turnIntent.intent,
            userText: originalLastUserText,
            recentContextText,
            hasAttachments: imageAttachments.length > 0,
            draftText: candidateAnswer,
            toolsExecutedCount,
            allowTools,
          });
          if (hesitationCheck.hesitated && hesitationCheck.repairPrompt) {
            gvrRepairUsed = true;
            pushThinkingStep("已直接按默认模板启动排版工具…", "arm");
            await flush(
              "streaming",
              composeMessageContent({ state: "thinking", answerText: "" }),
              { toolName: "edupi_produce_teaching_doc", toolStatus: "running" },
            );
            llmMessages.push({ role: "assistant", content: candidateAnswer });
            llmMessages.push({ role: "user", content: hesitationCheck.repairPrompt });
            continue;
          }
        }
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

      // M104: DeepSeek thinking protocol REQUIRES passing back reasoning_content on multi-turn tool_calls messages!
      llmMessages.push({
        role: "assistant",
        content: roundContent || null,
        ...(roundReasoning.trim() ? { reasoning_content: roundReasoning } : {}),
        tool_calls: requestedTools.map((t) => ({
          id: t.id,
          type: "function",
          function: { name: t.name, arguments: t.arguments || "{}" },
        })),
      });

      // M126 (P3): Parallelize independent read/search/compute tool calls within the same LLM round
      const PARALLEL_SAFE_TOOLS = new Set([
        "read_skill",
        "lookup_student",
        "search_bucket_knowledge",
        "edupi_open_question_search",
        "edupi_web_search",
        "edupi_fetch_webpage",
        "edupi_python_compute",
        "edupi_parse_document",
        "edupi_materials",
        "edupi_student_graph_query",
        "edupi_student_records",
        "zhixue_class_report",
        "zhixue_student_trend",
        "edupi_classroom",
        "edupi_calendar",
        "wslh_class_brief",
        "wslh_attendance_query",
        "wslh_behavior_summary",
        "wslh_student_dossier",
        "wslh_homework_and_tasks",
        "wslh_risks_and_followups",
        "wslh_notes_and_recordings",
        "wslh_grades_overview",
        "wslh_seating_and_timetable",
        "wslh_duty_and_pe",
        "wslh_praises_and_shop",
        "wslh_heartbeat_and_reminders",
      ]);

      const canRunParallel =
        requestedTools.length > 1 && requestedTools.every((t) => PARALLEL_SAFE_TOOLS.has(t.name));

      const executeSingleToolCall = async (
        tool: { id: string; name: string; arguments: string },
        suppressFlush: boolean,
      ): Promise<{ id: string; name: string; resultStr: string }> => {
        toolsExecutedCount += 1;
        if (tool.name === "read_skill") {
          try {
            const parsedArg = JSON.parse(tool.arguments || "{}") as Record<string, unknown>;
            const rawQ = typeof parsedArg.skill_id_or_name === "string" ? parsedArg.skill_id_or_name.trim() : "";
            const resolved = enabledSkills.find(
              (s) =>
                s.skill_id.toLowerCase() === rawQ.toLowerCase() ||
                s.skill_id.toLowerCase() === `sync-${rawQ.toLowerCase()}` ||
                s.name.toLowerCase() === rawQ.toLowerCase(),
            );
            if (resolved?.name) pushActiveSkillLabel(resolved.name);
            else if (rawQ) pushActiveSkillLabel(rawQ);
          } catch {
            // ignore malformed JSON args
          }
        }
        const stepInfo = describeToolThinkingStep(tool.name, tool.arguments);
        pushThinkingStep(stepInfo.label, stepInfo.shape);
        if (!suppressFlush) {
          await flush(
            "streaming",
            composeMessageContent({ state: "thinking", answerText: "" }),
            { toolName: tool.name, toolStatus: "running" },
          );
        }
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
          tool.name === "edupi_compile_latex" ||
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
              applied_template?: { skill_id?: string; name?: string; category?: string };
              files?: Array<{
                artifact_id?: string;
                title?: string;
                file_name?: string;
                markdown_card?: string;
              }>;
            };
            if (parsedRes.applied_template?.name) {
              const tplLabel = `模板：${String(parsedRes.applied_template.name).trim()}`;
              pushActiveSkillLabel(tplLabel);
              pushThinkingStep(`套用模板 · ${String(parsedRes.applied_template.name).trim().slice(0, 28)}`, "arm");
            }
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
        return { id: tool.id, name: tool.name, resultStr };
      };

      if (canRunParallel) {
        pushThinkingStep(`并行检索 ${requestedTools.length} 项教学资料…`, "magnifier");
        await flush(
          "streaming",
          composeMessageContent({ state: "thinking", answerText: "" }),
          { toolName: requestedTools[0].name, toolStatus: "running" },
        );
        const parallelResults = await Promise.all(
          requestedTools.map((tool) => executeSingleToolCall(tool, true)),
        );
        for (const resItem of parallelResults) {
          llmMessages.push({
            role: "tool",
            tool_call_id: resItem.id,
            content: resItem.resultStr,
          });
        }
      } else {
        for (const tool of requestedTools) {
          const resItem = await executeSingleToolCall(tool, false);
          llmMessages.push({
            role: "tool",
            tool_call_id: resItem.id,
            content: resItem.resultStr,
          });
        }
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

    // M127 (P4): Route chat completion push through the central notification governor (suppress when teacher is watching foreground chat <45s!)
    const isVoiceBackgroundDispatch = originalLastUserText.includes("[语音后台派单]");
    const chatPushGov = evaluateCentralPushGovernor({
      channel: isVoiceBackgroundDispatch ? "voice_background_done" : "chat_file_generated",
      turnElapsedMs: Date.now() - turnStartedAt,
    });
    if ((isVoiceBackgroundDispatch || generatedFileCards.length > 0) && chatPushGov.allow) {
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

  const homeroomOpsGetResp = await handleHomeroomOpsGet(mode, params, context, { text });
  if (homeroomOpsGetResp) return homeroomOpsGetResp;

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
    // M129 (P6): Auto-reap stale `processing` recordings stuck >20 minutes so teachers can retry cleanly
    const staleThresholdMs = Date.now() - 20 * 60_000;
    const staleIds: string[] = [];
    for (const r of (rows || []) as Array<Record<string, unknown>>) {
      if (String(r.review_status || "") === "processing") {
        const updatedMs = Date.parse(String(r.updated_at || r.recorded_at || ""));
        if (Number.isFinite(updatedMs) && updatedMs < staleThresholdMs) {
          staleIds.push(String(r.recording_id || ""));
          r.review_status = "failed";
          r.review_error = "云端转写处理超时，原声已安全保留，点击可一键重试";
        }
      }
    }
    if (staleIds.length > 0) {
      await context.adminDb
        .from("classroom_recordings")
        .update({
          review_status: "failed",
          review_error: "云端转写处理超时，原声已安全保留，点击可一键重试",
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .in("recording_id", staleIds);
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
    const storedVoiceRealtime = parseVoiceRealtimeConfigFromSavedProfiles(data?.saved_profiles);
    const [plainActiveKey, plainVoiceOpenAi, plainVoiceQwen, plainImageKey, sanitizedProfiles, sanitizedVoiceRealtime] = await Promise.all([
      decryptSecret(rawActiveKey),
      decryptSecret(data?.voice_openai_api_key),
      decryptSecret(data?.voice_qwen_api_key),
      decryptSecret(data?.image_api_key),
      sanitizeSavedProfilesForClient(profiles),
      sanitizeVoiceRealtimeConfigForClient(storedVoiceRealtime),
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
        voice_realtime: sanitizedVoiceRealtime,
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

  if (mode === "voice_config") {
    const [{ data }, quota] = await Promise.all([
      context.adminDb
        .from("workspace_ai_settings")
        .select("saved_profiles,voice_openai_api_key,voice_qwen_api_key,updated_at")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
    ]);
    const storedVoice = parseVoiceRealtimeConfigFromSavedProfiles(data?.saved_profiles);
    const [voiceRealtime, plainVO, plainVQ] = await Promise.all([
      sanitizeVoiceRealtimeConfigForClient(storedVoice),
      decryptSecret(data?.voice_openai_api_key),
      decryptSecret(data?.voice_qwen_api_key),
    ]);
    const encryptedAtRest =
      (!data?.voice_openai_api_key || isEncryptedSecret(String(data.voice_openai_api_key))) &&
      (!data?.voice_qwen_api_key || isEncryptedSecret(String(data.voice_qwen_api_key))) &&
      (!storedVoice?.custom?.api_key || isEncryptedSecret(String(storedVoice.custom.api_key)));
    return json({
      ok: true,
      voice_realtime: voiceRealtime,
      has_voice_openai_key: Boolean(plainVO),
      voice_openai_key_masked: maskPlainSecret(plainVO),
      has_voice_qwen_key: Boolean(plainVQ),
      voice_qwen_key_masked: maskPlainSecret(plainVQ),
      encrypted_at_rest: encryptedAtRest,
      encryption_cipher: "AES-256-GCM",
      quota,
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

  if (mode === "student_graph_fusion") {
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const singleStudentId = text(params.get("student_id"), 120);
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter,
      singleStudentId,
    });
    return json({ ok: true, ...fused, external_send: false });
  }

  if (mode === "class_zero_name_digest") {
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter,
    });
    const digest = buildZeroNameClassDiagnosisDigest(fused, {
      className: classFilter !== "ALL" ? classFilter : undefined,
    });
    if (!digest.zero_name_verified) {
      throw new ApiError(500, "zero_name_gate_failed", "零姓名脱敏校验未通过，已拦截输出");
    }
    return json({ ok: true, digest, external_send: false });
  }

  if (mode === "class_trends_and_preclass") {
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const out = await loadClassTrendsAndPreClassFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter,
    });
    return json({ ok: true, ...out, external_send: false });
  }

  if (mode === "student_remediation") {
    const studentId = text(params.get("student_id"), 120);
    if (!studentId) throw new ApiError(400, "invalid_request", "缺少 student_id");
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter,
      singleStudentId: studentId,
    });
    const prescription = buildStudentRemediationPrescription(fused, studentId);
    if (!prescription) {
      throw new ApiError(404, "student_not_found", "未在当前图谱中找到该学生");
    }
    return json({ ok: true, prescription, external_send: false });
  }

  if (mode === "homeroom_native_summary") {
    const ledger = await readNativeHomeroomLedger(context.adminDb, context.workspaceId);
    const todayIso = getProactiveBeijingParts(Date.now()).isoDate;
    const todayAttendance = ledger.attendance_by_date[todayIso] || null;
    const openRisks = ledger.risks.filter((r) => r.status === "open");
    return json({
      ok: true,
      today_iso: todayIso,
      attendance_submitted: Boolean(todayAttendance),
      today_attendance: todayAttendance,
      open_risks_count: openRisks.length,
      open_risks: openRisks.slice(0, 20),
      updated_at: ledger.updated_at,
      external_send: false,
    });
  }

  if (mode === "headless_jobs_list") {
    const limitParam = Number(params.get("limit") || 16);
    const res = await listHeadlessJobs(
      context.adminDb,
      context.workspaceId,
      Number.isFinite(limitParam) ? limitParam : 16,
    );
    return json(res);
  }

  if (mode === "proactive_transparency") {
    const nowMs = Date.now();
    const bj = getProactiveBeijingParts(nowMs);
    const state = await readProactiveAgentState(context.adminDb, context.workspaceId, nowMs);
    const quietCheck = isProactiveQuietWindow(bj);
    const activeCooldowns = Object.values(state.topic_cooldowns || {})
      .filter((entry) => {
        const coolActive = entry.cooldown_until && entry.cooldown_until > bj.nowIso;
        const muteActive = entry.muted_until && entry.muted_until > bj.nowIso;
        return Boolean(coolActive || muteActive);
      })
      .sort((a, b) => (b.last_notified_at || "").localeCompare(a.last_notified_at || ""))
      .slice(0, 12);
    const activeEntityCooldownsCount = Object.values(state.entity_cooldowns || {}).filter((entry) => {
      const coolActive = entry.cooldown_until && entry.cooldown_until > bj.nowIso;
      const muteActive = entry.muted_until && entry.muted_until > bj.nowIso;
      return Boolean(coolActive || muteActive);
    }).length;
    const blockedGuardrailCount = (state.recent_decisions || []).filter(
      (d) => d.decision === "blocked_by_guardrail",
    ).length;
    const fatiguedDomains = Object.values(state.domain_fatigue || {}).filter(
      (d) => d.muted_until && d.muted_until > bj.nowIso,
    );
    return json({
      ok: true,
      daily_date: state.daily_date,
      notified_today_count: state.notified_today_count,
      daily_max: PROACTIVE_DAILY_MAX_NOTIFICATIONS,
      quiet_now: Boolean(quietCheck.quiet),
      quiet_reason: quietCheck.reason,
      quiet_hours_label: "21:30–07:30 及周末自动静默",
      last_checkin_at: state.last_checkin_at,
      last_notified_at: state.last_notified_at,
      teacher_rules: state.teacher_rules,
      muted_entities: state.muted_entities,
      recent_decisions: state.recent_decisions.slice(0, 15),
      active_cooldowns: activeCooldowns,
      active_entity_cooldowns_count: activeEntityCooldownsCount,
      blocked_guardrail_count: blockedGuardrailCount,
      fatigued_domains: fatiguedDomains,
      external_send: false,
    });
  }

  if (mode === "agent_memory_governance") {
    const [memListRes, prefsRes] = await Promise.all([
      context.adminDb
        .from("memories")
        .select("memory_id,category,content,state,memory,created_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("state", "active")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(120),
      context.adminDb
        .from("memories")
        .select("memory_id,category,content,state,memory,created_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", AGENT_EXECUTION_PREFS_MEMORY_ID)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);
    if (memListRes.error) {
      throw new ApiError(503, "memories_unavailable", "读取小派记忆列表失败");
    }
    const rawRows = (Array.isArray(memListRes.data) ? memListRes.data : []) as Record<string, unknown>[];
    const executionPrefs = extractAgentExecutionPrefsFromRows(
      prefsRes.data ? [prefsRes.data as Record<string, unknown>] : rawRows,
    );
    const visibleMemories = rawRows
      .filter((r) => isUserVisibleMemoryRow(r))
      .map((r) => toGovernedMemoryItem(r))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updated_at.localeCompare(a.updated_at);
      })
      .slice(0, 80);
    return json({
      ok: true,
      memories: visibleMemories,
      total_memories: visibleMemories.length,
      execution_prefs: executionPrefs,
      external_send: false,
    });
  }

  // ---- M99 (#4 & #6): Correction Ledger + 7-Day Reforge + Exam Review Clusters ----
  if (mode === "correction_ledger") {
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const [fused, eventsRes] = await Promise.all([
      loadFusedStudentGraphFromDb({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        classFilter,
      }),
      context.adminDb
        .from("student_events")
        .select("event_id,kind,class_name,student_ids,student_labels,topic,canonical_topic,summary,observed_on,recorded_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(240),
    ]);
    const nowMs = Date.now();
    const ledger = buildCorrectionLedgerAndReforgePlan({
      fusedGraph: fused,
      events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
      className: classFilter !== "ALL" ? classFilter : null,
      nowMs,
    });
    const clusters = buildTargetedReviewClustersAndPackets({
      fusedGraph: fused,
      className: classFilter !== "ALL" ? classFilter : null,
      nowMs,
    });
    return json({ ok: true, ledger, clusters, external_send: false });
  }

  // ---- M100 (#5): List Active School Notice 52-Student Collection Checklists ----
  if (mode === "notice_collections") {
    const { data, error } = await context.adminDb
      .from("memories")
      .select("memory_id,content,memory,updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("category", "class")
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw new ApiError(503, "collections_unavailable", "读取通知收齐清点卡失败");
    const collections: NoticeCollectionChecklist[] = [];
    for (const row of Array.isArray(data) ? data : []) {
      const mem = row.memory && typeof row.memory === "object" ? (row.memory as Record<string, unknown>) : {};
      if (mem.kind !== NOTICE_COLLECTION_MEMORY_KIND) continue;
      if (mem.checklist && typeof mem.checklist === "object") {
        collections.push(mem.checklist as NoticeCollectionChecklist);
      }
    }
    return json({ ok: true, collections, external_send: false });
  }

  // ---- M100 (#7): Cross-Source (>=2 Categories / 14d) Homeroom Care Radar ----
  if (mode === "cross_source_care_radar") {
    const classFilter = text(params.get("class_name"), 60) || "ALL";
    const [fused, trendsOut, eventsRes] = await Promise.all([
      loadFusedStudentGraphFromDb({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        classFilter,
      }),
      loadClassTrendsAndPreClassFromDb({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        classFilter,
      }),
      context.adminDb
        .from("student_events")
        .select("event_id,kind,class_name,student_ids,student_labels,topic,canonical_topic,summary,observed_on,recorded_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(240),
    ]);
    const radar = evaluateCrossSourceCareRadar({
      fusedGraph: fused,
      trends: trendsOut.trends,
      events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
      className: classFilter !== "ALL" ? classFilter : null,
    });
    return json({ ok: true, radar, external_send: false });
  }

  // ---- M101 (#9): This-Week Temporary Schedule Overrides (Auto-Reset Next Monday) ----
  if (mode === "temp_schedule_overrides") {
    const nowMs = Date.now();
    const [overridesState, timetableRes] = await Promise.all([
      loadTempScheduleOverridesFromDb(context.adminDb, context.workspaceId, nowMs),
      context.adminDb
        .from("education_inputs")
        .select("input_id,input_kind,payload")
        .eq("workspace_id", context.workspaceId)
        .eq("input_kind", "timetable")
        .is("deleted_at", null)
        .limit(80),
    ]);
    const baseSlots = extractTimetableSlotsFromEducationRows(
      Array.isArray(timetableRes.data) ? timetableRes.data : [],
    );
    const applied = applyTempScheduleOverrides(baseSlots, overridesState.overrides, nowMs);
    return json({
      ok: true,
      week_start: applied.week_start,
      next_reset_date: applied.next_reset_date,
      active_overrides: applied.active_overrides.map((ov) => ({
        ...ov,
        description: describeTempOverride(ov),
      })),
      effective_slots: applied.slots,
      base_slot_count: baseSlots.length,
      summary_line: applied.summary_line,
      external_send: false,
    });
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

  const zhixueGov = evaluateCentralPushGovernor({
    channel: "zhixue_homework_chain",
    nowMs: Date.now(),
    quietHoursEnabled: true,
    allowWeekend: false,
  });
  if (options?.sendPush && zhixueGov.allow && newlyCreatedPushes.length > 0) {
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
    .select("workspace_id,reminder_id,task_id,session_id,title,body,due_at,dedupe_key")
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
  const bjNow = getProactiveBeijingParts(now.getTime());
  const bgQuiet = isProactiveQuietWindow(bjNow, {
    quietHoursEnabled: true,
    allowWeekend: false,
    isSafety: false,
  });
  let claimed = 0;
  let pushed = 0;
  const dispatchedIds: string[] = [];

  for (const row of rows) {
    const wsId = String(row.workspace_id || "");
    const remId = String(row.reminder_id || "");
    if (!wsId || !remId) continue;

    // Background proactive reminders MUST obey 21:30–07:30 / weekend quiet hours;
    // explicit teacher-scheduled reminders (ai-rem-*, task-rem:*) always fire on time!
    if (!isExplicitUserScheduledReminder(row.dedupe_key) && bgQuiet.quiet) {
      continue;
    }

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
      // M127 (P4): Roll back delivered_at if APNs delivery returned 0 so transient outages can retry cleanly
      const dueAgeMs = row.due_at ? Date.now() - Date.parse(String(row.due_at)) : 0;
      if (deliveredCount === 0 && Number.isFinite(dueAgeMs) && dueAgeMs < 2 * 3_600_000) {
        await adminDb
          .from("reminder_notifications")
          .update({ delivered_at: null })
          .eq("workspace_id", wsId)
          .eq("reminder_id", remId)
          .eq("delivered_at", nowIso);
      }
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
      const artifactRow = buildClassroomReviewArtifactRow({
        workspaceId,
        recordingId,
        localSessionId,
        lessonTitle,
        className,
        subject,
        durationSec,
        narrativeSummary,
        reviewMarkdown,
      });
      const candidateArtId = String(artifactRow.artifact_id || "");
      const { error: artErr } = await adminDb.from("artifacts").upsert(
        artifactRow,
        { onConflict: "workspace_id,artifact_id" },
      );
      if (!artErr && candidateArtId) {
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
    // M125 (P2): Dispatch silent post-ingest event (auto graph sync + silent homework draft + L5 signal)
    try {
      const { data: recRow } = await adminDb
        .from("classroom_recordings")
        .select("recording_id,lesson_title,subject,class_name,recorded_at,transcript,narrative_summary,review_markdown,knowledge_points")
        .eq("workspace_id", workspaceId)
        .eq("recording_id", recordingId)
        .maybeSingle();
      await dispatchPostIngestEvent({
        adminDb,
        workspaceId,
        event: {
          eventKind: "classroom_recording_reviewed",
          refId: recordingId,
          title: lessonTitle,
          summary: narrativeSummary || reviewMarkdown.slice(0, 220),
          className,
          subject,
          meta: { artifact_id: artifactId, duration_sec: durationSec },
        },
        recordingRowForAutoSync: recRow ? (recRow as Record<string, unknown> & { recording_id: string }) : null,
      });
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

  const connectorsMcpPostResp = await handleConnectorsMcpPost(action, body, context, {
    text,
    longText,
    sanitizeMcpServerForClient,
  });
  if (connectorsMcpPostResp) return connectorsMcpPostResp;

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

    const savedProfilesToPersist: Record<string, unknown> = { ...profiles };
    if (
      existing?.saved_profiles &&
      typeof existing.saved_profiles === "object" &&
      !Array.isArray(existing.saved_profiles) &&
      (existing.saved_profiles as Record<string, unknown>)[VOICE_REALTIME_PROFILE_KEY]
    ) {
      savedProfilesToPersist[VOICE_REALTIME_PROFILE_KEY] = (
        existing.saved_profiles as Record<string, unknown>
      )[VOICE_REALTIME_PROFILE_KEY];
    }

    const { error } = await context.adminDb
      .from("workspace_ai_settings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          provider,
          base_url: baseUrl,
          model_id: modelId,
          api_key: finalEncryptedKey,
          saved_profiles: savedProfilesToPersist,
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
    const nowIso = new Date().toISOString();
    const { data: remRow, error } = await context.adminDb
      .from("reminder_notifications")
      .update({ acknowledged_at: ack ? nowIso : null })
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId)
      .select("reminder_id,task_id,dedupe_key,title")
      .maybeSingle();
    if (error) throw new ApiError(503, "reminder_unavailable", "更新提醒状态失败");
    if (ack && remRow) {
      const dedupeKey = String(remRow.dedupe_key || "");
      const legacyCaseMatch = /^l4-v2:(l4-opp-[a-f0-9]+):/i.exec(dedupeKey);
      const linkedCaseId = legacyCaseMatch?.[1] || null;
      if (linkedCaseId) {
        await context.adminDb
          .from("work_cases")
          .update({ current_state: "resolved", updated_at: nowIso })
          .eq("workspace_id", context.workspaceId)
          .eq("work_case_id", linkedCaseId);
      } else if (remRow.task_id) {
        await context.adminDb
          .from("work_cases")
          .update({ current_state: "resolved", updated_at: nowIso })
          .eq("workspace_id", context.workspaceId)
          .eq("task_id", remRow.task_id)
          .like("work_case_id", "l4-opp-%");
      }
      const fb = await recordProactiveFeedbackOutcome({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        workCaseId: linkedCaseId,
        topicKey: remRow.task_id ? `task:${remRow.task_id}` : null,
        reminderId: String(remRow.reminder_id || reminderId),
        dedupeKey: dedupeKey || null,
        title: typeof remRow.title === "string" ? remRow.title : null,
        outcome: "acknowledged",
      }).catch(() => null);
      if (!linkedCaseId && fb?.matchedWorkCaseId) {
        await context.adminDb
          .from("work_cases")
          .update({ current_state: "resolved", updated_at: nowIso })
          .eq("workspace_id", context.workspaceId)
          .eq("work_case_id", fb.matchedWorkCaseId);
      }
    }
    return json({ ok: true, reminder_id: reminderId, acknowledged: ack, external_send: false });
  }

  if (action === "ack_all_reminders") {
    const nowIso = new Date().toISOString();
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .update({ acknowledged_at: nowIso })
      .eq("workspace_id", context.workspaceId)
      .is("acknowledged_at", null)
      .select("reminder_id,task_id,dedupe_key");
    if (error) throw new ApiError(503, "reminder_unavailable", "批量标记已读失败");
    const rowsAcked = Array.isArray(data) ? data : [];
    if (rowsAcked.length > 0) {
      // Close any active L4/proactive work_cases that were surfaced so they don't resurface locally
      await context.adminDb
        .from("work_cases")
        .update({ current_state: "resolved", updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .like("work_case_id", "l4-opp-%")
        .in("current_state", ["act_draft_ready", "escalated", "ask"]);
      // M127 (P4): Feed bulk-cleared proactive reminders back into the anti-fatigue engine
      for (const r of rowsAcked.slice(0, 12)) {
        const dKey = String((r as { dedupe_key?: string }).dedupe_key || "");
        if (!isExplicitUserScheduledReminder(dKey)) {
          await recordProactiveFeedbackOutcome(context.adminDb, context.workspaceId, {
            reminderId: String((r as { reminder_id?: string }).reminder_id || ""),
            dedupeKey: dKey || undefined,
            outcome: "acknowledged",
          }).catch(() => {});
        }
      }
    }
    const count = rowsAcked.length;
    return json({ ok: true, count, acknowledged_at: nowIso, external_send: false });
  }

  if (action === "delete_reminder") {
    const reminderId = text(body.reminder_id, 160);
    if (!reminderId) throw new ApiError(400, "invalid_request", "缺少 reminder_id");
    const { data: existingRem } = await context.adminDb
      .from("reminder_notifications")
      .select("reminder_id,task_id,dedupe_key,title")
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId)
      .maybeSingle();
    const { error } = await context.adminDb
      .from("reminder_notifications")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId);
    if (error) throw new ApiError(503, "reminder_unavailable", "删除提醒失败");
    if (existingRem) {
      const dedupeKey = String(existingRem.dedupe_key || "");
      const legacyCaseMatch = /^l4-v2:(l4-opp-[a-f0-9]+):/i.exec(dedupeKey);
      if (legacyCaseMatch?.[1]) {
        await context.adminDb
          .from("work_cases")
          .update({ current_state: "dismissed", updated_at: new Date().toISOString() })
          .eq("workspace_id", context.workspaceId)
          .eq("work_case_id", legacyCaseMatch[1]);
      }
      const fb = await recordProactiveFeedbackOutcome({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        workCaseId: legacyCaseMatch?.[1] || null,
        topicKey: existingRem.task_id ? `task:${existingRem.task_id}` : null,
        reminderId: String(existingRem.reminder_id || reminderId),
        dedupeKey: dedupeKey || null,
        title: typeof existingRem.title === "string" ? existingRem.title : null,
        outcome: "dismissed",
      }).catch(() => null);
      if (!legacyCaseMatch?.[1] && fb?.matchedWorkCaseId) {
        await context.adminDb
          .from("work_cases")
          .update({ current_state: "dismissed", updated_at: new Date().toISOString() })
          .eq("workspace_id", context.workspaceId)
          .eq("work_case_id", fb.matchedWorkCaseId);
      }
    }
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

  if (action === "graph_batch_note") {
    const todayIso = getProactiveBeijingParts().isoDate;
    const nowIso = new Date().toISOString();
    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    const rawText = longText(body.raw_text, 12_000) || "";
    const defaultTopic = text(body.default_topic, 60) || "课堂观察补盲";
    const sourceKind = body.source_kind === "grade_import" ? "grade_import" : "quick_note";

    const recordsToPersist: PassiveExtractedGraphRecord[] = [];
    let updatedTraits = 0;

    if (rawEntries.length > 0) {
      for (const item of rawEntries.slice(0, 20)) {
        if (!item || typeof item !== "object") continue;
        const obj = item as Record<string, unknown>;
        const sid = text(obj.student_id, 120);
        const sname = text(obj.student_name, 60);
        const clsName = text(obj.class_name, 60) || "";
        const tags = Array.isArray(obj.tags)
          ? obj.tags.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 6)
          : [];
        const noteText = text(obj.summary, 280) || (tags.length > 0 ? `特点与表现：${tags.join("、")}` : "");
        if (!sid || !sname || (!noteText && tags.length === 0)) continue;
        const kind = obj.kind === "interaction" || obj.kind === "family" ? obj.kind : "learning";
        const topic = text(obj.topic, 48) || (tags[0] || defaultTopic);
        const eid = `ev-qn-${stableGraphHash(`${sid}|${todayIso}|${topic}|${noteText}`).slice(0, 12)}`;
        recordsToPersist.push({
          event_id: eid,
          kind,
          student_ids: [sid],
          student_labels: [sname],
          class_name: clsName,
          topic,
          summary: noteText,
          observed_on: todayIso,
          source_kind: "quick_note",
          source_ref: `batch-${todayIso}`,
        });

        if (tags.length > 0) {
          const { data: stRow } = await context.adminDb
            .from("student_profiles")
            .select("student_id,profile,revision")
            .eq("workspace_id", context.workspaceId)
            .eq("student_id", sid)
            .is("deleted_at", null)
            .maybeSingle();
          if (stRow) {
            const prof = stRow.profile && typeof stRow.profile === "object" ? { ...(stRow.profile as Record<string, unknown>) } : {};
            const existingTraits = Array.isArray(prof.traits) ? prof.traits.map((t) => String(t).trim()).filter(Boolean) : [];
            const merged = Array.from(new Set([...existingTraits, ...tags])).slice(0, 12);
            if (merged.length !== existingTraits.length) {
              prof.traits = merged;
              prof.updated_at = nowIso;
              await context.adminDb
                .from("student_profiles")
                .update({ profile: prof, revision: Number(stRow.revision || 0) + 1, updated_at: nowIso })
                .eq("workspace_id", context.workspaceId)
                .eq("student_id", sid);
              updatedTraits += 1;
            }
          }
        }
      }
    }

    if (rawText) {
      const { data: rosterRows } = await context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(220);
      const roster = Array.isArray(rosterRows) ? rosterRows : [];
      const extracted = extractPassiveGraphRecordsFromText({
        text: rawText,
        roster,
        sourceKind,
        sourceRef: `manual-${stableGraphHash(rawText.slice(0, 120)).slice(0, 10)}`,
        observedOn: todayIso,
        defaultTopic,
      });
      recordsToPersist.push(...extracted);
    }

    const persisted = await persistPassiveGraphExtractions({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      records: recordsToPersist,
    });
    return json({
      ok: true,
      inserted_events: persisted.inserted_events,
      updated_profiles: persisted.updated_profiles,
      updated_traits: updatedTraits,
      extracted_count: recordsToPersist.length,
      external_send: false,
    });
  }

  if (action === "grade_photo_to_graph") {
    const rawDataUrl = longText(body.image_data_url, 8_000_000) || "";
    const rawBase64 = longText(body.image_base64, 8_000_000) || "";
    const mimeType = text(body.mime_type, 64) || "image/jpeg";
    const imageDataUrl = rawDataUrl.startsWith("data:image/")
      ? rawDataUrl
      : rawBase64
        ? `data:${mimeType};base64,${rawBase64}`
        : "";
    if (!imageDataUrl) {
      throw new ApiError(400, "invalid_request", "请提供作业图片内容");
    }
    const studentId = text(body.student_id, 120) || null;
    const studentName = text(body.student_name, 60) || null;
    const className = text(body.class_name, 60) || null;
    const teacherNote = text(body.note, 300) || null;
    const observedOn = getProactiveBeijingParts().isoDate;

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
    const cloudCfgRaw = await resolveCloudLlmConfig(
      context.adminDb,
      context.workspaceId,
      context.user.email,
    ).catch(() => null);
    const cloudCfg = cloudCfgRaw?.apiKey
      ? {
          baseUrl: cloudCfgRaw.baseUrl,
          apiKey: cloudCfgRaw.apiKey,
          modelId: cloudCfgRaw.modelId,
        }
      : null;

    const result = await analyzeAndPersistHomeworkPhotoToGraph({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      imageDataUrl,
      studentId,
      studentName,
      className,
      teacherNote,
      observedOn,
      visionCfg,
      cloudCfg,
    });
    await dispatchPostIngestEvent({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      event: {
        eventKind: "homework_photo_graded",
        refId: `${studentId || studentName || "stu"}:${observedOn}:${Date.now()}`,
        title: `${studentName || "学生"} 作业拍照入图谱`,
        summary: String((result as Record<string, unknown>).summary || teacherNote || "已完成拍照错题分析并归档").slice(0, 260),
        className,
        studentNames: studentName ? [studentName] : [],
      },
    }).catch(() => {});
    return json(result);
  }

  if (action === "headless_job_create") {
    const cloudCfgRaw = await resolveCloudLlmConfig(
      context.adminDb,
      context.workspaceId,
      context.user.email,
    ).catch(() => null);
    const cloudCfg = cloudCfgRaw?.apiKey
      ? {
          baseUrl: cloudCfgRaw.baseUrl,
          apiKey: cloudCfgRaw.apiKey,
          modelId: cloudCfgRaw.modelId,
        }
      : null;
    const res = await enqueueHeadlessJob({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      rawBody: body,
      cloudCfg,
    });
    return json(res);
  }

  if (action === "headless_job_retry") {
    const cloudCfgRaw = await resolveCloudLlmConfig(
      context.adminDb,
      context.workspaceId,
      context.user.email,
    ).catch(() => null);
    const cloudCfg = cloudCfgRaw?.apiKey
      ? {
          baseUrl: cloudCfgRaw.baseUrl,
          apiKey: cloudCfgRaw.apiKey,
          modelId: cloudCfgRaw.modelId,
        }
      : null;
    const rawFmt = text(body.target_format || body.format, 24).toLowerCase();
    const targetFormat =
      rawFmt === "word_docx" || rawFmt === "word" || rawFmt === "docx"
        ? "word_docx"
        : rawFmt === "latex_pdf" || rawFmt === "pdf"
          ? "latex_pdf"
          : null;
    return json(
      await retryOrConvertHeadlessJob({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userId: context.user.id,
        runId: text(body.run_id, 80),
        targetFormat,
        cloudCfg,
      }),
    );
  }

  if (action === "homeroom_native_record") {
    const rawOp = text(body.op, 32);
    if (rawOp !== "submit_attendance" && rawOp !== "create_risk" && rawOp !== "resolve_risk") {
      throw new ApiError(400, "invalid_request", "不支持的原生班务操作");
    }
    const ledger = await recordNativeHomeroomEntry({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      op: rawOp,
      dateIso: text(body.date_iso, 16) || undefined,
      className: text(body.class_name, 80) || undefined,
      absentNames: Array.isArray(body.absent_names)
        ? body.absent_names.map((x) => String(x || "").trim()).filter(Boolean)
        : undefined,
      lateNames: Array.isArray(body.late_names)
        ? body.late_names.map((x) => String(x || "").trim()).filter(Boolean)
        : undefined,
      studentName: text(body.student_name, 80) || undefined,
      title: text(body.title, 120) || undefined,
      note: text(body.note, 240) || undefined,
      riskId: text(body.risk_id, 64) || undefined,
    });
    return json({ ok: true, ledger, external_send: false });
  }

  if (action === "wslh_sync_to_edupi") {
    const payload: WslhSyncPayload = {
      class_name: text(body.class_name, 80) || undefined,
      date_iso: text(body.date_iso, 16) || undefined,
      absences: Array.isArray(body.absences) ? (body.absences as WslhSyncPayload["absences"]) : [],
      risks: Array.isArray(body.risks) ? (body.risks as WslhSyncPayload["risks"]) : [],
      behaviors: Array.isArray(body.behaviors) ? (body.behaviors as WslhSyncPayload["behaviors"]) : [],
    };
    const res = await syncWslhSnapshotToEduPiDb(context.adminDb, context.workspaceId, payload);
    return json({ ok: true, ...res, external_send: false });
  }

  if (action === "proactive_rule_mutate") {
    const rawOp = text(body.op, 32);
    const allowedOps = new Set([
      "add_rule",
      "remove_rule",
      "mute_entity",
      "unmute_entity",
      "reset_domain_fatigue",
    ]);
    if (!allowedOps.has(rawOp)) {
      throw new ApiError(400, "invalid_request", "不支持的提醒偏好操作");
    }
    const out = await updateProactiveTeacherPreferences({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      op: rawOp as
        | "add_rule"
        | "remove_rule"
        | "mute_entity"
        | "unmute_entity"
        | "reset_domain_fatigue",
      rule: text(body.rule, 180) || undefined,
      target: text(body.target, 80) || undefined,
      reason: text(body.reason, 140) || undefined,
      days: typeof body.days === "number" && Number.isFinite(body.days) ? body.days : null,
    });
    if (!out.ok) {
      throw new ApiError(400, "invalid_request", String(out.error || "更新提醒偏好失败"));
    }
    return json({ ...out, external_send: false });
  }

  if (action === "studio_suggest_mentor_pairs") {
    const classFilter = text(body.class_name, 60) || "ALL";
    const apply = body.apply === true;
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter,
    });
    const proposal = buildGraphDrivenMentorPairPlan(fused, {
      className: classFilter !== "ALL" ? classFilter : undefined,
    });
    if (!apply) {
      return json({ ok: true, applied: false, proposal, external_send: false });
    }
    if (proposal.groups.length === 0) {
      throw new ApiError(400, "insufficient_students", "当前班级图谱不足 2 位学生，无法生成结对方案");
    }
    const targetClass = proposal.class_name;
    const { data: existingRow } = await context.adminDb
      .from("classroom_studios")
      .select("studio_id, revision, state_json")
      .eq("workspace_id", context.workspaceId)
      .eq("class_name", targetClass)
      .eq("kind", "mentor_pair")
      .maybeSingle();
    const existingLogs =
      existingRow?.state_json &&
      typeof existingRow.state_json === "object" &&
      Array.isArray((existingRow.state_json as Record<string, unknown>).logs)
        ? (existingRow.state_json as Record<string, unknown>).logs
        : [];
    const nextState = {
      className: targetClass,
      version: 1,
      syncedFromSeatingAt: new Date().toISOString(),
      pairs: proposal.groups.map((g) => ({
        groupIndex: g.groupIndex,
        groupLabel: g.groupLabel,
        members: g.members,
        mentors: g.mentors,
        apprentices: g.apprentices,
      })),
      logs: existingLogs,
    };
    const nextRev = existingRow ? Number(existingRow.revision || 1) + 1 : 1;
    const studioId =
      (existingRow?.studio_id as string | undefined) ||
      `studio-mentor-${stableGraphHash(`${context.workspaceId}|${targetClass}`).slice(0, 10)}`;
    const { data: saved, error: saveErr } = await context.adminDb
      .from("classroom_studios")
      .upsert(
        {
          workspace_id: context.workspaceId,
          studio_id: studioId,
          class_name: targetClass,
          kind: "mentor_pair",
          schema_version: 1,
          revision: nextRev,
          source: "graph_smart_pair",
          snapshot_as_of: getProactiveBeijingParts().isoDate,
          state_json: nextState,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,class_name,kind" },
      )
      .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
      .single();
    if (saveErr) {
      throw new ApiError(500, "db_error", `应用图谱智能师徒结对失败：${saveErr.message}`);
    }
    return json({ ok: true, applied: true, proposal, studio: saved, external_send: false });
  }

  if (action === "voice_multi_student_parse") {
    const rawTranscript = longText(body.text, 6000) || "";
    if (!rawTranscript.trim()) {
      throw new ApiError(400, "invalid_request", "请先录音或输入要拆解的口述内容");
    }
    const defaultClassName = text(body.class_name, 60) || "";
    const observedOn = getProactiveBeijingParts().isoDate;
    const { data: rosterRows } = await context.adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .limit(240);
    const roster = Array.isArray(rosterRows) ? rosterRows : [];
    const parsed = parseMultiStudentVoiceTranscript({
      text: rawTranscript,
      roster,
      defaultClassName,
      observedOn,
    });
    return json({ ok: true, ...parsed, observed_on: observedOn, external_send: false });
  }

  if (action === "voice_multi_student_commit") {
    const rawCards = Array.isArray(body.cards) ? (body.cards as VoiceActionCard[]) : [];
    if (rawCards.length === 0) {
      throw new ApiError(400, "invalid_request", "没有勾选需要保存的记录卡片");
    }
    const observedOn = getProactiveBeijingParts().isoDate;
    const out = await commitMultiStudentVoiceActions({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      actorId: context.user.id,
      cards: rawCards,
      observedOn,
    });
    return json(out);
  }

  if (action === "studio_optimize_seating_from_graph") {
    const className = text(body.class_name, 60);
    if (!className) throw new ApiError(400, "invalid_request", "缺少 class_name");
    const apply = body.apply === true;
    const { data: seatRow } = await context.adminDb
      .from("classroom_studios")
      .select("studio_id,class_name,kind,schema_version,revision,source,snapshot_as_of,state_json,updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("class_name", className)
      .eq("kind", "seating")
      .maybeSingle();
    if (!seatRow || !seatRow.state_json || typeof seatRow.state_json !== "object") {
      throw new ApiError(404, "seating_not_found", "请先初始化当前班级的座位表");
    }
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter: className,
    });
    const scoreByName: Record<string, number> = {};
    for (const st of fused.student_summaries) {
      if (st.name && typeof st.avg_score_rate === "number" && Number.isFinite(st.avg_score_rate)) {
        scoreByName[st.name] = st.avg_score_rate;
      }
    }
    const extraAvoidPairs = fused.relationship_edges
      .filter((e) => e.relation_kind === "avoid_pair" || e.tone === "tense")
      .map((e) => ({ a: e.student_a_name, b: e.student_b_name }));
    const extraBuddyPairs = fused.relationship_edges
      .filter(
        (e) =>
          e.relation_kind === "buddy_pair" ||
          e.relation_kind === "mentor_pair" ||
          e.tone === "supportive",
      )
      .map((e) => ({ a: e.student_a_name, b: e.student_b_name }));

    const result = optimizeSeatingFromFusedGraph(seatRow.state_json as Record<string, unknown>, {
      scoreByName,
      extraAvoidPairs,
      extraBuddyPairs,
    });

    if (!apply || !result.improved) {
      return json({
        ok: true,
        applied: false,
        improved: result.improved,
        swaps: result.swaps,
        before_metrics: result.before_metrics,
        after_metrics: result.after_metrics,
        locked_preserved: result.locked_preserved,
        external_send: false,
      });
    }

    const nextRev = Number(seatRow.revision || 1) + 1;
    const { data: saved, error: saveErr } = await context.adminDb
      .from("classroom_studios")
      .update({
        state_json: result.next_state,
        revision: nextRev,
        source: "graph_smart_seating",
        snapshot_as_of: getProactiveBeijingParts().isoDate,
        updated_by: context.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", context.workspaceId)
      .eq("studio_id", seatRow.studio_id)
      .select("studio_id,class_name,kind,schema_version,revision,source,snapshot_as_of,state_json,updated_at")
      .single();
    if (saveErr) {
      throw new ApiError(500, "db_error", `保存图谱智能换座方案失败：${saveErr.message}`);
    }
    return json({
      ok: true,
      applied: true,
      improved: result.improved,
      swaps: result.swaps,
      before_metrics: result.before_metrics,
      after_metrics: result.after_metrics,
      locked_preserved: result.locked_preserved,
      studio: saved,
      external_send: false,
    });
  }

  if (action === "agent_memory_mutate") {
    const op = text(body.op, 32);
    const nowIso = new Date().toISOString();
    if (op === "update_prefs") {
      const nextPrefs = normalizeAgentExecutionPrefs(
        body.prefs && typeof body.prefs === "object" ? body.prefs : body,
      );
      nextPrefs.updated_at = nowIso;
      const summary = `默认格式:${nextPrefs.default_doc_format === "word_docx" ? "Word" : "PDF"} · 默认带答案:${nextPrefs.include_answer_key_by_default ? "是" : "否"} · 自动验算:${nextPrefs.auto_verify_math ? "是" : "否"} · 直出免反问:${nextPrefs.direct_execute_without_asking ? "是" : "否"}`;
      const { error: upErr } = await context.adminDb
        .from("memories")
        .upsert(
          {
            workspace_id: context.workspaceId,
            memory_id: AGENT_EXECUTION_PREFS_MEMORY_ID,
            category: "preferences",
            content: summary,
            state: "active",
            memory: {
              kind: "agent_execution_prefs",
              ...nextPrefs,
            },
            deleted_at: null,
            updated_at: nowIso,
          },
          { onConflict: "workspace_id,memory_id" },
        );
      if (upErr) {
        throw new ApiError(500, "db_error", `保存直出执行偏好失败：${upErr.message}`);
      }
      return json({ ok: true, op: "update_prefs", execution_prefs: nextPrefs, external_send: false });
    }

    if (op === "add") {
      const content = text(body.content, 300);
      if (!content || content.length < 2) {
        throw new ApiError(400, "invalid_request", "请输入至少 2 个字的记忆内容");
      }
      const rawCat = text(body.category, 32) || "teaching";
      const category = normalizeMemoryCategoryForDb(rawCat);
      const pinned = body.pinned !== false;
      const memoryId = `mem_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
      const { data: inserted, error: insErr } = await context.adminDb
        .from("memories")
        .insert({
          workspace_id: context.workspaceId,
          memory_id: memoryId,
          category,
          content,
          state: "active",
          memory: { kind: "teacher_pinned", pinned },
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("memory_id,category,content,state,memory,created_at,updated_at")
        .single();
      if (insErr) {
        throw new ApiError(500, "db_error", `新增记忆失败：${insErr.message}`);
      }
      return json({
        ok: true,
        op: "add",
        item: toGovernedMemoryItem((inserted || {}) as Record<string, unknown>),
        external_send: false,
      });
    }

    if (op === "update") {
      const memoryId = text(body.memory_id, 120);
      if (!memoryId) throw new ApiError(400, "invalid_request", "缺少 memory_id");
      const { data: existing } = await context.adminDb
        .from("memories")
        .select("memory_id,category,content,state,memory,created_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", memoryId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!existing) throw new ApiError(404, "memory_not_found", "未找到该条记忆");
      if (isInternalSystemMemoryRow(existing as Record<string, unknown>)) {
        throw new ApiError(403, "system_memory_protected", "系统内部配置项请通过对应开关修改");
      }
      const nextContent = typeof body.content === "string" ? text(body.content, 300) : String(existing.content || "");
      if (!nextContent || nextContent.length < 2) {
        throw new ApiError(400, "invalid_request", "记忆内容不能少于 2 个字");
      }
      const rawCat = typeof body.category === "string" ? text(body.category, 32) : String(existing.category || "teaching");
      const nextCategory = normalizeMemoryCategoryForDb(rawCat || String(existing.category || "teaching"));
      const existingMem = existing.memory && typeof existing.memory === "object" && !Array.isArray(existing.memory)
        ? (existing.memory as Record<string, unknown>)
        : {};
      const nextMem = {
        ...existingMem,
        ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
      };
      const { data: updated, error: updErr } = await context.adminDb
        .from("memories")
        .update({
          content: nextContent,
          category: nextCategory,
          memory: nextMem,
          updated_at: nowIso,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", memoryId)
        .select("memory_id,category,content,state,memory,created_at,updated_at")
        .single();
      if (updErr) {
        throw new ApiError(500, "db_error", `修改记忆失败：${updErr.message}`);
      }
      return json({
        ok: true,
        op: "update",
        item: toGovernedMemoryItem((updated || {}) as Record<string, unknown>),
        external_send: false,
      });
    }

    if (op === "delete") {
      const memoryId = text(body.memory_id, 120);
      if (!memoryId) throw new ApiError(400, "invalid_request", "缺少 memory_id");
      const { data: existing } = await context.adminDb
        .from("memories")
        .select("memory_id,memory")
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", memoryId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!existing) {
        return json({ ok: true, op: "delete", memory_id: memoryId, deleted: false, external_send: false });
      }
      if (isInternalSystemMemoryRow(existing as Record<string, unknown>)) {
        throw new ApiError(403, "system_memory_protected", "系统内部配置项不支持删除");
      }
      const { error: delErr } = await context.adminDb
        .from("memories")
        .update({ state: "superseded", deleted_at: nowIso, updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", memoryId);
      if (delErr) {
        throw new ApiError(500, "db_error", `删除记忆失败：${delErr.message}`);
      }
      return json({ ok: true, op: "delete", memory_id: memoryId, deleted: true, external_send: false });
    }

    throw new ApiError(400, "invalid_request", "不支持的记忆操作类型");
  }

  if (action === "classroom_comments_sync_graph") {
    const className = text(body.class_name, 60);
    if (!className) throw new ApiError(400, "invalid_request", "缺少 class_name");
    const [fused, existingRes] = await Promise.all([
      loadFusedStudentGraphFromDb({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        classFilter: className,
      }),
      context.adminDb
        .from("classroom_studios")
        .select("studio_id,class_name,kind,schema_version,revision,source,snapshot_as_of,state_json,updated_at")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", "comments")
        .maybeSingle(),
    ]);
    const todayIso = getProactiveBeijingParts().isoDate;
    const nowIso = new Date().toISOString();
    const existingRow = existingRes.data;
    const baseState =
      existingRow?.state_json && typeof existingRow.state_json === "object"
        ? (existingRow.state_json as Record<string, unknown>)
        : buildDefaultStudioFromRoster(
            className,
            "comments",
            fused.student_summaries.map((s) => s.name),
          );
    const enriched = injectFusedGraphEvidenceIntoComments(baseState, fused);
    const studioId = existingRow?.studio_id || makeStudioId(className, "comments");
    const nextRev = existingRow ? Number(existingRow.revision || 1) + 1 : 1;
    const { data: saved, error: saveErr } = await context.adminDb
      .from("classroom_studios")
      .upsert(
        {
          workspace_id: context.workspaceId,
          studio_id: studioId,
          class_name: className,
          kind: "comments",
          schema_version: 1,
          revision: nextRev,
          source: "graph_enriched_comments",
          snapshot_as_of: todayIso,
          state_json: enriched.state,
          updated_by: context.user.id,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,studio_id" },
      )
      .select("studio_id,class_name,kind,schema_version,revision,source,snapshot_as_of,state_json,updated_at")
      .single();
    if (saveErr) {
      throw new ApiError(500, "db_error", `灌入融合图谱素材失败：${saveErr.message}`);
    }
    return json({
      ok: true,
      studio: saved,
      enriched_students: enriched.enriched_students,
      added_bullets: enriched.added_bullets,
      external_send: false,
    });
  }

  if (action === "classroom_comments_audit_all") {
    const className = text(body.class_name, 60);
    if (!className) throw new ApiError(400, "invalid_request", "缺少 class_name");
    const approvedOnly = body.approved_only === true;
    const { data: row } = await context.adminDb
      .from("classroom_studios")
      .select("studio_id,class_name,state_json")
      .eq("workspace_id", context.workspaceId)
      .eq("class_name", className)
      .eq("kind", "comments")
      .maybeSingle();
    if (!row || !row.state_json || typeof row.state_json !== "object") {
      throw new ApiError(404, "comments_not_found", "请先初始化当前班级的评语工作台");
    }
    const stateObj = row.state_json as Record<string, unknown>;
    const audit = auditAllClassComments(stateObj);
    const csvText = buildCommentsAcademicCsv(stateObj, { approvedOnly });
    return json({
      ok: true,
      audit,
      csv_text: csvText,
      approved_only: approvedOnly,
      external_send: false,
    });
  }

  // ---- M98 (#1): Photo / Pasted Score Sheet Parse & Whole-Class Commit ----
  if (action === "score_sheet_parse") {
    let rawText = longText(body.text, 24_000) || "";
    const imageBase64 = typeof body.image_base64 === "string" ? body.image_base64.trim() : "";
    const imageDataUrlInput = typeof body.image_data_url === "string" ? body.image_data_url.trim() : "";
    const mimeType = text(body.mime_type, 40) || "image/jpeg";
    if (!rawText.trim() && (imageBase64 || imageDataUrlInput)) {
      const dataUrl = imageDataUrlInput.startsWith("data:")
        ? imageDataUrlInput
        : `data:${mimeType};base64,${imageBase64}`;
      const ocrHint =
        "请逐行提取这张成绩单/小测登记表中的每位学生姓名、分数（或标注缺考）及简短错因备注，每行输出格式「姓名 分数 备注」，不要加多余解释。";
      rawText = await ocrImagesWithQwenVision([dataUrl], ocrHint);
      if (!rawText.trim()) {
        throw new ApiError(422, "score_ocr_empty", "未能从照片中识别出清晰姓名与分数，请调整角度重拍或粘贴文本");
      }
    }
    if (!rawText.trim()) {
      throw new ApiError(400, "invalid_request", "请上传成绩单照片或粘贴成绩文本");
    }

    const defaultClassName = text(body.class_name, 60) || "";
    const title = text(body.title, 60) || "";
    const subject = text(body.subject, 24) || "数学";
    const maxScore = typeof body.max_score === "number" ? body.max_score : 100;
    const observedOn = text(body.observed_on, 16) || getProactiveBeijingParts().isoDate;

    const { data: rosterRows } = await context.adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .limit(300);

    const parsed = parseScoreSheetText({
      text: rawText,
      roster: (Array.isArray(rosterRows) ? rosterRows : []) as Array<{
        student_id: string;
        name: string;
        class_name?: string | null;
        profile?: Record<string, unknown> | null;
      }>,
      defaultClassName,
      title,
      subject,
      maxScore,
      observedOn,
    });
    return json({
      ok: true,
      ...parsed,
      ocr_text: imageBase64 || imageDataUrlInput ? rawText.slice(0, 6000) : undefined,
      external_send: false,
    });
  }

  if (action === "score_sheet_commit") {
    const entries = Array.isArray(body.entries) ? (body.entries as ScoreSheetParsedEntry[]) : [];
    if (entries.length === 0) {
      throw new ApiError(400, "invalid_request", "请至少勾选一条学生成绩记录");
    }
    const title = text(body.title, 60) || `${getProactiveBeijingParts().isoDate} 随堂小测`;
    const subject = text(body.subject, 24) || "数学";
    const className = text(body.class_name, 60) || "本班";
    const maxScore = typeof body.max_score === "number" && Number.isFinite(body.max_score) ? body.max_score : 100;
    const observedOn = text(body.observed_on, 16) || getProactiveBeijingParts().isoDate;
    const out = await commitScoreSheetToGraph({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      title,
      subject,
      className,
      maxScore,
      observedOn,
      entries,
    });
    const lowCount = entries.filter((e) => {
      const sc = Number((e as unknown as Record<string, unknown>).score);
      return Number.isFinite(sc) && maxScore > 0 && sc / maxScore < 0.6;
    }).length;
    await dispatchPostIngestEvent({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      event: {
        eventKind: "score_sheet_committed",
        refId: `${className}:${title}:${observedOn}`,
        title: `${className} ${title} 成绩已入图谱`,
        summary: `已归档 ${entries.length} 人成绩，待重点关注 ${lowCount} 人。`,
        className,
        subject,
        anomalyCount: lowCount,
      },
    }).catch(() => {});
    return json(out);
  }

  // ---- M98 (#3): Classroom Recording Sticking-Points -> Fused Graph + Tonight 3-Tier Homework ----
  if (action === "recording_sync_graph_and_homework") {
    const recordingId = text(body.recording_id, 120);
    if (!recordingId) throw new ApiError(400, "invalid_request", "缺少 recording_id");
    const apply = body.apply === true;
    const { data: recRow } = await context.adminDb
      .from("classroom_recordings")
      .select("recording_id,lesson_title,subject,class_name,recorded_at,transcript,narrative_summary,review_markdown,knowledge_points")
      .eq("workspace_id", context.workspaceId)
      .eq("recording_id", recordingId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!recRow) {
      throw new ApiError(404, "recording_not_found", "未找到对应的课堂实录记录");
    }
    const fused = await loadFusedStudentGraphFromDb({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      classFilter: (recRow.class_name as string | null) || "ALL",
    });
    const observedOn = getProactiveBeijingParts().isoDate;
    if (apply) {
      const committed = await commitRecordingStickingPointsToGraph({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        recording: recRow as Record<string, unknown> & { recording_id: string },
        fusedGraph: fused,
        observedOn,
      });
      return json({ ...committed, applied: true });
    }
    const plan = extractRecordingStickingPointsAndHomeworkPlan({
      recording: recRow as Record<string, unknown> & { recording_id: string },
      fusedGraph: fused,
      observedOn,
    });
    return json({ ok: true, applied: false, inserted_events: 0, plan, external_send: false });
  }

  // ---- M99 (#4): Batch / Voice Resolve Homework Corrections ----
  if (action === "correction_ledger_resolve") {
    const classFilter = text(body.class_name, 60) || "ALL";
    const itemKeys = Array.isArray(body.item_keys)
      ? body.item_keys.map((k) => String(k || "").trim()).filter(Boolean)
      : [];
    const spokenText = longText(body.spoken_text, 2000) || "";
    const awardPoints = body.award_points !== false;
    if (itemKeys.length === 0 && !spokenText.trim()) {
      throw new ApiError(400, "invalid_request", "请勾选待消账学生或输入过关名单");
    }
    const [fused, eventsRes] = await Promise.all([
      loadFusedStudentGraphFromDb({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        classFilter,
      }),
      context.adminDb
        .from("student_events")
        .select("event_id,kind,class_name,student_ids,student_labels,topic,canonical_topic,summary,observed_on,recorded_at,updated_at")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(240),
    ]);
    const ledger = buildCorrectionLedgerAndReforgePlan({
      fusedGraph: fused,
      events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
      className: classFilter !== "ALL" ? classFilter : null,
    });
    const selected = selectCorrectionItemsToResolve({
      pendingItems: ledger.pending_items,
      itemKeys,
      spokenText,
    });
    const observedOn = getProactiveBeijingParts().isoDate;
    const out = await commitCorrectionResolutions({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      actorId: context.user.id,
      items: selected,
      awardPoints,
      observedOn,
    });
    return json(out);
  }

  // ---- M100 (#5): Create School Notice Task + 52-Student Collection Checklist (Text or Photo OCR) ----
  if (action === "notice_collection_create") {
    let rawText = longText(body.text, 16_000) || "";
    const imageBase64 = typeof body.image_base64 === "string" ? body.image_base64.trim() : "";
    const mimeType = text(body.mime_type, 40) || "image/jpeg";
    if (!rawText.trim() && imageBase64) {
      rawText = await ocrImagesWithQwenVision(
        [`data:${mimeType};base64,${imageBase64}`],
        "请完整准确提取这张学校通知截图里的文字内容（保留标题、截止时间、必交材料与调课说明），不要加多余解释。",
      );
      if (!rawText.trim()) {
        throw new ApiError(422, "notice_ocr_empty", "未能从通知截图中识别出文字，请重新截图或直接粘贴通知正文");
      }
    }
    if (!rawText.trim()) {
      throw new ApiError(400, "invalid_request", "请粘贴学校通知正文或上传通知截图");
    }
    const defaultClassName = text(body.class_name, 60) || "";
    const createTask = body.create_task !== false;
    const observedOn = getProactiveBeijingParts().isoDate;
    const { data: rosterRows } = await context.adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .limit(300);

    const checklist = parseSchoolNoticeToChecklist({
      text: rawText,
      roster: (Array.isArray(rosterRows) ? rosterRows : []) as Array<{ student_id: string; name: string; class_name?: string | null }>,
      defaultClassName,
      observedOn,
    });

    const nowIso = new Date().toISOString();

    // Preserve existing submission progress if the same collection_id is re-imported
    const { data: existingColRow } = await context.adminDb
      .from("memories")
      .select("memory_id,memory")
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", checklist.collection_id)
      .eq("state", "active")
      .is("deleted_at", null)
      .maybeSingle();
    if (existingColRow?.memory && typeof existingColRow.memory === "object") {
      const prevChecklist = (existingColRow.memory as Record<string, unknown>).checklist as
        | NoticeCollectionChecklist
        | undefined;
      if (prevChecklist && Array.isArray(prevChecklist.students)) {
        const prevById = new Map(prevChecklist.students.map((s) => [s.student_id, s]));
        let submittedCount = 0;
        for (const stu of checklist.students) {
          const prev = prevById.get(stu.student_id);
          if (prev?.submitted) {
            stu.submitted = true;
            stu.submitted_at = prev.submitted_at || nowIso;
            submittedCount += 1;
          }
        }
        checklist.submitted_count = submittedCount;
        checklist.pending_count = checklist.students.length - submittedCount;
        if (prevChecklist.linked_task_id) {
          checklist.linked_task_id = prevChecklist.linked_task_id;
        }
      }
    }

    let linkedTaskCreated = false;
    if (createTask) {
      const taskId = checklist.linked_task_id || `task_col_${checklist.collection_id.slice(-10)}`;
      const taskTitle = `收齐：${checklist.title}`;
      const taskNote = `必交材料：${checklist.required_items.join("、")}${checklist.schedule_impact ? ` · 课表影响：${checklist.schedule_impact}` : ""}`.slice(0, 300);
      const taskStage = checklist.pending_count === 0 && checklist.students.length > 0 ? "done" : "todo";
      const { error: tErr } = await context.adminDb
        .from("tasks")
        .upsert(
          {
            workspace_id: context.workspaceId,
            task_id: taskId,
            title: taskTitle,
            stage: taskStage,
            due_date: checklist.due_date,
            note: taskNote,
            task: {
              task_id: taskId,
              title: taskTitle,
              stage: taskStage,
              due_date: checklist.due_date,
              note: taskNote,
              source: "notice_collection",
              collection_id: checklist.collection_id,
              class_name: checklist.class_name,
            },
            updated_at: nowIso,
            deleted_at: null,
          },
          { onConflict: "workspace_id,task_id" },
        );
      if (tErr) {
        throw new ApiError(500, "db_error", `同步关联待办失败：${tErr.message}`);
      }
      checklist.linked_task_id = taskId;
      linkedTaskCreated = true;
    }

    const { error: mErr } = await context.adminDb
      .from("memories")
      .upsert(
        {
          workspace_id: context.workspaceId,
          memory_id: checklist.collection_id,
          category: "class",
          content: `[通知收齐] ${checklist.title} (${checklist.class_name})`,
          state: "active",
          memory: {
            kind: NOTICE_COLLECTION_MEMORY_KIND,
            checklist,
          },
          deleted_at: null,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,memory_id" },
      );
    if (mErr) throw new ApiError(500, "db_error", `保存收齐清点卡失败：${mErr.message}`);
    await dispatchPostIngestEvent({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      event: {
        eventKind: "notice_collection_created",
        refId: checklist.collection_id,
        title: checklist.title,
        summary: `必交：${checklist.required_items.join("、")}（待交 ${checklist.pending_count} 人）`,
        className: checklist.class_name,
        dueDate: checklist.due_date || null,
      },
    }).catch(() => {});
    return json({
      ok: true,
      checklist,
      linked_task_created: linkedTaskCreated,
      ocr_text: imageBase64 ? rawText.slice(0, 2000) : undefined,
      external_send: false,
    });
  }

  if (action === "notice_collection_toggle") {
    const collectionId = text(body.collection_id, 120);
    if (!collectionId) throw new ApiError(400, "invalid_request", "缺少 collection_id");
    const op = text(body.op, 32) || "toggle";
    const nowIso = new Date().toISOString();

    if (op === "delete") {
      const { error: delErr } = await context.adminDb
        .from("memories")
        .update({ state: "superseded", deleted_at: nowIso, updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("memory_id", collectionId);
      if (delErr) throw new ApiError(500, "db_error", `归档清点卡失败：${delErr.message}`);
      return json({ ok: true, op: "delete", collection_id: collectionId, external_send: false });
    }

    const { data: row } = await context.adminDb
      .from("memories")
      .select("memory_id,memory")
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", collectionId)
      .is("deleted_at", null)
      .maybeSingle();
    const mem = row?.memory && typeof row.memory === "object" ? (row.memory as Record<string, unknown>) : null;
    if (!mem || mem.kind !== NOTICE_COLLECTION_MEMORY_KIND || !mem.checklist) {
      throw new ApiError(404, "collection_not_found", "未找到对应的收齐清点卡");
    }

    const studentIds = Array.isArray(body.student_ids) ? body.student_ids.map((s) => String(s)) : undefined;
    const spokenText = longText(body.spoken_text, 2000) || undefined;
    const markSubmitted = typeof body.mark_submitted === "boolean" ? body.mark_submitted : undefined;

    const updated = applyNoticeCollectionToggle({
      checklist: mem.checklist as NoticeCollectionChecklist,
      studentIds,
      spokenText,
      markSubmitted,
      nowIso,
    });

    const { error: uErr } = await context.adminDb
      .from("memories")
      .update({
        memory: { kind: NOTICE_COLLECTION_MEMORY_KIND, checklist: updated.checklist },
        updated_at: nowIso,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("memory_id", collectionId);
    if (uErr) throw new ApiError(500, "db_error", `更新收齐进度失败：${uErr.message}`);

    // Bidirectional linked task sync: done when pending_count === 0, reopen to todo when unchecked
    if (updated.checklist.linked_task_id) {
      const nextStage = updated.checklist.pending_count === 0 && updated.checklist.students.length > 0 ? "done" : "todo";
      const { error: taskSyncErr } = await context.adminDb
        .from("tasks")
        .update({ stage: nextStage, updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("task_id", updated.checklist.linked_task_id);
      if (taskSyncErr) {
        console.warn("[notice_collection_toggle] linked task sync failed:", taskSyncErr.message);
      }
    }

    return json({
      ok: true,
      checklist: updated.checklist,
      changed_names: updated.changed_names,
      external_send: false,
    });
  }

  // ---- M101 (#9): Mutate This-Week Temporary Schedule Overrides (Zero Mutation to Permanent Timetable) ----
  if (action === "temp_schedule_override_mutate") {
    const op = text(body.op, 32) || "parse_and_add";
    const nowMs = Date.now();
    const weekStart = getBeijingWeekStartIso(nowMs);
    const state = await loadTempScheduleOverridesFromDb(context.adminDb, context.workspaceId, nowMs);
    let nextOverrides = [...state.overrides];
    let addedDescription = "";

    if (op === "parse_and_add") {
      const rawText = longText(body.text, 500);
      const parsed = parseNaturalTempScheduleOverride(rawText, nowMs);
      if (!parsed.ok || !parsed.item) {
        throw new ApiError(400, "invalid_override_text", parsed.error || "无法解析临时调课描述");
      }
      nextOverrides = [
        ...nextOverrides.filter((o) => o.override_id !== parsed.item!.override_id),
        parsed.item,
      ];
      addedDescription = parsed.summary || describeTempOverride(parsed.item);
    } else if (op === "add") {
      const normalized = normalizeOverrideRecord(
        {
          kind: body.kind,
          week_start: weekStart,
          day_of_week: body.day_of_week,
          period: body.period,
          target_day_of_week: body.target_day_of_week,
          target_period: body.target_period,
          subject: body.subject,
          class_name: body.class_name,
          note: body.note,
          created_at: new Date(nowMs).toISOString(),
        },
        weekStart,
      );
      if (!normalized) {
        throw new ApiError(400, "invalid_override", "请填写有效的星期、节次和调课类型");
      }
      nextOverrides = [
        ...nextOverrides.filter((o) => o.override_id !== normalized.override_id),
        normalized,
      ];
      addedDescription = describeTempOverride(normalized);
    } else if (op === "remove") {
      const targetId = text(body.override_id, 120);
      if (!targetId) throw new ApiError(400, "invalid_request", "缺少 override_id");
      nextOverrides = nextOverrides.filter((o) => o.override_id !== targetId);
    } else if (op === "clear_week") {
      nextOverrides = [];
    } else {
      throw new ApiError(400, "invalid_op", `不支持的操作类型：${op}`);
    }

    const saved = await saveTempScheduleOverridesToDb(
      context.adminDb,
      context.workspaceId,
      nextOverrides,
      nowMs,
    );
    const applied = applyTempScheduleOverrides([], saved, nowMs);
    return json({
      ok: true,
      op,
      week_start: applied.week_start,
      next_reset_date: applied.next_reset_date,
      added_description: addedDescription || undefined,
      active_overrides: saved.map((ov) => ({
        ...ov,
        description: describeTempOverride(ov),
      })),
      summary_line: applied.summary_line,
      external_send: false,
    });
  }

  if (action === "open_question_search") {
    const query = text(body.query, 260);
    if (!query) throw new ApiError(400, "invalid_request", "请输入要检索的知识点或题目关键词");
    const grade = text(body.grade, 32);
    const subject = text(body.subject, 32);
    const questionType = text(body.question_type, 32);
    const difficulty = text(body.difficulty, 24);
    const count = Math.max(1, Math.min(10, Number(body.count ?? 5) || 5));

    const quota = await resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId);
    const { data: aiRow } = await context.adminDb
      .from("workspace_ai_settings")
      .select("image_api_key,voice_openai_api_key,saved_profiles")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();
    const savedProfs = aiRow?.saved_profiles && typeof aiRow.saved_profiles === "object"
      ? (aiRow.saved_profiles as Record<string, { api_key?: string }>)
      : {};
    const ownOpenAiKey =
      (await decryptSecret(savedProfs.openai?.api_key)) ||
      (await decryptSecret(aiRow?.voice_openai_api_key)) ||
      (await decryptSecret(aiRow?.image_api_key));
    const allowServerKey = Boolean(quota.is_owner || quota.allow_server_default_llm);

    const studioRes = await callDocStudio(
      "/search/questions",
      {
        query,
        grade,
        subject,
        question_type: questionType,
        difficulty,
        count,
        enrich_pages: true,
        ...(ownOpenAiKey ? { api_key_override: ownOpenAiKey } : {}),
        allow_server_key: allowServerKey,
      },
      42_000,
    );
    if (!studioRes || studioRes.ok !== true) {
      throw new ApiError(
        studioRes?.code === "byok_required" ? 402 : 502,
        String(studioRes?.code || "open_search_failed"),
        String(studioRes?.error || "全网公开搜题暂未返回结果，请换个关键词重试"),
      );
    }
    const summaryText = String(studioRes.summary || "").trim();
    const openCites = Array.isArray(studioRes.open_citations)
      ? (studioRes.open_citations as Array<{ title?: string; url?: string }>)
      : [];
    const allCites = Array.isArray(studioRes.citations)
      ? (studioRes.citations as Array<{ title?: string; url?: string }>)
      : openCites;
    const questions = parseOpenQuestionsFromSummary(summaryText, openCites.length > 0 ? openCites : allCites, {
      question_type: questionType,
      difficulty,
    });
    return json({
      ok: true,
      query,
      grade,
      subject,
      question_type: questionType,
      difficulty,
      questions,
      summary: summaryText,
      open_citations: openCites,
      citations: allCites,
      skipped_gated_domains: Number(studioRes.skipped_gated_domains || 0),
      login_required: false,
      ms: Number(studioRes.ms || 0),
    });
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

  const calendarPushPostResp = await handleCalendarPushPost(action, body, context, {
    text,
    resolveCloudLlmConfig,
    scheduleBackground,
    runL4ProactiveScanForWorkspace,
  });
  if (calendarPushPostResp) return calendarPushPostResp;

  // ============================================================================
  // OpenMausBot-Style Voice Call & Alibaba Cloud Qwen Audio (TTS + ASR + Realtime)
  // ============================================================================
  const voiceTemplatesPostResp = await handleVoiceTemplatesPost(action, body, context, {
    text,
    longText,
    getServerDefaultLlm,
    resolveCloudLlmConfig,
    scheduleBackground,
    dispatchUrgentCallPush,
    ringScheduledUrgentCallById,
  });
  if (voiceTemplatesPostResp) return voiceTemplatesPostResp;

  const zhixueQbPostResp = await handleZhixueQbPost(action, body, context, {
    text,
    syncZhixueHomeworkChainsForWorkspace,
  });
  if (zhixueQbPostResp) return zhixueQbPostResp;


  // =========================================================================
  // M41 CORE PARITY + AES-256-GCM BYOK VOICE AUTHORIZER + OWNER BETA ADMIN
  // =========================================================================
  const coreBucketPostResp = await handleCoreBucketPost(action, body, request, context, {
    text,
    longText,
    resolveCloudLlmConfig,
    saveCoreV2AnticipatoryPrefs,
    buildCoreV2AnticipatoryView,
    syncZhixueHomeworkChainsForWorkspace,
  });
  if (coreBucketPostResp) return coreBucketPostResp;

  // M45: Ultra-low-token incremental classroom checkpoint nudge (~400-800 tokens per check)
  const classroomRecordingsPostResp = await handleClassroomRecordingsPost(action, body, request, context, {
    text,
    longText,
    getServerDefaultLlm,
    resolveCloudLlmConfig,
  });
  if (classroomRecordingsPostResp) return classroomRecordingsPostResp;

  // M72: L5 Morning Ready Desk Actions (Ingest / Build & Produce / Deliverable Action / Settings)
  const l5DeskPostResp = await handleL5DeskPost(action, body, context, {
    text,
    resolveCloudLlmConfig,
    scheduleBackground,
    sendExpoPushBestEffort,
  });
  if (l5DeskPostResp) return l5DeskPostResp;



  // ---- M77 Per-workspace Sandbox UI Customization ----
  const studiosPostResp = await handleClassroomStudiosPost(action, body, context, {
    text,
    resolveCloudLlmConfig,
  });
  if (studiosPostResp) return studiosPostResp;

  // ---- M73 L4 Event-Driven Homework Action Chains & Agent Bucket Space Actions ----

  // ---- M80 Ingest Reflex endpoints (manual observation / document intake + one-tap safe execution) ----
  const homeroomOpsPostResp = await handleHomeroomOpsPost(action, body, context, {
    text,
    resolveCloudLlmConfig,
    ocrImagesWithQwenVision,
  });
  if (homeroomOpsPostResp) return homeroomOpsPostResp;

  // Mobile client crash telemetry (M75): sanitized, fingerprint-deduplicated within 24h window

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
