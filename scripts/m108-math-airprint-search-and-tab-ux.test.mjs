#!/usr/bin/env node
/**
 * M108 Regression Suite: Nested Math/Cases Cards + AirPrint File Card + In-Chat Search + 5-Tab Scroll-to-Top & Badges (Build 95)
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

test('M108-1: markdownParser handles nested fractions, roots, subscripts, geometry symbols & cases math_block', () => {
  const mod = loadTsModule('mobile/src/utils/markdownParser.ts');
  const nested = mod.prettifyLatexExpr('\\dfrac{\\sqrt{x+1}}{x_{1} + x^{2}}');
  assert.match(nested, /√\(x\+1\)/);
  assert.match(nested, /x₁/);
  assert.match(nested, /x²/);

  const geom = mod.prettifyLatexExpr('\\triangle ABC \\cong \\triangle DEF, AB \\perp CD, \\odot O');
  assert.equal(geom, '△ ABC ≅ △ DEF, AB ⊥ CD, ⊙ O');

  const md = `由题可得方程组：

$$
\\begin{cases}
2x + y = 5 \\\\
x - y = 1
\\end{cases}
$$

解得 $x_{1} = 2, y_{1} = 1$。`;
  const blocks = mod.parseMarkdownBlocks(md);
  const mathBlock = blocks.find((b) => b.type === 'math_block');
  assert.ok(mathBlock, 'expected math_block');
  assert.equal(mathBlock.isCases, true);
  assert.equal(mathBlock.lines.length, 2);
  assert.equal(mathBlock.lines[0], '2x + y = 5');
  assert.equal(mathBlock.lines[1], 'x - y = 1');

  const mdTextSrc = read('mobile/src/ui/MarkdownText.tsx');
  assert.match(mdTextSrc, /block\.type === 'math_block'/);
  assert.match(mdTextSrc, /mathCasesBrace/);
});

test('M108-2: tabScrollToTop pub-sub dispatches active-tab scroll & badge snapshots cleanly', () => {
  const mod = loadTsModule('mobile/src/utils/tabScrollToTop.ts');
  let hits = 0;
  const unsubScroll = mod.subscribeTabScrollToTop('tasks', () => {
    hits += 1;
  });
  mod.emitTabScrollToTop('tasks');
  mod.emitTabScrollToTop('index');
  assert.equal(hits, 1);
  unsubScroll();
  mod.emitTabScrollToTop('tasks');
  assert.equal(hits, 1);

  let latestBadge = 0;
  const unsubBadge = mod.subscribeTabBadgeCounts((map) => {
    latestBadge = map.tasks ?? 0;
  });
  mod.setTabBadgeCount('tasks', 4);
  assert.equal(latestBadge, 4);
  assert.equal(mod.getTabBadgeSnapshot().tasks, 4);
  unsubBadge();
});

test('M108-3: AirPrint in ChatFileCard, In-Chat Search in chat.tsx, 5-Tab wiring & Build 95 metadata', () => {
  const fileCardSrc = read('mobile/src/components/ChatFileCard.tsx');
  assert.match(fileCardSrc, /Print\.printAsync/);
  assert.match(fileCardSrc, /原生 AirPrint 直接打印/);

  const chatSrc = read('mobile/src/app/chat.tsx');
  assert.match(chatSrc, /inChatSearchOpen/);
  assert.match(chatSrc, /在本段对话中查找/);

  const layoutSrc = read('mobile/src/app/(tabs)/_layout.tsx');
  assert.match(layoutSrc, /emitTabScrollToTop\(route\.name\)/);
  assert.match(layoutSrc, /tabBadgePill/);

  for (const [file, key] of [
    ['mobile/src/app/(tabs)/index.tsx', 'scrollToTopKey="index"'],
    ['mobile/src/app/(tabs)/tasks.tsx', 'scrollToTopKey="tasks"'],
    ['mobile/src/app/(tabs)/homeroom.tsx', 'scrollToTopKey="homeroom"'],
    ['mobile/src/app/(tabs)/workbench.tsx', 'scrollToTopKey="workbench"'],
    ['mobile/src/app/(tabs)/classes.tsx', "subscribeTabScrollToTop('classes'"],
  ]) {
    assert.ok(read(file).includes(key), `${file} missing ${key}`);
  }

  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 95);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*95/);
});
