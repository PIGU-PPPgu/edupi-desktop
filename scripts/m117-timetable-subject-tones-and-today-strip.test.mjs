import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const tt = await import(path.join(ROOT, 'mobile/src/utils/timetableVisualHelpers.ts'));

test('M117: resolveSubjectEditorialTone & computeTodaySlotHighlights identify subject tones, live, and next slots', () => {
  assert.equal(tt.resolveSubjectEditorialTone('初二数学', false).key, 'math');
  assert.equal(tt.resolveSubjectEditorialTone('语文写作', true).key, 'chinese');
  assert.equal(tt.resolveSubjectEditorialTone('英语听力', false).key, 'english');
  assert.equal(tt.resolveSubjectEditorialTone('初中物理', false).key, 'science');
  assert.equal(tt.resolveSubjectEditorialTone('历史', false).key, 'humanities');
  assert.equal(tt.formatPeriodStartTime(1), '08:00');
  assert.equal(tt.formatPeriodStartTime(5), '14:00');

  const hl = tt.computeTodaySlotHighlights(
    [
      { id: 's1', day_of_week: 3, period: 1, subject: '数学' },
      { id: 's2', day_of_week: 3, period: 2, subject: '几何' },
      { id: 's3', day_of_week: 3, period: 5, subject: '语文' },
      { id: 's4', day_of_week: 4, period: 1, subject: '英语' },
    ],
    3,
    8 * 60 + 20, // inside period 1 (08:00..08:45)
  );
  assert.equal(hl.liveSlotId, 's1');
  assert.equal(hl.nextSlotId, 's2');
  assert.equal(hl.todaySlots.length, 3);
});

test('M117: WeeklyTimetableGrid, schedule today strip & Build 104 sentinels', () => {
  const gridSrc = readRel('mobile/src/components/WeeklyTimetableGrid.tsx');
  assert.match(gridSrc, /resolveSubjectEditorialTone/);
  assert.match(gridSrc, /formatPeriodStartTime/);
  assert.match(gridSrc, /nextSlotId/);

  const schedSrc = readRel('mobile/src/app/schedule.tsx');
  assert.match(schedSrc, /今日课序/);
  assert.match(schedSrc, /computeTodaySlotHighlights/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 104);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*104/);
});
