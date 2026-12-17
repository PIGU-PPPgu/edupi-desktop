import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M125-1: event-bus pure mappers enforce strict l5_signal_inbox & artifacts SQL schemas', async () => {
  const src = readText('supabase/functions/edupi-mobile-chat/event-bus.ts');
  assert.match(src, /export function mapPostIngestEventToL5Signal/);
  assert.match(src, /export function buildClassroomReviewArtifactRow/);
  assert.match(src, /export function normalizeHeadlessJobRequest/);
  assert.match(src, /export function resolveHeadlessOutputFormat/);
  assert.match(src, /export function mapHeadlessRunToJobView/);

  // Verify strict CHECK-valid source_kind enum only
  const validKinds = ['dingtalk', 'timetable', 'zhixue', 'desktop_folder', 'manual_clip'];
  for (const k of validKinds) {
    assert.ok(src.includes(`"${k}"`), `expected valid source_kind ${k}`);
  }
  // Verify fixed classroom review artifact uses real `edupi.artifacts` columns, NOT broken columns
  assert.match(src, /relative_path:\s*`artifacts\/\$\{artifactId\}\.md`/);
  assert.match(src, /origin:\s*"preparation"/);
  assert.match(src, /access:\s*"editable"/);
  assert.match(src, /external_send:\s*false/);
  assert.doesNotMatch(src, /artifact_kind\s*:/);
  assert.doesNotMatch(src, /content_text\s*:/);
  assert.doesNotMatch(src, /meta_json\s*:\s*\{\s*kind:\s*"classroom_recording_review"/);
});

test('M125-2: cloud endpoints wire event-bus across all ingest paths, fix classroom_job_notify, and expose headless jobs', () => {
  const indexSrc = readText('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /from "\.\/event-bus\.ts"/);
  assert.match(indexSrc, /if \(mode === "headless_jobs_list"\)/);
  assert.match(indexSrc, /params\.get\("limit"\)/);
  assert.match(indexSrc, /if \(action === "headless_job_create"\)/);
  assert.match(indexSrc, /buildClassroomReviewArtifactRow\(/);
  assert.doesNotMatch(indexSrc, /artifact_kind:\s*"lesson_review"/);
  assert.match(indexSrc, /eventKind:\s*"classroom_recording_reviewed"/);
  assert.match(indexSrc, /eventKind:\s*"homework_photo_graded"/);
  assert.match(indexSrc, /eventKind:\s*"score_sheet_committed"/);
  assert.match(indexSrc, /eventKind:\s*"notice_collection_created"/);

  const l4Src = readText('supabase/functions/edupi-mobile-chat/l4-engine.ts');
  assert.match(l4Src, /runSilentL4BackgroundDrafting/);
  assert.match(l4Src, /params\.generateDrafts !== false/);

  const zxSrc = readText('supabase/functions/edupi-mobile-chat/routes-zhixue-qb.ts');
  assert.match(zxSrc, /dispatchPostIngestEvent/);
  assert.match(zxSrc, /eventKind:\s*"zhixue_synced"/);

  const recSrc = readText('supabase/functions/edupi-mobile-chat/routes-classroom-recordings.ts');
  assert.match(recSrc, /dispatchPostIngestEvent/);
  assert.match(recSrc, /eventKind:\s*"classroom_recording_reviewed"/);

  const matSrc = readText('supabase/functions/edupi-materials/index.ts');
  assert.match(matSrc, /l5_signal_inbox/);
  assert.match(matSrc, /material_uploaded/);

  const evtSrc = readText('supabase/functions/edupi-student-events/index.ts');
  assert.match(evtSrc, /l5_signal_inbox/);
  assert.match(evtSrc, /student_event_recorded/);
});

test('M125-3: mobile headless job client, live banner, and elimination of fake-chat redirects', () => {
  const clientSrc = readText('mobile/src/api/headlessJobs.ts');
  assert.match(clientSrc, /action:\s*'headless_job_create'/);
  assert.match(clientSrc, /mode=headless_jobs_list/);
  assert.match(clientSrc, /export async function triggerHeadlessJob/);
  assert.match(clientSrc, /export function useHeadlessJobs/);

  const bannerSrc = readText('mobile/src/components/HeadlessJobsBanner.tsx');
  assert.match(bannerSrc, /previewLocalFile/);
  assert.match(bannerSrc, /Print\.printAsync/);
  assert.match(bannerSrc, /Sharing\.shareAsync/);

  // Upgraded components use triggerHeadlessJob directly instead of forced /chat redirects
  const upgradedFiles = [
    'mobile/src/components/PreClassOnStageCard.tsx',
    'mobile/src/components/RecordingHomeworkSyncCard.tsx',
    'mobile/src/components/CorrectionLedgerSheet.tsx',
    'mobile/src/components/ScoreSheetIntakeSheet.tsx',
    'mobile/src/components/ClassGraphSheet.tsx',
    'mobile/src/app/student/[id].tsx',
    'mobile/src/app/homework-action.tsx',
  ];
  for (const rel of upgradedFiles) {
    const src = readText(rel);
    assert.match(src, /triggerHeadlessJob/, `${rel} should invoke triggerHeadlessJob`);
  }

  // GlobalSearch & Schedule route question search directly to /question-bank
  const searchSrc = readText('mobile/src/components/GlobalSearchSheet.tsx');
  assert.match(searchSrc, /pathname:\s*'\/question-bank'/);
  const schedSrc = readText('mobile/src/app/schedule.tsx');
  assert.match(schedSrc, /pathname:\s*'\/question-bank'/);
  const qbSrc = readText('mobile/src/app/question-bank.tsx');
  assert.match(qbSrc, /useLocalSearchParams/);

  // Banner mounted on key screens
  for (const rel of [
    'mobile/src/app/(tabs)/index.tsx',
    'mobile/src/app/(tabs)/tasks.tsx',
    'mobile/src/app/classroom-live.tsx',
    'mobile/src/app/homework-action.tsx',
    'mobile/src/app/student/[id].tsx',
  ]) {
    assert.match(readText(rel), /<HeadlessJobsBanner/, `${rel} should mount HeadlessJobsBanner`);
  }
});

test('M125-4: Build 112 release metadata & rebuild log are updated cleanly', () => {
  const appJson = JSON.parse(readText('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 112);
  const rnSrc = readText('mobile/src/utils/releaseNotes.ts');
  assert.match(rnSrc, /build_number:\s*112/);
  assert.match(rnSrc, /无感事件总线/);
  const logSrc = readText('docs/plans/2026-11-22-mobile-rebuild.md');
  assert.match(logSrc, /### M125（第一阶段 · P2）/);
});
