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

const helpers = await import(path.join(ROOT, 'mobile/src/utils/studentDossierHelpers.ts'));

test('M109: extractNumericScorePoints sorts chronologically and parses numeric, string, score_rate, and text scores', () => {
  const pts = helpers.extractNumericScorePoints([
    { date: '2026-11-20', title: '第三次月考', score: 92 },
    { date: '2026-10-05', title: '第一次小测', score: '78.5分' },
    { date: '2026-10-25', title: '期中测试', score_rate: 0.85 },
    { date: '2026-11-08', title: '单元练', milestone: '本次得分 88 分，计算稳定' },
    { date: '2026-11-01', title: '无分记录', note: '课堂状态良好' },
  ]);

  assert.equal(pts.length, 4);
  assert.deepEqual(
    pts.map((p) => p.value),
    [78.5, 85, 88, 92],
  );
  assert.deepEqual(
    pts.map((p) => p.date),
    ['2026-10-05', '2026-10-25', '2026-11-08', '2026-11-20'],
  );
});

test('M109: buildStudentQuickBrief isolates single student and synthesizes strength + focus + prompt', () => {
  const brief = helpers.buildStudentQuickBrief({
    name: '测试同学甲',
    className: '七年级(1)班',
    traits: ['积极举手', '计算易粗心'],
    events: [
      { observed_on: '2026-12-10', topic: '课堂表现', summary: '主动上台讲解几何证明获表扬' },
      { observed_on: '2026-12-12', topic: '计算训练', summary: '分式化简符号粗心丢分' },
    ],
    scorePoints: [
      { date: '2026-11-10', label: '期中', value: 82 },
      { date: '2026-12-10', label: '月考', value: 89 },
    ],
    zhixueWeakHint: '智学网近期薄弱项 2 处',
  });

  assert.match(brief.strengthLine, /主动上台讲解几何证明/);
  assert.match(brief.focusLine, /智学网近期薄弱项 2 处/);
  assert.match(brief.askAiPrompt, /测试同学甲/);
  assert.match(brief.askAiPrompt, /严禁提及或对比其他同学/);
  assert.match(brief.askAiPrompt, /82 → .*89/);
});

test('M109: buildHomeworkVariantPdfPrompt builds open-web PDF prompt with gradient and Python verification', () => {
  const prompt = helpers.buildHomeworkVariantPdfPrompt({
    subject: '数学',
    topic: '一元一次方程应用题',
    errorPatterns: ['设元不规范', '单位漏换算'],
    studentName: '测试同学乙',
    className: '七年级(2)班',
    count: 3,
  });

  assert.match(prompt, /数学 · 一元一次方程应用题/);
  assert.match(prompt, /设元不规范、单位漏换算/);
  assert.match(prompt, /测试同学乙/);
  assert.match(prompt, /免登录全网公开检索 3 道/);
  assert.match(prompt, /Python 精确验算/);
  assert.match(prompt, /印刷版 PDF/);
});

test('M109: student dossier, QuickSnapSheet, homework-action, and Build 96 wiring sentinels', () => {
  const studentSrc = readRel('mobile/src/app/student/[id].tsx');
  assert.match(studentSrc, /StudentScoreSparkline/);
  assert.match(studentSrc, /buildStudentQuickBrief/);
  assert.match(studentSrc, /带该生档案问小派/);
  assert.match(studentSrc, /30 秒速览/);
  assert.match(studentSrc, /QUICK_TRAIT_PRESETS/);
  assert.match(studentSrc, /handleToggleQuickTrait/);

  const sparklineSrc = readRel('mobile/src/components/StudentScoreSparkline.tsx');
  assert.match(sparklineSrc, /react-native-svg/);
  assert.match(sparklineSrc, /Polyline/);

  const snapSrc = readRel('mobile/src/components/QuickSnapSheet.tsx');
  assert.match(snapSrc, /extraImages/);
  assert.match(snapSrc, /selectionLimit:\s*4/);
  assert.match(snapSrc, /buildHomeworkVariantPdfPrompt/);
  assert.match(snapSrc, /针对这些错题免登录搜 3 道变式题出 PDF/);

  const hwSrc = readRel('mobile/src/app/homework-action.tsx');
  assert.match(hwSrc, /edupi_hw_resolved_weak_topics_v1/);
  assert.match(hwSrc, /toggleWeakTopicResolved/);
  assert.match(hwSrc, /全网搜变式题出 PDF/);
  assert.match(hwSrc, /line-through/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.equal(appJson.expo.ios.buildNumber, '96');

  const releaseNotes = readRel('mobile/src/utils/releaseNotes.ts');
  assert.match(releaseNotes, /build_number:\s*96/);
  assert.match(releaseNotes, /return 96;/);
});
