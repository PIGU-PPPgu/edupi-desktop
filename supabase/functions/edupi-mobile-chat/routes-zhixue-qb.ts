/**
 * M85-C: Domain route module — Question Bank OAuth/API Keys, Device MCP, Zhixue Analytics & Classroom Profile Feedback.
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import { applyClassroomProfileFeedback } from "./classroom-adaptive.ts";
import { syncZhixueSnapshotIntoUnifiedProfiles } from "./connector-sync.ts";
import { dispatchPostIngestEvent } from "./event-bus.ts";
import { decryptCredentialRecord, encryptCredentialRecord } from "./crypto-quota.ts";
import { generateZhixueMonthlyReportPack } from "./harness.ts";
import {
  claimDeviceMcpCallCloud,
  completeDeviceMcpCallCloud,
  disconnectQuestionBankCloud,
  exchangeQuestionBankOAuthCloud,
  isQuestionBankProvider,
  saveQuestionBankApiKeyCloud,
  saveQuestionBankClientCredentialsCloud,
  startQuestionBankOAuthCloud,
  testAndListQuestionBankToolsCloud,
} from "./question-bank.ts";
import { autoClearZhixueReauthSignalsCloud } from "./source-health.ts";
import {
  buildZhixueClassAnalytics,
  buildZhixueSnapshotKey,
  getZhixueSubjectName,
  normalizeExternalZhixueSnapshot,
  probeZhixueClassesHttp,
  syncZhixueMonthFromCloud,
  upsertZhixueSnapshotToDb,
  verifyZhixueCredentialsHttp,
  ZhixueClassMismatchError,
  type ZhixueSnapshotRow,
  type ZhixueStoredCredentials,
} from "./zhixue.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface ZhixueQbRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  syncZhixueHomeworkChainsForWorkspace: (
    adminDb: AdminDb,
    workspaceId: string,
    opts?: { maxReports?: number; sendPush?: boolean },
  ) => Promise<unknown>;
}

export async function handleZhixueQbPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: ZhixueQbRouteDeps,
): Promise<Response | null> {
  const { text, syncZhixueHomeworkChainsForWorkspace } = deps;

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
      let unifiedSync = { matchedProfiles: 0, upsertedEvents: 0 };
      try {
        unifiedSync = await syncZhixueSnapshotIntoUnifiedProfiles(
          context.adminDb,
          context.workspaceId,
          saved,
        );
      } catch {
        // non-fatal
      }
      let autoChains = { createdCount: 0, totalChains: 0, latestTitle: null as string | null };
      try {
        autoChains = await syncZhixueHomeworkChainsForWorkspace(context.adminDb, context.workspaceId, {
          maxReports: 3,
          sendPush: true,
        });
      } catch {
        // non-fatal
      }
      await dispatchPostIngestEvent({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        event: {
          eventKind: "zhixue_synced",
          refId: `${saved.class_name}:${saved.month}`,
          title: `智学网学情已同步：${saved.class_name} ${saved.month}`,
          summary: `共 ${saved.reports_count} 份作业、${saved.students_count} 名学生，已归档统一档案 ${unifiedSync.matchedProfiles} 人。`,
          className: saved.class_name,
          subject: getZhixueSubjectName(saved.subject_code),
        },
      }).catch(() => {});
      return json({
        ok: true,
        snapshot: buildZhixueClassAnalytics(saved),
        available_classes: synced.discoveredClasses,
        available_months: synced.availableMonths,
        l4_chains_created: autoChains.createdCount,
        unified_profiles_synced: unifiedSync.matchedProfiles,
        unified_events_synced: unifiedSync.upsertedEvents,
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
    // M124 (P1): Desktop Zhixue uploads also normalize into unified student profiles & trigger silent homework chains
    const unifiedSync = await syncZhixueSnapshotIntoUnifiedProfiles(
      context.adminDb,
      context.workspaceId,
      saved,
    ).catch(() => ({ matchedProfiles: 0, upsertedEvents: 0 }));
    await syncZhixueHomeworkChainsForWorkspace(context.adminDb, context.workspaceId, {
      maxReports: 3,
      sendPush: false,
    }).catch(() => {});
    await dispatchPostIngestEvent({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      event: {
        eventKind: "zhixue_synced",
        refId: `desktop:${saved.class_name}:${saved.month}`,
        title: `桌面端智学学情已同步：${saved.class_name} ${saved.month}`,
        summary: `共 ${saved.reports_count} 份作业、${saved.students_count} 名学生，已归档统一档案 ${unifiedSync.matchedProfiles} 人。`,
        className: saved.class_name,
        subject: getZhixueSubjectName(saved.subject_code),
      },
    }).catch(() => {});
    return json({
      ok: true,
      snapshot_key: saved.snapshot_key,
      reports_count: saved.reports_count,
      students_count: saved.students_count,
      unified_profiles_synced: unifiedSync.matchedProfiles,
      unified_events_synced: unifiedSync.upsertedEvents,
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

  return null;
}
