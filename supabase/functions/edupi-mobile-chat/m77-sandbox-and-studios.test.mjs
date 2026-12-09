import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

import {
  buildDefaultWorkspaceUiConfig,
  mergeWorkspaceUiConfig,
  normalizeMentorRubric,
  OWNER_WORKSPACE_ID,
} from "./workspace-ui-config.ts";
import {
  appendMentorEvidenceToComments,
  applyAiGeneratedCommentDraft,
  assignSeatStudent,
  buildDefaultStudioFromRoster,
  confirmSeatingState,
  reconfigureSeatingLayout,
  recordMentorCheckin,
  setMentorGroupRoles,
  syncMentorGroupsFromSeating,
  undoMentorCheckin,
  VALID_STUDIO_KINDS,
} from "./classroom-studios.ts";

test("workspace_ui_config isolates owner vs new external teacher defaults", () => {
  const ownerCfg = buildDefaultWorkspaceUiConfig({ workspaceId: OWNER_WORKSPACE_ID });
  assert.equal(ownerCfg.enabled_modules.mentor_pair, true);
  assert.ok(ownerCfg.homeroom_quick_tiles.includes("mentor_pair"));

  const extCfg = buildDefaultWorkspaceUiConfig({ workspaceId: "11111111-2222-3333-4444-555555555555" });
  assert.equal(extCfg.enabled_modules.mentor_pair, false);
  assert.equal(extCfg.enabled_modules.homework_action, true);
  assert.equal(extCfg.enabled_modules.parent_meeting, true);
  assert.equal(extCfg.homeroom_quick_limit, 6);

  const patched = mergeWorkspaceUiConfig(
    extCfg,
    {
      homeroom_quick_limit: 99,
      homeroom_quick_tiles: ["duty", "points", "invalid_id", "duty"],
      enabled_modules: { mentor_pair: true },
      seating_defaults: { colsPerRow: 9, groupSize: 6 },
    },
    { workspaceId: "11111111-2222-3333-4444-555555555555" },
  );
  assert.equal(patched.homeroom_quick_limit, 8);
  assert.deepEqual(patched.homeroom_quick_tiles, ["duty", "points"]);
  assert.equal(patched.enabled_modules.mentor_pair, true);
  assert.equal(patched.enabled_modules.homework_action, true);
  assert.equal(patched.seating_defaults.colsPerRow, 6);
  assert.equal(patched.seating_defaults.groupSize, 6);

  const reset = mergeWorkspaceUiConfig(patched, {}, { workspaceId: "11111111-2222-3333-4444-555555555555", reset: true });
  assert.equal(reset.enabled_modules.mentor_pair, false);

  const rubric = normalizeMentorRubric([
    { id: "q1", label: "错题互讲", actor: "mentor", delta: 50, needNote: true },
    { id: "q1", label: "重复ID应忽略", actor: "mentor", delta: 1 },
    { id: "empty", label: "   " },
  ]);
  assert.equal(rubric.length, 1);
  assert.equal(rubric[0].delta, 20);
  assert.equal(rubric[0].needNote, true);
});

test("seating default is unconfigured and reconfigureSeatingLayout preserves all 52 students across 2..6 cols", () => {
  const roster = Array.from({ length: 52 }, (_, i) => `测试生${String(i + 1).padStart(2, "0")}`);
  const initial = buildDefaultStudioFromRoster("测试班", "seating", roster);
  assert.equal(initial.configured, false);
  assert.equal(initial.confirmed, false);
  assert.equal(initial.source, "unconfigured");
  assert.deepEqual(initial.groups, []);

  // Mark 2 front priority students
  initial.students[40].frontPriority = true;
  initial.students[41].frontPriority = true;

  for (const colsPerRow of [2, 3, 4, 5, 6]) {
    for (const groupSize of [1, 2, 4, 5, 6, 8]) {
      const next = reconfigureSeatingLayout(initial, {
        layoutMode: groupSize <= 2 ? "desk" : "group",
        colsPerRow,
        groupSize,
        mode: "preserve",
      });
      assert.equal(next.colsPerRow, colsPerRow);
      assert.equal(next.groupSize, groupSize);
      assert.equal(next.confirmed, true);
      const flat = next.groups.flat().filter((x) => typeof x === "number");
      assert.equal(flat.length, 52, `cols=${colsPerRow} size=${groupSize} lost students`);
      assert.equal(new Set(flat).size, 52, `cols=${colsPerRow} size=${groupSize} duplicated students`);
    }
  }

  const balanced = reconfigureSeatingLayout(initial, {
    layoutMode: "group",
    colsPerRow: 4,
    groupSize: 4,
    mode: "balanced",
  });
  const firstRowSeats = balanced.groups.slice(0, 4).flat();
  assert.ok(firstRowSeats.includes(40));
  assert.ok(firstRowSeats.includes(41));

  const cleared = reconfigureSeatingLayout(balanced, {
    colsPerRow: 3,
    groupSize: 4,
    mode: "clear",
  });
  assert.equal(cleared.groups.flat().filter((x) => x !== null).length, 0);
  assert.equal(cleared.students.length, 52);

  const placed = assignSeatStudent(cleared, { studentIndex: 5, dstGi: 0, dstPos: 1 });
  assert.equal(placed.groups[0][1], 5);
  const unseated = assignSeatStudent(placed, { studentIndex: 5, dstGi: -1, dstPos: -1 });
  assert.equal(unseated.groups[0][1], null);

  const confirmed = confirmSeatingState({ ...initial, confirmed: false }, { confirmed: true });
  assert.equal(confirmed.confirmed, true);
  assert.ok(confirmed.confirmedAt);
});

test("mentor_pair syncs seating groups, tracks roles/checkins/undo, and pushes evidence idempotently", () => {
  assert.ok(VALID_STUDIO_KINDS.includes("mentor_pair"));
  const roster = ["甲同学", "乙同学", "丙同学", "丁同学", "戊同学", "己同学"];
  const seating = reconfigureSeatingLayout(buildDefaultStudioFromRoster("测试班", "seating", roster), {
    colsPerRow: 2,
    groupSize: 4,
    mode: "preserve",
  });
  let mentor = syncMentorGroupsFromSeating({}, seating);
  assert.equal(mentor.pairs.length, 2);
  assert.equal(mentor.pairs[0].members.length, 4);

  mentor = setMentorGroupRoles(mentor, { groupIndex: 0, mentors: ["甲同学"] });
  assert.deepEqual(mentor.pairs[0].mentors, ["甲同学"]);
  assert.equal(mentor.pairs[0].apprentices.includes("乙同学"), true);

  // Re-syncing seating preserves existing mentor assignment
  const resynced = syncMentorGroupsFromSeating(mentor, seating);
  assert.deepEqual(resynced.pairs[0].mentors, ["甲同学"]);

  const { state: s1, entry } = recordMentorCheckin(resynced, {
    groupIndex: 0,
    rubricId: "ask",
    label: "徒弟提问",
    actor: "apprentice",
    actorName: "乙同学",
    partnerName: "甲同学",
    topic: "一元一次方程移项",
    delta: 1,
    pointsLogId: "plog_demo_1",
  });
  assert.equal(s1.logs.length, 1);
  assert.equal(entry.pointsLogId, "plog_demo_1");

  const comments0 = buildDefaultStudioFromRoster("测试班", "comments", roster);
  const push1 = appendMentorEvidenceToComments(comments0, s1);
  assert.equal(push1.touchedStudents, 2);
  const push2 = appendMentorEvidenceToComments(push1.state, s1);
  assert.equal(push2.touchedStudents, 0);
  assert.equal(push2.appendedCount, 0);

  const { state: s2, undone } = undoMentorCheckin(s1, entry.id);
  assert.equal(s2.logs.length, 0);
  assert.equal(undone.pointsLogId, "plog_demo_1");
});

test("applyAiGeneratedCommentDraft never overwrites approved comments unless force=true and runs lint", () => {
  const comments = buildDefaultStudioFromRoster("测试班", "comments", ["陈同学", "林同学"]);
  comments.students[0].comment = "已定稿评语内容";
  comments.students[0].approved = true;

  const skipped = applyAiGeneratedCommentDraft(comments, {
    studentName: "陈同学",
    comment: "新生成的内容不应覆盖已定稿",
  });
  assert.equal(skipped.skippedApproved, true);
  assert.equal(skipped.state.students[0].comment, "已定稿评语内容");

  const drafted = applyAiGeneratedCommentDraft(comments, {
    studentName: "林同学",
    comment: "本学期课堂上能主动和陈同学核对步骤，计算细心度有所提升，建议继续坚持每日整理一道错题并口述思路。",
    lowEvidence: true,
  });
  assert.equal(drafted.skippedApproved, false);
  assert.equal(drafted.state.students[1].approved, false);
  assert.equal(drafted.state.students[1].lowEvidence, true);
  assert.ok(drafted.lint.errors.some((e) => e.includes("陈同学")), "cross-student name leak must fail lint");
});

test("structural guards: dedupe prompt, practice_warning, student_events columns, and zero modal on seat tap", () => {
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const harnessSrc = fs.readFileSync(path.join(dir, "harness.ts"), "utf8");
  const routeSources = [
    "index.ts",
    "routes-classroom-recordings.ts",
    "routes-classroom-studios.ts",
    "routes-connectors-mcp.ts",
    "routes-core-bucket.ts",
    "routes-homeroom-ops.ts",
    "routes-l5-desk.ts",
    "routes-voice-templates.ts",
    "routes-zhixue-qb.ts",
  ]
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
  assert.match(harnessSrc, /already_issued_practice/);
  assert.match(harnessSrc, /practice_warning/);
  assert.match(harnessSrc, /customize_homeroom_tiles/);
  assert.match(harnessSrc, /toggle_sandbox_module/);
  assert.match(harnessSrc, /configure_seating_layout/);
  assert.match(routeSources, /select\("kind, summary, topic, observed_on, student_labels"\)/);
  assert.doesNotMatch(routeSources, /select\("student_name, event_type, summary, happened_at"\)/);
});
