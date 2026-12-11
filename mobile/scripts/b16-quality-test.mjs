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
const graphBuilder = loadTsModule('mobile/src/utils/studentGraphBuilder.ts');
const notifPlanner = loadTsModule('mobile/src/utils/notificationScheduler.ts');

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

test('Single-student learning graph strictly isolates A from multi-student ABC observations', () => {
  const students = [
    { student_id: 'stu-a', name: '学生A', class_name: '703班', revision: 1, profile: {} },
    { student_id: 'stu-b', name: '学生B', class_name: '703班', revision: 1, profile: {} },
    { student_id: 'stu-c', name: '学生C', class_name: '703班', revision: 1, profile: {} },
  ];
  const events = [
    {
      id: 'ev-abc',
      kind: 'learning',
      topic: '一元一次方程',
      summary: '学生A：移项漏变号；学生B：去分母计算失误；学生C：思路清晰全对',
      observed_on: '2026-11-24',
      student_ids: ['stu-a', 'stu-b', 'stu-c'],
      student_labels: ['学生A', '学生B', '学生C'],
    },
    {
      id: 'ev-bc-only',
      kind: 'learning',
      topic: '几何证明',
      summary: '学生B与学生C辅助线构造熟练',
      observed_on: '2026-11-24',
      student_ids: ['stu-b', 'stu-c'],
      student_labels: ['学生B', '学生C'],
    },
    {
      id: 'ev-peer',
      kind: 'interaction',
      topic: '小组讨论',
      summary: '学生A与学生B合作讲解方程应用题，配合默契',
      observed_on: '2026-11-24',
      student_ids: ['stu-a', 'stu-b'],
      student_labels: ['学生A', '学生B'],
    },
  ];

  // 1. Personal learning graph for Student A must ONLY contain Student A in student column & isolate A's clause!
  const personalLearning = graphBuilder.buildGraphModel('learning', events, students, students[0]);
  const studentNodes = personalLearning.nodes.filter((n) => n.kind === 'student');
  assert.equal(studentNodes.length, 1, 'personal learning graph must only show focal student');
  assert.equal(studentNodes[0].label, '学生A');
  assert.equal(personalLearning.records.length, 1, 'unrelated BC-only event must be excluded');
  assert.equal(personalLearning.records[0].summary, '学生A：移项漏变号');
  assert.deepEqual(personalLearning.records[0].coStudents, ['学生B', '学生C']);

  // 2. Personal interaction graph for Student A still displays peer Student B cleanly
  const personalInteraction = graphBuilder.buildGraphModel('interaction', events, students, students[0]);
  const peerLabels = personalInteraction.nodes
    .filter((n) => n.kind === 'student')
    .map((n) => n.label);
  assert.deepEqual(peerLabels, ['学生A', '学生B']);

  // 3. Class-wide learning graph (singleStudent=null) shows all 3 students
  const classLearning = graphBuilder.buildGraphModel('learning', events, students, null);
  assert.equal(
    classLearning.nodes.filter((n) => n.kind === 'student').length,
    3,
    'class-wide graph preserves all 3 students',
  );
});

test('iOS notification plugin, custom edupi-chime.wav sound, and unified 48h scheduler algorithm work cleanly', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'mobile/app.json'), 'utf8'));
  const notifPlugin = appJson.expo.plugins.find(
    (p) => Array.isArray(p) && p[0] === 'expo-notifications',
  );
  assert.ok(notifPlugin, 'expo-notifications config plugin must be registered in app.json');
  assert.equal(notifPlugin[1].mode, 'production');
  assert.equal(notifPlugin[1].enableRemoteNotifications, true);
  assert.equal(notifPlugin[1].enableBackgroundRemoteNotifications, true);
  assert.ok(notifPlugin[1].sounds.includes('./assets/sounds/edupi-chime.wav'));

  const wavPath = path.join(root, 'mobile/assets/sounds/edupi-chime.wav');
  assert.ok(fs.existsSync(wavPath) && fs.statSync(wavPath).size > 20_000, 'edupi-chime.wav exists');
  assert.equal(notifPlanner.resolveNotificationSoundValue('edupi'), 'edupi-chime.wav');
  assert.equal(notifPlanner.resolveNotificationSoundValue('default'), 'default');
  assert.equal(notifPlanner.resolveNotificationSoundValue('silent'), false);

  // Plan notifications at Wed 2026-11-25 07:35 local time (M89 Agent-Driven Single-Track)
  const now = new Date(2026, 10, 25, 7, 35, 0, 0);
  const nowMs = now.getTime();
  const planned = notifPlanner.planUpcomingSystemNotifications({
    nowMs,
    enabled: true,
    localAlertsEnabled: true,
    quietHoursEnabled: true,
    canTeachSubject: true,
    apnsActive: false,
    opportunities: [
      {
        work_case_id: 'wc-safety',
        domain: 'safety',
        state: 'escalated',
        title: '高优安全确认',
        summary: '需立即核实',
        next_wakeup_at: new Date(2026, 10, 25, 22, 30, 0, 0).toISOString(),
      },
      {
        work_case_id: 'wc-quiet',
        domain: 'g2_followup',
        state: 'act_draft_ready',
        title: '学生持续跟进 · 某同学',
        summary: '已备跟进提纲',
        next_wakeup_at: new Date(2026, 10, 25, 11, 15, 0, 0).toISOString(),
      },
    ],
    timetable: [
      { id: 'slot-1', day_of_week: 3, period: 2, subject: '数学', class_name: '703班', notes: null },
      { id: 'slot-2', day_of_week: 3, period: 8, subject: '自习课', class_name: '705班', notes: null },
    ],
    tasks: [
      { task_id: 't1', title: '整理期中错题讲义', stage: 'doing', due_date: '2026-11-25' },
    ],
    reminders: [
      { reminder_id: 'rem-ai-001', title: '家长电话回访', body: '联系家长', due_at: new Date(2026, 10, 25, 11, 0, 0, 0).toISOString(), acknowledged_at: null },
      { reminder_id: 'rem-ai-night', title: '晚间自设提醒', body: '核对作业', due_at: new Date(2026, 10, 25, 23, 15, 0, 0).toISOString(), acknowledged_at: null },
      { reminder_id: 'rem-l4-bg', title: '云端后台主动卡片', body: '不应重复本地弹窗', due_at: new Date(2026, 10, 25, 11, 30, 0, 0).toISOString(), acknowledged_at: null },
    ],
  });

  // 1) Hardcoded static due-task, timetable -15m, and non-safety L4 wakeup loops are GONE!
  assert.ok(!planned.some((p) => p.identifier === 'edupi-l4-task-t1'), 'no hardcoded 08:30 task spam');
  assert.ok(!planned.some((p) => p.identifier.startsWith('edupi-l4-cls-')), 'no hardcoded timetable -15m spam');
  assert.ok(!planned.some((p) => p.identifier === 'edupi-l4-dyn-wc-quiet'), 'no local 2h loop for non-safety L4 opp');
  assert.ok(!planned.some((p) => p.identifier === 'edupi-l4-rem-rem-l4-bg'), 'background proactive reminders never double-fire locally');
  // 2) Critical safety bypasses quiet hours at 22:30 with timeSensitive interruptionLevel
  const safetyAlert = planned.find((p) => p.identifier === 'edupi-l4-dyn-wc-safety');
  assert.ok(safetyAlert && safetyAlert.interruptionLevel === 'timeSensitive');
  assert.equal(new Date(safetyAlert.fireAtMs).getHours(), 22);
  // 3) Explicit teacher-scheduled reminder at 11:00 included when APNs is inactive; 23:15 shifts to 07:35 next day
  assert.ok(planned.some((p) => p.identifier === 'edupi-l4-rem-rem-ai-001'), 'schedules explicit teacher reminder offline');
  const nightShifted = planned.find((p) => p.identifier === 'edupi-l4-rem-rem-ai-night');
  assert.ok(nightShifted, 'night explicit reminder shifts cleanly out of quiet hours');
  assert.equal(new Date(nightShifted.fireAtMs).getHours(), 7);
  assert.equal(new Date(nightShifted.fireAtMs).getMinutes(), 35);
  // 4) When APNs is active, server-backed explicit reminders are NOT duplicated locally!
  const plannedWithApns = notifPlanner.planUpcomingSystemNotifications({
    nowMs,
    enabled: true,
    localAlertsEnabled: true,
    quietHoursEnabled: true,
    canTeachSubject: true,
    apnsActive: true,
    opportunities: [],
    timetable: [],
    tasks: [],
    reminders: [
      { reminder_id: 'rem-ai-001', title: '家长电话回访', body: '联系家长', due_at: new Date(2026, 10, 25, 11, 0, 0, 0).toISOString(), acknowledged_at: null },
    ],
  });
  assert.equal(plannedWithApns.length, 0, 'no local duplicate when APNs is active');
});

console.log(`\nALL ${passed} BUILD 16 QUALITY TESTS PASSED!`);
