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

const rj = await import(path.join(ROOT, 'mobile/src/utils/rosterQuickJump.ts'));

test('M115: buildRosterQuickBuckets & filterRosterByBucket group large classes by number ranges or surnames', () => {
  const rows = Array.from({ length: 48 }, (_, i) => ({ name: `学生${i + 1}`, no: i + 1 }));
  const buckets = rj.buildRosterQuickBuckets(rows);
  assert.deepEqual(
    buckets.map((b) => [b.key, b.count]),
    [
      ['no:1-15', 15],
      ['no:16-30', 15],
      ['no:31-45', 15],
      ['no:46+', 3],
    ],
  );
  assert.equal(rj.filterRosterByBucket(rows, 'no:46+').length, 3);

  const surnameRows = [
    { name: '张一' },
    { name: '张二' },
    { name: '张三' },
    { name: '李一' },
    { name: '李二' },
    { name: '王一' },
  ];
  const surBuckets = rj.buildRosterQuickBuckets(surnameRows);
  assert.equal(surBuckets[0].key, 'sur:张');
  assert.equal(rj.filterRosterByBucket(surnameRows, 'sur:张').length, 3);
});

test('M115: Avatar ringColor, classes dual-density & quick-jump wiring + Build 102 sentinels', () => {
  const avatarSrc = readRel('mobile/src/ui/Avatar.tsx');
  assert.match(avatarSrc, /ringColor\?: string/);

  const classesSrc = readRel('mobile/src/app/(tabs)/classes.tsx');
  assert.match(classesSrc, /edupi_roster_density_v1/);
  assert.match(classesSrc, /toggleRosterDensity/);
  assert.match(classesSrc, /buildRosterQuickBuckets/);
  assert.match(classesSrc, /ringColor=\{hasRisk \? colors\.accent : undefined\}/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 102);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*102/);
});
