import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M128-1: AccountSheet exposes global /settings entry from all tabs & collapses redundant appearance card', () => {
  const acct = readText('mobile/src/components/AccountSheet.tsx');
  assert.match(acct, /router\.push\('\/settings'/);
  assert.match(acct, /应用设置与完整偏好/);
  assert.match(acct, /appearanceExpanded/);
  assert.match(acct, /可选外部数据副手/);
  assert.doesNotMatch(acct, /万事留痕班务引擎/);
});

test('M128-2: classes.tsx retires legacy SpaceClassroomSheet & homeroom.tsx keeps risk/care in-place', () => {
  const classesSrc = readText('mobile/src/app/(tabs)/classes.tsx');
  assert.doesNotMatch(classesSrc, /SpaceClassroomSheet/);
  assert.match(classesSrc, /pathname:\s*'\/classroom-studio'/);

  const homeroomSrc = readText('mobile/src/app/(tabs)/homeroom.tsx');
  assert.doesNotMatch(homeroomSrc, /router\.push\('\/\(tabs\)\/tasks\?tab=notices'/);
  assert.match(homeroomSrc, /setCareRadarOpen\(true\)/);
});

test('M128-3: cloud-space.tsx adds direct upload button & Home upload menu opens QuickSnapSheet directly', () => {
  const cloudSrc = readText('mobile/src/app/cloud-space.tsx');
  assert.match(cloudSrc, /expo-document-picker/);
  assert.match(cloudSrc, /useUploadMaterialMutation/);
  assert.match(cloudSrc, /上传教学材料到云空间/);

  const homeSrc = readText('mobile/src/app/(tabs)/index.tsx');
  assert.match(homeSrc, /上传教学材料[\s\S]{0,240}setQuickSnapOpen\(true\)/);
});

test('M128-4: Build 115 release metadata & rebuild log are updated cleanly', () => {
  const appJson = JSON.parse(readText('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 115);
  const rnSrc = readText('mobile/src/utils/releaseNotes.ts');
  assert.match(rnSrc, /build_number:\s*115/);
  assert.match(rnSrc, /淘汰旧版重复入口/);
  const logSrc = readText('docs/plans/2026-11-22-mobile-rebuild.md');
  assert.match(logSrc, /### M128（第三阶段 · P5）/);
});
