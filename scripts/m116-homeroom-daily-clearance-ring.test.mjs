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

const hr = await import(path.join(ROOT, 'mobile/src/utils/homeroomCloseoutMetrics.ts'));

test('M116: computeHomeroomDailyClearance computes 4-item homeroom vs 2-item subject teacher clearance', () => {
  const partial = hr.computeHomeroomDailyClearance({
    canManageHomeroom: true,
    attendanceSubmitted: true,
    dutyStatusLabel: '待验收',
    pendingRisksAndFollowups: 2,
    pendingShopOrders: 0,
  });
  assert.equal(partial.totalCount, 4);
  assert.equal(partial.doneCount, 2);
  assert.equal(partial.allClear, false);

  const cleared = hr.computeHomeroomDailyClearance({
    canManageHomeroom: true,
    attendanceSubmitted: true,
    dutyStatusLabel: '已验收',
    pendingRisksAndFollowups: 0,
    pendingShopOrders: 0,
  });
  assert.equal(cleared.doneCount, 4);
  assert.equal(cleared.allClear, true);

  const subjectTeacher = hr.computeHomeroomDailyClearance({
    canManageHomeroom: false,
    attendanceSubmitted: false,
    dutyStatusLabel: '未排班',
    pendingRisksAndFollowups: 0,
    pendingShopOrders: 0,
  });
  assert.equal(subjectTeacher.totalCount, 2);
  assert.equal(subjectTeacher.allClear, true);
});

test('M116: HomeroomClearanceRingCard, homeroom wiring & Build 103 sentinels', () => {
  const cardSrc = readRel('mobile/src/components/HomeroomClearanceRingCard.tsx');
  assert.match(cardSrc, /react-native-svg/);
  assert.match(cardSrc, /今日班务已全部清零/);

  const hrSrc = readRel('mobile/src/app/(tabs)/homeroom.tsx');
  assert.match(hrSrc, /HomeroomClearanceRingCard/);
  assert.match(hrSrc, /computeHomeroomDailyClearance/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 103);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*103/);
});
