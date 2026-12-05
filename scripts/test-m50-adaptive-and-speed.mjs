#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeClassroomAdaptationStage,
  buildAdaptiveClassroomReviewPrompts,
  parseAdaptiveReviewLlmOutput,
} from '../supabase/functions/edupi-mobile-chat/classroom-adaptive.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// 1. Adaptive classroom stage progression (observing -> adapting -> tailored)
assert.equal(computeClassroomAdaptationStage(0).stage, 'observing');
assert.equal(computeClassroomAdaptationStage(1).stage, 'observing');
assert.equal(computeClassroomAdaptationStage(2).stage, 'adapting');
assert.equal(computeClassroomAdaptationStage(4).stage, 'adapting');
assert.equal(computeClassroomAdaptationStage(5).stage, 'tailored');

// 2. Day-1 prompt must NOT force 7-section table, and parse must suppress proposals on session 0
const day1Profile = {
  recorded_sessions_count: 0,
  stage: 'observing',
  stage_label: '初识观察期',
  stage_hint: '',
  adopted_dimensions: [],
  dismissed_keys: ['fake_q'],
  proposed_dimensions: [],
  recent_reviews: [],
};
const day1Prompts = buildAdaptiveClassroomReviewPrompts({
  profile: day1Profile,
  lessonTitle: '有理数加法',
  subject: '数学',
  className: '3班',
  durationSec: 2400,
  asrSource: 'ios_on_device',
  acoustics: {},
  stages: [],
  checklist: [],
  boardSnaps: [],
  transcript: '今天我们来看有理数加法规则。',
});
assert.match(day1Prompts.systemPrompt, /初识观察期/);
assert.match(day1Prompts.systemPrompt, /AI 去适配老师/);
const day1Parsed = parseAdaptiveReviewLlmOutput(
  JSON.stringify({
    narrative_summary: '整体节奏自然，学生参与度不错。',
    signal_cards: [{ kind: 'highlight', title: '例子清晰', body: '用生活情境引入很直观。' }],
    proposed_adaptations: [{ key: 'wait_time', label: '候答留白', reason: '测试应被首课过滤' }],
    review_markdown: '## 听课感受\n\n整体节奏自然。',
  }),
  day1Profile,
);
assert.equal(day1Parsed.proposed_adaptations.length, 0, 'Day-1 must suppress proposed adaptations');
assert.equal(day1Parsed.signal_cards.length, 1);

// 3. Lesson 3 (adapting) allows proposals while filtering dismissed & adopted keys
const lesson3Profile = {
  ...day1Profile,
  recorded_sessions_count: 2,
  stage: 'adapting',
  adopted_dimensions: [{ key: 'wait_time', label: '候答留白', reason: '' }],
  dismissed_keys: ['fake_q'],
};
const lesson3Parsed = parseAdaptiveReviewLlmOutput(
  JSON.stringify({
    narrative_summary: '连续第三节课节奏更稳了。',
    signal_cards: [{ kind: 'pacing', title: '后段练习略紧', body: '最后 8 分钟可提前收束例题。' }],
    proposed_adaptations: [
      { key: 'wait_time', label: '候答留白', reason: '已采纳不应重复' },
      { key: 'fake_q', label: '伪提问', reason: '已忽略不应再推' },
      { key: 'late_practice', label: '后段练习留白', reason: '连续两节后段偏紧' },
    ],
    review_markdown: '## 观察\n\n后段略紧。',
  }),
  lesson3Profile,
);
assert.deepEqual(
  lesson3Parsed.proposed_adaptations.map((d) => d.key),
  ['late_practice'],
);

// 3b. Must cleanly parse LLM JSON with unescaped literal newlines inside review_markdown!
const rawWithBareNewlines = `{
  "narrative_summary": "开场先给 30 秒静默思考，再请学生说理由，节奏很扎实。",
  "signal_cards": [
    { "kind": "highlight", "title": "先思考后发言", "body": "30 秒独立思考让回答更有依据。", "evidence": "候答静默 4 次" }
  ],
  "proposed_adaptations": [],
  "review_markdown": "## 听课感受
开场设计很稳。

## 可继续保持
留白质量不错。"
}`;
const parsedNewlines = parseAdaptiveReviewLlmOutput(rawWithBareNewlines, day1Profile);
assert.equal(parsedNewlines.narrative_summary, '开场先给 30 秒静默思考，再请学生说理由，节奏很扎实。');
assert.equal(parsedNewlines.signal_cards.length, 1);
assert.equal(parsedNewlines.signal_cards[0].title, '先思考后发言');
assert.ok(!parsedNewlines.narrative_summary.startsWith('{'));

// 4. Zero background isRefetching bound to RefreshControl / Screen refreshing across all screens
const screenFiles = [
  'mobile/src/app/(tabs)/index.tsx',
  'mobile/src/app/(tabs)/homeroom.tsx',
  'mobile/src/app/(tabs)/tasks.tsx',
  'mobile/src/app/(tabs)/classes.tsx',
  'mobile/src/app/(tabs)/workbench.tsx',
  'mobile/src/app/schedule.tsx',
  'mobile/src/app/student/[id].tsx',
];
for (const rel of screenFiles) {
  const txt = fs.readFileSync(path.join(root, rel), 'utf8');
  assert.doesNotMatch(
    txt,
    /refreshing=\{\s*[^}]*isRefetching/u,
    `${rel} must NOT bind background isRefetching to RefreshControl/Screen refreshing`,
  );
}

// 5. Disk cache persist keys match real React Query root keys
const cacheTxt = fs.readFileSync(path.join(root, 'mobile/src/utils/queryCachePersist.ts'), 'utf8');
for (const key of ['chat-sessions', 'l4-cockpit', 'materials', 'memories', 'zhixue-status', 'classroom-profile']) {
  assert.ok(cacheTxt.includes(`'${key}'`), `queryCachePersist.ts missing root key ${key}`);
}

// 6. Classroom Live screen must NOT prefill hardcoded 5 stages or 3 checklist items
const clsTxt = fs.readFileSync(path.join(root, 'mobile/src/app/classroom-live.tsx'), 'utf8');
assert.doesNotMatch(clsTxt, /DEFAULT_STAGES|复习导入|讲清概念前提条件与反例边界/);
assert.match(clsTxt, /useState<EditableStage\[\]>\(\[\]\)/);
assert.match(clsTxt, /useState<ChecklistPoint\[\]>\(\[\]\)/);

// 7. Archive tab separated cleanly from dedicated Settings screen
const wbTxt = fs.readFileSync(path.join(root, 'mobile/src/app/(tabs)/workbench.tsx'), 'utf8');
const settingsTxt = fs.readFileSync(path.join(root, 'mobile/src/app/settings.tsx'), 'utf8');
assert.match(wbTxt, /router\.push\('\/settings'/);
assert.doesNotMatch(wbTxt, /BetaAdminSheet|AiModelConfigSheet|ChinaConnectorsSheet/);
assert.match(settingsTxt, /AiModelConfigSheet/);
assert.match(settingsTxt, /ProactiveDeliveryPolicySheet/);
assert.match(settingsTxt, /BetaAdminSheet/);

console.log('M50_ADAPTIVE_AND_SPEED_TESTS_PASSED (all assertions green)');
