import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('M124 (P1): inferClassRole never demotes unlinked teachers to subject_only', async () => {
  const { inferClassRole } = await import(
    path.join(ROOT, 'mobile/src/utils/classRoleRules.ts')
  );
  const unlinkedRes = inferClassRole({
    linked: false,
    isSubjectTeacher: false,
    className: '八年级3班',
    timetable: [{ class_name: '八年级3班', subject: '数学' }],
  });
  assert.equal(unlinkedRes.role, 'homeroom_subject');
  assert.equal(unlinkedRes.subjectLabel, '数学');

  const supervisionRes = inferClassRole({
    linked: false,
    isSubjectTeacher: false,
    className: '八年级3班',
    timetable: [{ class_name: '八年级3班', subject: '晚修看班' }],
  });
  assert.equal(supervisionRes.role, 'supervision_only');
});

test('M124 (P1): connector-sync normalizes Zhixue snapshots & WSLH homeroom payloads cleanly with zero duplicates', async () => {
  const sync = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/connector-sync.ts')
  );

  const zxEntries = sync.normalizeZhixueSnapshotToStudentUpdates({
    snapshot_key: 'cls-3::math::2026-12',
    class_name: '八年级3班',
    subject_name: '数学',
    month: '2026-12',
    synced_at: '2026-12-18T01:00:00Z',
    students_json: [
      { student_name: '张小明', avg_score_rate: 84.56, weak_points: ['一次函数图像'] },
      { student_name: '张小明', avg_score_rate: 84.56 }, // duplicate ignored
      { student_name: '李华', score_rate: 92 },
    ],
    weak_points_json: [{ title: '一次函数图像' }],
  });
  assert.equal(zxEntries.length, 2);
  assert.equal(zxEntries[0].scoreRate, 84.6);
  assert.match(zxEntries[0].eventId, /^evt-zx-/);

  const wslhEvents = sync.normalizeWslhPayloadToUnifiedEvents(
    {
      class_name: '八年级3班',
      date_iso: '2026-12-18',
      absences: [{ student_name: '王强', status: '病假', note: '发烧' }],
      risks: [{ student_name: '赵敏', title: '连续两次未交作业', level: 'high' }],
      behaviors: [{ student_name: '李华', delta: 2, reason: '主动帮同学讲题' }],
    },
    '2026-12-18',
  );
  assert.equal(wslhEvents.length, 3);
  assert.ok(wslhEvents.every((e) => e.kind === 'interaction'));
  assert.equal(wslhEvents[0].source.connector, 'wslh');
  assert.match(wslhEvents[2].summary, /\+2分/);
});

test('M124 (P1): native homeroom ledger records attendance & risks cleanly, internal memory filter hides internal keys', async () => {
  const sync = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/connector-sync.ts')
  );
  const memGov = await import(
    path.join(ROOT, 'supabase/functions/edupi-mobile-chat/agent-memory-governance.ts')
  );

  let savedLedger = null;
  const upsertedEvents = [];
  const db = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        async maybeSingle() {
          return { data: savedLedger ? { memory: { ledger: savedLedger } } : null, error: null };
        },
        async upsert(row) {
          if (table === 'memories') savedLedger = row.memory.ledger;
          if (table === 'student_events') upsertedEvents.push(row);
          return { data: row, error: null };
        },
      };
    },
  };

  const afterAtt = await sync.recordNativeHomeroomEntry({
    adminDb: db,
    workspaceId: 'ws-1',
    op: 'submit_attendance',
    dateIso: '2026-12-18',
    className: '八年级3班',
    absentNames: ['王强'],
    lateNames: [],
  });
  assert.ok(afterAtt.attendance_by_date['2026-12-18']);
  assert.equal(upsertedEvents.length, 1);
  assert.equal(upsertedEvents[0].kind, 'interaction');

  const afterRisk = await sync.recordNativeHomeroomEntry({
    adminDb: db,
    workspaceId: 'ws-1',
    op: 'create_risk',
    dateIso: '2026-12-18',
    studentName: '赵敏',
    title: '作业连续缺交',
  });
  assert.equal(afterRisk.risks.length, 1);
  assert.equal(afterRisk.risks[0].status, 'open');

  assert.equal(
    memGov.isUserVisibleMemoryRow({
      memory_id: sync.NATIVE_HOMEROOM_LEDGER_MEMORY_ID,
      memory: { kind: 'edupi_native_homeroom_ledger' },
    }),
    false,
  );
  assert.equal(
    memGov.isUserVisibleMemoryRow({
      memory_id: sync.CONNECTOR_SYNC_SUMMARY_MEMORY_ID,
      memory: { kind: 'connector_sync_summary' },
    }),
    false,
  );
});

test('M124 (P1): UI demotes Zhixue & WSLH to optional helpers and preserves all classes', () => {
  const unifiedSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/state/unifiedStudents.ts'),
    'utf8',
  );
  assert.match(unifiedSrc, /extraEduPiRows/);
  assert.match(unifiedSrc, /isWslhPrimary:\s*false/);

  const homeroomSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/homeroom.tsx'),
    'utf8',
  );
  assert.doesNotMatch(homeroomSrc, /连接万事留痕，解锁全套原生班务台/);
  assert.match(homeroomSrc, /万事留痕数据副手/);
  assert.match(homeroomSrc, /recordNativeHomeroomEntryApi/);

  const workbenchSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/workbench.tsx'),
    'utf8',
  );
  assert.doesNotMatch(workbenchSrc, /title="连接智学网同步学情"/);
  assert.match(workbenchSrc, /可选外部数据副手/);

  const indexSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'),
    'utf8',
  );
  assert.doesNotMatch(indexSrc, /label:\s*'智学网'/);

  const studentSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/student/[id].tsx'),
    'utf8',
  );
  assert.doesNotMatch(studentSrc, /'智学网学情'/);
  assert.match(studentSrc, /'学情与测验'/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 111);
});
