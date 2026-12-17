import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeMemoryAdminDb(initialState = null) {
  let savedRecord = initialState
    ? { memory: { kind: 'proactive_agent_state', state: initialState } }
    : null;
  const chain = {
    select() { return chain; },
    eq() { return chain; },
    is() { return chain; },
    async maybeSingle() { return { data: savedRecord, error: null }; },
    async upsert(row) {
      savedRecord = { memory: row.memory };
      return { data: row, error: null };
    },
  };
  return {
    db: { from: () => chain },
    getSaved: () => savedRecord?.memory?.state ?? null,
  };
}

test('M121: entity dismiss triggers 7d hard quiet even on new evidence & 12h same-day anti-double-ping spacing', async () => {
  const engine = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts')
  );

  const day1Ms = Date.parse('2026-12-14T09:00:00+08:00'); // Monday
  const plus3hMs = day1Ms + 3 * 3_600_000;
  const plus3dMs = day1Ms + 3 * 86_400_000;
  const plus9dMs = day1Ms + 9 * 86_400_000;

  const state = engine.defaultProactiveAgentState('2026-12-14');
  state.topic_cooldowns['student_event:stu-a'] = {
    topic_key: 'student_event:stu-a',
    entity_keys: ['张小明'],
    evidence_fingerprint: 'fp-old',
    last_notified_at: new Date(day1Ms).toISOString(),
    cooldown_until: new Date(day1Ms + 7 * 86_400_000).toISOString(),
    ignored_streak: 0,
    muted_until: null,
    last_title: '关注张小明近期作业',
    work_case_id: 'l4-opp-aaa111',
    reminder_id: 'rem-ag-abc123',
    dedupe_key: 'agent-proactive:deadbeef',
    domain: 'g2_followup',
  };
  state.entity_cooldowns['张小明'] = {
    entity_key: '张小明',
    evidence_fingerprint: 'fp-old',
    last_notified_at: new Date(day1Ms).toISOString(),
    cooldown_until: new Date(day1Ms + 5 * 86_400_000).toISOString(),
    muted_until: null,
    dismissed_at: null,
  };

  // 1) Same half-day (+3h) new signal on same student -> blocked by 12h spacing!
  const freshSameDay = {
    id: 'ev-new-1',
    kind: 'student_event',
    topic_key: 'student_event:stu-a-2',
    domain: 'g2_followup',
    title: '张小明课堂走神',
    summary: '新记录',
    time_hint: '刚刚',
    entity_keys: ['张小明'],
    evidence_ids: ['ev-new-1'],
    evidence_fingerprint: 'fp-brand-new',
    observed_or_updated_at: new Date(plus3hMs).toISOString(),
  };
  const sameDayRes = engine.isItemCooledOrMuted(freshSameDay, state, plus3hMs);
  assert.equal(sameDayRes.suppressed, true);
  assert.match(sameDayRes.reason || '', /^entity_same_day_spacing:/);

  // 2) Dismiss via reminderId (NO workCaseId, NO topicKey!) -> matches & writes dismissed_at!
  const mock = makeMemoryAdminDb(state);
  const fb = await engine.recordProactiveFeedbackOutcome({
    adminDb: mock.db,
    workspaceId: 'ws-test',
    reminderId: 'rem-ag-abc123',
    dedupeKey: 'agent-proactive:deadbeef',
    outcome: 'dismissed',
    nowMs: plus3hMs,
  });
  assert.equal(fb.matchedTopicKey, 'student_event:stu-a');
  assert.equal(fb.matchedWorkCaseId, 'l4-opp-aaa111');
  const nextState = mock.getSaved();
  assert.ok(nextState.entity_cooldowns['张小明'].dismissed_at);

  // 3) Day +3 with brand-new evidence -> STILL blocked by 7d hard quiet after explicit dismissal!
  const day3Res = engine.isItemCooledOrMuted(freshSameDay, nextState, plus3dMs);
  assert.equal(day3Res.suppressed, true);
  assert.match(day3Res.reason || '', /^entity_dismiss_hard_quiet:/);

  // 4) Day +9 with brand-new evidence -> hard quiet expired, allowed!
  const day9Res = engine.isItemCooledOrMuted(freshSameDay, nextState, plus9dMs);
  assert.equal(day9Res.suppressed, false);
});

test('M121: 3 consecutive dismissals in a domain trigger 14-day domain fatigue & reset_domain_fatigue clears it', async () => {
  const engine = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts')
  );
  const nowMs = Date.parse('2026-12-15T10:00:00+08:00');
  const state = engine.defaultProactiveAgentState('2026-12-15');
  for (let i = 1; i <= 3; i++) {
    state.topic_cooldowns[`t-${i}`] = {
      topic_key: `t-${i}`,
      entity_keys: [`学生${i}`],
      evidence_fingerprint: `fp-${i}`,
      last_notified_at: new Date(nowMs - i * 3_600_000).toISOString(),
      cooldown_until: new Date(nowMs + 7 * 86_400_000).toISOString(),
      ignored_streak: 0,
      muted_until: null,
      last_title: `跟进提醒 ${i}`,
      work_case_id: `l4-opp-${i}`,
      reminder_id: `rem-${i}`,
      dedupe_key: `agent-proactive:k${i}`,
      domain: 'g2_followup',
    };
  }

  const mock = makeMemoryAdminDb(state);
  let lastFb = null;
  for (let i = 1; i <= 3; i++) {
    lastFb = await engine.recordProactiveFeedbackOutcome({
      adminDb: mock.db,
      workspaceId: 'ws-test',
      reminderId: `rem-${i}`,
      outcome: 'dismissed',
      nowMs: nowMs + i * 1000,
    });
  }
  assert.equal(lastFb.domainMuted, true);
  const fatiguedState = mock.getSaved();
  assert.ok(fatiguedState.domain_fatigue.g2_followup.muted_until);

  const newFollowupItem = {
    id: 'ev-other',
    kind: 'student_event',
    topic_key: 'student_event:brand-new-student',
    domain: 'g2_followup',
    title: '另一位学生日常记录',
    summary: '新记录',
    time_hint: '刚刚',
    entity_keys: ['王小红'],
    evidence_ids: ['ev-other'],
    evidence_fingerprint: 'fp-other',
    observed_or_updated_at: new Date(nowMs + 5000).toISOString(),
  };
  const blockedByDomain = engine.isItemCooledOrMuted(newFollowupItem, fatiguedState, nowMs + 5000);
  assert.equal(blockedByDomain.suppressed, true);
  assert.equal(blockedByDomain.reason, 'domain_fatigue_cooldown:g2_followup');

  // Reset domain fatigue via teacher preference API
  const resetRes = await engine.updateProactiveTeacherPreferences({
    adminDb: mock.db,
    workspaceId: 'ws-test',
    op: 'reset_domain_fatigue',
    target: 'g2_followup',
    nowMs: nowMs + 10_000,
  });
  assert.equal(resetRes.ok, true);
  const afterReset = engine.isItemCooledOrMuted(newFollowupItem, mock.getSaved(), nowMs + 10_000);
  assert.equal(afterReset.suppressed, false);
});

test('M121: formatProactiveReminderBody + mobile splitProactiveReminderBody & UI wiring + Build 108', async () => {
  const engine = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts')
  );
  const helpers = await import(
    path.join(ROOT, 'mobile/src/utils/proactiveReminderHelpers.ts')
  );

  const formatted = engine.formatProactiveReminderBody(
    '八年级3班明天上午第一节二次函数，有 3 道高频易错题可以课前 3 分钟过一下。',
    '距明天第一节仅剩 15 小时且刚同步最新测验',
  );
  assert.match(formatted, /【此刻提醒】距明天第一节仅剩 15 小时/);

  const parsed = helpers.splitProactiveReminderBody(formatted);
  assert.equal(parsed.mainBody, '八年级3班明天上午第一节二次函数，有 3 道高频易错题可以课前 3 分钟过一下。');
  assert.equal(parsed.whyNow, '距明天第一节仅剩 15 小时且刚同步最新测验');
  assert.equal(helpers.isAgentProactiveReminder('agent-proactive:abc'), true);
  assert.equal(helpers.isAgentProactiveReminder('manual:alarm-1'), false);
  assert.equal(helpers.getProactiveDomainLabel('g2_followup'), '学生跟进');
  assert.equal(engine.computeAdaptiveCooldownDays(7, 2), 14);
  assert.equal(engine.computeAdaptiveCooldownDays(7, 4), 30);

  const inboxSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/ReminderInboxSheet.tsx'),
    'utf8',
  );
  assert.match(inboxSrc, /此刻提醒理由：/);
  assert.match(inboxSrc, /少提醒此类/);
  assert.match(inboxSrc, /拦截重复打扰/);
  assert.match(inboxSrc, /reset_domain_fatigue/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 108);
});
