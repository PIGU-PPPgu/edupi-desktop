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

test('M112: TabBar sliding capsule, frosted Sheet, interactive Toast, SearchField focus & Card depth sentinels', () => {
  const layoutSrc = readRel('mobile/src/app/(tabs)/_layout.tsx');
  assert.match(layoutSrc, /indicatorPillow/);
  assert.match(layoutSrc, /colors\.accentSoft/);

  const toastSrc = readRel('mobile/src/ui/Toast.tsx');
  assert.match(toastSrc, /ToastActionOptions/);
  assert.match(toastSrc, /dismissToast/);
  assert.match(toastSrc, /轻点关闭提示/);

  const sheetSrc = readRel('mobile/src/ui/Sheet.tsx');
  assert.match(sheetSrc, /BlurView/);
  assert.match(sheetSrc, /subtitle\?: string/);

  const searchSrc = readRel('mobile/src/ui/SearchField.tsx');
  assert.match(searchSrc, /focused \? colors\.accentBorder/);
  assert.match(searchSrc, /focused \? colors\.accent : colors\.textDim/);

  const cardSrc = readRel('mobile/src/ui/Card.tsx');
  assert.match(cardSrc, /variant === 'elevated' && isDark/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 99);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*99/);
});
