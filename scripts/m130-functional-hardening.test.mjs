import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildProactiveFactSnapshot,
  defaultProactiveAgentState,
} from "../supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts";
import { mapHeadlessRunToJobView } from "../supabase/functions/edupi-mobile-chat/event-bus.ts";
import { getBeijingWeekStartIso } from "../supabase/functions/edupi-mobile-chat/temp-schedule-override.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("M130: proactive engine honors temp schedule cancel & swap overrides (never nags cancelled class)", () => {
  // Wednesday 2026-12-16 07:30 CST -> Beijing weekday = 3; Period 2 starts 08:50 CST (~1.33h ahead)
  const nowMs = Date.parse("2026-12-16T07:30:00+08:00");
  const weekStart = getBeijingWeekStartIso(nowMs);
  const state = defaultProactiveAgentState("2026-12-16");
  const policy = {
    quietHoursEnabled: false,
    domains: {
      g1_prep: true,
      g2_followup: false,
      g3_admin: false,
      g4_reflection: false,
      g5_parent: false,
    },
  };
  const baseInputs = [
    {
      input_id: "tt-wed-p2",
      input_kind: "timetable",
      payload: {
        day_of_week: 3,
        period: 2,
        subject: "数学",
        class_name: "703班",
        notes: "一元一次方程",
      },
    },
    {
      input_id: "tt-thu-p3",
      input_kind: "timetable",
      payload: {
        day_of_week: 4,
        period: 3,
        subject: "英语",
        class_name: "705班",
        notes: "Unit 5 阅读",
      },
    },
  ];

  // 1) Without overrides, Wed P2 Math is surfaced
  const baseline = buildProactiveFactSnapshot({
    nowMs,
    state,
    policy,
    tasks: [],
    educationInputs: baseInputs,
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
    tempScheduleOverrides: [],
  });
  assert.equal(baseline.novel_items.length, 1);
  assert.match(baseline.novel_items[0].title, /703班 数学/);

  // 2) Cancel Wed P2 -> ZERO stale class reminders!
  const cancelled = buildProactiveFactSnapshot({
    nowMs,
    state,
    policy,
    tasks: [],
    educationInputs: baseInputs,
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
    tempScheduleOverrides: [
      {
        override_id: "ov-cancel-1",
        week_start: weekStart,
        kind: "cancel",
        day_of_week: 3,
        period: 2,
        note: "学校活动停课",
        created_at: new Date(nowMs).toISOString(),
      },
    ],
  });
  assert.equal(cancelled.novel_items.filter((i) => i.kind === "class").length, 0);

  // 3) Swap Wed P2 with Thu P3 -> surfaces 705班 英语 with [本周对调] badge instead of 703班 数学!
  const swapped = buildProactiveFactSnapshot({
    nowMs,
    state,
    policy,
    tasks: [],
    educationInputs: baseInputs,
    studentEvents: [],
    inboxSignals: [],
    safetySignals: [],
    recentReminders: [],
    workCases: [],
    tempScheduleOverrides: [
      {
        override_id: "ov-swap-1",
        week_start: weekStart,
        kind: "swap",
        day_of_week: 3,
        period: 2,
        target_day_of_week: 4,
        target_period: 3,
        created_at: new Date(nowMs).toISOString(),
      },
    ],
  });
  const swappedClass = swapped.novel_items.find((i) => i.kind === "class");
  assert.ok(swappedClass, "swapped slot should appear for today");
  assert.match(swappedClass.title, /\[本周对调\].*705班 英语/);
  assert.doesNotMatch(swappedClass.title, /703班 数学/);
});

test("M130: event-bus mapHeadlessRunToJobView exposes auto:* silent drafts for 1-tap rendering", () => {
  const autoRow = {
    run_id: "auto-classroo-1234abcd",
    capability_id: "auto:classroom_recording_reviewed",
    title: "课后分层作业草稿：一元一次方程",
    class_name: "703班",
    subject: "数学",
    status: "completed",
    deliverables_json: [
      {
        title: "课后分层作业草稿：一元一次方程",
        format: "md",
        preview_excerpt: "本节卡壳点：移项变号漏乘分母，建议今晚布置 3 道基础 + 2 道变式。",
        ready_for_one_tap_render: true,
      },
    ],
    updated_at: "2026-12-16T08:00:00Z",
  };
  const view = mapHeadlessRunToJobView(autoRow);
  assert.equal(view.job_kind, "classroom_recording_reviewed");
  assert.equal(view.capability_id, "auto:classroom_recording_reviewed");
  assert.ok(view.deliverable, "auto:* silent draft must preserve deliverable instead of returning null");
  assert.equal(view.deliverable.format, "md");
  assert.equal(view.deliverable.ready_for_one_tap_render, true);
  assert.match(view.deliverable.preview_excerpt, /移项变号/);
});

test("M130: l5-morning-desk wires temp schedule overrides and removes stale Jyeoo/21cnjy hardcoding", () => {
  const src = readRel("supabase/functions/edupi-mobile-chat/l5-morning-desk.ts");
  assert.match(src, /loadTempScheduleOverridesFromDb/);
  assert.match(src, /applyTempScheduleOverrides/);
  assert.match(src, /extractTimetableSlotsFromEducationRows/);
  assert.doesNotMatch(src, /调用菁优网（jyeoo_question_bank）/);
  assert.doesNotMatch(src, /调用 21世纪教育（cn21jy_edu_resource）/);
});

test("M130: mobile chat.tsx ingests extraImageUris and HeadlessJobsBanner supports auto:* drafts + local PDF fallback", () => {
  const chatSrc = readRel("mobile/src/app/chat.tsx");
  assert.match(chatSrc, /extraImageUris\?: string/);
  assert.match(chatSrc, /params\.extraImageUris/);
  assert.match(chatSrc, /sourceLabel: '续拍'/);

  const jobsSrc = readRel("mobile/src/api/headlessJobs.ts");
  assert.match(jobsSrc, /j\.capability_id\.startsWith\('auto:'\)/);

  const bannerSrc = readRel("mobile/src/components/HeadlessJobsBanner.tsx");
  assert.match(bannerSrc, /exportArtifactPdfAndShare/);
  assert.match(bannerSrc, /handlePromoteAutoDraft/);
  assert.match(bannerSrc, /一键排 PDF/);
  assert.doesNotMatch(bannerSrc, /暂未生成独立可打印附件/);
});
