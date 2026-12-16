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

const scale = await import(path.join(ROOT, 'mobile/src/utils/typographyScale.ts'));

test('M111: resolveScaledTypography scales fontSize and lineHeight cleanly across presets', () => {
  const base = {
    body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
    caption2: { fontSize: 11, lineHeight: 14, fontWeight: '500', letterSpacing: 0.15 },
  };

  assert.equal(scale.resolveScaledTypography(base, 'standard'), base);

  const compact = scale.resolveScaledTypography(base, 'compact');
  assert.ok(compact.body.fontSize < base.body.fontSize);
  assert.ok(compact.body.lineHeight < base.body.lineHeight);
  assert.equal(compact.caption2.letterSpacing, 0.15);

  const comfort = scale.resolveScaledTypography(base, 'comfort');
  assert.ok(comfort.body.fontSize > base.body.fontSize);
  assert.ok(comfort.body.lineHeight > base.body.lineHeight);
  assert.equal(scale.getFontScaleLabel('comfort'), '舒适');
  assert.equal(scale.isValidFontScalePreset('comfort'), true);
  assert.equal(scale.isValidFontScalePreset('giant'), false);
});

test('M111: useTheme, AccountSheet, settings, and Build 98 wiring sentinels', () => {
  const themeSrc = readRel('mobile/src/theme/useTheme.tsx');
  assert.match(themeSrc, /edupi_font_scale_preset_v1/);
  assert.match(themeSrc, /resolveScaledTypography/);
  assert.match(themeSrc, /setFontScalePresetGlobal/);

  const acctSrc = readRel('mobile/src/components/AccountSheet.tsx');
  assert.match(acctSrc, /全局阅读字号/);
  assert.match(acctSrc, /实时外观预览/);
  assert.match(acctSrc, /setFontScalePreset/);

  const settingsSrc = readRel('mobile/src/app/settings.tsx');
  assert.match(settingsSrc, /getFontScaleLabel/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 98);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*98/);
});
