import { useMemo } from 'react';

import type { MobileStudent } from '@/api';
import { useWslhStudentsQuery } from '@/api/wslh/queries';
import type { WslhStudent } from '@/api/wslh/types';
import { useDashboardData } from '@/state/queries';
import { useWslhSession } from '@/state/wslhSession';

export interface UnifiedStudentRow {
  routeId: string;
  name: string;
  className: string;
  no?: number;
  seatNo?: number;
  studentNo?: string;
  tags: string[];
  snippet: string | null;
  wslhStudent: WslhStudent | null;
  edupiStudent: MobileStudent | null;
  source: 'unified' | 'wslh' | 'edupi';
}

function normalizeName(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

function normalizeClass(cls: string | null | undefined): string {
  return String(cls || '')
    .trim()
    .replace(/班$/u, '')
    .toLowerCase();
}

function latestEduPiSnippet(student: MobileStudent | null): string | null {
  if (!student) return null;
  const trajectory = Array.isArray(student.profile?.trajectory) ? student.profile.trajectory : [];
  for (let i = trajectory.length - 1; i >= 0; i -= 1) {
    const item = trajectory[i];
    if (typeof item?.note === 'string' && item.note.trim()) return item.note.trim();
    if (typeof item?.event === 'string' && item.event.trim()) return item.event.trim();
  }
  return null;
}

/**
 * Red Line 3 (Avoid Data Split):
 * When bound to 万事留痕, uses 万事留痕 roster as the authoritative homeroom SSOT
 * and automatically attaches matching EduPi dossier traits/observations/graph without
 * duplicating or overwriting either roster.
 */
export function useUnifiedStudents() {
  const { linked, activeClassName } = useWslhSession();
  const { query: edupiQuery, students: edupiStudents, classes: edupiClasses } = useDashboardData();
  const wslhQuery = useWslhStudentsQuery(linked);

  const unified = useMemo(() => {
    const wslhList = Array.isArray(wslhQuery.data) ? wslhQuery.data : [];

    // Unlinked (or Wslh class has 0 students while EduPi has students): clean EduPi mode
    if (!linked) {
      const rows: UnifiedStudentRow[] = edupiStudents
        .map((st) => {
          const rawTraits = Array.isArray(st.profile?.traits) ? st.profile.traits : [];
          const traits = rawTraits.filter(
            (t): t is string => typeof t === 'string' && t.trim().length > 0,
          );
          return {
            routeId: st.student_id,
            name: st.name?.trim() || '未命名学生',
            className: st.class_name?.trim() || '未分班',
            tags: traits,
            snippet: latestEduPiSnippet(st),
            wslhStudent: null,
            edupiStudent: st,
            source: 'edupi' as const,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
      return { rows, classes: edupiClasses, isWslhPrimary: false };
    }

    // Build lookup map of EduPi students by normalized name (+ class affinity)
    const edupiByName = new Map<string, MobileStudent[]>();
    for (const st of edupiStudents) {
      const key = normalizeName(st.name);
      if (!key) continue;
      const bucket = edupiByName.get(key) ?? [];
      bucket.push(st);
      edupiByName.set(key, bucket);
    }

    const activeClsNorm = normalizeClass(activeClassName);
    const matchedEduPiIds = new Set<string>();
    const mergedWslhRows: UnifiedStudentRow[] = wslhList.map((ws) => {
      const wslhId = ws._id || ws.id || '';
      const candidates = edupiByName.get(normalizeName(ws.name)) ?? [];
      const matchedEduPi =
        candidates.find((c) => normalizeClass(c.class_name) === activeClsNorm) ??
        (candidates.length === 1 ? candidates[0] : null);
      if (matchedEduPi) {
        matchedEduPiIds.add(matchedEduPi.student_id);
      }

      const edupiTraits = Array.isArray(matchedEduPi?.profile?.traits)
        ? matchedEduPi.profile.traits.filter(
            (t): t is string => typeof t === 'string' && t.trim().length > 0,
          )
        : [];
      const wslhTags = Array.isArray(ws.tags)
        ? ws.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
      const mergedTags = Array.from(new Set([...wslhTags, ...edupiTraits]));

      return {
        routeId: `wslh:${wslhId}`,
        name: ws.name?.trim() || '未命名学生',
        className: activeClassName || matchedEduPi?.class_name?.trim() || '当前班级',
        no: ws.no,
        seatNo: ws.seatNo,
        studentNo: ws.studentNo,
        tags: mergedTags,
        snippet:
          latestEduPiSnippet(matchedEduPi) ||
          (ws.seatNo ? `座号 ${ws.seatNo}` : ws.no ? `学号 #${ws.no}` : null),
        wslhStudent: ws,
        edupiStudent: matchedEduPi,
        source: matchedEduPi ? ('unified' as const) : ('wslh' as const),
      };
    });

    // M124 (P1): Preserve ALL other EduPi classes & unmatched native students (WSLH is a helper, never hijacks SSOT!)
    const extraEduPiRows: UnifiedStudentRow[] = edupiStudents
      .filter((st) => !matchedEduPiIds.has(st.student_id))
      .map((st) => {
        const rawTraits = Array.isArray(st.profile?.traits) ? st.profile.traits : [];
        const traits = rawTraits.filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0,
        );
        return {
          routeId: st.student_id,
          name: st.name?.trim() || '未命名学生',
          className: st.class_name?.trim() || '未分班',
          tags: traits,
          snippet: latestEduPiSnippet(st),
          wslhStudent: null,
          edupiStudent: st,
          source: 'edupi' as const,
        };
      });

    const rows = [...mergedWslhRows, ...extraEduPiRows].sort(
      (a, b) => (a.no ?? 999) - (b.no ?? 999) || a.name.localeCompare(b.name, 'zh-CN'),
    );
    const mergedClasses = Array.from(
      new Set([
        ...(activeClassName ? [activeClassName] : []),
        ...edupiClasses,
        ...extraEduPiRows.map((r) => r.className),
      ].filter(Boolean)),
    );

    return {
      rows,
      classes: mergedClasses,
      isWslhPrimary: false,
    };
  }, [activeClassName, edupiClasses, edupiStudents, linked, wslhQuery.data]);

  return {
    ...unified,
    edupiStudents,
    wslhStudents: Array.isArray(wslhQuery.data) ? wslhQuery.data : [],
    isLoading: edupiQuery.isLoading || (linked && wslhQuery.isLoading),
    isRefetching: edupiQuery.isRefetching || (linked && wslhQuery.isRefetching),
    refetch: () => {
      void edupiQuery.refetch();
      if (linked) void wslhQuery.refetch();
    },
  };
}

export function resolveStudentPair(
  routeId: string,
  edupiStudents: MobileStudent[],
  wslhStudents: WslhStudent[],
  activeClassName: string,
): { edupiStudent: MobileStudent | null; wslhStudent: WslhStudent | null } {
  if (routeId.startsWith('wslh:')) {
    const rawId = routeId.slice('wslh:'.length);
    const ws = wslhStudents.find((s) => (s._id || s.id) === rawId) ?? null;
    if (!ws) return { edupiStudent: null, wslhStudent: null };
    const normName = normalizeName(ws.name);
    const normCls = normalizeClass(activeClassName);
    const candidates = edupiStudents.filter((e) => normalizeName(e.name) === normName);
    const matched =
      candidates.find((e) => normalizeClass(e.class_name) === normCls) ??
      (candidates.length === 1 ? candidates[0] : null);
    return { edupiStudent: matched, wslhStudent: ws };
  }

  const edupi = edupiStudents.find((s) => s.student_id === routeId) ?? null;
  if (!edupi) return { edupiStudent: null, wslhStudent: null };
  const normName = normalizeName(edupi.name);
  const ws = wslhStudents.find((s) => normalizeName(s.name) === normName) ?? null;
  return { edupiStudent: edupi, wslhStudent: ws };
}
