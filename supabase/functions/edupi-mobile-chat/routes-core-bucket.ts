/**
 * M86-C: Domain route module — Core Parity / V2 Verify, Owner Beta Admin,
 * L4 Event-Driven Homework Chains, Client Crash Telemetry & Agent Bucket Spaces.
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  isValidBucketFolder,
  recomputeSpaceCounters,
  searchBucketIndexRows,
  workspaceSpaceId,
  type BucketIndexedFile,
} from "./bucket-spaces.ts";
import {
  buildDefaultStudioFromRoster,
  makeStudioId,
  type ClassroomStudioRow,
} from "./classroom-studios.ts";
import { normalizeClientErrorPayload } from "./client-errors.ts";
import {
  claimDesktopCoreRpc,
  completeDesktopCoreRpc,
  decideCoreReviewItem,
  dispatchCoreAutonomyAction,
  eraseCoreUsageData,
  mutateCoreReflection,
  mutateMaterialScheduleLink,
  mutateParentConfirmation,
  resolveScheduleConflict,
  runCoreMemoryRecall,
  runOrMutateCorePreparation,
  setCoreUsageConsent,
  syncUnifiedCloudSessions,
} from "./core-parity.ts";
import {
  runCloudBktDiagnosis,
  solveCloudBalancedGroups,
  solveCloudSeatingChart,
  verifyCloudBalancedGroups,
  verifyCloudExamBudget,
  verifyCloudParentMessage,
  verifyCloudSeatingChart,
  verifyCloudStudentReports,
  type CloudAnticipatoryPrefs,
} from "./core-v2-engine.ts";
import {
  authorizeAndConsumeVoiceCall,
  createBetaAccountForOwner,
  createBetaInviteCodeForOwner,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  isOwnerIdentity,
  maskPlainSecret,
  migratePlaintextWorkspaceKeys,
  normalizeVoiceRealtimeProtocol,
  normalizeVoiceRealtimeProvider,
  parseVoiceRealtimeConfigFromSavedProfiles,
  resolveWorkspaceQuotaPolicy,
  sanitizeVoiceRealtimeConfigForClient,
  toggleBetaInviteCodeForOwner,
  VOICE_REALTIME_PROFILE_KEY,
  type VoiceRealtimeConfigStored,
  type VoiceRealtimeCustomStored,
} from "./crypto-quota.ts";
import { callDocStudioStream } from "./harness.ts";
import type { CloudLlmConfigLike } from "./l4-engine.ts";
import {
  appendHomeworkEvidenceToComments,
  applyHomeworkPointsBatch,
  buildZeroNameMeetingSummaryFromZhixue,
  computeNextFeedbackWeight,
  undoHomeworkPointsBatch,
  type HomeworkProposalItem,
  type HomeworkScanFacts,
  type ProposalKind,
  type ZhixueSnapshotInput,
} from "./l4-homework-chain.ts";
import {
  assertHostnameResolvesPublic,
  constantTimeEqual,
  createWorkspaceScopedSignedUrl,
  validateSafeExternalWssUrl,
} from "./security-guards.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface CoreBucketRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  longText: (value: unknown, max?: number) => string | null;
  resolveCloudLlmConfig: (adminDb: AdminDb, workspaceId: string) => Promise<CloudLlmConfigLike | null>;
  saveCoreV2AnticipatoryPrefs: (
    adminDb: AdminDb,
    workspaceId: string,
    rawPrefs: unknown,
  ) => Promise<CloudAnticipatoryPrefs>;
  buildCoreV2AnticipatoryView: (adminDb: AdminDb, workspaceId: string) => Promise<unknown>;
  syncZhixueHomeworkChainsForWorkspace: (
    adminDb: AdminDb,
    workspaceId: string,
    opts?: { maxReports?: number; sendPush?: boolean },
  ) => Promise<unknown>;
}

export async function handleCoreBucketPost(
  action: string | null,
  body: Record<string, unknown>,
  request: Request,
  context: WorkspaceContext,
  deps: CoreBucketRouteDeps,
): Promise<Response | null> {
  const {
    text,
    longText,
    resolveCloudLlmConfig,
    saveCoreV2AnticipatoryPrefs,
    buildCoreV2AnticipatoryView,
    syncZhixueHomeworkChainsForWorkspace,
  } = deps;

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
      custom_realtime: authz.custom_realtime ?? null,
      external_send: false,
    });
  }

  if (action === "get_voice_config") {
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

  if (action === "save_voice_config") {
    const activeProvider = normalizeVoiceRealtimeProvider(body.active_provider ?? body.provider);
    const activeVoice = text(body.active_voice ?? body.voice, 80);
    const clearCustom = body.clear_custom === true;
    const rawCustom =
      body.custom && typeof body.custom === "object" && !Array.isArray(body.custom)
        ? (body.custom as Record<string, unknown>)
        : null;
    const newVoiceOpenAiKey =
      typeof body.voice_openai_api_key === "string" && body.voice_openai_api_key.trim()
        ? body.voice_openai_api_key.trim()
        : null;
    const newVoiceQwenKey =
      typeof body.voice_qwen_api_key === "string" && body.voice_qwen_api_key.trim()
        ? body.voice_qwen_api_key.trim()
        : null;
    const clearVoiceOpenAi = body.clear_voice_openai_key === true;
    const clearVoiceQwen = body.clear_voice_qwen_key === true;

    const { data: existing } = await context.adminDb
      .from("workspace_ai_settings")
      .select("provider,base_url,model_id,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key,image_api_key,system_prompt_extra,tool_preset,thinking_level,execution_target,updated_at")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const existingRawProfiles =
      existing?.saved_profiles && typeof existing.saved_profiles === "object" && !Array.isArray(existing.saved_profiles)
        ? ({ ...(existing.saved_profiles as Record<string, unknown>) })
        : {};
    const existingVoice = parseVoiceRealtimeConfigFromSavedProfiles(existingRawProfiles);
    const prevCustom = existingVoice?.custom ?? null;

    let nextCustom: VoiceRealtimeCustomStored | null = clearCustom ? null : prevCustom;
    if (!clearCustom && rawCustom) {
      const wsUrlRaw = text(rawCustom.ws_url, 400) || "";
      const modelId = text(rawCustom.model_id, 140) || "";
      const label = text(rawCustom.label, 60);
      const voice = text(rawCustom.voice, 80) || "";
      const protocol = normalizeVoiceRealtimeProtocol(rawCustom.protocol);
      const useBetaHeader = rawCustom.use_beta_header === true;
      const clearCustomKey = rawCustom.clear_api_key === true;
      const newCustomKey =
        typeof rawCustom.api_key === "string" && rawCustom.api_key.trim()
          ? rawCustom.api_key.trim()
          : null;

      if (wsUrlRaw || modelId || activeProvider === "custom") {
        if (!wsUrlRaw) {
          throw new ApiError(400, "invalid_request", "请填写自定义实时语音 WebSocket 地址（wss://...）");
        }
        if (!modelId) {
          throw new ApiError(400, "invalid_request", "请填写自定义实时语音模型 ID");
        }
        let validatedWsUrl: string;
        try {
          validatedWsUrl = validateSafeExternalWssUrl(wsUrlRaw, "自定义实时语音 WebSocket 地址");
          await assertHostnameResolvesPublic(new URL(validatedWsUrl).hostname, "自定义实时语音 WebSocket 地址");
        } catch (urlErr) {
          throw new ApiError(
            400,
            "invalid_request",
            urlErr instanceof Error ? urlErr.message : "自定义实时语音 WebSocket 地址格式或地址不安全",
          );
        }

        // Prevent accidental or malicious exfiltration of a saved API key to a changed origin
        if (prevCustom?.api_key && !newCustomKey && !clearCustomKey && prevCustom.ws_url) {
          try {
            const prevOrigin = new URL(prevCustom.ws_url).origin;
            const nextOrigin = new URL(validatedWsUrl).origin;
            if (prevOrigin !== nextOrigin) {
              throw new ApiError(
                400,
                "reenter_api_key_required",
                "更换语音服务域名时请重新输入对应的 API Key",
              );
            }
          } catch (originErr) {
            if (originErr instanceof ApiError) throw originErr;
          }
        }

        const encryptedCustomKey = clearCustomKey
          ? null
          : newCustomKey
            ? await encryptSecret(newCustomKey)
            : prevCustom?.api_key
              ? await encryptSecret(prevCustom.api_key)
              : null;

        nextCustom = {
          label: label || null,
          protocol,
          ws_url: validatedWsUrl,
          model_id: modelId,
          voice,
          api_key: encryptedCustomKey,
          use_beta_header: useBetaHeader,
          updated_at: nowIso,
        };
      }
    }

    if (activeProvider === "custom" && (!nextCustom || !nextCustom.ws_url || !nextCustom.model_id)) {
      throw new ApiError(400, "invalid_request", "切换到自定义双工模型前，请先填写完整的 WSS 地址与模型 ID");
    }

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

    const nextVoiceStored: VoiceRealtimeConfigStored = {
      active_provider: activeProvider,
      active_voice: activeVoice || existingVoice?.active_voice || null,
      custom: nextCustom,
      updated_at: nowIso,
    };
    existingRawProfiles[VOICE_REALTIME_PROFILE_KEY] = nextVoiceStored;

    const { error } = await context.adminDb
      .from("workspace_ai_settings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          provider: existing?.provider || "deepseek",
          base_url: existing?.base_url || "https://api.deepseek.com",
          model_id: existing?.model_id || "deepseek-flash",
          api_key: existing?.api_key ?? null,
          saved_profiles: existingRawProfiles,
          voice_openai_api_key: finalVoiceOpenAi,
          voice_qwen_api_key: finalVoiceQwen,
          image_api_key: existing?.image_api_key ?? null,
          encryption_version: 2,
          system_prompt_extra: existing?.system_prompt_extra ?? null,
          tool_preset: existing?.tool_preset || "full",
          thinking_level: existing?.thinking_level || "medium",
          execution_target: existing?.execution_target || "auto",
          updated_by: context.user.id,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      );
    if (error) throw new ApiError(503, "voice_config_unavailable", "实时语音配置保存失败");

    const [sanitizedVoice, plainVO, plainVQ] = await Promise.all([
      sanitizeVoiceRealtimeConfigForClient(nextVoiceStored),
      decryptSecret(finalVoiceOpenAi),
      decryptSecret(finalVoiceQwen),
    ]);
    return json({
      ok: true,
      voice_realtime: sanitizedVoice,
      has_voice_openai_key: Boolean(plainVO),
      voice_openai_key_masked: maskPlainSecret(plainVO),
      has_voice_qwen_key: Boolean(plainVQ),
      voice_qwen_key_masked: maskPlainSecret(plainVQ),
      encrypted_at_rest: true,
      encryption_cipher: "AES-256-GCM",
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

  return null;
}
