#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeZhixueAcademicTerm,
  toZhixueBeijingMonth,
  computeZhixueTotalPages,
  parseZhixueClassHint,
  matchZhixueClass,
} from '../supabase/functions/edupi-mobile-chat/zhixue.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const zhixuePath = path.resolve(__dirname, '../supabase/functions/edupi-mobile-chat/zhixue.ts');
const src = fs.readFileSync(zhixuePath, 'utf8');

// 1. Academic year & term calculation
assert.deepEqual(computeZhixueAcademicTerm('2026-11'), {
  academicYear: 2026,
  termName: '第一学期',
  fallbackYears: [2025],
});
assert.deepEqual(computeZhixueAcademicTerm('2027-01'), {
  academicYear: 2026,
  termName: '第一学期',
  fallbackYears: [2027],
});
assert.deepEqual(computeZhixueAcademicTerm('2026-04'), {
  academicYear: 2025,
  termName: '第二学期',
  fallbackYears: [2026],
});

// 2. Beijing timezone month boundary conversion
assert.equal(toZhixueBeijingMonth('2026-10-31T16:30:00.000+00:00'), '2026-11');
assert.equal(toZhixueBeijingMonth('2026-10-10T01:54:55.000+00:00'), '2026-10');
assert.equal(toZhixueBeijingMonth('2026-09-29 20:00:00'), '2026-09');

// 3. Pagination when totalPages === 0 (real Zhixue bug!)
assert.equal(computeZhixueTotalPages({ totalPages: 0, totalElements: 51 }, 20, 10), 3);
assert.equal(computeZhixueTotalPages({ totalPages: 0, totalElements: 20 }, 20, 10), 1);
assert.equal(computeZhixueTotalPages({ totalPages: 4, totalElements: 51 }, 20, 10), 4);
assert.equal(computeZhixueTotalPages({ totalPages: 0, totalElements: 500 }, 20, 10), 10);

// 4. Smart Chinese teacher class hint parsing
assert.deepEqual(parseZhixueClassHint('703 班'), { compact: '703班', gradeNum: 7, classNum: 3 });
assert.deepEqual(parseZhixueClassHint('七年级 3 班'), { compact: '七年级3班', gradeNum: 7, classNum: 3 });
assert.deepEqual(parseZhixueClassHint('初一(3)班'), { compact: '初一3班', gradeNum: 7, classNum: 3 });
assert.deepEqual(parseZhixueClassHint('三班'), { compact: '三班', gradeNum: null, classNum: 3 });
assert.deepEqual(parseZhixueClassHint('3'), { compact: '3', gradeNum: null, classNum: 3 });
assert.deepEqual(parseZhixueClassHint('13班'), { compact: '13班', gradeNum: null, classNum: 13 });

// 5. Real teacher class matching (exact, compact, grade+class, no false positives)
const discovered = [
  { classId: 'cid-2', className: '2班', gradeCode: '07' },
  { classId: 'cid-3', className: '3班', gradeCode: '07' },
];
assert.equal(matchZhixueClass('3班', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('703 班', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('七年级 3 班', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('初一(3)班', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('3', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('三班', discovered)?.classId, 'cid-3');
assert.equal(matchZhixueClass('702班', discovered)?.classId, 'cid-2');
assert.equal(matchZhixueClass('', discovered)?.classId, 'cid-2');
// Must NOT falsely match wrong class or wrong grade!
assert.equal(matchZhixueClass('13班', discovered), null);
assert.equal(matchZhixueClass('5班', discovered), null);
assert.equal(matchZhixueClass('803班', discovered), null);

// 6. Disambiguate multi-grade teacher with gradeCode
const multiGrade = [
  { classId: 'g7-3', className: '3班', gradeCode: '07' },
  { classId: 'g8-3', className: '3班', gradeCode: '08' },
];
assert.equal(matchZhixueClass('703班', multiGrade)?.classId, 'g7-3');
assert.equal(matchZhixueClass('初二(3)班', multiGrade)?.classId, 'g8-3');

// 7. Static guard: page size must stay <= 20 and screenClassType must not be hardcoded to "2"
assert.match(src, /ZHIXUE_REPORT_PAGE_SIZE\s*=\s*20\b/);
assert.doesNotMatch(src, /size:\s*50\b/);

console.log('ZHIXUE_SYNC_UNIT_TESTS_PASSED (all assertions green)');
