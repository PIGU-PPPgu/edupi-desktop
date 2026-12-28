import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

async function importTs(relPath) {
  return import(pathToFileURL(path.join(ROOT, relPath)).href);
}

test('M144: buildHomeCompanionDigest builds warm greeting, 45s spoken briefing, micro-glow & mute helpers', async () => {
  const {
    buildHomeCompanionDigest,
    buildMutedPulseRule,
    isPulseKeyMuted,
    pruneActiveMutedPulseRules,
  } = await importTs('mobile/src/utils/homeCompanionDigest.ts');

  const morning = buildHomeCompanionDigest({
    nowMinutes: 7 * 60 + 25,
    todayIso: '2026-12-28',
    todayTimetable: [
      { period: 2, subject: '数学', class_name: '七(2)班' },
      { period: 4, subject: '数学', class_name: '七(3)班' },
    ],
    nextSlot: { period: 2, subject: '数学', class_name: '七(2)班' },
    tasks: [
      { task_id: 't1', title: '收阶段测试卷', stage: 'todo', due_date: '2026-12-28' },
      { task_id: 't2', title: '批改昨日作业', stage: 'done', due_date: '2026-12-27' },
    ],
    risingStars: [{ name: '林晨', delta_pct: 14, reason: '方程应用题连续两次大幅进步' }],
    silentSlippers: [{ name: '周婷', delta_pct: -12 }],
    l5ReadyFilesCount: 2,
    l5PendingSignalsCount: 1,
    completedClassesCount: 0,
  });

  assert.equal(morning.phase, 'commute');
  assert.equal(morning.phaseLabel, '早安通勤');
  assert.match(morning.greetingLine, /共 2 节课/);
  assert.equal(morning.praiseCandidate?.name, '林晨');
  assert.match(morning.audioBriefingScript, /林晨/);
  assert.match(morning.audioBriefingScript, /2 份待交文件/);
  assert.match(morning.microGlowHeadline, /林晨/);
  assert.equal(morning.adminBadgeCount, 3);
  assert.match(morning.adminSummaryLabel, /2 份待交文件/);

  const evening = buildHomeCompanionDigest({
    nowMinutes: 20 * 60 + 15,
    todayIso: '2026-12-28',
    todayTimetable: [{ period: 1, subject: '数学', class_name: '七(2)班' }],
    tasks: [{ task_id: 't2', title: '批改作业', stage: 'done', due_date: '2026-12-28' }],
    completedClassesCount: 1,
  });
  assert.equal(evening.phase, 'evening');
  assert.match(evening.greetingLine, /辛苦啦/);
  assert.match(evening.audioBriefingScript, /早点歇着/);

  // 7-day mute lifecycle
  const nowMs = Date.parse('2026-12-28T08:00:00Z');
  const rule = buildMutedPulseRule('edupi:homework', '作业提醒', nowMs, 7);
  assert.equal(isPulseKeyMuted([rule], 'edupi:homework', nowMs + 3 * 86_400_000), true);
  assert.equal(isPulseKeyMuted([rule], 'edupi:homework', nowMs + 8 * 86_400_000), false);
  assert.equal(pruneActiveMutedPulseRules([rule], nowMs + 8 * 86_400_000).length, 0);
});

test('M145: parentReplyMagic detects student, classifies intent & generates 3 zero-ranking human tones', async () => {
  const {
    buildThreeToneParentReplies,
    detectParentIntent,
    detectStudentFromParentMessage,
  } = await importTs('mobile/src/utils/parentReplyMagic.ts');

  const students = [
    { studentId: 's1', name: '林晨', className: '七(2)班' },
    { studentId: 's2', name: '周思婷', className: '七(2)班' },
  ];

  assert.equal(
    detectStudentFromParentMessage('老师您好，林晨这次数学考砸了怎么办？', students)?.name,
    '林晨',
  );
  // Given-name fallback with parent cue
  assert.equal(
    detectStudentFromParentMessage('老师，我家思婷今晚发烧想请假半天', students)?.name,
    '周思婷',
  );

  assert.equal(detectParentIntent('孩子发烧明天想请假去医院'), 'leave_request');
  assert.equal(detectParentIntent('这次分数下滑有点严重怎么提高'), 'score_worry');
  assert.equal(detectParentIntent('作业太多写到十一点压力太大'), 'complaint_boundary');

  const replies = buildThreeToneParentReplies({
    messageText: '老师，林晨这次成绩下滑很焦虑怎么办',
    studentName: '林晨',
    context: {
      strengths: ['课堂积极举手，全班第3名非常棒'],
      concerns: ['去分母漏乘常数项'],
      suggestedActions: ['每天重做 2 道同类错题'],
    },
  });

  assert.equal(replies.length, 3);
  assert.deepEqual(
    replies.map((r) => r.id),
    ['warm', 'objective', 'boundary'],
  );
  // Privacy: class ranking MUST be stripped from evidence snippets
  for (const r of replies) {
    assert.ok(!r.text.includes('全班第3名'), 'must strip sensitive class ranking');
    assert.ok(r.text.includes('林晨'), 'must address matched student');
  }
  assert.match(replies[0].text, /课堂积极举手/);
  assert.match(replies[1].text, /去分母漏乘常数项/);
  assert.match(replies[2].text, /工作日/);
});

test('M144 & M145: Home wiring, new sheets, ProactivePulse 7-day mute & Build 126 metadata', () => {
  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');
  const pulseSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/ProactivePulseSection.tsx'),
    'utf8',
  );
  const sparkSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/OneSecondSparkCaptureSheet.tsx'),
    'utf8',
  );
  const parentSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/ParentReplyMagicSheet.tsx'),
    'utf8',
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  const relNotes = fs.readFileSync(
    path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'),
    'utf8',
  );

  assert.match(homeSrc, /buildHomeCompanionDigest/);
  assert.match(homeSrc, /synthesizeVoiceTts/);
  assert.match(homeSrc, /听今日 45 秒简报/);
  assert.match(homeSrc, /今日教学微光/);
  assert.match(homeSrc, /今日事务与晨桌/);
  assert.match(homeSrc, /OneSecondSparkCaptureSheet/);
  assert.match(homeSrc, /ParentReplyMagicSheet/);
  assert.match(homeSrc, /1 秒闪记/);
  assert.match(homeSrc, /3 秒回家长/);

  assert.match(pulseSrc, /静音7天/);
  assert.match(pulseSrc, /onMuteCategory/);
  assert.match(sparkSrc, /好嘞！小派已帮你办妥/);
  assert.match(parentSrc, /3 秒高情商回家长/);
  assert.match(parentSrc, /选微信截图/);

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 126);
  assert.match(relNotes, /build_number:\s*126/);
});
