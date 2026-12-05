#!/usr/bin/env node
/**
 * Unit Test Suite for EduPi Cloud L4 Core Engine & Mobile Proximity Sorting
 *
 * Tests pure deterministic algorithms ported from Desktop Core `fc89b3bc`:
 *   1. `l4-perception.ts`: 7-rule same-turn perception, roster matching, sensitive diagnostic hard gate
 *   2. `l4-engine.ts`: 6-dimension priority vector, 5-action decision machine, quiet hours,
 *      adaptive dismissal fatigue, daily model budget gate, 705班 supervision slot filter
 *   3. `mobile/src/utils/date.ts`: proximity-to-today task & calendar sorting (ancient overdue never #1)
 *
 * Run with Node 24+:
 *   node mobile/scripts/l4-core-test.mjs
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

const perceptionMod = await import(
  pathToFileURL(path.join(repoRoot, 'supabase/functions/edupi-mobile-chat/l4-perception.ts')).href
);
const engineMod = await import(
  pathToFileURL(path.join(repoRoot, 'supabase/functions/edupi-mobile-chat/l4-engine.ts')).href
);
const dateMod = await import(
  pathToFileURL(path.join(repoRoot, 'mobile/src/utils/date.ts')).href
);
const roleMod = await import(
  pathToFileURL(path.join(repoRoot, 'mobile/src/utils/classRoleRules.ts')).href
);

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

async function main() {
  console.log('\nRunning EduPi L4 Core & Proximity Sorting Unit Tests...\n');

  const roster = ['蔡静然', '王桐宇', '戴诗杰', '程天乐', '隰凯易', '曾翼飞', '陈明'];

  await test('L4 Perception: safety alert triggers non-silent safety priority with matched roster student', () => {
    const hits = perceptionMod.detectImplicitPerceptionHits(
      '刚才课间程天乐在走廊摔倒擦伤了膝盖，有点不舒服',
      roster,
    );
    const safety = hits.find((h) => h.rule === 'safety_alert');
    assert.ok(safety, 'expected safety_alert hit');
    assert.equal(safety.silent, false);
    assert.equal(safety.priority, 'safety');
    assert.deepEqual(safety.studentNames, ['程天乐']);
    assert.ok(safety.immediatePromptHint?.includes('高优安全感知'));
  });

  await test('L4 Perception: chronic error >=3 escalates non-silently while <3 stays silent', () => {
    const low = perceptionMod.detectImplicitPerceptionHits('王桐宇这道去括号题又错了', roster);
    const lowErr = low.find((h) => h.rule === 'chronic_error');
    assert.ok(lowErr);
    assert.equal(lowErr.silent, true);

    const high = perceptionMod.detectImplicitPerceptionHits(
      '戴诗杰已经第三次在一元一次方程移项变号上错了',
      roster,
    );
    const highErr = high.find((h) => h.rule === 'chronic_error');
    assert.ok(highErr);
    assert.equal(highErr.silent, false);
    assert.equal(highErr.priority, 'high');
    assert.deepEqual(highErr.studentNames, ['戴诗杰']);
  });

  await test('L4 Perception: progress, parent comm, exam calendar, admin task, behavior signal all fire cleanly', () => {
    const prog = perceptionMod.detectImplicitPerceptionHits('蔡静然今天主动举手而且终于做对了压轴题', roster);
    assert.ok(prog.some((h) => h.rule === 'progress_noted' && h.silent === true));

    const parent = perceptionMod.detectImplicitPerceptionHits('刚才王桐宇妈妈微信问我最近作业情况', roster);
    assert.ok(parent.some((h) => h.rule === 'parent_communication' && h.requiresTeacherReview === true));

    const exam = perceptionMod.detectImplicitPerceptionHits('下周三要进行12月月考', roster);
    assert.ok(exam.some((h) => h.rule === 'exam_calendar' && h.dateHint === '下周三'));

    const admin = perceptionMod.detectImplicitPerceptionHits('周五前要提交本学期教研总结材料', roster);
    assert.ok(admin.some((h) => h.rule === 'admin_task' && h.dateHint === '周五前'));

    const beh = perceptionMod.detectImplicitPerceptionHits('隰凯易今天上课走神发呆，状态不好', roster);
    assert.ok(beh.some((h) => h.rule === 'behavior_signal' && h.studentNames.includes('隰凯易')));
  });

  await test('L4 Safety Gate: vetoes diagnostic/labeling language & externalSend, holds parent audience', () => {
    const diag = perceptionMod.evaluateL4SafetyGate({
      text: '这个学生疑似有多动症，属于差生',
      audience: 'teacher_internal',
      externalSend: false,
    });
    assert.equal(diag.decision, 'veto');
    assert.equal(diag.hasSensitiveLanguage, true);
    assert.ok(diag.reasonCodes.includes('diagnostic_or_labeling_language_forbidden'));

    const ext = perceptionMod.evaluateL4SafetyGate({
      text: '普通备课草稿',
      audience: 'teacher_internal',
      externalSend: true,
    });
    assert.equal(ext.decision, 'veto');
    assert.ok(ext.reasonCodes.includes('external_delivery_forbidden'));

    const parentDraft = perceptionMod.evaluateL4SafetyGate({
      text: '王桐宇本周课堂专注度有所提升',
      audience: 'parent',
      externalSend: false,
      teacherConfirmed: false,
    });
    assert.equal(parentDraft.decision, 'hold');
    assert.ok(parentDraft.reasonCodes.includes('parent_recipient_confirmation_required'));

    const clean = perceptionMod.sanitizeSensitiveLabeling('不要说他是差生或有多动症');
    assert.ok(!perceptionMod.SENSITIVE_DIAGNOSTIC_RE.test(clean));
  });

  await test('L4 Priority & 5-Action Machine: safety always escalates even during quiet hours at 0.85', () => {
    const vec = engineMod.computeL4Priority({
      domain: 'safety',
      hoursUntilDue: 0,
      evidenceCount: 1,
      isQuietHours: true,
      domainDismissals: 5,
      requiresModelCall: false,
      remainingBudget: 0,
      dailyBudget: 8,
    });
    assert.equal(vec.interruptionCost, 0);
    assert.equal(vec.urgency, 100);
    const action = engineMod.decideL4Action({
      domain: 'safety',
      priority: vec,
      temperatureThreshold: 0.85,
      hoursUntilDue: 0,
      canAutoDraft: false,
    });
    assert.equal(action, 'escalate');
  });

  await test('L4 Priority & Decision: teacher dismissals raise interruptionCost and suppress nagging', () => {
    const fresh = engineMod.computeL4Priority({
      domain: 'g2_followup',
      hoursUntilDue: 24,
      evidenceCount: 3,
      studentCount: 1,
      isQuietHours: false,
      domainDismissals: 0,
      requiresModelCall: false,
      remainingBudget: 8,
      dailyBudget: 8,
    });
    const fatigued = engineMod.computeL4Priority({
      domain: 'g2_followup',
      hoursUntilDue: 24,
      evidenceCount: 3,
      studentCount: 1,
      isQuietHours: true,
      domainDismissals: 3,
      requiresModelCall: false,
      remainingBudget: 8,
      dailyBudget: 8,
    });
    assert.ok(fatigued.interruptionCost > fresh.interruptionCost + 50);
    assert.ok(fatigued.score < fresh.score - 15);
  });

  await test('L4 Decision Machine: alreadyReady abstains, >36h g1_prep defers, 0.25 vs 0.85 flips action', () => {
    const vec = engineMod.computeL4Priority({
      domain: 'g1_prep',
      hoursUntilDue: 18,
      evidenceCount: 3,
      isQuietHours: false,
      domainDismissals: 0,
      requiresModelCall: true,
      remainingBudget: 6,
      dailyBudget: 8,
    });

    assert.equal(
      engineMod.decideL4Action({
        domain: 'g1_prep',
        priority: vec,
        temperatureThreshold: 0.5,
        alreadyReady: true,
        hoursUntilDue: 18,
        canAutoDraft: true,
      }),
      'abstain',
    );

    assert.equal(
      engineMod.decideL4Action({
        domain: 'g1_prep',
        priority: vec,
        temperatureThreshold: 0.5,
        hoursUntilDue: 48,
        canAutoDraft: true,
      }),
      'defer',
    );

    assert.equal(
      engineMod.decideL4Action({
        domain: 'g1_prep',
        priority: vec,
        temperatureThreshold: 0.25,
        hoursUntilDue: 18,
        canAutoDraft: true,
      }),
      'act',
    );

    assert.equal(
      engineMod.decideL4Action({
        domain: 'g1_prep',
        priority: vec,
        temperatureThreshold: 0.85,
        hoursUntilDue: 18,
        canAutoDraft: true,
      }),
      'defer',
    );
  });

  await test('L4 Compute Budget & 705班 Supervision Slot Filter match Desktop Core', () => {
    const noBudget = engineMod.computeL4Priority({
      domain: 'g1_prep',
      hoursUntilDue: 16,
      evidenceCount: 3,
      isQuietHours: false,
      domainDismissals: 0,
      requiresModelCall: true,
      remainingBudget: 0,
      dailyBudget: 8,
    });
    assert.equal(noBudget.computeCost, 100);

    const memoriesText = '星期五下午需要帮705班看一节自习，但我不是705班的任课老师，不需要为705班准备教案。';
    assert.equal(
      engineMod.isNonTeachingSupervisionSlot({ class_name: '705班', subject: '数学自习', notes: '' }, memoriesText),
      true,
    );
    assert.equal(
      engineMod.isNonTeachingSupervisionSlot({ class_name: '703班', subject: '数学', notes: '一元一次方程' }, memoriesText),
      false,
    );
  });

  await test('Proximity Sorting: tasks order today -> upcoming -> recent overdue -> undated -> ancient overdue -> done', () => {
    const today = '2026-11-24';
    const input = [
      { id: 'done-sep', title: '九月已完成', stage: 'done', due_date: '2026-09-10', updated_at: '2026-09-10T10:00:00Z' },
      { id: 'ancient', title: '两个月前逾期任务', stage: 'todo', due_date: '2026-09-15', updated_at: '2026-09-15T10:00:00Z' },
      { id: 'far-future', title: '下月任务', stage: 'todo', due_date: '2026-12-10', updated_at: '2026-11-20T10:00:00Z' },
      { id: 'undated', title: '无截止日期任务', stage: 'progress', due_date: null, updated_at: '2026-11-22T10:00:00Z' },
      { id: 'recent-overdue', title: '昨天截止', stage: 'review', due_date: '2026-11-23', updated_at: '2026-11-23T10:00:00Z' },
      { id: 'tomorrow', title: '明天任务', stage: 'todo', due_date: '2026-11-25', updated_at: '2026-11-24T08:00:00Z' },
      { id: 'today', title: '今日任务', stage: 'progress', due_date: '2026-11-24', updated_at: '2026-11-24T09:00:00Z' },
    ];
    const sorted = dateMod.sortTasksByProximity(input, today);
    assert.deepEqual(
      sorted.map((t) => t.id),
      ['today', 'tomorrow', 'far-future', 'recent-overdue', 'undated', 'ancient', 'done-sep'],
    );
  });

  await test('Proximity Sorting: calendar splits upcoming (nearest first) and past (most recent first, ancient last)', () => {
    const today = '2026-11-24';
    const events = [
      { id: 'sep-open', name: '开学典礼', date: '2026-09-01' },
      { id: 'oct-sport', name: '运动会', date: '2026-10-15' },
      { id: 'nov-past', name: '上周测验', date: '2026-11-20' },
      { id: 'dec-exam', name: '12月月考', date: '2026-12-10' },
      { id: 'nov-today', name: '今日教研', date: '2026-11-24' },
      { id: 'nov-soon', name: '家长会', date: '2026-11-26' },
      { id: 'ongoing', name: '期中复习周', date: '2026-11-22', end_date: '2026-11-27' },
    ];
    const { upcoming, past } = dateMod.splitDatedItemsUpcomingAndPast(
      events,
      (e) => e.date,
      { getEnd: (e) => e.end_date, getTitle: (e) => e.name, todayIso: today },
    );
    assert.deepEqual(
      upcoming.map((e) => e.id),
      ['nov-today', 'ongoing', 'nov-soon', 'dec-exam'],
    );
    assert.deepEqual(
      past.map((e) => e.id),
      ['nov-past', 'oct-sport', 'sep-open'],
    );
  });

  await test('Per-Class Role Inference: distinguishes homeroom_subject, homeroom_only, subject_only, and supervision_only', () => {
    const timetable = [
      { class_name: '703班', subject: '数学', notes: '一元一次方程' },
      { class_name: '704班', subject: '数学', notes: '习题课' },
      { class_name: '705班', subject: '数学自习', notes: '看班' },
      { class_name: '706班', subject: '自习', notes: '班主任值班' },
    ];

    const r703 = roleMod.inferClassRole({
      linked: true,
      isSubjectTeacher: false,
      className: '703班',
      timetable,
    });
    assert.equal(r703.role, 'homeroom_subject');
    assert.equal(r703.subjectLabel, '数学');
    assert.equal(roleMod.formatClassRoleBadge(r703), '班主任 · 数学');

    const r704 = roleMod.inferClassRole({
      linked: true,
      isSubjectTeacher: true,
      className: '704班',
      timetable,
    });
    assert.equal(r704.role, 'subject_only');
    assert.equal(roleMod.getClassRoleCapabilities(r704.role).canManageHomeroom, false);
    assert.equal(roleMod.getClassRoleCapabilities(r704.role).canTeachSubject, true);
    assert.equal(roleMod.formatClassRoleBadge(r704), '仅科任 · 数学');

    const r705 = roleMod.inferClassRole({
      linked: true,
      isSubjectTeacher: true,
      className: '705班',
      timetable,
    });
    assert.equal(r705.role, 'supervision_only');
    assert.equal(roleMod.getClassRoleCapabilities(r705.role).canManageHomeroom, false);
    assert.equal(roleMod.getClassRoleCapabilities(r705.role).canTeachSubject, false);

    const r706 = roleMod.inferClassRole({
      linked: true,
      isSubjectTeacher: false,
      className: '706班',
      timetable,
    });
    assert.equal(r706.role, 'homeroom_only');
    assert.equal(roleMod.getClassRoleCapabilities(r706.role).canManageHomeroom, true);
    assert.equal(roleMod.getClassRoleCapabilities(r706.role).canTeachSubject, false);
  });

  console.log(`\nALL ${passed} L4 CORE & PROXIMITY SORTING TESTS PASSED\n`);
}

main().catch((err) => {
  console.error('\nL4 CORE TEST FAILED:', err);
  process.exit(1);
});
