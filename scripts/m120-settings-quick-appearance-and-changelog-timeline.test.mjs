import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('M120: settings screen exposes root-level Appearance Quick-Control Card (mode + 7 swatches + font scale)', () => {
  const settingsSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/settings.tsx'),
    'utf8',
  );
  assert.match(settingsSrc, /APPEARANCE_MODE_OPTIONS/);
  assert.match(settingsSrc, /FONT_SCALE_SEGMENT_OPTIONS/);
  assert.match(settingsSrc, /外观与阅读体验/);
  assert.match(settingsSrc, /随手调外观/);
  assert.match(settingsSrc, /setAppearancePreference\(next\)/);
  assert.match(settingsSrc, /setAccentPreset\(opt\.id\)/);
  assert.match(settingsSrc, /setFontScalePreset\(next\)/);
  assert.match(settingsSrc, /swatchStrip/);
  assert.match(settingsSrc, /全局阅读字号/);
});

test('M120: ReleaseChangelogSheet renders vertical editorial timeline & Build 107 metadata is wired', () => {
  const modalSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/WhatsNewModal.tsx'),
    'utf8',
  );
  assert.match(modalSrc, /timelineRailCol/);
  assert.match(modalSrc, /timelineDotHalo/);
  assert.match(modalSrc, /timelineConnector/);
  assert.match(modalSrc, /当前安装/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 107);

  const releaseNotesSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'),
    'utf8',
  );
  assert.match(releaseNotesSrc, /build_number:\s*107/);
  assert.match(releaseNotesSrc, /外观三件套快控台/);
});
