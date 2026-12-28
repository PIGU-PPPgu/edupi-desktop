import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

async function importTs(relPath) {
  return import(pathToFileURL(path.join(ROOT, relPath)).href);
}

test('M148: buildDailySparkCards builds 3 fresh personalized cards tied to subject & stubborn topics', async () => {
  const { buildDailySparkCards } = await importTs('mobile/src/utils/dailySparkLogic.ts');

  const cards = buildDailySparkCards({
    todayIso: '2026-12-28',
    subject: '数学',
    className: '七(2)班',
    lessonNotes: '一元一次方程应用题',
    stubbornTopics: [
      {
        topic: '去分母漏乘常数项',
        subject: '数学',
        teaching_tip: '给每一项头上先标乘号，再统一约分',
      },
    ],
  });

  assert.equal(cards.length, 3);
  assert.deepEqual(
    cards.map((c) => c.kind),
    ['icebreaker', 'pitfall', 'twist'],
  );
  assert.match(cards[1].title, /去分母漏乘常数项/);
  assert.match(cards[1].body, /标乘号/);
  assert.match(cards[1].warmupJobPrompt, /严禁出现学生姓名/);

  const rotated = buildDailySparkCards({
    todayIso: '2026-12-28',
    subject: '数学',
    rotationOffset: 1,
  });
  assert.notEqual(cards[0].title, rotated[0].title);
});

test('M149: Praise award card strips scores/ranks & escapes XSS; Emergency rescue kit provides all 3 scenes', async () => {
  const {
    buildPraiseAwardCardHtml,
    buildPraiseWeChatCompanionText,
    buildZeroRankingWeeklyGroupRecap,
    HOMEROOM_SPEECH_PRESETS,
    stripPrivateScoreAndRank,
    SUB_CLASS_QUIZ_ROUNDS,
  } = await importTs('mobile/src/utils/praiseAndRescueLogic.ts');

  assert.equal(
    stripPrivateScoreAndRank('林晨这次考了96.5分全班第2名，课堂主动举手很棒'),
    '林晨这次，课堂主动举手很棒',
  );

  const html = buildPraiseAwardCardHtml({
    studentName: '林晨<script>x</script>',
    className: '七(2)班',
    highlightText: '考了98分排名第1，小组合作主动帮同桌讲题',
    teacherSign: '数学王老师',
    dateIso: '2026-12-28',
    theme: 'fresh_leaf',
  });

  assert.match(html, /成长进步小奖状/);
  assert.match(html, /小组合作主动帮同桌讲题/);
  assert.ok(!html.includes('98分'), 'must strip numeric exam score');
  assert.ok(!html.includes('排名第1'), 'must strip class ranking');
  assert.ok(!html.includes('<script>x</script>'), 'must escape XSS');
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));

  const wechat = buildPraiseWeChatCompanionText({
    studentName: '林晨',
    highlightText: '考了99分，书写工整认真',
  });
  assert.ok(!wechat.includes('99分'));
  assert.match(wechat, /书写工整认真/);

  assert.equal(SUB_CLASS_QUIZ_ROUNDS.length, 3);
  assert.equal(HOMEROOM_SPEECH_PRESETS.length, 3);
  const recap = buildZeroRankingWeeklyGroupRecap({
    className: '七(2)班',
    highlightNames: ['林晨', '周婷'],
    classesCount: 5,
    nextWeekTip: '周一记得带圆规',
  });
  assert.match(recap, /七\(2\)班/);
  assert.match(recap, /林晨、周婷/);
  assert.match(recap, /周一记得带圆规/);
});

test('M148 & M149: Home wires DailySparkFeedCard, PraiseCardStudioSheet, EmergencyRescueSheet & Build 128', () => {
  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');
  const sparkSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/DailySparkFeedCard.tsx'),
    'utf8',
  );
  const praiseSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/PraiseCardAndRescueSheets.tsx'),
    'utf8',
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  const relNotes = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'), 'utf8');

  assert.match(homeSrc, /DailySparkFeedCard/);
  assert.match(homeSrc, /PraiseCardStudioSheet/);
  assert.match(homeSrc, /EmergencyRescueSheet/);
  assert.match(homeSrc, /做微光表扬卡/);
  assert.match(homeSrc, /突发救场箱/);

  assert.match(sparkSrc, /今日 1 分钟备课灵感/);
  assert.match(sparkSrc, /塞进下节课热身/);
  assert.match(praiseSrc, /3 秒课堂微光表扬卡/);
  assert.match(praiseSrc, /突发 10 秒救场百宝箱/);

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 128);
  assert.match(relNotes, /build_number:\s*128/);
});
