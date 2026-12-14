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

const m100 = loadTsModule("supabase/functions/edupi-mobile-chat/notice-and-care-radar.ts");
const memGov = loadTsModule("supabase/functions/edupi-mobile-chat/agent-memory-governance.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test("M100 (#5) parseSchoolNoticeToChecklist extracts deadline, items, schedule impact & toggles spoken batch check-off", () => {
  const roster = [
    { student_id: "s1", name: "张明远", class_name: "703班" },
    { student_id: "s2", name: "李思涵", class_name: "703班" },
    { student_id: "s3", name: "王浩然", class_name: "703班" },
  ];
  const notice =
    "【德育处通知】请各班在12月18日前收齐家长签字体检回执单，下周三上午第2节改为全体体检。";
  const checklist = m100.parseSchoolNoticeToChecklist({
    text: notice,
    roster,
    defaultClassName: "703",
    observedOn: "2026-12-14",
  });

  assert.equal(checklist.class_name, "703班");
  assert.equal(checklist.due_date, "2026-12-18");
  assert.ok(checklist.required_items.some((x) => x.includes("回执")));
  assert.ok(checklist.schedule_impact && checklist.schedule_impact.includes("体检"));
  assert.equal(checklist.students.length, 3);
  assert.equal(checklist.pending_count, 3);

  const toggled = m100.applyNoticeCollectionToggle({
    checklist,
    spokenText: "张明远、李思涵已经交了",
    markSubmitted: true,
  });
  assert.deepEqual(toggled.changed_names.sort(), ["张明远", "李思涵"].sort());
  assert.equal(toggled.checklist.submitted_count, 2);
  assert.equal(toggled.checklist.pending_count, 1);
  assert.ok(toggled.checklist.unsubmitted_reminder_draft.includes("王浩然"));
  assert.ok(!toggled.checklist.unsubmitted_reminder_draft.includes("张明远"));
});

test("M100 (#7) evaluateCrossSourceCareRadar enforces >=2 distinct categories within 14d (zero single-event noise)", () => {
  const fusedGraph = {
    student_summaries: [
      { student_id: "s1", name: "林同学", class_name: "703班", avg_score_rate: 72 },
      { student_id: "s2", name: "陈同学", class_name: "703班", avg_score_rate: 84 },
      { student_id: "s3", name: "吴同学", class_name: "703班", avg_score_rate: 68 },
    ],
    relationship_edges: [
      {
        student_a_id: "s1",
        student_a_name: "林同学",
        student_b_id: "s2",
        student_b_name: "陈同学",
        tone: "tense",
        relation_kind: "peer_interaction",
        relation_label: "同伴摩擦",
        summary: "午休因座位发生争吵",
        date: "2026-12-12",
      },
    ],
  };
  const trends = {
    silent_slippers: [
      {
        student_id: "s1",
        name: "林同学",
        class_name: "703班",
        delta_pct: -14,
        latest_date: "2026-12-13",
        reason: "均分由 86% 滑至 72%",
      },
    ],
  };
  const events = [
    // 林同学 hits 3 categories within 14d: attendance + score_slip + relation_friction -> PRIORITY!
    { event_id: "e1", student_ids: ["s1"], student_labels: ["林同学"], summary: "本周发烧请假两天", observed_on: "2026-12-10" },
    // 陈同学 ONLY hits 1 category (relation_friction) -> MUST NOT BE FLAGGED!
    // 吴同学 hits 2 categories, BUT one is 25 days old (outside 14d) -> MUST NOT BE FLAGGED!
    { event_id: "e2", student_ids: ["s3"], student_labels: ["吴同学"], summary: "今日缺交数学作业", observed_on: "2026-12-13" },
    { event_id: "e3", student_ids: ["s3"], student_labels: ["吴同学"], summary: "上月请假一天", observed_on: "2026-11-18" },
  ];

  const radar = m100.evaluateCrossSourceCareRadar({
    fusedGraph,
    trends,
    events,
    className: "703",
    nowMs: Date.parse("2026-12-14T12:00:00+08:00"),
  });

  assert.equal(radar.class_name, "703班");
  assert.equal(radar.flagged_count, 1);
  assert.equal(radar.priority_count, 1);
  assert.equal(radar.cards[0].name, "林同学");
  assert.equal(radar.cards[0].care_level, "priority");
  assert.equal(radar.cards[0].signal_categories.length, 3);
  assert.equal(radar.cards[0].talk_outline.length, 3);
  assert.ok(radar.cards[0].parent_icebreaker_draft.includes("林同学家长您好"));
});

test("M100 internal memory isolation & static wiring sentinels", () => {
  assert.equal(
    memGov.isUserVisibleMemoryRow({
      memory_id: "col_123",
      state: "active",
      content: "[通知收齐] 回执",
      memory: { kind: "notice_collection_checklist" },
    }),
    false,
  );
  assert.equal(
    memGov.isUserVisibleMemoryRow({
      memory_id: "temp-schedule-overrides-v1",
      state: "active",
      content: "overrides",
      memory: { kind: "temp_schedule_overrides" },
    }),
    false,
  );

  const indexTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(indexTs.includes('mode === "notice_collections"'));
  assert.ok(indexTs.includes('mode === "cross_source_care_radar"'));
  assert.ok(indexTs.includes('action === "notice_collection_create"'));
  assert.ok(indexTs.includes('action === "notice_collection_toggle"'));

  const homeTsx = fs.readFileSync(path.join(ROOT, "mobile/src/app/(tabs)/index.tsx"), "utf8");
  assert.ok(homeTsx.includes("NoticeCollectionSheet"));
  assert.ok(homeTsx.includes("CareRadarSheet"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 87);

  const notesTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(notesTs.includes("build_number: 87"));
});

console.log(`\nALL M100 TESTS PASSED (${passed}/${passed})`);
