import assert from "node:assert/strict";
import test from "node:test";

import {
  extractColloquialDateIso,
  parseBatchHomeroomIntake,
  parseChineseSmallInt,
} from "./batch-intake.ts";
import { buildL5SignalActionKit } from "./l5-action-kits.ts";

const ROSTER = [
  { student_id: "stu_zs", name: "张三", class_name: "703班" },
  { student_id: "stu_ls", name: "李四", class_name: "703班" },
  { student_id: "stu_ww5", name: "王五", class_name: "703班" },
  { student_id: "stu_zl", name: "赵六", class_name: "703班" },
  { student_id: "stu_dup_703", name: "王伟", class_name: "703班" },
  { student_id: "stu_dup_704", name: "王伟", class_name: "704班" },
  { student_id: "stu_prefix_long", name: "张小明", class_name: "703班" },
  { student_id: "stu_prefix_short", name: "张小", class_name: "703班" },
];

test("M82-A: splits composite homeroom utterance into event, points, leave, duty substitute, and notice task", () => {
  // 2026-12-07 is Monday
  const res = parseBatchHomeroomIntake({
    text: "今天第三节 703 张三、李四上课讲话各扣 1 分，王五生病请假明天的值日换赵六顶上，教务处让周五前交安全承诺书",
    roster: ROSTER,
    nowIso: "2026-12-07",
    dutySlots: [
      { class_name: "703班", slot_index: 4, date: "2026-12-08", unit: "第2组", done: false },
    ],
  });

  assert.equal(res.external_send, false);
  assert.equal(res.parser_mode, "deterministic");

  const talkEvent = res.items.find(
    (i) => i.kind === "student_event" && (i.student_names || []).includes("张三"),
  );
  assert.ok(talkEvent, "should emit talking observation");
  assert.equal(talkEvent.class_name, "703班");
  assert.deepEqual(talkEvent.student_ids, ["stu_zs", "stu_ls"]);
  assert.equal(talkEvent.event_kind, "interaction");

  const pts = res.items.find((i) => i.kind === "points");
  assert.ok(pts, "should emit batch points deduction");
  assert.equal(pts.points_delta, -1);
  assert.deepEqual(pts.student_names, ["张三", "李四"]);
  assert.equal(pts.class_name, "703班");

  const leaveEv = res.items.find(
    (i) => i.kind === "student_event" && (i.student_names || []).includes("王五"),
  );
  assert.ok(leaveEv, "should emit sick leave observation for 王五");

  const duty = res.items.find((i) => i.kind === "duty_substitute");
  assert.ok(duty, "should emit duty substitute");
  assert.equal(duty.duty_date, "2026-12-08");
  assert.equal(duty.duty_slot_index, 4);
  assert.equal(duty.duty_absent_name, "王五");
  assert.equal(duty.duty_substitute_name, "赵六");
  assert.equal(duty.duty_fallback_to_task, false);

  const task = res.items.find((i) => i.kind === "task");
  assert.ok(task, "should emit notice deadline task");
  assert.equal(task.task_due_date, "2026-12-11"); // Friday
  assert.ok(task.group_notice_draft && task.group_notice_draft.includes("安全承诺书"));
});

test("M82-A: enforces cross-class same-name disambiguation when class is omitted and resolves when explicit", () => {
  const amb = parseBatchHomeroomIntake({
    text: "王伟上课走神扣1分",
    roster: ROSTER,
    nowIso: "2026-12-07",
  });
  assert.ok(amb.items.length >= 2);
  for (const it of amb.items) {
    assert.equal(it.needs_disambiguation, true);
    assert.equal(it.ambiguous_students?.length, 1);
    assert.equal(it.ambiguous_students?.[0].candidates.length, 2);
    assert.deepEqual(it.student_ids, []);
  }

  const exact = parseBatchHomeroomIntake({
    text: "704 王伟上课走神扣1分",
    roster: ROSTER,
    nowIso: "2026-12-07",
  });
  const ev = exact.items.find((i) => i.kind === "student_event");
  assert.ok(ev);
  assert.equal(ev.needs_disambiguation, false);
  assert.equal(ev.class_name, "704班");
  assert.deepEqual(ev.student_ids, ["stu_dup_704"]);
});

test("M82-A: prefers longer student name over overlapping prefix", () => {
  const res = parseBatchHomeroomIntake({
    text: "张小明今天默写满分加两分",
    roster: ROSTER,
    nowIso: "2026-12-07",
  });
  const pts = res.items.find((i) => i.kind === "points");
  assert.ok(pts);
  assert.deepEqual(pts.student_names, ["张小明"]);
  assert.deepEqual(pts.student_ids, ["stu_prefix_long"]);
  assert.equal(pts.points_delta, 2);
  const ev = res.items.find((i) => i.kind === "student_event");
  assert.equal(ev?.event_kind, "learning");
});

test("M82-A: supports group points, Chinese small numerals, and mentor check-in", () => {
  assert.equal(parseChineseSmallInt("两"), 2);
  assert.equal(parseChineseSmallInt("十五"), 15);
  assert.equal(parseChineseSmallInt("10"), 10);

  const res = parseBatchHomeroomIntake({
    text: "703班第三组早读表现好全组加三分；师徒结对张三帮李四讲第12题",
    roster: ROSTER,
    nowIso: "2026-12-07",
    groupNamesByClass: { "703班": ["第1组", "第2组", "第3组"] },
    mentorEnabled: true,
  });
  const grpPts = res.items.find((i) => i.kind === "points" && i.points_scope === "group");
  assert.ok(grpPts);
  assert.equal(grpPts.points_target, "第3组");
  assert.equal(grpPts.points_delta, 3);

  const mentor = res.items.find((i) => i.kind === "mentor_checkin");
  assert.ok(mentor);
  assert.equal(mentor.mentor_question_ref, "第12题");
  assert.deepEqual(mentor.student_names, ["张三", "李四"]);
});

test("M82-A: colloquial date parsing and duty missing-slot fallback warning", () => {
  const fri = extractColloquialDateIso("周五下班前提交汇总表", "2026-12-07");
  assert.equal(fri?.iso, "2026-12-11");
  assert.equal(fri?.timeLabel, "17:30");

  const nextTue = extractColloquialDateIso("下周二 16:30 开会", "2026-12-07");
  assert.equal(nextTue?.iso, "2026-12-15");
  assert.equal(nextTue?.timeLabel, "16:30");

  const dutyRes = parseBatchHomeroomIntake({
    text: "明天值日张三替李四",
    roster: ROSTER,
    nowIso: "2026-12-07",
    dutySlots: [],
  });
  const duty = dutyRes.items.find((i) => i.kind === "duty_substitute");
  assert.ok(duty);
  assert.equal(duty.duty_substitute_name, "张三");
  assert.equal(duty.duty_absent_name, "李四");
  assert.equal(duty.duty_fallback_to_task, true);
  assert.ok(duty.warnings?.some((w) => w.includes("自动转为待办")));
});

test("M82-A: pure chatter yields zero fabricated items", () => {
  const res = parseBatchHomeroomIntake({
    text: "今天天气真不错，中午阳光很好",
    roster: ROSTER,
    nowIso: "2026-12-07",
  });
  assert.equal(res.items.length, 0);
  assert.ok(res.unparsed_clauses.length >= 1);
});

test("M82-B: distinguishes parents_group notices from teacher_self forms", () => {
  const parentKit = buildL5SignalActionKit({
    source_kind: "dingtalk",
    title: "德育处通知：收齐安全承诺书签字回执",
    summary: "请各班班主任本周五前收齐家长签字",
    due_date: "2026-12-11",
    due_time: "17:00",
    todayIso: "2026-12-07",
  });
  assert.equal(parentKit.audience, "parents_group");
  assert.equal(parentKit.kind, "school_notice");
  assert.equal(parentKit.external_send, false);
  assert.ok(parentKit.draft_text?.includes("各位家长好"));
  assert.ok(parentKit.deliverables.includes("安全承诺书"));

  const teacherKit = buildL5SignalActionKit({
    source_kind: "dingtalk",
    title: "教务处通知：报送七年级数学教学计划汇总表",
    summary: "请各位老师提交本学期教学进度表",
    due_date: "2026-12-08",
    todayIso: "2026-12-07",
  });
  assert.equal(teacherKit.audience, "teacher_self");
  assert.equal(teacherKit.kind, "file_submit");
  assert.ok(teacherKit.draft_text?.includes("老师您好"));
  assert.ok(!teacherKit.draft_text?.includes("各位家长好"));
});

test("M82-B: handles overdue dingtalk, desktop_folder class_prep, and zhixue exam_review signals", () => {
  const overdueKit = buildL5SignalActionKit({
    source_kind: "dingtalk",
    title: "钉钉待办：提交阶段质量分析表",
    summary: "教务处汇总",
    due_date: "2026-12-05",
    raw_context_json: { overdue: true, provider: "dingtalk" },
    todayIso: "2026-12-07",
  });
  assert.equal(overdueKit.is_overdue, true);
  assert.equal(overdueKit.kind, "overdue_followup");
  assert.equal(overdueKit.deadline_label, "已逾期 2 天（12-05）");
  assert.equal(overdueKit.task_preset.due_date, "2026-12-07");
  assert.ok(overdueKit.draft_title?.includes("补交"));

  const folderKit = buildL5SignalActionKit({
    source_kind: "desktop_folder",
    action_kind: "class_prep",
    title: "本机新文件：一元一次方程讲义",
    summary: "Desktop · PDF · 412 KB",
    due_date: "2026-12-07",
    todayIso: "2026-12-07",
  });
  assert.equal(folderKit.kind, "class_prep");
  assert.equal(folderKit.audience, "teacher_self");
  assert.equal(folderKit.deadline_label, "今日截止");

  const zxKit = buildL5SignalActionKit({
    source_kind: "zhixue",
    action_kind: "exam_review",
    title: "12月周测薄弱知识点汇总",
    summary: "含3个高错题点",
    due_date: null,
    todayIso: "2026-12-07",
  });
  assert.equal(zxKit.kind, "exam_review");
  assert.equal(zxKit.external_send, false);
  assert.ok(zxKit.checklist.length >= 2);
});
