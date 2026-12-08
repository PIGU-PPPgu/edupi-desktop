"use client";

import React, { useCallback, useEffect, useState } from "react";

interface WeeklyDigestDraft {
  tone: "gentle" | "objective" | "praise";
  title: string;
  body: string;
}

interface WeeklyFocusStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  reasons: string[];
  positive_anchor: string | null;
  drafts: WeeklyDigestDraft[];
}

interface WeeklyPraiseStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  highlights: string[];
  draft: WeeklyDigestDraft;
}

interface WeeklyCommentEvidenceItem {
  student_name: string;
  class_name: string | null;
  bullet: string;
}

interface WeeklyNextActionItem {
  id: string;
  priority: "high" | "normal";
  title: string;
  due_date: string;
  reason: string;
  note: string;
}

interface WeeklyHomeroomDigestData {
  week_start: string;
  week_end: string;
  week_label: string;
  week_offset: number;
  class_name: string | null;
  available_classes: string[];
  headline: string;
  metrics: {
    events_total: number;
    points_plus_count: number;
    points_minus_count: number;
    duty_done_count: number;
    duty_total_count: number;
    open_tasks_count: number;
    overdue_tasks_count: number;
  };
  focus_students: WeeklyFocusStudent[];
  praise_students: WeeklyPraiseStudent[];
  comment_evidence: WeeklyCommentEvidenceItem[];
  meeting_points: string[];
  zero_name_leak_verified: boolean;
  next_week_actions: WeeklyNextActionItem[];
  markdown: string;
}

export function EduPiWeeklyDigestCard() {
  const [expanded, setExpanded] = useState(false);
  const [weekOffset, setWeekOffset] = useState<0 | -1>(0);
  const [selectedClass, setSelectedClass] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [cloudConnected, setCloudConnected] = useState<boolean | null>(null);
  const [digest, setDigest] = useState<WeeklyHomeroomDigestData | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDigest = useCallback(
    async (opts?: { offset?: 0 | -1; cls?: string }) => {
      const targetOffset = opts?.offset ?? weekOffset;
      const targetCls = opts?.cls !== undefined ? opts.cls : selectedClass;
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (targetOffset !== 0) qs.set("week_offset", String(targetOffset));
        if (targetCls) qs.set("class_name", targetCls);
        const resp = await fetch(`/api/edupi/weekly-digest${qs.toString() ? `?${qs.toString()}` : ""}`, {
          cache: "no-store",
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          cloudConnected?: boolean;
          digest?: WeeklyHomeroomDigestData | null;
        };
        setCloudConnected(data.cloudConnected !== false);
        if (data.ok && data.digest) {
          setDigest(data.digest);
        }
      } catch {
        setNotice("读取每周班务小结失败");
      } finally {
        setLoading(false);
      }
    },
    [selectedClass, weekOffset],
  );

  useEffect(() => {
    void loadDigest();
  }, [loadDigest]);

  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(okMsg);
    } catch {
      setNotice("复制失败，请手动复制");
    }
  };

  const handleApplyTasks = async (tasks: WeeklyNextActionItem[], all: boolean) => {
    if (!digest || tasks.length === 0) return;
    const key = all ? "tasks:all" : `task:${tasks[0].id}`;
    setBusyKey(key);
    try {
      const resp = await fetch("/api/edupi/weekly-digest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action_kind: all ? "create_all_tasks" : "create_task",
          week_start: digest.week_start,
          class_name: digest.class_name,
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            due_date: t.due_date,
            note: t.note,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        created?: number;
        deduped?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setNotice(data.error || "转待办失败");
        return;
      }
      setNotice(
        data.created
          ? `已新增 ${data.created} 条下周待办${data.deduped ? `（跳过重复 ${data.deduped} 条）` : ""}`
          : "对应待办已存在（自动去重）",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleAppendComments = async () => {
    if (!digest || digest.comment_evidence.length === 0) return;
    setBusyKey("comments");
    try {
      const resp = await fetch("/api/edupi/weekly-digest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action_kind: "append_comment_evidence",
          week_start: digest.week_start,
          class_name: digest.class_name || digest.available_classes[0] || "当前班级",
          evidence_items: digest.comment_evidence,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        appended?: number;
        skipped?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setNotice(data.error || "写入评语素材失败");
        return;
      }
      setNotice(
        data.appended
          ? `已追加 ${data.appended} 条评语素材（不覆盖已定稿评语）`
          : "本周评语素材已同步，无新增重复项",
      );
    } finally {
      setBusyKey(null);
    }
  };

  if (cloudConnected === false) return null;

  return (
    <section
      className="edupi-page-section"
      aria-label="每周班务小结"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <strong style={{ fontSize: "14px" }}>每周班务小结</strong>
            {digest ? (
              <span style={{ fontSize: "12px", opacity: 0.7 }}>{digest.week_label}</span>
            ) : null}
          </div>
          <span style={{ fontSize: "12px", opacity: 0.75 }}>
            {loading && !digest ? "正在汇总本周班务…" : digest?.headline || "暂无记录"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="native-button"
            onClick={() => {
              const next: 0 | -1 = weekOffset === 0 ? -1 : 0;
              setWeekOffset(next);
              void loadDigest({ offset: next });
            }}
          >
            {weekOffset === 0 ? "看上周" : "回本周"}
          </button>
          {digest?.markdown ? (
            <button
              type="button"
              className="native-button"
              onClick={() => void copyText(digest.markdown, "已复制整页 Markdown 小结")}
            >
              复制 Markdown
            </button>
          ) : null}
          <button
            type="button"
            className="native-button"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起详情" : "展开小结"}
          </button>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          style={{
            fontSize: "12px",
            padding: "6px 10px",
            borderRadius: "6px",
            background: "var(--edupi-surface-soft, rgba(128,128,128,0.08))",
          }}
        >
          {notice}
        </div>
      ) : null}

      {expanded && digest ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {digest.available_classes.length > 1 ? (
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`native-button${selectedClass === "" ? " is-primary" : ""}`}
                onClick={() => {
                  setSelectedClass("");
                  void loadDigest({ cls: "" });
                }}
              >
                全部班级
              </button>
              {digest.available_classes.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  className={`native-button${selectedClass === cls ? " is-primary" : ""}`}
                  onClick={() => {
                    setSelectedClass(cls);
                    void loadDigest({ cls });
                  }}
                >
                  {cls}
                </button>
              ))}
            </div>
          ) : null}

          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "12px", opacity: 0.85 }}>
            <span>观察 {digest.metrics.events_total} 条</span>
            <span>积分 +{digest.metrics.points_plus_count} / -{digest.metrics.points_minus_count}</span>
            <span>
              值日 {digest.metrics.duty_done_count}/{digest.metrics.duty_total_count}
            </span>
            <span>
              待办 {digest.metrics.open_tasks_count}（逾期 {digest.metrics.overdue_tasks_count}）
            </span>
          </div>

          {digest.focus_students.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <strong style={{ fontSize: "13px" }}>
                重点关注（{digest.focus_students.length} 人）
              </strong>
              {digest.focus_students.map((stu) => (
                <div
                  key={`${stu.class_name || ""}-${stu.student_name}`}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid var(--edupi-border, rgba(128,128,128,0.18))",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <span style={{ fontSize: "13px", fontWeight: 600 }}>
                      {stu.student_name}
                      {stu.class_name ? ` · ${stu.class_name}` : ""}
                    </span>
                    <span style={{ fontSize: "12px", opacity: 0.7 }}>{stu.score_tag}</span>
                  </div>
                  <div style={{ fontSize: "12px", opacity: 0.8 }}>{stu.reasons.join("；")}</div>
                  {stu.positive_anchor ? (
                    <div style={{ fontSize: "12px", opacity: 0.75 }}>
                      正向锚点：{stu.positive_anchor}
                    </div>
                  ) : null}
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "2px" }}>
                    {stu.drafts.map((dr) => (
                      <button
                        key={dr.tone}
                        type="button"
                        className="native-button"
                        onClick={() =>
                          void copyText(
                            dr.body,
                            `已复制「${stu.student_name}」${dr.title}（仅复制，不自动发送）`,
                          )
                        }
                      >
                        复制{dr.title}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {digest.meeting_points.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong style={{ fontSize: "13px" }}>
                  班会 / 家长会要点（{digest.zero_name_leak_verified ? "已验证零姓名" : "脱敏"}）
                </strong>
                <button
                  type="button"
                  className="native-button"
                  onClick={() =>
                    void copyText(
                      digest.meeting_points.map((p, i) => `${i + 1}. ${p}`).join("\n"),
                      "已复制脱敏班会要点",
                    )
                  }
                >
                  复制要点
                </button>
              </div>
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", lineHeight: 1.6 }}>
                {digest.meeting_points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {digest.next_week_actions.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <strong style={{ fontSize: "13px" }}>
                  下周行动单（{digest.next_week_actions.length} 项）
                </strong>
                <div style={{ display: "flex", gap: "6px" }}>
                  {digest.comment_evidence.length > 0 ? (
                    <button
                      type="button"
                      className="native-button"
                      disabled={busyKey === "comments"}
                      onClick={() => void handleAppendComments()}
                    >
                      {busyKey === "comments"
                        ? "写入中…"
                        : `存入评语素材（${digest.comment_evidence.length}）`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="native-button native-button-primary is-primary"
                    disabled={busyKey === "tasks:all"}
                    onClick={() => void handleApplyTasks(digest.next_week_actions, true)}
                  >
                    {busyKey === "tasks:all" ? "生成中…" : "一键全部转待办"}
                  </button>
                </div>
              </div>
              {digest.next_week_actions.map((act) => (
                <div
                  key={act.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    fontSize: "12px",
                  }}
                >
                  <span>
                    {act.title}（{act.due_date}）
                  </span>
                  <button
                    type="button"
                    className="native-button"
                    disabled={busyKey === `task:${act.id}`}
                    onClick={() => void handleApplyTasks([act], false)}
                  >
                    转待办
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
