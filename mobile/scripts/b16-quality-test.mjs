#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..', '..');

function loadTsModule(relPath) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(
    (id) => {
      if (id === '@/api') return {};
      throw new Error(`Unexpected require: ${id}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

const md = loadTsModule('mobile/src/utils/markdownParser.ts');
const streamMerge = loadTsModule('mobile/src/utils/chatStreamMerge.ts');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('Running Build 16 (M23) Quality & Contract Tests...');

test('GFM table parser handles alignment, escaped pipes, and inline code pipes', () => {
  const sample = [
    '#### 分层辅导清单',
    '',
    '| 学生 | 掌握度 | 关键短板 | 建议动作 |',
    '| :--- | :---: | --- | ---: |',
    '| **程天乐** | 58.5 | `a|b` 运算与移项 | 课后 10 分钟面批 |',
    '| 林晓 | 91.0 | 审题速度 \\| 压轴题 | 布置 2 道拓展题 |',
  ].join('\n');
  const blocks = md.parseMarkdownBlocks(sample);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].level, 4);
  assert.equal(blocks[1].type, 'table');
  assert.deepEqual(blocks[1].headers, ['学生', '掌握度', '关键短板', '建议动作']);
  assert.deepEqual(blocks[1].alignments, ['left', 'center', 'left', 'right']);
  assert.equal(blocks[1].rows.length, 2);
  assert.equal(blocks[1].rows[0][2], '`a|b` 运算与移项');
  assert.equal(blocks[1].rows[1][2], '审题速度 | 压轴题');
  const widths = md.computeTableColumnWidths(blocks[1].headers, blocks[1].rows);
  assert.equal(widths.length, 4);
  for (const w of widths) assert.ok(w >= 84 && w <= 228);
});

test('GFM table parser gracefully handles partial streaming table without crashing', () => {
  const partial = '| 指标 | 数值 |\n| --- | --- |\n| 提交率 | 92%';
  const blocks = md.parseMarkdownBlocks(partial);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'table');
  assert.deepEqual(blocks[0].rows, [['提交率', '92%']]);
});

test('Markdown parses checklists, links, strikethrough, and prettifies math without touching currency', () => {
  const sample = [
    '- [x] 完成教案核对',
    '- [ ] 发送通知给家长',
    '预算 $100 到 $200 之间，解方程 $x^2 - 4 \\times x + 3 = 0$ 得 $\\frac{a+b}{2} \\le \\sqrt{9}$。',
    '',
    '详情见 [飞书文档](https://open.feishu.cn/app) 和 ~~旧方案~~。',
  ].join('\n');
  const blocks = md.parseMarkdownBlocks(sample);
  assert.equal(blocks[0].type, 'task');
  assert.equal(blocks[0].checked, true);
  assert.equal(blocks[1].type, 'task');
  assert.equal(blocks[1].checked, false);

  const mathLine = md.prettifyMathText(blocks[2].text);
  assert.ok(mathLine.includes('$100'), 'currency $100 preserved');
  assert.ok(mathLine.includes('$200'), 'currency $200 preserved');
  assert.ok(mathLine.includes('x²'), 'superscript prettified');
  assert.ok(mathLine.includes('×'), 'times prettified');
  assert.ok(mathLine.includes('≤'), 'le prettified');
  assert.ok(mathLine.includes('√9'), 'sqrt prettified');

  const tokens = md.parseInlineTokens(blocks[3].text);
  assert.ok(tokens.some((t) => t.kind === 'link' && t.url === 'https://open.feishu.cn/app'));
  assert.ok(tokens.some((t) => t.kind === 'strike' && t.text === '旧方案'));
});

test('Monotonic stream merge blocks stale streaming poll from regressing completed message', () => {
  const completed = {
    message_id: 'm1',
    session_id: 's1',
    role: 'assistant',
    content: '```edupi-thinking\n{"state":"complete","elapsedMs":2200,"steps":[]}\n```\n\n完整最终答案',
    status: 'completed',
    updated_at: '2026-11-25T01:40:10.500Z',
    created_at: '2026-11-25T01:40:00.000Z',
  };
  const stalePoll = {
    ...completed,
    content: '```edupi-thinking\n{"state":"thinking","elapsedMs":1800,"steps":[]}\n```\n\n部分流式',
    status: 'streaming',
    updated_at: '2026-11-25T01:40:10.100Z',
  };

  const merged = streamMerge.mergeMonotonicMessages([completed], [stalePoll]);
  assert.equal(merged[0].status, 'completed', 'must never regress completed -> streaming');
  assert.equal(merged[0].content, completed.content);
  assert.strictEqual(merged[0], completed, 'exact ref retained to avoid React flicker');
});

test('Monotonic stream merge blocks older shorter streaming snapshot and preserves reference on no-op poll', () => {
  const newerStream = {
    message_id: 'm2',
    session_id: 's1',
    role: 'assistant',
    content: '这是一段更长的流式回复内容...',
    status: 'streaming',
    updated_at: '2026-11-25T01:41:05.000Z',
    created_at: '2026-11-25T01:41:00.000Z',
  };
  const olderStream = {
    ...newerStream,
    content: '这是一段',
    updated_at: '2026-11-25T01:41:04.200Z',
  };

  const prevArr = [newerStream];
  const merged = streamMerge.mergeMonotonicMessages(prevArr, [olderStream]);
  assert.strictEqual(merged, prevArr, 'identical monotonic merge returns same array reference');

  const rtMerged = streamMerge.mergeRealtimeMessage(prevArr, { ...newerStream });
  assert.strictEqual(rtMerged, prevArr, 'no-op realtime event returns same array reference');
});

test('China connectors catalog defines 12 flagship China connectors with strict secret masking', () => {
  const connSrc = fs.readFileSync(
    path.join(root, 'supabase/functions/edupi-mobile-chat/connectors.ts'),
    'utf8',
  );
  for (const id of [
    'feishu_custom_bot',
    'feishu_app_bot',
    'dingtalk_bot',
    'wecom_bot',
    'flomo',
    'yuque',
    'amap',
    'wps_mcp',
    'dingtalk_mcp',
    'wecom_mcp',
    'ima',
    'notion',
  ]) {
    assert.ok(connSrc.includes(`connector_id: "${id}"`), `connector ${id} defined`);
  }
  assert.ok(connSrc.includes('maskSecret('), 'secret masking present');
  assert.ok(connSrc.includes('hmacSha256Base64'), 'HMAC-SHA256 bot signing present');
});

console.log(`\nALL ${passed} BUILD 16 QUALITY TESTS PASSED!`);
