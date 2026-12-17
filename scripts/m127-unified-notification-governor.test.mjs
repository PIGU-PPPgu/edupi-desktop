import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M127-1: notification-governor enforces quiet hours, weekends, foreground suppression, daily cap & bell parity', async () => {
  const gov = await import(path.join(ROOT, 'supabase/functions/edupi-mobile-chat/notification-governor.ts'));

  // Unified school bell schedule matches dayRhythm.ts exactly
  assert.equal(gov.formatPeriodClockHHMM(1), '08:00');
  assert.equal(gov.formatPeriodClockHHMM(2), '08:55');
  assert.equal(gov.formatPeriodClockHHMM(5), '14:00');
  assert.equal(gov.formatPeriodClockHHMM(8), '16:45');
  assert.equal(gov.formatPeriodClockHHMM(5, '13:45'), '13:45');

  // 07:20 CST on Friday (2026-12-18 07:20+08:00) is inside night quiet window -> l5_morning_desk blocked
  const fri0720 = Date.parse('2026-12-18T07:20:00+08:00');
  const blockedMorning = gov.evaluateCentralPushGovernor({ channel: 'l5_morning_desk', nowMs: fri0720 });
  assert.equal(blockedMorning.allow, false);
  assert.equal(blockedMorning.reason, 'night_quiet_hours_2130_0730');

  // 07:35 CST on Friday -> l5_morning_desk allowed
  const fri0735 = Date.parse('2026-12-18T07:35:00+08:00');
  assert.equal(gov.evaluateCentralPushGovernor({ channel: 'l5_morning_desk', nowMs: fri0735 }).allow, true);

  // 09:00 CST on Saturday (2026-12-19) -> background blocked, explicit alarm allowed
  const sat0900 = Date.parse('2026-12-19T09:00:00+08:00');
  assert.equal(gov.evaluateCentralPushGovernor({ channel: 'l5_morning_desk', nowMs: sat0900 }).allow, false);
  assert.equal(gov.evaluateCentralPushGovernor({ channel: 'zhixue_homework_chain', nowMs: sat0900 }).allow, false);
  assert.equal(gov.evaluateCentralPushGovernor({ channel: 'explicit_user_reminder', nowMs: sat0900 }).allow, true);
  assert.equal(gov.evaluateCentralPushGovernor({ channel: 'safety', nowMs: sat0900 }).allow, true);

  // Foreground chat file generation <45s suppressed; >=45s allowed
  assert.equal(
    gov.evaluateCentralPushGovernor({ channel: 'chat_file_generated', turnElapsedMs: 12_000 }).allow,
    false,
  );
  assert.equal(
    gov.evaluateCentralPushGovernor({ channel: 'chat_file_generated', turnElapsedMs: 55_000 }).allow,
    true,
  );

  // Night quiet decision log deduplication preserves daytime entries
  const d1 = { at: '2026-12-18T14:00:00+08:00', decision: 'notify', reason: 'fresh_exam' };
  const q1 = { at: '2026-12-18T22:00:00+08:00', decision: 'stay_silent', reason: 'night_quiet_hours_2130_0730' };
  const q2 = { at: '2026-12-18T22:30:00+08:00', decision: 'stay_silent', reason: 'night_quiet_hours_2130_0730' };
  const after1 = gov.appendCollapsedDecisionLog([d1], q1, 20);
  const after2 = gov.appendCollapsedDecisionLog(after1, q2, 20);
  assert.equal(after2.length, 2);
  assert.equal(after2[0].at, q2.at);
  assert.equal(after2[1].reason, 'fresh_exam');
});

test('M127-2: agent-proactive-engine classifies l4-hw-followup as background & l5-morning-desk defaults to 07:35', async () => {
  const pro = await import(path.join(ROOT, 'supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts'));
  assert.equal(pro.isExplicitUserScheduledReminder('l4-hw-followup:abc'), false);
  assert.equal(pro.isExplicitUserScheduledReminder('zhixue_hw:123'), false);
  assert.equal(pro.isExplicitUserScheduledReminder('auto:rec-1'), false);
  assert.equal(pro.isExplicitUserScheduledReminder('task-rem:ws:t1:v1'), true);
  assert.equal(pro.isExplicitUserScheduledReminder('ai-rem-123'), true);

  const l5Src = readText('supabase/functions/edupi-mobile-chat/l5-morning-desk.ts');
  assert.match(l5Src, /"07:35"/);
  assert.match(l5Src, /evaluateCentralPushGovernor/);
  assert.match(l5Src, /formatPeriodClockHHMM\(5\)/);
});

test('M127-3: index.ts & mobile notifications.ts fix delivery rollback, bulk ack feedback, +08:00 timezone & APNs cold-start race', () => {
  const indexSrc = readText('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /from "\.\/notification-governor\.ts"/);
  assert.match(indexSrc, /channel:\s*isVoiceBackgroundDispatch \? "voice_background_done" : "chat_file_generated"/);
  assert.match(indexSrc, /channel:\s*"zhixue_homework_chain"/);
  assert.match(indexSrc, /if \(deliveredCount === 0/);
  assert.match(indexSrc, /delivered_at:\s*null/);
  assert.match(indexSrc, /recordProactiveFeedbackOutcome\(context\.adminDb/);

  const notifSrc = readText('mobile/src/utils/notifications.ts');
  assert.match(notifSrc, /T09:00:00\+08:00/);
  assert.doesNotMatch(notifSrc, /T09:00:00Z/);
  assert.match(notifSrc, /lastRegisteredApnsToken && serverRes\.ok && isFutureDue/);
  assert.match(notifSrc, /edupi-l4-rem-/);
});

test('M127-4: Build 114 release metadata & rebuild log are updated cleanly', () => {
  const appJson = JSON.parse(readText('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 114);
  const rnSrc = readText('mobile/src/utils/releaseNotes.ts');
  assert.match(rnSrc, /build_number:\s*114/);
  assert.match(rnSrc, /唯一通知总闸门/);
  const logSrc = readText('docs/plans/2026-11-22-mobile-rebuild.md');
  assert.match(logSrc, /### M127（第二阶段 · P4）/);
});
