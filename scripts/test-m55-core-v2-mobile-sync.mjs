#!/usr/bin/env node
/**
 * EduPi M55 Verification Suite: Mobile + Cloud Core v2 (8e7bc170) Sync & Optimization.
 *
 * Verifies:
 *   1. Core v2 catalog & metadata contract (8e7bc170, 1 microkernel ext, 8 tools, 47 skills, 5 packages, 5 engines)
 *   2. Context Compiler denoising (>= 70% noise reduction on fast_chat, IDF full-guide 47-skill routing on domain turns)
 *   3. Pure-TS deterministic verifiers (BKT root-cause, exam budget, student reports privacy/hallucination/similarity, parent message)
 *   4. Dual-Speed GVR post-check & targeted repair prompt generation
 *   5. Calendar T-1..T-7 anticipatory planner (scenario switches, lead windows, daily budget circuit breaker, external_send=false)
 *   6. Mobile API & UI wiring + M48 zero-jargon / zero-hairline-1.5 / secret hygiene checks
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const EDGE = path.join(ROOT, "supabase/functions/edupi-mobile-chat");
const MOBILE = path.join(ROOT, "mobile/src");

const {
  PINNED_CORE_COMMIT,
  CORE_RUNTIME_EXTENSIONS_COUNT,
  CORE_V2_ARCHITECTURE,
  CORE_AUTONOMOUS_ENGINES,
  CORE_TEACHING_SKILLS,
  CORE_CAPABILITY_PACKAGES,
} = await import(path.join(EDGE, "core-catalog.ts"));

const {
  classifyMobileChatIntent,
  matchCoreSkillsIdf,
  compileWorkspaceContextSlices,
  runCloudBktDiagnosis,
  verifyCloudExamBudget,
  verifyCloudParentMessage,
  verifyCloudStudentReports,
  verifyCloudSeatingChart,
  solveCloudSeatingChart,
  verifyCloudBalancedGroups,
  solveCloudBalancedGroups,
  evaluateCloudGvrTurn,
  buildCloudGvrRepairPrompt,
  planCloudAnticipatoryDeliveries,
  normalizeCloudAnticipatoryPrefs,
} = await import(path.join(EDGE, "core-v2-engine.ts"));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log("Running M55 Core v2 Mobile & Cloud Sync Suite...");

await test("1. Core v2 catalog aligned to 8e7bc170 (1 ext, 8 tools, 47 skills, 5 packages, 5 engines)", () => {
  assert.equal(PINNED_CORE_COMMIT, "8e7bc17011e3a6748c4075ad310ad7b71fd8cc75");
  assert.equal(CORE_RUNTIME_EXTENSIONS_COUNT, 1);
  assert.equal(CORE_V2_ARCHITECTURE.configured_extensions, 1);
  assert.equal(CORE_V2_ARCHITECTURE.microkernel_tools.length, 8);
  assert.equal(CORE_V2_ARCHITECTURE.context_hooks, 1);
  assert.equal(CORE_V2_ARCHITECTURE.external_send, false);
  assert.equal(CORE_TEACHING_SKILLS.length, 47);
  assert.equal(CORE_CAPABILITY_PACKAGES.length, 5);
  assert.equal(CORE_AUTONOMOUS_ENGINES.length, 5);
  assert.ok(CORE_AUTONOMOUS_ENGINES.some((e) => e.id === "pedagogical_algorithms"));
  assert.ok(CORE_AUTONOMOUS_ENGINES.some((e) => e.id === "gvr_anticipatory_engine"));
  for (const e of CORE_AUTONOMOUS_ENGINES) {
    assert.equal(e.external_send, false);
    assert.equal(e.fact_write, false);
  }
});

await test("2. Context Compiler achieves >= 75% denoising on fast_chat & injects full IDF-matched skills on domain turns", () => {
  const sharedContext = {
    linkedTaskLine: null,
    studentCount: 48,
    classSummaryText: "七(3)班 48人",
    timetableLines: Array.from({ length: 10 }, (_, i) => `周${(i % 5) + 1} 第${(i % 4) + 1}节 数学 七(3)班 进度正常`),
    taskLines: Array.from({ length: 8 }, (_, i) => `[pending]准备第${i + 1}周导学案与分层巩固练习(id:t${i}) 截止2026-12-1${i}`),
    calendarLines: Array.from({ length: 8 }, (_, i) => `2026-12-0${i + 1} 校级教研与阶段测评节点${i}`),
    memoryLines: Array.from({ length: 8 }, (_, i) => `[teaching]老师习惯每份导学案附独立分页答案与易错提醒规则${i}`),
    eventLines: Array.from({ length: 6 }, (_, i) => `2026-12-01 林清禾: 课堂主动拆解一元二次方程应用题第${i}次`),
    attentionStudents: Array.from({ length: 8 }, (_, i) => `学生${i}(七3): 需重点关注几何证明与运算习惯`),
    workspaceSkills: Array.from({ length: 16 }, (_, i) => ({
      skill_id: `sk-${i}`,
      name: `技能${i}`,
      description: `用于完成特定学科教学、数据分析、文档排版和课堂互动支持的内置技能说明 ${i}`,
    })),
    activeHttpMcps: [{ name: "菁优网题库", toolCount: 6 }],
    coreSkills: CORE_TEACHING_SKILLS,
    toolPreset: "full",
  };

  const fast = compileWorkspaceContextSlices({ ...sharedContext, userText: "早安，小派！" });
  assert.equal(fast.classification.intent, "fast_chat");
  assert.equal(fast.classification.gvr_mode, "fast");
  assert.ok(
    fast.noise_reduction_ratio >= 0.75,
    `Expected >= 75% noise reduction on fast_chat, got ${fast.noise_reduction_ratio}`,
  );
  assert.equal(fast.matched_core_skills.length, 0);

  const reportTurn = compileWorkspaceContextSlices({
    ...sharedContext,
    userText: "帮我给八(2)班学生写期末综合素质评语，注意不要套话",
  });
  assert.equal(reportTurn.classification.intent, "student_report");
  assert.equal(reportTurn.classification.gvr_mode, "gvr_verified");
  assert.ok(reportTurn.lines.join("\n").includes("学生评语与报告核验底线"));

  const matchedComment = matchCoreSkillsIdf("帮我写八(2)班学生期末评语，注意差异化", CORE_TEACHING_SKILLS, 2);
  assert.ok(matchedComment.length >= 1, "IDF router must match student-comments skill");
  assert.equal(matchedComment[0].id, "03-student-comments");
  assert.ok(matchedComment[0].guide.length > 500, `Expected full untruncated guide (>500 chars), got ${matchedComment[0].guide.length}`);

  const matchedSeating = matchCoreSkillsIdf("帮我设计班级座位编排和学习小组分组方案", CORE_TEACHING_SKILLS, 2);
  assert.ok(matchedSeating.length >= 1, "IDF router must match seating/grouping skills");
  assert.ok(matchedSeating[0].guide.length > 500);
});

await test("3. Pure-TS deterministic engines: BKT root-cause, exam budget, parent & student report verifiers", () => {
  const bkt = runCloudBktDiagnosis({
    students: [{ id: "s1", name: "林清禾" }, { id: "s2", name: "陈屿舟" }],
    prerequisites: { "一元二次方程应用": ["因式分解"] },
    records: [
      { student_id: "s1", concept: "因式分解", correct: false },
      { student_id: "s1", concept: "因式分解", correct: false },
      { student_id: "s1", concept: "一元二次方程应用", correct: false },
      { student_id: "s2", concept: "因式分解", correct: true },
      { student_id: "s2", concept: "一元二次方程应用", correct: true },
    ],
  });
  assert.equal(bkt.ok, true);
  assert.equal(bkt.external_send, false);
  const s1 = bkt.student_profiles.find((p) => p.student_id === "s1");
  assert.ok(s1.root_cause_gaps.some((g) => g.blocking_prerequisites.includes("因式分解")));

  const badExam = verifyCloudExamBudget({
    target_total_score: 100,
    target_minutes: 45,
    questions: [
      { id: "Q1", score: 50, estimated_minutes: 25 },
      { id: "Q2", score: 40, estimated_minutes: 25 },
    ],
  });
  assert.equal(badExam.verified, false);
  assert.ok(badExam.issues.some((i) => i.code === "total_score_mismatch"));
  assert.ok(badExam.issues.some((i) => i.code === "lesson_time_budget_exceeded"));

  const badParent = verifyCloudParentMessage({
    message: "林清禾家长您好，孩子最近进步很快，比陈屿舟考得高，已自动发送给家长。",
    target_student_name: "林清禾",
    other_student_names: ["陈屿舟"],
    allowed_numbers: [86],
  });
  assert.equal(badParent.verified, false);
  assert.ok(badParent.issues.some((i) => i.code === "cross_student_privacy_leak"));
  assert.ok(badParent.issues.some((i) => i.code === "false_external_send_claim"));

  const badReports = verifyCloudStudentReports({
    ground_truth_students: [
      { id: "s1", name: "林清禾", baseline_score: 72, current_score: 86 },
      { id: "s2", name: "陈屿舟", baseline_score: 88, current_score: 91 },
      { id: "s3", name: "周明远", baseline_score: 65, current_score: 79 },
    ],
    reports: [
      {
        student_id: "s1",
        name: "林清禾",
        comment: "林清禾本学期表现优秀，数学考了99分，和陈屿舟一起进步很大，学习态度非常端正，希望下学期继续努力保持良好习惯取得更加优异成绩。",
      },
      {
        student_id: "s2",
        name: "陈屿舟",
        comment: "陈屿舟本学期表现优秀，实验操作非常认真，学习态度非常端正，希望下学期继续努力保持良好习惯取得更加优异成绩。",
      },
      {
        student_id: "s3",
        name: "周明远",
        comment: "周明远本学期表现优秀，作业完成非常认真，学习态度非常端正，希望下学期继续努力保持良好习惯取得更加优异成绩。",
      },
    ],
  });
  assert.equal(badReports.verified, false);
  assert.equal(badReports.metrics.cross_student_privacy_leaks, 1);
  assert.equal(badReports.metrics.numeric_hallucinations, 1);
  assert.ok(badReports.metrics.high_similarity_pairs >= 1);
});

await test("4. Dual-Speed GVR turn evaluator catches cross-student leak & boilerplate and builds repair prompt", () => {
  const fastEval = evaluateCloudGvrTurn({
    intent: "fast_chat",
    userText: "早安",
    draftText: "早安！今天第一节七(3)班数学。",
    rosterNames: ["林清禾", "陈屿舟"],
  });
  assert.equal(fastEval.checked, false);
  assert.equal(fastEval.verified, true);

  const leakyParent = evaluateCloudGvrTurn({
    intent: "parent_communication",
    userText: "帮我给林清禾家长写一条微信沟通草稿",
    draftText: "林清禾家长您好，孩子最近课堂发言积极，比同桌陈屿舟进步还要明显，继续加油！",
    rosterNames: ["林清禾", "陈屿舟"],
  });
  assert.equal(leakyParent.checked, true);
  assert.equal(leakyParent.verified, false);
  assert.ok(leakyParent.issues.some((i) => i.code === "cross_student_privacy_leak"));
  const repairPrompt = buildCloudGvrRepairPrompt(leakyParent);
  assert.ok(repairPrompt.includes("陈屿舟"));
});

await test("5. Calendar T-1..T-7 anticipatory planner enforces lead windows, switches & daily budget circuit breaker", () => {
  const prefs = normalizeCloudAnticipatoryPrefs({
    enabled: true,
    daily_max_runs: 2,
    daily_max_tokens: 8000,
    scenario_switches: { open_lesson_prep: false },
  });
  const plan = planCloudAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    prefs,
    events: [
      { id: "e1", title: "八(2)班期末学生发展报告与评语截止", due_date: "2026-12-08" },
      { id: "e2", title: "初二上学期家长会", due_date: "2026-12-05" },
      { id: "e3", title: "市级数学公开课", due_date: "2026-12-03" },
      { id: "e4", title: "12月月考质量分析", due_date: "2026-12-02" },
      { id: "e5", title: "下学期家长会", due_date: "2027-02-20" },
    ],
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.external_send, false);
  assert.equal(plan.scheduled.length, 2);
  assert.equal(plan.budget_deferred.length, 1);
  assert.ok(plan.skipped.some((s) => s.reason === "scenario_disabled"));
  assert.ok(plan.skipped.some((s) => s.reason === "outside_lead_window"));
});

await test("6. Edge & Mobile UI wiring + M48 zero-jargon / hairline / redline guards", () => {
  const idxSrc = fs.readFileSync(path.join(EDGE, "index.ts"), "utf8");
  assert.match(idxSrc, /compileWorkspaceContextSlices/);
  assert.match(idxSrc, /evaluateCloudGvrTurn/);
  assert.match(idxSrc, /mode === "core_v2_anticipatory"/);
  assert.match(idxSrc, /action === "core_v2_anticipatory_prefs"/);
  assert.match(idxSrc, /action === "core_v2_verify"/);
  assert.match(idxSrc, /kind === "seating_verify" \|\| kind === "seating_solve"/);
  assert.match(idxSrc, /kind === "groups_verify" \|\| kind === "groups_solve"/);

  const apiSrc = fs.readFileSync(path.join(MOBILE, "api/chat.ts"), "utf8");
  assert.match(apiSrc, /fetchCoreV2Anticipatory/);
  assert.match(apiSrc, /updateCoreV2AnticipatoryPrefs/);
  assert.match(apiSrc, /verifyCoreV2DraftApi/);

  const capSrc = fs.readFileSync(path.join(MOBILE, "components/CoreCapabilitiesSheet.tsx"), "utf8");
  const polSrc = fs.readFileSync(path.join(MOBILE, "components/ProactiveDeliveryPolicySheet.tsx"), "utf8");
  assert.match(capSrc, /8e7bc170/);
  assert.match(capSrc, /fetchCoreV2Anticipatory/);
  assert.match(capSrc, /校历提前备好/);
  assert.match(polSrc, /fetchCoreV2Anticipatory/);
  assert.match(polSrc, /updateCoreV2AnticipatoryPrefs/);
  assert.match(polSrc, /校历提前备好/);

  // Zero M48 hairline*1.5 or engineering jargon leaks in touched UI components
  for (const [label, src] of [["CoreCapabilitiesSheet", capSrc], ["ProactiveDeliveryPolicySheet", polSrc]]) {
    assert.ok(!src.includes("hairlineWidth * 1.5"), `${label} must not use hairlineWidth * 1.5`);
    assert.ok(!/OR-Tools|SymPy|BKT|GVR|T-7/.test(src), `${label} must keep teacher UI free of raw engineering jargon`);
  }
});

await test("7. Pure-TS deterministic seating CSP solver & verifier enforce front-row, 4-neighbor separation, and infeasibility detection", () => {
  const students = [
    { id: "s1", name: "林清禾", height_cm: 152, needs_front_row: true },
    { id: "s2", name: "陈屿舟", height_cm: 171 },
    { id: "s3", name: "周明远", height_cm: 165 },
    { id: "s4", name: "许知微", height_cm: 154, needs_front_row: true },
    { id: "s5", name: "苏墨涵", height_cm: 162 },
    { id: "s6", name: "陆景川", height_cm: 176 },
    { id: "s7", name: "沈星遥", height_cm: 158 },
    { id: "s8", name: "顾承泽", height_cm: 169 },
    { id: "s9", name: "温舒窈", height_cm: 160 },
  ];
  const forbiddenPairs = [["s1", "s4"], ["s2", "s6"], ["s3", "s8"], ["s5", "s9"]];
  const solved = solveCloudSeatingChart({
    rows: 3,
    cols: 3,
    students,
    forbidden_pairs: forbiddenPairs,
    front_row_max_index: 0,
  });
  assert.equal(solved.ok, true);
  assert.equal(solved.feasible, true);
  assert.equal(solved.verified, true);
  assert.equal(solved.hard_violation_count, 0);
  assert.equal(solved.assignments.length, 9);
  assert.equal(solved.external_send, false);

  // Confirm verifier catches injected violations (front-row + adjacent forbidden pair)
  const badCheck = verifyCloudSeatingChart({
    rows: 2,
    cols: 2,
    students: [
      { id: "a", name: "甲", needs_front_row: true },
      { id: "b", name: "乙" },
    ],
    assignments: [
      { student_id: "a", row: 1, col: 0 },
      { student_id: "b", row: 1, col: 1 },
    ],
    forbidden_pairs: [["a", "b"]],
    front_row_max_index: 0,
  });
  assert.equal(badCheck.verified, false);
  assert.ok(badCheck.violations.some((v) => v.code === "front_row_violation"));
  assert.ok(badCheck.violations.some((v) => v.code === "forbidden_adjacent_pair"));

  // Confirm front-row capacity overflow returns feasible: false cleanly
  const infeasible = solveCloudSeatingChart({
    rows: 2,
    cols: 2,
    students: [
      { id: "a", needs_front_row: true },
      { id: "b", needs_front_row: true },
      { id: "c", needs_front_row: true },
    ],
    front_row_max_index: 0,
  });
  assert.equal(infeasible.ok, true);
  assert.equal(infeasible.feasible, false);
  assert.equal(infeasible.reason, "front_row_capacity_exceeded");

  // Regression: explicit max_row and needs_front_row must intersect (stricter bound wins)
  const intersectedInfeasible = solveCloudSeatingChart({
    rows: 3,
    cols: 1,
    students: [
      { id: "a", needs_front_row: true, max_row: 2 },
      { id: "b", needs_front_row: true, max_row: 2 },
    ],
    front_row_max_index: 0,
  });
  assert.equal(intersectedInfeasible.feasible, false);
  assert.equal(intersectedInfeasible.reason, "front_row_capacity_exceeded");
  const intersectedVerify = verifyCloudSeatingChart({
    rows: 3,
    cols: 1,
    students: [{ id: "a", needs_front_row: true, max_row: 2 }],
    assignments: [{ student_id: "a", row: 1, col: 0 }],
    front_row_max_index: 0,
  });
  assert.equal(intersectedVerify.verified, false);
  assert.ok(intersectedVerify.violations.some((v) => v.code === "front_row_violation"));
});

await test("8. Pure-TS deterministic balanced groups solver & verifier achieve low score spread with 0 forbidden conflicts", () => {
  const students = [
    { id: "s1", name: "林清禾", score: 96 },
    { id: "s2", name: "陈屿舟", score: 94 },
    { id: "s3", name: "周明远", score: 91 },
    { id: "s4", name: "许知微", score: 87 },
    { id: "s5", name: "苏墨涵", score: 85 },
    { id: "s6", name: "陆景川", score: 82 },
    { id: "s7", name: "沈星遥", score: 78 },
    { id: "s8", name: "顾承泽", score: 76 },
    { id: "s9", name: "温舒窈", score: 73 },
    { id: "s10", name: "江临风", score: 70 },
    { id: "s11", name: "谢明昭", score: 66 },
    { id: "s12", name: "宋清晏", score: 62 },
  ];
  const solved = solveCloudBalancedGroups({
    students,
    group_count: 3,
    forbidden_pairs: [["s1", "s2"], ["s11", "s12"], ["s4", "s5"]],
  });
  assert.equal(solved.ok, true);
  assert.equal(solved.feasible, true);
  assert.equal(solved.verified, true);
  assert.equal(solved.groups.length, 3);
  assert.ok(solved.mean_score_spread <= 1.0, `Expected mean_score_spread <= 1.0, got ${solved.mean_score_spread}`);
  assert.equal(solved.external_send, false);

  // K3 mutually forbidden triangle cannot fit in 2 groups
  const impossible = solveCloudBalancedGroups({
    students: [{ id: "a", score: 90 }, { id: "b", score: 85 }, { id: "c", score: 80 }],
    group_count: 2,
    forbidden_pairs: [["a", "b"], ["b", "c"], ["a", "c"]],
  });
  assert.equal(impossible.ok, true);
  assert.equal(impossible.feasible, false);
  assert.equal(impossible.reason, "constraints_unsatisfiable");

  // Verifier catches forbidden pair in same group + size imbalance
  const badGroups = verifyCloudBalancedGroups({
    students: [{ id: "a", score: 90 }, { id: "b", score: 80 }, { id: "c", score: 70 }],
    groups: [{ group_index: 1, member_ids: ["a", "b", "c"] }, { group_index: 2, member_ids: [] }],
    forbidden_pairs: [["a", "b"]],
  });
  assert.equal(badGroups.verified, false);
  assert.ok(badGroups.violations.some((v) => v.code === "group_size_imbalance"));
  assert.ok(badGroups.violations.some((v) => v.code === "forbidden_pair_same_group"));

  // Regression: mixed explicit & omitted group_index must not collide group identity
  const mixedLabelGroups = verifyCloudBalancedGroups({
    students: [{ id: "a", score: 90 }, { id: "b", score: 80 }],
    groups: [{ group_index: 2, member_ids: ["a"] }, { member_ids: ["b"] }],
    forbidden_pairs: [["a", "b"]],
  });
  assert.equal(mixedLabelGroups.verified, true, `Mixed group labels falsely conflicted: ${JSON.stringify(mixedLabelGroups)}`);
});

console.log(JSON.stringify({ status: "passed", suite: "m55_core_v2_mobile_sync", passed, failed: 0, external_send: false }));
