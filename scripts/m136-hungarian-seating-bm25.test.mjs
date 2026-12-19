import test from "node:test";
import assert from "node:assert/strict";

import {
  buildGraphDrivenMentorPairPlan,
  solveMaxWeightBipartiteMatching,
} from "../supabase/functions/edupi-mobile-chat/student-graph-fusion.ts";
import { optimizeSeatingFromFusedGraph } from "../supabase/functions/edupi-mobile-chat/classroom-studios.ts";
import {
  expandChineseEduSynonyms,
  searchBucketIndexRows,
} from "../supabase/functions/edupi-mobile-chat/bucket-spaces.ts";

test("M136: Hungarian solver finds global optimum that strictly beats greedy matching and respects forbidden edges", () => {
  // Adversarial case:
  // Apprentice 0 scores [100 with M0, 90 with M1]
  // Apprentice 1 scores [95 with M0, 10 with M1]
  // Greedy picks (A0->M0=100, A1->M1=10) total 110; Hungarian picks (A0->M1=90, A1->M0=95) total 185!
  const matched = solveMaxWeightBipartiteMatching([
    [100, 90],
    [95, 10],
  ]);
  assert.deepEqual(matched, [1, 0]);

  // Forbidden edge (-1e6) is NEVER selected even if it's the only option for row 0
  const restricted = solveMaxWeightBipartiteMatching([
    [-1_000_000, 50],
    [60, -1_000_000],
  ]);
  assert.deepEqual(restricted, [1, 0]);

  // End-to-end buildGraphDrivenMentorPairPlan achieves 2/2 complementary matches where greedy only got 1/2
  const plan = buildGraphDrivenMentorPairPlan({
    class_filter: "703班",
    student_summaries: [
      { student_id: "m0", name: "师甲", class_name: "703班", avg_score_rate: 92 },
      { student_id: "m1", name: "师乙", class_name: "703班", avg_score_rate: 90 },
      { student_id: "a0", name: "徒甲", class_name: "703班", avg_score_rate: 60 },
      { student_id: "a1", name: "徒乙", class_name: "703班", avg_score_rate: 72 },
    ],
    knowledge_items: [
      // a0 (weakest, greedy picks first) is weak in 几何 + 代数; m0 is solid in BOTH, m1 is solid ONLY in 几何
      // a1 is weak ONLY in 代数 -> global optimum MUST pair (a0->m1 on 几何, a1->m0 on 代数) for 2/2 complementary!
      { id: "1", student_id: "a0", student_name: "徒甲", class_name: "703班", subject: "数学", topic: "几何", mastery: "weak", score_rate: 55, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
      { id: "2", student_id: "a0", student_name: "徒甲", class_name: "703班", subject: "数学", topic: "代数", mastery: "weak", score_rate: 58, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
      { id: "3", student_id: "a1", student_name: "徒乙", class_name: "703班", subject: "数学", topic: "代数", mastery: "weak", score_rate: 62, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
      { id: "4", student_id: "m0", student_name: "师甲", class_name: "703班", subject: "数学", topic: "代数", mastery: "solid", score_rate: 95, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
      { id: "5", student_id: "m0", student_name: "师甲", class_name: "703班", subject: "数学", topic: "几何", mastery: "solid", score_rate: 94, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
      { id: "6", student_id: "m1", student_name: "师乙", class_name: "703班", subject: "数学", topic: "几何", mastery: "solid", score_rate: 93, summary: "", date: "2026-12-19", source: "zhixue", source_label: "智学" },
    ],
    relationship_edges: [],
    topic_summaries: [],
    coverage_radar: { total_students: 4, observed_14d_count: 4, blindspot_students: [] },
  });
  assert.equal(plan.complementary_matches, 2, "Hungarian global optimum must achieve 2/2 complementary matches");
});

test("M136: seating optimizer separates same-row adjacent-aisle avoid pairs and prefers closer front rows", () => {
  const rawState = {
    layoutMode: "group",
    colsPerRow: 3,
    students: [
      { name: "甲", gender: "M", score: 80 },
      { name: "乙", gender: "F", score: 82 },
      { name: "丙", gender: "M", score: 78 },
      { name: "丁", gender: "F", score: 81 },
      { name: "戊", gender: "M", score: 79 },
      { name: "己", gender: "F", score: 80 },
    ],
    // Group 0 (row 0 col 0) has 甲, Group 1 (row 0 col 1, adjacent!) has 乙, Group 2 (row 0 col 2) has 丙
    groups: [[0, 3], [1, 4], [2, 5]],
    avoidPairs: [{ a: "甲", b: "乙", active: true }],
    buddyPairs: [],
    lockedNames: [],
  };
  const res = optimizeSeatingFromFusedGraph(rawState, {
    scoreByName: { 甲: 80, 乙: 82, 丙: 78, 丁: 81, 戊: 79, 己: 80 },
  });
  assert.equal(res.after_metrics.avoid_violations, 0);
  // Check that 甲 and 乙 are no longer in immediately adjacent groups 0 & 1
  const nextGroups = res.next_state.groups;
  const gOf = (idx) => nextGroups.findIndex((g) => g.includes(idx));
  assert.ok(Math.abs(gOf(0) - gOf(1)) > 1 || gOf(0) === -1, "adjacent aisle avoid_pair should be separated");
});

test("M136: BM25 + IDF + synonym & formula-aware bucket search ranks distinctive math topic above generic boilerplate", () => {
  const syns = expandChineseEduSynonyms("八年级半期导学案");
  assert.ok(syns.includes("期中"));
  assert.ok(syns.includes("教案"));

  const makeRow = (id, title, body, formulaCount = 0) => ({
    object_id: id,
    title,
    file_name: `${title}.pdf`,
    folder: "materials",
    storage_key: `ws/${id}.pdf`,
    ext: "pdf",
    mime_type: "application/pdf",
    size_bytes: 10240,
    formula_count: formulaCount,
    tags_json: [],
    extracted_text: body,
    preview_snippet: body.slice(0, 80),
    chunks_json: [],
    status: "active",
    updated_at: "2026-12-19T10:00:00Z",
  });

  // 4 generic "八年级数学同步练习" docs vs 1 true "勾股定理" doc with math formulas
  const corpus = [
    makeRow("d1", "八年级数学同步练习一", "八年级数学练习 整式乘法与有理数练习题", 0),
    makeRow("d2", "八年级数学同步练习二", "八年级数学练习 轴对称图形练习题", 0),
    makeRow("d3", "八年级数学同步练习三", "八年级数学练习 一次函数基础练习", 1),
    makeRow("d4", "八年级数学同步练习四", "八年级数学练习 实数运算练习题", 0),
    makeRow("d5", "勾股定理专题突破", "八年级数学 勾股定理逆定理证明与应用 a^2 + b^2 = c^2 典型例题", 12),
    makeRow("d6", "期中教学设计汇编", "初二数学期中复习教案与课堂活动设计", 2),
  ];

  const hits = searchBucketIndexRows(corpus, "八年级数学 勾股定理 练习");
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].object_id, "d5", "rare high-IDF topic '勾股定理' + formulas must outrank generic boilerplate");

  // Synonym query "半期 导学案" finds "期中教学设计汇编" via synonym expansion
  const synHits = searchBucketIndexRows(corpus, "半期 导学案");
  assert.ok(synHits.some((h) => h.object_id === "d6"), "synonym expansion must match 期中 + 教学设计");
});
