import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M126-1: classifyMobileChatIntent keeps short teacher updates out of fast_chat & merges composite intents', async () => {
  const engine = await import(path.join(ROOT, 'supabase/functions/edupi-mobile-chat/core-v2-engine.ts'));

  // Short casual teacher notes MUST NOT drop into fast_chat!
  const sick = engine.classifyMobileChatIntent('小明今天发烧请假了');
  assert.notEqual(sick.intent, 'fast_chat');

  const reschedule = engine.classifyMobileChatIntent('周五教研会改期');
  assert.notEqual(reschedule.intent, 'fast_chat');

  const rosterMention = engine.classifyMobileChatIntent('张明远刚回来了', {
    rosterNames: ['张明远', '李思涵'],
  });
  assert.notEqual(rosterMention.intent, 'fast_chat');

  // Pure greeting still stays fast_chat
  const hello = engine.classifyMobileChatIntent('早上好');
  assert.equal(hello.intent, 'fast_chat');

  // Composite prompt collects secondary_intents & merges context slices + tool allowlists
  const comp = engine.classifyMobileChatIntent('分析月考薄弱知识点并重排成A3双栏PDF试卷');
  assert.ok(Array.isArray(comp.secondary_intents) && comp.secondary_intents.length >= 1);
  assert.ok(comp.slices_needed.includes('students'));
  assert.ok(comp.slices_needed.includes('memories'));

  const mockTools = [
    { type: 'function', function: { name: 'zhixue_class_report' } },
    { type: 'function', function: { name: 'edupi_produce_teaching_doc' } },
    { type: 'function', function: { name: 'edupi_compile_latex' } },
  ];
  const selected = engine.selectCloudToolsForIntent(mockTools, {
    intent: comp.intent,
    secondaryIntents: comp.secondary_intents,
    userText: '分析月考薄弱知识点并重排成A3双栏PDF试卷',
    toolPreset: 'full',
  });
  const names = selected.tools.map((t) => t.function.name);
  assert.ok(names.includes('edupi_compile_latex'));
  assert.ok(names.includes('zhixue_class_report'));
});

test('M126-2: high-confidence builtin skills auto-inject & single-student casual remarks capture passively', async () => {
  const coreSrc = readText('supabase/functions/edupi-mobile-chat/core-v2-engine.ts');
  assert.match(coreSrc, /x\.srcRank >= 1/);
  assert.doesNotMatch(coreSrc, /x\.srcRank >= 2 &&\s*\n\s*x\.rawScore >= minAuto/);

  const graphMod = await import(path.join(ROOT, 'supabase/functions/edupi-mobile-chat/student-graph-fusion.ts'));
  const roster = [
    { student_id: 'stu-1', name: '张明远', class_name: '703班' },
    { student_id: 'stu-2', name: '李思涵', class_name: '703班' },
  ];
  const extracted = graphMod.extractPassiveGraphRecordsFromText({
    text: '张明远今天发烧请假了。李思涵今天上课走神严重。',
    roster,
    sourceKind: 'chat',
    sourceRef: 'msg-m126-1',
    observedOn: '2026-12-18',
  });
  assert.ok(extracted.length >= 2, `expected >=2 passive records, got ${extracted.length}`);
  assert.ok(extracted.some((r) => r.student_labels.includes('张明远') && r.kind === 'interaction' && r.topic === '考勤与请假'));
  assert.ok(extracted.some((r) => r.student_labels.includes('李思涵') && r.kind === 'interaction' && r.topic === '课堂状态与表现'));
});

test('M126-3: harness & index remove Jyeoo bias, fix memory category, remove 8s downgrade, honor prefs & parallelize tools', () => {
  const harnessSrc = readText('supabase/functions/edupi-mobile-chat/harness.ts');
  assert.doesNotMatch(harnessSrc, /优先去菁优网\/21世纪教育检索新题/);
  assert.doesNotMatch(harnessSrc, /如出新题仍优先检索菁优网\/21世纪教育/);
  assert.match(harnessSrc, /normalizeMemoryCategoryForDb\(args\.category\)/);
  assert.match(harnessSrc, /secondaryIntents\?:/);

  const indexSrc = readText('supabase/functions/edupi-mobile-chat/index.ts');
  assert.doesNotMatch(indexSrc, /turnIntent\.intent === "app_control"/);
  assert.doesNotMatch(indexSrc, /Date\.now\(\) - roundStartMs > 8_000/);
  assert.match(indexSrc, /allowDirectExecRepair/);
  assert.match(indexSrc, /PARALLEL_SAFE_TOOLS/);
  assert.match(indexSrc, /Promise\.all\(\s*requestedTools\.map/);
  assert.match(indexSrc, /eventKind:\s*"student_event_recorded"/);
});

test('M126-4: Build 113 release metadata & rebuild log are updated cleanly', () => {
  const appJson = JSON.parse(readText('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 113);
  const rnSrc = readText('mobile/src/utils/releaseNotes.ts');
  assert.match(rnSrc, /build_number:\s*113/);
  assert.match(rnSrc, /并行工具提速/);
  const logSrc = readText('docs/plans/2026-11-22-mobile-rebuild.md');
  assert.match(logSrc, /### M126（第二阶段 · P3）/);
});
