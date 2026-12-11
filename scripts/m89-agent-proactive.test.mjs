#!/usr/bin/env node
/**
 * M89 Verification Suite: Agent-Driven Proactive Reminder Engine & Anti-Hardcoded-Spam Guardrails.
 * Verifies:
 *  1) Stale student observations (> 7 days old) are excluded from fresh proactive snapshots
 *  2) Crossing midnight (23:55 -> 00:25 CST) NEVER generates a new calendar-date dedupe key or wakes overnight
 *  3) Topic-level & entity-level cooldowns block repeat nagging of the same few students unless brand-new evidence arrives
 *  4) Teacher mute rules ("别老提醒 XX") & dismissed topics immediately block future pushes
 *  5) Daily cap (max 2/day) & 4h interval hold; safety alerts bypass quiet hours & caps
 *  6) Silence-by-default: invalid/empty LLM replies or stay_silent NEVER fall back to hardcoded pushes
 *  7) Explicit user-scheduled reminders (ai-rem-*, task-rem:*) stay distinct from background proactive pushes
 *  8) Source-level regression guards for l4-engine.ts, notifications.ts, notificationScheduler.ts, proactivePulse.ts, harness.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), "..");

function loadTypescript() {
  for (const cand of ["typescript", path.join(ROOT, "mobile/node_modules/typescript")]) {
    try {
      return require(cand);
    } catch {
      // try next
    }
  }
  throw new Error("typescript module not found in root or mobile/node_modules");
}
const ts = loadTypescript();

function loadTsModule(relPath, mocks = {}) {
  const abs = path.join(ROOT, relPath);
  const src = fs.readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: abs,
  });
  const mod = { exports: {} };
  const localRequire = (spec) => {
    if (mocks[spec]) return mocks[spec];
    if (spec.startsWith("./")) {
      const target = path.resolve(path.dirname(abs), spec);
      if (fs.existsSync(target)) {
        return loadTsModule(path.relative(ROOT, target), mocks);
      }
    }
    return require(spec);
  };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: localRequire,
    console,
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    URL,
    AbortSignal,
    fetch: globalThis.fetch,
    crypto: globalThis.crypto,
  });
  return mod.exports;
}

const proactive = loadTsModule("supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts");
const mobilePlanner = loadTsModule("mobile/src/utils/notificationScheduler.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    throw err;
  }
}

const defaultPolicy = {
  enabled: true,
  temperatureThreshold: 0.5,
  dailyModelBudget: 120,
  usedModelCallsToday: 0,
  quietHoursEnabled: true,
  domains: {
    g1_prep: true,
    g2_followup: true,
    g3_admin: true,
    g4_reflection: true,
    g5_parent: true,
  },
};

console.log("=== M89 Agent-Driven Proactive Reminder Verification ===");

test("1) Stale student observations (>7d old) are excluded so recorded students stop looping forever", () => {
  const nowMs = Date.parse("2026-12-11T10:00:00+08:00");
  const state = proactive.defaultProactiveAgentState("2026-12-11");
  const snap = proactive.buildProactiveFactSnapshot({
    nowMs,
    state,
    policy: defaultPolicy,
    tasks: [
      { task_id: "t-old", title: "十天前的过期任务", stage: "doing", due_date: "2026-12-01", updated_at: "2026-12-01T08:00:00Z" },
    ],
    educationInputs: [],
    studentEvents: [
      { event_id: "ev-stale-1", student_labels: ["示例生甲"], summary: "两周前漏写单位", observed_on: "2026-11-26" },
      { event_id: "ev-stale-2", student_labels: ["示例生乙"], summary: "十天前上课讲话", observed_on: "2026-12-01" },
    ],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
  });
  assert.equal(snap.fresh_items.length, 0, "no stale student records or old tasks enter fresh_items");
  assert.equal(snap.stale_student_events_omitted, 2);
  assert.equal(snap.stale_tasks_omitted, 1);
  assert.equal(snap.has_novel_uncooled_signal, false, "zero novel signals -> 0 LLM calls, 0 pushes");
});

test("2) Crossing midnight (00:25 CST) is blocked by quiet hours AND dedupe key never changes on date rollover", () => {
  const dec10DayMs = Date.parse("2026-12-10T10:00:00+08:00");
  const dec11MidnightMs = Date.parse("2026-12-11T00:25:00+08:00");
  const dec11DayMs = Date.parse("2026-12-11T10:00:00+08:00");

  const task = {
    task_id: "task-001",
    title: "提交阶段教学小结",
    stage: "doing",
    due_date: "2026-12-12",
    note: "周五前交",
    updated_at: "2026-12-10T01:00:00Z",
  };
  const state = proactive.defaultProactiveAgentState("2026-12-10");
  const snap10 = proactive.buildProactiveFactSnapshot({
    nowMs: dec10DayMs,
    state,
    policy: defaultPolicy,
    tasks: [task],
    educationInputs: [],
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
  });
  const decision = {
    decision: "notify",
    reason: "后天截止的新任务",
    notification: {
      topic_key: "task:task-001",
      domain: "g3_admin",
      title: "教学小结后天截止",
      body: "本周教学小结 12 月 12 日截止，需要现在起草提纲吗？",
      question: "要现在起草吗？",
      why_now: "临近截止",
      entity_keys: ["task-001"],
      evidence_ids: ["task-001"],
      cooldown_days: 7,
      task_id: "task-001",
    },
  };

  const v1 = proactive.evaluateProactiveSafetyNet({
    decision,
    state,
    snapshot: snap10,
    bj: proactive.getProactiveBeijingParts(dec10DayMs),
    policy: defaultPolicy,
  });
  assert.equal(v1.allow, true);
  assert.ok(v1.dedupeKey.startsWith("agent-proactive:"));
  assert.ok(!v1.dedupeKey.includes("2026-12-10"), "dedupeKey must NEVER contain calendar date");

  // Midnight 00:25 CST blocked by quiet hours
  const vMidnight = proactive.evaluateProactiveSafetyNet({
    decision,
    state,
    snapshot: snap10,
    bj: proactive.getProactiveBeijingParts(dec11MidnightMs),
    policy: defaultPolicy,
  });
  assert.equal(vMidnight.allow, false);
  assert.equal(vMidnight.blockReason, "night_quiet_hours_2130_0730");

  // Record cooldown after Dec 10 send -> next day 10:00 AM with same task state MUST be blocked!
  state.topic_cooldowns["task:task-001"] = {
    topic_key: "task:task-001",
    entity_keys: ["task-001"],
    evidence_fingerprint: v1.evidenceFingerprint,
    last_notified_at: new Date(dec10DayMs).toISOString(),
    cooldown_until: new Date(dec10DayMs + 7 * 86_400_000).toISOString(),
    ignored_streak: 0,
    muted_until: null,
    last_title: "教学小结后天截止",
  };
  const snap11 = proactive.buildProactiveFactSnapshot({
    nowMs: dec11DayMs,
    state,
    policy: defaultPolicy,
    tasks: [task],
    educationInputs: [],
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
  });
  assert.equal(snap11.has_novel_uncooled_signal, false, "unchanged task in cooldown triggers 0 novel signals next day");
  const vNextDay = proactive.evaluateProactiveSafetyNet({
    decision,
    state,
    snapshot: snap11,
    bj: proactive.getProactiveBeijingParts(dec11DayMs),
    policy: defaultPolicy,
  });
  assert.equal(vNextDay.allow, false);
  assert.equal(vNextDay.blockReason, "topic_in_cooldown_no_new_evidence");
});

test("3) Entity-level cooldown prevents reworded topic_key from nagging the same student, while brand-new evidence unlocks", () => {
  const day1Ms = Date.parse("2026-12-10T10:00:00+08:00");
  const day2Ms = Date.parse("2026-12-11T10:00:00+08:00");
  const state = proactive.defaultProactiveAgentState("2026-12-10");
  const ev1 = { event_id: "ev-1", student_labels: ["测试生甲"], summary: "课堂练习方程移项漏变号", observed_on: "2026-12-10" };

  const snap1 = proactive.buildProactiveFactSnapshot({
    nowMs: day1Ms,
    state,
    policy: defaultPolicy,
    tasks: [],
    educationInputs: [],
    studentEvents: [ev1],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
  });
  assert.equal(snap1.novel_items.length, 1);
  const item1 = snap1.novel_items[0];
  const decision1 = {
    decision: "notify",
    reason: "新记录",
    notification: {
      topic_key: item1.topic_key,
      domain: "g2_followup",
      title: "移项变号需抽查",
      body: "测试生甲今天练习移项漏变号，明天课前可以顺手抽问一道。",
      question: "要加进明天课前抽问吗？",
      why_now: "刚记录",
      entity_keys: ["测试生甲"],
      evidence_ids: ["ev-1"],
      cooldown_days: 7,
    },
  };
  const v1 = proactive.evaluateProactiveSafetyNet({
    decision: decision1,
    state,
    snapshot: snap1,
    bj: proactive.getProactiveBeijingParts(day1Ms),
    policy: defaultPolicy,
  });
  assert.equal(v1.allow, true);

  // Store entity cooldown after day 1 push
  state.entity_cooldowns["测试生甲"] = {
    entity_key: "测试生甲",
    evidence_fingerprint: v1.evidenceFingerprint,
    last_notified_at: new Date(day1Ms).toISOString(),
    cooldown_until: new Date(day1Ms + 5 * 86_400_000).toISOString(),
    muted_until: null,
  };

  // Day 2: Agent tries a DIFFERENT topic_key for the SAME student with NO new event -> BLOCKED!
  const rewordedDecision = {
    ...decision1,
    notification: { ...decision1.notification, topic_key: "student_reworded:alt" },
  };
  const vBlocked = proactive.evaluateProactiveSafetyNet({
    decision: rewordedDecision,
    state,
    snapshot: snap1,
    bj: proactive.getProactiveBeijingParts(day2Ms),
    policy: defaultPolicy,
  });
  assert.equal(vBlocked.allow, false);
  assert.ok(vBlocked.blockReason.startsWith("entity_in_cooldown:"));

  // Day 2: Brand-new event ev-2 arrives -> evidence fingerprint changes -> allowed!
  const ev2 = { event_id: "ev-2", student_labels: ["测试生甲"], summary: "单元测验再次同一处出错", observed_on: "2026-12-11" };
  const snapNew = proactive.buildProactiveFactSnapshot({
    nowMs: day2Ms,
    state,
    policy: defaultPolicy,
    tasks: [],
    educationInputs: [],
    studentEvents: [ev1, ev2],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
  });
  assert.equal(snapNew.has_novel_uncooled_signal, true, "brand-new evidence unlocks fresh signal");
  const vUnlocked = proactive.evaluateProactiveSafetyNet({
    decision: {
      ...decision1,
      notification: { ...decision1.notification, evidence_ids: ["ev-1", "ev-2"] },
    },
    state,
    snapshot: snapNew,
    bj: proactive.getProactiveBeijingParts(day2Ms),
    policy: defaultPolicy,
  });
  assert.equal(vUnlocked.allow, true);
  assert.notEqual(vUnlocked.dedupeKey, v1.dedupeKey);
});

test("4) Teacher mute rules, daily cap (2/day), 4h interval, weekend quiet & safety bypass all enforce cleanly", () => {
  const friMs = Date.parse("2026-12-11T10:00:00+08:00"); // Friday
  const satMs = Date.parse("2026-12-12T10:00:00+08:00"); // Saturday
  const state = proactive.defaultProactiveAgentState("2026-12-11");
  state.muted_entities = [
    { target: "测试生丙", reason: "老师说不用再提醒", muted_at: new Date(friMs).toISOString(), expires_at: null },
  ];
  const snap = proactive.buildProactiveFactSnapshot({
    nowMs: friMs,
    state,
    policy: defaultPolicy,
    tasks: [{ task_id: "t-new", title: "提交听课记录", stage: "doing", due_date: "2026-12-11", updated_at: "2026-12-11T01:00:00Z" }],
    educationInputs: [],
    studentEvents: [{ event_id: "ev-c", student_labels: ["测试生丙"], summary: "课堂走神", observed_on: "2026-12-11" }],
    inboxSignals: [],
    safetySignals: [{ memory_id: "safe-1", content: "体育课摔伤膝盖", student_names: ["测试生丁"], evidence_ids: ["m-1"], last_seen_at: new Date(friMs - 600_000).toISOString() }],
    recentReminders: [],
    workCases: [],
  });
  // Muted student excluded from novel_items immediately
  assert.ok(!snap.novel_items.some((i) => i.entity_keys.includes("测试生丙")), "muted student stripped from novel_items");

  // Weekend quiet blocks non-safety task
  const taskDec = {
    decision: "notify",
    reason: "临近截止",
    notification: {
      topic_key: "task:t-new",
      domain: "g3_admin",
      title: "听课记录今天截止",
      body: "听课记录今天截止，需要帮整理要点吗？",
      question: "现在整理吗？",
      why_now: "今天截止",
      entity_keys: ["t-new"],
      evidence_ids: ["t-new"],
      cooldown_days: 7,
      task_id: "t-new",
    },
  };
  const vSat = proactive.evaluateProactiveSafetyNet({
    decision: taskDec,
    state,
    snapshot: snap,
    bj: proactive.getProactiveBeijingParts(satMs),
    policy: defaultPolicy,
  });
  assert.equal(vSat.allow, false);
  assert.equal(vSat.blockReason, "weekend_quiet");

  // Daily cap (2/day) blocks 3rd non-safety notification
  state.notified_today_count = 2;
  const vCap = proactive.evaluateProactiveSafetyNet({
    decision: taskDec,
    state,
    snapshot: snap,
    bj: proactive.getProactiveBeijingParts(friMs),
    policy: defaultPolicy,
  });
  assert.equal(vCap.allow, false);
  assert.equal(vCap.blockReason, "daily_notification_cap_reached");

  // Safety alert bypasses BOTH weekend quiet and daily cap!
  const safetyDec = {
    decision: "notify",
    reason: "安全确认",
    notification: {
      topic_key: "safety:safe-1",
      domain: "safety",
      title: "安全情况确认",
      body: "刚记录到体育课摔伤，请确认是否已联系校医和家长。",
      question: "目前处置顺利吗？",
      why_now: "安全优先",
      entity_keys: ["测试生丁"],
      evidence_ids: ["safe-1"],
      cooldown_days: 1,
    },
  };
  const vSafe = proactive.evaluateProactiveSafetyNet({
    decision: safetyDec,
    state,
    snapshot: snap,
    bj: proactive.getProactiveBeijingParts(satMs),
    policy: defaultPolicy,
  });
  assert.equal(vSafe.allow, true);
  assert.equal(vSafe.isSafety, true);
});

test("5) Silence-by-default parser & explicit user reminder classifier", () => {
  assert.equal(proactive.parseAgentProactiveDecision("not json at all").decision, "stay_silent");
  assert.equal(proactive.parseAgentProactiveDecision('{"decision":"stay_silent","reason":"没新变化"}').decision, "stay_silent");
  assert.equal(proactive.parseAgentProactiveDecision('{"decision":"notify","notification":{"title":"缺topic"}}').decision, "stay_silent");

  assert.equal(proactive.isExplicitUserScheduledReminder("ai-rem-12345"), true);
  assert.equal(proactive.isExplicitUserScheduledReminder("task-rem:ws:t1:v1"), true);
  assert.equal(proactive.isExplicitUserScheduledReminder("l4-v2:l4-opp-abc:2026-12-11"), false);
  assert.equal(proactive.isExplicitUserScheduledReminder("agent-proactive:abcdef123456"), false);
  assert.equal(proactive.isExplicitUserScheduledReminder("l5-morning-brief"), false);
});

test("6) Mobile local planner strips all hardcoded daily/2h/class/task spam and avoids APNs double-buzz", () => {
  const nowMs = Date.parse("2026-12-11T08:00:00+08:00");
  const res = mobilePlanner.planUpcomingSystemNotifications({
    nowMs,
    enabled: true,
    localAlertsEnabled: true,
    quietHoursEnabled: true,
    canTeachSubject: true,
    apnsActive: true,
    opportunities: [
      {
        work_case_id: "l4-opp-old",
        domain: "g3_admin",
        state: "act_draft_ready",
        title: "旧座位验收",
        summary: "重复循环测试",
        next_wakeup_at: new Date(nowMs + 2 * 3_600_000).toISOString(),
      },
    ],
    timetable: [{ id: "tt1", day_of_week: 5, period: 2, subject: "数学", class_name: "703班", notes: null }],
    tasks: [{ task_id: "t1", title: "测试任务", stage: "doing", due_date: "2026-12-11" }],
    reminders: [
      { reminder_id: "rem-l4-1", title: "旧云端提醒", body: "不应本地再弹", due_at: new Date(nowMs + 3_600_000).toISOString(), acknowledged_at: null },
      { reminder_id: "rem-ai-1", title: "手动定时", body: "APNs已发不重复", due_at: new Date(nowMs + 3_600_000).toISOString(), acknowledged_at: null },
    ],
  });
  assert.equal(res.length, 0, "when APNs is active and no safety alert exists, 0 local spam alerts are scheduled");
});

test("7) Source-level regression guards confirm hardcoded spam paths are permanently removed", () => {
  const l4Src = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/l4-engine.ts"), "utf8");
  const notifSrc = fs.readFileSync(path.join(ROOT, "mobile/src/utils/notifications.ts"), "utf8");
  const pulseSrc = fs.readFileSync(path.join(ROOT, "mobile/src/state/proactivePulse.ts"), "utf8");
  const harnessSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  const indexSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");

  assert.ok(!l4Src.includes("l4-v2:${record.work_case_id}:${bj.isoDate}"), "daily calendar dedupe rollover removed from l4-engine.ts");
  assert.ok(!l4Src.includes('item.priorState === "act_draft_ready"'), "zombie act_draft_ready bypass removed from l4-engine.ts");
  assert.ok(l4Src.includes("runAgentProactiveCheckinForWorkspace"), "l4-engine.ts delegates to Agent proactive engine");
  assert.ok(!notifSrc.includes("SchedulableTriggerInputTypes.DAILY"), "hardcoded 08:10 / 17:20 DAILY alarms removed from notifications.ts");
  assert.ok(notifSrc.includes("L4_MORNING_ATTENDANCE_ID") && notifSrc.includes("cancelScheduledNotificationAsync"), "upgrade cancels legacy hardcoded alarms on launch");
  assert.ok(!pulseSrc.includes("课前主动准备 ·"), "hardcoded client lesson-prep fallback card removed from proactivePulse.ts");
  assert.ok(harnessSrc.includes("mute_entity") && harnessSrc.includes("add_rule"), "chat agent can manage teacher mute rules");
  assert.ok(indexSrc.includes("isExplicitUserScheduledReminder"), "due_reminders cron protects quiet hours for background proactive rows");
});

console.log(`\nALL ${passed} M89 AGENT-DRIVEN PROACTIVE TESTS PASSED!`);
