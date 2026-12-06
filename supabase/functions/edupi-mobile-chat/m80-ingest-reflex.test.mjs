import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildDefaultStudioFromRoster,
  reconfigureSeatingLayout,
} from "./classroom-studios.ts";
import {
  appendReflexEvidenceToCommentsState,
  classifyEventPolarity,
  evaluateDocumentIntakeReflex,
  evaluateDutyReflex,
  evaluateMentorCheckinReflex,
  evaluatePointsReflex,
  evaluateStudentEventReflex,
  extractDeadlineIsoFromText,
  findBestSeatingSwapsForStudents,
  formatExternalServicesPromptBlock,
} from "./ingest-reflex.ts";

function makeSixStudentSeating() {
  const roster = ["小明", "小红", "小刚", "小芳", "小强", "小丽"];
  const base = buildDefaultStudioFromRoster("七年级1班", "seating", roster);
  const students = base.students;
  // 小刚 / 小芳 high self-control
  students[2].selfControl = 0.85;
  students[3].selfControl = 0.82;
  students[0].talkative = 0.78;
  students[1].talkative = 0.76;
  // 3 groups of 2 -> (小明,小红), (小刚,小芳), (小强,小丽)
  return reconfigureSeatingLayout(base, {
    layoutMode: "desk",
    colsPerRow: 3,
    groupSize: 2,
    mode: "preserve",
  });
}

test("classifyEventPolarity distinguishes concern, positive, neutral, and improvement contrasts", () => {
  assert.equal(classifyEventPolarity("数学课同桌讲话两次"), "concern");
  assert.equal(classifyEventPolarity("主动帮同学讲题，思路清晰"), "positive");
  assert.equal(classifyEventPolarity("今天发了期中卷子"), "neutral");
  assert.equal(classifyEventPolarity("以前走神但今天很专注"), "positive");
});

test("first-time isolated observation returns quiet (zero spam)", () => {
  const res = evaluateStudentEventReflex({
    eventId: "e1",
    className: "七年级1班",
    studentNames: ["小明"],
    summary: "英语课偶尔走神一次",
    observedOn: "2026-12-06",
    recentEvents: [],
    nowIso: "2026-12-06",
  });
  assert.equal(res.level, "quiet");
  assert.equal(res.proposals.length, 0);
  assert.equal(res.external_send, false);
});

test("repeated same-desk talking triggers action with Top-2 seating swaps and 先扬后抑 parent drafts", () => {
  const seating = makeSixStudentSeating();
  const seatingSnapshot = JSON.stringify(seating);
  const res = evaluateStudentEventReflex({
    eventId: "e3",
    className: "七年级1班",
    studentNames: ["小明", "小红"],
    summary: "数学课再次和同桌讲话影响听课",
    observedOn: "2026-12-06",
    recentEvents: [
      {
        event_id: "e3",
        summary: "数学课再次和同桌讲话影响听课",
        observed_on: "2026-12-06",
        student_labels: ["小明", "小红"],
      },
      {
        event_id: "e2",
        summary: "自习课交头接耳聊天",
        observed_on: "2026-12-03",
        student_labels: ["小明", "小红"],
      },
      {
        event_id: "e_pos",
        summary: "主动帮同学讲题",
        observed_on: "2026-12-01",
        student_labels: ["小明"],
      },
    ],
    seatingState: seating,
    nowIso: "2026-12-06",
  });

  // Pure function must not mutate caller seating state
  assert.equal(JSON.stringify(seating), seatingSnapshot);
  assert.equal(res.level, "action");
  assert.equal(res.external_send, false);
  assert.ok(res.headline.includes("同桌"), `unexpected headline: ${res.headline}`);
  assert.ok(res.seating_swaps && res.seating_swaps.length === 2, "expected Top-2 swap suggestions");
  assert.ok(res.seating_swaps[0].delta_balance > 0, "expected positive balance delta");
  assert.ok(res.parent_drafts && res.parent_drafts.length === 2, "expected gentle + objective drafts");
  assert.equal(res.parent_drafts[0].tone, "gentle");
  assert.equal(res.parent_drafts[1].tone, "objective");
  assert.ok(
    res.parent_drafts[0].body.includes("主动帮同学讲题"),
    `gentle draft must weave positive anchor: ${res.parent_drafts[0].body}`,
  );
  assert.ok(res.proposals.some((p) => p.kind === "swap_seating_pair"));
  assert.ok(res.proposals.some((p) => p.kind === "create_followup_task"));
  assert.ok(res.proposals.some((p) => p.kind === "append_comment_evidence"));
});

test("seating swap solver skips locked students", () => {
  const seating = makeSixStudentSeating();
  seating.lockedNames = ["小明", "小刚"];
  const analysis = findBestSeatingSwapsForStudents(seating, "七年级1班", ["小明", "小红"]);
  assert.equal(analysis.relation, "same_desk");
  assert.ok(analysis.swaps.length >= 1);
  for (const s of analysis.swaps) {
    assert.notEqual(s.src_name, "小明");
    assert.notEqual(s.dst_name, "小刚");
  }
});

test("repeated positive event returns nudge with praise draft and points proposal", () => {
  const res = evaluateStudentEventReflex({
    eventId: "p2",
    className: "七年级1班",
    studentNames: ["小芳"],
    summary: "课后主动帮同学讲题非常耐心",
    observedOn: "2026-12-06",
    recentEvents: [
      { event_id: "p1", summary: "数学小测满分，书写工整", observed_on: "2026-12-02", student_labels: ["小芳"] },
    ],
    nowIso: "2026-12-06",
  });
  assert.equal(res.level, "nudge");
  assert.equal(res.parent_drafts?.[0]?.tone, "praise");
  assert.ok(res.proposals.some((p) => p.kind === "award_points_delta"));
});

test("points reflex triggers action on 3 deductions and nudge on 3 praises within 14d", () => {
  const negState = {
    logs: [
      { id: "1", time: "2026-12-06T09:00:00+08:00", target: "小明", targets: ["小明"], delta: -1, reason: "课堂提醒", kind: "student" },
      { id: "2", time: "2026-12-04T09:00:00+08:00", target: "小明", targets: ["小明"], delta: -1, reason: "作业缺交", kind: "student" },
      { id: "3", time: "2026-12-01T09:00:00+08:00", target: "小明", targets: ["小明"], delta: -1, reason: "迟到", kind: "student" },
    ],
  };
  const neg = evaluatePointsReflex({
    className: "七年级1班",
    scope: "student",
    target: "小明",
    delta: -1,
    reason: "课堂提醒",
    pointsState: negState,
    recentPositiveEvent: "值日认真负责",
    nowIso: "2026-12-06",
  });
  assert.equal(neg.level, "action");
  assert.ok(neg.parent_drafts?.[0]?.body.includes("值日认真负责"));

  const posState = {
    logs: [
      { id: "1", time: "2026-12-06T09:00:00+08:00", target: "小红", targets: ["小红"], delta: 2, reason: "作业优秀", kind: "student" },
      { id: "2", time: "2026-12-03T09:00:00+08:00", target: "小红", targets: ["小红"], delta: 2, reason: "互助讲题", kind: "student" },
      { id: "3", time: "2026-12-02T09:00:00+08:00", target: "小红", targets: ["小红"], delta: 2, reason: "主动发言", kind: "student" },
    ],
  };
  const pos = evaluatePointsReflex({
    className: "七年级1班",
    scope: "student",
    target: "小红",
    delta: 2,
    reason: "作业优秀",
    pointsState: posState,
    nowIso: "2026-12-06",
  });
  assert.equal(pos.level, "nudge");
  assert.equal(pos.parent_drafts?.[0]?.tone, "praise");
});

test("mentor checkin reflex detects repeated misses (action) and steady positive streak (nudge)", () => {
  const miss = evaluateMentorCheckinReflex({
    className: "七年级1班",
    groupIndex: 0,
    label: "未完成提问",
    actorName: "小明",
    partnerName: "小刚",
    delta: -1,
    mentorState: {
      logs: [
        { date: "2026-12-06", groupIndex: 0, label: "未完成提问", actorName: "小明", partnerName: "小刚", delta: -1 },
        { date: "2026-12-03", groupIndex: 0, label: "敷衍打卡", actorName: "小明", partnerName: "小刚", delta: -1 },
      ],
    },
    nowIso: "2026-12-06",
  });
  assert.equal(miss.level, "action");
  assert.ok(miss.proposals.some((p) => p.kind === "create_followup_task"));

  const good = evaluateMentorCheckinReflex({
    className: "七年级1班",
    groupIndex: 1,
    label: "错题互讲",
    actorName: "小芳",
    partnerName: "小丽",
    topic: "一元一次方程",
    delta: 1,
    pointsSynced: false,
    mentorState: {
      logs: [
        { date: "2026-12-06", groupIndex: 1, label: "错题互讲", actorName: "小芳", partnerName: "小丽", delta: 1 },
        { date: "2026-12-04", groupIndex: 1, label: "错题互讲", actorName: "小芳", partnerName: "小丽", delta: 1 },
        { date: "2026-12-01", groupIndex: 1, label: "徒弟提问", actorName: "小芳", partnerName: "小丽", delta: 1 },
      ],
    },
    nowIso: "2026-12-06",
  });
  assert.equal(good.level, "nudge");
  assert.ok(good.proposals.some((p) => p.kind === "award_points_delta"));
});

test("duty reflex surfaces Friday spread >= 2 with swap unit hint", () => {
  const dutyState = {
    units: ["第 1 组", "第 2 组"],
    prevTotal: {},
    prevFriday: {},
    slots: [
      { week: 1, dayIndex: 4, date: "2026-12-04", weekday: "周五", isHeavy: true, unit: "第 1 组", assignments: [], done: true, note: "" },
      { week: 2, dayIndex: 4, date: "2026-12-11", weekday: "周五", isHeavy: true, unit: "第 1 组", assignments: [], done: false, note: "" },
      { week: 1, dayIndex: 0, date: "2026-11-30", weekday: "周一", isHeavy: false, unit: "第 2 组", assignments: [], done: true, note: "" },
    ],
  };
  const res = evaluateDutyReflex({
    className: "七年级1班",
    slotIndex: 0,
    done: true,
    dutyState,
    nowIso: "2026-12-06",
  });
  assert.equal(res.level, "nudge");
  assert.ok(res.summary.includes("第 1 组") && res.summary.includes("第 2 组"));
});

test("document intake reflex extracts notice deadline + deliverables and ignores regular worksheet", () => {
  assert.equal(extractDeadlineIsoFromText("请于12月10日前上交", "2026-12-06")?.iso, "2026-12-10");
  assert.equal(extractDeadlineIsoFromText("明天上午前交齐", "2026-12-06")?.iso, "2026-12-07");

  const notice = evaluateDocumentIntakeReflex({
    title: "关于秋季运动会报名的通知",
    text: "请各班班主任于12月10日前上交运动会报名表和安全承诺书，逾期不候。",
    className: "七年级1班",
    nowIso: "2026-12-06",
  });
  assert.equal(notice.level, "action");
  assert.equal(notice.parent_drafts?.[0]?.tone, "group_notice");
  assert.equal(notice.proposals[0]?.kind, "create_followup_task");
  assert.equal(notice.proposals[0]?.payload.due_date, "2026-12-10");
  assert.ok(notice.facts.some((f) => f.includes("报名表") && f.includes("安全承诺书")));

  const score = evaluateDocumentIntakeReflex({
    title: "七年级1班月考成绩单",
    text: "总分 平均分 班级排名 及格率 优秀率 得分率 汇总如下",
    nowIso: "2026-12-06",
  });
  assert.equal(score.level, "nudge");

  const ws = evaluateDocumentIntakeReflex({
    title: "一元一次方程随堂测",
    text: "一、选择题 二、填空题 三、解答题 参考答案略",
    nowIso: "2026-12-06",
  });
  assert.equal(ws.level, "quiet");
});

test("formatExternalServicesPromptBlock handles both unbound and bound workspaces cleanly", () => {
  const unbound = formatExternalServicesPromptBlock({
    questionBanks: [
      { id: "jyeoo", label: "菁优网", connected: false },
      { id: "cn21jy", label: "21世纪教育", connected: false },
    ],
    zhixueConnected: false,
    zhixueSnapshotCount: 0,
    hasWslhToken: false,
  });
  assert.match(unbound, /均未绑定/);
  assert.match(unbound, /不要空跑报错/);
  assert.match(unbound, /AI 拟题，发前请核对/);

  const bound = formatExternalServicesPromptBlock({
    questionBanks: [
      { id: "jyeoo", label: "菁优网", connected: true, enabled: true },
      { id: "cn21jy", label: "21世纪教育", connected: false },
    ],
    zhixueConnected: true,
    zhixueSnapshotCount: 4,
    hasWslhToken: true,
  });
  assert.match(bound, /已绑定 菁优网/);
  assert.match(bound, /近 30 天旧卷避重/);
  assert.match(bound, /云端快照 4 份/);
});

test("appendReflexEvidenceToCommentsState is idempotent and upgrades richness", () => {
  const base = buildDefaultStudioFromRoster("七年级1班", "comments", ["小明", "小红"]);
  const st0 = base.students[0];
  st0.richness = "偏少";
  st0.evidence = { events: ["旧记录1"] };

  const r1 = appendReflexEvidenceToCommentsState(base, {
    studentNames: ["小明"],
    bullet: "[班务亮点 2026-12-06] 主动帮同学讲题",
  });
  assert.equal(r1.touchedStudents, 1);
  assert.equal(r1.state.students[0].richness, "适中");

  const r2 = appendReflexEvidenceToCommentsState(r1.state, {
    studentNames: ["小明"],
    bullet: "[班务亮点 2026-12-06] 主动帮同学讲题",
  });
  assert.equal(r2.touchedStudents, 0);
});

test("student_ids matching prevents cross-class same-name collision and student_events uses recorded_at", () => {
  // Same-name student "小明" in another class has a different student_id -> must NOT count toward repeat!
  const isolated = evaluateStudentEventReflex({
    eventId: "e_now",
    className: "七年级1班",
    studentIds: ["stu-cls1-xm"],
    studentNames: ["小明"],
    summary: "数学课走神一次",
    observedOn: "2026-12-06",
    recentEvents: [
      {
        event_id: "e_other_cls",
        summary: "英语课讲话两次",
        observed_on: "2026-12-05",
        student_ids: ["stu-cls2-xm"],
        student_labels: ["小明（七年级2班）"],
      },
    ],
    nowIso: "2026-12-06",
  });
  assert.equal(isolated.level, "quiet");

  // Same student_id with class suffix label DOES count toward repeat!
  const matched = evaluateStudentEventReflex({
    eventId: "e_now",
    className: "七年级1班",
    studentIds: ["stu-cls1-xm"],
    studentNames: ["小明"],
    summary: "数学课走神一次",
    observedOn: "2026-12-06",
    recentEvents: [
      {
        event_id: "e_prev",
        summary: "英语课分心发呆",
        observed_on: "2026-12-05",
        student_ids: ["stu-cls1-xm"],
        student_labels: ["小明（七年级1班）"],
      },
    ],
    nowIso: "2026-12-06",
  });
  assert.equal(matched.level, "action");

  // Guard: student_events has recorded_at, NOT created_at; l4_action_chains subject_name/class_name are NOT NULL
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const src = fs.readFileSync(path.join(dir, "ingest-reflex.ts"), "utf8");
  assert.doesNotMatch(src, /\.order\("created_at"/);
  assert.match(src, /\.order\("recorded_at"/);
  assert.doesNotMatch(src, /subject_name:\s*null/);
  assert.match(src, /chn_rfx_\$\{wsTag\}_/);
});
