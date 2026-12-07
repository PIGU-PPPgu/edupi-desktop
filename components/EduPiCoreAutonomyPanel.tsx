"use client";

import { useCallback, useEffect, useState } from "react";

type AutonomyTab = "core_v2" | "l5" | "web_intel" | "rsi";

type CoreV2Payload = {
  ok?: boolean;
  core_commit?: string;
  microkernel?: {
    adr: string;
    active?: boolean;
    registered_in_sessions?: boolean;
    extension_file_exists?: boolean;
    extension: string | null;
    configured_extensions: number;
    context_hooks: number;
    tools: Array<{ id: string; label: string; summary: string }>;
  };
  science_sandbox?: {
    checked_at: string;
    available: boolean;
    full_office_ready?: boolean;
    python_bin_label: string;
    missing_packages?: string[];
    packages: {
      sympy: string | null;
      ortools: boolean;
      scipy: string | null;
      docx: string | null;
      openpyxl: string | null;
      pptx: string | null;
    };
  } | null;
  workspace_scan?: {
    connected: boolean;
    calendar_count: number;
    task_count: number;
    student_count: number;
    material_count: number;
  };
  core_sync?: {
    synced: boolean;
    mode: string;
    workspace_size?: number;
    held_topics?: string[];
    error?: string;
  } | null;
  anticipatory?: {
    today: string;
    prefs: {
      enabled: boolean;
      daily_max_runs: number;
      daily_max_tokens: number;
      scenario_switches: Record<string, boolean>;
    };
    budget_state: {
      runs_used: number;
      runs_planned?: number;
      daily_max_runs: number;
    };
    scenarios: Array<{
      id: string;
      title: string;
      lead_days: number;
      summary: string;
      enabled: boolean;
    }>;
    scheduled: Array<{
      event_key: string;
      scenario_title: string;
      title: string;
      due_date: string;
      days_until: number;
    }>;
    pending_dispatches?: Array<{
      event_key: string;
      scenario_title: string;
      title: string;
      due_date: string;
      execution_mode: string;
      status: string;
      task_id: string | null;
      job_id: string | null;
      dispatched_at: string;
    }>;
    deliveries?: Array<{
      event_key: string;
      scenario_title: string;
      title: string;
      due_date: string;
      execution_mode: string;
      artifact_id: string;
      relative_path: string;
      format: string;
      size_bytes: number;
      verified_readback: boolean;
      generated_at: string;
    }>;
  };
};

type L5WorkspaceItem = {
  workspace_item_id: string;
  domain: string;
  topic_key: string;
  title: string;
  summary: string;
  salience: number;
  confidence: number;
  inhibition_gate: "surface_now" | "prepare_quietly" | "hold_for_review" | "silence";
  inhibition_reason: string;
};

type L5Prediction = {
  prediction_id: string;
  workspace_item_id: string;
  domain: string;
  topic_key: string;
  status: string;
};

type L5Payload = {
  ok?: boolean;
  revision?: number;
  workspace?: L5WorkspaceItem[];
  predictions?: L5Prediction[];
  metrics?: {
    workspace_size: number;
    pending_predictions: number;
    total_prediction_errors: number;
    recent_mean_prediction_error: number;
    suppressed_topics: number;
  };
};

type WebIntelItem = {
  item_id: string;
  title: string;
  publisher: string;
  url: string;
  excerpt: string;
  trust_tier: string;
  status: string;
  safety_decision: string;
  relevance_score: number;
};

type WebIntelPayload = {
  ok?: boolean;
  total_stored?: number;
  items?: WebIntelItem[];
};

type RsiCandidate = {
  candidate_id: string;
  surface: string;
  status: string;
  promotion_mode: string;
  summary: string;
};

type RsiSkill = {
  skill_id: string;
  name: string;
  intent_domain: string;
  source_origin: string;
  status: string;
  revision: number;
  summary: string;
  scores: { composite_score: number };
  procedure_steps?: string[];
};

type RsiBundlePayload = {
  ok?: boolean;
  consent?: {
    consent: {
      consented: boolean;
      agreement_version: string | null;
      consented_at: string | null;
      allow_skill_distillation: boolean;
      allow_prompt_tuning: boolean;
    };
    notice: {
      agreement_version: string;
      title: string;
      summary: string;
      strictly_excluded: string[];
      user_rights: string[];
    };
    stats: {
      distilled_signal_count: number;
      active_pattern_count: number;
    };
  };
  status?: {
    enabled: boolean;
    consented: boolean;
    active_skills: number;
    canary_skills: number;
    cycles_run: number;
    candidates_promoted: number;
    candidates_rolled_back: number;
    crawler_rules: { min_cooldown_ms: number; official_priority_weight: number };
    l5_weights: { surface_salience_threshold: number; hold_error_threshold: number };
    live_telemetry?: {
      crawler_block_rate: number;
      l5_dismissal_rate: number;
      l5_avg_prediction_error: number;
      proactive_f1: number;
      false_alarm_rate: number;
      regression_detected: boolean;
      reflection_seed_count: number;
      suppressed_topics: number;
    };
    recent_candidates: RsiCandidate[];
  };
  skills?: {
    total_skills: number;
    active_skills: number;
    canary_skills: number;
    skills: RsiSkill[];
  };
};

const GATE_LABELS: Record<L5WorkspaceItem["inhibition_gate"], string> = {
  surface_now: "立即提示",
  prepare_quietly: "后台准备",
  hold_for_review: "待确认",
  silence: "已静默",
};

const INTEL_STATUS_LABELS: Record<string, string> = {
  candidate: "待审阅",
  reviewed: "已采纳",
  bookmarked: "已收藏",
  promoted_to_material: "已晋升备课",
  revised_pending_review: "内容有更新",
  dismissed: "已忽略",
  expired: "已过期",
};

const SURFACE_LABELS: Record<string, string> = {
  swarm_skills: "动态习惯技能",
  crawler_rules: "教研采集礼貌参数",
  l5_weights: "主动提醒防打扰阈值",
  core_code_slice: "核心代码草案",
};

const CANDIDATE_STATUS_LABELS: Record<string, string> = {
  approved_pending_promotion: "待批准",
  promoted: "已生效",
  draft_pr_ready: "代码草案就绪",
  rolled_back: "已回滚",
  rejected: "未采用",
};

function formatSkillName(skill: RsiSkill): string {
  if (skill.name.startsWith("L5-reflection:")) {
    const topic = skill.name.split(":").slice(2).join("：").replace(/^teacher_focus：/, "");
    return `减少打扰习惯 · ${topic || skill.intent_domain}`;
  }
  return skill.name;
}

function formatSkillSummary(summary: string): string {
  if (summary.startsWith("Reduce proactive interruption friction")) {
    return "根据你此前的拒绝反馈，自动提高该主题的提醒门槛，优先在后台静默准备，减少打扰。";
  }
  return summary;
}

function formatCandidateSummary(summary: string): string {
  if (summary.includes("Bounded L5 workspace salience")) {
    return "已结合近期拒收率自动调优主动提醒阈值，减少无效弹窗。";
  }
  if (/^Synthesize \d+ execution trajectory skills/i.test(summary)) {
    const count = summary.match(/\d+/)?.[0] || "1";
    return `已从真实教学反馈中提炼 ${count} 项可复用习惯技能。`;
  }
  if (summary.includes("crawler politeness")) {
    return "已根据站点访问受阻率自动拉长采集间隔，保持合规稳定。";
  }
  return summary;
}

function pct(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${Math.round(value * 100)}%`;
}

async function readAutonomyJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(url, { cache: "no-store", signal });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  }
}

export function EduPiCoreAutonomyPanel({
  active,
  onChanged,
}: {
  active: boolean;
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<AutonomyTab>("core_v2");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [coreV2, setCoreV2] = useState<CoreV2Payload | null>(null);
  const [l5, setL5] = useState<L5Payload | null>(null);
  const [webIntel, setWebIntel] = useState<WebIntelPayload | null>(null);
  const [rsi, setRsi] = useState<RsiBundlePayload | null>(null);
  const [topicInput, setTopicInput] = useState("");
  const [l5SignalInput, setL5SignalInput] = useState("");
  const [showConsentTerms, setShowConsentTerms] = useState(false);
  const [showAnticipatoryHelp, setShowAnticipatoryHelp] = useState(false);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      await Promise.all([
        readAutonomyJson<CoreV2Payload>("/api/edupi/core-v2", signal).then((nextCoreV2) => {
          if (!signal?.aborted) setCoreV2(nextCoreV2);
        }),
        readAutonomyJson<L5Payload>("/api/edupi/l5-workspace", signal).then((nextL5) => {
          if (!signal?.aborted) setL5(nextL5);
        }),
        readAutonomyJson<WebIntelPayload>("/api/edupi/web-intel?limit=20", signal).then((nextIntel) => {
          if (!signal?.aborted) setWebIntel(nextIntel);
        }),
        readAutonomyJson<RsiBundlePayload>("/api/edupi/rsi", signal).then((nextRsi) => {
          if (!signal?.aborted) setRsi(nextRsi);
        }),
      ]);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [active, loadAll]);

  const postAction = async (
    key: string,
    url: string,
    body: Record<string, unknown>,
    successMessage: string,
  ) => {
    setBusy(key);
    setFeedback(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "操作失败");
      }
      await loadAll();
      setFeedback({ kind: "info", text: successMessage });
      onChanged?.();
    } catch (error) {
      setFeedback({ kind: "error", text: error instanceof Error ? error.message : "操作失败" });
    } finally {
      setBusy(null);
    }
  };

  const runL5Cycle = async () => {
    const trimmed = l5SignalInput.trim();
    const observations = trimmed
      ? [{
          domain: "teaching_preparation",
          topic_key: `teacher_focus:${trimmed.slice(0, 40)}`,
          title: trimmed.slice(0, 120),
          summary: "教师手动加入的主动感知教学关注点",
          urgency: 0.82,
          evidence_quality: 0.85,
          evidence_ids: [`teacher-focus-${Date.now().toString(36)}`],
        }]
      : [];
    await postAction(
      "l5-cycle",
      "/api/edupi/l5-workspace",
      { action: "cycle", observations, include_web_intel: true },
      trimmed ? "已完成一轮感知并纳入该教学关注点" : "已完成一轮 L5 主动感知评估",
    );
    setL5SignalInput("");
  };

  const submitL5Feedback = async (item: L5WorkspaceItem, decision: "accept" | "hold" | "reject") => {
    const prediction = l5?.predictions?.find(
      (p) => p.workspace_item_id === item.workspace_item_id && p.status === "pending",
    );
    await postAction(
      `l5-fb:${item.workspace_item_id}:${decision}`,
      "/api/edupi/l5-workspace",
      {
        action: "feedback",
        ...(prediction ? { prediction_id: prediction.prediction_id } : {}),
        domain: item.domain,
        topic_key: item.topic_key,
        decision,
      },
      decision === "accept" ? "已采纳，后续同类提醒将保留优先级" : decision === "hold" ? "已暂缓提醒" : "已记录拒绝并降低同类打扰频率",
    );
  };

  const runWebIntelCollect = async () => {
    const topic = topicInput.trim();
    await postAction(
      "wi-collect",
      "/api/edupi/web-intel",
      {
        action: "collect",
        trigger: "manual",
        ...(topic ? { contexts: [{ domain: "teaching_preparation", topic }] } : {}),
      },
      topic ? `已围绕「${topic}」执行合规教研采集` : "已执行一轮合规教研情报采集",
    );
    setTopicInput("");
  };

  const reviewIntel = async (itemId: string, decision: "accept" | "bookmark" | "dismiss") => {
    await postAction(
      `wi-review:${itemId}:${decision}`,
      "/api/edupi/web-intel",
      { action: "review", item_id: itemId, decision },
      decision === "accept" ? "已采纳教研参考" : decision === "bookmark" ? "已收藏" : "已忽略并同步反馈至 L5",
    );
  };

  const promoteIntel = async (itemId: string) => {
    await postAction(
      `wi-promote:${itemId}`,
      "/api/edupi/web-intel",
      { action: "promote", item_id: itemId, target: "g1_reference_material" },
      "已晋升为课前备课参考草稿（未自动外发）",
    );
  };

  const updateConsent = async (consented: boolean, purgeDerived = false) => {
    const agreementVersion = rsi?.consent?.notice?.agreement_version;
    await postAction(
      consented ? "rsi-opt-in" : purgeDerived ? "rsi-revoke-purge" : "rsi-revoke",
      "/api/edupi/rsi",
      {
        action: "update_consent",
        actor: "desktop-teacher",
        consented,
        ...(consented && agreementVersion ? { agreement_version: agreementVersion } : {}),
        ...(purgeDerived ? { purge_derived: true } : {}),
      },
      consented
        ? "已开启本地脱敏反馈蒸馏（仅存抽象偏好，不留原始对话）"
        : purgeDerived
          ? "已撤回同意并清除全部衍生反馈与对话技能"
          : "已关闭对话反馈蒸馏",
    );
    setShowConsentTerms(false);
  };

  const runRsiCycle = async () => {
    await postAction(
      "rsi-cycle",
      "/api/edupi/rsi",
      {
        action: "run_cycle",
        objective: "desktop_live_telemetry_evolution",
        surfaces: ["swarm_skills", "crawler_rules", "l5_weights"],
      },
      "已基于实时遥测完成一轮 RSI 自主演进",
    );
  };

  const handleCandidate = async (candidateId: string, action: "promote" | "rollback") => {
    await postAction(
      `rsi-cand:${candidateId}:${action}`,
      "/api/edupi/rsi",
      {
        action,
        candidate_id: candidateId,
        actor: "desktop-teacher",
        ...(action === "rollback" ? { reason: "teacher_desktop_rollback" } : {}),
      },
      action === "promote" ? "已批准晋升该候选配置" : "已安全回滚至上一版本",
    );
  };

  const updateCoreV2Anticipatory = async (
    key: string,
    prefs: Record<string, unknown>,
    successMessage: string,
  ) => {
    setBusy(key);
    setFeedback(null);
    try {
      const response = await fetch("/api/edupi/core-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_anticipatory_prefs", prefs }),
      });
      const data = await response.json().catch(() => ({})) as CoreV2Payload & { error?: string };
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "操作失败");
      }
      setCoreV2(data);
      await loadAll();
      const syncNote = data.core_sync?.synced ? "，已同步至 Core L5 运行时" : "（Core 暂离线，重连后自动生效）";
      setFeedback({ kind: "info", text: `${successMessage}${syncNote}` });
      onChanged?.();
    } catch (error) {
      setFeedback({ kind: "error", text: error instanceof Error ? error.message : "操作失败" });
    } finally {
      setBusy(null);
    }
  };

  const runCoreV2Prebuild = async (eventKey?: string) => {
    const key = eventKey ? `core-v2-run:${eventKey}` : "core-v2-run-all";
    setBusy(key);
    setFeedback(null);
    try {
      const response = await fetch("/api/edupi/core-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild", ...(eventKey ? { event_key: eventKey } : {}) }),
      });
      const data = await response.json().catch(() => ({})) as CoreV2Payload & {
        error?: string;
        execution?: {
          dispatched?: Array<{ title: string; job_id?: string | null; task_id?: string | null }>;
          completed?: Array<{ title: string; relative_path?: string }>;
          skipped_reason?: string | null;
        };
      };
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "提前备好执行失败");
      }
      setCoreV2(data);
      await loadAll();
      const dispatched = data.execution?.dispatched ?? [];
      const completed = data.execution?.completed ?? [];
      const text = completed.length > 0 && dispatched.length > 0
        ? `已核验 ${completed.length} 份成品，另将 ${dispatched.length} 项加入 Core 后台生成队列`
        : completed.length > 0
          ? `已核验并登记 ${completed.length} 份本地待审成品（绝不外发）`
          : dispatched.length > 0
            ? `已将 ${dispatched.length} 项加入 Core 后台生成队列，完成后核验产物再呈现`
            : data.execution?.skipped_reason === "anticipatory_disabled"
              ? "当前已暂停提前备好，未派发生成"
              : data.execution?.skipped_reason === "daily_budget_exhausted"
                ? "已达到今日配额上限，剩余事项已延后"
                : data.execution?.skipped_reason === "preparation_in_progress"
                  ? "相关事项已在 Core 后台生成中，请稍后刷新查看核验成品"
                  : "当前窗口内暂无新增待生成事项";
      setFeedback({ kind: "info", text });
      onChanged?.();
    } catch (error) {
      setFeedback({ kind: "error", text: error instanceof Error ? error.message : "提前备好执行失败" });
    } finally {
      setBusy(null);
    }
  };

  const probeCoreV2Sandbox = async () => {
    await postAction("core-v2-probe", "/api/edupi/core-v2", { action: "probe_sandbox" }, "已刷新本地精准算力环境探测结果");
  };

  const installCoreV2Sandbox = async () => {
    setBusy("core-v2-install-sandbox");
    setFeedback(null);
    try {
      const response = await fetch("/api/edupi/core-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "install_science_sandbox" }),
      });
      const data = await response.json().catch(() => ({})) as CoreV2Payload & {
        error?: string;
        sandbox_install?: { ok?: boolean; venv_dir_label?: string; installed_packages?: string[] };
      };
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "安装本地科学算法沙箱失败");
      }
      setCoreV2(data);
      await loadAll();
      const count = data.sandbox_install?.installed_packages?.length ?? 6;
      setFeedback({
        kind: "info",
        text: `已安装并验证 ${count} 项白名单科学计算与 Office 依赖（${data.sandbox_install?.venv_dir_label || "~/.edupi/science-venv"}）`,
      });
      onChanged?.();
    } catch (error) {
      setFeedback({ kind: "error", text: error instanceof Error ? error.message : "安装本地科学算法沙箱失败" });
    } finally {
      setBusy(null);
    }
  };

  const coreReady = Boolean(coreV2?.ok || l5?.ok || webIntel?.ok || rsi?.ok);
  const workspaceItems = l5?.workspace ?? [];
  const intelItems = webIntel?.items ?? [];
  const consent = rsi?.consent?.consent;
  const notice = rsi?.consent?.notice;
  const rsiStatus = rsi?.status;
  const skills = rsi?.skills?.skills ?? [];
  const candidates = rsiStatus?.recent_candidates ?? [];

  return (
    <section className="edupi-autonomy-card" data-setting-id="core-autonomy" aria-labelledby="edupi-core-autonomy-title">
      <header className="edupi-autonomy-card__head">
        <div>
          <h2 id="edupi-core-autonomy-title">Core 自主闭环</h2>
          <p>仅在本地执行，不自动外发。</p>
        </div>
        <button type="button" disabled={loading || Boolean(busy)} onClick={() => void loadAll()}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </header>

      <div className="edupi-autonomy-card__pills" aria-label="Core 自主引擎状态">
        <span className={`edupi-autonomy-pill${coreV2?.ok && coreV2?.microkernel?.active !== false && (coreV2?.microkernel?.configured_extensions ?? 0) > 0 ? " is-active" : ""}`}>
          Core v2 · {coreV2?.microkernel?.tools?.length ?? 0} 工具
        </span>
        <span className={`edupi-autonomy-pill${l5?.ok ? " is-active" : ""}`}>
          L5 主动工作区 · {l5?.metrics?.workspace_size ?? 0}
        </span>
        <span className={`edupi-autonomy-pill${webIntel?.ok ? " is-active" : ""}`}>
          L4-W 教研情报 · {webIntel?.total_stored ?? 0}
        </span>
        <span className={`edupi-autonomy-pill${rsi?.ok ? " is-active" : ""}`}>
          RSI 演进 · {rsiStatus?.active_skills ?? 0} 技能 / {rsiStatus?.cycles_run ?? 0} 轮
        </span>
      </div>

      {feedback ? (
        <p className={`edupi-autonomy-feedback${feedback.kind === "error" ? " is-error" : ""}`} role="status">
          {feedback.text}
        </p>
      ) : null}

      {!coreReady && !loading ? (
        <p className="edupi-autonomy-empty">Core 自主引擎暂未连接，请先在「诊断」中确认 EduPi Core 已就绪。</p>
      ) : (
        <>
          <div className="edupi-admin-tabs edupi-autonomy-tabs" role="group" aria-label="Core 自主模块">
            <button type="button" aria-pressed={tab === "core_v2"} onClick={() => setTab("core_v2")}>
              Core v2 内核与提前备好
            </button>
            <button type="button" aria-pressed={tab === "l5"} onClick={() => setTab("l5")}>
              L5 主动工作区
            </button>
            <button type="button" aria-pressed={tab === "web_intel"} onClick={() => setTab("web_intel")}>
              L4-W 教研情报
            </button>
            <button type="button" aria-pressed={tab === "rsi"} onClick={() => setTab("rsi")}>
              RSI 自主演进
            </button>
          </div>

          {tab === "core_v2" ? (
            <div className="edupi-autonomy-pane" role="tabpanel" aria-label="Core v2 内核与提前备好">
              <div className="edupi-autonomy-stats">
                <div>
                  <strong>{coreV2?.microkernel?.configured_extensions ?? 0}</strong>
                  <span>极简微内核扩展</span>
                </div>
                <div>
                  <strong>{coreV2?.microkernel?.tools?.length ?? 0}</strong>
                  <span>正交高杠杆工具</span>
                </div>
                <div>
                  <strong>
                    {!coreV2?.science_sandbox
                      ? (loading ? "检测中…" : "待配置")
                      : coreV2.science_sandbox.full_office_ready
                        ? "已就绪"
                        : coreV2.science_sandbox.available
                          ? "部分就绪"
                          : "待配置"}
                  </strong>
                  <span>本地精准算力环境</span>
                </div>
              </div>

              <div className="edupi-autonomy-subblock">
                <div className="edupi-autonomy-list__title">
                  <h3>本地精准算力沙箱（{coreV2?.core_commit?.slice(0, 8) || "9575dccd"}）</h3>
                  <div className="edupi-autonomy-list__actions">
                    {coreV2?.science_sandbox && !coreV2.science_sandbox.full_office_ready && coreV2.science_sandbox.python_bin_label !== "EDUPI_PYTHON_BIN" ? (
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void installCoreV2Sandbox()}
                      >
                        {busy === "core-v2-install-sandbox"
                          ? "安装中…"
                          : coreV2.science_sandbox.available
                            ? "补齐缺失依赖"
                            : "一键安装沙箱"}
                      </button>
                    ) : null}
                    <button type="button" disabled={Boolean(busy)} onClick={() => void probeCoreV2Sandbox()}>
                      {busy === "core-v2-probe" ? "检测中…" : "重新检测"}
                    </button>
                  </div>
                </div>
                <p>
                  {!coreV2?.science_sandbox
                    ? (loading ? "正在检测本地科学计算与 Office 成品依赖…" : "暂未读取到本地科学环境，可点击「重新检测」。")
                    : coreV2.science_sandbox.full_office_ready
                      ? `已连接 ${coreV2.science_sandbox.python_bin_label}，6 项科学计算与 Office 成品引擎全部就绪。`
                      : coreV2.science_sandbox.python_bin_label === "EDUPI_PYTHON_BIN"
                        ? `当前已通过 EDUPI_PYTHON_BIN 指定自定义环境，缺 ${coreV2.science_sandbox.missing_packages?.join("、") || "部分依赖"}；请在对应环境中安装，或取消该环境变量以改用内置沙箱。`
                        : coreV2.science_sandbox.available
                          ? `已连接 ${coreV2.science_sandbox.python_bin_label}，缺 ${coreV2.science_sandbox.missing_packages?.join("、") || "部分依赖"}，可点击「补齐缺失依赖」自动安装固定白名单包。`
                          : "未检测到完整本地科学环境，点击「一键安装沙箱」将自动在 ~/.edupi/science-venv 安装 6 项白名单依赖。"}
                </p>
                {coreV2?.science_sandbox?.packages ? (
                  <div className="edupi-autonomy-card__pills" aria-label="本地科学算法与文档依赖状态">
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.sympy ? " is-active" : ""}`}>
                      SymPy 验算 · {coreV2.science_sandbox.packages.sympy || "未装"}
                    </span>
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.ortools ? " is-active" : ""}`}>
                      OR-Tools 排座 · {coreV2.science_sandbox.packages.ortools ? "已就绪" : "未装"}
                    </span>
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.scipy ? " is-active" : ""}`}>
                      SciPy 统计 · {coreV2.science_sandbox.packages.scipy || "未装"}
                    </span>
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.docx ? " is-active" : ""}`}>
                      Word · {coreV2.science_sandbox.packages.docx || "未装"}
                    </span>
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.openpyxl ? " is-active" : ""}`}>
                      Excel · {coreV2.science_sandbox.packages.openpyxl || "未装"}
                    </span>
                    <span className={`edupi-autonomy-pill${coreV2.science_sandbox.packages.pptx ? " is-active" : ""}`}>
                      PPT · {coreV2.science_sandbox.packages.pptx || "未装"}
                    </span>
                  </div>
                ) : null}
              </div>

              {coreV2?.anticipatory ? (
                <div className="edupi-autonomy-subblock">
                  <div className="edupi-autonomy-list__title">
                    <h3>校历提前备好</h3>
                    <div className="edupi-autonomy-list__actions">
                      <button
                        type="button"
                        aria-expanded={showAnticipatoryHelp}
                        onClick={() => setShowAnticipatoryHelp((prev) => !prev)}
                      >
                        {showAnticipatoryHelp ? "收起说明" : "说明"}
                      </button>
                      <button
                        type="button"
                        aria-pressed={coreV2.anticipatory.prefs.enabled}
                        disabled={Boolean(busy)}
                        onClick={() =>
                          void updateCoreV2Anticipatory(
                            "core-v2-master",
                            { enabled: !coreV2.anticipatory?.prefs.enabled },
                            coreV2.anticipatory?.prefs.enabled ? "已暂停校历提前备好" : "已开启校历提前备好",
                          )
                        }
                      >
                        {coreV2.anticipatory.prefs.enabled ? "总开关：已开启" : "总开关：已暂停"}
                      </button>
                      {[2, 3, 5].map((cap) => (
                        <button
                          key={cap}
                          type="button"
                          aria-pressed={coreV2.anticipatory?.prefs.daily_max_runs === cap}
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void updateCoreV2Anticipatory(
                              `core-v2-cap-${cap}`,
                              { daily_max_runs: cap },
                              `每日自动备稿上限已设为 ${cap} 份`,
                            )
                          }
                        >
                          {cap} 份/天
                        </button>
                      ))}
                    </div>
                  </div>
                  <p>
                    今日配额 {coreV2.anticipatory.budget_state.runs_used}/{coreV2.anticipatory.budget_state.daily_max_runs} 份
                    {coreV2.workspace_scan?.connected
                      ? ` · 校历 ${coreV2.workspace_scan.calendar_count} 项 · 任务 ${coreV2.workspace_scan.task_count} 项`
                      : " · 未连接教育快照"}
                  </p>
                  {showAnticipatoryHelp ? (
                    <p>
                      按校历提前 1–7 天由 Core 后台生成并核验真实文件后才记为就绪，不自动外发；如需配置科学沙箱可在 Core 目录运行 npm run setup:science-venv。
                    </p>
                  ) : null}
                  <ul className="edupi-autonomy-list">
                    {coreV2.anticipatory.scenarios.map((sc) => (
                      <li key={sc.id}>
                        <div className="edupi-autonomy-list__main">
                          <div className="edupi-autonomy-list__title">
                            <strong>{sc.title}</strong>
                            <span className="edupi-autonomy-tag">提前 {sc.lead_days} 天</span>
                          </div>
                          {showAnticipatoryHelp ? <p>{sc.summary}</p> : null}
                        </div>
                        <div className="edupi-autonomy-list__actions">
                          <button
                            type="button"
                            disabled={Boolean(busy) || !coreV2.anticipatory?.prefs.enabled}
                            onClick={() =>
                              void updateCoreV2Anticipatory(
                                `core-v2-sc:${sc.id}`,
                                { scenario_switches: { [sc.id]: !sc.enabled } },
                                sc.enabled ? `已暂停「${sc.title}」提前备稿` : `已开启「${sc.title}」提前备稿`,
                              )
                            }
                          >
                            {sc.enabled ? "已开启" : "已暂停"}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {coreV2.anticipatory.scheduled.length > 0 ? (
                    <div className="edupi-autonomy-subblock">
                      <div className="edupi-autonomy-list__title">
                        <h3>窗口内待备好（{coreV2.anticipatory.scheduled.length} 项）</h3>
                        <button
                          type="button"
                          className="edupi-admin-primary"
                          disabled={Boolean(busy) || !coreV2.anticipatory.prefs.enabled}
                          onClick={() => void runCoreV2Prebuild()}
                        >
                          {busy === "core-v2-run-all" ? "派发中…" : "按配额加入生成队列"}
                        </button>
                      </div>
                      <ul className="edupi-autonomy-list">
                        {coreV2.anticipatory.scheduled.slice(0, 6).map((item) => (
                          <li key={item.event_key}>
                            <div className="edupi-autonomy-list__main">
                              <div className="edupi-autonomy-list__title">
                                <strong>{item.title}</strong>
                                <span className="edupi-autonomy-tag">{item.scenario_title}</span>
                                <small>截止 {item.due_date}（还有 {item.days_until} 天）</small>
                              </div>
                            </div>
                            <div className="edupi-autonomy-list__actions">
                              <button
                                type="button"
                                disabled={Boolean(busy) || !coreV2.anticipatory?.prefs.enabled}
                                onClick={() => void runCoreV2Prebuild(item.event_key)}
                              >
                                {busy === `core-v2-run:${item.event_key}` ? "派发中…" : "加入生成队列"}
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {(coreV2.anticipatory.pending_dispatches?.length ?? 0) > 0 ? (
                    <div className="edupi-autonomy-subblock">
                      <h3>正在后台生成中（{coreV2.anticipatory.pending_dispatches?.length ?? 0} 项）</h3>
                      <ul className="edupi-autonomy-list">
                        {(coreV2.anticipatory.pending_dispatches ?? []).slice(0, 6).map((pending) => (
                          <li key={pending.event_key}>
                            <div className="edupi-autonomy-list__main">
                              <div className="edupi-autonomy-list__title">
                                <strong>{pending.title}</strong>
                                <span className="edupi-autonomy-tag">
                                  {pending.status === "running" ? "生成中" : "已入队"}
                                </span>
                              </div>
                              <p>
                                {pending.job_id
                                  ? `Core 后台任务 ${pending.job_id} · 完成后将自动核验真实文件`
                                  : `Core 备课任务 ${pending.task_id || ""} · 等待真实产物核验`}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {(coreV2.anticipatory.deliveries?.length ?? 0) > 0 ? (
                    <div className="edupi-autonomy-subblock">
                      <h3>已核验成品（{coreV2.anticipatory.deliveries?.length ?? 0} 份）</h3>
                      <ul className="edupi-autonomy-list">
                        {(coreV2.anticipatory.deliveries ?? []).slice(0, 6).map((delivery) => (
                          <li key={delivery.event_key}>
                            <div className="edupi-autonomy-list__main">
                              <div className="edupi-autonomy-list__title">
                                <strong>{delivery.title}</strong>
                                <span className="edupi-autonomy-tag">
                                  {delivery.format.toUpperCase()} · {delivery.verified_readback ? "已核验" : "待校验"}
                                </span>
                              </div>
                              <p>
                                {`${delivery.relative_path}（${delivery.size_bytes} B · 已登记产物库）`}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "l5" ? (
            <div className="edupi-autonomy-pane" role="tabpanel" aria-label="L5 主动工作区">
              <div className="edupi-autonomy-stats">
                <div><strong>{l5?.metrics?.workspace_size ?? 0}</strong><span>活跃关注</span></div>
                <div><strong>{l5?.metrics?.pending_predictions ?? 0}</strong><span>待验证预测</span></div>
                <div><strong>{l5?.metrics?.suppressed_topics ?? 0}</strong><span>已静默降噪主题</span></div>
              </div>
              <form
                className="edupi-autonomy-inline-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void runL5Cycle();
                }}
              >
                <input
                  type="text"
                  value={l5SignalInput}
                  onChange={(event) => setL5SignalInput(event.target.value)}
                  placeholder="可选：输入一个教学关注点纳入本轮感知（留空则仅聚合已有信号）"
                  aria-label="教学关注点"
                />
                <button type="submit" className="edupi-admin-primary" disabled={Boolean(busy)}>
                  {busy === "l5-cycle" ? "感知中…" : "运行一轮感知"}
                </button>
              </form>
              {workspaceItems.length === 0 ? (
                <p className="edupi-autonomy-empty">当前没有需要介入的主动建议；点击「运行一轮感知」可即时评估。</p>
              ) : (
                <ul className="edupi-autonomy-list">
                  {workspaceItems.map((item) => (
                    <li key={item.workspace_item_id}>
                      <div className="edupi-autonomy-list__main">
                        <div className="edupi-autonomy-list__title">
                          <strong>{item.title}</strong>
                          <span className={`edupi-autonomy-tag is-${item.inhibition_gate}`}>
                            {GATE_LABELS[item.inhibition_gate] || item.inhibition_gate}
                          </span>
                          <small>显著度 {pct(item.salience)}</small>
                        </div>
                        {item.summary ? <p>{item.summary}</p> : null}
                      </div>
                      <div className="edupi-autonomy-list__actions">
                        <button type="button" disabled={Boolean(busy)} onClick={() => void submitL5Feedback(item, "accept")}>采纳</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void submitL5Feedback(item, "hold")}>暂缓</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void submitL5Feedback(item, "reject")}>拒绝</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === "web_intel" ? (
            <div className="edupi-autonomy-pane" role="tabpanel" aria-label="L4-W 教研情报">
              <form
                className="edupi-autonomy-inline-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void runWebIntelCollect();
                }}
              >
                <input
                  type="text"
                  value={topicInput}
                  onChange={(event) => setTopicInput(event.target.value)}
                  placeholder="输入教研主题（例如：初中数学二次函数 新课标）"
                  aria-label="教研情报主题"
                />
                <button type="submit" className="edupi-admin-primary" disabled={Boolean(busy)}>
                  {busy === "wi-collect" ? "采集中…" : "采集教研情报"}
                </button>
              </form>
              {intelItems.length === 0 ? (
                <p className="edupi-autonomy-empty">暂无已采集的合规教研情报（遵守 HTTPS 与 robots.txt，不绕过反爬）。</p>
              ) : (
                <ul className="edupi-autonomy-list">
                  {intelItems.map((item) => (
                    <li key={item.item_id}>
                      <div className="edupi-autonomy-list__main">
                        <div className="edupi-autonomy-list__title">
                          <strong>{item.title}</strong>
                          <span className="edupi-autonomy-tag">{INTEL_STATUS_LABELS[item.status] || item.status}</span>
                          <small>{item.publisher || item.trust_tier}</small>
                        </div>
                        {item.excerpt ? <p>{item.excerpt.slice(0, 180)}</p> : null}
                      </div>
                      <div className="edupi-autonomy-list__actions">
                        <button type="button" disabled={Boolean(busy)} onClick={() => void reviewIntel(item.item_id, "accept")}>采纳</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void reviewIntel(item.item_id, "bookmark")}>收藏</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void reviewIntel(item.item_id, "dismiss")}>忽略</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void promoteIntel(item.item_id)}>晋升备课参考</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === "rsi" ? (
            <div className="edupi-autonomy-pane" role="tabpanel" aria-label="RSI 自主演进">
              <div className="edupi-autonomy-consent">
                <div className="edupi-autonomy-consent__top">
                  <div>
                    <strong>对话使用反馈本地蒸馏</strong>
                    <small>
                      {consent?.consented
                        ? `已开启（仅本地脱敏，已提取 ${rsi?.consent?.stats?.distilled_signal_count ?? 0} 条抽象偏好）`
                        : "默认关闭：零对话提取、零原文落盘，不影响任何教学功能"}
                    </small>
                  </div>
                  <div className="edupi-autonomy-list__actions">
                    {!consent?.consented ? (
                      <button
                        type="button"
                        className="edupi-admin-primary"
                        disabled={Boolean(busy)}
                        onClick={() => setShowConsentTerms((prev) => !prev)}
                      >
                        {showConsentTerms ? "收起协议" : "查看协议并开启"}
                      </button>
                    ) : (
                      <>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void updateConsent(false, false)}>
                          仅关闭开关
                        </button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void updateConsent(false, true)}>
                          关闭并清除衍生数据
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {showConsentTerms && !consent?.consented && notice ? (
                  <div className="edupi-autonomy-consent__terms">
                    <p><strong>{notice.title}</strong>（{notice.agreement_version}）</p>
                    <p>{notice.summary}</p>
                    <div className="edupi-autonomy-consent__cols">
                      <div>
                        <span>严格排除（绝不留存）</span>
                        <ul>{notice.strictly_excluded.map((item) => <li key={item}>{item}</li>)}</ul>
                      </div>
                      <div>
                        <span>您的控制权</span>
                        <ul>{notice.user_rights.map((item) => <li key={item}>{item}</li>)}</ul>
                      </div>
                    </div>
                    <div className="edupi-autonomy-list__actions">
                      <button
                        type="button"
                        className="edupi-admin-primary"
                        disabled={Boolean(busy)}
                        onClick={() => void updateConsent(true, false)}
                      >
                        {busy === "rsi-opt-in" ? "提交中…" : "我已阅读并开启本地蒸馏"}
                      </button>
                      <button type="button" onClick={() => setShowConsentTerms(false)}>暂不开启</button>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="edupi-autonomy-stats is-four">
                <div><strong>{pct(rsiStatus?.live_telemetry?.proactive_f1)}</strong><span>主动准确 F1</span></div>
                <div><strong>{pct(rsiStatus?.live_telemetry?.false_alarm_rate)}</strong><span>误报率 FAR</span></div>
                <div><strong>{rsiStatus?.active_skills ?? 0}</strong><span>活跃动态技能</span></div>
                <div><strong>{rsiStatus?.cycles_run ?? 0}</strong><span>已演进轮次</span></div>
              </div>

              <div className="edupi-autonomy-toolbar">
                <small>
                  L5 阈值 {rsiStatus?.l5_weights?.surface_salience_threshold ?? 0.72} · 爬虫冷却 {rsiStatus?.crawler_rules?.min_cooldown_ms ?? 1500}ms
                </small>
                <button type="button" className="edupi-admin-primary" disabled={Boolean(busy)} onClick={() => void runRsiCycle()}>
                  {busy === "rsi-cycle" ? "演进中…" : "基于实时遥测运行演进"}
                </button>
              </div>

              {skills.length > 0 ? (
                <div className="edupi-autonomy-subblock">
                  <h3>动态 Swarm Skills（{skills.length}）</h3>
                  <ul className="edupi-autonomy-list">
                    {skills.map((skill) => (
                      <li key={skill.skill_id}>
                        <div className="edupi-autonomy-list__main">
                          <div className="edupi-autonomy-list__title">
                            <strong>{formatSkillName(skill)}</strong>
                            <span className="edupi-autonomy-tag">{skill.status === "canary" ? "灰度" : "活跃"} · v{skill.revision}</span>
                            <small>综合分 {pct(skill.scores?.composite_score)}</small>
                          </div>
                          <p>{formatSkillSummary(skill.summary)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {candidates.length > 0 ? (
                <div className="edupi-autonomy-subblock">
                  <h3>近期演进候选（{candidates.length}）</h3>
                  <ul className="edupi-autonomy-list">
                    {candidates.slice(-6).reverse().map((cand) => (
                      <li key={cand.candidate_id}>
                        <div className="edupi-autonomy-list__main">
                          <div className="edupi-autonomy-list__title">
                            <strong>{SURFACE_LABELS[cand.surface] || cand.surface}</strong>
                            <span className="edupi-autonomy-tag">{CANDIDATE_STATUS_LABELS[cand.status] || cand.status}</span>
                          </div>
                          <p>{formatCandidateSummary(cand.summary)}</p>
                        </div>
                        <div className="edupi-autonomy-list__actions">
                          {cand.status === "approved_pending_promotion" ? (
                            <button type="button" disabled={Boolean(busy)} onClick={() => void handleCandidate(cand.candidate_id, "promote")}>批准晋升</button>
                          ) : null}
                          {cand.status === "promoted" ? (
                            <button type="button" disabled={Boolean(busy)} onClick={() => void handleCandidate(cand.candidate_id, "rollback")}>安全回滚</button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
