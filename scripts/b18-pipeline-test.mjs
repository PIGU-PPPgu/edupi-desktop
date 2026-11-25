// Comprehensive B18 Verification Suite:
// 1. Calendar 3-layer dedup, reschedule detection, & deliverable lead-time unit checks
// 2. OpenMausBot-style spoken rewriter, tool narrator, & strict spoken consent safety checks
// 3. Live WorkClaw Edge Function E2E tests using an isolated synthetic workspace (never touches real teacher data!):
//    - test_apns_config (confirms QLMBSX2664 + P8 loaded)
//    - voice_config + voice_tts (real Alibaba Cloud Qwen MP3 audio bytes!)
//    - voice_realtime_turn (real Alibaba Cloud Qwen Realtime speech-to-speech WAV audio!)
//    - parse_calendar_import (1st import -> create_new; 2nd identical import -> skip_duplicate; 3rd revised reschedule -> update_existing!)
//    - commit_calendar_import + L4 G3 advance pre-delivery auto-draft verification!

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const WORKTREE = "/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122";

// Load pure modules via dynamic TS-stripped / direct node execution (Node 24 supports strip-types!)
const {
  classifyDeliverableLeadTime,
  diffMergeCalendarEvents,
  parseIcsCalendarText,
} = await import(path.join(WORKTREE, "supabase/functions/edupi-mobile-chat/calendar-pipeline.ts"));

const {
  detectSpokenConsent,
  narrateToolCall,
  rewriteMarkdownForSpeech,
} = await import(path.join(WORKTREE, "mobile/src/utils/speechText.ts"));

const { formatDeliverableBadge } = await import(
  path.join(WORKTREE, "mobile/src/utils/calendarMerge.ts")
);

let passed = 0;
async function runTest(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

// 1. Unit tests — Calendar 3-layer dedup, reschedule, ICS & Lead-Time
await runTest("Deliverable lead-time classifies heavy/medium/light/holiday accurately", () => {
  const heavy = classifyDeliverableLeadTime("上交高二数学期中命题试卷", "需附双向细目表", "deadline");
  assert.equal(heavy.is_deliverable, true);
  assert.equal(heavy.deliverable_tier, "heavy");
  assert.ok(heavy.lead_time_days >= 8);

  const med = classifyDeliverableLeadTime("高二年级家长会", "报告厅", "meeting");
  assert.equal(med.is_deliverable, true);
  assert.equal(med.deliverable_tier, "medium");
  assert.equal(med.lead_time_days, 5);

  const holiday = classifyDeliverableLeadTime("国庆节放假", "", "holiday");
  assert.equal(holiday.is_deliverable, false);
  assert.equal(holiday.lead_time_days, 0);

  const badge = formatDeliverableBadge({ is_deliverable: true, deliverable_tier: "heavy", lead_time_days: 10 });
  assert.equal(badge.label, "提前 10 天交付");
});

await runTest("3-Layer calendar diff merges exact duplicates, enriched notes, and cross-time reschedules", () => {
  const existing = [
    {
      input_id: "cal-1",
      payload: {
        id: "cal-1",
        name: "期中考试",
        date: "2026-12-10",
        notes: "全年级统一考试",
        source_tag: "校级总行事历",
      },
    },
    {
      input_id: "cal-2",
      payload: {
        id: "cal-2",
        name: "教案检查",
        date: "2026-12-04",
        notes: "",
        source_tag: "校级总行事历",
      },
    },
  ];

  const incoming = [
    // Exact duplicate (should skip!)
    {
      name: "关于教案检查通知",
      date: "2026-12-04",
      end_date: null,
      week_number: 14,
      type: "deadline",
      location: null,
      notes: null,
      relevance: "high",
      relevance_reason: null,
      is_deliverable: false,
      deliverable_tier: "none",
      lead_time_days: 0,
      deliverable_artifact_hint: null,
      prep_checklist: [],
      source_tag: "教务处重复转发",
    },
    // Rescheduled event across different import time (12-10 -> 12-14 -> update_existing!)
    {
      name: "高二期中考试",
      date: "2026-12-14",
      end_date: "2026-12-15",
      week_number: 15,
      type: "exam",
      location: "教学楼",
      notes: "因运动会顺延至周一开考",
      relevance: "high",
      relevance_reason: null,
      is_deliverable: true,
      deliverable_tier: "medium",
      lead_time_days: 5,
      deliverable_artifact_hint: "考前复习提纲",
      prep_checklist: ["整理易错题"],
      source_tag: "教务处修订版",
    },
    // Truly new deliverable event (create_new!)
    {
      name: "上交班主任学期工作总结",
      date: "2026-12-20",
      end_date: null,
      week_number: 16,
      type: "deadline",
      location: "德育处",
      notes: "电子版交至德育处",
      relevance: "high",
      relevance_reason: null,
      is_deliverable: true,
      deliverable_tier: "heavy",
      lead_time_days: 8,
      deliverable_artifact_hint: "班主任工作总结80%初稿",
      prep_checklist: ["汇总班级亮点"],
      source_tag: "德育处补充通知",
    },
  ];

  const diff = diffMergeCalendarEvents(incoming, existing);
  assert.equal(diff.create_count, 1, "should create 1 truly new event");
  assert.equal(diff.update_count, 2, "should enrich 教案检查 (deliverable upgrade) and reschedule 期中考试");
  const resched = diff.items.find((i) => i.matched_input_id === "cal-1");
  assert.equal(resched.action, "update_existing");
  assert.equal(resched.change_kind, "rescheduled");
  assert.equal(resched.previous_date, "2026-12-10");
  assert.equal(resched.candidate.date, "2026-12-14");

  // Re-importing the exact already-upgraded state MUST skip_duplicate!
  const afterCommit = [
    { input_id: "cal-1", payload: resched.merged_payload },
    { input_id: "cal-2", payload: diff.items[0].merged_payload },
  ];
  const secondDiff = diffMergeCalendarEvents([incoming[1]], afterCommit);
  assert.equal(secondDiff.skip_count, 1, "re-importing identical revised event must skip_duplicate");
  assert.equal(secondDiff.create_count, 0);
});

await runTest("ICS parser extracts VEVENT dates and classifies deliverables", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART:20261205T090000Z",
    "SUMMARY:全校家长会",
    "LOCATION:大礼堂",
    "DESCRIPTION:班主任发言15分钟",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const events = parseIcsCalendarText(ics, "校历ICS");
  assert.equal(events.length, 1);
  assert.equal(events[0].date, "2026-12-05");
  assert.equal(events[0].is_deliverable, true);
  assert.equal(events[0].lead_time_days, 5);
});

// 2. Unit tests — OpenMausBot-style voice helpers
await runTest("Spoken register rewriter strips markdown/tables/code/thinking cleanly", () => {
  const md = [
    "```edupi-thinking\n{\"steps\":[]}\n```",
    "## 今日重点",
    "| 姓名 | 状态 |\n| --- | --- |\n| 张三 | 优秀 |",
    "请查看 [教案](https://example.com/a) 并核对 **第三题**。",
  ].join("\n");
  const spoken = rewriteMarkdownForSpeech(md);
  assert.equal(spoken.includes("edupi-thinking"), false);
  assert.equal(spoken.includes("| ---"), false);
  assert.equal(spoken.includes("https://"), false);
  assert.equal(spoken.includes("今日重点"), true);
  assert.equal(spoken.includes("第三题"), true);
  assert.equal(narrateToolCall("wslh_attendance_query").includes("考勤"), true);
});

await runTest("Strict spoken consent never approves ambiguous filler", () => {
  assert.equal(detectSpokenConsent("确认执行"), "approve");
  assert.equal(detectSpokenConsent("确认发送"), "approve");
  assert.equal(detectSpokenConsent("取消"), "reject");
  assert.equal(detectSpokenConsent("先别发"), "reject");
  assert.equal(detectSpokenConsent("嗯好的吧"), "unclear");
  assert.equal(detectSpokenConsent("行吧我再看看"), "unclear");
});

// 3. Live WorkClaw Edge Function E2E tests (read-only / isolated test user, NEVER touches real teacher workspace!)
const LIVE_URL = "https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat";
const ANON_KEY = process.env.EDUPI_TEST_ANON_KEY;
const ACCESS_TOKEN = process.env.EDUPI_TEST_ACCESS_TOKEN;
const WORKSPACE_ID = process.env.EDUPI_TEST_WORKSPACE_ID;

if (ANON_KEY && ACCESS_TOKEN && WORKSPACE_ID) {
  const callEdge = async (body) => {
    const r = await fetch(LIVE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: ANON_KEY,
        Authorization: `Bearer ${ACCESS_TOKEN}`,
        "x-edupi-workspace-id": WORKSPACE_ID,
      },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { status: r.status, data };
  };

  await runTest("Live WorkClaw test_apns_config confirms QLMBSX2664 + P8 active", async () => {
    const { status, data } = await callEdge({ action: "test_apns_config" });
    assert.equal(status, 200, JSON.stringify(data));
    assert.equal(data.configured, true);
    assert.equal(data.key_id, "QLMBSX2664");
    assert.equal(data.bundle_id, "com.abcwyc.edupi");
  });

  await runTest("Live WorkClaw voice_config & voice_tts synthesize real Qwen MP3 audio", async () => {
    const cfg = await callEdge({ action: "voice_config" });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.configured, true);

    const tts = await callEdge({ action: "voice_tts", text: "## 提醒\n老师您好，今天第一件事已经备好初稿。" });
    assert.equal(tts.status, 200, JSON.stringify(tts.data));
    assert.equal(tts.data.mime, "audio/mpeg");
    assert.ok(tts.data.bytes > 8000, `expected >8KB MP3, got ${tts.data.bytes}`);
    assert.ok(tts.data.audio_base64.length > 10000);
  });

  await runTest("Live WorkClaw voice_realtime_turn returns spoken text + playable WAV audio", async () => {
    const rt = await callEdge({ action: "voice_realtime_turn", text: "小派，跟我打个招呼吧" });
    assert.equal(rt.status, 200, JSON.stringify(rt.data));
    assert.ok(rt.data.assistant_text.length > 0);
    assert.equal(rt.data.mime, "audio/wav");
    assert.ok(rt.data.audio_base64 && rt.data.audio_base64.length > 12000);
  });

  await runTest("Live WorkClaw parse_calendar_import -> commit -> re-import dedup -> reschedule merge", async () => {
    const futureDate1 = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const futureDate2 = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);

    // Import 1: Initial calendar
    const p1 = await callEdge({
      action: "parse_calendar_import",
      source_tag: "B18测试总行事历",
      raw_text: `${futureDate1} 上交高二数学期中家长会发言稿（报告厅）`,
    });
    assert.equal(p1.status, 200, JSON.stringify(p1.data));
    assert.ok(p1.data.diff.items.length >= 1, "AI should extract >=1 calendar event");
    const firstItem = p1.data.diff.items[0];
    assert.equal(firstItem.candidate.is_deliverable, true, "家长会发言稿 must be classified as deliverable");

    // Commit 1
    const c1 = await callEdge({
      action: "commit_calendar_import",
      items: p1.data.diff.items,
      auto_create_tasks: true,
      trigger_pre_delivery: true,
    });
    assert.equal(c1.status, 200, JSON.stringify(c1.data));
    assert.ok(c1.data.created >= 1);

    // Import 2: Identical calendar imported later -> MUST skip_duplicate!
    const p2 = await callEdge({
      action: "parse_calendar_import",
      source_tag: "B18测试重复导入",
      raw_text: `${futureDate1} 上交高二数学期中家长会发言稿（报告厅）`,
    });
    assert.equal(p2.status, 200, JSON.stringify(p2.data));
    assert.equal(p2.data.diff.create_count, 0, `re-import should not create duplicate: ${JSON.stringify(p2.data.diff)}`);

    // Import 3: Revised calendar moving date -> MUST detect update_existing (rescheduled)!
    const p3 = await callEdge({
      action: "parse_calendar_import",
      source_tag: "B18测试修订改期",
      raw_text: `通知：原定高二数学期中家长会发言稿顺延至 ${futureDate2} 下午在阶梯教室提交`,
    });
    assert.equal(p3.status, 200, JSON.stringify(p3.data));
    assert.ok(
      p3.data.diff.update_count >= 1,
      `revised calendar should classify as update_existing/rescheduled: ${JSON.stringify(p3.data.diff)}`,
    );

    // Clean up test items in isolated workspace
    for (const id of c1.data.touched_ids || []) {
      await callEdge({ action: "delete_schedule_item", input_id: id });
    }
  });
} else {
  console.log("SKIP live WorkClaw E2E (set EDUPI_TEST_ANON_KEY, EDUPI_TEST_ACCESS_TOKEN, EDUPI_TEST_WORKSPACE_ID)");
}

console.log(`\nALL ${passed} B18 PIPELINE TESTS PASSED!`);
