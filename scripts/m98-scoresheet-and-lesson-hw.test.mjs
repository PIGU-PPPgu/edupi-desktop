import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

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

const scoreMod = loadTsModule("supabase/functions/edupi-mobile-chat/score-sheet-intake.ts");
const hwMod = loadTsModule("supabase/functions/edupi-mobile-chat/lesson-to-homework.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test("M98 (#1) parseScoreSheetText aligns 703->703班, fuzzy-fixes 1-char OCR typo, flags absent & missing roster, computes buckets & lecture prompt", () => {
  const roster = [
    { student_id: "s1", name: "张明远", class_name: "703班", profile: { trajectory: [{ score_rate: 78 }] } },
    { student_id: "s2", name: "李思涵", class_name: "703班", profile: { trajectory: [{ score_rate: 88 }] } },
    { student_id: "s3", name: "王浩然", class_name: "703班", profile: {} },
    { student_id: "s4", name: "周雨晴", class_name: "703班", profile: {} },
  ];
  // 张明元 is a 1-char OCR typo for 张明远! 周雨晴 is omitted from sheet!
  const text = [
    "姓名 分数 备注",
    "1. 张明元 92 思路清晰",
    "2. 李思涵：72分 去分母漏乘常数项",
    "3. 王浩然 缺考 请假",
  ].join("\n");

  const parsed = scoreMod.parseScoreSheetText({
    text,
    roster,
    defaultClassName: "703",
    title: "去分母随堂小测",
    subject: "数学",
    maxScore: 100,
    observedOn: "2026-12-14",
  });

  assert.equal(parsed.class_name, "703班");
  assert.equal(parsed.entries.length, 3);
  const zhang = parsed.entries.find((e) => e.student_id === "s1");
  assert.ok(zhang);
  assert.equal(zhang.match_kind, "fuzzy");
  assert.equal(zhang.student_name, "张明远");
  assert.equal(zhang.delta_pct, 14); // 92 - 78

  const li = parsed.entries.find((e) => e.student_id === "s2");
  assert.equal(li.delta_pct, -16); // 72 - 88

  const wang = parsed.entries.find((e) => e.student_id === "s3");
  assert.equal(wang.absent, true);

  assert.equal(parsed.missing_roster_students.length, 1);
  assert.equal(parsed.missing_roster_students[0].name, "周雨晴");

  assert.equal(parsed.stats.recorded_count, 2);
  assert.equal(parsed.stats.absent_count, 1);
  assert.equal(parsed.stats.avg_score, 82);
  assert.equal(parsed.stats.pass_rate_pct, 100);
  assert.equal(parsed.stats.top_risers[0].name, "张明远");
  assert.equal(parsed.stats.top_slippers[0].name, "李思涵");
  assert.ok(parsed.stats.lecture_prompt.includes("去分母随堂小测"));
  assert.ok(!parsed.stats.lecture_prompt.includes("张明远")); // Zero-name exam sheet
});

test("M98 (#3) extractRecordingStickingPointsAndHomeworkPlan extracts misconceptions, builds 3 tiers & idempotent graph sync records", () => {
  const fusedGraph = {
    student_summaries: [
      { student_id: "s1", name: "林同学", class_name: "703班", avg_score_rate: 62 },
      { student_id: "s2", name: "陈同学", class_name: "703班", avg_score_rate: 78 },
      { student_id: "s3", name: "吴同学", class_name: "703班", avg_score_rate: 93 },
    ],
    topic_summaries: [
      { topic: "去分母解方程", subject: "数学", weak_students: ["林同学"], developing_students: ["陈同学"], solid_students: ["吴同学"], avg_score_rate: 72, source_count: 2, peer_tutor_suggestions: [] },
    ],
  };
  const recording = {
    recording_id: "rec-98-1",
    lesson_title: "一元一次方程去分母",
    subject: "数学",
    class_name: "703",
    recorded_at: "2026-12-14T10:00:00+08:00",
    knowledge_points: ["去分母解方程", "移项变号"],
    narrative_summary: "本节课讲到去分母解方程时，林同学和多名学生容易漏乘不含分母的常数项；移项变号环节仍有符号错问题。",
    review_markdown: "",
    transcript: "",
  };

  const plan = hwMod.extractRecordingStickingPointsAndHomeworkPlan({
    recording,
    fusedGraph,
    observedOn: "2026-12-14",
  });

  assert.equal(plan.class_name, "703班");
  assert.ok(plan.sticking_points.length >= 2);
  assert.equal(plan.sticking_points[0].topic, "去分母解方程");
  assert.equal(plan.sticking_points[0].weak_count_in_graph, 1);
  assert.equal(plan.mentioned_students.length, 1);
  assert.equal(plan.mentioned_students[0].name, "林同学");
  assert.equal(plan.tiers.length, 3);
  assert.equal(plan.tiers[0].student_count, 1); // foundation
  assert.equal(plan.tiers[1].student_count, 1); // consolidate
  assert.equal(plan.tiers[2].student_count, 1); // extension
  assert.ok(plan.sync_records.length >= 2);
  assert.ok(plan.homework_prompt.includes("默认文档格式"));
});

test("M98 static wiring checks across index.ts, mobile UI, app.json & releaseNotes.ts", () => {
  const indexTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(indexTs.includes('action === "score_sheet_parse"'));
  assert.ok(indexTs.includes('action === "score_sheet_commit"'));
  assert.ok(indexTs.includes('action === "recording_sync_graph_and_homework"'));

  const classesTsx = fs.readFileSync(path.join(ROOT, "mobile/src/app/(tabs)/classes.tsx"), "utf8");
  assert.ok(classesTsx.includes("ScoreSheetIntakeSheet"));
  assert.ok(classesTsx.includes("拍照录分"));

  const liveTsx = fs.readFileSync(path.join(ROOT, "mobile/src/app/classroom-live.tsx"), "utf8");
  assert.ok(liveTsx.includes("RecordingHomeworkSyncCard"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 85);

  const notesTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(notesTs.includes("build_number: 85"));
});

console.log(`\nALL M98 TESTS PASSED (${passed}/${passed})`);
