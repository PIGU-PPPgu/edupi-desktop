import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

async function importTs(relPath) {
  return import(pathToFileURL(path.join(ROOT, relPath)).href);
}

test('M150: buildWidgetCompanionFields projects greeting, praise spotlight & direct-launch edupi:// deep links', async () => {
  const { buildWidgetCompanionFields } = await importTs(
    'mobile/src/utils/widgetSnapshotBuilder.ts',
  );

  const proj = buildWidgetCompanionFields({
    greetingLine: '早安！今天共 2 节课，节奏很清晰。',
    praiseCandidate: { name: '林晨', reason: '近期方程应用题稳步提升 +14%' },
    className: '七(2)班',
  });

  assert.match(proj.companionGreeting, /今天共 2 节课/);
  assert.equal(proj.praiseStudentName, '林晨');
  assert.match(proj.praiseStudentReason || '', /14%/);
  assert.match(proj.quickLinks.podiumRemoteUrl, /^edupi:\/\/podium-remote\?className=/);
  assert.equal(proj.quickLinks.sparkCaptureUrl, 'edupi://spark-capture');
  assert.equal(proj.quickLinks.parentReplyUrl, 'edupi://parent-reply');
});

test('M151: buildWeeklyTimetablePrintHtml renders A4 landscape table, overrides count & escapes XSS', async () => {
  const { buildWeeklyTimetablePrintHtml } = await importTs(
    'mobile/src/utils/timetablePrintHtml.ts',
  );

  const html = buildWeeklyTimetablePrintHtml({
    title: '七(2)班 周课表',
    activeOverridesCount: 2,
    printDate: '2026-12-28',
    slots: [
      { day_of_week: 1, period: 1, subject: '数学', class_name: '七(2)班', notes: '[调课] 讲评试卷' },
      { day_of_week: 5, period: 3, subject: '数学<script>x</script>', class_name: '七(3)班' },
    ],
  });

  assert.match(html, /size: A4 landscape/);
  assert.match(html, /七\(2\)班 周课表/);
  assert.match(html, /含本周临时调代课 2 处/);
  assert.match(html, /\[调课\] 讲评试卷/);
  assert.ok(!html.includes('<script>x</script>'), 'must escape XSS in timetable print');
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
});

test('M151: computeZeroPiiWeeklyImpact calculates conservative time saved with zero PII', async () => {
  const { computeZeroPiiWeeklyImpact } = await importTs(
    'mobile/src/utils/weeklyImpactLogic.ts',
  );

  const impact = computeZeroPiiWeeklyImpact({
    completedTasksCount: 8,
    materialsCount: 10,
    memoriesCount: 15,
    recordedClassesCount: 3,
    enabledTemplatesCount: 2,
  });

  assert.equal(impact.zeroPiiGuaranteed, true);
  assert.equal(impact.estMinutesSaved, 8 * 4 + 10 * 3 + 3 * 12 + 2 * 6 + 15);
  assert.match(impact.savedTimeLabel, /2 小时 5 分钟/);
  assert.equal(impact.pillars.length, 3);
  assert.match(impact.subline, /不含任何学生姓名/);
});

test('M150 & M151: Deep-link routing, corridor offline outbox, student fast-action, timetable print & Build 129', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/_layout.tsx'), 'utf8');
  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');
  const outboxSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/offlineOutbox.ts'), 'utf8');
  const studentSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/student/[id].tsx'), 'utf8');
  const scheduleSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/schedule.tsx'), 'utf8');
  const workbenchSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/workbench.tsx'),
    'utf8',
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  const relNotes = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'), 'utf8');

  assert.match(layoutSrc, /host === 'podium-remote'/);
  assert.match(layoutSrc, /host === 'spark-capture'/);
  assert.match(homeSrc, /buildWidgetCompanionFields/);
  assert.match(homeSrc, /homeParams\.open/);

  assert.match(outboxSrc, /kind: 'correction_resolve'/);
  assert.match(outboxSrc, /kind: 'notice_toggle'/);
  assert.match(outboxSrc, /kind: 'update_task_due'/);

  assert.match(studentSrc, /个人学情快处/);
  assert.match(studentSrc, /直出 1 页巩固单/);
  assert.match(studentSrc, /ParentReplyMagicSheet/);
  assert.match(scheduleSrc, /buildWeeklyTimetablePrintHtml/);
  assert.match(scheduleSrc, /打印本周课表/);
  assert.match(workbenchSrc, /computeZeroPiiWeeklyImpact/);
  assert.match(workbenchSrc, /零学生隐私/);

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 129);
  assert.match(relNotes, /build_number:\s*129/);
});
