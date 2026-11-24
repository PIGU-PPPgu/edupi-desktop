#!/usr/bin/env node
/**
 * Strict Wire-Contract Parity Test Suite for EduPi × 万事留痕 (Headteacher-helper)
 *
 * Boots a local HTTP server enforcing the exact validation rules from
 * Headteacher-helper/cloud/desktopWeb/{app.js,mobileRecordingStore.js,mobileNoticeStore.js}
 * and cloud/apiCore/index.js, then exercises:
 *   1. Every endpoint in mobile/src/api/wslh/client.ts
 *   2. All 12 tools in supabase/functions/edupi-mobile-chat/wslh.ts
 *
 * Run with Node 24+:
 *   node mobile/scripts/wslh-contract-test.mjs
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

const BASE64_STRICT_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const APNS_HEX_RE = /^(?:[a-f0-9]{2}){32,100}$/i;
const NOTICE_ID_RE = /^mnt_[a-f0-9]{32}$/;

const RECORDING_ALLOWED_KEYS = {
  upload: ['requestId', 'title', 'category', 'tags', 'recordedAt', 'participants', 'studentIds', 'file'],
  list: ['search', 'category', 'studentId', 'cursor'],
  parse: ['id', 'version', 'consentProvider'],
  status: ['id'],
  delete: ['id', 'version'],
  url: ['id'],
};

const REAL_BEHAVIOR_KEYS = new Set([
  'class_participation',
  'learning_progress',
  'homework_complete',
  'homework_missing',
  'peer_help',
  'duty',
  'civility',
  'class_discipline',
  'late_leave',
  'absence',
  'phone_violation',
  'other',
]);

// Minimal valid 1x1 JPEG and 1x1 PNG buffers (magic bytes match desktopWeb/app.js decodeUpload)
const JPEG_MAGIC_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64');
const PNG_MAGIC_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString('base64');
const M4A_DUMMY_B64 = Buffer.from('00000018667479704d344120000000004d3441206d703432', 'hex').toString('base64');

function assertAllowedKeys(obj, allowed, label) {
  assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj), `${label}: body must be an object`);
  const extra = Object.keys(obj).filter((k) => !allowed.includes(k));
  if (extra.length > 0) {
    const err = new Error(`${label}: forbidden keys [${extra.join(', ')}]`);
    err.statusCode = 400;
    err.code = 'RECORDING_INVALID';
    throw err;
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const VALID_TOKEN = 'wslh_sess_initial_token_abc123456';
const ROTATED_TOKEN = 'wslh_sess_rotated_token_xyz987654';
const REFRESHED_TOKEN = 'wslh_sess_refreshed_token_qwe456789';
const CLASS_A = 'cls_703';
const CLASS_B = 'cls_704';
const NOTICE_ID = 'mnt_0123456789abcdef0123456789abcdef';

const state = {
  enableContextBriefAggregator: false,
  mutationCallsDuringProposal: 0,
  trackingProposalWrites: false,
  validTokens: new Set([VALID_TOKEN]),
  activeClassId: CLASS_A,
  registeredPushTokens: new Map(),
  requestsSeen: [],
};

const WRITE_ACTIONS = new Set([
  'attendance.submit',
  'behavior.create',
  'behavior.void',
  'moments.add',
  'moments.addDiscipline',
  'moments.addHygiene',
  'moment.delete',
  'homework.create',
  'homework.submit',
  'homework.behavior.apply',
  'risk.create',
  'risk.addRecord',
  'risk.updateStatus',
  'followup.create',
  'followup.update',
  'task.create',
  'task.updateStatus',
  'task.batchUpdate',
  'task.urge',
  'schedule.addItem',
  'schedule.deleteItem',
  'praise.create',
  'praise.void',
  'duty.markComplete',
  'duty.adjust',
  'students.swapSeat',
  'pe.submit',
  'behavior.shop.teacher.updateOrder',
  'behavior.shop.teacher.saveProduct',
  'behavior.scan.adjust',
]);

function handleApiCore(action, data, res) {
  if (state.trackingProposalWrites && WRITE_ACTIONS.has(action)) {
    state.mutationCallsDuringProposal += 1;
  }

  // Strict check: nested `params` object must never be sent!
  if ('params' in data && typeof data.params === 'object' && data.params !== null) {
    return sendJson(res, 400, {
      ok: false,
      code: 'INVALID_WIRE_FORMAT',
      message: `apiCore ${action} received nested params instead of flat fields`,
    });
  }

  switch (action) {
    case 'profile.class.select': {
      assert.equal(typeof data.targetClassId, 'string');
      state.activeClassId = data.targetClassId;
      state.validTokens.add(ROTATED_TOKEN);
      return sendJson(res, 200, {
        ok: true,
        sessionToken: ROTATED_TOKEN,
        sessionExpiresAt: Date.now() + 7 * 86_400_000,
        data: {
          selected: true,
          classId: data.targetClassId,
          className: data.targetClassId === CLASS_B ? '704班' : '703班',
          classCode: 'C704',
        },
      });
    }

    case 'edupi.context.brief': {
      if (!state.enableContextBriefAggregator) {
        return sendJson(res, 400, { ok: false, code: 'UNKNOWN_ACTION', message: 'Unknown action' });
      }
      return sendJson(res, 200, {
        ok: true,
        data: {
          classId: state.activeClassId,
          absentToday: 1,
          openFollowups: 2,
          activeRisks: 1,
          studentCount: 2,
        },
      });
    }

    case 'dashboard.get':
      return sendJson(res, 200, {
        ok: true,
        data: {
          unconfirmedNotices: 3,
          unsubmittedCollections: 2,
          absentToday: 1,
          openFollowups: 2,
          greeting: '上午好',
        },
      });

    case 'students.list':
      return sendJson(res, 200, {
        ok: true,
        data: [
          { _id: 'stu_1', name: '张明', no: 1, seatNo: 3, tags: ['班长'] },
          { _id: 'stu_2', name: '李华', no: 2, seatNo: 8, tags: ['数学课代表'] },
        ],
      });

    case 'students.profile':
      assert.equal(data.studentId, 'stu_1');
      // Exact flat response shape from Headteacher-helper/cloud/apiCore/index.js:21389-21423
      return sendJson(res, 200, {
        ok: true,
        data: {
          student: { _id: 'stu_1', name: '张明', no: 1, tags: ['班长'] },
          organizationArchive: null,
          risks: [{ id: 'risk_1', studentId: 'stu_1', studentName: '张明', level: 'important', type: '情绪', status: 'active', title: '考前焦虑', reason: '模考后情绪低落' }],
          followups: [{ _id: 'fup_1', studentId: 'stu_1', studentName: '张明', reason: '联系家长复盘期中', status: 'open', priority: 'high', logs: [] }],
          careRecords: [],
          taskRecords: [{ taskId: 'task_1', studentId: 'stu_1', status: 'pending' }],
          moments: [{ _id: 'mom_1', tag: '表扬亮点', studentId: 'stu_1', studentName: '张明', content: '主动帮同学整理笔记', images: [], createdAt: '2026-11-24' }],
          behaviorRecords: [
            {
              _id: 'beh_doc_1',
              recordId: 'beh_1',
              studentIds: ['stu_1'],
              studentSnapshots: [{ studentId: 'stu_1', name: '张明', no: 1 }],
              behaviorKey: 'class_participation',
              behaviorLabel: '课堂参与',
              points: 2,
              fact: '积极回答几何证明题',
              occurredAt: '2026-11-24',
              status: 'active',
              version: 1,
            },
          ],
          attendanceRecords: [{ date: '2026-11-23', slot: 'am', status: 'late', remark: '早高峰堵车' }],
          peAttendanceRecords: [],
          peAttendanceSummary: { totalSessions: 10, validCount: 9, rate: 0.9, present: 9, menstrual: 0, leave: 1, absent: 0 },
          summary: {
            riskCount: 1,
            activeRisks: 1,
            followupCount: 1,
            openFollowups: 1,
            careCount: 0,
            openCareCount: 0,
            taskTotal: 1,
            taskPending: 1,
            attendanceIssues: 1,
            momentCount: 1,
            behaviorPoints: 5,
            behaviorRecordCount: 3,
            positiveBehaviorCount: 3,
            negativeBehaviorCount: 0,
          },
        },
      });

    case 'students.securePhone':
      assert.equal(data.studentId, 'stu_1');
      return sendJson(res, 200, {
        ok: true,
        data: { parentName: '张爸爸', parentPhone: '13800138000' },
      });

    case 'attendance.get':
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(data.date));
      assert.ok(data.slot === 'am' || data.slot === 'pm');
      // Exact apiCore shape: _id + submitted
      return sendJson(res, 200, {
        ok: true,
        data: [
          { _id: 'stu_1', name: '张明', no: 1, status: 'present', remark: '', submitted: true, attendanceRecordId: 'att_1' },
          { _id: 'stu_2', name: '李华', no: 2, status: 'late', remark: '迟到5分钟', submitted: true, attendanceRecordId: 'att_1' },
        ],
      });

    case 'attendance.submit': {
      assert.ok(data.statusMap && typeof data.statusMap === 'object');
      const allPresent = Object.values(data.statusMap).every((s) => s === 'present');
      const hasAnyRemark =
        data.remarkMap &&
        Object.values(data.remarkMap).some((v) => typeof v === 'string' && v.trim().length > 0);
      // Simulate real Headteacher-helper upsertDailyAttendanceRecord quirk on fresh day 2026-11-25
      if (data.date === '2026-11-25' && allPresent && !hasAnyRemark) {
        return sendJson(res, 200, {
          ok: true,
          data: { success: true, changed: false, createdNew: false, recordId: '' },
        });
      }
      return sendJson(res, 200, {
        ok: true,
        data: { success: true, changed: true, createdNew: true, recordId: 'att_real_1' },
      });
    }

    case 'behavior.rules':
      return sendJson(res, 200, {
        ok: true,
        data: [
          { key: 'class_participation', label: '课堂参与', direction: 'positive', defaultPoints: 1, isBuiltin: true },
          { key: 'homework_missing', label: '作业未交', direction: 'negative', defaultPoints: -1, isBuiltin: true },
        ],
      });

    case 'behavior.list':
      return sendJson(res, 200, {
        ok: true,
        data: [
          {
            _id: 'beh_doc_1',
            recordId: 'beh_1',
            studentIds: ['stu_1'],
            studentSnapshots: [{ studentId: 'stu_1', name: '张明', no: 1 }],
            behaviorKey: 'class_participation',
            behaviorLabel: '课堂参与',
            points: 2,
            fact: '黑板板演清晰',
            occurredAt: '2026-11-24',
            status: 'active',
            version: 1,
          },
        ],
      });

    case 'behavior.summary':
      return sendJson(res, 200, {
        ok: true,
        data: {
          totalPoints: 5,
          positivePoints: 6,
          negativePoints: -1,
          recordCount: 3,
          studentStats: [
            { studentId: 'stu_1', studentName: '张明', studentNo: 1, points: 5, positivePoints: 5, negativePoints: 0, recordCount: 2 },
            { studentId: 'stu_2', studentName: '李华', studentNo: 2, points: 0, positivePoints: 1, negativePoints: -1, recordCount: 1 },
          ],
        },
      });

    case 'behavior.create': {
      if (!Number.isInteger(data.points) || data.points === 0 || data.points < -20 || data.points > 20) {
        return sendJson(res, 400, { ok: false, code: 'INVALID_POINTS', message: 'points must be non-zero in [-20, 20]' });
      }
      assert.ok(Array.isArray(data.studentIds) && data.studentIds.length > 0);
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(data.occurredAt));
      assert.ok(typeof data.requestToken === 'string' && data.requestToken.length >= 4);
      return sendJson(res, 200, {
        ok: true,
        data: {
          _id: 'beh_doc_2',
          recordId: 'beh_2',
          studentIds: data.studentIds,
          studentSnapshots: [{ studentId: 'stu_1', name: '张明', no: 1 }],
          behaviorKey: data.behaviorKey,
          behaviorLabel: data.behaviorLabel,
          points: data.points,
          fact: data.fact || '',
          occurredAt: data.occurredAt,
          status: 'active',
          version: 1,
        },
      });
    }

    case 'behavior.void':
      assert.equal(typeof data.recordId, 'string');
      assert.equal(typeof data.reason, 'string');
      return sendJson(res, 200, { ok: true, data: { _id: 'beh_doc_1', recordId: data.recordId, status: 'voided', version: 2 } });

    case 'moments.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'mom_1', tag: '工作记录', studentName: '张明', content: '早读表现出色', images: [], createdAt: '2026-11-24' }],
      });

    case 'moments.add':
      assert.equal(typeof data.content, 'string');
      assert.equal(typeof data.requestToken, 'string');
      return sendJson(res, 200, { ok: true, data: { success: true, momentId: 'mom_2' } });

    case 'moment.delete':
      assert.equal(typeof data.momentId, 'string');
      return sendJson(res, 200, { ok: true, data: { deleted: true } });

    case 'homework.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'hw_1', classId: state.activeClassId, title: '整式加减练习', subject: '数学', date: '2026-11-24', statusMap: { stu_1: 'submitted' }, totalCount: 2 }],
      });

    case 'homework.create':
      return sendJson(res, 200, {
        ok: true,
        data: { recordId: 'hw_2', record: { _id: 'hw_2', classId: state.activeClassId, title: data.title, subject: data.subject || '', date: data.date, statusMap: {}, version: 1 } },
      });

    case 'homework.detail':
      return sendJson(res, 200, {
        ok: true,
        data: {
          record: { _id: data.recordId, classId: state.activeClassId, title: '整式加减练习', subject: '数学', date: '2026-11-24', statusMap: { stu_1: 'submitted' }, version: 1 },
          details: [{ _id: 'stu_1', name: '张明', no: 1, status: 'submitted' }],
        },
      });

    case 'homework.submit':
      return sendJson(res, 200, { ok: true, data: { success: true, version: 2 } });

    case 'homework.behavior.preview':
      return sendJson(res, 200, {
        ok: true,
        data: { version: 2, signature: 'sig_abc', groups: [{ key: 'excellent', label: '优秀', points: 1, studentCount: 1 }], studentCount: 1, includeDefault: false, defaultCount: 0, hasApplied: false, needsSync: true },
      });

    case 'homework.behavior.apply':
      return sendJson(res, 200, { ok: true, data: { studentCount: 1, applied: true, version: 3 } });

    case 'risk.stats':
      return sendJson(res, 200, { ok: true, data: { urgent: 0, important: 1, observation: 0 } });

    case 'risk.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ id: 'risk_1', studentId: 'stu_1', studentName: '张明', level: 'important', type: '情绪', status: 'active', title: '考前焦虑', reason: '模考后情绪低落' }],
      });

    case 'risk.detail':
      return sendJson(res, 200, {
        ok: true,
        data: { id: data.riskId, studentId: 'stu_1', studentName: '张明', level: 'important', type: '情绪', status: 'active', title: '考前焦虑', reason: '模考后情绪低落', records: [] },
      });

    case 'risk.create':
      return sendJson(res, 200, { ok: true, data: { id: 'risk_2', ...data, status: 'active' } });

    case 'risk.addRecord':
      assert.equal(typeof data.riskId, 'string');
      assert.equal(typeof data.recordAction, 'string');
      return sendJson(res, 200, { ok: true, data: { saved: true } });

    case 'risk.updateStatus':
      return sendJson(res, 200, { ok: true, data: { updated: true } });

    case 'followup.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'fup_1', studentId: 'stu_1', studentName: '张明', reason: '联系家长', status: 'open', priority: 'high', logs: [] }],
      });

    case 'followup.create':
      return sendJson(res, 200, { ok: true, data: { id: 'fup_2', studentName: data.studentName } });

    case 'followup.update':
      return sendJson(res, 200, { ok: true, data: { success: true } });

    case 'task.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'task_1', type: 'notice', title: '秋游安全须知', desc: '请家长确认', completedCount: 1, totalCount: 2, status: 'active' }],
      });

    case 'task.create':
      return sendJson(res, 200, { ok: true, data: { taskId: 'task_2' } });

    case 'task.detail':
      // Exact apiCore shape: student id is `_id`
      return sendJson(res, 200, {
        ok: true,
        data: {
          task: { _id: data.taskId, type: 'notice', title: '秋游安全须知', desc: '请家长确认', completedCount: 1, totalCount: 2, status: 'active' },
          details: [
            { _id: 'stu_1', name: '张明', no: 1, status: 'confirmed', remindCount: 0 },
            { _id: 'stu_2', name: '李华', no: 2, status: 'pending', remindCount: 1 },
          ],
        },
      });

    case 'task.updateStatus':
      return sendJson(res, 200, { ok: true, data: { success: true } });

    case 'task.batchUpdate':
      return sendJson(res, 200, { ok: true, data: { success: true, count: data.studentIds.length } });

    case 'task.urge':
      return sendJson(res, 200, { ok: true, data: { urged: true } });

    case 'schedule.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ id: 'sch_1', month: data.month, type: 'meeting', title: '主题班会', date: '2026-11-25', description: '诚信教育', done: false }],
      });

    case 'schedule.addItem': {
      const item = data.item || {};
      // Exact apiCore schedule.addItem contract: type, month, title, date, description
      assert.equal(typeof item.title, 'string');
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(item.date));
      assert.equal(typeof item.type, 'string', 'schedule.addItem must send item.type');
      assert.equal(typeof item.month, 'number', 'schedule.addItem must send item.month');
      assert.equal(typeof item.description, 'string', 'schedule.addItem must send item.description');
      assert.equal('category' in item, false, 'schedule.addItem must not rely on category');
      assert.equal('notes' in item, false, 'schedule.addItem must not rely on notes');
      return sendJson(res, 200, {
        ok: true,
        data: { id: 'sch_2', ...item, done: false },
      });
    }

    case 'schedule.deleteItem':
      return sendJson(res, 200, { ok: true, data: { success: true } });

    // === Build 10 Tier 1 Native Modules + L4 Proactive ===
    case 'seating.context':
      return sendJson(res, 200, {
        ok: true,
        data: {
          students: [
            { _id: 'stu_1', name: '张明', no: 1, seatNo: 1 },
            { _id: 'stu_2', name: '李华', no: 2, seatNo: 2 },
          ],
          plans: [{ _id: 'plan_1', title: '11月座位方案', layout: { rows: 6, cols: 6 }, status: 'applied' }],
        },
      });

    case 'students.seating':
      return sendJson(res, 200, {
        ok: true,
        data: [
          { _id: 'stu_1', name: '张明', no: 1, seatNo: 1 },
          { _id: 'stu_2', name: '李华', no: 2, seatNo: 2 },
        ],
      });

    case 'students.swapSeat':
      assert.equal(typeof data.studentIdA, 'string');
      assert.equal(typeof data.studentIdB, 'string');
      assert.notEqual(data.studentIdA, data.studentIdB);
      return sendJson(res, 200, {
        ok: true,
        data: { success: true, seatA: 2, seatB: 1, nameA: '张明', nameB: '李华' },
      });

    case 'duty.getToday':
      return sendJson(res, 200, {
        ok: true,
        data: {
          configured: true,
          date: '2026-11-24',
          dutyMode: 'group',
          todayGroup: { id: 'grp_1', name: '第一组', leaderName: '张明', members: [{ studentId: 'stu_1', name: '张明', no: 1 }] },
          todayLog: null,
        },
      });

    case 'duty.schedule':
      return sendJson(res, 200, {
        ok: true,
        data: {
          configured: true,
          weeks: data.weeks || 2,
          schedule: [{ date: '2026-11-24', weekday: '周二', groupName: '第一组', completed: false }],
        },
      });

    case 'duty.markComplete':
      assert.ok(data.result === undefined || data.result === 'qualified' || data.result === 'rework');
      return sendJson(res, 200, { ok: true, data: { success: true, result: data.result || 'qualified', reworkCount: 0 } });

    case 'duty.adjust':
      assert.equal(typeof data.originalStudentId, 'string');
      assert.equal(typeof data.substituteStudentId, 'string');
      return sendJson(res, 200, { ok: true, data: { success: true } });

    case 'duty.history':
      return sendJson(res, 200, { ok: true, data: [{ date: '2026-11-23', result: 'qualified' }] });

    case 'pe.list':
      return sendJson(res, 200, {
        ok: true,
        data: data.date
          ? [{ _id: 'stu_1', studentId: 'stu_1', status: 'present' }]
          : { students: 2, sessions: [{ date: '2026-11-24', sessionLabel: '上午体育课', total: 2, count: 2, presentCount: 2 }] },
      });

    case 'pe.submit':
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(data.date));
      assert.ok(data.statusMap && typeof data.statusMap === 'object');
      return sendJson(res, 200, { ok: true, data: { success: true, submitted: Object.keys(data.statusMap).length, warnings: [] } });

    case 'pe.semesterStat':
      return sendJson(res, 200, {
        ok: true,
        data: {
          threshold: 0.75,
          totalSessions: 12,
          classRate: 0.94,
          warningCount: 0,
          students: [{ studentId: 'stu_1', studentName: '张明', validCount: 12, totalSessions: 12, rate: 1 }],
        },
      });

    case 'praise.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'prs_1', recordId: 'prs_1', studentIds: ['stu_1'], studentNames: ['张明'], category: 'learning_progress', fact: '数学小测满分', occurredAt: '2026-11-24', status: 'active', version: 1 }],
      });

    case 'praise.create':
      assert.ok(Array.isArray(data.studentIds) && data.studentIds.length > 0);
      assert.ok(['learning_progress', 'responsibility', 'peer_help', 'labor', 'sports', 'arts', 'class_contribution'].includes(data.category));
      assert.equal(typeof data.requestToken, 'string');
      return sendJson(res, 200, {
        ok: true,
        data: { _id: 'prs_2', recordId: 'prs_2', studentIds: data.studentIds, category: data.category, fact: data.fact, occurredAt: data.occurredAt, status: 'active', version: 1 },
      });

    case 'praise.stats':
      return sendJson(res, 200, { ok: true, data: { totalCount: 5, studentCount: 2, topStudents: [{ studentId: 'stu_1', studentName: '张明', count: 3 }] } });

    case 'praise.void':
      assert.equal(typeof data.recordId, 'string');
      return sendJson(res, 200, { ok: true, data: { _id: data.recordId, status: 'voided', version: 2 } });

    case 'gradeAnalysis.listImports':
      return sendJson(res, 200, {
        ok: true,
        data: {
          items: [
            {
              _id: 'grd_1',
              title: '期中统考',
              examDate: '2026-11-18',
              subjects: ['语文', '数学'],
              studentCount: 2,
              averageTotal: 182.5,
              maxTotal: 194,
              rows: [
                { studentId: 'stu_1', studentName: '张明', total: 194, rank: 1, scores: { 语文: 95, 数学: 99 } },
                { studentId: 'stu_2', studentName: '李华', total: 171, rank: 2, scores: { 语文: 86, 数学: 85 } },
              ],
            },
          ],
          nextCursor: null,
        },
      });

    case 'behavior.shop.teacher.overview':
      assert.equal(typeof data.classId, 'string');
      return sendJson(res, 200, { ok: true, data: { activeProducts: 3, pendingOrders: 1, deliveredOrders: 4, totalPointsSpent: 60 } });

    case 'behavior.shop.teacher.products':
      return sendJson(res, 200, { ok: true, data: { items: [{ productId: 'prd_1', name: '免作业券', points: 10, stock: 5, active: true }] } });

    case 'behavior.shop.teacher.orders':
      return sendJson(res, 200, { ok: true, data: { items: [{ orderId: 'ord_1', studentName: '张明', productName: '免作业券', points: 10, status: 'pending' }] } });

    case 'behavior.shop.teacher.updateOrder':
      assert.ok(data.operation === 'deliver' || data.operation === 'cancel');
      return sendJson(res, 200, { ok: true, data: { orderId: data.orderId, status: data.operation === 'deliver' ? 'delivered' : 'cancelled', points: 10 } });

    case 'behavior.shop.teacher.saveProduct':
      assert.equal(typeof data.name, 'string');
      assert.ok(Number.isFinite(data.points) && data.points > 0);
      return sendJson(res, 200, { ok: true, data: { productId: data.productId || 'prd_2', name: data.name, points: data.points, stock: data.stock, active: true } });

    case 'behavior.scan.studentCode':
      return sendJson(res, 200, { ok: true, data: { code: '703-01-ABC' } });

    case 'behavior.scan.studentResolve':
      assert.equal(typeof data.studentCode, 'string');
      return sendJson(res, 200, { ok: true, data: { studentId: 'stu_1', name: '张明', no: 1, points: 5, studentCode: data.studentCode } });

    case 'behavior.scan.adjust':
      assert.equal(typeof data.studentCode, 'string');
      assert.equal(typeof data.requestId, 'string');
      assert.ok(Number.isInteger(data.points) && data.points !== 0);
      return sendJson(res, 200, { ok: true, data: { recordId: 'scan_rec_1', behaviorLabel: '码上速记', points: data.points, duplicate: false } });

    case 'class.timetable.get':
      return sendJson(res, 200, {
        ok: true,
        data: {
          _id: 'tt_1',
          title: '704班秋季课表',
          entries: [{ dayOfWeek: 2, lessonNo: 1, subject: '数学', teacherName: '吴老师', room: '教学楼204' }],
        },
      });

    case 'heartbeat.list':
      return sendJson(res, 200, {
        ok: true,
        data: [{ _id: 'hb_1', type: 'followup', tone: 'high', title: '张明待跟进已超 48 小时', desc: '建议今天联系家长确认作业状态', status: 'active' }],
      });

    case 'heartbeat.generate':
      return sendJson(res, 200, { ok: true, data: { generated: 1 } });

    case 'heartbeat.resolve':
      assert.equal(typeof data.itemId, 'string');
      return sendJson(res, 200, { ok: true, data: { success: true, status: data.status || 'resolved' } });

    case 'mobile.reminders.list':
      return sendJson(res, 200, {
        ok: true,
        data: { items: [{ _id: 'mrem_1', title: '秋游回执 1 人未确认', desc: '李华尚未确认', severity: 'medium' }] },
      });

    case 'mobile.reminders.open':
    case 'mobile.reminders.dismiss':
      assert.equal(typeof data.itemId, 'string');
      return sendJson(res, 200, { ok: true, data: { success: true } });

    // === Build 12: Direct Roster CRUD + Native Growth Reports + Class Reports ===
    case 'students.add':
      assert.equal(typeof data.name, 'string');
      assert.ok(Number.isInteger(data.no) && data.no > 0, 'students.add requires positive integer no');
      return sendJson(res, 200, {
        ok: true,
        data: { _id: 'stu_3', name: data.name, no: data.no, seatNo: data.seatNo || null, tags: data.tags || [] },
      });

    case 'students.update':
      assert.equal(typeof data.studentId, 'string');
      return sendJson(res, 200, {
        ok: true,
        data: { _id: data.studentId, name: data.name || '张明', no: data.no || 1, tags: data.tags || [] },
      });

    case 'students.delete':
      assert.equal(typeof data.studentId, 'string');
      return sendJson(res, 200, { ok: true, data: { deleted: true, studentId: data.studentId } });

    case 'growthReport.list':
      return sendJson(res, 200, {
        ok: true,
        data: {
          items: [
            {
              jobId: 'job_1',
              title: '2026秋期中成长档案',
              status: 'reviewing',
              studentCount: 2,
              confirmedCount: 1,
              createdAt: '2026-11-24T08:00:00.000Z',
            },
          ],
          nextCursor: null,
        },
      });

    case 'growthReport.get':
      assert.equal(typeof data.jobId, 'string');
      return sendJson(res, 200, {
        ok: true,
        data: { jobId: data.jobId, title: '2026秋期中成长档案', status: 'reviewing', studentCount: 2, confirmedCount: 1 },
      });

    case 'growthReport.reviews':
      assert.equal(typeof data.jobId, 'string');
      // Exact flat item contract from growthReport.js
      return sendJson(res, 200, {
        ok: true,
        data: [
          {
            studentId: 'stu_1',
            studentName: '张明',
            studentNo: 1,
            status: 'generated',
            revision: 1,
            wasEdited: false,
            content: {
              summary: '数学逻辑思维敏捷，课堂参与积极。',
              strengths: ['主动举手发言', '乐于帮助同学'],
              nextSteps: ['保持错题整理习惯'],
            },
            originalEvaluation: { source: 'rules', summary: '数学逻辑思维敏捷' },
            facts: { completeness: 100, attendanceIssueCount: 0, dutyCount: 3 },
          },
          {
            studentId: 'stu_2',
            studentName: '李华',
            studentNo: 2,
            status: 'generated',
            revision: 1,
            wasEdited: false,
            content: {
              summary: '本阶段进步明显。',
              strengths: ['书写工整'],
              nextSteps: ['加强阅读积累'],
            },
            originalEvaluation: { source: 'ai', summary: '本阶段进步明显。' },
            facts: { completeness: 90, attendanceIssueCount: 1, dutyCount: 2 },
          },
        ],
      });

    case 'growthReport.review.update':
      assert.equal(typeof data.jobId, 'string');
      assert.equal(typeof data.studentId, 'string');
      assert.equal(typeof data.revision, 'number');
      assert.equal(typeof data.content?.summary, 'string');
      assert.ok(Array.isArray(data.content?.strengths) && data.content.strengths.length > 0);
      assert.ok(Array.isArray(data.content?.nextSteps) && data.content.nextSteps.length > 0);
      return sendJson(res, 200, {
        ok: true,
        data: {
          studentId: data.studentId,
          studentName: '张明',
          status: 'edited',
          revision: data.revision + 1,
          wasEdited: true,
          content: data.content,
        },
      });

    case 'growthReport.review.confirm':
      assert.equal(typeof data.jobId, 'string');
      assert.equal(typeof data.studentId, 'string');
      assert.equal(typeof data.revision, 'number');
      return sendJson(res, 200, {
        ok: true,
        data: { studentId: data.studentId, studentName: '张明', status: 'confirmed', revision: data.revision + 1 },
      });

    case 'growthReport.review.batchConfirm':
      assert.equal(typeof data.jobId, 'string');
      return sendJson(res, 200, {
        ok: true,
        data: { confirmedNow: 1, aiRequiresIndividualReview: 1, confirmedCount: 1 },
      });

    case 'growthReport.publish':
      assert.equal(typeof data.jobId, 'string');
      return sendJson(res, 200, { ok: true, data: { published: true, jobId: data.jobId } });

    case 'classReport.list':
      return sendJson(res, 200, {
        ok: true,
        data: {
          items: [
            {
              reportId: 'crep_1',
              title: '704班期中班情发展报告',
              examTitle: '期中统考',
              reportType: '综合诊断',
              status: 'ready',
              reportText: '## 总体表现\n班级整体稳中有升。',
              createdAt: '2026-11-24T09:00:00.000Z',
            },
          ],
          nextCursor: null,
        },
      });

    case 'classReport.get':
      assert.equal(typeof data.reportId, 'string');
      return sendJson(res, 200, {
        ok: true,
        data: {
          reportId: data.reportId,
          title: '704班期中班情发展报告',
          reportText: '## 总体表现\n班级整体稳中有升。',
        },
      });

    default:
      return sendJson(res, 400, { ok: false, code: 'UNKNOWN_ACTION', message: `Unhandled action: ${action}` });
  }
}

async function startStrictMockServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const pathname = url.pathname;
      const clientHeader = req.headers['x-wslh-client'];
      state.requestsSeen.push({ method: req.method, pathname, clientHeader, hasAuth: Boolean(req.headers.authorization) });

      // Red Line: Native channel contract — X-Wslh-Client: edupi-ios, no browser Origin / Sec-Fetch-*
      assert.equal(clientHeader, 'edupi-ios', `${pathname}: missing X-Wslh-Client: edupi-ios`);
      assert.equal(req.headers.origin, undefined, `${pathname}: must not send browser Origin header`);

      const isPublic =
        pathname === '/api/desktop/login-ticket' ||
        pathname === '/api/desktop/login-ticket/status' ||
        pathname === '/api/mobile/apple/challenge' ||
        pathname === '/api/mobile/apple/login';

      if (!isPublic) {
        const auth = String(req.headers.authorization || '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        if (!token || !state.validTokens.has(token)) {
          return sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', message: '会话已失效' });
        }
      } else {
        assert.equal(req.headers.authorization, undefined, `${pathname}: public endpoint must not send Authorization`);
      }

      const body = req.method === 'POST' ? await readJsonBody(req) : {};

      if (pathname === '/api/desktop/login-ticket') {
        return sendJson(res, 200, {
          ok: true,
          data: {
            ticketId: 'tkt_1',
            secret: 'sec_1',
            qrText: 'https://intellhelper.intelliclass.online/q/1',
            launchUrl: 'weixin://dl/business/?t=mock',
            expiresAt: Date.now() + 300_000,
          },
        });
      }

      if (pathname === '/api/desktop/login-ticket/status') {
        assert.equal(body.ticketId, 'tkt_1');
        assert.equal(body.secret, 'sec_1');
        return sendJson(res, 200, {
          ok: true,
          data: {
            status: 'confirmed',
            sessionToken: VALID_TOKEN,
            sessionExpiresAt: Date.now() + 7 * 86_400_000,
            session: {
              authenticated: true,
              profile: { teacherName: '吴老师', className: '703班', classId: CLASS_A, classIds: [CLASS_A, CLASS_B], role: 'head_teacher' },
            },
          },
        });
      }

      if (pathname === '/api/mobile/apple/challenge') {
        return sendJson(res, 200, { ok: true, data: { nonce: 'nonce_abc123', challengeToken: 'chal_xyz789' } });
      }

      if (pathname === '/api/mobile/apple/login') {
        assert.equal(body.identityToken, 'apple_id_token_mock');
        assert.equal(body.challengeToken, 'chal_xyz789');
        return sendJson(res, 200, {
          ok: true,
          data: {
            sessionToken: VALID_TOKEN,
            sessionExpiresAt: Date.now() + 7 * 86_400_000,
            session: {
              authenticated: true,
              profile: { teacherName: '吴老师', className: '703班', classId: CLASS_A, classIds: [CLASS_A, CLASS_B], role: 'head_teacher' },
            },
          },
        });
      }

      if (pathname === '/api/desktop/session') {
        return sendJson(res, 200, {
          ok: true,
          data: {
            authenticated: true,
            profile: { teacherName: '吴老师', className: '703班', classId: state.activeClassId, classIds: [CLASS_A, CLASS_B], role: 'head_teacher' },
          },
        });
      }

      if (pathname === '/api/mobile/session/refresh') {
        state.validTokens.add(REFRESHED_TOKEN);
        return sendJson(res, 200, {
          ok: true,
          data: {
            sessionToken: REFRESHED_TOKEN,
            sessionExpiresAt: Date.now() + 7 * 86_400_000,
            session: {
              authenticated: true,
              profile: { teacherName: '吴老师', className: '703班', classId: state.activeClassId, classIds: [CLASS_A, CLASS_B], role: 'head_teacher' },
            },
          },
        });
      }

      if (pathname === '/api/desktop/logout') {
        return sendJson(res, 200, { ok: true, data: { loggedOut: true } });
      }

      if (pathname === '/api/cloud-function') {
        if (body.name === 'authContext') {
          return sendJson(res, 200, {
            ok: true,
            data: {
              isRegistered: true,
              openid: 'ox_teacher_1',
              teacherId: 'tch_1',
              teacherName: '吴老师',
              classId: state.activeClassId,
              className: state.activeClassId === CLASS_B ? '704班' : '703班',
              role: 'head_teacher',
              classIds: [CLASS_A, CLASS_B],
              permissions: { canReadClass: true, canWriteTask: true, canWriteRisk: true, canWriteAttendance: true },
            },
          });
        }
        if (body.name === 'apiCore') {
          assert.equal(typeof body.data?.action, 'string', '/api/cloud-function apiCore requires data.action');
          return handleApiCore(body.data.action, body.data, res);
        }
        return sendJson(res, 400, { ok: false, code: 'INVALID_FN', message: 'Unknown cloud function' });
      }

      if (pathname === '/api/desktop/upload-moments' || pathname === '/api/mobile/evidence/upload') {
        const files = body.files;
        assert.ok(Array.isArray(files) && files.length > 0);
        for (const f of files) {
          assert.ok(BASE64_STRICT_RE.test(f.dataBase64), `${pathname}: dataBase64 contains whitespace or prefix`);
          const buf = Buffer.from(f.dataBase64, 'base64');
          if (f.type === 'image/jpeg') {
            assert.ok(/\.jpe?g$/i.test(f.name), `${pathname}: jpeg mime must match .jpg/.jpeg filename`);
            assert.equal(buf[0], 0xff);
            assert.equal(buf[1], 0xd8);
          } else if (f.type === 'image/png') {
            assert.ok(/\.png$/i.test(f.name), `${pathname}: png mime must match .png filename`);
            assert.equal(buf[0], 0x89);
            assert.equal(buf[1], 0x50);
          } else {
            throw new Error(`Unsupported mime type ${f.type}`);
          }
        }
        return sendJson(res, 200, { ok: true, data: { fileIDs: files.map((_, i) => `cloud://mock/img_${i}`) } });
      }

      if (pathname === '/api/desktop/file-urls') {
        assert.ok(Array.isArray(body.fileIDs));
        return sendJson(res, 200, {
          ok: true,
          data: { urls: body.fileIDs.map((id) => ({ fileID: id, url: `https://cdn.example/${encodeURIComponent(id)}` })) },
        });
      }

      if (pathname === '/api/mobile/recordings/list') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.list, 'recordings.list');
        // Exact FLAT payload returned by mobileRecordingStore.js (NOT nested under capability!)
        return sendJson(res, 200, {
          ok: true,
          data: {
            items: [
              {
                id: 'rec_1',
                version: 2,
                title: '与张明家长沟通',
                category: '家校沟通',
                tags: ['家校沟通'],
                recordedAt: '2026-11-24T01:00:00.000Z',
                participants: ['张爸爸'],
                students: [{ id: 'stu_1', name: '张明' }],
                durationMs: 12_000,
                size: 4096,
                format: 'm4a',
                parse: { status: 'processing' },
              },
            ],
            nextCursor: null,
            canParse: true,
            serviceAvailable: true,
            parseProvider: { id: 'tencent-asr', name: '腾讯云语音识别', model: '16k_zh' },
            membershipStatus: 'active',
          },
        });
      }

      if (pathname === '/api/mobile/recordings/upload') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.upload, 'recordings.upload');
        assert.ok(REQUEST_ID_RE.test(body.requestId), `recordings.upload invalid requestId: ${body.requestId}`);
        assert.equal(typeof body.title, 'string');
        assert.ok(body.title.length > 0 && body.title.length <= 60);
        assert.equal(typeof body.category, 'string');
        assert.ok(body.category.length <= 24);
        assert.ok(Array.isArray(body.tags) && Array.isArray(body.participants) && Array.isArray(body.studentIds));
        assertAllowedKeys(body.file, ['name', 'type', 'dataBase64'], 'recordings.upload.file');
        assert.ok(['audio/mp4', 'audio/x-m4a', 'audio/m4a'].includes(body.file.type));
        assert.ok(BASE64_STRICT_RE.test(body.file.dataBase64), 'recordings.upload.file.dataBase64 not clean base64');
        return sendJson(res, 200, {
          ok: true,
          data: {
            item: {
              id: 'rec_2',
              version: 1,
              title: body.title,
              category: body.category,
              tags: body.tags,
              recordedAt: body.recordedAt,
              participants: body.participants,
              students: [],
              durationMs: 3200,
              size: Buffer.from(body.file.dataBase64, 'base64').length,
              format: 'm4a',
              parse: { status: 'idle' },
            },
          },
        });
      }

      if (pathname === '/api/mobile/recordings/parse') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.parse, 'recordings.parse');
        assert.equal(typeof body.id, 'string');
        assert.ok(Number.isSafeInteger(body.version) && body.version >= 1, 'recordings.parse requires positive integer version');
        assert.equal(typeof body.consentProvider, 'string');
        return sendJson(res, 200, { ok: true, data: { item: { id: body.id, version: body.version + 1, parse: { status: 'processing' } } } });
      }

      if (pathname === '/api/mobile/recordings/status') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.status, 'recordings.status');
        return sendJson(res, 200, {
          ok: true,
          data: { item: { id: body.id, version: 3, parse: { status: 'succeeded', transcript: '家长同意配合每晚检查作业。' } } },
        });
      }

      if (pathname === '/api/mobile/recordings/url') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.url, 'recordings.url');
        return sendJson(res, 200, { ok: true, data: { url: 'https://cdn.example/rec_1.m4a' } });
      }

      if (pathname === '/api/mobile/recordings/delete') {
        assertAllowedKeys(body, RECORDING_ALLOWED_KEYS.delete, 'recordings.delete');
        assert.ok(Number.isSafeInteger(body.version) && body.version >= 1);
        return sendJson(res, 200, { ok: true, data: { deleted: true } });
      }

      if (pathname === '/api/mobile/notices/list') {
        return sendJson(res, 200, {
          ok: true,
          data: { items: [{ id: NOTICE_ID, title: '放学安全提醒', content: '请准时接送', category: '安全提醒', updatedAt: 1700000000000, version: 1 }] },
        });
      }

      if (pathname === '/api/mobile/notices/save') {
        assert.ok(typeof body.title === 'string' && body.title.trim().length > 0 && body.title.trim().length <= 100);
        assert.ok(typeof body.content === 'string' && body.content.trim().length > 0 && body.content.length <= 12000);
        assert.ok(body.category === undefined || (typeof body.category === 'string' && body.category.trim().length <= 24));
        if (body.id !== undefined) {
          assert.ok(NOTICE_ID_RE.test(body.id));
          assert.ok(Number.isSafeInteger(body.version) && body.version >= 1);
        }
        return sendJson(res, 200, {
          ok: true,
          data: {
            item: {
              id: body.id || NOTICE_ID,
              title: body.title.trim(),
              content: body.content,
              category: body.category || '',
              updatedAt: Date.now(),
              version: (body.version || 0) + 1,
            },
          },
        });
      }

      if (pathname === '/api/mobile/notices/delete') {
        assert.ok(NOTICE_ID_RE.test(body.id));
        assert.ok(Number.isSafeInteger(body.version) && body.version >= 1);
        return sendJson(res, 200, { ok: true, data: { deleted: true } });
      }

      if (pathname === '/api/mobile/push/register') {
        assert.ok(APNS_HEX_RE.test(body.token), `Invalid APNs hex token: ${body.token}`);
        state.registeredPushTokens.set(body.token, body.classId || '');
        return sendJson(res, 200, { ok: true, data: { registered: true } });
      }

      if (pathname === '/api/mobile/push/unregister') {
        if (body.token) state.registeredPushTokens.delete(body.token);
        else state.registeredPushTokens.clear();
        return sendJson(res, 200, { ok: true, data: { unregistered: true } });
      }

      if (pathname === '/api/mobile/push/preference') {
        return sendJson(res, 200, { ok: true, data: { enabled: true, quietHours: null } });
      }

      if (pathname === '/api/mobile/webview-ticket') {
        assert.equal(typeof body.route, 'string');
        return sendJson(res, 200, {
          ok: true,
          data: { code: 'wv_otc_60s_code', entryUrl: 'https://intellhelper.intelliclass.online/api/mobile/webview-entry?code=wv_otc_60s_code' },
        });
      }

      return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: `No mock route for ${pathname}` });
    } catch (err) {
      return sendJson(res, err.statusCode || 400, {
        ok: false,
        code: err.code || 'CONTRACT_VIOLATION',
        message: err.message || String(err),
      });
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function main() {
  const { server, baseUrl } = await startStrictMockServer();
  const realFetch = globalThis.fetch;

  // Rewrite https://intellhelper.intelliclass.online -> local strict mock server
  globalThis.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const rewritten = rawUrl.replace('https://intellhelper.intelliclass.online', baseUrl);
    return realFetch(rewritten, init);
  };

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  }

  try {
    const clientMod = await import(pathToFileURL(path.join(repoRoot, 'mobile/src/api/wslh/client.ts')).href);
    const harnessMod = await import(pathToFileURL(path.join(repoRoot, 'supabase/functions/edupi-mobile-chat/wslh.ts')).href);

    const { wslhApi, configureWslhAuthBridge, stripBase64 } = clientMod;
    const { executeWslhHarnessTool, buildWslhOpenAiTools, WSLH_TOOL_CATALOG } = harnessMod;

    let currentToken = VALID_TOKEN;
    let rotatedEvents = [];
    let unauthorizedCount = 0;

    configureWslhAuthBridge({
      getToken: () => currentToken,
      onTokenRotated: async (nextToken, nextExp) => {
        currentToken = nextToken;
        rotatedEvents.push({ nextToken, nextExp });
      },
      onUnauthorized: () => {
        unauthorizedCount += 1;
      },
    });

    console.log('\n[1/2] Testing mobile/src/api/wslh/client.ts against strict desktopWeb/apiCore rules');

    await test('Auth flow: login-ticket, apple challenge/login, session, refresh, authContext', async () => {
      const tkt = await wslhApi.createLoginTicket();
      assert.equal(tkt.ticketId, 'tkt_1');
      const polled = await wslhApi.pollLoginTicket(tkt.ticketId, tkt.secret);
      assert.equal(polled.status, 'confirmed');
      assert.equal(polled.sessionToken, VALID_TOKEN);

      const chal = await wslhApi.requestAppleChallenge();
      assert.equal(chal.nonce, 'nonce_abc123');
      const apple = await wslhApi.loginWithApple('apple_id_token_mock', chal.challengeToken);
      assert.equal(apple.sessionToken, VALID_TOKEN);

      const sess = await wslhApi.getSession();
      assert.equal(sess.authenticated, true);
      const ref = await wslhApi.refreshSession();
      assert.equal(ref.sessionToken, REFRESHED_TOKEN);
      const ctx = await wslhApi.getAuthContext();
      assert.equal(ctx.classId, CLASS_A);
    });

    await test('Class switch rotates Bearer sessionToken via onTokenRotated bridge', async () => {
      const sel = await wslhApi.selectClass(CLASS_B);
      assert.equal(sel.classId, CLASS_B);
      assert.equal(rotatedEvents.length, 1);
      assert.equal(currentToken, ROTATED_TOKEN);
      const ctx = await wslhApi.getAuthContext();
      assert.equal(ctx.classId, CLASS_B);
    });

    await test('401 invokes onUnauthorized bridge cleanly', async () => {
      await assert.rejects(
        () => wslhApi.getSession('invalid_expired_token'),
        (err) => err.status === 401 && err.code === 'UNAUTHORIZED',
      );
      assert.equal(unauthorizedCount, 1);
    });

    await test('Dashboard, students.list, students.profile (flat summary + records) & securePhone', async () => {
      const dash = await wslhApi.dashboard.get(CLASS_B);
      assert.equal(dash.absentToday, 1);
      const list = await wslhApi.students.list(CLASS_B);
      assert.equal(list.length, 2);
      const profile = await wslhApi.students.profile('stu_1', CLASS_B);
      assert.equal(profile.summary?.behaviorPoints, 5);
      assert.equal(profile.summary?.attendanceIssues, 1);
      assert.equal(profile.summary?.taskPending, 1);
      assert.equal(profile.behaviorRecords?.length, 1);
      assert.equal(profile.attendanceRecords?.length, 1);
      assert.equal(profile.peAttendanceSummary?.totalSessions, 10);
      const phone = await wslhApi.students.securePhone('stu_1', CLASS_B);
      assert.equal(phone.parentPhone, '13800138000');
    });

    await test('Attendance get (_id + submitted) & submit', async () => {
      const rows = await wslhApi.attendance.get({ classId: CLASS_B, date: '2026-11-24', slot: 'am' });
      assert.equal(rows.length, 2);
      assert.equal(rows[0]._id, 'stu_1');
      assert.equal(rows[0].submitted, true);
      const sub = await wslhApi.attendance.submit({ classId: CLASS_B, date: '2026-11-24', slot: 'am', statusMap: { stu_1: 'present', stu_2: 'late' } });
      assert.equal(sub.success, true);
    });

    await test('Behavior rules (key), list (studentSnapshots/recordId), summary (studentStats), create & void', async () => {
      const rules = await wslhApi.behavior.rules(CLASS_B);
      assert.equal(rules[0].key, 'class_participation');
      const hist = await wslhApi.behavior.list({ classId: CLASS_B });
      assert.equal(hist[0].recordId, 'beh_1');
      assert.equal(hist[0].studentSnapshots?.[0]?.name, '张明');
      const sum = await wslhApi.behavior.summary({ classId: CLASS_B });
      assert.equal(sum.studentStats?.[0]?.points, 5);
      const created = await wslhApi.behavior.create({
        classId: CLASS_B,
        studentIds: ['stu_1'],
        behaviorKey: 'class_participation',
        behaviorLabel: '课堂参与',
        points: 2,
        occurredAt: '2026-11-24',
      });
      assert.equal(created.recordId, 'beh_2');
      await assert.rejects(
        () =>
          wslhApi.behavior.create({
            classId: CLASS_B,
            studentIds: ['stu_1'],
            behaviorKey: 'class_participation',
            behaviorLabel: '零分测试',
            points: 0,
            occurredAt: '2026-11-24',
          }),
        (err) => err.code === 'INVALID_POINTS',
      );
      const voided = await wslhApi.behavior.void({ classId: CLASS_B, recordId: 'beh_1', reason: '误记', expectedVersion: 1 });
      assert.equal(voided.status, 'voided');
    });

    await test('Uploads strip whitespace/dataURL prefix and align image extension with MIME', async () => {
      assert.equal(stripBase64(`data:image/jpeg;base64,${JPEG_MAGIC_B64.slice(0, 6)}\n ${JPEG_MAGIC_B64.slice(6)}`), JPEG_MAGIC_B64);
      const momUp = await wslhApi.uploads.uploadMomentsPhotos([
        { name: 'IMG_001.HEIC', type: 'image/jpeg', dataBase64: `data:image/jpeg;base64,\n${JPEG_MAGIC_B64}\n` },
        { name: 'shot.JPG', type: 'image/png', dataBase64: `${PNG_MAGIC_B64.slice(0, 4)}\r\n${PNG_MAGIC_B64.slice(4)}` },
      ]);
      assert.equal(momUp.fileIDs.length, 2);
      const evUp = await wslhApi.uploads.uploadRiskEvidence({
        kind: 'risk',
        classId: CLASS_B,
        targetId: 'risk_1',
        files: [{ name: 'proof.heic', type: 'image/jpeg', dataBase64: ` ${JPEG_MAGIC_B64} ` }],
      });
      assert.equal(evUp.fileIDs.length, 1);
    });

    await test('Recordings strict key allowlists (no durationMs!), flat capability normalization, parse(version), status', async () => {
      const list = await wslhApi.recordings.list();
      assert.equal(list.items.length, 1);
      assert.equal(list.capability?.canParse, true);
      assert.equal(list.capability?.serviceAvailable, true);
      assert.equal(list.capability?.parseProvider?.id, 'tencent-asr');

      const uploaded = await wslhApi.recordings.upload({
        title: '家校沟通录音',
        category: '家校沟通分类超过二十四个字符时应当被自动安全截断避免服务端报四百错',
        tags: ['家校沟通', '家校沟通'],
        recordedAt: '2026-11-24T02:00:00.000Z',
        participants: ['张爸爸'],
        studentIds: ['stu_1', 'stu_1'],
        file: { name: 'rec.m4a', type: 'audio/mp4', dataBase64: `data:audio/mp4;base64,\n${M4A_DUMMY_B64}\n` },
      });
      assert.equal(uploaded.item.id, 'rec_2');
      assert.ok((uploaded.item.category || '').length <= 24);

      const parsed = await wslhApi.recordings.parse('rec_1', 2, 'tencent-asr');
      assert.equal(parsed?.item?.version, 3);
      const st = await wslhApi.recordings.status('rec_1');
      assert.equal(st.item?.parse?.status, 'succeeded');
      assert.ok(st.item?.parse?.transcript?.includes('家长同意'));
      const urlRes = await wslhApi.recordings.audioUrl('rec_1');
      assert.ok(urlRes.url.startsWith('https://'));
      await wslhApi.recordings.delete('rec_1', 3);
    });

    await test('Homework, Risk, Followup, Task, Notice Templates (24-char cap), Schedule (type/month/description)', async () => {
      const hw = await wslhApi.homework.create({ classId: CLASS_B, title: '几何证明', subject: '数学', date: '2026-11-24' });
      assert.equal(hw.recordId, 'hw_2');
      const hwDetail = await wslhApi.homework.detail('hw_2', CLASS_B);
      assert.equal(hwDetail.details[0]._id, 'stu_1');
      const prev = await wslhApi.homework.behaviorPreview({ classId: CLASS_B, recordId: 'hw_2' });
      assert.equal(prev.needsSync, true);
      const app = await wslhApi.homework.behaviorApply({ classId: CLASS_B, recordId: 'hw_2', expectedVersion: prev.version, expectedSignature: prev.signature });
      assert.equal(app.applied, true);

      const td = await wslhApi.task.detail('task_1', CLASS_B);
      assert.equal(td.details[0]._id, 'stu_1');

      const savedNotice = await wslhApi.notices.save({
        title: '期中家长会通知',
        content: '本周五晚 19:00',
        category: '超过二十四字符的超长通知分类名称将被客户端主动截断',
      });
      assert.ok(savedNotice.category.length <= 24);
      await wslhApi.notices.delete(savedNotice.id, savedNotice.version);

      const sch = await wslhApi.schedule.addItem({
        classId: CLASS_B,
        item: { title: '期中班会', date: '2026-11-28', month: 11, type: 'meeting', description: '学风建设' },
      });
      assert.equal(sch.id, 'sch_2');
      await wslhApi.schedule.deleteItem(sch.id, CLASS_B);
    });

    await test('Push APNs hex token register/preference/unregister & WebView ticket never embeds Bearer token', async () => {
      const validHexToken = 'a1b2c3d4'.repeat(8); // 64 hex chars (32 bytes)
      const reg = await wslhApi.push.register(validHexToken, CLASS_B);
      assert.equal(reg.registered, true);
      assert.equal(state.registeredPushTokens.get(validHexToken), CLASS_B);
      const pref = await wslhApi.push.preference();
      assert.equal(pref.enabled, true);
      await wslhApi.push.unregister(validHexToken);
      assert.equal(state.registeredPushTokens.size, 0);

      const wv = await wslhApi.requestWebViewTicket('/seating');
      assert.ok(!wv.entryUrl.includes(currentToken), 'WebView entryUrl MUST NEVER contain sessionToken');
      assert.ok(wv.entryUrl.includes('wv_otc_60s_code'));
    });

    await test('Build 10 Tier 1 Native Modules: Seating, Duty, PE, Praise, Grades, Shop, Scan, Timetable', async () => {
      const seatCtx = await wslhApi.seating.context(CLASS_B);
      assert.equal(seatCtx.students.length, 2);
      const swapped = await wslhApi.seating.swap({ classId: CLASS_B, studentIdA: 'stu_1', studentIdB: 'stu_2' });
      assert.equal(swapped.success, true);

      const dutyToday = await wslhApi.duty.getToday(CLASS_B);
      assert.equal(dutyToday.configured, true);
      const dutySch = await wslhApi.duty.schedule({ classId: CLASS_B, weeks: 2 });
      assert.equal(dutySch.schedule.length, 1);
      const dutyDone = await wslhApi.duty.markComplete({ classId: CLASS_B, result: 'qualified', note: '地面整洁' });
      assert.equal(dutyDone.result, 'qualified');

      const peList = await wslhApi.pe.list({ classId: CLASS_B });
      assert.ok(!Array.isArray(peList) && peList.sessions?.length === 1);
      const peSub = await wslhApi.pe.submit({ classId: CLASS_B, date: '2026-11-24', sessionLabel: '上午体育课', statusMap: { stu_1: 'present', stu_2: 'leave' } });
      assert.equal(peSub.submitted, 2);
      const peStat = await wslhApi.pe.semesterStat({ classId: CLASS_B });
      assert.equal(peStat.classRate, 0.94);

      const praiseList = await wslhApi.praise.list({ classId: CLASS_B });
      assert.equal(praiseList.length, 1);
      const praiseCreated = await wslhApi.praise.create({
        classId: CLASS_B,
        studentIds: ['stu_1'],
        category: 'peer_help',
        fact: '课间热心辅导同学订正错题',
        occurredAt: '2026-11-24',
      });
      assert.equal(praiseCreated.recordId, 'prs_2');
      const praiseStats = await wslhApi.praise.stats(CLASS_B);
      assert.equal(praiseStats.totalCount, 5);
      await wslhApi.praise.void({ classId: CLASS_B, recordId: 'prs_1', reason: '重复记录' });

      const gradeImports = await wslhApi.grades.listImports(CLASS_B);
      assert.equal(gradeImports.length, 1);
      assert.equal(gradeImports[0].averageTotal, 182.5);

      const shopOv = await wslhApi.shop.overview(CLASS_B);
      assert.equal(shopOv.pendingOrders, 1);
      const prods = await wslhApi.shop.products(CLASS_B);
      assert.equal(prods[0].name, '免作业券');
      const savedProd = await wslhApi.shop.saveProduct({ classId: CLASS_B, name: '表扬信', points: 5, stock: 20 });
      assert.equal(savedProd.name, '表扬信');
      const orders = await wslhApi.shop.orders(CLASS_B, 'pending');
      assert.equal(orders[0].orderId, 'ord_1');
      const delivered = await wslhApi.shop.updateOrder(CLASS_B, 'ord_1', 'deliver');
      assert.equal(delivered.status, 'delivered');

      const codeRes = await wslhApi.scan.studentCode(CLASS_B, 'stu_1');
      assert.equal(codeRes.code, '703-01-ABC');
      const resolvedStu = await wslhApi.scan.studentResolve(CLASS_B, codeRes.code);
      assert.equal(resolvedStu.name, '张明');
      const scanAdj = await wslhApi.scan.adjust({ classId: CLASS_B, studentCode: codeRes.code, points: 2 });
      assert.equal(scanAdj.points, 2);

      const tt = await wslhApi.timetable.get(CLASS_B);
      assert.equal(tt?.entries?.[0]?.subject, '数学');
    });

    await test('Build 10 L4 Proactive Heartbeat & Mobile Reminders contracts', async () => {
      const hbs = await wslhApi.heartbeat.list({ classId: CLASS_B, status: 'active' });
      assert.equal(hbs.length, 1);
      await wslhApi.heartbeat.generate({ classId: CLASS_B });
      const resHb = await wslhApi.heartbeat.resolve({ classId: CLASS_B, itemId: 'hb_1', status: 'dismissed' });
      assert.equal(resHb.status, 'dismissed');

      const rems = await wslhApi.mobileReminders.list(CLASS_B);
      assert.ok(!Array.isArray(rems) && rems.items?.length === 1);
      await wslhApi.mobileReminders.open('mrem_1', CLASS_B);
      await wslhApi.mobileReminders.dismiss('mrem_1', CLASS_B);
    });

    console.log('\n[2/2] Testing all 20 Cloud Harness tools in supabase/functions/edupi-mobile-chat/wslh.ts');

    await test('Catalog has 20 tools (12 read + 8 propose_write) matching OpenAI schema list', async () => {
      const openAiTools = buildWslhOpenAiTools();
      assert.equal(WSLH_TOOL_CATALOG.length, 20);
      assert.equal(openAiTools.length, 20);
      assert.equal(WSLH_TOOL_CATALOG.filter((t) => t.mode === 'read').length, 12);
      assert.equal(WSLH_TOOL_CATALOG.filter((t) => t.mode === 'propose_write').length, 8);
    });

    await test('Unlinked call returns graceful guidance without hitting network', async () => {
      const raw = await executeWslhHarnessTool({ wslhToken: null, name: 'wslh_class_brief', argsRaw: '{}' });
      const res = JSON.parse(raw);
      assert.equal(res.ok, false);
      assert.ok(res.error.includes('未连接万事留痕'));
    });

    await test('All 12 read tools succeed over flat apiCore & POST recordings/list (both brief fallback & aggregator)', async () => {
      // 1a. wslh_class_brief fallback
      state.enableContextBriefAggregator = false;
      const briefFallback = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_class_brief', argsRaw: '{}' }));
      assert.equal(briefFallback.ok, true);
      assert.equal(briefFallback.studentCount, 2);
      assert.equal(briefFallback.dashboard.absentToday, 1);

      // 1b. wslh_class_brief with edupi.context.brief aggregator deployed
      state.enableContextBriefAggregator = true;
      const briefAgg = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_class_brief', argsRaw: '{}' }));
      assert.equal(briefAgg.ok, true);
      assert.equal(briefAgg.source, 'edupi.context.brief');
      assert.equal(briefAgg.brief.absentToday, 1);

      // 2. wslh_attendance_query
      const att = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_attendance_query', argsRaw: JSON.stringify({ date: '2026-11-24', slot: 'am' }) }));
      assert.equal(att.ok, true);
      assert.equal(att.submitted, true);
      assert.equal(att.abnormalCount, 1);
      assert.equal(att.abnormalStudents[0].name, '李华');

      // 3. wslh_behavior_summary
      const beh = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_behavior_summary', argsRaw: '{}' }));
      assert.equal(beh.ok, true);
      assert.equal(beh.recentRecords[0].students[0], '张明');
      assert.equal(beh.summary.studentStats[0].points, 5);

      // 4. wslh_student_dossier
      const dos = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_student_dossier', argsRaw: JSON.stringify({ student_name: '张明' }) }));
      assert.equal(dos.ok, true);
      assert.equal(dos.summary.behaviorPoints, 5);
      assert.equal(dos.recentBehavior.length, 1);
      assert.equal(dos.recentAttendanceIssues.length, 1);
      assert.equal(dos.risks.length, 1);

      // 5. wslh_homework_and_tasks
      const hwt = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_homework_and_tasks', argsRaw: '{}' }));
      assert.equal(hwt.ok, true);
      assert.equal(hwt.homeworks.length, 1);
      assert.equal(hwt.classTasks.length, 1);

      // 6. wslh_risks_and_followups
      const rf = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_risks_and_followups', argsRaw: '{}' }));
      assert.equal(rf.ok, true);
      assert.equal(rf.risks[0].studentName, '张明');
      assert.equal(rf.openFollowups[0].studentName, '张明');

      // 7. wslh_notes_and_recordings
      const nr = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_notes_and_recordings', argsRaw: '{}' }));
      assert.equal(nr.ok, true);
      assert.equal(nr.moments.length, 1);
      assert.equal(nr.recordings.length, 1);

      // 8. wslh_grades_overview
      const gr = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_grades_overview', argsRaw: JSON.stringify({ student_name: '张明' }) }));
      assert.equal(gr.ok, true);
      assert.equal(gr.examCount, 1);
      assert.equal(gr.exams[0].sampleRows[0].name, '张明');

      // 9. wslh_seating_and_timetable
      const st = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_seating_and_timetable', argsRaw: '{}' }));
      assert.equal(st.ok, true);
      assert.equal(st.seatedStudents.length, 2);
      assert.equal(st.classTimetable.entryCount, 1);

      // 10. wslh_duty_and_pe
      const dp = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_duty_and_pe', argsRaw: '{}' }));
      assert.equal(dp.ok, true);
      assert.equal(dp.dutyToday.configured, true);
      assert.equal(dp.peSummary.totalSessions, 12);

      // 11. wslh_praises_and_shop
      const ps = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_praises_and_shop', argsRaw: '{}' }));
      assert.equal(ps.ok, true);
      assert.equal(ps.recentPraises.length, 1);
      assert.equal(ps.pendingShopOrders.length, 1);

      // 12. wslh_heartbeat_and_reminders
      const hr = JSON.parse(await executeWslhHarnessTool({ wslhToken: currentToken, name: 'wslh_heartbeat_and_reminders', argsRaw: '{}' }));
      assert.equal(hr.ok, true);
      assert.equal(hr.activeHeartbeats.length, 1);
      assert.equal(hr.mobileReminders.length, 1);
    });

    await test('All 8 propose_write tools emit valid edupi-action cards with ZERO server-side writes and ZERO token leaks', async () => {
      state.trackingProposalWrites = true;
      state.mutationCallsDuringProposal = 0;

      const proposals = [
        {
          name: 'wslh_propose_behavior_points',
          args: { student_names: ['张明'], behavior_label: '课堂积极发言', points: 25, fact: '主动讲解压轴题' },
          check: (p) => {
            assert.equal(p.kind, 'behavior_points');
            assert.equal(p.payload.points, 20); // clamped to 20
            assert.ok(REAL_BEHAVIOR_KEYS.has(p.payload.behaviorKey), `invalid behaviorKey: ${p.payload.behaviorKey}`);
            assert.deepEqual(p.payload.studentIds, ['stu_1']);
          },
        },
        {
          name: 'wslh_propose_quick_note',
          args: { content: '张明主动协助收齐作业本', tag: '表扬亮点', student_name: '张明' },
          check: (p) => {
            assert.equal(p.kind, 'quick_note');
            assert.equal(p.payload.studentId, 'stu_1');
          },
        },
        {
          name: 'wslh_propose_followup',
          args: { student_name: '李华', reason: '连续两天早读迟到需联系家长', priority: 'high' },
          check: (p) => {
            assert.equal(p.kind, 'followup');
            assert.equal(p.payload.studentId, 'stu_2');
            assert.equal(p.payload.priority, 'high');
          },
        },
        {
          name: 'wslh_propose_risk_record',
          args: { student_name: '张明', record_action: '面谈疏导', content: '课后交流后情绪明显缓和' },
          check: (p) => {
            assert.equal(p.kind, 'risk_record');
            assert.equal(p.payload.riskId, 'risk_1');
          },
        },
        {
          name: 'wslh_propose_notice_task',
          args: { type: 'collection', title: '运动会报名回执', desc: '请于周四前提交电子回执', deadline: '2026-11-26' },
          check: (p) => {
            assert.equal(p.kind, 'notice_task');
            assert.equal(p.payload.type, 'collection');
            assert.equal(p.payload.deadline, '2026-11-26');
          },
        },
        {
          name: 'wslh_propose_praise',
          args: { student_names: ['张明'], category: 'learning_progress', fact: '单元检测进步 15 分' },
          check: (p) => {
            assert.equal(p.kind, 'praise');
            assert.deepEqual(p.payload.studentIds, ['stu_1']);
            assert.equal(p.payload.category, 'learning_progress');
          },
        },
        {
          name: 'wslh_propose_duty_verify',
          args: { result: 'qualified', note: '教室地面和黑板都很整洁' },
          check: (p) => {
            assert.equal(p.kind, 'duty_verify');
            assert.equal(p.payload.result, 'qualified');
          },
        },
        {
          name: 'wslh_propose_seat_swap',
          args: { student_name_a: '张明', student_name_b: '李华', reason: '便于数学结对帮扶' },
          check: (p) => {
            assert.equal(p.kind, 'seat_swap');
            assert.equal(p.payload.studentIdA, 'stu_1');
            assert.equal(p.payload.studentIdB, 'stu_2');
          },
        },
      ];

      for (const item of proposals) {
        const raw = await executeWslhHarnessTool({
          wslhToken: currentToken,
          name: item.name,
          argsRaw: JSON.stringify(item.args),
        });
        assert.ok(!raw.includes(currentToken), `${item.name} leaked session token!`);
        const res = JSON.parse(raw);
        assert.equal(res.ok, true, `${item.name} failed: ${raw}`);
        assert.equal(res.pending_confirmation, true);
        assert.equal(res.written_to_server, false);
        assert.ok(res.action_block.startsWith('```edupi-action\n') && res.action_block.endsWith('\n```'));
        item.check(res.proposal);
      }

      state.trackingProposalWrites = false;
      assert.equal(state.mutationCallsDuringProposal, 0, 'Proposal tools MUST NOT execute any server-side write!');
    });

    await test('Build 12 Direct Roster CRUD (students.add / update / delete) matches apiCore contract', async () => {
      const added = await wslhApi.students.add({
        classId: CLASS_B,
        name: '王芳',
        no: 3,
        seatNo: 3,
        gender: '女',
        tags: ['课代表'],
      });
      assert.equal(added._id, 'stu_3');
      assert.equal(added.name, '王芳');
      const updated = await wslhApi.students.update({
        classId: CLASS_B,
        studentId: 'stu_3',
        name: '王芳芳',
        no: 3,
        tags: ['班长'],
      });
      assert.equal(updated.name, '王芳芳');
      const del = await wslhApi.students.delete('stu_3', CLASS_B);
      assert.equal(del.deleted, true);
    });

    await test('Build 12 Native GrowthReport (list/reviews/update/confirm/batchConfirm/publish) & ClassReport match apiCore', async () => {
      const jobs = await wslhApi.growthReport.list(CLASS_B);
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].jobId, 'job_1');

      const job = await wslhApi.growthReport.get('job_1', CLASS_B);
      assert.equal(job.title, '2026秋期中成长档案');

      const reviews = await wslhApi.growthReport.reviews('job_1', CLASS_B);
      assert.equal(reviews.length, 2);
      assert.equal(reviews[0].content.summary, '数学逻辑思维敏捷，课堂参与积极。');
      assert.equal(reviews[1].originalEvaluation?.source, 'ai');

      const edited = await wslhApi.growthReport.updateReview({
        classId: CLASS_B,
        jobId: 'job_1',
        studentId: 'stu_1',
        revision: 1,
        content: {
          summary: '数学逻辑敏捷且积极帮助同伴。',
          strengths: ['主动讲解难题'],
          nextSteps: ['坚持每日错题复盘'],
        },
      });
      assert.equal(edited.revision, 2);
      assert.equal(edited.status, 'edited');

      const confirmed = await wslhApi.growthReport.confirmReview({
        classId: CLASS_B,
        jobId: 'job_1',
        studentId: 'stu_1',
        revision: 2,
      });
      assert.equal(confirmed.status, 'confirmed');

      const batch = await wslhApi.growthReport.batchConfirm({
        classId: CLASS_B,
        jobId: 'job_1',
      });
      assert.equal(batch.confirmedNow, 1);
      assert.equal(batch.aiRequiresIndividualReview, 1);

      const pub = await wslhApi.growthReport.publish('job_1', CLASS_B);
      assert.equal(pub.published, true);

      const reports = await wslhApi.classReport.list(CLASS_B);
      assert.equal(reports.length, 1);
      assert.equal(reports[0].reportId, 'crep_1');

      const repDetail = await wslhApi.classReport.get('crep_1', CLASS_B);
      assert.ok(repDetail.reportText.includes('总体表现'));
    });

    await test('Build 15 Attendance first-time all-present retry persists real recordId despite apiCore baseline diff quirk', async () => {
      const res = await wslhApi.attendance.submit({
        classId: CLASS_B,
        date: '2026-11-25',
        slot: 'am',
        statusMap: { stu_1: 'present', stu_2: 'present' },
      });
      assert.equal(res.success, true);
      assert.equal(res.changed, true);
      assert.equal(res.recordId, 'att_real_1');
    });

    console.log(`\nALL ${passed} STRICT CONTRACT PARITY TESTS PASSED (${state.requestsSeen.length} HTTP calls verified)\n`);
  } finally {
    globalThis.fetch = realFetch;
    server.close();
  }
}

main().catch((err) => {
  console.error('\nCONTRACT TEST FAILED:', err);
  process.exit(1);
});
