import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

function loadTs() {
  for (const candidate of [
    "typescript",
    path.join(ROOT, "mobile/node_modules/typescript"),
  ]) {
    try {
      return require(candidate);
    } catch {
      // try next
    }
  }
  throw new Error("typescript module not found");
}

const ts = loadTs();
const moduleCache = new Map();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);
  const localRequire = (specifier) => {
    if (specifier.startsWith(".") && specifier.endsWith(".ts")) {
      const target = path.relative(ROOT, path.resolve(path.dirname(fullPath), specifier));
      return loadTsModule(target);
    }
    return require(specifier);
  };
  const fn = new Function("exports", "require", "module", transpiled.outputText);
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const fusion = loadTsModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const trendsMod = loadTsModule("supabase/functions/edupi-mobile-chat/class-trends-and-brief.ts");
const voiceMod = loadTsModule("supabase/functions/edupi-mobile-chat/voice-multi-dispatch.ts");
const studios = loadTsModule("supabase/functions/edupi-mobile-chat/classroom-studios.ts");
const memGov = loadTsModule("supabase/functions/edupi-mobile-chat/agent-memory-governance.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

// ---------------------------------------------------------------------------
// 1. P0-1: Cross-format class alignment (703 / 703班 / 3班) + anti-false-match (13班 vs 3班)
// ---------------------------------------------------------------------------
test("P0-1 classesRoughlyMatch aligns 703 / 703班 / 3班 while rejecting 13班 vs 3班 & 初一1班 vs 初二1班", () => {
  assert.equal(fusion.classesRoughlyMatch("703", "703班"), true);
  assert.equal(fusion.classesRoughlyMatch("703班", "3班"), true);
  assert.equal(fusion.classesRoughlyMatch("703", "3班"), true);
  assert.equal(fusion.classesRoughlyMatch("七年级(1)班", "701班"), true);
  assert.equal(fusion.classesRoughlyMatch("703班", "702"), false);
  assert.equal(fusion.classesRoughlyMatch("13班", "3班"), false);
  assert.equal(fusion.classesRoughlyMatch("713班", "3班"), false);
  assert.equal(fusion.classesRoughlyMatch("初一(1)班", "初二(1)班"), false);
  assert.equal(fusion.classesRoughlyMatch("高一3班", "高二3班"), false);
});

test("P0-1 computeClassLongitudinalTrends aligns timetable '703' -> students '703班' -> zhixue '3班' & falls back from unrostered '702'", () => {
  const students = [
    { student_id: "s1", name: "林同学", class_name: "703班", profile: {} },
    { student_id: "s2", name: "陈同学", class_name: "703班", profile: {} },
  ];
  const zhixueSnapshots = [
    {
      snapshot_key: "3班::recent",
      class_name: "3班",
      subject_name: "数学",
      synced_at: "2026-12-14",
      students_json: [
        {
          name: "林同学",
          records: [
            { homeworkId: "hw1", title: "一次函数第1练", deployedAt: "2026-12-01", scoreRate: 86 },
            { homeworkId: "hw2", title: "一次函数第2练", deployedAt: "2026-12-12", scoreRate: 70 },
          ],
        },
        {
          name: "陈同学",
          records: [
            { homeworkId: "hw1", title: "一次函数第1练", deployedAt: "2026-12-01", scoreRate: 72 },
            { homeworkId: "hw2", title: "一次函数第2练", deployedAt: "2026-12-12", scoreRate: 88 },
          ],
        },
      ],
    },
  ];

  // Querying with timetable's "703" MUST match "703班" students and "3班" zhixue snapshot!
  const res703 = trendsMod.computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    classFilter: "703",
    nowMs: Date.parse("2026-12-14T08:00:00+08:00"),
  });
  assert.equal(res703.class_name, "703班");
  assert.equal(res703.tracked_students, 2);
  assert.equal(res703.silent_slippers.length, 1);
  assert.equal(res703.silent_slippers[0].name, "林同学");
  assert.equal(res703.rising_stars.length, 1);
  assert.equal(res703.rising_stars[0].name, "陈同学");

  // Querying with an unrostered timetable class ("702") MUST fall back to primary rostered class ("703班")
  const res702 = trendsMod.computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    classFilter: "702",
    nowMs: Date.parse("2026-12-14T08:00:00+08:00"),
  });
  assert.equal(res702.class_name, "703班");
  assert.equal(res702.tracked_students, 2);
});

// ---------------------------------------------------------------------------
// 2. P0-2: Chinese ASR all-comma multi-student splitting & multi-name points
// ---------------------------------------------------------------------------
test("P0-2 parseMultiStudentVoiceTranscript splits all-comma ASR paragraph without cross-student bleed", () => {
  const roster = [
    { student_id: "s1", name: "张明远", class_name: "703班" },
    { student_id: "s2", name: "李思涵", class_name: "703班" },
    { student_id: "s3", name: "王浩然", class_name: "703班" },
    { student_id: "s4", name: "周雨晴", class_name: "703班" },
  ];

  // Pure comma-separated ASR output (NO periods or transition words!)
  const asr =
    "张明远今天帮李思涵讲通了全等三角形，各加2分，王浩然今天作业漏了两道几何题扣1分，周雨晴妈妈刚才打电话说孩子发烧请假一天";
  const parsed = voiceMod.parseMultiStudentVoiceTranscript({
    text: asr,
    roster,
    defaultClassName: "703",
    observedOn: "2026-12-14",
  });

  assert.equal(parsed.clauses_count, 3);

  const mentorCards = parsed.cards.filter((c) => c.kind === "mentor_checkin");
  assert.equal(mentorCards.length, 1);
  assert.deepEqual(mentorCards[0].student_names, ["张明远", "李思涵"]);
  assert.ok(!mentorCards[0].summary.includes("王浩然"));
  assert.ok(!mentorCards[0].summary.includes("周雨晴"));

  const pointsCards = parsed.cards.filter((c) => c.kind === "points_delta");
  assert.equal(pointsCards.length, 3);
  assert.equal(pointsCards.find((c) => c.student_names[0] === "张明远")?.delta, 2);
  assert.equal(pointsCards.find((c) => c.student_names[0] === "李思涵")?.delta, 2);
  assert.equal(pointsCards.find((c) => c.student_names[0] === "王浩然")?.delta, -1);

  const graphCards = parsed.cards.filter((c) => c.kind === "graph_event");
  assert.equal(graphCards.length, 1);
  assert.deepEqual(graphCards[0].student_names, ["王浩然"]);
  assert.equal(graphCards[0].is_weakness, true);

  const parentCards = parsed.cards.filter((c) => c.kind === "parent_note");
  assert.equal(parentCards.length, 1);
  assert.deepEqual(parentCards[0].student_names, ["周雨晴"]);
});

test("P0-2 parseMultiStudentVoiceTranscript awards points to all listed students without requiring 各/都", () => {
  const roster = [
    { student_id: "s1", name: "张明远", class_name: "703班" },
    { student_id: "s2", name: "李思涵", class_name: "703班" },
    { student_id: "s3", name: "王浩然", class_name: "703班" },
  ];
  const parsed = voiceMod.parseMultiStudentVoiceTranscript({
    text: "张明远、李思涵、王浩然今天默写全对加1分",
    roster,
    defaultClassName: "703班",
    observedOn: "2026-12-14",
  });
  const pts = parsed.cards.filter((c) => c.kind === "points_delta");
  assert.equal(pts.length, 3);
  assert.deepEqual(
    pts.map((c) => c.student_names[0]).sort(),
    ["张明远", "李思涵", "王浩然"].sort(),
  );
});

// ---------------------------------------------------------------------------
// 3. P0-3: M96 Teacher Word Default Enforcement + PDF Safety Guard Preservation
// ---------------------------------------------------------------------------
test("P0-3 resolveTeachingDocOutputFormat honors teacher saved Word default while keeping PDF guard for default-PDF teachers", () => {
  // Teacher explicitly saved word_docx in AgentMemoryPrefSheet -> MUST output word_docx even without saying "Word"
  const savedWord = memGov.resolveTeachingDocOutputFormat({
    explicitToolArg: undefined,
    templateDefaultFmt: "latex_pdf",
    latestUserText: "帮我出一份七年级一元一次方程课前小练",
    userExplicitlyAskedWord: false,
    executionPrefs: {
      default_doc_format: "word_docx",
      include_answer_key_by_default: true,
      auto_verify_math: true,
      direct_execute_without_asking: true,
      custom_execution_note: "",
    },
  });
  assert.equal(savedWord.format, "word_docx");
  assert.equal(savedWord.reason, "teacher_saved_word_pref");

  // Teacher saved word_docx, but explicitly asks for PDF in this turn -> MUST output latex_pdf
  const overridePdf = memGov.resolveTeachingDocOutputFormat({
    explicitToolArg: "word_docx",
    templateDefaultFmt: "latex_pdf",
    latestUserText: "这份期中卷请排成印刷版 PDF",
    userExplicitlyAskedWord: false,
    executionPrefs: {
      default_doc_format: "word_docx",
      include_answer_key_by_default: true,
      auto_verify_math: true,
      direct_execute_without_asking: true,
      custom_execution_note: "",
    },
  });
  assert.equal(overridePdf.format, "latex_pdf");
  assert.equal(overridePdf.reason, "user_explicit_pdf");

  // Default-PDF teacher uploads a .docx and model accidentally passes word_docx -> PDF guard STILL holds!
  const pdfGuard = memGov.resolveTeachingDocOutputFormat({
    explicitToolArg: "word_docx",
    templateDefaultFmt: "latex_pdf",
    latestUserText: "帮我把这个试卷重新排个版",
    userExplicitlyAskedWord: false,
    executionPrefs: {
      default_doc_format: "latex_pdf",
      include_answer_key_by_default: true,
      auto_verify_math: true,
      direct_execute_without_asking: true,
      custom_execution_note: "",
    },
  });
  assert.equal(pdfGuard.format, "latex_pdf");
  assert.equal(pdfGuard.reason, "pdf_template_guard");

  const docPrompt = memGov.appendExecutionPrefsToDocPrompt("出一份一元一次方程小练", {
    default_doc_format: "word_docx",
    include_answer_key_by_default: false,
    auto_verify_math: true,
    direct_execute_without_asking: true,
    custom_execution_note: "题量控制在15分钟",
  });
  assert.ok(docPrompt.includes("默认仅输出学生题面"));
  assert.ok(docPrompt.includes("SymPy"));
  assert.ok(docPrompt.includes("题量控制在15分钟"));
});

// ---------------------------------------------------------------------------
// 4. P1-4: Seating optimizer defaultScore normalization for 0..1 score rates
// ---------------------------------------------------------------------------
test("P1-4 optimizeSeatingFromFusedGraph normalizes 0..1 defaultScore so unscored students do not distort SD", () => {
  const seatingState = {
    version: 1,
    className: "703班",
    colsPerRow: 2,
    students: [
      { name: "甲", gender: "M" },
      { name: "乙", gender: "F" },
      { name: "丙", gender: "M" },
      { name: "丁", gender: "F" },
    ],
    groups: [
      [0, 1],
      [2, 3],
    ],
    lockedNames: [],
    avoidPairs: [],
    buddyPairs: [],
  };
  // Pass unit rates 0..1 for 3 students and omit 4th student ("丁")!
  // Before M97, "丁" got defaultScore=0.80 instead of 80 -> huge fake SD (~39.6)!
  const res = studios.optimizeSeatingFromFusedGraph(seatingState, {
    scoreByName: { 甲: 0.8, 乙: 0.8, 丙: 0.8 },
  });
  assert.equal(res.before_metrics.academic_sd, 0);
  assert.equal(res.after_metrics.academic_sd, 0);
});

// ---------------------------------------------------------------------------
// 5. P1-5 & Static Sentinels across Cloud + Mobile + Build 84
// ---------------------------------------------------------------------------
test("P1-5 & M97 static wiring checks across harness, index, CommentsStudioView, artifactExport & Build 84", () => {
  const harnessTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  assert.ok(harnessTs.includes("resolveTeachingDocOutputFormat"));
  assert.ok(harnessTs.includes("appendExecutionPrefsToDocPrompt"));
  assert.ok(harnessTs.includes("AGENT_EXECUTION_PREFS_MEMORY_ID"));

  const indexTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(indexTs.includes('execPrefs.default_doc_format === "word_docx"'));

  const exportTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/artifactExport.ts"), "utf8");
  assert.ok(exportTs.includes("exportUtf8BomCsvAndShare"));
  assert.ok(exportTs.includes("\\uFEFF"));

  const studioViews = fs.readFileSync(path.join(ROOT, "mobile/src/components/ClassroomStudioViews.tsx"), "utf8");
  assert.ok(studioViews.includes("exportUtf8BomCsvAndShare"));
  assert.ok(studioViews.includes("auditRevision"));
  assert.ok(studioViews.includes("visibleAuditReport"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 84);

  const notesTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(notesTs.includes("build_number: 84"));
});

console.log(`\nALL M97 AUDIT FIX TESTS PASSED (${passed}/${passed})`);
