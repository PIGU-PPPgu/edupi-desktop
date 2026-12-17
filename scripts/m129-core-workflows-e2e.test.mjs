import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('M129-1: Workflow A — persistent multi-query basket, full stems, deterministic headless compose & PDF/Word print', () => {
  const qbSrc = readText('mobile/src/app/question-bank.tsx');
  assert.match(qbSrc, /basketById/);
  assert.match(qbSrc, /export function buildSelectedQuestionsMarkdown/);
  assert.match(qbSrc, /jobKind:\s*'compose_paper'/);
  assert.match(qbSrc, /<HeadlessJobsBanner/);
  assert.doesNotMatch(qbSrc, /q\.stem\.slice\(0,\s*750\)/);

  const fileCardSrc = readText('mobile/src/components/ChatFileCard.tsx');
  assert.match(fileCardSrc, /const isPrintableDoc = isPdf \|\| isWord/);
  assert.match(fileCardSrc, /\{isPrintableDoc \?/);
});

test('M129-2: Workflow B — QuickSnapSheet removes 20-student cap, adds search, Compatible HEIC, multi-image & headless variant', () => {
  const snapSrc = readText('mobile/src/components/QuickSnapSheet.tsx');
  assert.doesNotMatch(snapSrc, /students\.slice\(0,\s*20\)/);
  assert.match(snapSrc, /studentSearch/);
  assert.match(snapSrc, /UIImagePickerPreferredAssetRepresentationMode\.Compatible/);
  assert.match(snapSrc, /extraImageUris/);
  assert.match(snapSrc, /triggerHeadlessJob/);
});

test('M129-3: Workflow C — recording autoStart, 1-tap AI signal write-back to student archive & 20m stale processing reaper', () => {
  const homeroomSrc = readText('mobile/src/app/(tabs)/homeroom.tsx');
  assert.match(homeroomSrc, /pathname:\s*'\/classroom-live'[\s\S]{0,80}autoStart:\s*'1'/);
  const schedSrc = readText('mobile/src/app/schedule.tsx');
  assert.match(schedSrc, /pathname:\s*'\/classroom-live'[\s\S]{0,260}autoStart:\s*'1'/);

  const liveSrc = readText('mobile/src/app/classroom-live.tsx');
  assert.match(liveSrc, /useCreateStudentEventMutation/);
  assert.match(liveSrc, /写入学生档案/);

  const indexSrc = readText('supabase/functions/edupi-mobile-chat/index.ts');
  assert.match(indexSrc, /staleThresholdMs = Date\.now\(\) - 20 \* 60_000/);
  assert.match(indexSrc, /云端转写处理超时，原声已安全保留/);
});

test('M129-4: Workflow D — student dossier shows trajectory without WSLH, actionable risks/followups, CorrectionLedger & Build 116 metadata', () => {
  const stuSrc = readText('mobile/src/app/student/[id].tsx');
  assert.doesNotMatch(stuSrc, /\{hasWslh && trajectory\.length > 0 \?/);
  assert.match(stuSrc, /\{trajectory\.length > 0 \?/);
  assert.match(stuSrc, /CorrectionLedgerSheet/);
  assert.match(stuSrc, /查看待订正错题本与考前专练/);
  assert.match(stuSrc, /已打开观察记录，可登记「\$\{risk\.title\}」最新跟进进展/);

  const appJson = JSON.parse(readText('mobile/app.json'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 116);
  const rnSrc = readText('mobile/src/utils/releaseNotes.ts');
  assert.match(rnSrc, /build_number:\s*116/);
  assert.match(rnSrc, /四大高频教学链路端到端全线贯通/);
  const logSrc = readText('docs/plans/2026-11-22-mobile-rebuild.md');
  assert.match(logSrc, /### M129（第三阶段 · P6 收官）/);
});
