import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('M137-1: mobile API contract exposes M135 Ebbinghaus, regression confidence, and call_on_pool types', () => {
  const apiSrc = read('mobile/src/api/l4AndSpace.ts');
  for (const field of [
    'slope_per_exam?: number',
    'ewma_score?: number',
    'confidence?: number',
    'call_on_pool?:',
    'retention_pct?: number',
    'stability_days?: number',
    'is_relapsed?: boolean',
    'urgency_tier?:',
    'urgency_score?: number',
    'avg_retention_pct?: number',
    'relapsed_count?: number',
  ]) {
    assert.ok(apiSrc.includes(field), `Expected ${field} in l4AndSpace.ts`);
  }
});

test('M137-2: CorrectionLedgerSheet surfaces Ebbinghaus retention, relapse badges, and risk/urgent/topic switcher', () => {
  const src = read('mobile/src/components/CorrectionLedgerSheet.tsx');
  assert.ok(src.includes("useState<'risk' | 'urgent' | 'topic'>('risk')"));
  assert.ok(src.includes('按遗忘风险'));
  assert.ok(src.includes('仅急需'));
  assert.ok(src.includes('按知识点'));
  assert.ok(src.includes('过关后复发'));
  assert.ok(src.includes('保留 ${item.retention_pct}%'));
  assert.ok(src.includes('平均保留 ${rc.avg_retention_pct}%'));
  assert.ok(src.includes('复发预警'));
});

test('M137-3: PreClassOnStageCard provides 0ms call_on_pool rotation and denoised trend slope/confidence badges', () => {
  const src = read('mobile/src/components/PreClassOnStageCard.tsx');
  assert.ok(src.includes('callOnRotation'));
  assert.ok(src.includes('call_on_pool'));
  assert.ok(src.includes('换一组人'));
  assert.ok(src.includes('斜率 '));
  assert.ok(src.includes('置信 ${st.confidence}%'));
  assert.ok(src.includes('一键出课前热身 PDF'), 'Must preserve M94 warmup PDF button label');
  // Hooks must appear before early `if (!data) return null;`
  const rotIdx = src.indexOf('setCallOnRotation');
  const memoIdx = src.indexOf('activeCallOnSuggestions = useMemo');
  const earlyReturnIdx = src.indexOf('if (!data) return null;');
  assert.ok(rotIdx > 0 && memoIdx > rotIdx && earlyReturnIdx > memoIdx, 'React hooks must stay before early return');
});

test('M137-4: cloud-space adds formula-only filter, quick BM25 search chips, and offlineQueued display', () => {
  const src = read('mobile/src/app/cloud-space.tsx');
  assert.ok(src.includes('onlyFormulaFiles'));
  assert.ok(src.includes('含公式文档'));
  assert.ok(src.includes('QUICK_SEARCH_CHIPS'));
  assert.ok(src.includes('弱网待发'));
  assert.ok(src.includes('job.offlineQueued'));
});

test('M137-5: app.json and releaseNotes.ts bumped cleanly to Build 124+', () => {
  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 124, `Expected buildNumber >= 124, got ${appJson.expo.ios.buildNumber}`);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.ok(notesSrc.includes('build_number: 124'));
});
