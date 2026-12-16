#!/usr/bin/env node
/**
 * M104 Regression Suite: Zero-Login Open-Web Question Search + DeepSeek reasoning_content Tool Fix + Adaptive Fast Thinking (Build 91)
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
  const fn = new Function('exports', 'require', 'module', transpiled);
  fn(mod.exports, () => ({}), mod);
  return mod.exports;
}

test('M104-1: core-v2-engine routes question/exam queries to edupi_web_search (not forced Jyeoo/21cnjy) and intercepts login deflection / text-wall laziness', () => {
  const coreSrc = read('supabase/functions/edupi-mobile-chat/core-v2-engine.ts');
  assert.match(coreSrc, /lesson_prep:\s*\[[\s\S]*?"edupi_web_search"/);
  assert.match(coreSrc, /stem_math:\s*\[[\s\S]*?"edupi_web_search"/);
  assert.match(coreSrc, /搜题\|找题\|真题\|题库\|组卷/);

  const mod = loadTsModule('supabase/functions/edupi-mobile-chat/core-v2-engine.ts');
  // 1) Deflecting to Jyeoo/21cnjy login/download is intercepted immediately!
  const loginDeflect = mod.detectPrematureTypesetHesitation({
    intent: 'stem_math',
    userText: '帮我找几道八年级一次函数期末真题出一份练习卷',
    draftText: '已为您找到在线链接，新题原卷需从链接下载，请前往菁优网登录后下载传给我后按你的模板重排。',
    toolsExecutedCount: 0,
    allowTools: true,
  });
  assert.equal(loginDeflect.hesitated, true);
  assert.equal(loginDeflect.reason, 'external_login_deflection');
  assert.match(loginDeflect.repairPrompt, /edupi_web_search/);

  // 2) Dumping a >=650-char text worksheet instead of calling doc tool is intercepted!
  const fakeLongPaper =
    '八年级一次函数期末练习卷\n一、选择题（每题 3 分，共 36 分）\n' +
    Array.from(
      { length: 12 },
      (_, i) =>
        `${i + 1}. 已知一次函数 y = ${i + 2}x - ${i + 1} 经过点 (${i}, ${i + 3})，求解析式与图像交点坐标及面积问题。\nA. y = 2x + 1   B. y = 2x - 1   C. y = -2x + 3   D. y = x + 3`,
    ).join('\n');
  const wallDump = mod.detectPrematureTypesetHesitation({
    intent: 'lesson_prep',
    userText: '请帮我生成一份八年级下册一次函数期末巩固练习卷 PDF，含选择题和解答题，难度适中并带答案解析',
    draftText: fakeLongPaper,
    toolsExecutedCount: 0,
    allowTools: true,
  });
  assert.equal(wallDump.hesitated, true);
  assert.equal(wallDump.reason, 'dumped_text_wall_instead_of_doc');
});

test('M104-2: index.ts abolishes forced external download rule, fixes DeepSeek reasoning_content, adds adaptive thinking gate, 260ms flush & 135s wall-clock guard', () => {
  const indexSrc = read('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /免登录全网找题与直接出卷铁律/);
  assert.doesNotMatch(indexSrc, /新题原卷需从链接下载，传给我后按你的模板重排/);
  assert.match(indexSrc, /needsDeepReasoningForTurn/);
  assert.match(indexSrc, /thinking:\s*\{\s*type:\s*"disabled"\s*\}/);
  assert.match(indexSrc, /reasoning_content:\s*roundReasoning/);
  assert.match(indexSrc, /Date\.now\(\)\s*-\s*lastFlushAt\s*>=\s*260/);
  assert.match(indexSrc, /WALL_CLOCK_SOFT_BUDGET_MS\s*=\s*135_000/);
});

test('M104-3: edupi-doc-studio.py /search/web & harness.ts edupi_web_search zero-login open search + Build 91 metadata', () => {
  const studioSrc = read('scripts/edupi-doc-studio.py');
  assert.match(studioSrc, /def search_open_web\(/);
  assert.match(studioSrc, /if path == "\/search\/web":/);
  assert.match(studioSrc, /"login_required": False/);

  const harnessSrc = read('supabase/functions/edupi-mobile-chat/harness.ts');
  assert.match(harnessSrc, /callDocStudio\(\s*"\/search\/web"/);
  assert.match(harnessSrc, /k12_questions/);
  assert.match(harnessSrc, /login_required: false/);

  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 91);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*91/);
});
