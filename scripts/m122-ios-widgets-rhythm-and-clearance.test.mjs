import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('M122: widgetSnapshotBuilder projects Today Rhythm Ring & Homeroom 4-Item Clearance accurately', async () => {
  const { computeTodayRhythmMetrics } = await import(
    path.join(ROOT, 'mobile/src/utils/todayRhythmMetrics.ts')
  );
  const { computeHomeroomDailyClearance } = await import(
    path.join(ROOT, 'mobile/src/utils/homeroomCloseoutMetrics.ts')
  );
  const { buildWidgetHomeroomFields, buildWidgetRhythmFields } = await import(
    path.join(ROOT, 'mobile/src/utils/widgetSnapshotBuilder.ts')
  );

  const metrics = computeTodayRhythmMetrics({
    tasks: [{ stage: 'done' }, { stage: 'todo' }],
    todayTimetable: [
      { period: 1, start_time: '08:00', subject: '数学' },
      { period: 2, start_time: '08:55', subject: '数学' },
      { period: 5, start_time: '14:00', subject: '数学' },
    ],
    nowMinutes: 10 * 60 + 30,
  });
  const rhythmProj = buildWidgetRhythmFields(metrics);
  assert.equal(rhythmProj.todayClassesDone, 2);
  assert.equal(rhythmProj.todayClassesTotal, 3);
  assert.equal(rhythmProj.todayRingPercent, 60);
  assert.match(rhythmProj.todaySummaryText, /课节 2\/3/);

  const gapClearance = computeHomeroomDailyClearance({
    canManageHomeroom: true,
    attendanceSubmitted: true,
    dutyStatusLabel: '待验收',
    pendingRisksAndFollowups: 0,
    pendingShopOrders: 0,
  });
  const hrGap = buildWidgetHomeroomFields(gapClearance);
  assert.equal(hrGap.homeroomDoneCount, 3);
  assert.equal(hrGap.homeroomTotalCount, 4);
  assert.equal(hrGap.homeroomAllClear, false);
  assert.match(hrGap.homeroomSummaryText, /班务 3\/4 · 待值日/);
  assert.equal(hrGap.homeroomNextGapUrl, 'edupi://classroom-studio?tab=duty');

  const allClear = computeHomeroomDailyClearance({
    canManageHomeroom: true,
    attendanceSubmitted: true,
    dutyStatusLabel: '已验收',
    pendingRisksAndFollowups: 0,
    pendingShopOrders: 0,
  });
  const hrDone = buildWidgetHomeroomFields(allClear);
  assert.equal(hrDone.homeroomAllClear, true);
  assert.equal(hrDone.homeroomSummaryText, '班务 4/4 已全清');
});

test('M122: Home, Homeroom, queryCachePersist & EduPiWidget.swift wire rings, lock-screen circular & clearance links', () => {
  const cacheSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/queryCachePersist.ts'), 'utf8');
  assert.match(cacheSrc, /todayRingPercent\?: number/);
  assert.match(cacheSrc, /homeroomAllClear\?: boolean/);
  assert.match(cacheSrc, /homeroomNextGapUrl\?: string/);

  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');
  assert.match(homeSrc, /buildWidgetRhythmFields/);
  assert.match(homeSrc, /\.\.\.rhythmProjection/);

  const hrSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/homeroom.tsx'), 'utf8');
  assert.match(hrSrc, /patchEduPiWidgetSnapshot\(buildWidgetHomeroomFields\(dailyClearance\)\)/);

  const swiftSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift'),
    'utf8',
  );
  assert.match(swiftSrc, /struct EduPiMiniRingView: View/);
  assert.match(swiftSrc, /let todayRingPercent: Int\?/);
  assert.match(swiftSrc, /let homeroomAllClear: Bool\?/);
  assert.match(swiftSrc, /\.supportedFamilies\(\[\.systemSmall, \.systemMedium, \.accessoryCircular, \.accessoryRectangular\]\)/);
  assert.match(swiftSrc, /case \.accessoryCircular:/);
  assert.match(swiftSrc, /已上 \\\(entry\.snapshot\.todayClassesDone/);
  assert.match(swiftSrc, /今日全清/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 109);
});
