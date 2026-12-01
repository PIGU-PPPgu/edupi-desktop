"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { EducationContract, TeacherTask } from "@/lib/edupi-education-contract";
import type { EduPiKernelState } from "@/lib/edupi-kernel-client";
import type { TeacherContextSnapshot } from "@/lib/edupi-onboarding-types";
import { buildHomeQuickCommands, collectReadyDeliverables, type ReadyDeliverableItem } from "@/lib/edupi-ready-deliverables";

type Props = {
  data: EducationContract;
  context: TeacherContextSnapshot | null;
  kernelState: EduPiKernelState;
  today: string;
  runningAgentCount: number;
  onSendAgent: (prompt: string) => void;
  onOpenFile: (path: string) => void;
  onTaskDetail: (task: TeacherTask) => void;
  onOpenWorkspace: () => void;
};

type HomeL5Item = {
  workspace_item_id: string;
  domain: string;
  topic_key: string;
  title: string;
  summary: string;
  salience: number;
  inhibition_gate: "surface_now" | "prepare_quietly" | "hold_for_review" | "silence";
};

type HomeL5Prediction = {
  prediction_id: string;
  workspace_item_id: string;
  status: string;
};

type HomeAutonomyPulse = {
  connected: boolean;
  l5Items: HomeL5Item[];
  l5Predictions: HomeL5Prediction[];
  webIntelCount: number;
  activeSkills: number;
  cyclesRun: number;
};

const EMPTY_PULSE: HomeAutonomyPulse = {
  connected: false,
  l5Items: [],
  l5Predictions: [],
  webIntelCount: 0,
  activeSkills: 0,
  cyclesRun: 0,
};

const GATE_COPY: Record<HomeL5Item["inhibition_gate"], string> = {
  surface_now: "优先留意",
  prepare_quietly: "后台准备中",
  hold_for_review: "待你拍板",
  silence: "已静默",
};

function timeGreeting(name?: string | null): string {
  const hour = new Date().getHours();
  const base = hour < 9 ? "早上好" : hour < 12 ? "上午好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  const cleanName = name?.trim();
  return cleanName ? `${base}，${cleanName}` : `${base}，老师`;
}

function LivingPiOrb({ active }: { active: boolean }) {
  return (
    <span className={`edupi-living-orb${active ? " is-active" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 56 56" fill="none">
        <defs>
          <radialGradient id="edupiOrbGlow" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="55%" stopColor="currentColor" stopOpacity="0.08" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="28" cy="28" r="26" fill="url(#edupiOrbGlow)" />
        <circle className="edupi-living-orb__ring is-outer" cx="28" cy="28" r="23" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="18 8 4 8" />
        <circle className="edupi-living-orb__ring is-inner" cx="28" cy="28" r="17.5" stroke="currentColor" strokeOpacity="0.34" strokeWidth="1.15" strokeDasharray="30 14" />
        <circle className="edupi-living-orb__core" cx="28" cy="28" r="13.5" />
        <path
          className="edupi-living-orb__pi"
          d="M20.5 23.2c4.4-1.2 10.6-1.2 15 0M24.6 23.1v10.2M31.6 23.1v7.6c0 2.1.8 2.8 2.4 2.1"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function EduPiHomeCommandCenter({
  data,
  context,
  kernelState,
  today,
  runningAgentCount,
  onSendAgent,
  onOpenFile,
  onTaskDetail,
  onOpenWorkspace,
}: Props) {
  const [command, setCommand] = useState("");
  const [focused, setFocused] = useState(false);
  const [pulse, setPulse] = useState<HomeAutonomyPulse>(EMPTY_PULSE);
  const [sensing, setSensing] = useState(false);
  const [pulseNotice, setPulseNotice] = useState<string | null>(null);
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const readyItems = collectReadyDeliverables(data, today, 3);
  const quickCommands = buildHomeQuickCommands(data, context, readyItems.length);
  const activePreparation = runningAgentCount > 0
    || kernelState.running > 0
    || sensing
    || (data.workCases ?? []).some((item) => item.currentState === "queued" || item.currentState === "running");

  const loadPulse = useCallback(async (signal?: AbortSignal) => {
    try {
      const [l5Res, wiRes, rsiRes] = await Promise.all([
        fetch("/api/edupi/l5-workspace", { cache: "no-store", signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/edupi/web-intel?limit=10", { cache: "no-store", signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/edupi/rsi", { cache: "no-store", signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (signal?.aborted) return;
      const connected = Boolean(l5Res?.ok || wiRes?.ok || rsiRes?.ok);
      if (!connected) return;
      const visibleItems = Array.isArray(l5Res?.workspace)
        ? (l5Res.workspace as HomeL5Item[]).filter((item) => item.inhibition_gate !== "silence").slice(0, 3)
        : [];
      setPulse({
        connected: true,
        l5Items: visibleItems,
        l5Predictions: Array.isArray(l5Res?.predictions) ? (l5Res.predictions as HomeL5Prediction[]) : [],
        webIntelCount: Number(wiRes?.total_stored ?? 0),
        activeSkills: Number(rsiRes?.status?.active_skills ?? 0),
        cyclesRun: Number(rsiRes?.status?.cycles_run ?? 0),
      });
    } catch {
      // Silently ignore when Core daemon is offline or in SSR test environments
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof fetch === "undefined") return;
    const controller = new AbortController();
    void loadPulse(controller.signal);
    return () => controller.abort();
  }, [loadPulse]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const submitCommand = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (!trimmed) return;
    setCommand("");
    onSendAgent(trimmed);
  };

  const openDeliverable = (item: ReadyDeliverableItem) => {
    if (item.filePath) {
      onOpenFile(item.filePath);
      return;
    }
    if (item.task) onTaskDetail(item.task);
  };

  const runLiveSense = async () => {
    if (sensing) return;
    setSensing(true);
    setPulseNotice(null);
    try {
      const response = await fetch("/api/edupi/l5-workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cycle", observations: [], include_web_intel: true }),
      });
      if (!response.ok) throw new Error("主动感知暂未响应");
      await loadPulse();
      setPulseNotice("已完成一轮全局教学感知");
    } catch {
      setPulseNotice("请稍后再试，或直接输入指令交办给 EduPi");
    } finally {
      setSensing(false);
    }
  };

  const handleL5Feedback = async (item: HomeL5Item, decision: "accept" | "dismiss", handOffToAgent = false) => {
    setFeedbackBusyId(item.workspace_item_id);
    setPulseNotice(null);
    try {
      const pred = pulse.l5Predictions.find((p) => p.workspace_item_id === item.workspace_item_id && p.status === "pending");
      await fetch("/api/edupi/l5-workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "feedback",
          ...(pred ? { prediction_id: pred.prediction_id } : {}),
          domain: item.domain,
          topic_key: item.topic_key,
          decision,
        }),
      });
      setPulse((prev) => ({
        ...prev,
        l5Items: prev.l5Items.filter((row) => row.workspace_item_id !== item.workspace_item_id),
      }));
      if (handOffToAgent) {
        onSendAgent(`围绕「${item.title}」${item.summary ? `（${item.summary}）` : ""}，帮我直接准备好今天上课可直接使用的成稿，完成后打开预览。`);
        return;
      }
      setPulseNotice(decision === "accept" ? "已采纳，后续会持续优先留意此类教学信号" : "已静默同类提醒，之后不会反复打扰你");
    } finally {
      setFeedbackBusyId(null);
    }
  };

  const heroSubtitle = readyItems.length > 0
    ? `已有 ${readyItems.length} 份成果替你提前备好，点开即用；也可一句话交办新事务`
    : pulse.l5Items.length > 0
      ? `主动引擎替你留意到 ${pulse.l5Items.length} 项教学建议，一键即可交由 EduPi 办妥`
      : "一句话交办备课、查学生档案、整理材料或全网搜教研，EduPi 替你提前办妥";

  return (
    <section className={`edupi-home-agent-hero${focused ? " is-focused" : ""}`} aria-label="EduPi 主控台">
      <div className="edupi-home-stage">
        <div className="edupi-home-stage__top">
          <div className="edupi-home-stage__identity">
            <LivingPiOrb active={activePreparation || focused} />
            <div className="edupi-home-stage__copy">
              <strong>{timeGreeting(context?.name)}</strong>
              <p>{heroSubtitle}</p>
            </div>
          </div>

          {pulse.connected ? (
            <div className="edupi-home-neural-strip" role="group" aria-label="EduPi 自主引擎状态">
              <button
                type="button"
                className={`edupi-neural-pill${pulse.l5Items.length > 0 ? " is-hot" : ""}`}
                disabled={sensing}
                onClick={() => void runLiveSense()}
                title="点击立即运行一轮教学主动感知"
              >
                <i aria-hidden="true" />
                {sensing ? "正在感知…" : `主动感知 · ${pulse.l5Items.length}`}
              </button>
              <button
                type="button"
                className="edupi-neural-pill"
                onClick={() => onSendAgent(`帮我围绕${context?.subject || "当前学科"}最新课标与重难点，搜集并整理一份可直接用于备课的权威教研摘要`)}
                title="一键让 EduPi 合规搜集教研情报"
              >
                教研情报 · {pulse.webIntelCount}
              </button>
              <span className="edupi-neural-pill is-quiet" title="EduPi 已根据你的使用反馈习得的本地动态习惯">
                已习得 {pulse.activeSkills} 项习惯
              </span>
            </div>
          ) : null}
        </div>

        <form className="edupi-home-command-bar" onSubmit={submitCommand}>
          <span className="edupi-home-command-bar__spark" aria-hidden="true">✦</span>
          <input
            ref={inputRef}
            type="text"
            value={command}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => setCommand(event.target.value)}
            placeholder="直接告诉 EduPi 要做什么，例如“备下一节课并附两道变式题”“查看王小明近期表现”…"
            aria-label="向 EduPi 下达指令"
            maxLength={600}
          />
          {!command && !focused ? <kbd className="edupi-home-command-bar__kbd" aria-hidden="true">/</kbd> : null}
          <button type="submit" className="edupi-home-command-bar__submit" disabled={!command.trim()}>
            让 EduPi 办
          </button>
        </form>

        <div className="edupi-home-command-chips" role="group" aria-label="常用指令">
          {quickCommands.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="edupi-home-command-chip"
              onClick={() => onSendAgent(chip.prompt)}
            >
              <span aria-hidden="true">↗</span>
              {chip.label}
            </button>
          ))}
          {activePreparation ? (
            <span className="edupi-home-command-pulse" role="status">
              <i aria-hidden="true" />
              后台正在提前准备…
            </span>
          ) : pulseNotice ? (
            <span className="edupi-home-command-note" role="status">{pulseNotice}</span>
          ) : null}
        </div>
      </div>

      {readyItems.length > 0 ? (
        <section className="edupi-ready-tray" aria-labelledby="edupi-ready-tray-title">
          <header className="edupi-ready-tray__header">
            <div>
              <span className="edupi-ready-tray__dot" aria-hidden="true" />
              <h2 id="edupi-ready-tray-title">已替你备好</h2>
              <em>{readyItems.length} 份可直接用</em>
            </div>
            <button type="button" onClick={onOpenWorkspace}>全部任务 ›</button>
          </header>
          <div className="edupi-ready-tray__grid">
            {readyItems.map((item) => (
              <article className="edupi-ready-card" key={item.id}>
                <div className="edupi-ready-card__meta">
                  <span className={`edupi-ready-card__badge is-${item.kind}`}>{item.badge}</span>
                </div>
                <strong className="edupi-ready-card__title">{item.title}</strong>
                <p className="edupi-ready-card__summary">{item.subtitle}</p>
                <div className="edupi-ready-card__actions">
                  <button
                    type="button"
                    className="is-primary"
                    onClick={() => openDeliverable(item)}
                  >
                    直接打开
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendAgent(item.refinePrompt)}
                  >
                    让 AI 微调
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {pulse.l5Items.length > 0 ? (
        <section className="edupi-home-l5-deck" aria-labelledby="edupi-home-l5-title">
          <header className="edupi-home-l5-deck__head">
            <div>
              <span className="edupi-home-l5-deck__dot" aria-hidden="true" />
              <h2 id="edupi-home-l5-title">提前替你留意到</h2>
              <em>基于实时学情与教学节奏自动推演</em>
            </div>
          </header>
          <div className="edupi-home-l5-deck__grid">
            {pulse.l5Items.map((item) => {
              const isBusy = feedbackBusyId === item.workspace_item_id;
              return (
                <article className="edupi-home-l5-card" key={item.workspace_item_id}>
                  <div className="edupi-home-l5-card__meta">
                    <span className={`edupi-home-l5-card__gate is-${item.inhibition_gate}`}>
                      {GATE_COPY[item.inhibition_gate] || "主动建议"}
                    </span>
                    <small>匹配度 {Math.round(item.salience * 100)}%</small>
                  </div>
                  <strong>{item.title}</strong>
                  {item.summary ? <p>{item.summary}</p> : null}
                  <div className="edupi-home-l5-card__actions">
                    <button
                      type="button"
                      className="is-primary"
                      disabled={isBusy}
                      onClick={() => void handleL5Feedback(item, "accept", true)}
                    >
                      交给 AI 办
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleL5Feedback(item, "accept", false)}
                    >
                      记下了
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleL5Feedback(item, "dismiss", false)}
                    >
                      暂不打扰
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </section>
  );
}
