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

const liveHelpers = await import(path.join(ROOT, 'mobile/src/utils/classroomLiveHelpers.ts'));
const taskHelpers = await import(path.join(ROOT, 'mobile/src/utils/workspaceTaskHelpers.ts'));

test('M110: formatMarkerClock & extractHomeworkDraftFromLesson merge markers and transcript homework cues', () => {
  assert.equal(liveHelpers.formatMarkerClock(0), '00:00');
  assert.equal(liveHelpers.formatMarkerClock(504), '08:24');

  const draft = liveHelpers.extractHomeworkDraftFromLesson({
    title: '一元一次方程应用题',
    className: '七年级(3)班',
    subject: '数学',
    summary: '本节讲解行程问题建模。课后作业：完成练习册第 42 页第 1 至 4 题。',
    transcript: '下课前强调一下，明天早自习前背诵等量关系三步法，并订正昨天的错题本。',
    markers: [
      { id: 'm1', sec: 420, kind: 'keypoint', label: '重难点' },
      { id: 'm2', sec: 2310, kind: 'homework', label: '布置作业' },
    ],
  });

  assert.ok(draft.items.length >= 2);
  assert.match(draft.items[0], /38:30/);
  assert.match(draft.taskTitle, /七年级\(3\)班/);
  assert.match(draft.taskTitle, /一元一次方程应用题/);
  assert.match(draft.taskNote, /练习册第 42 页/);
  assert.match(draft.parentWeChatNotice, /各位家长好/);
  assert.match(draft.parentWeChatNotice, /一元一次方程应用题/);
});

test('M110: countTaskTimeBuckets & filterWorkspaceTasks filter by stage, timeFocus, and search cleanly', () => {
  const todayIso = '2026-12-17';
  const tasks = [
    { task_id: 't1', title: '批改七三班期中卷', note: '重点看压轴题', stage: 'todo', due_date: '2026-12-15' },
    { task_id: 't2', title: '准备今日家长会提纲', note: '含成绩走势', stage: 'progress', due_date: '2026-12-17' },
    { task_id: 't3', title: '整理周五教研课件', note: '几何辅助线', stage: 'review', due_date: '2026-12-20' },
    { task_id: 't4', title: '已完成归档任务', note: '旧记录', stage: 'done', due_date: '2026-12-10' },
    { task_id: 't5', title: '下月计划', note: '暂不急', stage: 'todo', due_date: '2027-01-05' },
  ];

  const buckets = taskHelpers.countTaskTimeBuckets(tasks, todayIso);
  assert.deepEqual(buckets, { overdue: 1, today: 1, week: 2 });

  assert.deepEqual(
    taskHelpers
      .filterWorkspaceTasks(tasks, { stage: 'all', timeFocus: 'overdue', search: '', todayIso })
      .map((t) => t.task_id),
    ['t1'],
  );
  assert.deepEqual(
    taskHelpers
      .filterWorkspaceTasks(tasks, { stage: 'all', timeFocus: 'today', search: '', todayIso })
      .map((t) => t.task_id),
    ['t2'],
  );
  assert.deepEqual(
    taskHelpers
      .filterWorkspaceTasks(tasks, { stage: 'all', timeFocus: 'week', search: '辅助线', todayIso })
      .map((t) => t.task_id),
    ['t3'],
  );
});

test('M110: classroom-live, tasks, schedule, and Build 97 wiring sentinels', () => {
  const liveSrc = readRel('mobile/src/app/classroom-live.tsx');
  assert.match(liveSrc, /edupi_live_markers_v1/);
  assert.match(liveSrc, /课中一键打点/);
  assert.equal((liveSrc.match(/课中一键打点/g) || []).length, 1);
  assert.match(liveSrc, /一键提取本课作业/);
  assert.match(liveSrc, /建班级任务/);
  assert.match(liveSrc, /复制家长群通知/);
  assert.match(liveSrc, /seekToGlobalSec\(mk\.sec\)/);

  const tasksSrc = readRel('mobile/src/app/(tabs)/tasks.tsx');
  assert.match(tasksSrc, /filterWorkspaceTasks/);
  assert.match(tasksSrc, /countTaskTimeBuckets/);
  assert.match(tasksSrc, /搜索任务标题或备注/);
  assert.match(tasksSrc, /批量整理/);
  assert.match(tasksSrc, /handleBatchComplete/);

  const schedSrc = readRel('mobile/src/app/schedule.tsx');
  assert.match(schedSrc, /title="本节备课卡"/);
  assert.match(schedSrc, /AI 备本节课/);
  assert.match(schedSrc, /全网找本节真题/);
  assert.match(schedSrc, /打开课堂实录/);
  assert.match(schedSrc, /本周临时调课/);

  const appJson = JSON.parse(readRel('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 97);

  const releaseNotes = readRel('mobile/src/utils/releaseNotes.ts');
  assert.match(releaseNotes, /build_number:\s*97/);
});
