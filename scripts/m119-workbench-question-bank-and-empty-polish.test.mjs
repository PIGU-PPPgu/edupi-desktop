import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('M119: workbench exposes 1-tap open question bank banner & question-bank supports auto-collapsing filters', () => {
  const workbenchSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/workbench.tsx'),
    'utf8',
  );
  assert.match(workbenchSrc, /openBankBanner/);
  assert.match(workbenchSrc, /公开搜题与组卷/);
  assert.match(workbenchSrc, /router\.push\('\/question-bank' as Href\)/);

  const qbSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/question-bank.tsx'),
    'utf8',
  );
  assert.match(qbSrc, /const \[filtersExpanded, setFiltersExpanded\] = useState\(true\);/);
  assert.match(qbSrc, /setFiltersExpanded\(false\)/);
  assert.match(qbSrc, /筛选条件：\{selectedGrade\} · \{selectedSubject\} · \{selectedType\} · \{selectedDifficulty\}/);
  assert.match(qbSrc, /收起筛选/);
  assert.match(qbSrc, /调整筛选/);
  assert.match(qbSrc, /openResults\.length === 0 \?/);
});

test('M119: EmptyState double-ring medallion, ListFoldFooter reading progress bar & Build 106 release notes', () => {
  const emptySrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/ui/EmptyState.tsx'),
    'utf8',
  );
  assert.match(emptySrc, /medallionHalo/);
  assert.match(emptySrc, /colors\.accentSoft/);
  assert.match(emptySrc, /colors\.accentBorder/);

  const footerSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/ui/ListFoldFooter.tsx'),
    'utf8',
  );
  assert.match(footerSrc, /progressTrack/);
  assert.match(footerSrc, /progressFill/);
  assert.match(footerSrc, /progressPercent/);
  assert.match(footerSrc, /fontVariant:\s*\['tabular-nums'\]/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 106);

  const releaseNotesSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'),
    'utf8',
  );
  assert.match(releaseNotesSrc, /build_number:\s*106/);
  assert.match(releaseNotesSrc, /自动折叠筛选/);
});
