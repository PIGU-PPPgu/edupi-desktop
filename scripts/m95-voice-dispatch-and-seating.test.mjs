import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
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

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const dir = path.dirname(fullPath);
  const localRequire = (spec) => {
    if (spec.startsWith(".")) {
      const target = path.resolve(dir, spec);
      if (fs.existsSync(target) && target.endsWith(".ts")) {
        return loadTsModule(path.relative(ROOT, target));
      }
    }
    return require(spec);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled);
  fn(mod.exports, localRequire, mod, fullPath, dir);
  return mod.exports;
}

const voiceMod = loadTsModule("supabase/functions/edupi-mobile-chat/voice-multi-dispatch.ts");
const studioMod = loadTsModule("supabase/functions/edupi-mobile-chat/classroom-studios.ts");

test("M95 parseMultiStudentVoiceTranscript splits spoken multi-student paragraph into parent, mentor, points, and graph cards", () => {
  const roster = [
    { student_id: "s1", name: "测试生甲", class_name: "703班" },
    { student_id: "s2", name: "测试生乙", class_name: "703班" },
    { student_id: "s3", name: "测试生丙", class_name: "703班" },
    { student_id: "s4", name: "测试生丁", class_name: "703班" },
  ];

  const transcript =
    "刚和测试生甲妈妈通了电话，说最近晚上写作业拖拉到十点；另外下午自习课测试生乙帮测试生丙讲通了全等三角形，各加2分；还有测试生丁今天一元一次方程去分母漏乘常数项待补";

  const parsed = voiceMod.parseMultiStudentVoiceTranscript({
    text: transcript,
    roster,
    defaultClassName: "703班",
    observedOn: "2026-12-14",
  });

  assert.ok(parsed.cards.length >= 4, `expected >= 4 cards, got ${parsed.cards.length}`);
  assert.ok(
    parsed.cards.some((c) => c.kind === "parent_note" && c.student_names.includes("测试生甲")),
    "should emit parent_note for 测试生甲",
  );
  assert.ok(
    parsed.cards.some(
      (c) =>
        c.kind === "mentor_checkin" &&
        c.actor_name === "测试生乙" &&
        c.partner_name === "测试生丙" &&
        c.topic.includes("全等三角形"),
    ),
    "should emit mentor_checkin for 测试生乙 -> 测试生丙",
  );
  const ptCards = parsed.cards.filter((c) => c.kind === "points_delta");
  assert.equal(ptCards.length, 2, "各加2分 should emit 2 points cards");
  assert.equal(ptCards[0].delta, 2);
  assert.equal(ptCards[1].delta, 2);
  assert.ok(
    parsed.cards.some(
      (c) => c.kind === "graph_event" && c.student_names.includes("测试生丁") && c.is_weakness,
    ),
    "should emit weakness graph_event for 测试生丁",
  );
});

test("M95 optimizeSeatingFromFusedGraph resolves avoidPairs, balances academic SD, and NEVER moves locked or frontPriority out of row 0", () => {
  // 2 cols x 2 rows = 4 groups of 2 seats (groups 0,1 = row 0; groups 2,3 = row 1)
  const initialState = {
    className: "703班",
    colsPerRow: 2,
    groupSize: 2,
    layoutMode: "desk",
    lockedNames: ["锁定生A"],
    students: [
      { name: "锁定生A", frontPriority: true, selfControl: 0.8, talkative: 0.3, emotionStable: 0.8 }, // idx 0
      { name: "前排视力B", frontPriority: true, selfControl: 0.7, talkative: 0.4, emotionStable: 0.7 }, // idx 1
      { name: "高分甲", frontPriority: false, selfControl: 0.8, talkative: 0.3, emotionStable: 0.8 }, // idx 2
      { name: "高分乙", frontPriority: false, selfControl: 0.8, talkative: 0.3, emotionStable: 0.8 }, // idx 3
      { name: "冲突低分丙", frontPriority: false, selfControl: 0.5, talkative: 0.6, emotionStable: 0.6 }, // idx 4
      { name: "冲突高分丁", frontPriority: false, selfControl: 0.7, talkative: 0.5, emotionStable: 0.7 }, // idx 5
      { name: "低分戊", frontPriority: false, selfControl: 0.5, talkative: 0.4, emotionStable: 0.6 }, // idx 6
      { name: "低分己", frontPriority: false, selfControl: 0.5, talkative: 0.4, emotionStable: 0.6 }, // idx 7
    ],
    // Deliberately unbalanced & conflicted:
    // Group 0 (row 0): 锁定生A (0), 高分甲 (2)
    // Group 1 (row 0): 前排视力B (1), 高分乙 (3)
    // Group 2 (row 1): 冲突低分丙 (4), 冲突高分丁 (5)  <-- avoid_pair together!
    // Group 3 (row 1): 低分戊 (6), 低分己 (7)  <-- two low scorers stacked!
    groups: [
      [0, 2],
      [1, 3],
      [4, 5],
      [6, 7],
    ],
    avoidPairs: [{ a: "冲突低分丙", b: "冲突高分丁", active: true }],
    buddyPairs: [],
  };

  const out = studioMod.optimizeSeatingFromFusedGraph(initialState, {
    scoreByName: {
      锁定生A: 92,
      前排视力B: 88,
      高分甲: 96,
      高分乙: 95,
      冲突低分丙: 52,
      冲突高分丁: 94,
      低分戊: 55,
      低分己: 54,
    },
    extraAvoidPairs: [{ a: "冲突低分丙", b: "冲突高分丁" }],
    extraBuddyPairs: [{ a: "高分甲", b: "低分戊" }],
  });

  assert.equal(out.improved, true, "optimizer should improve conflicted & unbalanced seating");
  assert.ok(out.swaps.length >= 1);
  assert.equal(out.after_metrics.avoid_violations, 0, "avoid violation must be eliminated");
  assert.equal(out.after_metrics.front_missed, 0, "frontPriority students must stay in row 0");
  assert.ok(
    out.after_metrics.academic_sd < out.before_metrics.academic_sd,
    `academic SD should decrease (${out.before_metrics.academic_sd} -> ${out.after_metrics.academic_sd})`,
  );

  // Verify locked student 锁定生A (idx 0) never moved from [0][0]
  assert.equal(out.next_state.groups[0][0], 0, "locked student must NEVER move");
  // Verify frontPriority student 前排视力B (idx 1) stayed in row 0 (group 0 or 1)
  const row0Set = new Set([...out.next_state.groups[0], ...out.next_state.groups[1]]);
  assert.ok(row0Set.has(1), "frontPriority student must remain in row 0");
});

test("M95 static wiring checks across cloud, mobile voice/seating UI, and Build 82 metadata", () => {
  const idx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(idx.includes('action === "voice_multi_student_parse"'));
  assert.ok(idx.includes('action === "voice_multi_student_commit"'));
  assert.ok(idx.includes('action === "studio_optimize_seating_from_graph"'));

  const voiceSheet = fs.readFileSync(path.join(ROOT, "mobile/src/components/VoiceMultiStudentSheet.tsx"), "utf8");
  assert.ok(voiceSheet.includes("30 秒语音连说多生快记"));
  assert.ok(voiceSheet.includes("parseMultiStudentVoiceApi"));
  assert.ok(voiceSheet.includes("commitMultiStudentVoiceApi"));

  const studioViews = fs.readFileSync(path.join(ROOT, "mobile/src/components/ClassroomStudioViews.tsx"), "utf8");
  assert.ok(studioViews.includes("图谱智能换座"));
  assert.ok(studioViews.includes("融合图谱智能换座方案预览"));

  const home = fs.readFileSync(path.join(ROOT, "mobile/src/app/(tabs)/index.tsx"), "utf8");
  assert.ok(home.includes("VoiceMultiStudentSheet"));
  assert.ok(home.includes("语音连说"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 82);

  const relNotes = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(relNotes.includes("build_number: 82"));
});
