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

const trendsMod = loadTsModule("supabase/functions/edupi-mobile-chat/class-trends-and-brief.ts");
const fusionMod = loadTsModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const proactiveMod = loadTsModule("supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts");

const NOW_MS = Date.parse("2026-12-14T09:10:00+08:00"); // Monday 09:10 CST

function buildFixture() {
  const students = [
    { student_id: "s1", name: "测试滑坡甲", class_name: "703班", profile: {} },
    { student_id: "s2", name: "测试黑马乙", class_name: "703班", profile: {} },
    { student_id: "s3", name: "测试安静丙", class_name: "703班", profile: {} },
    { student_id: "s4", name: "测试稳健丁", class_name: "703班", profile: {} },
  ];
  const zhixueSnapshots = [
    {
      snapshot_key: "zx-m94",
      class_name: "703班",
      subject_name: "数学",
      synced_at: "2026-12-13T18:00:00Z",
      students_json: [
        {
          name: "测试滑坡甲",
          averageScoreRate: 0.74,
          records: [
            { homeworkId: "h1", title: "一元一次方程去分母第1练", scoreRate: 0.86, deployedAt: "2026-12-02" },
            { homeworkId: "h2", title: "一元一次方程去分母第2练", scoreRate: 0.76, deployedAt: "2026-12-07" },
            { homeworkId: "h3", title: "一元一次方程去分母第3练", scoreRate: 0.66, deployedAt: "2026-12-12" },
          ],
        },
        {
          name: "测试黑马乙",
          averageScoreRate: 0.82,
          records: [
            { homeworkId: "h1", title: "一元一次方程去分母第1练", scoreRate: 0.68, deployedAt: "2026-12-02" },
            { homeworkId: "h2", title: "一元一次方程去分母第2练", scoreRate: 0.80, deployedAt: "2026-12-07" },
            { homeworkId: "h3", title: "一元一次方程去分母第3练", scoreRate: 0.92, deployedAt: "2026-12-12" },
          ],
        },
        {
          name: "测试安静丙",
          averageScoreRate: 0.78,
          records: [
            { homeworkId: "h1", title: "一元一次方程去分母第1练", scoreRate: 0.77, deployedAt: "2026-12-02" },
            { homeworkId: "h3", title: "一元一次方程去分母第3练", scoreRate: 0.79, deployedAt: "2026-12-12" },
          ],
        },
        {
          name: "测试稳健丁",
          averageScoreRate: 0.62,
          records: [
            { homeworkId: "h1", title: "一元一次方程去分母第1练", scoreRate: 0.60, deployedAt: "2026-12-02" },
            { homeworkId: "h3", title: "一元一次方程去分母第3练", scoreRate: 0.64, deployedAt: "2026-12-12" },
          ],
        },
      ],
    },
  ];
  const timetableSlots = [
    { input_id: "tt-1", day_of_week: 1, period: 1, subject: "看班", class_name: "703班", notes: "早自习" },
    { input_id: "tt-2", day_of_week: 1, period: 3, subject: "数学", class_name: "703班", notes: "方程应用题讲评" },
  ];
  const recordings = [
    {
      recording_id: "rec-1",
      lesson_title: "去分母易错步专项",
      subject: "数学",
      class_name: "703班",
      recorded_at: "2026-12-12T10:30:00Z",
      narrative_summary: "上节课重点强调了常数项不要漏乘最小公倍数，课后仍需抽测巩固。",
    },
  ];
  return { students, zhixueSnapshots, timetableSlots, recordings };
}

test("M94 computeClassLongitudinalTrends spots hidden mid-tier silent slippers, rising stars, and stubborn repeated topics", () => {
  const { students, zhixueSnapshots } = buildFixture();
  const trends = trendsMod.computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    events: [],
    classFilter: "703班",
    nowMs: NOW_MS,
  });

  assert.equal(trends.tracked_students, 4);
  assert.ok(trends.silent_slippers.length >= 1, "should catch silent slipper");
  const slipper = trends.silent_slippers[0];
  assert.equal(slipper.name, "测试滑坡甲");
  assert.equal(slipper.is_middle_tier_hidden, true, "66% recent avg should be flagged as hidden mid-tier slip");
  assert.ok(slipper.delta_pct <= -10);
  assert.equal(slipper.consecutive_drops, 2);

  assert.ok(trends.rising_stars.length >= 1, "should catch rising star");
  assert.equal(trends.rising_stars[0].name, "测试黑马乙");
  assert.ok(trends.rising_stars[0].delta_pct >= 12);

  assert.ok(trends.stubborn_topics.length >= 1, "repeated low-score topic should be flagged stubborn");
  assert.ok(trends.stubborn_topics[0].repeat_appearances >= 2);
});

test("M94 buildPreClassOnStageBrief selects upcoming real teaching slot, 3 distinct layered students, carryover & warmup prompt", () => {
  const { students, zhixueSnapshots, timetableSlots, recordings } = buildFixture();
  const fusedGraph = fusionMod.buildFusedStudentGraph({
    students,
    events: [
      {
        event_id: "ev-recent-1",
        kind: "learning",
        class_name: "703班",
        student_ids: ["s1"],
        student_labels: ["测试滑坡甲"],
        topic: "一元一次方程去分母",
        summary: "去分母漏乘常数项",
        observed_on: "2026-12-12",
      },
      {
        event_id: "ev-recent-2",
        kind: "learning",
        class_name: "703班",
        student_ids: ["s2"],
        student_labels: ["测试黑马乙"],
        topic: "一元一次方程去分母",
        summary: "思路清晰进步大",
        observed_on: "2026-12-12",
      },
    ],
    zhixueSnapshots,
    studios: [],
    recordings,
    classFilter: "703班",
  });
  const trends = trendsMod.computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    classFilter: "703班",
    nowMs: NOW_MS,
  });
  const brief = trendsMod.buildPreClassOnStageBrief({
    fusedGraph,
    trends,
    timetableSlots,
    recordings,
    classFilter: "703班",
    nowMs: NOW_MS,
  });

  assert.equal(brief.class_name, "703班");
  assert.equal(brief.subject, "数学");
  assert.equal(brief.period, 3, "should skip non-teaching 看班 slot and pick period 3");
  assert.equal(brief.is_today, true);
  assert.ok(brief.review_topics.length >= 1);
  assert.equal(brief.call_on_suggestions.length, 3, "should suggest 3 distinct layered students");
  const uniqueIds = new Set(brief.call_on_suggestions.map((c) => c.student_id));
  assert.equal(uniqueIds.size, 3, "call-on students must be 3 distinct people");
  assert.ok(brief.call_on_suggestions.some((c) => c.role === "quiet_activate"));
  assert.ok(brief.call_on_suggestions.some((c) => c.role === "rising_praise" && c.name === "测试黑马乙"));
  assert.ok(brief.call_on_suggestions.some((c) => c.role === "gentle_foundation" && c.name === "测试滑坡甲"));
  assert.ok(brief.last_lesson_carryover?.title.includes("去分母"));
  assert.ok(brief.warmup_prompt.includes("edupi_produce_teaching_doc"));
});

test("M94 fresh trend signals integrate into M89 buildProactiveFactSnapshot and obey 7d freshness & mute rules", () => {
  const { students, zhixueSnapshots } = buildFixture();
  const trends = trendsMod.computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    classFilter: "703班",
    nowMs: NOW_MS,
  });
  const freshSignals = trendsMod.extractFreshProactiveTrendSignals(trends, NOW_MS, 7);
  assert.ok(freshSignals.length >= 2);

  const state = proactiveMod.defaultProactiveAgentState("2026-12-14");
  const policy = {
    enabled: true,
    temperatureThreshold: 70,
    dailyModelBudget: 120,
    usedModelCallsToday: 0,
    quietHoursEnabled: true,
    domains: { g1_prep: true, g2_followup: true, g3_admin: true, g4_reflection: false, g5_parent: false },
  };
  const snap = proactiveMod.buildProactiveFactSnapshot({
    nowMs: NOW_MS,
    state,
    policy,
    tasks: [],
    educationInputs: [],
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
    trendSignals: freshSignals,
  });

  const trendItems = snap.fresh_items.filter((i) => i.kind === "trend_signal");
  assert.ok(trendItems.length >= 2, "fresh trend signals should appear in proactive fact snapshot");

  // If teacher muted 测试滑坡甲, M89 guardrail must suppress it from novel_items!
  state.muted_entities.push({
    target: "测试滑坡甲",
    reason: "老师手动免打扰",
    muted_at: "2026-12-14T08:00:00+08:00",
    expires_at: null,
  });
  const mutedSnap = proactiveMod.buildProactiveFactSnapshot({
    nowMs: NOW_MS,
    state,
    policy,
    tasks: [],
    educationInputs: [],
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
    trendSignals: freshSignals,
  });
  assert.equal(
    mutedSnap.novel_items.some((i) => i.entity_keys.includes("测试滑坡甲")),
    false,
    "muted student trend signal must be suppressed cleanly",
  );
});

test("M94 static wiring checks across cloud, home UI, and Build 81 metadata", () => {
  const idx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(idx.includes('mode === "class_trends_and_preclass"'));

  const card = fs.readFileSync(path.join(ROOT, "mobile/src/components/PreClassOnStageCard.tsx"), "utf8");
  assert.ok(card.includes("课前 60 秒上场卡"));
  assert.ok(card.includes("一键出课前热身 PDF"));
  assert.ok(card.includes("隐形滑坡"));

  const home = fs.readFileSync(path.join(ROOT, "mobile/src/app/(tabs)/index.tsx"), "utf8");
  assert.ok(home.includes("PreClassOnStageCard"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 81);

  const relNotes = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(relNotes.includes("build_number: 81"));
});
