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

const rhythm = await import(path.join(ROOT, 'mobile/src/utils/todayRhythmMetrics.ts'));

test('M113: computeTodayRhythmMetrics computes class completion, active class index, and ring percent', () => {
  const res = rhythm.computeTodayRhythmMetrics({
    tasks: [{ stage: 'done' }, { stage: 'done' }, { stage: 'todo' }, { stage: 'progress' }],
    todayTimetable: [
      { period: 1, subject: '数学' },
      { period: 2, subject: '数学' },
      { period: 5, subject: '几何' },
    ],
    nowMinutes: 10 * 60 + 15, // after period 1 (08:00-08:40) & period 2 (08:55-09:35), before period 5 (14:00)
  });

  assert.equal(res.completedClasses, 2);
  assert.equal(res.totalClasses, 3);
  assert.equal(res.activeClassIdx, 2);
  assert.equal(res.completedTasks, 2);
  assert.equal(res.totalTasks, 4);
  assert.equal(res.ringPercent, Math.round((4 / 7) * 100));
  assert.equal(res.summaryText, '课节 2/3 · 任务 2/4');
});

test('M113: TodayProgressRing, Home wiring, and Build 100 metadata sentinels', () => {
  const ringSrc = readRel('mobile/src/components/TodayProgressRing.tsx');
  assert.match(ringSrc, /react-native-svg/);
  assert.match(ringSrc, /今日教学进度/);

  const homeSrc = readRel('mobile/src/app/(tabs)/index.tsx');
  assert.match(homeSrc, /TodayProgressRing/);
  assert.match(homeSrc, /computeTodayRhythmMetrics/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 100);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*100/);
});
