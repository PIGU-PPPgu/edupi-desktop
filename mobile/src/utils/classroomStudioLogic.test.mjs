import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMeetingTeleprompterSections,
  computeDutyFairness,
  computeGroupPointsRanking,
  computePersonalPointsRanking,
  evaluateSeatingArrangement,
  evaluateSeatingSwap,
  findTodayOrNextDutyIndex,
  getMeetingSnapshotStaleness,
  lintStudentComment,
  rankSwapCandidatesForSeat,
} from './classroomStudioLogic.ts';
import {
  checkZeroNameLeak,
  mutatePointsState,
  redeemPointsReward,
  saveStudentCommentState,
  swapDutySlots,
  swapSeatingPositions,
  toggleDutySlot,
  undoPointsLastLog,
} from '../../../supabase/functions/edupi-mobile-chat/classroom-studios.ts';
import {
  extractSkillTriggerTags,
  filterSkillsByCanonicalQuery,
  matchCoreSkillsIdf,
} from '../../../supabase/functions/edupi-mobile-chat/core-v2-engine.ts';

// NOTE: All student names below are strictly synthetic placeholder names.

test('points: group leaderboard ranks by group AVERAGE (fair for 4- vs 6-person groups)', () => {
  const students = [
    // Group A: 4 members × 10 = 40 total, avg 10.0
    { name: '甲同学', group: '第 1 组', total: 10, balance: 10 },
    { name: '乙同学', group: '第 1 组', total: 10, balance: 10 },
    { name: '丙同学', group: '第 1 组', total: 10, balance: 10 },
    { name: '丁同学', group: '第 1 组', total: 10, balance: 10 },
    // Group B: 6 members × 8 = 48 total (>40), avg 8.0 (<10)
    { name: '戊同学', group: '第 2 组', total: 8, balance: 8 },
    { name: '己同学', group: '第 2 组', total: 8, balance: 8 },
    { name: '庚同学', group: '第 2 组', total: 8, balance: 8 },
    { name: '辛同学', group: '第 2 组', total: 8, balance: 8 },
    { name: '壬同学', group: '第 2 组', total: 8, balance: 8 },
    { name: '癸同学', group: '第 2 组', total: 8, balance: 8 },
  ];
  const ranked = computeGroupPointsRanking(students);
  assert.equal(ranked[0].group, '第 1 组');
  assert.equal(ranked[0].avgTotal, 10);
  assert.equal(ranked[1].group, '第 2 组');
  assert.equal(ranked[1].avgTotal, 8);
  assert.equal(ranked[1].totalSum, 48);
});

test('points: personal leaderboard hides below Top 15 by default (anti-labeling)', () => {
  const students = Array.from({ length: 22 }, (_, i) => ({
    name: `测试生${String(i + 1).padStart(2, '0')}`,
    group: `第 ${Math.floor(i / 4) + 1} 组`,
    total: 50 - i,
    balance: 20,
  }));
  const masked = computePersonalPointsRanking(students, false);
  assert.equal(masked.visible.length, 15);
  assert.equal(masked.hiddenCount, 7);
  const full = computePersonalPointsRanking(students, true);
  assert.equal(full.visible.length, 22);
  assert.equal(full.hiddenCount, 0);
});

test('points server invariants: redeem deducts ONLY balance, NEVER total; undo reverses cleanly', () => {
  const base = {
    version: 1,
    className: '测试班',
    students: [
      { name: '甲同学', group: '第 1 组', total: 20, balance: 20 },
      { name: '乙同学', group: '第 1 组', total: 5, balance: 5 },
    ],
    rewards: [{ id: 'r1', name: '免抄写一次', cost: 12 }],
    logs: [],
  };

  // Whole-group +2
  const afterGrp = mutatePointsState(base, {
    scope: 'group',
    target: '第 1 组',
    delta: 2,
    reason: '小组协作',
  });
  assert.equal(afterGrp.students[0].total, 22);
  assert.equal(afterGrp.students[0].balance, 22);
  assert.equal(afterGrp.students[1].total, 7);
  assert.equal(afterGrp.students[1].balance, 7);

  // Redeem cost 12 for 甲同学 -> balance 22->10, total STAYS 22!
  const afterRedeem = redeemPointsReward(afterGrp, {
    studentName: '甲同学',
    rewardId: 'r1',
  });
  assert.equal(afterRedeem.students[0].total, 22, 'total honor score must NEVER decrease on redeem');
  assert.equal(afterRedeem.students[0].balance, 10, 'balance must decrease by cost');

  // Insufficient balance rejected
  assert.throws(
    () => redeemPointsReward(afterRedeem, { studentName: '甲同学', rewardId: 'r1' }),
    (err) => err?.code === 'insufficient_balance',
  );

  // Undo redeem restores ONLY balance (22), total stays 22
  const undo1 = undoPointsLastLog(afterRedeem);
  assert.equal(undo1.state.students[0].total, 22);
  assert.equal(undo1.state.students[0].balance, 22);

  // Undo group +2 returns both to original 20 / 5
  const undo2 = undoPointsLastLog(undo1.state);
  assert.equal(undo2.state.students[0].total, 20);
  assert.equal(undo2.state.students[0].balance, 20);
  assert.equal(undo2.state.students[1].total, 5);
  assert.equal(undo2.state.students[1].balance, 5);
});

test('duty: toggle done, swap dates, and recompute total/friday spreads', () => {
  const base = {
    version: 1,
    className: '测试班',
    units: ['第 1 组', '第 2 组'],
    prevTotal: {},
    prevFriday: {},
    slots: [
      { week: 1, dayIndex: 0, date: '2026-12-07', weekday: '周一', isHeavy: false, unit: '第 1 组', assignments: [{ role: '扫地', name: '甲同学' }], done: false, note: '' },
      { week: 1, dayIndex: 4, date: '2026-12-11', weekday: '周五', isHeavy: true, unit: '第 2 组', assignments: [{ role: '扫地', name: '乙同学' }], done: false, note: '' },
    ],
  };
  assert.equal(findTodayOrNextDutyIndex(base.slots, '2026-12-08'), 1);

  const toggled = toggleDutySlot(base, { slotIndex: 0, done: true, note: '已检查' });
  assert.equal(toggled.slots[0].done, true);
  assert.equal(toggled.slots[0].note, '已检查');

  const swapped = swapDutySlots(toggled, { indexA: 0, indexB: 1, reason: '临时代班' });
  assert.equal(swapped.slots[0].unit, '第 2 组');
  assert.equal(swapped.slots[1].unit, '第 1 组');
  assert.equal(swapped.fairness.fridayCounts['第 1 组'], 1);
  assert.equal(swapped.fairness.fridayCounts['第 2 组'], 0);
  assert.equal(swapped.fairness.maxSpread, 0);
  assert.equal(swapped.fairness.fridaySpread, 1);

  const clientFair = computeDutyFairness(swapped);
  assert.deepEqual(clientFair, swapped.fairness);
});

test('seating: evaluateSeatingSwap scores TRUE new neighbors (not direct pair of swapped students)', () => {
  // Group 0 desk 0: 甲(talk=0.90) + 乙(talk=0.90) -> double high-talk collision!
  // Group 1 desk 0: 丙(talk=0.20) + 丁(talk=0.20) -> quiet desk
  // Swapping 乙 (0,1) with 丙 (1,0):
  //   New Group 0 desk 0: 甲(0.90) + 丙(0.20) -> calm!
  //   New Group 1 desk 0: 乙(0.90) + 丁(0.20) -> calm!
  // Now also put 戊(talk=0.90) & 己(talk=0.90) to confirm swapping two high-talk students
  // into calm desks improves penalty (whereas comparing direct pair score would wrongly say bad).
  const state = {
    version: 2,
    className: '测试班',
    colsPerRow: 2,
    students: [
      { name: '甲同学', talkative: 0.9, selfControl: 0.3, slot: 1, biasDir: '理科强' },
      { name: '乙同学', talkative: 0.9, selfControl: 0.3, slot: 4, biasDir: '理科强' },
      { name: '丙同学', talkative: 0.2, selfControl: 0.85, slot: 4, biasDir: '文科强' },
      { name: '丁同学', talkative: 0.2, selfControl: 0.85, slot: 1, biasDir: '文科强' },
    ],
    groups: [
      [0, 1],
      [3, 2],
    ],
    lockedNames: ['丁同学'],
    avoidPairs: [],
    buddyPairs: [],
  };

  const before = evaluateSeatingArrangement(state.groups, state.students, [], [], 2);
  const swapEv = evaluateSeatingSwap(state, { gi: 0, pos: 1 }, { gi: 1, pos: 1 }, before, { exposeSlots: false });
  assert.ok(swapEv);
  assert.ok(swapEv.deltaPenalty < 0, `expected penalty decrease, got ${swapEv.deltaPenalty}`);
  assert.equal(swapEv.tone, 'good');
  assert.ok(swapEv.reasons.includes('拆开双高活跃同桌'));
  assert.ok(swapEv.reasons.every((r) => !r.includes('号段')), 'must hide slot numbers when exposeSlots=false');

  const ranked = rankSwapCandidatesForSeat(state, { gi: 0, pos: 1 });
  assert.equal(ranked.best[0].dstName, '丙同学');

  // Locked seat rejected by server helper
  assert.throws(
    () => swapSeatingPositions(state, { srcGi: 0, srcPos: 1, dstGi: 1, dstPos: 0 }),
    (err) => err?.code === 'seat_locked',
  );

  // Unlocked swap persists and improves balanceScore
  const next = swapSeatingPositions(state, { srcGi: 0, srcPos: 1, dstGi: 1, dstPos: 1 });
  assert.equal(next.groups[0][1], 2);
  assert.equal(next.groups[1][1], 1);
  assert.ok(next.initialMetrics.balanceScore > before.balanceScore);
});

test('comments: detects harsh redlines, wrong-name cross-leak, and 2-gram Jaccard duplicates', () => {
  const baseComment =
    '这学期在方程应用题练习中能按步骤画线段图整理等量关系，十月以后作业订正速度明显加快，课堂小组讨论愿意主动把思路讲给同桌听。建议寒假每天保持十五分钟计算限时练，把去分母漏乘的细节稳住。';
  const nearDup =
    '这学期在方程应用题练习中能按步骤画线段图整理等量关系，十月以后作业订正速度明显加快，课堂小组讨论愿意主动把思路讲给同桌听。建议下学期每天保持十五分钟计算限时练，把去括号符号细节稳住。';

  const students = [
    { name: '甲同学', comment: baseComment, approved: true, richness: '充足' },
    { name: '乙同学', comment: '', approved: false, richness: '适中' },
  ];

  // Cross-name leak
  const leakLint = lintStudentComment(students, '乙同学', '甲同学这学期课堂发言认真，计算细心。');
  assert.ok(leakLint.errors.some((e) => e.includes('甲同学')));

  // Harsh redline
  const harshLint = lintStudentComment(students, '乙同学', '平时有点懒惰，总在小组里拖后腿。');
  assert.ok(harshLint.errors.length >= 2);

  // Duplicate Jaccard check
  const dupLint = lintStudentComment(students, '乙同学', nearDup);
  assert.ok(dupLint.similarTo.length === 1);
  assert.ok(dupLint.similarTo[0].similarity >= 0.42);

  // Server blocks approval when hard error exists
  assert.throws(
    () =>
      saveStudentCommentState(
        { version: 1, className: '测试班', students },
        { studentName: '乙同学', comment: '甲同学这学期表现很稳。', approved: true },
      ),
    (err) => err?.code === 'comment_lint_blocked',
  );

  // Distinct clean comment passes & approves
  const cleanText =
    '几何作图和辅助线尝试比开学初大胆许多，两次单元小测的证明书写条理清楚。十一月值日负责擦黑板和整理讲台，从来不用提醒。下阶段做含参不等式时，记得先把端点等号单独代回验证。';
  const saved = saveStudentCommentState(
    { version: 1, className: '测试班', students },
    { studentName: '乙同学', comment: cleanText, approved: true },
  );
  assert.equal(saved.lint.errors.length, 0);
  assert.equal(saved.state.students[1].approved, true);
});

test('parent_meeting: zero-name hard gate blocks leaked names and flags >14d stale snapshots', () => {
  const roster = ['甲同学', '乙同学', '丙同学'];
  const cleanPayload = {
    className: '测试班',
    subject: '数学',
    studentCount: 52,
    avgScore: 61.4,
    submitRate: 79.2,
    validHw: 34,
    weakTopics: [{ name: '一元一次方程', rate: 42.0, gradeRate: 68.5 }],
    snapshotAsOf: '2026-10-14',
  };
  assert.deepEqual(checkZeroNameLeak(cleanPayload, roster), { ok: true, leakedCount: 0 });

  const leakyPayload = { ...cleanPayload, note: '表扬乙同学近期进步' };
  assert.deepEqual(checkZeroNameLeak(leakyPayload, roster), { ok: false, leakedCount: 1 });

  const stale = getMeetingSnapshotStaleness('2026-10-14', Date.parse('2026-12-04T00:00:00Z'));
  assert.equal(stale.isStale, true);
  assert.ok(stale.ageDays !== null && stale.ageDays > 14);

  const sections = buildMeetingTeleprompterSections(cleanPayload);
  assert.equal(sections.length, 4);
  assert.equal(checkZeroNameLeak(sections, roster).ok, true);
});

test('core-v2-engine: canonical trigger_tags extracted and boosted in skill matcher (e8ac86ad parity)', () => {
  const tags = extractSkillTriggerTags({
    trigger_tags: ['值日排班', '大扫除'],
    triggers: ['大扫除', '轮岗'],
  });
  assert.deepEqual(tags, ['值日排班', '大扫除', '轮岗']);

  const skills = [
    {
      id: 'sk-a',
      name: '普通教学规范',
      slug: 'general-note',
      category: '教学',
      description: '常规教学记录',
      guide: '保持简洁',
      trigger_tags: ['周五大扫除', '小组轮岗'],
    },
    {
      id: 'sk-b',
      name: '作业批改',
      slug: 'hw-grade',
      category: '作业',
      description: '批改作业',
      guide: '核对答案',
    },
  ];
  const filtered = filterSkillsByCanonicalQuery(skills, '安排周五大扫除', 5);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'sk-a');

  const matched = matchCoreSkillsIdf('帮我安排周五大扫除和小组轮岗', skills, 2);
  assert.equal(matched[0].id, 'sk-a');
});
