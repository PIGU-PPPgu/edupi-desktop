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

interface L5ActionKit {
  kind: string;
  audience: string;
  audience_label: string;
  deadline_label: string | null;
  is_overdue: boolean;
  deliverables: string[];
  checklist: string[];
  draft_title: string | null;
  draft_text: string | null;
  task_preset: {
    title: string;
    due_date: string;
    note: string;
  };
  external_send: false;
}

interface L5HighValueAlert {
  id: string;
  signal_id?: string | null;
  status?: "open" | "done" | "dismissed";
  source_badge: string;
  urgency_tag: string;
  title: string;
  fact: string;
  action_label: string;
  action_prompt: string;
  action_kit?: L5ActionKit;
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
      authExpired?: boolean;
    };
    feishuAuth?: {
      available: boolean;
      authenticated: boolean;
      botAvailable: boolean;
      userAvailable: boolean;
      authExpired?: boolean;
      error: string | null;
    };
    config: {
      watchedFolders: string[];
      outputFolder: string;
      dingtalkEnabled: boolean;
      feishuEnabled?: boolean;
      lastSyncedAt: string | null;
    };
  };
}

function formatEngineBadge(item: L5ReadyDeliverable): string {
  if (item.engine === "xelatex" || item.file_kind === "pdf") return "印刷版 PDF";
  if (item.engine === "docx_omml" || item.file_kind === "word") return "Word 文档";
  if (item.file_kind === "excel") return "Excel 表格";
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
  const [clipSource, setClipSource] = useState<"feishu" | "dingtalk" | "manual_clip">("feishu");
  const [configOpen, setConfigOpen] = useState(false);
  const [foldersDraft, setFoldersDraft] = useState("");
  const [feishuEnabledDraft, setFeishuEnabledDraft] = useState(true);
  const [hiddenDeliverableIds, setHiddenDeliverableIds] = useState<string[]>([]);
  const [hiddenAlertIds, setHiddenAlertIds] = useState<string[]>([]);
  const [hiddenTimelineIds, setHiddenTimelineIds] = useState<string[]>([]);
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(null);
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
        setFeishuEnabledDraft(json.localBridge?.config?.feishuEnabled !== false);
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
        feishu?: { collected?: number };
        desktopFolders?: { collected?: number };
        cloudIngest?: { accepted?: number; filtered_noise?: number };
        error?: string;
      };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "同步失败，请确认已登录云端账号");
      } else {
        const dtCnt = res.dingtalk?.collected ?? 0;
        const fsCnt = res.feishu?.collected ?? 0;
        const fdCnt = res.desktopFolders?.collected ?? 0;
        const filt = res.cloudIngest?.filtered_noise ?? 0;
        setNotice(
          `只读同步完成：飞书 ${fsCnt} 条 · 钉钉 ${dtCnt} 条 · 电脑文件夹 ${fdCnt} 份${filt > 0 ? `（已跳过 ${filt} 条无关消息）` : ""}`,
        );
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunBuild = async () => {
    setBusyAction("build");
    setNotice("正在准备今天的文件…");
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_build" }),
      });
      const res = (await resp.json()) as { ok?: boolean; produced_now?: number; error?: string };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "准备文件失败");
      } else {
        setNotice(
          res.produced_now && res.produced_now > 0
            ? `已生成 ${res.produced_now} 份文件`
            : "已是最新",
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
        body: JSON.stringify({ action: "ingest_clip", sourceKind: clipSource, noticeText: clean }),
      });
      const res = (await resp.json()) as { ok?: boolean; accepted?: number; filtered_noise?: number; error?: string };
      if (!resp.ok || !res.ok) {
        setNotice(res.error || "保存失败");
      } else if ((res.accepted ?? 0) === 0) {
        setNotice("未识别到截止时间或文件要求");
      } else {
        setClipText("");
        setClipOpen(false);
        setNotice("已添加");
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
    setHiddenDeliverableIds((prev) => (prev.includes(item.item_id) ? prev : [...prev, item.item_id]));
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deliverable_action",
          itemId: item.item_id,
          statusAction,
          briefDate: data?.brief?.brief_date || "",
        }),
      });
      if (!resp.ok) {
        setHiddenDeliverableIds((prev) => prev.filter((id) => id !== item.item_id));
        setNotice("更新状态失败，请重试");
        return;
      }
      setNotice(statusAction === "submitted" ? "已标记为已处理" : "已忽略该文件提醒");
      await loadDesk();
    } catch {
      setHiddenDeliverableIds((prev) => prev.filter((id) => id !== item.item_id));
      setNotice("更新状态失败，请重试");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDismissAlert = async (
    targetKind: "alert" | "timeline",
    targetId: string,
    signalId?: string | null,
  ) => {
    setBusyAction(`${targetKind}:${targetId}`);
    if (targetKind === "alert") {
      setHiddenAlertIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
    } else {
      setHiddenTimelineIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
    }
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "alert_action",
          targetKind,
          targetId,
          signalId: signalId ?? undefined,
          statusAction: "done",
          briefDate: data?.brief?.brief_date || "",
        }),
      });
      if (!resp.ok) {
        if (targetKind === "alert") {
          setHiddenAlertIds((prev) => prev.filter((id) => id !== targetId));
        } else {
          setHiddenTimelineIds((prev) => prev.filter((id) => id !== targetId));
        }
        setNotice("更新提醒失败，请重试");
        return;
      }
      setNotice("已标记该提醒已处理");
      await loadDesk();
    } catch {
      if (targetKind === "alert") {
        setHiddenAlertIds((prev) => prev.filter((id) => id !== targetId));
      } else {
        setHiddenTimelineIds((prev) => prev.filter((id) => id !== targetId));
      }
      setNotice("更新提醒失败，请重试");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAlertToTask = async (al: L5HighValueAlert, markDone: boolean) => {
    const preset = al.action_kit?.task_preset;
    const title = preset?.title || al.title;
    setBusyAction(`task:${al.id}`);
    if (markDone) {
      setHiddenAlertIds((prev) => (prev.includes(al.id) ? prev : [...prev, al.id]));
    }
    try {
      const resp = await fetch("/api/edupi/l5-desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signal_to_task",
          alertId: al.id,
          signalId: al.signal_id ?? undefined,
          title,
          dueDate: preset?.due_date,
          note: preset?.note || al.fact,
          markDone,
          briefDate: data?.brief?.brief_date || "",
        }),
      });
      if (!resp.ok) {
        if (markDone) setHiddenAlertIds((prev) => prev.filter((id) => id !== al.id));
        setNotice("转待办失败，请重试");
        return;
      }
      const res = (await resp.json()) as { deduped?: boolean };
      setNotice(res.deduped ? "该提醒已在待办中" : markDone ? "已转入待办并标为已处理" : "已转入待办");
      await loadDesk();
    } catch {
      if (markDone) setHiddenAlertIds((prev) => prev.filter((id) => id !== al.id));
      setNotice("转待办失败，请重试");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyDraft = async (draft: string) => {
    try {
      await navigator.clipboard.writeText(draft);
      setNotice("已复制草稿（仅复制，不会自动发送）");
    } catch {
      setNotice("复制失败，请手动选中文本复制");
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
          feishuEnabled: feishuEnabledDraft,
        }),
      });
      if (resp.ok) {
        setConfigOpen(false);
        setNotice("已保存感知来源与本地微调目录设置");
        await loadDesk();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const brief = data?.brief ?? null;
  const activeDeliverables = (brief?.deliverables ?? []).filter(
    (d) =>
      d.status !== "skipped" &&
      d.status !== "submitted" &&
      !hiddenDeliverableIds.includes(d.item_id),
  );
  const activeTimeline = (brief?.timeline ?? []).filter(
    (slot) => !hiddenTimelineIds.includes(slot.id),
  );
  const activeAlerts = (brief?.alerts ?? []).filter(
    (a) => a.status !== "done" && a.status !== "dismissed" && !hiddenAlertIds.includes(a.id),
  );
  const dtAuth = data?.localBridge?.dingtalkAuth;
  const fsAuth = data?.localBridge?.feishuAuth;
  const fsEnabled = data?.localBridge?.config?.feishuEnabled !== false;
  const fsPillClass = !fsEnabled
    ? ""
    : fsAuth?.authExpired
      ? "is-warn"
      : fsAuth?.authenticated
        ? "is-on"
        : "";
  const fsPillLabel = !fsEnabled
    ? "飞书(已停用)"
    : fsAuth?.authExpired
      ? "飞书(授权过期)"
      : fsAuth?.authenticated
        ? "飞书(只读)"
        : "飞书(未登录)";
  const fsPillTitle = !fsEnabled
    ? "已关闭飞书只读感知"
    : fsAuth?.authExpired
      ? `${fsAuth.error || "飞书令牌已过期"} · 请重新登录后恢复只读感知`
      : fsAuth?.authenticated
        ? `飞书只读感知已连通（${[fsAuth.botAvailable ? "群消息" : "", fsAuth.userAvailable ? "任务与日程" : ""].filter(Boolean).join(" / ") || "只读"}，绝不自动外发）`
        : fsAuth?.error || "飞书 lark-cli 尚未登录（仅只读，绝不自动外发）";

  return (
    <section className="edupi-l5-desk" aria-label="今日安排">
      <header className="edupi-l5-desk__header">
        <div className="edupi-l5-desk__title-wrap">
          <div className="edupi-l5-desk__kicker">
            <span>今日安排</span>
            <span className="edupi-l5-desk__sources">
              <em className={fsPillClass} title={fsPillTitle}>
                {fsPillLabel}
              </em>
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
                电脑文件夹({data?.localBridge?.config?.watchedFolders?.length ?? 0})
              </em>
            </span>
          </div>
          <h2>
            {brief?.headline || (loading ? "加载中…" : "今日无待交")}
          </h2>
        </div>

        <div className="edupi-l5-desk__toolbar">
          <button
            type="button"
            className="edupi-l5-btn"
            disabled={busyAction !== null}
            onClick={() => void handleSyncSources(false)}>
            {busyAction === "sync" ? "同步中…" : "同步来源"}
          </button>
          <button
            type="button"
            className="edupi-l5-btn is-primary"
            disabled={busyAction !== null || !data?.cloudConnected}
            onClick={() => void handleRunBuild()}>
            {busyAction === "build" ? "刷新中…" : "刷新今日文件"}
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
          <div className="edupi-l5-desk__clip-sources" role="radiogroup" aria-label="通知来源">
            {(
              [
                { id: "feishu", label: "飞书通知" },
                { id: "dingtalk", label: "钉钉通知" },
                { id: "manual_clip", label: "学校通知" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`edupi-l5-btn${clipSource === opt.id ? " is-primary" : ""}`}
                onClick={() => setClipSource(opt.id)}>
                {opt.label}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
            placeholder="粘贴飞书、钉钉群或学校通知，自动识别截止时间（仅只读入库，绝不自动外发）"
          />
          <div className="edupi-l5-desk__drawer-actions">
            <button type="button" className="edupi-l5-btn" onClick={() => setClipOpen(false)}>取消</button>
            <button
              type="button"
              className="edupi-l5-btn is-primary"
              disabled={!clipText.trim() || busyAction === "clip"}
              onClick={() => void handleSubmitClip()}>
              {busyAction === "clip" ? "添加中…" : "添加"}
            </button>
          </div>
        </div>
      ) : null}

      {configOpen ? (
        <div className="edupi-l5-desk__drawer">
          <label className="edupi-l5-field edupi-l5-field--check">
            <input
              type="checkbox"
              checked={feishuEnabledDraft}
              onChange={(e) => setFeishuEnabledDraft(e.target.checked)}
            />
            <span>启用飞书只读感知（仅读取任务 / 日程 / 群消息，绝不自动外发）</span>
          </label>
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

      {activeTimeline.length > 0 ? (
        <div className="edupi-l5-timeline" aria-label="今日日程">
          {activeTimeline.slice(0, 8).map((slot) => (
            <span key={slot.id} className={`edupi-l5-pill${slot.kind === "deadline" ? " is-urgent" : ""}`}>
              <b>{slot.time_label}</b>
              <span>{slot.title}</span>
              <small>{slot.tag}</small>
              {slot.kind === "deadline" ? (
                <button
                  type="button"
                  aria-label={`标记${slot.title}已处理`}
                  title="标记已处理"
                  disabled={busyAction === `timeline:${slot.id}`}
                  onClick={() => void handleDismissAlert("timeline", slot.id)}
                  style={{
                    marginLeft: 4,
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    opacity: 0.7,
                    padding: "0 2px",
                    lineHeight: 1,
                  }}>
                  ×
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      {activeDeliverables.length > 0 ? (
        <div className="edupi-l5-grid">
          {activeDeliverables.map((item) => (
            <article key={item.item_id} className="edupi-l5-card">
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
              </div>
              <div className="edupi-l5-card__actions">
                <button
                  type="button"
                  className="edupi-l5-btn is-primary"
                  disabled={busyAction === `dl:${item.item_id}` || !item.download_url}
                  onClick={() => void handleDownloadLocal(item, false)}>
                  {busyAction === `dl:${item.item_id}` ? "下载中…" : "下载并打开"}
                </button>
                <button
                  type="button"
                  className="edupi-l5-btn"
                  disabled={busyAction === `tweak:${item.item_id}`}
                  onClick={() => void handleTweakInChat(item)}>
                  修改
                </button>
                <button
                  type="button"
                  className="edupi-l5-btn is-ghost"
                  disabled={busyAction === `st:${item.item_id}`}
                  onClick={() => void handleMarkStatus(item, "submitted")}>
                  已处理
                </button>
                <button
                  type="button"
                  className="edupi-l5-btn is-ghost"
                  disabled={busyAction === `st:${item.item_id}`}
                  onClick={() => void handleMarkStatus(item, "skipped")}>
                  忽略
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {activeAlerts.length > 0 ? (
        <div className="edupi-l5-alerts">
          {activeAlerts.map((al) => {
            const kit = al.action_kit;
            const expanded = expandedAlertId === al.id;
            return (
              <div key={al.id} className="edupi-l5-alert-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div
                    style={{ flex: 1, cursor: kit ? "pointer" : "default" }}
                    onClick={() => {
                      if (kit) setExpandedAlertId((prev) => (prev === al.id ? null : al.id));
                    }}>
                    <strong>{al.source_badge} · {al.urgency_tag} · {al.title}</strong>
                    <span>{al.fact}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    {kit ? (
                      <button
                        type="button"
                        className="edupi-l5-btn is-ghost"
                        onClick={() => setExpandedAlertId((prev) => (prev === al.id ? null : al.id))}>
                        {expanded ? "收起草稿" : "代办成品"}
                      </button>
                    ) : null}
                    <button type="button" className="edupi-l5-btn" onClick={() => onStartAgent(al.action_prompt)}>
                      {al.action_label}
                    </button>
                    <button
                      type="button"
                      className="edupi-l5-btn is-ghost"
                      disabled={busyAction === `alert:${al.id}`}
                      onClick={() => void handleDismissAlert("alert", al.id, al.signal_id)}>
                      已处理
                    </button>
                  </div>
                </div>
                {kit && expanded ? (
                  <div style={{ paddingTop: 6, borderTop: "1px solid rgba(128,128,128,0.18)", fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8, opacity: 0.85 }}>
                      <span>{kit.audience_label}</span>
                      {kit.deadline_label ? <span>· {kit.deadline_label}</span> : null}
                      {kit.deliverables.length > 0 ? <span>· 需交：{kit.deliverables.join("、")}</span> : null}
                    </div>
                    {kit.checklist.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {kit.checklist.map((step) => <li key={step}>{step}</li>)}
                      </ul>
                    ) : null}
                    {kit.draft_text ? (
                      <div style={{ padding: 8, borderRadius: 6, background: "rgba(128,128,128,0.08)" }}>
                        <div style={{ opacity: 0.7, marginBottom: 4 }}>{kit.draft_title || "草稿（仅复制）"}</div>
                        <div>{kit.draft_text}</div>
                      </div>
                    ) : null}
                    <div style={{ display: "flex", gap: 6 }}>
                      {kit.draft_text ? (
                        <button type="button" className="edupi-l5-btn" onClick={() => void handleCopyDraft(kit.draft_text!)}>
                          复制草稿
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="edupi-l5-btn"
                        disabled={busyAction === `task:${al.id}`}
                        onClick={() => void handleAlertToTask(al, true)}>
                        {busyAction === `task:${al.id}` ? "处理中…" : "转待办并完成"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
