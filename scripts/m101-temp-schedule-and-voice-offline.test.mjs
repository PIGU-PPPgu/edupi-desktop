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

const tempSched = loadTsModule("supabase/functions/edupi-mobile-chat/temp-schedule-override.ts");
const memGov = loadTsModule("supabase/functions/edupi-mobile-chat/agent-memory-governance.ts");
const offlineDrafts = loadTsModule("mobile/src/utils/offlineVoiceDrafts.ts", {
  "expo-file-system": {
    Directory: class {},
    File: class {},
    Paths: { document: "/tmp" },
  },
});

let passed = 0;

// 1. #9 Natural language parsing, non-destructive apply, and strict auto-reset next Monday
{
  // Wednesday 2026-12-16 10:00 CST (Week Monday = 2026-12-14, Next Monday = 2026-12-21)
  const wedNow = Date.parse("2026-12-16T02:00:00Z");
  assert.equal(tempSched.getBeijingWeekStartIso(wedNow), "2026-12-14");
  assert.equal(tempSched.getNextBeijingMondayIso(wedNow), "2026-12-21");

  const swapRes = tempSched.parseNaturalTempScheduleOverride("周三第2节和周五第4节对调", wedNow);
  assert.equal(swapRes.ok, true);
  assert.equal(swapRes.item.kind, "swap");
  assert.equal(swapRes.item.day_of_week, 3);
  assert.equal(swapRes.item.period, 2);
  assert.equal(swapRes.item.target_day_of_week, 5);
  assert.equal(swapRes.item.target_period, 4);

  const subRes = tempSched.parseNaturalTempScheduleOverride("明天第3节帮代702班数学", wedNow);
  assert.equal(subRes.ok, true);
  assert.equal(subRes.item.kind, "substitute");
  assert.equal(subRes.item.day_of_week, 4); // Tomorrow from Wednesday is Thursday
  assert.equal(subRes.item.period, 3);
  assert.equal(subRes.item.class_name, "702班");
  assert.equal(subRes.item.subject, "数学");

  const examRes = tempSched.parseNaturalTempScheduleOverride("周四第1节期中考试停课", wedNow);
  assert.equal(examRes.ok, true);
  assert.equal(examRes.item.kind, "exam");
  assert.equal(examRes.item.day_of_week, 4);
  assert.equal(examRes.item.period, 1);

  const baseSlots = [
    { input_id: "s1", day_of_week: 3, period: 2, subject: "数学", class_name: "703班" },
    { input_id: "s2", day_of_week: 5, period: 4, subject: "英语", class_name: "703班" },
    { input_id: "s3", day_of_week: 4, period: 1, subject: "数学", class_name: "703班" },
  ];

  // Apply this week -> swap moves s1 to Fri P4 & s2 to Wed P2, exam cancels Thu P1, sub adds Thu P3
  const thisWeek = tempSched.applyTempScheduleOverrides(
    baseSlots,
    [swapRes.item, subRes.item, examRes.item],
    wedNow,
  );
  assert.equal(thisWeek.active_overrides.length, 3);
  const movedS1 = thisWeek.slots.find((s) => s.input_id === "s1");
  assert.equal(movedS1.day_of_week, 5);
  assert.equal(movedS1.period, 4);
  assert.equal(movedS1.override_badge, "本周对调");
  const cancelledThu1 = thisWeek.slots.find((s) => s.input_id === "s3");
  assert.equal(cancelledThu1.is_cancelled, true);
  assert.equal(thisWeek.teaching_slots.some((s) => s.input_id === "s3"), false);
  assert.equal(
    thisWeek.teaching_slots.some((s) => s.day_of_week === 4 && s.period === 3 && s.class_name === "702班"),
    true,
  );
  // Permanent baseSlots NEVER mutated!
  assert.equal(baseSlots[0].day_of_week, 3);
  assert.equal(baseSlots[0].period, 2);

  // Next Monday (2026-12-21 09:00 CST): ALL last-week overrides auto-expire with ZERO effect!
  const nextMonNow = Date.parse("2026-12-21T01:00:00Z");
  const nextWeek = tempSched.applyTempScheduleOverrides(
    baseSlots,
    [swapRes.item, subRes.item, examRes.item],
    nextMonNow,
  );
  assert.equal(nextWeek.active_overrides.length, 0);
  assert.equal(nextWeek.expired_ignored_count, 3);
  assert.equal(nextWeek.slots.find((s) => s.input_id === "s1").day_of_week, 3);
  assert.equal(nextWeek.teaching_slots.length, 3);

  // Memory isolation check: temp-schedule-overrides-v1 is strictly hidden from teacher memory list
  assert.equal(
    memGov.isUserVisibleMemoryRow({
      memory_id: tempSched.TEMP_SCHEDULE_OVERRIDES_MEMORY_ID,
      memory: { kind: tempSched.TEMP_SCHEDULE_OVERRIDES_KIND },
    }),
    false,
  );
  console.log("PASS M101 (#9) temp schedule parser, non-destructive apply, next-Monday auto-reset & memory isolation");
  passed += 1;
}

// 2. #10 Offline voice draft queue pure helpers + Python voice relay syntax & 4 new tools wiring
{
  let items = [];
  items = offlineDrafts.upsertOfflineVoiceDraft(items, {
    draft_id: "d1",
    workspace_id: "ws-a",
    kind: "audio",
    text: "",
    audio_uri: "file:///doc/d1.m4a",
    created_at: "2026-12-14T10:00:00Z",
  });
  items = offlineDrafts.upsertOfflineVoiceDraft(items, {
    draft_id: "d2",
    workspace_id: "ws-b",
    kind: "text",
    text: "林宇航默写全对加1分",
    created_at: "2026-12-14T10:05:00Z",
  });
  items = offlineDrafts.upsertOfflineVoiceDraft(items, {
    draft_id: "d3",
    workspace_id: "ws-a",
    kind: "text",
    text: "周明远帮陈思琪讲通全等三角形各加2分",
    created_at: "2026-12-14T10:08:00Z",
  });
  const wsA = offlineDrafts.filterOfflineVoiceDraftsByWorkspace(items, "ws-a");
  assert.equal(wsA.length, 2);
  assert.equal(wsA[0].draft_id, "d3");
  const afterDel = offlineDrafts.removeOfflineVoiceDraft(items, "d1");
  assert.equal(offlineDrafts.filterOfflineVoiceDraftsByWorkspace(afterDel, "ws-a").length, 1);

  // Compile-check Python voice relay script in memory (zero syntax errors, no __pycache__ writes)
  const relayPath = path.join(ROOT, "scripts/edupi-voice-relay.py");
  execFileSync(
    "python3",
    ["-B", "-c", "import sys\nfor p in sys.argv[1:]:\n  with open(p, encoding='utf-8') as f: compile(f.read(), p, 'exec')\n", relayPath],
    { stdio: "pipe" },
  );
  const relaySrc = fs.readFileSync(relayPath, "utf8");
  for (const sym of [
    "get_preclass_brief_and_trends",
    "voice_quick_dispatch_multi_student",
    "check_care_radar_and_collections",
    "manage_temp_schedule_override",
    "agent-execution-prefs-v1",
    "temp-schedule-overrides-v1",
    "mode=class_trends_and_preclass",
    "action\": \"voice_multi_student_parse\"",
    "mode=cross_source_care_radar",
    "action\": \"temp_schedule_override_mutate\"",
  ]) {
    assert.ok(relaySrc.includes(sym), `edupi-voice-relay.py missing ${sym}`);
  }
  console.log("PASS M101 (#10) offline voice draft queue & Python voice relay syntax + 4 new tool integrations");
  passed += 1;
}

// 3. Static wiring sentinels across cloud, mobile, app.json >= 88 & releaseNotes.ts
{
  const indexSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  const trendsSrc = fs.readFileSync(
    path.join(ROOT, "supabase/functions/edupi-mobile-chat/class-trends-and-brief.ts"),
    "utf8",
  );
  const apiSrc = fs.readFileSync(path.join(ROOT, "mobile/src/api/l4AndSpace.ts"), "utf8");
  const schedSrc = fs.readFileSync(path.join(ROOT, "mobile/src/app/schedule.tsx"), "utf8");
  const voiceSheetSrc = fs.readFileSync(
    path.join(ROOT, "mobile/src/components/VoiceMultiStudentSheet.tsx"),
    "utf8",
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  const relNotesSrc = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");

  assert.ok(indexSrc.includes('mode === "temp_schedule_overrides"'));
  assert.ok(indexSrc.includes('action === "temp_schedule_override_mutate"'));
  assert.ok(trendsSrc.includes("applyTempScheduleOverrides"));
  assert.ok(apiSrc.includes("fetchTempScheduleOverrides"));
  assert.ok(apiSrc.includes("mutateTempScheduleOverrideApi"));
  assert.ok(schedSrc.includes("TempScheduleOverrideSheet"));
  assert.ok(schedSrc.includes("本周临时调课"));
  assert.ok(voiceSheetSrc.includes("saveOfflineAudioVoiceDraft"));
  assert.ok(voiceSheetSrc.includes("saveOfflineTextVoiceDraft"));
  assert.ok(voiceSheetSrc.includes("离线语音草稿箱"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 88, "buildNumber should be >= 88");
  assert.ok(relNotesSrc.includes("build_number: 88"));
  console.log("PASS M101 static wiring sentinels across Cloud, Voice Relay, Mobile & Build 88 metadata");
  passed += 1;
}

console.log(`\nALL M101 TESTS PASSED (${passed}/3)`);
