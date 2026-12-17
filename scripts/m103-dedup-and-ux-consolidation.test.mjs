#!/usr/bin/env node
/**
 * M103 Regression Suite: Functional Deduplication, Single Source of Truth & 5-Tab UI Consolidation (Build 90)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MOBILE = path.join(ROOT, 'mobile');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M103-1: Internal memory filter blocks system JSON records & SpaceMemoriesSheet uses valid SQL categories', () => {
  const clientSrc = read('mobile/src/api/client.ts');
  assert.match(clientSrc, /export function isUserVisibleMemoryRow/);
  assert.match(clientSrc, /notice_collection_checklist/);
  assert.match(clientSrc, /temp_schedule_overrides/);
  assert.match(clientSrc, /agent-execution-prefs-v1/);
  assert.match(clientSrc, /filter\(\(row\) => isUserVisibleMemoryRow\(row\)\)/);

  const memSheetSrc = read('mobile/src/components/SpaceMemoriesSheet.tsx');
  assert.match(memSheetSrc, /key: 'preferences'/);
  assert.match(memSheetSrc, /key: 'semester'/);
  assert.match(memSheetSrc, /key: 'school'/);
  assert.doesNotMatch(memSheetSrc, /key: 'student'/);
  assert.doesNotMatch(memSheetSrc, /key: 'general'/);
  assert.match(memSheetSrc, /删除此条记忆/);
});

test('M103-2: Offline voice drafts notify subscribers & roll into Home totalOfflinePending + outbox sheet', () => {
  const draftsSrc = read('mobile/src/utils/offlineVoiceDrafts.ts');
  assert.match(draftsSrc, /export function subscribeOfflineVoiceDrafts/);
  assert.match(draftsSrc, /notifyOfflineVoiceDraftsChanged\(\)/);

  const homeSrc = read('mobile/src/app/(tabs)/index.tsx');
  assert.match(homeSrc, /subscribeOfflineVoiceDrafts/);
  assert.match(homeSrc, /activeOfflineVoiceDrafts\.length/);
  assert.match(homeSrc, /离线语音草稿箱/);
});

test('M103-3: Workspace integrates M100 notice collections + deep-link ?tab= & Care Radar has 14d follow-up workflow', () => {
  const tasksSrc = read('mobile/src/app/(tabs)/tasks.tsx');
  assert.match(tasksSrc, /useLocalSearchParams<\{ tab\?: string \}>/);
  assert.match(tasksSrc, /fetchNoticeCollections/);
  assert.match(tasksSrc, /学校通知收齐清点卡/);
  assert.match(tasksSrc, /<NoticeCollectionSheet/);

  const careSrc = read('mobile/src/components/NoticeAndCareRadarSheets.tsx');
  assert.match(careSrc, /useProactiveTransparencyQuery/);
  assert.match(careSrc, /useProactiveRuleMutation/);
  assert.match(careSrc, /op: 'mute_entity'/);
  assert.match(careSrc, /op: 'unmute_entity'/);
  assert.match(careSrc, /已跟进\(14天\)/);
  assert.match(careSrc, /<ParentTalkBriefSheet/);
});

test('M103-4: Home 4-item Quick Dock, collapsible PreClass card, temp schedule effective_slots, and fixed deep-links', () => {
  const homeSrc = read('mobile/src/app/(tabs)/index.tsx');
  assert.match(homeSrc, /fetchTempScheduleOverrides/);
  assert.match(homeSrc, /effectiveTodayTimetable/);
  assert.match(homeSrc, /\/\(tabs\)\/tasks\?tab=notices/);
  assert.match(homeSrc, /\/\(tabs\)\/tasks\?tab=artifacts/);
  assert.doesNotMatch(homeSrc, /import \{ ClassGraphSheet \}/);
  assert.doesNotMatch(homeSrc, /import \{ WslhHomeworkSheet \}/);
  // 4-item dock keys: quick_capture, snap, schedule, attendance/zhixue (no voice_multi/notice_col/care_radar/live dock bloat)
  assert.match(homeSrc, /key: 'quick_capture'/);
  assert.doesNotMatch(homeSrc, /key: 'voice_multi'/);
  assert.doesNotMatch(homeSrc, /key: 'notice_col'/);
  assert.doesNotMatch(homeSrc, /key: 'care_radar'/);

  const preclassSrc = read('mobile/src/components/PreClassOnStageCard.tsx');
  assert.match(preclassSrc, /defaultExpanded = false/);
});

test('M103-5: Classes 4-tile Study Hub + tagged filter fix, Homeroom dynamic dedup + notice/care歸位, dead sheets cleaned', () => {
  const classesSrc = read('mobile/src/app/(tabs)/classes.tsx');
  assert.match(classesSrc, /key: 'study_hub'/);
  assert.match(classesSrc, /title="学情中心"/);
  assert.match(classesSrc, /label: '班级图谱'/);
  assert.match(classesSrc, /const targetMode: StudentFilterMode = isWslhPrimary \? 'unified' : 'tagged'/);
  assert.doesNotMatch(classesSrc, /WslhHomeworkSheet/);
  assert.doesNotMatch(classesSrc, /WslhSeatingSheet/);
  assert.doesNotMatch(classesSrc, /WslhDutySheet/);

  const homeroomSrc = read('mobile/src/app/(tabs)/homeroom.tsx');
  assert.match(homeroomSrc, /shownQuickTileIds/);
  assert.match(homeroomSrc, /!shownQuickTileIds\.has\('points'\)/);
  assert.match(homeroomSrc, /学校通知收齐清点卡/);
  assert.match(homeroomSrc, /跨源关心雷达（近 14 天）/);
  // M128 (P5): Homeroom risks/followups stay in-place via CareRadar instead of bouncing to tasks?tab=notices
  assert.match(homeroomSrc, /setCareRadarOpen\(true\)/);
  assert.doesNotMatch(homeroomSrc, /WslhSeatingSheet/);
  assert.doesNotMatch(homeroomSrc, /WslhGradeAnalysisSheet/);
  assert.doesNotMatch(homeroomSrc, /WslhGrowthReportSheet/);
});

test('M103-6: Schedule, Student Detail, Classroom Live, Workbench, Settings, GlobalHost & dead WslhWebViewSheet cleanup + Build 90 metadata', () => {
  const schedSrc = read('mobile/src/app/schedule.tsx');
  assert.match(schedSrc, /仅调整本周（对调 \/ 代课 \/ 停课）/);
  assert.match(schedSrc, /修改固定周课表/);

  const stuSrc = read('mobile/src/app/student/[id].tsx');
  assert.match(stuSrc, /拍一份作业，开始建立个人薄弱图谱/);

  const liveSrc = read('mobile/src/app/classroom-live.tsx');
  assert.match(liveSrc, /quickQuizPrompt=/);
  const syncCardSrc = read('mobile/src/components/RecordingHomeworkSyncCard.tsx');
  assert.match(syncCardSrc, /课后巩固与练习/);

  const wbSrc = read('mobile/src/app/(tabs)/workbench.tsx');
  assert.match(wbSrc, /label: '待审事实'/);
  assert.doesNotMatch(wbSrc, /SpaceClassroomSheet/);
  assert.doesNotMatch(wbSrc, /WslhNoticeLibrarySheet/);
  assert.doesNotMatch(wbSrc, /全部设置与连接管理/);

  const settingsSrc = read('mobile/src/app/settings.tsx');
  assert.match(settingsSrc, /title="教学记忆与交付偏好"/);
  assert.match(settingsSrc, /title="运行空间、账户与外观"/);
  assert.doesNotMatch(settingsSrc, /外观模式与系统主题色/);

  const hostSrc = read('mobile/src/components/GlobalAppControlHost.tsx');
  assert.match(hostSrc, /onOpenCalendarImport=/);

  const pulseSrc = read('mobile/src/components/ProactivePulseSection.tsx');
  assert.match(pulseSrc, /21:30 – 07:30/);
  const policySrc = read('mobile/src/components/ProactiveDeliveryPolicySheet.tsx');
  assert.match(policySrc, /label: '简洁直给'/);

  // Dead component deleted
  assert.equal(fs.existsSync(path.join(MOBILE, 'src/components/WslhWebViewSheet.tsx')), false);

  // Build 90 metadata
  const appJson = JSON.parse(read('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 90);
  const notesSrc = read('mobile/src/utils/releaseNotes.ts');
  assert.match(notesSrc, /build_number:\s*90/);
});
