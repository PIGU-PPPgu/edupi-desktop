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

test('M114: chat 2x2 starter deck, jump-to-latest pill, bubble footer PDF shortcut & Build 101 sentinels', () => {
  const chatSrc = readRel('mobile/src/app/chat.tsx');
  assert.match(chatSrc, /starterDeckGrid/);
  assert.match(chatSrc, /全网免登录组卷/);
  assert.match(chatSrc, /40 分钟备课教案/);
  assert.match(chatSrc, /回到最新/);

  const bubbleSrc = readRel('mobile/src/components/ChatMessageBubble.tsx');
  assert.match(bubbleSrc, /msgFooterPillBtn/);
  assert.match(bubbleSrc, /排版 PDF/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 101);
  assert.match(readRel('mobile/src/utils/releaseNotes.ts'), /build_number:\s*101/);
});
