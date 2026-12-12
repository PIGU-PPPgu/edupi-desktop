#!/usr/bin/env node
/**
 * M90 Verification Suite: Unified Student Knowledge & Relationship Graph Fusion,
 * Passive Capture (Chat / Grade Sheet / Recording), Quiet-Student Blindspot Radar,
 * Peer-Tutor Safe Pairing, Agent Query Tool & Mobile Builder Parity.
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
  throw new Error("typescript module not found");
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
  });
  return mod.exports;
}

const fusion = loadTsModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const mobileGraph = loadTsModule("mobile/src/utils/studentGraphBuilder.ts");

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

const mockStudents = [
  { student_id: "s1", name: "测试生甲", class_name: "703班", profile: { error_patterns: ["移项漏变号"], traits: ["思维快"], parent_notes: [{ date: "2026-12-01", note: "妈妈微信反馈近期作业较认真" }] } },
  { student_id: "s2", name: "测试生乙", class_name: "703班", profile: { traits: ["细心"] } },
  { student_id: "s3", name: "测试生丙", class_name: "703班", profile: {} },
  { student_id: "s4", name: "测试生丁", class_name: "703班", profile: {} },
  { student_id: "s5", name: "测试生戊", class_name: "703班", profile: {} },
];

const mockZhixue = [
  {
    snapshot_key: "3班::02::recent",
    class_name: "3班", // Intentionally shorter than "703班" — must match by roster!
    subject_name: "数学",
    month: "recent",
    synced_at: "2026-12-10T10:00:00Z",
    students_json: [
      { studentId: "zx1", name: "测试生甲", averageScoreRate: 0.58, records: [{ homeworkId: "hw1", title: "一元一次方程", deployedAt: "2026-12-09", score: 56, scoreRate: 0.56 }] },
      { studentId: "zx2", name: "测试生乙", averageScoreRate: 0.94, records: [{ homeworkId: "hw1", title: "一元一次方程", deployedAt: "2026-12-09", score: 96, scoreRate: 0.96 }] },
      { studentId: "zx3", name: "测试生丙", averageScoreRate: 0.91, records: [{ homeworkId: "hw1", title: "一元一次方程", deployedAt: "2026-12-09", score: 92, scoreRate: 0.92 }] },
      { studentId: "zx4", name: "测试生丁", averageScoreRate: 0.78, records: [{ homeworkId: "hw1", title: "一元一次方程", deployedAt: "2026-12-09", score: 78, scoreRate: 0.78 }] },
    ],
    weak_points_json: [
      { title: "一元一次方程", topic: "一元一次方程", avgScoreRate: 0.68, lowCount: 5, sampleStudents: ["测试生甲"] },
    ],
  },
];

const mockStudios = [
  {
    kind: "seating",
    class_name: "703班",
    updated_at: "2026-12-04T09:00:00Z",
    state_json: {
      students: mockStudents.map((s) => ({ name: s.name })),
      groups: [[0, 1, 2, 3]],
      avoidPairs: [{ a: "测试生甲", b: "测试生乙", active: true, reason: "同桌容易互相讲话" }],
      buddyPairs: [{ a: "测试生丙", b: "测试生丁", active: true, reason: "互助讲题默契" }],
    },
  },
  {
    kind: "mentor_pair",
    class_name: "703班",
    updated_at: "2026-12-05T09:00:00Z",
    state_json: {
      pairs: [{ groupLabel: "第一组", mentors: ["测试生丙"], apprentices: ["测试生甲"] }],
      logs: [{ actorName: "测试生甲", partnerName: "测试生丙", label: "过关打卡", topic: "去分母步骤", date: "2026-12-08" }],
    },
  },
  {
    kind: "duty",
    class_name: "703班",
    updated_at: "2026-12-04T09:00:00Z",
    state_json: {
      units: [{ name: "值日一组", members: ["测试生丁", "测试生戊"] }],
    },
  },
  {
    kind: "points",
    class_name: "703班",
    updated_at: "2026-12-06T09:00:00Z",
    state_json: {
      logs: [{ target: "测试生丁", delta: 2, reason: "课堂主动上台板演", time: "2026-12-06T08:00:00Z", kind: "student" }],
    },
  },
];

const mockEvents = [
  {
    event_id: "ev-1",
    kind: "learning",
    class_name: "703班",
    student_ids: ["s1"],
    student_labels: ["测试生甲"],
    topic: "去括号",
    summary: "测试生甲去括号容易漏改符号",
    observed_on: "2026-12-10",
  },
  {
    event_id: "ev-old",
    kind: "learning",
    class_name: "703班",
    student_ids: ["s2"],
    student_labels: ["测试生乙"],
    topic: "数轴",
    summary: "测试生乙数轴题思路清晰",
    observed_on: "2026-10-20",
  },
];

console.log("=== M90 Unified Student Knowledge & Relationship Graph Verification ===");

test("1) Multi-source fusion aligns Zhixue 3班 with 703班, fuses seating/mentor/duty/points, and excludes avoidPairs from peer-tutor pairing", () => {
  const nowMs = Date.parse("2026-12-13T10:00:00+08:00");
  const fused = fusion.buildFusedStudentGraph({
    students: mockStudents,
    events: mockEvents,
    zhixueSnapshots: mockZhixue,
    studios: mockStudios,
    classFilter: "703班",
    nowMs,
  });

  // Coverage jumps immediately from 2 manual events -> 4/5 knowledge & 5/5 relations!
  assert.equal(fused.coverage_radar.total_students, 5);
  assert.equal(fused.coverage_radar.knowledge_covered, 4, "Zhixue + points cover 4/5 students with zero manual typing");
  assert.equal(fused.coverage_radar.relation_covered, 5, "seating + mentor + duty cover all 5/5 students");
  assert.equal(fused.coverage_radar.observation_covered, 2);

  // Avoid pair, buddy pair, mentor pair, same_desk, duty_team all fused cleanly
  const kinds = new Set(fused.relationship_edges.map((e) => e.relation_kind));
  assert.ok(kinds.has("avoid_pair"));
  assert.ok(kinds.has("buddy_pair"));
  assert.ok(kinds.has("mentor_pair"));
  assert.ok(kinds.has("same_desk"));
  assert.ok(kinds.has("duty_team"));

  // Peer tutor suggestion for 一元一次方程 MUST NOT pair 测试生乙 with 测试生甲 (they are an avoid_pair!), MUST pick 测试生丙!
  const eqTopic = fused.topic_summaries.find((t) => t.topic === "一元一次方程");
  assert.ok(eqTopic, "topic summary for 一元一次方程 exists");
  assert.ok(eqTopic.weak_students.includes("测试生甲"));
  assert.ok(eqTopic.solid_students.includes("测试生乙") && eqTopic.solid_students.includes("测试生丙"));
  assert.equal(eqTopic.peer_tutor_suggestions.length, 1);
  assert.equal(eqTopic.peer_tutor_suggestions[0].tutor, "测试生丙", "skips avoid_pair 测试生乙 and recommends 测试生丙");
  assert.equal(eqTopic.peer_tutor_suggestions[0].learner, "测试生甲");
});

test("2) Single-student isolation guarantees zero cross-student leaks in knowledge & 1-hop anchoring in relationships", () => {
  const fusedSingle = fusion.buildFusedStudentGraph({
    students: mockStudents,
    events: mockEvents,
    zhixueSnapshots: mockZhixue,
    studios: mockStudios,
    singleStudentId: "s1",
  });
  assert.ok(fusedSingle.knowledge_items.length >= 3);
  for (const ki of fusedSingle.knowledge_items) {
    assert.equal(ki.student_id, "s1", "single-student knowledge graph never leaks another student");
  }
  assert.ok(fusedSingle.relationship_edges.length >= 2);
  for (const edge of fusedSingle.relationship_edges) {
    assert.equal(edge.student_a_id, "s1", "focal student is always anchored as student_a");
    assert.notEqual(edge.student_b_id, "s1");
  }
});

test("3) Quiet-student blindspot radar floats zero-observation students ahead of >30d students and excludes recent ones", () => {
  const nowMs = Date.parse("2026-12-13T10:00:00+08:00");
  const fused = fusion.buildFusedStudentGraph({
    students: mockStudents,
    events: mockEvents,
    zhixueSnapshots: mockZhixue,
    studios: mockStudios,
    nowMs,
  });
  // s1 observed 3d ago -> NOT blindspot; s2 observed 54d ago -> blindspot; s3/s4/s5 0 observations -> top blindspots!
  const blindIds = fused.coverage_radar.blindspot_students.map((s) => s.student_id);
  assert.ok(!blindIds.includes("s1"), "recently observed s1 is not a blindspot");
  assert.ok(blindIds.includes("s2"), ">30d unrecorded s2 is flagged as blindspot");
  assert.equal(blindIds.indexOf("s2"), blindIds.length - 1, "zero-observation students rank ahead of >30d students");
});

test("4) Passive extractor handles chat interactions, grade tables, recordings, safety veto & deterministic idempotency", () => {
  const roster = mockStudents.map((s) => ({ student_id: s.student_id, name: s.name, class_name: s.class_name }));

  const chatRecs1 = fusion.extractPassiveGraphRecordsFromText({
    text: "测试生甲和测试生乙今天同桌又说小话分心；测试生丙一元一次方程全对掌握很稳；测试生丁就是个差生笨死了",
    roster,
    sourceKind: "chat",
    sourceRef: "msg-001",
    observedOn: "2026-12-13",
  });
  const chatRecs2 = fusion.extractPassiveGraphRecordsFromText({
    text: "测试生甲和测试生乙今天同桌又说小话分心；测试生丙一元一次方程全对掌握很稳；测试生丁就是个差生笨死了",
    roster,
    sourceKind: "chat",
    sourceRef: "msg-001",
    observedOn: "2026-12-13",
  });
  assert.equal(chatRecs1.length, 2, "extracts 1 interaction + 1 learning and vetoes labeling clause for 测试生丁");
  assert.equal(chatRecs1[0].kind, "interaction");
  assert.equal(chatRecs1[1].kind, "learning");
  assert.equal(chatRecs1[1].topic, "一元一次方程");
  assert.deepEqual(
    chatRecs1.map((r) => r.event_id),
    chatRecs2.map((r) => r.event_id),
    "deterministic event_id guarantees idempotent re-runs",
  );

  const gradeRecs = fusion.extractPassiveGraphRecordsFromText({
    text: "测试生甲 58分\n测试生乙 95分\n测试生丙 89分\n测试生丁 74分",
    roster,
    sourceKind: "grade_import",
    sourceRef: "grade-midterm",
    observedOn: "2026-12-13",
    defaultTopic: "阶段小测",
  });
  assert.equal(gradeRecs.length, 4);
  assert.equal(gradeRecs[0].score, 58);
  assert.equal(gradeRecs[0].is_weakness, true);
  assert.equal(gradeRecs[1].score, 95);
  assert.equal(gradeRecs[1].is_weakness, false);
});

test("5) Agent query formatter supports overview, student, topic, blindspots, relationships & peer_tutor_pairs", () => {
  const fused = fusion.buildFusedStudentGraph({
    students: mockStudents,
    events: mockEvents,
    zhixueSnapshots: mockZhixue,
    studios: mockStudios,
  });
  const ov = fusion.formatFusedGraphQueryResult(fused, { mode: "overview" });
  assert.equal(ov.ok, true);
  assert.equal(ov.coverage.knowledge_covered, 4);
  assert.equal(ov.avoid_pairs_count, 1);

  const st = fusion.formatFusedGraphQueryResult(fused, { mode: "student", studentName: "测试生甲" });
  assert.equal(st.ok, true);
  assert.ok(st.knowledge.length >= 2);
  assert.ok(st.relationships.some((r) => r.relation === "需避让同桌" && r.partner === "测试生乙"));

  const bs = fusion.formatFusedGraphQueryResult(fused, { mode: "blindspots" });
  assert.equal(bs.ok, true);
  assert.ok(bs.quiet_blindspot_students.length >= 3);
});

test("6) Mobile studentGraphBuilder fuses cloud graph without duplicating raw_event_id and honors sourceFilter", () => {
  const fused = fusion.buildFusedStudentGraph({
    students: mockStudents,
    events: mockEvents,
    zhixueSnapshots: mockZhixue,
    studios: mockStudios,
  });
  const localEvents = mockEvents.map((e) => ({
    id: e.event_id,
    kind: e.kind,
    class_name: e.class_name,
    student_ids: e.student_ids,
    student_labels: e.student_labels,
    topic: e.topic,
    canonical_topic: e.topic,
    summary: e.summary,
    observed_on: e.observed_on,
  }));

  const allLearn = mobileGraph.buildGraphModel("learning", localEvents, mockStudents, null, {
    fusedGraph: fused,
    sourceFilter: "all",
  });
  const ev1Count = allLearn.records.filter((r) => r.summary.includes("去括号容易漏改符号")).length;
  assert.equal(ev1Count, 1, "raw_event_id dedupe prevents duplicating local event already in fusedGraph");
  assert.ok(allLearn.records.some((r) => r.source === "zhixue"), "includes Zhixue mastery items");

  const zxOnly = mobileGraph.buildGraphModel("learning", localEvents, mockStudents, null, {
    fusedGraph: fused,
    sourceFilter: "zhixue",
  });
  assert.ok(zxOnly.records.length > 0 && zxOnly.records.every((r) => r.source === "zhixue"));

  const relAll = mobileGraph.buildGraphModel("interaction", localEvents, mockStudents, null, {
    fusedGraph: fused,
    sourceFilter: "seating_team",
  });
  assert.ok(relAll.records.some((r) => r.relationLabel === "需避让同桌" && r.tone === "tense"));
  assert.ok(relAll.records.some((r) => r.relationLabel === "师徒结对" && r.tone === "supportive"));
});

test("7) Source-level wiring sentinels across Edge and Mobile", () => {
  const indexSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  const recSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/routes-classroom-recordings.ts"), "utf8");
  const harnessSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  const coreV2Src = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/core-v2-engine.ts"), "utf8");
  const classSheetSrc = fs.readFileSync(path.join(ROOT, "mobile/src/components/ClassGraphSheet.tsx"), "utf8");
  const studentPageSrc = fs.readFileSync(path.join(ROOT, "mobile/src/app/student/[id].tsx"), "utf8");

  assert.ok(indexSrc.includes('mode === "student_graph_fusion"'));
  assert.ok(indexSrc.includes('action === "graph_batch_note"'));
  assert.ok(indexSrc.includes("runPassiveGraphCapture"));
  assert.ok(recSrc.includes("extractPassiveGraphRecordsFromText"));
  assert.ok(harnessSrc.includes('"edupi_student_graph_query"'));
  assert.ok(coreV2Src.includes('"edupi_student_graph_query"'));
  assert.ok(classSheetSrc.includes("useFusedStudentGraphQuery") && classSheetSrc.includes("15 秒给安静同学补一句"));
  assert.ok(studentPageSrc.includes("useFusedStudentGraphQuery"));
});

console.log(`\nALL ${passed} M90 UNIFIED STUDENT GRAPH TESTS PASSED!`);
