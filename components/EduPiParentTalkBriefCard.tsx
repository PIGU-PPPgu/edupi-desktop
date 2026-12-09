"use client";

import React, { useCallback, useEffect, useState } from "react";

interface ParentTalkOutlineStep {
  step: 1 | 2 | 3;
  heading: string;
  bullets: string[];
}

interface ParentTalkDraft {
  kind: "invite" | "summary";
  title: string;
  body: string;
}

interface ParentTalkBriefData {
  student_id: string | null;
  student_name: string;
  class_name: string | null;
  window_days: number;
  headline: string;
  metrics: {
    positive_count: number;
    concern_count: number;
    leave_count: number;
    points_net: number;
    duty_count: number;
    prior_parent_talks: number;
  };
  strengths: string[];
  concerns: string[];
  weak_points: string[];
  prior_talks: Array<{ date: string; summary: string }>;
  outline: ParentTalkOutlineStep[];
  drafts: ParentTalkDraft[];
  suggested_followup_date: string;
  suggested_followup_title: string;
}

interface Props {
  studentId?: string | null;
  studentName: string;
  className?: string | null;
}

export function EduPiParentTalkBriefCard({ studentId, studentName, className }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cloudConnected, setCloudConnected] = useState<boolean | null>(null);
  const [brief, setBrief] = useState<ParentTalkBriefData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draftKind, setDraftKind] = useState<"invite" | "summary">("invite");
  const [summaryText, setSummaryText] = useState("");
  const [createFollowup, setCreateFollowup] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBrief = useCallback(async () => {
    if (!studentId && !studentName) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ window_days: "30" });
      if (studentId) qs.set("student_id", studentId);
      if (studentName) qs.set("student_name", studentName);
      if (className && className !== "未分班") qs.set("class_name", className);
      const resp = await fetch(`/api/edupi/parent-talk-brief?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        cloudConnected?: boolean;
        brief?: ParentTalkBriefData | null;
        cloudError?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error || "加载谈话速览失败");
        return;
      }
      setCloudConnected(Boolean(data.cloudConnected));
      if (!data.cloudConnected) {
        setBrief(null);
        setError(data.cloudError || "尚未连接云端工作区");
        return;
      }
      setBrief(data.brief || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载谈话速览失败");
    } finally {
      setLoading(false);
    }
  }, [className, studentId, studentName]);

  useEffect(() => {
    if (open) {
      void loadBrief();
    }
  }, [open, loadBrief]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`已复制${label}（仅复制，不自动发送）`);
    } catch {
      setNotice("复制失败，请手动选中复制");
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = summaryText.trim();
    if (!clean || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const idemKey = `desk-pt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const resp = await fetch("/api/edupi/parent-talk-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: brief?.student_id || studentId || null,
          student_name: brief?.student_name || studentName,
          class_name: brief?.class_name || (className && className !== "未分班" ? className : null),
          summary: clean,
          create_followup_task: createFollowup,
          followup_days: 7,
          idempotency_key: idemKey,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        task_created?: boolean;
        followup_due_date?: string | null;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setNotice(data.error || "保存失败");
        return;
      }
      setSummaryText("");
      setNotice(
        data.task_created
          ? `已记入家校沟通，并建 ${data.followup_due_date || "7 天后"} 复查待办`
          : "已记入家校沟通档案",
      );
      void loadBrief();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const activeDraft = brief?.drafts.find((d) => d.kind === draftKind) ?? brief?.drafts[0] ?? null;

  return (
    <details
      className="edupi-student-family-records"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary tabIndex={0}>
        家长谈话速览
        {brief ? <span>近 {brief.window_days} 天</span> : null}
      </summary>
      <div style={{ display: "grid", gap: "10px", paddingTop: "8px", fontSize: "13px" }}>
        {loading ? (
          <p style={{ margin: 0, opacity: 0.72 }}>正在汇总近 30 天亮点与关注点…</p>
        ) : error ? (
          <div style={{ display: "grid", gap: "6px" }}>
            <p style={{ margin: 0, opacity: 0.8 }}>{error}</p>
            {cloudConnected !== false ? (
              <button type="button" onClick={() => void loadBrief()} style={{ justifySelf: "start" }}>
                重新加载
              </button>
            ) : null}
          </div>
        ) : brief ? (
          <>
            <p style={{ margin: 0, fontWeight: 600 }}>{brief.headline}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px", textAlign: "center" }}>
              <div><strong>{brief.strengths.length}</strong><div style={{ fontSize: "11px", opacity: 0.7 }}>闪光</div></div>
              <div><strong>{brief.metrics.concern_count + brief.metrics.leave_count}</strong><div style={{ fontSize: "11px", opacity: 0.7 }}>关注</div></div>
              <div><strong>{brief.metrics.points_net > 0 ? `+${brief.metrics.points_net}` : brief.metrics.points_net}</strong><div style={{ fontSize: "11px", opacity: 0.7 }}>积分</div></div>
              <div><strong>{brief.metrics.duty_count}</strong><div style={{ fontSize: "11px", opacity: 0.7 }}>值日</div></div>
            </div>

            {brief.outline.map((sec) => (
              <div key={sec.step} style={{ borderTop: "1px solid var(--border-subtle, rgba(128,128,128,0.2))", paddingTop: "6px" }}>
                <strong style={{ display: "block", marginBottom: "4px" }}>{sec.heading}</strong>
                <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "2px" }}>
                  {sec.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}

            {activeDraft ? (
              <div style={{ borderTop: "1px solid var(--border-subtle, rgba(128,128,128,0.2))", paddingTop: "6px", display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", gap: "6px", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", gap: "4px" }}>
                    <button
                      type="button"
                      aria-pressed={draftKind === "invite"}
                      onClick={() => setDraftKind("invite")}
                    >
                      谈前邀约
                    </button>
                    <button
                      type="button"
                      aria-pressed={draftKind === "summary"}
                      onClick={() => setDraftKind("summary")}
                    >
                      谈后总结
                    </button>
                  </div>
                  <button type="button" onClick={() => void copyText(activeDraft.body, activeDraft.title)}>
                    复制草稿
                  </button>
                </div>
                <p style={{ margin: 0, opacity: 0.9, lineHeight: 1.5 }}>{activeDraft.body}</p>
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSave(e)} style={{ borderTop: "1px solid var(--border-subtle, rgba(128,128,128,0.2))", paddingTop: "8px", display: "grid", gap: "6px" }}>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>谈后记一句</strong>
                <textarea
                  rows={2}
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  placeholder="记下家校共识，例如：家长同意每晚检查口算 10 分钟"
                  maxLength={600}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" }}>
                <input
                  type="checkbox"
                  checked={createFollowup}
                  onChange={(e) => setCreateFollowup(e.target.checked)}
                />
                自动建 7 天后复查待办（{brief.suggested_followup_date}）
              </label>
              <button type="submit" disabled={!summaryText.trim() || saving}>
                {saving ? "保存中…" : "保存谈话记录"}
              </button>
            </form>
          </>
        ) : null}

        {notice ? (
          <p role="status" style={{ margin: 0, fontSize: "12px", opacity: 0.85 }}>
            {notice}
          </p>
        ) : null}
      </div>
    </details>
  );
}
