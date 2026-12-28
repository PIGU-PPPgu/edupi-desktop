import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

async function importTs(relPath) {
  const full = path.join(ROOT, relPath);
  return import(pathToFileURL(full).href);
}

// ===========================================================================
// M140: Printable A4 white-background Classroom Studios (Privacy + Layout)
// ===========================================================================
test('M140: buildSeatingStudioPrintHtml renders podium orientation, escapes XSS, and NEVER leaks scores/avoidPairs/notes', async () => {
  const { buildSeatingStudioPrintHtml } = await importTs(
    'mobile/src/utils/classroomStudioPrintHtml.ts',
  );

  const sampleState = {
    className: '七(2)班',
    colsPerRow: 2,
    groupSize: 4,
    layoutMode: 'group',
    podiumPos: 'bottom',
    generatedAt: '2026-12-26',
    lockedNames: ['张三'],
    avoidPairs: [['张三', '李四']],
    buddyPairs: [['张三', '王五']],
    students: [
      {
        name: '张三',
        score: 98.5,
        rank: 1,
        slot: 1,
        frontPriority: true,
        note: 'PRIVATE_NOTE_DO_NOT_PRINT',
      },
      {
        name: '李四<script>alert(1)</script>',
        score: 52.0,
        rank: 42,
        slot: 4,
        note: 'SECRET_MEDICAL_NOTE',
      },
      { name: '王五', score: 86, rank: 8, slot: 2 },
      { name: '赵六', score: 74, rank: 20, slot: 3 },
      { name: '孙七', score: 61, rank: 33, slot: 4 },
    ],
    groups: [
      [0, 1, 2, -1],
      [3, -1, -1, -1],
    ],
  };

  const html = buildSeatingStudioPrintHtml({
    className: '七(2)班',
    state: sampleState,
    printDate: '2026-12-26',
  });

  // Core structure & bottom podium placement (after seat-grid)
  assert.match(html, /七\(2\)班 教室座位表/);
  assert.match(html, /已排 4\/5 人/);
  assert.match(html, /待入座（1 人）：孙七/);
  assert.ok(
    html.indexOf('class="seat-grid"') < html.indexOf('class="podium"'),
    'bottom podium should appear below seat-grid',
  );

  // XSS escaping
  assert.ok(!html.includes('<script>alert(1)</script>'), 'must escape raw HTML tags');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // STRICT Privacy invariant: zero scores, zero ranks, zero avoidPairs, zero private notes
  for (const forbidden of [
    '98.5',
    '52.0',
    'PRIVATE_NOTE_DO_NOT_PRINT',
    'SECRET_MEDICAL_NOTE',
    'avoidPairs',
  ]) {
    assert.ok(!html.includes(forbidden), `must never leak sensitive field: ${forbidden}`);
  }
});

test('M140: buildDutyStudioPrintHtml and buildMentorPairPrintHtml render weekly/pair print tables safely', async () => {
  const { buildDutyStudioPrintHtml, buildMentorPairPrintHtml } = await importTs(
    'mobile/src/utils/classroomStudioPrintHtml.ts',
  );

  const dutyHtml = buildDutyStudioPrintHtml({
    className: '七(2)班',
    fairness: { maxSpread: 1, fridaySpread: 0, counts: {}, fridayCounts: {} },
    state: {
      generatedAt: '2026-12-26',
      slots: [
        {
          date: '2026-12-28',
          weekday: '周一',
          week: 1,
          unit: '第1组',
          done: true,
          isHeavy: false,
          assignments: [
            { role: '黑板', name: '张三' },
            { role: '扫地', name: '李四' },
          ],
          note: '干净整洁',
        },
        {
          date: '2027-01-01',
          weekday: '周五',
          week: 1,
          unit: '第2组',
          done: false,
          isHeavy: true,
          assignments: [],
        },
      ],
    },
  });

  assert.match(dutyHtml, /七\(2\)班 班级值日轮换表/);
  assert.match(dutyHtml, /第 1 周/);
  assert.match(dutyHtml, /黑板：张三；扫地：李四/);
  assert.match(dutyHtml, /tag-heavy">大扫除/);
  assert.match(dutyHtml, /✓ 已完成 · 干净整洁/);
  assert.match(dutyHtml, /□ 待验收/);

  const mentorHtml = buildMentorPairPrintHtml({
    className: '七(2)班',
    state: {
      generatedAt: '2026-12-26',
      pairs: [
        {
          groupIndex: 0,
          groupLabel: '第 1 组',
          members: ['张三', '李四', '王五'],
          mentors: ['张三'],
          apprentices: ['李四', '王五'],
        },
      ],
      logs: [{ id: 'l1', date: '2026-12-25', groupIndex: 0, actorName: '张三', label: '讲题' }],
    },
  });

  assert.match(mentorHtml, /七\(2\)班 师徒互助结对表/);
  assert.match(mentorHtml, /第 1 组/);
  assert.match(mentorHtml, /李四、王五/);
  assert.match(mentorHtml, /已打卡 1 次/);
});

test('M140: ClassroomStudioViews & MentorPairStudioView wire print buttons cleanly', () => {
  const studioSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/ClassroomStudioViews.tsx'),
    'utf8',
  );
  const mentorSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/MentorPairStudioView.tsx'),
    'utf8',
  );

  assert.match(studioSrc, /buildDutyStudioPrintHtml/);
  assert.match(studioSrc, /buildSeatingStudioPrintHtml/);
  assert.match(studioSrc, /打印表/);
  assert.match(studioSrc, /打印座位表/);
  assert.match(mentorSrc, /buildMentorPairPrintHtml/);
  assert.match(mentorSrc, /打印结对表/);
});

// ===========================================================================
// M141: In-place Headless Generation Modal in Document Templates
// ===========================================================================
test('M141: templates.tsx mounts HeadlessJobsBanner and triggers in-place headless generation with chat fallback', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/src/app/templates.tsx'), 'utf8');
  assert.match(src, /<HeadlessJobsBanner workspaceId=\{workspaceId\} \/>/);
  assert.match(src, /triggerHeadlessJob\(/);
  assert.match(src, /openDirectGenSheet\(tpl\)/);
  assert.match(src, /后台直出成稿/);
  assert.match(src, /进对话细聊/);
  assert.match(src, /offlineQueued/);
});

// ===========================================================================
// M142: Feishu L5 Alignment & Batch Task Defer
// ===========================================================================
test('M142: computeDeferredDueDate handles overdue, today, future, and weekday->next Monday accurately', async () => {
  const { computeDeferredDueDate } = await importTs(
    'mobile/src/utils/workspaceTaskHelpers.ts',
  );

  // 2026-12-26 is Saturday
  assert.equal(computeDeferredDueDate('2026-12-20', '2026-12-26', 'tomorrow'), '2026-12-27');
  assert.equal(computeDeferredDueDate('2026-12-26', '2026-12-26', 'tomorrow'), '2026-12-27');
  assert.equal(computeDeferredDueDate(null, '2026-12-26', 'tomorrow'), '2026-12-27');
  // Future due date shifts +1 day from its own due date
  assert.equal(computeDeferredDueDate('2026-12-29', '2026-12-26', 'tomorrow'), '2026-12-30');

  // Next Monday across week days
  assert.equal(computeDeferredDueDate(null, '2026-12-26', 'next_monday'), '2026-12-28'); // Sat -> Mon
  assert.equal(computeDeferredDueDate(null, '2026-12-27', 'next_monday'), '2026-12-28'); // Sun -> Mon
  assert.equal(computeDeferredDueDate(null, '2026-12-28', 'next_monday'), '2027-01-04'); // Mon -> next Mon
  assert.equal(computeDeferredDueDate(null, '2026-12-30', 'next_monday'), '2027-01-04'); // Wed -> next Mon
});

test('M142: L5 Desk supports feishu source & tasks.tsx exposes batch defer buttons', () => {
  const l5Api = fs.readFileSync(path.join(ROOT, 'mobile/src/api/l5Desk.ts'), 'utf8');
  const l5View = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/L5MorningDeskSection.tsx'),
    'utf8',
  );
  const tasksSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/tasks.tsx'), 'utf8');

  assert.match(l5Api, /'feishu'/);
  assert.match(l5View, /if \(kind === 'feishu'\) return '飞书'/);
  assert.match(l5View, /\['feishu', '飞书'/);
  assert.match(l5View, /飞书同步授权已过期/);
  assert.match(tasksSrc, /handleBatchDefer\('tomorrow'\)/);
  assert.match(tasksSrc, /handleBatchDefer\('next_monday'\)/);
  assert.match(tasksSrc, /顺延明天/);
  assert.match(tasksSrc, /顺延下周一/);
});

// ===========================================================================
// M143: Class Roster Academic Risk Fusion (Silent Slippers + Ebbinghaus Relapse)
// ===========================================================================
test('M143: buildRosterAcademicRiskIndex & lookupStudentAcademicRisk aggregate slip, relapse, and critical retention', async () => {
  const { buildRosterAcademicRiskIndex, lookupStudentAcademicRisk } = await importTs(
    'mobile/src/utils/rosterRiskSignals.ts',
  );

  const index = buildRosterAcademicRiskIndex({
    slippers: [
      { student_id: 'stu-1', name: '林晨', delta_pct: -14.2, consecutive_drops: 2 },
      { student_id: 'stu-minor', name: '陈明', delta_pct: -3.0, consecutive_drops: 1 },
    ],
    ledgerItems: [
      { student_id: 'stu-1', student_name: '林晨', is_relapsed: true, retention_pct: 28 },
      { student_id: 'stu-1', student_name: '林晨', is_relapsed: true, retention_pct: 35 },
      { student_id: 'stu-2', student_name: '周婷', is_relapsed: false, retention_pct: 36 },
      { student_id: 'stu-3', student_name: '吴浩', is_relapsed: true, retention_pct: 55 },
      { student_id: 'stu-ok', student_name: '郑阳', is_relapsed: false, retention_pct: 82 },
    ],
  });

  // Both slip + relapse -> dual labels, danger tone
  const lin = lookupStudentAcademicRisk(index, { studentId: 'stu-1', name: '林晨' });
  assert.ok(lin?.isAcademicFocus);
  assert.equal(lin?.primaryLabel, '滑坡 -14%');
  assert.equal(lin?.secondaryLabel, '复发 2项');
  assert.equal(lin?.tone, 'danger');

  // Name fallback when studentId missing
  const zhou = lookupStudentAcademicRisk(index, { name: ' 周婷 ' });
  assert.ok(zhou?.isAcademicFocus);
  assert.equal(zhou?.primaryLabel, '低保留 36%');
  assert.equal(zhou?.tone, 'warning');

  // Relapse only
  const wu = lookupStudentAcademicRisk(index, { studentId: 'stu-3', name: '吴浩' });
  assert.equal(wu?.primaryLabel, '复发 1项');
  assert.equal(wu?.tone, 'danger');

  // Non-critical students stay clean
  assert.equal(lookupStudentAcademicRisk(index, { studentId: 'stu-minor', name: '陈明' }), null);
  assert.equal(lookupStudentAcademicRisk(index, { studentId: 'stu-ok', name: '郑阳' }), null);
});

test('M143 & Build 125: classes.tsx wires academic risk index and Build 125 metadata matches', () => {
  const classesSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/classes.tsx'), 'utf8');
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  const releaseNotesSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'),
    'utf8',
  );

  assert.match(classesSrc, /buildRosterAcademicRiskIndex/);
  assert.match(classesSrc, /fetchClassTrendsAndPreClass/);
  assert.match(classesSrc, /fetchCorrectionLedgerAndClusters/);
  assert.match(classesSrc, /academicRisk\?\.isAcademicFocus/);
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 125);
  assert.match(releaseNotesSrc, /build_number:\s*125/);
});
