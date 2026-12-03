"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkbenchView } from "@/lib/edupi-workbench";

interface L5TimelineItem {
  id: string;
  time_label: string;
  title: string;
  tag: string;
  kind: "class" | "deadline" | "meeting";
  source_kind: string;
  urgent: boolean;
}

interface L5ReadyDeliverable {
  item_id: string;
  source_kind: string;
  source_badge: string;
  urgency_tag: string;
  title: string;
  why_now: string;
  file_name: string;
  file_kind: "pdf" | "word" | "excel" | "ppt";
  size_bytes: number;
  page_count: number | null;
  engine: string;
  workflow_summary: string;
  status: "ready" | "downloaded" | "tweaking" | "submitted" | "skipped";
  tweak_hint: string;
  download_url?: string | null;
}

interface L5HighValueAlert {
  id: string;
  source_badge: string;
  urgency_tag: string;
  title: string;
  fact: string;
  action_label: string;
  action_prompt: string;
}

interface L5DeskResponse {
  ok: boolean;
  cloudConnected: boolean;
  cloudError: string | null;
  brief: {
    brief_date: string;
    headline: string;
    timeline: L5TimelineItem[];
    deliverables: L5ReadyDeliverable[];
    alerts: L5HighValueAlert[];
    sources: {
      dingtalk_signals: number;
      timetable_today_slots: number;
      zhixue_synced_at: string | null;
      zhixue_weak_count: number;
      desktop_folder_signals: number;
    };
  } | null;
  localBridge: {
    dingtalkAuth: {
      available: boolean;
      authenticated: boolean;
      userName: string | null;
      corpName: string | null;
      error: string | null;
    };
    config: {
      watchedFolders: string[];
      outputFolder: string;
      dingtalkEnabled: boolean;
      lastSyncedAt: string | null;
    };
  };
}

function formatEngineBadge(item: L5ReadyDeliverable): string {
  if (item.engine === "xelatex" || item.file_kind === "pdf") return "XeLaTeX PDF";
  if (item.engine === "docx_omml" || item.file_kind === "word") return "Word 原生公式";
  if (item.file_kind === "excel") return "Excel 公式表";
  return "PPT 课件";
}

export function EduPiL5MorningDesk({
  onStartAgent,
  onNavigate,
}: {
  onStartAgent: (prompt: string) => void;
  onNavigate: (view: WorkbenchView) => void;
}) {
  const [data, setData] = useState<L5DeskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [clipOpen, setClipOpen] = useState(false);
  const [clipText, setClipText] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [foldersDraft, setFoldersDraft] = useState("");
  const [outputDraft, setOutputDraft] = useState("");

  const loadDesk = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch("/api/edupi/l5-desk", { cache: "no-store" });
      if (!resp.ok) return;
      const json = (await resp.json()) as L5DeskResponse;
      if (json.ok) {
        setData(json);
        setFoldersDraft((json.localBridge?.config?.watchedFolders || []).join("\n"));
        setOutputDraft(json.localBridge?.config?.outputFolder || "");
      }
    } catch {
      // keep silent on offline desktop test environments
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    void loadDesk();
  }, [loadDesk]);

  const handleSyncSources = async (autoProduce = false) => {
    setBusyAction("sync");
    setNotice(null);
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_sources", autoProduce }),
      });
      const res = (await resp.json()) as {
        ok?: boolean;
        dingtalk?: { collected?: number };
        desktopFolders?: { collected?: number };
        cloudIngest?: { accepted?: number; filtered_noise?: number };
        error?: string;
      };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "同步失败，请确认已登录云端账号");
      } else {
        const dtCnt = res.dingtalk?.collected ?? 0;
        const fdCnt = res.desktopFolders?.collected ?? 0;
        const filt = res.cloudIngest?.filtered_noise ?? 0;
        setNotice(
          `同步完成：钉钉 ${dtCnt} 条 · 桌面文件夹 ${fdCnt} 份${filt > 0 ? `（已滤掉 ${filt} 条废话）` : ""}`,
        );
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunBuild = async () => {
    setBusyAction("build");
    setNotice("正在云端调用 4-Agent 预产今日成品文件…");
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_build" }),
      });
      const res = (await resp.json()) as { ok?: boolean; produced_now?: number; error?: string };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "预产失败");
      } else {
        setNotice(
          res.produced_now && res.produced_now > 0
            ? `已新备好 ${res.produced_now} 份可下载真文件，直接点击打开微调`
            : "今日成品已是最新状态",
        );
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitClip = async () => {
    const clean = clipText.trim();
    if (!clean) return;
    setBusyAction("clip");
    setNotice(null);
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ingest_clip", sourceKind: "dingtalk", noticeText: clean }),
      });
      const res = (await resp.json()) as { ok?: boolean; accepted?: number; filtered_noise?: number; error?: string };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "托管失败");
      } else if ((res.accepted ?? 0) === 0) {
        setNotice("这条内容未识别到具体截稿或文件要求，已按去废话规则跳过");
      } else {
        setClipText("");
        setClipOpen(false);
        setNotice("已托管给小派，云端正在后台自动生成成品文件（稍后刷新即见）");
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadLocal = async (item: L5ReadyDeliverable, revealOnly = false) => {
    if (!item.download_url) {
      setNotice("该成品下载链接已过期，请点击「同步来源」刷新");
      return;
    }
    setBusyAction(`dl:${item.item_id}`);
    setNotice(null);
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "download_local",
          itemId: item.item_id,
          downloadUrl: item.download_url,
          fileName: item.file_name,
          briefDate: data?.brief?.brief_date || "",
          openAfterSave: !revealOnly,
          revealInFinder: revealOnly,
        }),
      });
      const res = (await resp.json()) as { ok?: boolean; savedPath?: string; error?: string };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "本地保存失败");
      } else {
        setNotice(`已保存到本地：${res.savedPath}`);
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleTweakInChat = async (item: L5ReadyDeliverable) => {
    setBusyAction(`tweak:${item.item_id}`);
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deliverable_action",
          itemId: item.item_id,
          statusAction: "tweaking",
          briefDate: data?.brief?.brief_date || "",
        }),
      });
      const res = (await resp.json()) as { tweak_chat_prompt?: string };
      onStartAgent(
        res.tweak_chat_prompt ||
          `请微调今日备好的《${item.file_name}》：请保留原版式，告诉我你想改哪一处即可。`,
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkStatus = async (item: L5ReadyDeliverable, statusAction: "submitted" | "skipped") => {
    setBusyAction(`st:${item.item_id}`);
    try {
      await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deliverable_action",
          itemId: item.item_id,
          statusAction,
          briefDate: data?.brief?.brief_date || "",
        }),
      });
      await loadDesk();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async () => {
    setBusyAction("config");
    try {
      const folders = foldersDraft
        .split(/\r?\n/u)
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_config",
          watchedFolders: folders,
          outputFolder: outputDraft.trim(),
        }),
      });
      if (resp.ok) {
        setConfigOpen(false);
        setNotice("已保存监控文件夹与本地微调目录");
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const brief = data?.brief ?? null;
  const activeDeliverables = (brief?.deliverables ?? []).filter((d) => d.status !== "skipped");
  const dtAuth = data?.localBridge?.dingtalkAuth;

  return (
    <section className="edupi-l5-desk" aria-label="今日到岗交付台">
      <header className="edupi-l5-desk__header">
        <div className="edupi-l5-desk__title-wrap">
          <div className="edupi-l5-desk__kicker">
            <span>L5 到岗交付台</span>
            <span className="edupi-l5-desk__sources">
              <em className={dtAuth?.authenticated ? "is-on" : ""}>
                钉钉{dtAuth?.userName ? `(${dtAuth.userName})` : ""}
              </em>
              <em className={(brief?.sources?.timetable_today_slots ?? 0) > 0 ? "is-on" : ""}>
                课表({brief?.sources?.timetable_today_slots ?? 0}节)
              </em>
              <em className={brief?.sources?.zhixue_synced_at ? "is-on" : ""}>
                智学网
              </em>
              <em className={(data?.localBridge?.config?.watchedFolders?.length ?? 0) > 0 ? "is-on" : ""}>
                桌面目录({data?.localBridge?.config?.watchedFolders?.length ?? 0})
              </em>
            </span>
          </div>
          <h2>
            {brief?.headline || (loading ? "正在读取今日到岗交付台…" : "同步钉钉与桌面文件夹，提前备好今日文件")}
          </h2>
        </div>

        <div className="edupi-l5-desk__toolbar">
          <button
            type="button"
            className="edupi-l5-btn"
            disabled={busyAction !== null}
            onClick={() => void handleSyncSources(false)}>
            {busyAction === "sync" ? "同步中…" : "同步钉钉与目录"}
          </button>
          <button
            type="button"
            className="edupi-l5-btn is-primary"
            disabled={busyAction !== null || !data?.cloudConnected}
            onClick={() => void handleRunBuild()}>
            {busyAction === "build" ? "4-Agent 预产中…" : "立即预产今日文件"}
          </button>
          <button
            type="button"
            className="edupi-l5-btn"
            onClick={() => setClipOpen((v) => !v)}>
            + 贴入通知
          </button>
          <button
            type="button"
            className="edupi-l5-btn"
            onClick={() => setConfigOpen((v) => !v)}>
            目录设置
          </button>
        </div>
      </header>

      {notice ? <div className="edupi-l5-desk__notice" role="status">{notice}</div> : null}

      {!data?.cloudConnected && data?.cloudError ? (
        <div className="edupi-l5-desk__cloud-hint">
          <span>{data.cloudError}</span>
          <button type="button" className="edupi-l5-btn" onClick={() => onNavigate("workspace")}>
            前往工作区
          </button>
        </div>
      ) : null}

      {clipOpen ? (
        <div className="edupi-l5-desk__drawer">
          <textarea
            rows={3}
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
            placeholder="粘贴钉钉群截稿通知（如：请各位数学老师周五17:00前提交七年级阶段质量分析表），小派自动解析截稿时间并在后台做好成品…"
          />
          <div className="edupi-l5-desk__drawer-actions">
            <button type="button" className="edupi-l5-btn" onClick={() => setClipOpen(false)}>取消</button>
            <button
              type="button"
              className="edupi-l5-btn is-primary"
              disabled={!clipText.trim() || busyAction === "clip"}
              onClick={() => void handleSubmitClip()}>
              {busyAction === "clip" ? "托管中…" : "托管并自动出成品"}
            </button>
          </div>
        </div>
      ) : null}

      {configOpen ? (
        <div className="edupi-l5-desk__drawer">
          <label className="edupi-l5-field">
            <span>监控的桌面文件夹（每行一个绝对路径）</span>
            <textarea rows={3} value={foldersDraft} onChange={(e) => setFoldersDraft(e.target.value)} />
          </label>
          <label className="edupi-l5-field">
            <span>一键下载本地微调目录</span>
            <input type="text" value={outputDraft} onChange={(e) => setOutputDraft(e.target.value)} />
          </label>
          <div className="edupi-l5-desk__drawer-actions">
            <button type="button" className="edupi-l5-btn" onClick={() => setConfigOpen(false)}>取消</button>
            <button
              type="button"
              className="edupi-l5-btn is-primary"
              disabled={busyAction === "config"}
              onClick={() => void handleSaveConfig()}>
              保存设置
            </button>
          </div>
        </div>
      ) : null}

      {(brief?.timeline?.length ?? 0) > 0 ? (
        <div className="edupi-l5-timeline" aria-label="今日硬重点时间轴">
          {brief!.timeline.slice(0, 8).map((slot) => (
            <span key={slot.id} className={`edupi-l5-pill${slot.kind === "deadline" ? " is-urgent" : ""}`}>
              <b>{slot.time_label}</b>
              <span>{slot.title}</span>
              <small>{slot.tag}</small>
            </span>
          ))}
        </div>
      ) : null}

      {activeDeliverables.length > 0 ? (
        <div className="edupi-l5-grid">
          {activeDeliverables.map((item) => (
            <article key={item.item_id} className={`edupi-l5-card${item.status === "submitted" ? " is-done" : ""}`}>
              <div className="edupi-l5-card__meta">
                <span className="edupi-l5-tag">{item.source_badge} · {item.urgency_tag}</span>
                <span className="edupi-l5-engine">{formatEngineBadge(item)}</span>
              </div>
              <h3 className="edupi-l5-card__title">{item.file_name}</h3>
              <p className="edupi-l5-card__why">{item.why_now}</p>
              <div className="edupi-l5-card__proof">
                <span>{item.workflow_summary}</span>
                {item.page_count ? <span>{item.page_count} 页</span> : null}
                {item.status === "downloaded" ? <strong>已存本地</strong> : null}
                {item.status === "submitted" ? <strong>已交</strong> : null}
              </div>
              <div className="edupi-l5-card__actions">
                <button
                  type="button"
                  className="edupi-l5-btn is-primary"
                  disabled={busyAction === `dl:${item.item_id}` || !item.download_url}
                  onClick={() => void handleDownloadLocal(item, false)}>
                  {busyAction === `dl:${item.item_id}` ? "下载中…" : "存到本地并打开微调"}
                </button>
                <button
                  type="button"
                  className="edupi-l5-btn"
                  disabled={busyAction === `tweak:${item.item_id}`}
                  onClick={() => void handleTweakInChat(item)}>
                  一句话微调
                </button>
                <button
                  type="button"
                  className="edupi-l5-btn is-ghost"
                  onClick={() => void handleMarkStatus(item, item.status === "submitted" ? "skipped" : "submitted")}>
                  {item.status === "submitted" ? "归档" : "标为已交"}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {(brief?.alerts?.length ?? 0) > 0 ? (
        <div className="edupi-l5-alerts">
          {brief!.alerts.map((al) => (
            <div key={al.id} className="edupi-l5-alert-row">
              <div>
                <strong>{al.source_badge} · {al.urgency_tag} · {al.title}</strong>
                <span>{al.fact}</span>
              </div>
              <button type="button" className="edupi-l5-btn" onClick={() => onStartAgent(al.action_prompt)}>
                {al.action_label}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
