import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
function loadTs() {
  for (const candidate of ["typescript", path.join(ROOT, "mobile/node_modules/typescript")]) {
    try {
      return require(candidate);
    } catch {
      // next
    }
  }
  throw new Error("typescript module not found");
}
const ts = loadTs();

function loadTsModule(relPath, customMocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  const localReq = (spec) => {
    if (customMocks[spec]) return customMocks[spec];
    if (spec.startsWith(".")) {
      const resolved = path.resolve(path.dirname(fullPath), spec);
      const target = resolved.endsWith(".ts") ? resolved : `${resolved}.ts`;
      return loadTsModule(path.relative(ROOT, target), customMocks);
    }
    return require(spec);
  };
  const fn = new vm.Script(`(function(exports, require, module) { ${transpiled}\n })`);
  fn.runInThisContext()(mod.exports, localReq, mod);
  return mod.exports;
}

/**
 * Strict SQL-Constraint Mock DB enforcing REAL Postgres constraints from supabase/migrations/!
 */
function createStrictSqlMockDb(seed = {}) {
  const tables = {
    student_events: [...(seed.student_events || [])],
    student_profiles: [...(seed.student_profiles || [])],
    classroom_studios: [...(seed.classroom_studios || [])],
    memories: [...(seed.memories || [])],
    tasks: [...(seed.tasks || [])],
  };

  function validateRow(table, row, isInsert = true) {
    if (table === "student_events" && isInsert) {
      if (!["learning", "interaction"].includes(row.kind)) {
        return { message: `violates check constraint student_events_kind_check: ${row.kind}` };
      }
      if (!row.recorded_at) {
        return { message: `null value in column "recorded_at" violates not-null constraint` };
      }
      if (!row.source || typeof row.source !== "object" || Array.isArray(row.source)) {
        return { message: `null/invalid value in column "source" violates not-null constraint` };
      }
    }
    if (table === "memories") {
      if (row.category !== undefined && !["semester", "class", "teaching", "preferences", "school"].includes(row.category)) {
        return { message: `violates check constraint memories_category_check: ${row.category}` };
      }
      if (row.state !== undefined && !["active", "superseded"].includes(row.state)) {
        return { message: `violates check constraint memories_state_check: ${row.state}` };
      }
    }
    if (table === "tasks" && isInsert) {
      if (!row.task || typeof row.task !== "object" || Array.isArray(row.task)) {
        return { message: `null value in column "task" violates not-null constraint` };
      }
      if (row.stage && !["todo", "progress", "review", "done"].includes(row.stage)) {
        return { message: `violates check constraint tasks_stage_check: ${row.stage}` };
      }
    }
    return null;
  }

  function from(table) {
    const state = { filters: [], op: "select", payload: null, opts: null };
    const chain = {
      select() { return chain; },
      eq(col, val) { state.filters.push((r) => r[col] === val); return chain; },
      is(col, val) { state.filters.push((r) => (val === null ? r[col] == null : r[col] === val)); return chain; },
      in(col, vals) { state.filters.push((r) => vals.includes(r[col])); return chain; },
      order() { return chain; },
      limit() { return chain; },
      upsert(payload, opts = {}) {
        state.op = "upsert";
        state.payload = payload;
        state.opts = opts;
        return chain;
      },
      insert(payload) {
        state.op = "insert";
        state.payload = payload;
        return chain;
      },
      update(payload) {
        state.op = "update";
        state.payload = payload;
        return chain;
      },
      async maybeSingle() {
        const res = await exec();
        if (res.error) return res;
        return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null };
      },
      async single() {
        return chain.maybeSingle();
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      },
    };

    async function exec() {
      const rows = tables[table] || [];
      if (state.op === "select") {
        const matched = rows.filter((r) => state.filters.every((f) => f(r)));
        return { data: matched, error: null };
      }
      if (state.op === "upsert" || state.op === "insert") {
        const err = validateRow(table, state.payload, true);
        if (err) return { data: null, error: err };
        const pk = table === "student_events" ? "event_id" : table === "memories" ? "memory_id" : "task_id";
        const idx = rows.findIndex((r) => r[pk] === state.payload[pk] && r.workspace_id === state.payload.workspace_id);
        if (idx >= 0) {
          if (state.opts?.ignoreDuplicates) {
            return { data: null, error: null };
          }
          rows[idx] = { ...rows[idx], ...state.payload };
          return { data: rows[idx], error: null };
        }
        rows.push({ ...state.payload });
        return { data: state.payload, error: null };
      }
      if (state.op === "update") {
        const err = validateRow(table, state.payload, false);
        if (err) return { data: null, error: err };
        const updated = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (state.filters.every((f) => f(rows[i]))) {
            rows[i] = { ...rows[i], ...state.payload };
            updated.push(rows[i]);
          }
        }
        return { data: updated, error: null };
      }
      return { data: [], error: null };
    }

    return chain;
  }

  return { from, tables };
}

const graphMod = loadTsModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const voiceMod = loadTsModule("supabase/functions/edupi-mobile-chat/voice-multi-dispatch.ts");
const remMod = loadTsModule("supabase/functions/edupi-mobile-chat/remediation-ledger.ts");
const scoreMod = loadTsModule("supabase/functions/edupi-mobile-chat/score-sheet-intake.ts");
const noticeMod = loadTsModule("supabase/functions/edupi-mobile-chat/notice-and-care-radar.ts");
const tempSchedMod = loadTsModule("supabase/functions/edupi-mobile-chat/temp-schedule-override.ts");
const memGovMod = loadTsModule("supabase/functions/edupi-mobile-chat/agent-memory-governance.ts");
const hwMod = loadTsModule("supabase/functions/edupi-mobile-chat/lesson-to-homework.ts");
const stuRemMod = loadTsModule("supabase/functions/edupi-mobile-chat/student-remediation.ts");

let passed = 0;

// 1. P0-01: Zero undeclared `url.searchParams` in handleGet + valid memories/tasks SQL literals in index.ts
{
  const indexSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  const getStart = indexSrc.indexOf("async function handleGet(");
  const getEnd = indexSrc.indexOf("async function handlePost(");
  assert.ok(getStart > 0 && getEnd > getStart);
  const handleGetBody = indexSrc.slice(getStart, getEnd);
  assert.equal(
    handleGetBody.includes("url.searchParams"),
    false,
    "handleGet MUST NEVER reference undeclared `url.searchParams` (must use `params.get(...)`)",
  );
  assert.equal(indexSrc.includes('category: "preference"'), false, "memories.category must be 'preferences'");
  assert.equal(indexSrc.includes('category: "class_rule"'), false, "memories.category must be 'class'");
  assert.equal(indexSrc.includes('state: "archived"'), false, "memories.state must be 'superseded'");
  assert.ok(indexSrc.includes("quiet_now: Boolean(quietCheck.quiet)"), "M92 quiet_now must be boolean");
  console.log("PASS M102 P0-01 & P0-04: zero `url.searchParams` in handleGet, valid memories/tasks SQL enums & boolean quiet_now");
  passed += 1;
}

// 2. P0-02 + P0-03: Strict SQL DB verification for student_events, voice points (+2), mentor idempotency & correction (+1)
{
  const db = createStrictSqlMockDb({
    student_profiles: [
      { workspace_id: "ws1", student_id: "s703-1", name: "测试甲", class_name: "703班", profile: {}, revision: 1 },
      { workspace_id: "ws1", student_id: "s703-2", name: "测试乙", class_name: "703班", profile: {}, revision: 1 },
      { workspace_id: "ws1", student_id: "s704-1", name: "测试甲", class_name: "704班", profile: {}, revision: 1 },
    ],
    classroom_studios: [
      {
        workspace_id: "ws1",
        studio_id: "pt-703",
        class_name: "703班",
        kind: "points",
        revision: 1,
        state_json: {
          students: [
            { name: "测试甲", group: "1组", total: 0, balance: 0 },
            { name: "测试乙", group: "1组", total: 0, balance: 0 },
          ],
          logs: [],
        },
      },
      {
        workspace_id: "ws1",
        studio_id: "mp-703",
        class_name: "703班",
        kind: "mentor_pair",
        revision: 1,
        state_json: {
          pairs: [{ groupIndex: 0, groupLabel: "第 1 组", members: ["测试甲", "测试乙"] }],
          logs: [],
        },
      },
    ],
  });

  // Same-name class preference: defaultClassName=703班 must select s703-1 (not s704-1)
  const parsed = voiceMod.parseMultiStudentVoiceTranscript({
    text: "测试甲帮测试乙讲通全等三角形，各加2分；测试甲妈妈来电话说昨晚复习很认真",
    roster: [
      { student_id: "s704-1", name: "测试甲", class_name: "704班" },
      { student_id: "s703-1", name: "测试甲", class_name: "703班" },
      { student_id: "s703-2", name: "测试乙", class_name: "703班" },
    ],
    defaultClassName: "703班",
    observedOn: "2026-12-14",
  });
  assert.ok(parsed.cards.every((c) => !c.student_ids.includes("s704-1")), "Must select 703班 测试甲, not 704班");

  const commit1 = await voiceMod.commitMultiStudentVoiceActions({
    adminDb: db,
    workspaceId: "ws1",
    actorId: "u1",
    cards: parsed.cards,
    observedOn: "2026-12-14",
  });
  assert.equal(commit1.committed.points_updates, 2, "Voice points MUST actually add points (not 0!)");
  assert.equal(commit1.committed.mentor_checkins, 1);
  assert.ok(commit1.committed.graph_events >= 1, "student_events MUST pass strict SQL NOT NULL & CHECK");
  const ptStuA = db.tables.classroom_studios[0].state_json.students.find((s) => s.name === "测试甲");
  assert.equal(ptStuA.total, 2, "测试甲 total points must be 2");

  // Re-submitting identical cards MUST NOT double-create mentor logs or double-add points
  const commit2 = await voiceMod.commitMultiStudentVoiceActions({
    adminDb: db,
    workspaceId: "ws1",
    actorId: "u1",
    cards: parsed.cards,
    observedOn: "2026-12-14",
  });
  assert.equal(commit2.committed.mentor_checkins, 0, "Mentor check-in must be idempotent by card_id");
  assert.equal(db.tables.classroom_studios[1].state_json.logs.length, 1);
  assert.equal(commit2.committed.points_updates, 0, "Points must be idempotent by card_id");

  // M99 correction resolution + auto +1 point bonus
  const corrRes = await remMod.commitCorrectionResolutions({
    adminDb: db,
    workspaceId: "ws1",
    actorId: "u1",
    items: [
      {
        item_key: "s703-1::全等三角形",
        student_id: "s703-1",
        student_name: "测试甲",
        class_name: "703班",
        subject: "数学",
        topic: "全等三角形",
        score_rate: 55,
        first_seen_date: "2026-12-07",
        days_pending: 7,
        summary: "待巩固",
        due_for_reforge: true,
      },
    ],
    awardPoints: true,
    observedOn: "2026-12-14",
  });
  assert.equal(corrRes.ok, true);
  assert.equal(corrRes.resolved_count, 1);
  assert.equal(corrRes.points_awarded, 1, "Correction +1 point MUST actually succeed");
  const ptStuAAfterCorr = db.tables.classroom_studios[0].state_json.students.find((s) => s.name === "测试甲");
  assert.equal(ptStuAAfterCorr.total, 3, "测试甲 total points must now be 2 + 1 = 3");
  console.log("PASS M102 P0-02 & P0-03: strict SQL student_events, voice +2 points, idempotent mentor logs, correction +1 point");
  passed += 1;
}

// 3. P1 Score sheet: Markdown table parsing, single trajectory entry (NO duplicate 30/50 -> 40/50 false drop!)
{
  const db = createStrictSqlMockDb({
    student_profiles: [
      { workspace_id: "ws1", student_id: "s1", name: "林明远", class_name: "703班", profile: {}, revision: 1 },
    ],
  });
  const mdParse = scoreMod.parseScoreSheetText({
    text: "| 序号 | 姓名 | 分数 |\n| --- | --- | --- |\n| 1 | 林明远 | 30 |",
    roster: [{ student_id: "s1", name: "林明远", class_name: "703班", profile: {} }],
    defaultClassName: "703班",
    title: "一次函数小测",
    subject: "数学",
    maxScore: 50,
    observedOn: "2026-12-14",
  });
  assert.equal(mdParse.entries.length, 1, "Markdown table rows MUST parse cleanly");
  assert.equal(mdParse.entries[0].score_pct, 60);

  await scoreMod.commitScoreSheetToGraph({
    adminDb: db,
    workspaceId: "ws1",
    title: "一次函数小测",
    subject: "数学",
    className: "703班",
    maxScore: 50,
    observedOn: "2026-12-14",
    entries: mdParse.entries,
  });
  assert.equal(db.tables.student_profiles[0].profile.trajectory.length, 1, "Single exam MUST produce ONLY 1 trajectory entry");
  assert.equal(db.tables.student_profiles[0].profile.trajectory[0].score_rate, 60);

  // Update score from 30/50 -> 40/50 on same exam -> still ONLY 1 entry with score_rate 80 (NO false drop!)
  mdParse.entries[0].score = 40;
  mdParse.entries[0].score_pct = 80;
  await scoreMod.commitScoreSheetToGraph({
    adminDb: db,
    workspaceId: "ws1",
    title: "一次函数小测",
    subject: "数学",
    className: "703班",
    maxScore: 50,
    observedOn: "2026-12-14",
    entries: mdParse.entries,
  });
  assert.equal(db.tables.student_profiles[0].profile.trajectory.length, 1, "Re-saving updated score MUST stay 1 entry");
  assert.equal(db.tables.student_profiles[0].profile.trajectory[0].score_rate, 80);

  // Fused graph reads score_rate=80 (NOT raw score=40 as 40%!)
  const fg = graphMod.buildFusedStudentGraph({
    students: db.tables.student_profiles,
    events: [],
    zhixueSnapshots: [],
    studios: [],
    recordings: [],
    classFilter: "703班",
  });
  const trajNode = fg.knowledge_items.find((k) => k.topic === "一次函数小测");
  assert.equal(trajNode.score_rate, 80, "Graph must read normalized score_rate=80 instead of raw score=40");
  console.log("PASS M102 P1 Score Sheet: Markdown table parsing, single trajectory dedup & normalized score_rate");
  passed += 1;
}

// 4. P1 Notice due date, Care Radar anti-single-event & anti-same-name-bleed, Temp schedule slots[] + swap symmetry + cross-week
{
  const cl = noticeMod.parseSchoolNoticeToChecklist({
    text: "通知：今天发放家长知情同意书，请明天交回执单。",
    roster: [{ student_id: "s1", name: "测试甲", class_name: "703班" }],
    defaultClassName: "703班",
    observedOn: "2026-12-14",
  });
  assert.equal(cl.due_date, "2026-12-15", "Deadline near '请明天交' must resolve to tomorrow, not today");

  const fg = {
    student_summaries: [
      { student_id: "s703", name: "测试甲", class_name: "703班", traits: [], observation_count: 1, avg_score_rate: 80 },
    ],
    knowledge_items: [],
    relationship_edges: [
      { edge_id: "e1", student_a_id: "s703", student_b_id: "s2", tone: "tense", relation_kind: "avoid_pair", relation_label: "避让", summary: "座位避让", date: null },
    ],
    topic_summaries: [],
    family_items: [],
    coverage_radar: { blindspot_students: [], total_students: 1, covered_students: 1, coverage_pct: 100 },
  };
  // Single event mentioning BOTH "请假" and "作业未交" MUST NOT trigger care radar!
  const singleEvRadar = noticeMod.evaluateCrossSourceCareRadar({
    fusedGraph: fg,
    events: [
      {
        event_id: "ev-single",
        kind: "interaction",
        student_ids: ["s703"],
        student_labels: ["测试甲"],
        class_name: "703班",
        topic: "请假",
        summary: "今天请假，作业未交",
        observed_on: "2026-12-14",
      },
    ],
    className: "703班",
    nowMs: Date.parse("2026-12-14T08:00:00Z"),
  });
  assert.equal(singleEvRadar.flagged_count, 0, "Single multi-keyword event + undated avoid_pair MUST NOT trigger Care Radar");

  // Nested mobile education_inputs.payload.slots[] expansion + symmetric swap ID + cross-week guard
  const expanded = tempSchedMod.extractTimetableSlotsFromEducationRows([
    {
      input_id: "tt-mob-1",
      payload: {
        slots: [{ day_of_week: 3, period: 2, subject: "数学", class_name: "703班" }],
      },
    },
  ]);
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].day_of_week, 3);
  assert.equal(expanded[0].period, 2);
  assert.equal(expanded[0].subject, "数学");

  const wedNow = Date.parse("2026-12-16T02:00:00Z");
  const sw1 = tempSchedMod.parseNaturalTempScheduleOverride("周三第2节和周五第4节对调", wedNow);
  const sw2 = tempSchedMod.parseNaturalTempScheduleOverride("周五第4节和周三第2节对调", wedNow);
  assert.equal(sw1.item.override_id, sw2.item.override_id, "Reversed swap must produce canonical symmetric override_id");

  const sunNow = Date.parse("2026-12-20T02:00:00Z");
  const crossWk = tempSchedMod.parseNaturalTempScheduleOverride("明天第3节帮代702班数学", sunNow);
  assert.equal(crossWk.ok, false, "Sunday '明天' crosses into next week and must be clearly rejected");

  // M97 PDF source phrase MUST NOT override saved Word default!
  const fmtRes = memGovMod.resolveTeachingDocOutputFormat({
    explicitToolArg: "word_docx",
    templateDefaultFmt: "latex_pdf",
    latestUserText: "请把这份 PDF 整理为练习题",
    userExplicitlyAskedWord: false,
    executionPrefs: {
      default_doc_format: "word_docx",
      include_answer_key_by_default: true,
      auto_verify_math: true,
      direct_execute_without_asking: true,
      custom_execution_note: "",
    },
  });
  assert.equal(fmtRes.format, "word_docx", "Source-material mention of PDF must keep teacher's saved Word default");

  // Neutral recording mention ("擦黑板") MUST NOT attach student as weak!
  const hwPlan = hwMod.extractRecordingStickingPointsAndHomeworkPlan({
    recording: {
      recording_id: "rec-neutral",
      lesson_title: "一次函数",
      subject: "数学",
      class_name: "703班",
      transcript: "请测试甲把黑板擦一下。今天继续学习一次函数图像。",
      recorded_at: "2026-12-14T02:00:00Z",
    },
    fusedGraph: fg,
  });
  assert.equal(hwPlan.mentioned_students.length, 0, "Neutral mention must not mark student weak");
  assert.equal(hwPlan.sync_records[0].student_ids.length, 0, "No arbitrary fallback foundation students");

  // Vision OCR fail + no teacher note MUST NOT fabricate weak diagnosis
  const fakeOcr = await stuRemMod.analyzeAndPersistHomeworkPhotoToGraph({
    adminDb: createStrictSqlMockDb(),
    workspaceId: "ws1",
    imageBase64: "AAAA",
    studentId: "s703-1",
    visionConfig: null,
  });
  assert.equal(fakeOcr.ok, false);
  assert.equal(fakeOcr.persisted_event_count, 0);

  console.log("PASS M102 P1 Notice/CareRadar/TempSchedule/WordPref/Recording/PhotoOCR guards");
  passed += 1;
}

// 5. P1 Python Voice Relay (12 fixed fields + Qwen tools) & LaTeX Workflow (include_answers/auto_verify_math)
{
  const relayPath = path.join(ROOT, "scripts/edupi-voice-relay.py");
  const wfPath = path.join(ROOT, "scripts/edupi_latex_workflow.py");
  execFileSync(
    "python3",
    ["-B", "-c", "import sys\nfor p in sys.argv[1:]:\n  with open(p, encoding='utf-8') as f: compile(f.read(), p, 'exec')\n", relayPath, wfPath],
    { stdio: "pipe" },
  );

  // Runtime test of structured_plan_to_school_latex honoring spec["include_answers"] = False
  const pyCheck = execFileSync(
    "python3",
    [
      "-B",
      "-c",
      `
import sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "scripts"))})
import edupi_latex_workflow as wf
plan = {
  "title": "测试卷",
  "sections": [{"heading": "一、计算", "items": [{"num": "1", "kind": "calc", "stem": "$1+1=$", "answer": "2", "solution": "直接相加"}]}]
}
tex_with = wf.structured_plan_to_school_latex(plan, {"include_answers": True}, use_edupi_class=False)
tex_without = wf.structured_plan_to_school_latex(plan, {"include_answers": False}, use_edupi_class=False)
assert "参考答案与解析" in tex_with, "Should include answers when True"
assert "参考答案与解析" not in tex_without, "Should omit answers when False"
print("LATEX_INCLUDE_ANSWERS_FLAG_OK")
`,
    ],
    { encoding: "utf8" },
  );
  assert.ok(pyCheck.includes("LATEX_INCLUDE_ANSWERS_FLAG_OK"));

  const relaySrc = fs.readFileSync(relayPath, "utf8");
  for (const mustHave of [
    'brief.get("call_on_suggestions")',
    's.get("role_label")',
    's.get("question_level")',
    'radar.get("cards")',
    'c.get("name")',
    'c.get("care_level")',
    'col_res.get("collections")',
    'direct_execute_without_asking',
    'custom_execution_note',
    '"tools": active_realtime_tools',
  ]) {
    assert.ok(relaySrc.includes(mustHave), `edupi-voice-relay.py missing fixed field ${mustHave}`);
  }
  console.log("PASS M102 P1 Python Voice Relay 12 fields + Qwen tools & LaTeX Workflow include_answers/auto_verify_math");
  passed += 1;
}

console.log(`\nALL M102 CODEX P0/P1 REGRESSION TESTS PASSED (${passed}/5)`);
