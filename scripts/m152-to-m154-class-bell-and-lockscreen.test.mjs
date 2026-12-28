// M152–M154: Unit & Source Regression Tests for:
//   - School Bell Schedule & Exact Class-Start Reminders (e.g. 10:50 bell)
//   - Bell-Ring Classroom Recording Prompt Window ("是否要帮我记录这节课？")
//   - Apple-Style Lock Screen Classroom Recording & Podium Presentation Widgets / Live Activities / AppIntents

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function loadTsModule(relPath) {
  const full = path.join(ROOT, relPath);
  const src = fs.readFileSync(full, 'utf8');
  const ts = await import(path.join(ROOT, 'mobile/node_modules/typescript/lib/typescript.js'));
  const transpiled = ts.default.transpileModule(src, {
    compilerOptions: {
      module: ts.default.ModuleKind.CommonJS,
      target: ts.default.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled.outputText);
  fn(
    mod.exports,
    (spec) => {
      if (spec === './classBellSchedule') {
        throw new Error('use preloaded loader');
      }
      return {};
    },
    mod,
  );
  return mod.exports;
}

async function loadNotificationScheduler(classBellMod) {
  const full = path.join(ROOT, 'mobile/src/utils/notificationScheduler.ts');
  const src = fs.readFileSync(full, 'utf8');
  const ts = await import(path.join(ROOT, 'mobile/node_modules/typescript/lib/typescript.js'));
  const transpiled = ts.default.transpileModule(src, {
    compilerOptions: {
      module: ts.default.ModuleKind.CommonJS,
      target: ts.default.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled.outputText);
  fn(
    mod.exports,
    (spec) => {
      if (spec === './classBellSchedule') return classBellMod;
      return {};
    },
    mod,
  );
  return mod.exports;
}

test('M152: Custom school bell schedule parses 10:50 and resolves slot timing accurately', async () => {
  const bell = await loadTsModule('mobile/src/utils/classBellSchedule.ts');

  assert.equal(bell.parseHHMMToMinutes('10:50'), 650);
  assert.equal(bell.parseHHMMToMinutes('10：50'), 650);
  assert.equal(bell.parseHHMMToMinutes('25:99'), null);
  assert.equal(bell.formatMinutesHHMM(650), '10:50');

  let settings = bell.createDefaultClassBellSettings();
  settings = bell.updateBellPeriodTime(settings, 4, { startMin: 10 * 60 + 50, durationMin: 45 });
  assert.equal(settings.presetId, 'custom');
  assert.equal(settings.periods[4].startMin, 650);

  const resolved = bell.resolveSlotTiming({ period: 4 }, settings);
  assert.equal(resolved.startLabel, '10:50');
  assert.equal(resolved.endLabel, '11:35');
  assert.equal(resolved.durationMin, 45);

  const preset1050 = bell.applyBellPreset(settings, 'middle_45_1050');
  assert.equal(preset1050.periods[4].startMin, 650);
});

test('M152: Exact class-start reminders schedule pre-class & bell-ring alerts and skip cancelled classes', async () => {
  const bell = await loadTsModule('mobile/src/utils/classBellSchedule.ts');
  const scheduler = await loadNotificationScheduler(bell);

  // Monday 2026-12-28 10:00 Beijing time (weekday = 1)
  const nowMs = Date.parse('2026-12-28T10:00:00+08:00');
  let settings = bell.createDefaultClassBellSettings();
  settings = bell.updateBellPeriodTime(settings, 4, { startMin: 10 * 60 + 50, durationMin: 45 });

  const timetable = [
    { id: 'tt-4', day_of_week: 1, period: 4, subject: '数学', class_name: '七(2)班', notes: null },
    { id: 'tt-5', day_of_week: 1, period: 5, subject: '[停课] 数学', class_name: '七(2)班', notes: null },
    { id: 'tt-tue', day_of_week: 2, period: 1, subject: '数学', class_name: '七(3)班', notes: null },
  ];

  const planned = bell.buildUpcomingClassBellNotifications({
    nowMs,
    timetable,
    settings,
    horizonHours: 30,
  });

  // Should schedule Mon p4 pre-class (10:45), Mon p4 start (10:50), Tue p1 pre (07:55), Tue p1 start (08:00); skip cancelled p5!
  assert.equal(planned.length, 4);
  assert.equal(planned[0].identifier, 'edupi-bell-pre-2026-12-28-p4');
  assert.equal(planned[0].fireAtMs, Date.parse('2026-12-28T10:45:00+08:00'));
  assert.equal(planned[0].categoryIdentifier, 'EDUPI_CLASS_BELL');
  assert.match(planned[0].title, /5 分钟后上课.*七\(2\)班 数学/);

  assert.equal(planned[1].identifier, 'edupi-bell-start-2026-12-28-p4');
  assert.equal(planned[1].fireAtMs, Date.parse('2026-12-28T10:50:00+08:00'));
  assert.match(planned[1].title, /10:50 上课铃响.*七\(2\)班 数学/);
  assert.match(planned[1].body, /是否要帮我记录这节课/);

  // Verify M89 backward compatibility when classBellSettings is omitted
  const legacyRes = scheduler.planUpcomingSystemNotifications({
    nowMs,
    enabled: true,
    localAlertsEnabled: true,
    quietHoursEnabled: true,
    canTeachSubject: true,
    apnsActive: true,
    opportunities: [],
    timetable,
    tasks: [],
    reminders: [],
  });
  assert.equal(legacyRes.length, 0);

  // When classBellAlerts are passed in, bell reminders are merged & scheduled even with APNs active
  const withBellRes = scheduler.planUpcomingSystemNotifications({
    nowMs,
    enabled: true,
    localAlertsEnabled: true,
    quietHoursEnabled: true,
    canTeachSubject: true,
    apnsActive: true,
    opportunities: [],
    timetable,
    tasks: [],
    reminders: [],
    extraNotifications: planned,
  });
  assert.ok(withBellRes.some((n) => n.identifier === 'edupi-bell-start-2026-12-28-p4'));
});

test('M153: Bell-ring recording prompt matches exact 10:50 window, skips recording/dismissed/cancelled', async () => {
  const bell = await loadTsModule('mobile/src/utils/classBellSchedule.ts');
  let settings = bell.createDefaultClassBellSettings();
  settings = bell.updateBellPeriodTime(settings, 4, { startMin: 10 * 60 + 50, durationMin: 45 });

  const timetable = [
    { id: 'tt-4', day_of_week: 1, period: 4, subject: '数学', class_name: '七(2)班', notes: null },
  ];

  // Exact 10:50:12 Monday -> fires!
  const hit = bell.findActiveBellPromptSlot({
    nowMs: Date.parse('2026-12-28T10:50:12+08:00'),
    timetable,
    settings,
    dismissedSlotKeys: new Set(),
    isRecording: false,
  });
  assert.ok(hit);
  assert.equal(hit.startLabel, '10:50');
  assert.equal(hit.className, '七(2)班');
  assert.equal(hit.subject, '数学');
  assert.equal(hit.phase, 'bell_rung');

  // Dismissed for today -> never re-prompts
  const afterDismiss = bell.findActiveBellPromptSlot({
    nowMs: Date.parse('2026-12-28T10:51:00+08:00'),
    timetable,
    settings,
    dismissedSlotKeys: new Set([hit.slotKey]),
    isRecording: false,
  });
  assert.equal(afterDismiss, null);

  // Already recording -> never interrupts
  const whileRecording = bell.findActiveBellPromptSlot({
    nowMs: Date.parse('2026-12-28T10:50:12+08:00'),
    timetable,
    settings,
    dismissedSlotKeys: new Set(),
    isRecording: true,
  });
  assert.equal(whileRecording, null);

  // Outside window (10:30 or 11:05) -> null
  assert.equal(
    bell.findActiveBellPromptSlot({
      nowMs: Date.parse('2026-12-28T10:30:00+08:00'),
      timetable,
      settings,
    }),
    null,
  );

  // Widget projection & deep links
  const widgetProj = bell.resolveNextClassForWidgets({
    nowMs: Date.parse('2026-12-28T10:40:00+08:00'),
    todayTimetable: timetable,
    settings,
  });
  assert.equal(widgetProj.nextClassTime, '10:50');
  assert.equal(widgetProj.nextClassSubject, '数学');
  assert.match(widgetProj.classroomRecordUrl, /^edupi:\/\/classroom-live\?autoStart=1/);
  assert.match(widgetProj.podiumRemoteUrl, /^edupi:\/\/podium-remote\?/);
});

test('M153–M154: Source-level verification of Lock Screen Widgets, Live Activities, AppIntents, and Build 130', () => {
  const widgetSwift = fs.readFileSync(
    path.join(ROOT, 'mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift'),
    'utf8',
  );
  const intentsSwift = fs.readFileSync(
    path.join(ROOT, 'mobile/plugins/ios-extensions/EduPiAppIntents/EduPiAppIntents.swift'),
    'utf8',
  );
  const bridgeSwift = fs.readFileSync(
    path.join(ROOT, 'mobile/plugins/ios-extensions/EduPiLiveActivity/EduPiLiveActivityBridge.swift'),
    'utf8',
  );
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/_layout.tsx'), 'utf8');
  const classroomSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/classroom-live.tsx'), 'utf8');
  const podiumSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/podium-remote.tsx'), 'utf8');
  const notifSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/notifications.ts'), 'utf8');
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));

  // 2 dedicated Apple Lock Screen Widgets + 3 dedicated Live Activity layouts
  assert.match(widgetSwift, /struct EduPiClassroomLockWidget: Widget/);
  assert.match(widgetSwift, /struct EduPiPodiumLockWidget: Widget/);
  assert.match(widgetSwift, /EduPiClassroomLockWidget\(\)/);
  assert.match(widgetSwift, /EduPiPodiumLockWidget\(\)/);
  assert.match(widgetSwift, /AccessoryWidgetBackground\(\)/);
  assert.match(widgetSwift, /kind == "classroom_live"/);
  assert.match(widgetSwift, /kind == "podium_demo"/);
  assert.match(widgetSwift, /kind == "class_bell"/);
  assert.match(widgetSwift, /countsDown: true/);
  assert.match(widgetSwift, /edupi:\/\/classroom-live\?action=mark/);
  assert.match(widgetSwift, /edupi:\/\/classroom-live\?autoStart=1/);

  // AppIntents for Lock Screen / Action Button / Siri
  assert.match(intentsSwift, /struct StartEduPiClassroomRecordIntent: AppIntent/);
  assert.match(intentsSwift, /struct OpenEduPiPodiumRemoteIntent: AppIntent/);

  // Long-class 95-min staleDate protection on Lock Screen Live Activity
  assert.match(bridgeSwift, /activityKind == "classroom_live" \? 95 \* 60/);

  // Deep-link parameter forwarding & notification action buttons
  assert.match(layoutSrc, /ClassBellPromptHost/);
  assert.match(layoutSrc, /CLASS_BELL_ACTION_RECORD/);
  assert.match(layoutSrc, /parsed\.searchParams\.get\('autoStart'\)/);
  assert.match(notifSrc, /CLASS_BELL_CATEGORY_ID/);
  assert.match(notifSrc, /sendTestClassBellNotification/);

  // Dedicated Live Activity kinds in classroom-live & podium-remote
  assert.match(classroomSrc, /activityKind: 'classroom_live'/);
  assert.match(classroomSrc, /recordingStartedAtEpochRef/);
  assert.match(podiumSrc, /activityKind: 'podium_demo'/);
  assert.match(podiumSrc, /handlePinPodiumLockCard/);

  // Build number >= 131
  assert.ok(Number.parseInt(appJson.expo.ios.buildNumber, 10) >= 131);

  // M155 real-device hardening sentinels (all 10 audit fixes)
  const storeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/state/classBellStore.ts'), 'utf8');
  const hostSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/components/ClassBellPromptHost.tsx'), 'utf8');
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/components/ClassBellScheduleSheet.tsx'), 'utf8');
  const homeSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'), 'utf8');

  // 1) WidgetKit timeline auto-advances across all classes today & safe countdown range (no Date()...anchorDate race!)
  assert.match(widgetSwift, /edupiResolveLiveClass/);
  assert.match(widgetSwift, /policy: \.atEnd/);
  assert.match(widgetSwift, /anchorDate\.timeIntervalSince\(now\) > 1/);
  assert.doesNotMatch(widgetSwift, /Date\(\)\.\.\.anchorDate/);
  assert.match(widgetSwift, /classBellRecordUrl/);

  // 2) Cold-start pending bell prompt queue
  assert.match(storeSrc, /consumePendingManualBellPrompt/);
  assert.match(hostSrc, /consumePendingManualBellPrompt/);

  // 3) Auto-clear class_bell Live Activity when recording/podium starts
  assert.match(bridgeSwift, /old\.attributes\.activityKind == "class_bell"/);

  // 4) Nonce on deep links for repeatable Lock Screen marking & auto-start
  assert.match(layoutSrc, /nonce: String\(Date\.now\(\)\)/);
  assert.match(classroomSrc, /params\.nonce/);
  assert.match(classroomSrc, /resolveNextClassForWidgets/);

  // 5) Pinned podium card preserved on screen exit
  assert.match(podiumSrc, /pinnedToLockRef\.current \|\| timerRunningRef\.current/);

  // 6) Independent bell alerts + effective weekly timetable with temp overrides + self-check card
  assert.match(notifSrc, /effectiveEnabled && params\.localAlertsEnabled/);
  assert.match(homeSrc, /effectiveWeekTimetable/);
  assert.match(homeSrc, /snapshotDateIso: getTodayIso\(\)/);
  assert.match(sheetSrc, /真机响铃状态自检/);
  assert.match(sheetSrc, /Linking\.openSettings/);
});
