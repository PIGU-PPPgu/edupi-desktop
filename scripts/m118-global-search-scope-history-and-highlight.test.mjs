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

const sh = await import(path.join(ROOT, 'mobile/src/utils/searchHistoryHelpers.ts'));

test('M118: appendRecentSearch deduplicates & caps history; splitHighlightSegments highlights case-insensitively', () => {
  let hist = [];
  hist = sh.appendRecentSearch(hist, '一元一次方程', 4);
  hist = sh.appendRecentSearch(hist, '期中评语', 4);
  hist = sh.appendRecentSearch(hist, '  一元一次方程 ', 4);
  assert.deepEqual(hist, ['一元一次方程', '期中评语']);

  for (const w of ['A', 'B', 'C', 'D']) hist = sh.appendRecentSearch(hist, w, 4);
  assert.equal(hist.length, 4);
  assert.equal(hist[0], 'D');

  const segs = sh.splitHighlightSegments('七年级 Math 公开真题 math 练习', 'math');
  assert.equal(segs.filter((s) => s.match).length, 2);
  assert.equal(segs.map((s) => s.text).join(''), '七年级 Math 公开真题 math 练习');
});

test('M118: GlobalSearchSheet scope pills, persisted recent history & open-web fallback + Build 105 sentinels', () => {
  const src = readRel('mobile/src/components/GlobalSearchSheet.tsx');
  assert.match(src, /edupi_global_search_history_v1/);
  assert.match(src, /最近搜索/);
  assert.match(src, /scopePills/);
  assert.match(src, /splitHighlightSegments/);
  assert.match(src, /免登录全网搜公开真题/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 105);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*105/);
});
