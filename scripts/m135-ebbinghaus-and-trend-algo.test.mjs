import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCorrectionLedgerAndReforgePlan,
  computeEbbinghausRetention,
} from "../supabase/functions/edupi-mobile-chat/remediation-ledger.ts";
import {
  buildPreClassOnStageBrief,
  computeClassLongitudinalTrends,
  computeTrendRegression,
} from "../supabase/functions/edupi-mobile-chat/class-trends-and-brief.ts";

test("M135: computeEbbinghausRetention prioritizes fragile low scores and relapsed errors over older high-score items", () => {
  const fragile3d = computeEbbinghausRetention({ daysPending: 3, scoreRate: 40, isRelapsed: false });
  const solid3d = computeEbbinghausRetention({ daysPending: 3, scoreRate: 70, isRelapsed: false });
  assert.ok(fragile3d.retention_pct < solid3d.retention_pct, "40% score should decay faster than 70%");
  assert.equal(fragile3d.due_for_reforge, true, "fragile 40% mistake should trigger early reforge at 3 days");

  const relapsed2d = computeEbbinghausRetention({ daysPending: 2, scoreRate: 62, isRelapsed: true });
  assert.equal(relapsed2d.urgency_tier, "critical", "relapsed mistake must escalate to critical");
  assert.ok(relapsed2d.stability_days < solid3d.stability_days);
});

test("M135: buildCorrectionLedgerAndReforgePlan detects relapses after prior clearance and ranks by urgency_score", () => {
  const nowMs = Date.parse("2026-12-20T10:00:00+08:00");
  const ledger = buildCorrectionLedgerAndReforgePlan({
    nowMs,
    className: "703班",
    fusedGraph: {
      class_filter: "703班",
      student_summaries: [
        { student_id: "s1", name: "甲同学", class_name: "703班", avg_score_rate: 60 },
        { student_id: "s2", name: "乙同学", class_name: "703班", avg_score_rate: 68 },
      ],
      knowledge_items: [
        {
          id: "k1",
          student_id: "s1",
          student_name: "甲同学",
          class_name: "703班",
          subject: "数学",
          topic: "去分母漏乘",
          mastery: "weak",
          score_rate: 52,
          summary: "再次漏乘常数项",
          date: "2026-12-18",
          source: "grade_import",
          source_label: "成绩表",
        },
        {
          id: "k2",
          student_id: "s2",
          student_name: "乙同学",
          class_name: "703班",
          subject: "数学",
          topic: "绝对值化简",
          mastery: "weak",
          score_rate: 66,
          summary: "符号判断慢",
          date: "2026-12-18",
          source: "grade_import",
          source_label: "成绩表",
        },
      ],
      relationship_edges: [],
      topic_summaries: [],
      coverage_radar: { total_students: 2, observed_14d_count: 2, blindspot_students: [] },
    },
    events: [
      {
        event_id: "ev-pass-1",
        kind: "learning",
        student_ids: ["s1"],
        student_labels: ["甲同学"],
        topic: "去分母漏乘",
        summary: "[订正过关] 甲同学去分母已订正过关",
        observed_on: "2026-12-10",
      },
    ],
  });

  assert.equal(ledger.pending_items.length, 2);
  assert.equal(ledger.pending_items[0].student_name, "甲同学");
  assert.equal(ledger.pending_items[0].is_relapsed, true);
  assert.equal(ledger.pending_items[0].urgency_tier, "critical");
  assert.ok(ledger.pending_items[0].urgency_score > ledger.pending_items[1].urgency_score);
  assert.equal(ledger.reforge_candidates[0].topic, "去分母漏乘");
  assert.equal(ledger.reforge_candidates[0].relapsed_count, 1);
});

test("M135: computeTrendRegression catches steady multi-exam slide and suppresses single-exam rebound noise", () => {
  const steadySlide = computeTrendRegression([
    { date: "2026-11-01", label: "测1", score_pct: 88, source: "trajectory" },
    { date: "2026-11-10", label: "测2", score_pct: 84, source: "trajectory" },
    { date: "2026-11-20", label: "测3", score_pct: 80, source: "trajectory" },
    { date: "2026-12-01", label: "测4", score_pct: 76, source: "trajectory" },
  ]);
  assert.equal(steadySlide.slope_per_exam, -4);
  assert.ok(steadySlide.confidence >= 85);

  const trends = computeClassLongitudinalTrends({
    nowMs: Date.parse("2026-12-20T10:00:00+08:00"),
    classFilter: "703班",
    zhixueSnapshots: [],
    students: [
      {
        student_id: "s-slide",
        name: "缓滑生",
        class_name: "703班",
        profile: {
          trajectory: [
            { date: "2026-11-01", label: "测1", score_rate: 88 },
            { date: "2026-11-10", label: "测2", score_rate: 84 },
            { date: "2026-11-20", label: "测3", score_rate: 80 },
            { date: "2026-12-18", label: "测4", score_rate: 76 },
          ],
        },
      },
      {
        student_id: "s-rebound",
        name: "反弹生",
        class_name: "703班",
        profile: {
          trajectory: [
            { date: "2026-11-01", label: "测1", score_rate: 88 },
            { date: "2026-11-10", label: "测2", score_rate: 86 },
            { date: "2026-11-20", label: "测3", score_rate: 62 },
            { date: "2026-12-18", label: "测4", score_rate: 87 },
          ],
        },
      },
    ],
  });

  assert.ok(trends.silent_slippers.some((s) => s.name === "缓滑生"), "steady slide must be detected");
  assert.equal(
    trends.silent_slippers.some((s) => s.name === "反弹生"),
    false,
    "student who already rebounded +25% back to 87% must NOT trigger false slipper alarm",
  );
});

test("M135: buildPreClassOnStageBrief rotates call-on candidates fairly across rotationOffsets & exposes call_on_pool", () => {
  const fusedGraph = {
    class_filter: "703班",
    student_summaries: [
      { student_id: "q1", name: "静一", class_name: "703班", avg_score_rate: 76 },
      { student_id: "q2", name: "静二", class_name: "703班", avg_score_rate: 75 },
      { student_id: "q3", name: "静三", class_name: "703班", avg_score_rate: 74 },
      { student_id: "p1", name: "优一", class_name: "703班", avg_score_rate: 94 },
      { student_id: "p2", name: "优二", class_name: "703班", avg_score_rate: 92 },
    ],
    topic_summaries: [{ topic: "一元一次方程", subject: "数学", avg_score_rate: 65, weak_students: ["静三"] }],
    knowledge_items: [],
    relationship_edges: [],
    coverage_radar: {
      total_students: 5,
      observed_14d_count: 2,
      blindspot_students: [
        { student_id: "q1", name: "静一", observation_count: 0, days_since_last_observation: null },
        { student_id: "q2", name: "静二", observation_count: 0, days_since_last_observation: null },
        { student_id: "q3", name: "静三", observation_count: 0, days_since_last_observation: null },
      ],
    },
  };
  const trends = {
    class_name: "703班",
    generated_at: "2026-12-20T00:00:00Z",
    tracked_students: 5,
    silent_slippers: [],
    rising_stars: [],
    stubborn_topics: [],
    summary_line: "",
  };
  const b0 = buildPreClassOnStageBrief({ fusedGraph, trends, timetableSlots: [], rotationOffset: 0 });
  const b1 = buildPreClassOnStageBrief({ fusedGraph, trends, timetableSlots: [], rotationOffset: 1 });
  const q0 = b0.call_on_suggestions.find((c) => c.role === "quiet_activate");
  const q1 = b1.call_on_suggestions.find((c) => c.role === "quiet_activate");
  assert.ok(q0 && q1 && q0.student_id !== q1.student_id, "adjacent rotation offsets must pick distinct quiet students");
  assert.ok(b0.call_on_pool && b0.call_on_pool.quiet.length === 3, "must expose call_on_pool for 0ms UI cycling");
});
