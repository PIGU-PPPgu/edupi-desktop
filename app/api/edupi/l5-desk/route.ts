import { NextResponse } from "next/server";
import {
  callCloudL5MobileChat,
  collectDesktopFolderSignals,
  collectDingTalkSignals,
  downloadDeliverableToLocal,
  probeDingTalkAuth,
  readL5BridgeConfig,
  saveL5BridgeConfig,
} from "@/lib/edupi-l5-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const briefDate = url.searchParams.get("date") || "";
    const config = readL5BridgeConfig();
    const [dingtalkAuth, cloudRes] = await Promise.all([
      probeDingTalkAuth(),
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
      });
      return NextResponse.json({ ok: true, config: saved });
    }

    if (action === "sync_sources") {
      const config = readL5BridgeConfig();
      const [dtRes, folderRes] = await Promise.all([
        config.dingtalkEnabled
          ? collectDingTalkSignals(config.lookbackHours)
          : Promise.resolve({
              auth: { available: false, authenticated: false, userName: null, corpName: null, error: "已关闭钉钉同步" },
              signals: [],
              scanned: { todos: 0, events: 0, recentDocs: 0 },
            }),
        Promise.resolve(collectDesktopFolderSignals(config)),
      ]);
      const allSignals = [...dtRes.signals, ...folderRes.signals];
      saveL5BridgeConfig({ lastSyncedAt: new Date().toISOString() });

      let cloudIngest: Record<string, unknown> = { ok: true, accepted: 0, filtered_noise: 0 };
      if (allSignals.length > 0) {
        const res = await callCloudL5MobileChat({
          method: "POST",
          body: {
            action: "l5_ingest_signals",
            signals: allSignals,
            mark_source_synced: config.dingtalkEnabled && dtRes.auth.authenticated ? "both" : "desktop_folder",
            auto_produce: body.autoProduce === true,
          },
          timeoutMs: 30_000,
        });
        cloudIngest = res.data;
      }
      return NextResponse.json({
        ok: true,
        dingtalk: { auth: dtRes.auth, scanned: dtRes.scanned, collected: dtRes.signals.length },
        desktopFolders: { scannedFolders: folderRes.scannedFolders, scannedFiles: folderRes.scannedFiles, collected: folderRes.signals.length },
        cloudIngest,
      });
    }

    if (action === "run_build") {
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_run_morning_build",
          produce_files: true,
          force_rebuild: body.forceRebuild === true,
          max_files: typeof body.maxFiles === "number" ? body.maxFiles : undefined,
        },
        timeoutMs: 180_000,
      });
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
    }

    if (action === "ingest_clip") {
      const noticeText = typeof body.noticeText === "string" ? body.noticeText.trim() : "";
      if (!noticeText) {
        return NextResponse.json({ ok: false, error: "请粘贴钉钉或学校通知正文" }, { status: 400 });
      }
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_ingest_signals",
          source_kind: body.sourceKind === "dingtalk" ? "dingtalk" : "manual_clip",
          notice_text: noticeText,
          auto_produce: true,
        },
        timeoutMs: 30_000,
      });
      return NextResponse.json(res.data, { status: res.status >= 400 ? res.status : 200 });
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
      const res = await callCloudL5MobileChat({
        method: "POST",
        body: {
          action: "l5_deliverable_action",
          item_id: body.itemId,
          status_action: body.statusAction,
          brief_date: body.briefDate,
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
