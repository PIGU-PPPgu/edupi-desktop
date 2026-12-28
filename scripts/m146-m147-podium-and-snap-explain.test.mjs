import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

async function importTs(relPath) {
  return import(pathToFileURL(path.join(ROOT, relPath)).href);
}

test('M146: podiumRemoteLogic enforces fair no-repeat rounds, praise/challenge priority & clock formatting', async () => {
  const {
    computeCountdownProgress,
    formatCountdownClock,
    pickNextPodiumStudent,
    PODIUM_SPARK_TAGS,
    PODIUM_TIMER_PRESETS,
  } = await importTs('mobile/src/utils/podiumRemoteLogic.ts');

  const roster = [
    { id: 's1', name: '林晨', praiseHint: '近期进步 +14%' },
    { id: 's2', name: '周婷', challengeHint: '建议温和提问基础概念' },
    { id: 's3', name: '王宇' },
  ];

  // Praise mode picks student with praiseHint first
  const r1 = pickNextPodiumStudent({ students: roster, mode: 'praise', calledIds: [], randomValue: 0 });
  assert.equal(r1.picked?.name, '林晨');
  assert.match(r1.reasonBadge, /14%/);
  assert.deepEqual(r1.nextCalledIds, ['s1']);
  assert.equal(r1.roundReset, false);

  // Challenge mode picks challengeHint student next
  const r2 = pickNextPodiumStudent({
    students: roster,
    mode: 'challenge',
    calledIds: r1.nextCalledIds,
    randomValue: 0,
  });
  assert.equal(r2.picked?.name, '周婷');
  assert.deepEqual(r2.nextCalledIds, ['s1', 's2']);

  // Fair mode finishes last student, then resets round automatically
  const r3 = pickNextPodiumStudent({
    students: roster,
    mode: 'fair',
    calledIds: r2.nextCalledIds,
    randomValue: 0,
  });
  assert.equal(r3.picked?.name, '王宇');
  assert.equal(r3.roundReset, false);

  const r4 = pickNextPodiumStudent({
    students: roster,
    mode: 'fair',
    calledIds: r3.nextCalledIds,
    randomValue: 0,
  });
  assert.equal(r4.roundReset, true);
  assert.equal(r4.nextCalledIds.length, 1);

  assert.equal(formatCountdownClock(185), '03:05');
  assert.equal(formatCountdownClock(0), '00:00');
  assert.equal(computeCountdownProgress(90, 180), 0.5);
  assert.ok(PODIUM_TIMER_PRESETS.length >= 4);
  assert.ok(PODIUM_SPARK_TAGS.length >= 4);
});

test('M147: buildSnapSpokenExplainGuide builds 3-step kid-friendly script & zero-name variant prompt', async () => {
  const { buildSnapSpokenExplainGuide } = await importTs('mobile/src/utils/snapExplainLogic.ts');

  const guide = buildSnapSpokenExplainGuide(
    {
      subject: '数学',
      topic: '一元一次方程去分母',
      mastery: 'weak',
      error_patterns: ['去分母漏乘不含分母项', '移项漏变号'],
      summary: '常数项 1 没有同乘最小公倍数 6',
      next_step_tip: '给每一项头上先标乘号，再统一约分',
      detected_student_name: '林晨',
    },
    { className: '七(2)班' },
  );

  assert.equal(guide.spokenSteps.length, 3);
  assert.match(guide.headline, /一元一次方程去分母/);
  assert.equal(guide.pinpointError, '去分母漏乘不含分母项');
  assert.match(guide.spokenSteps[1].spokenLine, /去分母漏乘不含分母项/);
  assert.match(guide.spokenSteps[2].spokenLine, /标乘号/);
  assert.match(guide.variantJobPrompt, /严禁出现任何学生姓名/);
  assert.match(guide.variantJobPrompt, /不画横线/);
});

test('M146 & M147: Route registration, Home dock wiring, Live Activity & Build 127 metadata', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/_layout.tsx'), 'utf8');
  const podiumSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/podium-remote.tsx'), 'utf8');
  const snapSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/SnapExplainCameraSheet.tsx'),
    'utf8',
  );
  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  const relNotes = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'), 'utf8');

  assert.match(layoutSrc, /name="podium-remote"/);
  assert.match(podiumSrc, /startOrUpdateAiLiveActivity/);
  assert.match(podiumSrc, /pickNextPodiumStudent/);
  assert.match(podiumSrc, /翻下一张牌/);
  assert.match(podiumSrc, /讲台遥控器/);

  assert.match(snapSrc, /gradePhotoToGraphApi/);
  assert.match(snapSrc, /buildSnapSpokenExplainGuide/);
  assert.match(snapSrc, /triggerHeadlessJob/);
  assert.match(snapSrc, /1 秒拍题大白话讲评/);

  assert.match(homeSrc, /pathname: '\/podium-remote'/);
  assert.match(homeSrc, /SnapExplainCameraSheet/);
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 127);
  assert.match(relNotes, /build_number:\s*127/);
});
