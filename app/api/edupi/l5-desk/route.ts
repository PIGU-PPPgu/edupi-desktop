import { NextResponse } from "next/server";
import { captureEducationWriteScope } from "@/lib/edupi-cloud-request-scope";
import { resolveEduPiBridgeRoots } from "@/lib/edupi-core-snapshot";
import { ensureEduPiL5DaemonTarget } from "@/lib/edupi-l5-daemon-supervisor";
import { postL5EngineAction } from "@/lib/edupi-l5-engine-client";
import {
  callCloudL5MobileChat,
  collectDesktopFolderSignals,
  collectDingTalkSignals,
  collectFeishuSignals,
  collectZhixueCacheSignals,
  downloadDeliverableToLocal,
  mapL5BridgeSignalToLocalPerceptionEvent,
  probeDingTalkAuth,
  probeFeishuAuth,
  readL5BridgeConfig,
  saveL5BridgeConfig,
  toCloudL5Signal,
} from "@/lib/edupi-l5-bridge";
import {
  computeL5PerceptionEventId,
  emitL5ImplicitFeedback,
  emitL5PerceptionEvents,
  extractL5DueDate,
  mapMorningDeskActionToL5FeedbackDecision,
  redactL5PerceptionText,
} from "@/lib/edupi-l5-perception-emitter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const briefDate = url.searchParams.get("date") || "";
    const config = readL5BridgeConfig();
    const [dingtalkAuth, feishuAuth, cloudRes] = await Promise.all([
      probeDingTalkAuth(),
      probeFeishuAuth(),
      callCloudL5MobileChat({
        method: "GET",
        query: `mode=l5_morning_desk${briefDate ? `&date=${encodeURIComponent(briefDate)}` : ""}`,
        timeoutMs: 18_000,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      cloudConnected: cloudRes.connected,
      workspaceId: cloudRes.workspaceId,
      cloudError: !cloudRes.connected || cloudRes.status >= 400 ? String(cloudRes.data.error || "") : null,
      brief: cloudRes.data.brief ?? null,
      settings: cloudRes.data.settings ?? null,
      pendingSignals: Array.isArray(cloudRes.data.pending_signals) ? cloudRes.data.pending_signals : [],
      localBridge: {
        dingtalkAuth,
        feishuAuth,
        config,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action.trim() : "";

    if (action === "save_config") {
      const saved = saveL5BridgeConfig({
        ...(Array.isArray(body.watchedFolders) ? { watchedFolders: body.watchedFolders as string[] } : {}),
        ...(typeof body.outputFolder === "string" ? { outputFolder: body.outputFolder } : {}),
        ...(typeof body.dingtalkEnabled === "boolean" ? { dingtalkEnabled: body.dingtalkEnabled } : {}),
        ...(typeof body.feishuEnabled === "boolean" ? { feishuEnabled: body.feishuEnabled } : {}),
      });
      return NextResponse.json({ ok: true, config: saved });
    }

    if (action === "sync_sources") {
      const config = readL5BridgeConfig();
      let dataRoot: string | undefined;
      try {
        dataRoot = resolveEduPiBridgeRoots().dataRoot.root;
      } catch {
        dataRoot = undefined;
      }
      const [dtRes, fsRes, folderRes, zxRes] = await Promise.all([
        config.dingtalkEnabled
          ? collectDingTalkSignals(config.lookbackHours)
          : Promise.resolve({
              auth: { available: false, authenticated: false, userName: null, corpName: null, error: "已关闭钉钉同步" },
              signals: [],
              scanned: { todos: 0, events: 0, recentDocs: 0 },
            }),
        config.feishuEnabled
          ? collectFeishuSignals(config.lookbackHours)
          : Promise.resolve({
              auth: { available: false, authenticated: false, botAvailable: false, userAvailable: false, authExpired: false, error: "已关闭飞书同步" },
              signals: [],
              scanned: { chats: 0, messages: 0, tasks: 0, events: 0 },
            }),
        Promise.resolve(collectDesktopFolderSignals(config)),
        Promise.resolve(collectZhixueCacheSignals(dataRoot)),
      ]);
      const allSignals = [...dtRes.signals, ...fsRes.signals, ...folderRes.signals, ...zxRes.signals];
      const syncedAt = new Date().toISOString();
      saveL5BridgeConfig({
        lastSyncedAt: syncedAt,
        ...(config.feishuEnabled && fsRes.auth.authenticated ? { feishuLastSyncedAt: syncedAt } : {}),
      });

      const localEvents = allSignals.map(mapL5BridgeSignalToLocalPerceptionEvent);
      const localIngest = await emitL5PerceptionEvents(localEvents, {
        triggerCruise: body.triggerCruise !== false,
      });

      let cloudIngest: Record<string, unknown> = { ok: true, accepted: 0, filtered_noise: 0, batches: 0 };
      if (allSignals.length > 0) {
        const cloudSignals = allSignals.map(toCloudL5Signal);
        const CLOUD_BATCH_LIMIT = 40;
        let totalAccepted = 0;
        let totalFiltered = 0;
        let batches = 0;
        let lastError: Record<string, unknown> | null = null;
        for (let i = 0; i < cloudSignals.length; i += CLOUD_BATCH_LIMIT) {
          const chunk = cloudSignals.slice(i, i + CLOUD_BATCH_LIMIT);
          const isLast = i + CLOUD_BATCH_LIMIT >= cloudSignals.length;
          const res = await callCloudL5MobileChat({
            method: "POST",
            body: {
              action: "l5_ingest_signals",
              signals: chunk,
              mark_source_synced: config.dingtalkEnabled && dtRes.auth.authenticated ? "both" : "desktop_folder",
              auto_produce: isLast && body.autoProduce === true,
            },
            timeoutMs: 30_000,
          }).catch((err: unknown) => ({
            connected: false,
            workspaceId: null,
            status: 503,
            data: {
              ok: false,
              code: "cloud_transport_error",
              error: err instanceof Error ? err.message : String(err),
            } as Record<string, unknown>,
          }));
          batches += 1;
          if (!res.connected || res.status >= 400 || res.data.ok === false) {
            lastError = res.data;
            break;
          }
          totalAccepted += typeof res.data.accepted === "number" ? res.data.accepted : 0;
          totalFiltered += typeof res.data.filtered_noise === "number" ? res.data.filtered_noise : 0;
        }
        cloudIngest = lastError
          ? { ...lastError, accepted: totalAccepted, filtered_noise: totalFiltered, batches }
          : { ok: true, accepted: totalAccepted, filtered_noise: totalFiltered, batches };
      }
      return NextResponse.json({
        ok: true,
        dingtalk: { auth: dtRes.auth, scanned: dtRes.scanned, collected: dtRes.signals.length },
        feishu: { auth: fsRes.auth, scanned: fsRes.scanned, collected: fsRes.signals.length },
        desktopFolders: { scannedFolders: folderRes.scannedFolders, scannedFiles: folderRes.scannedFiles, collected: folderRes.signals.length },
        zhixueCache: { stats: zxRes.stats, collected: zxRes.signals.length },
        localIngest,
        cloudIngest,
      });
    }

    if (action === "run_build") {
      const [res, localCycleTriggered] = await Promise.all([
        callCloudL5MobileChat({
          method: "POST",
          body: {
            action: "l5_run_morning_build",
            produce_files: true,
            force_rebuild: body.forceRebuild === true,
            max_files: typeof body.maxFiles === "number" ? body.maxFiles : undefined,
          },
          timeoutMs: 180_000,
        }),
        ensureEduPiL5DaemonTarget()
          .then(async (target) => {
            if (!target) return false;
            const localRes = await postL5EngineAction(
              "/cycle",
              { scheduled: body.forceRebuild !== true },
              { baseUrl: target.baseUrl, authToken: target.authToken }
            );
            return localRes.status >= 200 && localRes.status < 300;
          })
          .catch(() => false),
      ]);
      const payload =
        res.data && typeof res.data === "object" && !Array.isArray(res.data)
          ? { ...res.data, localCycleTriggered }
          : res.data;
      return NextResponse.json(payload, { status: res.status >= 400 ? res.status : 200 });
    }

    if (action === "ingest_clip") {
      const noticeText = typeof body.noticeText === "string" ? body.noticeText.trim() : "";
      if (!noticeText) {
        return NextResponse.json({ ok: false, error: "请粘贴飞书、钉钉或学校通知正文" }, { status: 400 });
      }
      const sourceKind =
        body.sourceKind === "feishu"
          ? "feishu"
          : body.sourceKind === "dingtalk"
            ? "dingtalk"
            : "manual_clip";
      const cloudSourceKind = sourceKind === "dingtalk" ? "dingtalk" : "manual_clip";
      const safeContent = redactL5PerceptionText(noticeText, 800);
      const dueDate = extractL5DueDate(safeContent);
      const [localIngest, res] = await Promise.all([
        emitL5PerceptionEvents(
          safeContent
            ? [
                {
                  eventId: computeL5PerceptionEventId("l5clip", `${sourceKind}:${safeContent}`),
                  source:
                    sourceKind === "dingtalk" || sourceKind === "feishu"
                      ? "im_message"
                      : "academic_portal_notice",
                  sender: `desktop:l5-desk:clip:${sourceKind}`,
                  channel: "admin_group",
                  title: safeContent.slice(0, 80),
                  content: safeContent,
                  ...(dueDate ? { dueDate } : {}),
                },
              ]
            : [],
          { triggerCruise: body.triggerCruise !== false }
        ),
        callCloudL5MobileChat({
          method: "POST",
          body: {
            action: "l5_ingest_signals",
            source_kind: cloudSourceKind,
            ...(sourceKind === "feishu" ? { provider: "feishu" } : {}),
            notice_text: safeContent,
            auto_produce: true,
          },
          timeoutMs: 30_000,
        }).catch((err: unknown) => ({
          connected: false,
          workspaceId: null,
          status: 503,
          data: {
            ok: false,
            code: "cloud_transport_error",
            error: err instanceof Error ? err.message : String(err),
          },
        })),
      ]);
      if (!res.connected && localIngest.emitted > 0) {
        return NextResponse.json({
          ok: true,
          accepted: localIngest.emitted,
          filtered_noise: 0,
          localOnly: true,
          localIngest,
          cloudIngest: res.data,
        });
      }
      return NextResponse.json(
        { ...res.data, localIngest },
        { status: res.status >= 400 ? res.status : 200 }
      );
    }

    if (action === "download_local") {
      const downloadUrl = typeof body.downloadUrl === "string" ? body.downloadUrl.trim() : "";
      const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
      const briefDate = typeof body.briefDate === "string" ? body.briefDate.trim() : "";
      const itemId = typeof body.itemId === "string" ? body.itemId.trim() : "";
      if (!downloadUrl || !fileName) {
        return NextResponse.json({ ok: false, error: "缺少 downloadUrl 或 fileName" }, { status: 400 });
      }
      const saved = await downloadDeliverableToLocal({
        downloadUrl,
        fileName,
        briefDate,
        openAfterSave: body.openAfterSave !== false,
        revealInFinder: body.revealInFinder === true,
      });
      if (itemId) {
        void callCloudL5MobileChat({
          method: "POST",
          body: { action: "l5_deliverable_action", item_id: itemId, status_action: "downloaded", brief_date: briefDate || undefined },
          timeoutMs: 12_000,
        }).catch(() => {});
      }
      return NextResponse.json(saved);
    }

    if (action === "deliverable_action") {
      const statusAction = typeof body.statusAction === "string" ? body.statusAction : "";
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_deliverable_action",
          item_id: body.itemId,
          status_action: statusAction,
          brief_date: body.briefDate,
        },
        timeoutMs: 15_000,
      });
      const scope = await captureEducationWriteScope(request).catch(() => null);
      const decision = mapMorningDeskActionToL5FeedbackDecision("deliverable", statusAction);
      if (scope?.mode === "local" && decision && res.connected && res.status < 400) {
        void emitL5ImplicitFeedback({
          source: "morning_desk",
          decision,
          runId: typeof body.itemId === "string" ? `desk-deliv-${body.itemId}` : undefined,
          feedbackText:
            typeof body.feedbackText === "string" && body.feedbackText.trim()
              ? body.feedbackText.trim()
              : undefined,
        }).catch(() => {});
      }
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
    }

    if (action === "alert_action") {
      const statusAction = body.statusAction === "dismissed" ? "dismissed" : "done";
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_alert_action",
          target_kind: body.targetKind === "timeline" ? "timeline" : "alert",
          target_id: body.targetId,
          signal_id: body.signalId,
          status_action: statusAction,
          brief_date: body.briefDate,
        },
        timeoutMs: 15_000,
      });
      const scope = await captureEducationWriteScope(request).catch(() => null);
      const decision = mapMorningDeskActionToL5FeedbackDecision("alert", statusAction);
      if (scope?.mode === "local" && decision && res.connected && res.status < 400) {
        void emitL5ImplicitFeedback({
          source: "morning_desk",
          decision,
          runId: typeof body.targetId === "string" ? `desk-alert-${body.targetId}` : undefined,
        }).catch(() => {});
      }
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
    }

    if (action === "signal_action") {
      const statusAction = body.statusAction === "dismissed" ? "dismissed" : "done";
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_signal_action",
          signal_ids: Array.isArray(body.signalIds) ? body.signalIds : undefined,
          clear_all_pending: body.clearAllPending === true ? true : undefined,
          source_kind: typeof body.sourceKind === "string" ? body.sourceKind : undefined,
          status_action: statusAction,
          brief_date: body.briefDate,
        },
        timeoutMs: 15_000,
      });
      const scope = await captureEducationWriteScope(request).catch(() => null);
      const decision = mapMorningDeskActionToL5FeedbackDecision("signal", statusAction);
      if (scope?.mode === "local" && decision && res.connected && res.status < 400) {
        void emitL5ImplicitFeedback({
          source: "morning_desk",
          decision,
        }).catch(() => {});
      }
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
    }

    if (action === "signal_to_task") {
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_signal_to_task",
          signal_id: typeof body.signalId === "string" ? body.signalId : undefined,
          alert_id: typeof body.alertId === "string" ? body.alertId : undefined,
          title: typeof body.title === "string" ? body.title : "",
          due_date: typeof body.dueDate === "string" ? body.dueDate : undefined,
          note: typeof body.note === "string" ? body.note : undefined,
          mark_done: body.markDone === true,
          brief_date: typeof body.briefDate === "string" ? body.briefDate : undefined,
        },
        timeoutMs: 15_000,
      });
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
    }

    return NextResponse.json({ ok: false, error: `未知操作：${action}` }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
