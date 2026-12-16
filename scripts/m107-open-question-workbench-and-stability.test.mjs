#!/usr/bin/env node
/**
 * M107 Regression Suite: Visual Open-Web Question Workbench & Basket Composer + Cloud Memory/Feeder Stability (Build 94)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
function loadTs() {
  for (const candidate of ['typescript', path.join(ROOT, 'mobile/node_modules/typescript')]) {
    try {
      return require(candidate);
    } catch {
      // next
    }
  }
  throw new Error('typescript module not found');
}
const ts = loadTs();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTsModule(relPath) {
  const src = read(relPath);
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', transpiled)(mod.exports, () => ({}), mod);
  return mod.exports;
}

test('M107-1: parseOpenQuestionsFromSummary splits real K12 markdown into structured selectable cards with stem, answer & citations', () => {
  const mod = loadTsModule('supabase/functions/edupi-mobile-chat/core-v2-engine.ts');
  const sample = `根据您的要求，以下是八年级数学一次函数真题：

**题目1：**
选择题（基础）：已知一次函数 y = kx + b 的图像经过第一、二、四象限，则 k、b 满足（ ）
A. k > 0, b > 0   B. k < 0, b > 0   C. k < 0, b < 0   D. k > 0, b < 0
**答案：** 选 B。图像下降故 k < 0，与 y 轴交于正半轴故 b > 0。

**题目2：**
解答题（拔高）：已知直线 y = 2x - 4 分别交 x 轴、y 轴于 A、B 两点，求 △OAB 的面积及点 P 坐标。
**解析：** 令 y = 0 得 A(2,0)，令 x = 0 得 B(0,-4)，故面积 S = 1/2 × 2 × 4 = 4。`;

  const items = mod.parseOpenQuestionsFromSummary(sample, [
    { title: '闵行区八年级期末调研', url: 'https://tilearn.space/2024-final.pdf' },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].question_type, '选择题');
  assert.equal(items[0].difficulty, '基础');
  assert.match(items[0].stem, /第一、二、四象限/);
  assert.match(items[0].answer, /选 B/);
  assert.equal(items[1].question_type, '解答题');
  assert.equal(items[1].difficulty, '拔高');
  assert.match(items[1].answer, /面积 S =/);
  assert.equal(items[0].source_url, 'https://tilearn.space/2024-final.pdf');
});

test('M107-2: security-guards prunes expired rate-limit entries & local_perception_feeder avoids false warning when cloud zhixue is ok', () => {
  const sec = loadTsModule('supabase/functions/edupi-mobile-chat/security-guards.ts');
  sec._resetInviteRateLimitForTest();
  sec.checkInviteRedeemRateLimit('1.2.3.4', 1_000_000);
  sec.checkInviteRedeemRateLimit('5.6.7.8', 1_000_500);
  const removed = sec.pruneExpiredInviteRateEntries(1_000_000 + 11 * 60 * 1000);
  assert.equal(removed, 2);

  const feederSrc = read('scripts/edupi-local-perception-feeder.py');
  assert.match(feederSrc, /if zx_needs_reauth and not hb_meta\["zhixue_ok"\]:/);
  assert.match(feederSrc, /cloud_ok_local_cookie_needs_reauth/);

  const healthSrc = read('supabase/functions/edupi-mobile-chat/source-health.ts');
  assert.match(healthSrc, /免登录全网公开搜题已就绪/);
});

test('M107-3: Edge open_question_search, mobile visual question-bank workbench, chat autoSend & Build 94 metadata', () => {
  const indexSrc = read('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /if \(action === "open_question_search"\)/);
  assert.match(indexSrc, /parseOpenQuestionsFromSummary\(/);

  const apiSrc = read('mobile/src/api/chat.ts');
  assert.match(apiSrc, /export async function searchOpenQuestionsMobile/);

  const qbSrc = read('mobile/src/app/question-bank.tsx');
  assert.match(qbSrc, /buildSelectedQuestionsComposePrompt/);
  assert.match(qbSrc, /免登录全网公开搜题/);
  assert.match(qbSrc, /选题篮 · 已选/);
  assert.match(qbSrc, /排印刷 PDF 卷/);
  assert.match(qbSrc, /排可编辑 Word/);

  const chatSrc = read('mobile/src/app/chat.tsx');
  assert.match(chatSrc, /autoSend\?: string/);
  assert.match(chatSrc, /公开搜题与选题组卷台/);

  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 94);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*94/);
});
