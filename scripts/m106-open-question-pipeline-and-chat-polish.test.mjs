#!/usr/bin/env node
/**
 * M106 Regression Suite: Multi-Source Open K12 Question Extraction + Voice Parity + Follow-Up Chips & Session PDF Export (Build 93)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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

test('M106-1: edupi-doc-studio.py URL cleaner, gated-domain skipper & gated-content detector enforce zero login/paywall bypass', () => {
  const pyOut = execFileSync(
    'python3',
    [
      '-B',
      '-c',
      `
import ast, importlib.util, json, re, types, urllib.parse
studio_path = ${JSON.stringify(path.join(ROOT, 'scripts/edupi-doc-studio.py'))}
try:
    spec = importlib.util.spec_from_file_location("doc_studio", studio_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
except ModuleNotFoundError:
    # Bare CI runners without server venv deps (lxml/matplotlib/docx) still test the real stdlib URL/gate helpers via AST extraction.
    with open(studio_path, "r", encoding="utf-8") as fh:
        tree = ast.parse(fh.read(), filename=studio_path)
    wanted = {
        "_GATED_QUESTION_HOST_HINTS",
        "_GATED_PATH_HINTS",
        "_GATED_CONTENT_RE",
        "_clean_public_url",
        "_is_gated_question_url",
        "_looks_like_gated_content",
    }
    picked = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in wanted:
            picked.append(node)
        elif isinstance(node, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id in wanted for t in node.targets
        ):
            picked.append(node)
    ns = {"re": re, "urllib": urllib}
    exec(compile(ast.Module(body=picked, type_ignores=[]), studio_path, "exec"), ns)
    mod = types.SimpleNamespace(**ns)
print(json.dumps({
  "clean": mod._clean_public_url("https://example.edu.cn/math/1.html?utm_source=openai&page=2"),
  "gated_jyeoo": mod._is_gated_question_url("https://www.jyeoo.com/math/ques/detail/abc"),
  "gated_21": mod._is_gated_question_url("https://zy.21cnjy.com/26014358"),
  "gated_login": mod._is_gated_question_url("https://open.edu.cn/login?next=/paper"),
  "open_edu": mod._is_gated_question_url("https://tilearn.space/2024-midterm.html"),
  "gated_txt": mod._looks_like_gated_content("请先登录后查看完整答案，开通VIP立即购买下载"),
  "open_txt": mod._looks_like_gated_content("八年级数学期末测试题：1. 已知一次函数 y = 2x + 1 经过点 (1, 3)，求该函数图像与坐标轴围成的三角形面积及解析式推导过程，并比较两条直线的位置关系与交点坐标。"),
}, ensure_ascii=False))
`,
    ],
    { encoding: 'utf8' },
  );
  const res = JSON.parse(pyOut.trim());
  assert.equal(res.clean, 'https://example.edu.cn/math/1.html?page=2');
  assert.equal(res.gated_jyeoo, true);
  assert.equal(res.gated_21, true);
  assert.equal(res.gated_login, true);
  assert.equal(res.open_edu, false);
  assert.equal(res.gated_txt, true);
  assert.equal(res.open_txt, false);

  const studioSrc = read('scripts/edupi-doc-studio.py');
  assert.match(studioSrc, /def search_open_k12_questions\(/);
  assert.match(studioSrc, /if path == "\/search\/questions":/);
  assert.match(studioSrc, /"skipped_gated_domains": skipped_gated/);
});

test('M106-2: Edge harness, core-v2-engine, index & voice relay wire edupi_open_question_search / search_open_questions', () => {
  const harnessSrc = read('supabase/functions/edupi-mobile-chat/harness.ts');
  assert.match(harnessSrc, /name: "edupi_open_question_search"/);
  assert.match(harnessSrc, /callDocStudio\(\s*"\/search\/questions"/);

  const coreSrc = read('supabase/functions/edupi-mobile-chat/core-v2-engine.ts');
  assert.match(coreSrc, /lesson_prep:\s*\[[\s\S]*?"edupi_open_question_search"/);
  assert.match(coreSrc, /stem_math:\s*\[[\s\S]*?"edupi_open_question_search"/);
  assert.match(coreSrc, /tools:\s*\["edupi_open_question_search", "edupi_web_search"/);

  const indexSrc = read('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /case "edupi_open_question_search":/);

  const relaySrc = read('scripts/edupi-voice-relay.py');
  assert.match(relaySrc, /"name": "search_open_questions"/);
  assert.match(relaySrc, /\/search\/questions/);
  assert.match(relaySrc, /"search_open_questions": "免登录全网公开搜题"/);
});

test('M106-3: buildContextualFollowUpChips, history search/filter, session PDF export & Build 93 metadata', () => {
  const bubbleSrc = read('mobile/src/components/ChatMessageBubble.tsx');
  assert.match(bubbleSrc, /edupi_open_question_search:\s*'全网公开搜题'/);
  assert.match(bubbleSrc, /export function buildContextualFollowUpChips/);
  assert.match(bubbleSrc, /convertChipScroll/);

  // Extract and unit-test buildContextualFollowUpChips purely via TS transpile
  const fnMatch = bubbleSrc.match(/export function buildContextualFollowUpChips[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'buildContextualFollowUpChips function must exist');
  const transpiled = ts.transpileModule(
    fnMatch[0].replace(/:\s*ContextualFollowUpChip\[\]/g, ''),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', transpiled)(mod.exports, mod);
  const qChips = mod.exports.buildContextualFollowUpChips(
    '八年级数学一次函数期末真题\n一、选择题\n1. 已知一次函数 y = 2x - 1 经过点 (2, 3)，求图像与两坐标轴围成的面积。\n参考答案：选 B。详细解析见下，适合期末巩固。',
  );
  assert.equal(qChips.length, 3);
  assert.equal(qChips[0].label, '换 3 道更有梯度的题');

  const planChips = mod.exports.buildContextualFollowUpChips(
    '本节课教学目标围绕一次函数图像性质展开，首先通过生活实例引入斜率与截距含义，随后分组探究参数变化对图像平移与倾斜程度的影响，最后通过课堂反馈确认薄弱点并布置针对性分层巩固任务，整体节奏控制在四十分钟内，兼顾基础与中等生课堂参与度，并在板书右侧留出易错符号提醒区，帮助学生建立数形结合直观认识与解题规范。',
  );
  assert.equal(planChips.length, 2);
  assert.equal(planChips[0].label, '精简成 3 条要点');

  assert.equal(mod.exports.buildContextualFollowUpChips('好的，收到。').length, 0);

  const chatSrc = read('mobile/src/app/chat.tsx');
  assert.match(chatSrc, /sessions\.length > 2/);
  assert.match(chatSrc, /historyFilterRow/);
  assert.match(chatSrc, /导出本对话 PDF/);
  assert.match(chatSrc, /exportArtifactPdfAndShare/);

  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 93);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*93/);
});
