#!/usr/bin/env node
/**
 * M105 Regression Suite: Mobile Chat UI & Interaction Overhaul (Build 92)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M105-1: ThinkingMorphCard defaults to compact 1-line bar without auto-expanding giant particle card', () => {
  const src = read('mobile/src/ui/ThinkingMorphCard.tsx');
  assert.match(src, /const isExpanded = replaying \|\| manualExpandedForPhase === true;/);
  assert.match(src, /quietSummaryBtn/);
  assert.match(src, /已按《\$\{skillName\}》执行/);
});

test('M105-2: ChatMessageBubble de-emphasizes external question-bank cards and offers 1-tap PDF/Word conversion on long replies', () => {
  const src = read('mobile/src/components/ChatMessageBubble.tsx');
  assert.doesNotMatch(src, /点此内置浏览器打开并下载/);
  assert.match(src, /qbRefStrip/);
  assert.match(src, /参考来源（/);
  assert.match(src, /转为印刷 PDF/);
  assert.match(src, /!isLatestMessage && \(cleanAnswerMarkdown \|\| msg\.content\)\.length >= 420/);
  assert.match(src, /edupi_web_search:\s*'免登录全网检索'/);
});

test('M105-3: chat.tsx has zero-hijack scroll, 1-tap fast/deep toggle, 900ms fallback poll, 45s retry, open-search quick chip & Build 92 metadata', () => {
  const src = read('mobile/src/app/chat.tsx');
  assert.match(src, /userDraggingRef/);
  assert.match(src, /userScrolledAwayRef/);
  assert.match(src, /onScrollBeginDrag/);
  assert.match(src, /scrollBottomPill/);
  assert.match(src, /新内容/);
  assert.match(src, /speedToggleGroup/);
  assert.match(src, /极速直答/);
  assert.match(src, /全网找真题出卷/);
  assert.doesNotMatch(src, /请用 edupi_generate_word/);
  assert.match(src, /\}, 900\);/);
  assert.match(src, /pendingElapsedSec >= 45/);

  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 92);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*92/);
});
