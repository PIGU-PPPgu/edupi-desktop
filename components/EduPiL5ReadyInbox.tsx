"use client";

import { useCallback, useEffect, useState } from "react";
import { downloadUrlAsFile, openPathNative, privateModelApiHeaders } from "@/lib/desktop-native";
import { isTauriDesktop } from "@/lib/desktop-updater";
import {
  emptyOfflineL5Inbox,
  L5_ARTIFACT_FILENAME_RE,
  type L5EngineInboxSnapshot,
  type L5LearnedPreferences,
  type L5PendingApprovalItem,
  type L5TokenSummary,
  type L5TraceSpan,
} from "@/lib/edupi-l5-engine-client";

export interface EduPiL5ReadyInboxProps {
  open: boolean;
  inbox: L5EngineInboxSnapshot | null;
  onInboxChange?: (next: L5EngineInboxSnapshot) => void;
}

export function formatL5LearnedPreferenceLabels(
  prefs: L5LearnedPreferences | null | undefined
): string[] {
  if (!prefs) return [];
  const labels: string[] = [];
  if (typeof prefs.maxParentOutlineBullets === "number" && prefs.maxParentOutlineBullets > 0) {
    labels.push(`要点 ≤ ${prefs.maxParentOutlineBullets} 条`);
  }
  if (prefs.suppressExamSuggestionsFridayAfternoon) {
    labels.push("周五下午免推测验");
  }
  if (Array.isArray(prefs.dismissedCategories)) {
    for (const cat of prefs.dismissedCategories.slice(0, 3)) {
      if (cat && typeof cat === "string") labels.push(`已忽略 ${cat}`);
    }
  }
  return labels;
}

export function formatL5CostLabel(summary?: L5TokenSummary): string | null {
  if (!summary || typeof summary.totalCostRmb !== "number" || summary.totalCostRmb <= 0) {
    return null;
  }
  return `¥${summary.totalCostRmb.toFixed(4)}`;
}

export function formatL5BulletSummary(counts?: Record<string, number>): string | null {
  if (!counts || typeof counts !== "object") return null;
  const values = Object.values(counts).filter((n) => typeof n === "number" && n > 0);
  if (values.length === 0) return null;
  return `提纲 ${values.join("/")} 条`;
}

export function formatSpanDurationMs(startedAt: string, endedAt?: string | null): string {
  if (!startedAt || !endedAt) return "—";
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "—";
  const ms = end - start;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function basenameOf(filePath: string): string {
  const parts = filePath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || filePath;
}

/**
 * Guard native OS launch (`open_path`) so a compromised/malformed payload can
 * never trigger execution of arbitrary `.app`/`.command`/executable paths.
 */
export function isSafeReadyPackDocxPath(filePath: string): boolean {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.includes("\0")) return false;
  if (!/^(\/|[A-Za-z]:[\\/])/.test(trimmed)) return false;
  const segments = trimmed.split(/[/\\]/).filter(Boolean);
  if (segments.length < 2 || segments.includes("..") || segments.includes(".")) return false;
  const fileName = segments[segments.length - 1] || "";
  const parentDir = segments[segments.length - 2] || "";
  if (parentDir !== "ready-packs") return false;
  return fileName.endsWith(".docx") && L5_ARTIFACT_FILENAME_RE.test(fileName);
}

/**
 * Safe basename check for external-daemon mode (`EDUPI_L5_ENGINE_URL`) where
 * the server deliberately strips directory prefixes and returns only a filename.
 */
export function isSafeReadyPackDocxBasename(filePath: string): boolean {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("/") || trimmed.includes("\\")) {
    return false;
  }
  return trimmed.endsWith(".docx") && L5_ARTIFACT_FILENAME_RE.test(trimmed);
}

export function resolveReadyPackDocxAction(
  filePath: string,
  isDesktop: boolean
): { mode: "native_open"; path: string; fileName: string } | { mode: "authenticated_download"; fileName: string } | { mode: "reject" } {
  if (typeof filePath !== "string") return { mode: "reject" };
  const trimmed = filePath.trim();
  if (!trimmed) return { mode: "reject" };
  if (isSafeReadyPackDocxPath(trimmed)) {
    const fileName = basenameOf(trimmed);
    return isDesktop
      ? { mode: "native_open", path: trimmed, fileName }
      : { mode: "authenticated_download", fileName };
  }
  if (isSafeReadyPackDocxBasename(trimmed)) {
    return { mode: "authenticated_download", fileName: trimmed };
  }
  return { mode: "reject" };
}

/** Authorized L5 inbox fetch usable from both browser dev and packaged Tauri Desktop. */
export async function fetchL5InboxAuthorized(
  signal?: AbortSignal
): Promise<L5EngineInboxSnapshot | null> {
  try {
    const headers = await privateModelApiHeaders();
    const response = await fetch("/api/edupi/l5-engine", {
      cache: "no-store",
      headers,
      signal,
    });
    return response.ok ? ((await response.json()) as L5EngineInboxSnapshot) : null;
  } catch {
    return null;
  }
}

export function EduPiL5ReadyInbox({ open, inbox, onInboxChange }: EduPiL5ReadyInboxProps) {
  const [localInbox, setLocalInbox] = useState<L5EngineInboxSnapshot | null>(inbox);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState("");
  const [traceOpen, setTraceOpen] = useState(false);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [traceSpans, setTraceSpans] = useState<Record<string, L5TraceSpan[]>>({});
  const [traceLoading, setTraceLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [previewCache, setPreviewCache] = useState<Record<string, string>>({});
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setLocalInbox(inbox);
  }, [inbox]);

  const refreshInbox = useCallback(async () => {
    const fresh = await fetchL5InboxAuthorized();
    const next = fresh && fresh.connected ? fresh : emptyOfflineL5Inbox();
    setLocalInbox(next);
    onInboxChange?.(next);
  }, [onInboxChange]);

  useEffect(() => {
    if (!open || inbox) return;
    void refreshInbox();
  }, [open, inbox, refreshInbox]);

  const current = localInbox ?? inbox;
  if (!current || !current.connected) return null;

  const prefLabels = formatL5LearnedPreferenceLabels(current.learnedPreferences);
  const externalCount = current.perceptionSummary?.externalInboxTotal ?? 0;
  const pending = Array.isArray(current.pendingApprovals) ? current.pendingApprovals : [];
  const traces = Array.isArray(current.recentTraces) ? current.recentTraces : [];
  const latestCompleted = Array.isArray(current.recentCompleted) ? current.recentCompleted[0] : null;

  const submitDecision = async (
    item: L5PendingApprovalItem,
    decision: "approve" | "modify" | "dismiss",
    feedback = ""
  ) => {
    setBusyKey(`decision:${item.runId}:${decision}`);
    setError("");
    try {
      const dismissedCategory =
        decision === "dismiss" ? item.suspendPayload?.primaryCategory || undefined : undefined;
      const response = await fetch("/api/edupi/l5-engine", {
        method: "POST",
        headers: await privateModelApiHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          action: "approve",
          runId: item.runId,
          decision,
          feedback: feedback.trim(),
          ...(dismissedCategory ? { dismissedCategory } : {}),
        }),
      });
      const result = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "提交审批失败");
      }
      if (editingRunId === item.runId) {
        setEditingRunId(null);
        setFeedbackText("");
      }
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "提交审批失败");
    } finally {
      setBusyKey(null);
    }
  };

  const triggerCycle = async () => {
    setBusyKey("cycle");
    setError("");
    try {
      const response = await fetch("/api/edupi/l5-engine", {
        method: "POST",
        headers: await privateModelApiHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action: "run_cycle" }),
      });
      const result = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "预判执行失败");
      }
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "预判执行失败");
    } finally {
      setBusyKey(null);
    }
  };

  const inspectTrace = async (traceId: string) => {
    if (selectedTraceId === traceId) {
      setSelectedTraceId(null);
      return;
    }
    setSelectedTraceId(traceId);
    if (traceSpans[traceId]) return;
    setTraceLoading(true);
    try {
      const response = await fetch(`/api/edupi/l5-engine?traceId=${encodeURIComponent(traceId)}`, {
        cache: "no-store",
        headers: await privateModelApiHeaders(),
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        ok?: boolean;
        trace?: { traceId: string; spans: L5TraceSpan[] };
      };
      if (data.ok && Array.isArray(data.trace?.spans)) {
        setTraceSpans((prev) => ({ ...prev, [traceId]: data.trace!.spans }));
      }
    } finally {
      setTraceLoading(false);
    }
  };

  const togglePreviewArtifact = async (filePath: string) => {
    const fileName = basenameOf(filePath);
    if (previewFile === fileName) {
      setPreviewFile(null);
      return;
    }
    setPreviewFile(fileName);
    if (previewCache[fileName]) return;
    setPreviewLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/edupi/l5-engine?artifact=${encodeURIComponent(fileName)}`,
        {
          cache: "no-store",
          headers: await privateModelApiHeaders(),
        }
      );
      if (!response.ok) throw new Error("成品预览加载失败");
      const text = await response.text();
      setPreviewCache((prev) => ({ ...prev, [fileName]: text }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "成品预览加载失败");
      setPreviewFile(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const openOrDownloadDocx = async (docxPath: string) => {
    setError("");
    try {
      const action = resolveReadyPackDocxAction(docxPath, isTauriDesktop());
      if (action.mode === "reject") {
        throw new Error("成品文件路径未通过安全校验");
      }
      if (action.mode === "native_open") {
        await openPathNative(action.path);
      } else {
        const headers = isTauriDesktop() ? await privateModelApiHeaders() : undefined;
        await downloadUrlAsFile(
          `/api/edupi/l5-engine?artifact=${encodeURIComponent(action.fileName)}&download=1`,
          action.fileName,
          headers ? { headers } : undefined
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "打开 Word 成品失败");
    }
  };

  return (
    <section className="edupi-proactive-hub__group edupi-l5-ready" aria-label="已为你备好（L5）">
      <div className="edupi-l5-ready__head">
        <div className="edupi-l5-ready__title">
          <h3>已为你备好（L5）</h3>
          {pending.length > 0 ? (
            <span className="edupi-l5-ready__pill is-pending">待确认 {pending.length}</span>
          ) : null}
          {externalCount > 0 ? (
            <span className="edupi-l5-ready__pill">外部感知 {externalCount}</span>
          ) : null}
          {current.modelInfo?.mode === "openai_compatible" && current.modelInfo.strongModelId ? (
            <span className="edupi-l5-ready__pill" title="已自动复用当前配置的模型">
              {current.modelInfo.strongModelId}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className="edupi-l5-ready__cycle-btn"
          disabled={Boolean(busyKey)}
          aria-label="运行 L5 预判"
          onClick={() => void triggerCycle()}
        >
          {busyKey === "cycle" ? "预判中…" : "预判"}
        </button>
      </div>

      {prefLabels.length > 0 ? (
        <div className="edupi-l5-ready__prefs" aria-label="已记住的偏好">
          {prefLabels.map((label) => (
            <span key={label} className="edupi-l5-ready__pref">
              {label}
            </span>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="edupi-proactive-hub__message" role="alert">
          {error}
        </p>
      ) : null}

      {pending.length > 0 ? (
        <div className="edupi-l5-ready__list">
          {pending.map((item) => {
            const payload = item.suspendPayload;
            const summaryLines =
              payload && Array.isArray(payload.readySummary) && payload.readySummary.length > 0
                ? payload.readySummary
                : [payload?.workflowNotice || "已备好待确认事项"];
            const costLabel = formatL5CostLabel(payload?.tokenSummary);
            const bulletLabel = formatL5BulletSummary(payload?.studentOutlineBulletCounts);
            const isEditing = editingRunId === item.runId;
            const isItemBusy = Boolean(busyKey);

            return (
              <article key={item.runId} className="edupi-l5-ready__card" data-run-id={item.runId}>
                <ul className="edupi-l5-ready__summary">
                  {summaryLines.slice(0, 4).map((line, index) => (
                    <li key={`${item.runId}-sum-${index}`}>{line}</li>
                  ))}
                </ul>

                <div className="edupi-l5-ready__meta">
                  {payload && payload.interceptedCount > 0 ? (
                    <span>拦截 {payload.interceptedCount} 条噪音</span>
                  ) : null}
                  {payload ? (
                    <span className={payload.gvrVerified ? "is-ok" : "is-warn"}>
                      {payload.gvrVerified ? "防串档已核验" : "待复核"}
                    </span>
                  ) : null}
                  {bulletLabel ? <span>{bulletLabel}</span> : null}
                  {costLabel ? <span>{costLabel}</span> : null}
                </div>

                {payload?.readyPackMarkdownPath || payload?.readyPackDocxPath ? (
                  <div className="edupi-l5-ready__artifacts">
                    {payload.readyPackMarkdownPath ? (
                      <button
                        type="button"
                        className="edupi-l5-ready__artifact-btn"
                        aria-expanded={previewFile === basenameOf(payload.readyPackMarkdownPath)}
                        onClick={() => void togglePreviewArtifact(payload.readyPackMarkdownPath!)}
                      >
                        {previewFile === basenameOf(payload.readyPackMarkdownPath)
                          ? "收起成品"
                          : "预览成品"}
                      </button>
                    ) : null}
                    {payload.readyPackDocxPath ? (
                      <button
                        type="button"
                        className="edupi-l5-ready__artifact-btn"
                        title={payload.readyPackDocxPath}
                        onClick={() => void openOrDownloadDocx(payload.readyPackDocxPath!)}
                      >
                        {resolveReadyPackDocxAction(payload.readyPackDocxPath, isTauriDesktop()).mode === "native_open"
                          ? "打开 Word"
                          : "下载 Word"}（{basenameOf(payload.readyPackDocxPath)}）
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {payload?.readyPackMarkdownPath &&
                previewFile === basenameOf(payload.readyPackMarkdownPath) ? (
                  <pre className="edupi-l5-ready__preview" aria-label="成品内容预览">
                    {previewLoading && !previewCache[previewFile]
                      ? "正在加载成品…"
                      : previewCache[previewFile] || ""}
                  </pre>
                ) : null}

                <div className="edupi-l5-ready__actions">
                  <button
                    type="button"
                    className="edupi-l5-ready__btn is-primary"
                    disabled={isItemBusy}
                    onClick={() => void submitDecision(item, "approve")}
                  >
                    {busyKey === `decision:${item.runId}:approve` ? "处理中…" : "采纳"}
                  </button>
                  <button
                    type="button"
                    className="edupi-l5-ready__btn"
                    disabled={isItemBusy}
                    aria-expanded={isEditing}
                    onClick={() => {
                      setEditingRunId(isEditing ? null : item.runId);
                      setFeedbackText("");
                    }}
                  >
                    修改意见
                  </button>
                  <button
                    type="button"
                    className="edupi-l5-ready__btn is-ghost"
                    disabled={isItemBusy}
                    onClick={() => void submitDecision(item, "dismiss")}
                  >
                    忽略
                  </button>
                </div>

                {isEditing ? (
                  <form
                    className="edupi-l5-ready__modify"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!feedbackText.trim()) return;
                      void submitDecision(item, "modify", feedbackText);
                    }}
                  >
                    <textarea
                      aria-label="修改意见"
                      rows={2}
                      value={feedbackText}
                      placeholder="例如：提纲精简成3条，周五下午不推测验"
                      disabled={isItemBusy}
                      onChange={(event) => setFeedbackText(event.target.value)}
                    />
                    <div className="edupi-l5-ready__modify-actions">
                      <button
                        type="submit"
                        className="edupi-l5-ready__btn is-primary"
                        disabled={isItemBusy || !feedbackText.trim()}
                      >
                        {busyKey === `decision:${item.runId}:modify` ? "提交中…" : "提交修改"}
                      </button>
                      <button
                        type="button"
                        className="edupi-l5-ready__btn is-ghost"
                        disabled={isItemBusy}
                        onClick={() => {
                          setEditingRunId(null);
                          setFeedbackText("");
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </form>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="edupi-l5-ready__idle-wrap">
          <p className="edupi-l5-ready__idle">
            {latestCompleted?.output
              ? `已处理最近备货（准备 ${latestCompleted.output.preparedCount ?? 0} 项 · 拦截 ${latestCompleted.output.interceptedCount ?? 0} 条）`
              : "暂无待确认备货"}
          </p>
          {latestCompleted?.output?.readyPackMarkdownPath || latestCompleted?.output?.readyPackDocxPath ? (
            <div className="edupi-l5-ready__artifacts">
              {latestCompleted.output.readyPackMarkdownPath ? (
                <button
                  type="button"
                  className="edupi-l5-ready__artifact-btn"
                  aria-expanded={previewFile === basenameOf(latestCompleted.output.readyPackMarkdownPath)}
                  onClick={() => void togglePreviewArtifact(latestCompleted.output!.readyPackMarkdownPath!)}
                >
                  {previewFile === basenameOf(latestCompleted.output.readyPackMarkdownPath)
                    ? "收起成品"
                    : "查看最近成品"}
                </button>
              ) : null}
              {latestCompleted.output.readyPackDocxPath ? (
                <button
                  type="button"
                  className="edupi-l5-ready__artifact-btn"
                  title={latestCompleted.output.readyPackDocxPath}
                  onClick={() => void openOrDownloadDocx(latestCompleted.output!.readyPackDocxPath!)}
                >
                  {isTauriDesktop() ? "打开 Word" : "下载 Word"}
                </button>
              ) : null}
            </div>
          ) : null}
          {latestCompleted?.output?.readyPackMarkdownPath &&
          previewFile === basenameOf(latestCompleted.output.readyPackMarkdownPath) ? (
            <pre className="edupi-l5-ready__preview" aria-label="成品内容预览">
              {previewLoading && !previewCache[previewFile]
                ? "正在加载成品…"
                : previewCache[previewFile] || ""}
            </pre>
          ) : null}
        </div>
      )}

      {traces.length > 0 ? (
        <div className="edupi-l5-ready__trace">
          <button
            type="button"
            className="edupi-l5-ready__trace-toggle"
            aria-expanded={traceOpen}
            onClick={() => setTraceOpen((prev) => !prev)}
          >
            <span>Trace ({traces.length})</span>
            <span aria-hidden="true">{traceOpen ? "▴" : "▾"}</span>
          </button>

          {traceOpen ? (
            <div className="edupi-l5-ready__trace-list">
              {traces.slice(0, 5).map((trace) => {
                const isSelected = selectedTraceId === trace.traceId;
                const spans = traceSpans[trace.traceId];
                return (
                  <div key={trace.traceId} className="edupi-l5-ready__trace-item">
                    <button
                      type="button"
                      className={`edupi-l5-ready__trace-row${isSelected ? " is-active" : ""}`}
                      onClick={() => void inspectTrace(trace.traceId)}
                    >
                      <i className={trace.status === "error" ? "is-error" : "is-ok"} aria-hidden="true" />
                      <strong>{trace.name}</strong>
                      <small>{formatSpanDurationMs(trace.startedAt, trace.endedAt)}</small>
                    </button>
                    {isSelected ? (
                      <div className="edupi-l5-ready__spans">
                        {traceLoading && !spans ? (
                          <small>正在加载 Span…</small>
                        ) : spans && spans.length > 0 ? (
                          spans.slice(0, 12).map((span) => (
                            <div key={span.spanId} className="edupi-l5-ready__span">
                              <code>{span.spanType}</code>
                              <span>{span.name}</span>
                              <small>{formatSpanDurationMs(span.startedAt, span.endedAt)}</small>
                            </div>
                          ))
                        ) : (
                          <small>暂无 Span 明细</small>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
