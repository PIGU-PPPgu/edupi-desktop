import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useWslhSession } from '@/state/wslhSession';

import { wslhApi } from './client';
import type {
  WslhAttendanceStatus,
  WslhFollowUpMethod,
  WslhGrowthReviewContent,
  WslhPeStatus,
  WslhPraiseCategory,
  WslhRiskLevel,
  WslhRiskStatus,
  WslhStudentTaskStatus,
  WslhTaskType,
} from './types';

export const wslhKeys = {
  all: ['wslh'] as const,
  dashboard: (classId: string) => ['wslh', 'dashboard', classId] as const,
  students: (classId: string) => ['wslh', 'students', classId] as const,
  studentProfile: (classId: string, studentId: string) =>
    ['wslh', 'student-profile', classId, studentId] as const,
  attendance: (classId: string, date: string, slot: 'am' | 'pm') =>
    ['wslh', 'attendance', classId, date, slot] as const,
  behaviorRules: (classId: string) => ['wslh', 'behavior-rules', classId] as const,
  behaviorList: (classId: string, studentId?: string) =>
    ['wslh', 'behavior-list', classId, studentId || 'all'] as const,
  behaviorSummary: (classId: string) => ['wslh', 'behavior-summary', classId] as const,
  moments: (classId: string) => ['wslh', 'moments', classId] as const,
  recordings: (classId: string) => ['wslh', 'recordings', classId] as const,
  homeworkList: (classId: string) => ['wslh', 'homework-list', classId] as const,
  homeworkDetail: (classId: string, recordId: string) =>
    ['wslh', 'homework-detail', classId, recordId] as const,
  riskStats: (classId: string) => ['wslh', 'risk-stats', classId] as const,
  risks: (classId: string) => ['wslh', 'risks', classId] as const,
  riskDetail: (classId: string, riskId: string) =>
    ['wslh', 'risk-detail', classId, riskId] as const,
  followups: (classId: string, status: 'open' | 'closed') =>
    ['wslh', 'followups', classId, status] as const,
  tasks: (classId: string) => ['wslh', 'tasks', classId] as const,
  taskDetail: (classId: string, taskId: string) =>
    ['wslh', 'task-detail', classId, taskId] as const,
  notices: ['wslh', 'notices'] as const,
  schedule: (classId: string, year: number, month: number) =>
    ['wslh', 'schedule', classId, year, month] as const,
  seating: (classId: string) => ['wslh', 'seating', classId] as const,
  dutyToday: (classId: string) => ['wslh', 'duty-today', classId] as const,
  dutySchedule: (classId: string) => ['wslh', 'duty-schedule', classId] as const,
  peList: (classId: string, date?: string) => ['wslh', 'pe-list', classId, date || 'all'] as const,
  peSemesterStat: (classId: string) => ['wslh', 'pe-stat', classId] as const,
  praiseList: (classId: string) => ['wslh', 'praise-list', classId] as const,
  praiseStats: (classId: string) => ['wslh', 'praise-stats', classId] as const,
  grades: (classId: string) => ['wslh', 'grades', classId] as const,
  shopOverview: (classId: string) => ['wslh', 'shop-overview', classId] as const,
  shopProducts: (classId: string) => ['wslh', 'shop-products', classId] as const,
  shopOrders: (classId: string, status?: string) =>
    ['wslh', 'shop-orders', classId, status || 'all'] as const,
  classTimetable: (classId: string) => ['wslh', 'class-timetable', classId] as const,
  heartbeat: (classId: string) => ['wslh', 'heartbeat', classId] as const,
  mobileReminders: (classId: string) => ['wslh', 'mobile-reminders', classId] as const,
  fileUrls: (key: string) => ['wslh', 'file-urls', key] as const,
  growthReports: (classId: string) => ['wslh', 'growth-reports', classId] as const,
  growthPreflight: (classId: string, termId?: string) =>
    ['wslh', 'growth-preflight', classId, termId || 'current'] as const,
  growthReviews: (classId: string, jobId: string) =>
    ['wslh', 'growth-reviews', classId, jobId] as const,
  growthFiles: (classId: string, jobId: string) =>
    ['wslh', 'growth-files', classId, jobId] as const,
  studentTimeline: (classId: string, studentId: string, filter: string) =>
    ['wslh', 'student-timeline', classId, studentId, filter] as const,
  classReports: (classId: string) => ['wslh', 'class-reports', classId] as const,
};

export function useWslhDashboardQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.dashboard(activeClassId),
    queryFn: () => wslhApi.dashboard.get(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhStudentsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.students(activeClassId),
    queryFn: () => wslhApi.students.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhStudentProfileQuery(studentId: string | null, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.studentProfile(activeClassId, studentId || ''),
    queryFn: () => wslhApi.students.profile(studentId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(studentId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhAttendanceQuery(date: string, slot: 'am' | 'pm', enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.attendance(activeClassId, date, slot),
    queryFn: () => wslhApi.attendance.get({ classId: activeClassId, date, slot }),
    enabled: linked && Boolean(activeClassId) && Boolean(date) && enabled,
    staleTime: 15_000,
  });
}

export function useWslhSubmitAttendanceMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      date: string;
      slot: 'am' | 'pm';
      statusMap: Record<string, WslhAttendanceStatus>;
      remarkMap?: Record<string, string>;
    }) => wslhApi.attendance.submit({ classId: activeClassId, ...params }),
    onSuccess: async (res, vars) => {
      const attKey = wslhKeys.attendance(activeClassId, vars.date, vars.slot);
      // Immediately patch local attendance cache to submitted:true so UI badges & cards resolve in 0ms
      qc.setQueryData<
        { _id?: string; studentId?: string; status?: WslhAttendanceStatus; remark?: string; submitted?: boolean }[]
      >(attKey, (prev) => {
        if (!Array.isArray(prev) || prev.length === 0) {
          return Object.entries(vars.statusMap).map(([sid, status]) => ({
            _id: sid,
            studentId: sid,
            status,
            remark: vars.remarkMap?.[sid] || '',
            submitted: true,
          }));
        }
        return prev.map((row) => {
          const sid = row.studentId || row._id || '';
          return {
            ...row,
            status: (sid && vars.statusMap[sid]) || row.status || 'present',
            remark: sid && vars.remarkMap?.[sid] !== undefined ? vars.remarkMap[sid] : row.remark,
            submitted: Boolean(res?.recordId) || res?.changed !== false || row.submitted || true,
          };
        });
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: attKey }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.heartbeat(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.mobileReminders(activeClassId) }),
      ]);
    },
  });
}

export function useWslhBehaviorRulesQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.behaviorRules(activeClassId),
    queryFn: () => wslhApi.behavior.rules(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 120_000,
  });
}

export function useWslhBehaviorListQuery(studentId?: string, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.behaviorList(activeClassId, studentId),
    queryFn: () => wslhApi.behavior.list({ classId: activeClassId, studentId, limit: 40 }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhBehaviorSummaryQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.behaviorSummary(activeClassId),
    queryFn: () => wslhApi.behavior.summary({ classId: activeClassId }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhCreateBehaviorMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentIds: string[];
      behaviorKey: string;
      behaviorLabel: string;
      points: number;
      fact?: string;
      occurredAt: string;
      requestToken?: string;
    }) => wslhApi.behavior.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wslh', 'behavior-list', activeClassId] }),
        qc.invalidateQueries({ queryKey: wslhKeys.behaviorSummary(activeClassId) }),
        qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', activeClassId] }),
      ]);
    },
  });
}

export function useWslhVoidBehaviorMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { recordId: string; reason: string; expectedVersion?: number }) =>
      wslhApi.behavior.void({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wslh', 'behavior-list', activeClassId] }),
        qc.invalidateQueries({ queryKey: wslhKeys.behaviorSummary(activeClassId) }),
      ]);
    },
  });
}

export function useWslhMomentsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.moments(activeClassId),
    queryFn: () => wslhApi.moments.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhAddMomentMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      content: string;
      tag?: string;
      images?: string[];
      studentId?: string;
      studentName?: string;
      requestToken?: string;
    }) => wslhApi.moments.add({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.moments(activeClassId) }),
        qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', activeClassId] }),
      ]);
    },
  });
}

export function useWslhRecordingsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.recordings(activeClassId),
    queryFn: () => wslhApi.recordings.list(),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhHomeworkListQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.homeworkList(activeClassId),
    queryFn: () => wslhApi.homework.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhHomeworkDetailQuery(recordId: string | null, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.homeworkDetail(activeClassId, recordId || ''),
    queryFn: () => wslhApi.homework.detail(recordId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(recordId) && enabled,
    staleTime: 10_000,
  });
}

export function useWslhCreateHomeworkMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { title: string; subject?: string; date: string; deadline?: string }) =>
      wslhApi.homework.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.homeworkList(activeClassId) });
    },
  });
}

export function useWslhSubmitHomeworkMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      recordId: string;
      statusMap: Record<string, string>;
      remarkMap?: Record<string, string>;
      expectedVersion?: number;
    }) => wslhApi.homework.submit({ classId: activeClassId, ...params }),
    onSuccess: async (res, vars) => {
      // Patch detail cache version & statusMap in-place so rapid auto-saves never flicker or lose taps
      const detailKey = wslhKeys.homeworkDetail(activeClassId, vars.recordId);
      qc.setQueryData<{
        record?: { version?: number; statusMap?: Record<string, string>; summary?: Record<string, number> };
        details?: { _id: string; status?: string; remark?: string }[];
      }>(detailKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          record: prev.record
            ? {
                ...prev.record,
                statusMap: vars.statusMap,
                ...(res?.summary ? { summary: res.summary } : {}),
                ...(typeof res?.version === 'number' ? { version: res.version } : {}),
              }
            : prev.record,
          details: Array.isArray(prev.details)
            ? prev.details.map((row) => ({
                ...row,
                status: vars.statusMap[row._id] ?? row.status,
                remark: vars.remarkMap?.[row._id] ?? row.remark,
              }))
            : prev.details,
        };
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.homeworkList(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhRisksQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.risks(activeClassId),
    queryFn: () => wslhApi.risk.list({ classId: activeClassId }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhRiskDetailQuery(riskId: string | null, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.riskDetail(activeClassId, riskId || ''),
    queryFn: () => wslhApi.risk.detail(riskId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(riskId) && enabled,
    staleTime: 15_000,
  });
}

export function useWslhCreateRiskMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentId: string;
      studentName: string;
      level: WslhRiskLevel;
      type: string;
      title: string;
      reason: string;
    }) => wslhApi.risk.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.risks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhAddRiskRecordMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      riskId: string;
      recordAction: string;
      content: string;
      attachments?: { type: 'image' | 'audio'; url: string; name?: string }[];
    }) => wslhApi.risk.addRecord({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.risks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.riskDetail(activeClassId, vars.riskId) }),
      ]);
    },
  });
}

export function useWslhUpdateRiskStatusMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { riskId: string; status: WslhRiskStatus; note?: string }) =>
      wslhApi.risk.updateStatus({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.risks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.riskDetail(activeClassId, vars.riskId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhFollowupsQuery(status: 'open' | 'closed' = 'open', enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.followups(activeClassId, status),
    queryFn: () => wslhApi.followup.list({ classId: activeClassId, status }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhCreateFollowupMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentId?: string;
      studentName: string;
      reason: string;
      priority?: 'low' | 'medium' | 'high';
    }) => wslhApi.followup.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wslh', 'followups', activeClassId] }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhUpdateFollowupMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      followupId: string;
      note: string;
      method: WslhFollowUpMethod;
      close: boolean;
    }) => wslhApi.followup.update({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wslh', 'followups', activeClassId] }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhTasksQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.tasks(activeClassId),
    queryFn: () => wslhApi.task.list({ classId: activeClassId, filter: 'all' }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhTaskDetailQuery(taskId: string | null, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.taskDetail(activeClassId, taskId || ''),
    queryFn: () => wslhApi.task.detail(taskId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(taskId) && enabled,
    staleTime: 10_000,
  });
}

export function useWslhCreateClassTaskMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { type: WslhTaskType; title: string; desc: string; deadline?: string }) =>
      wslhApi.task.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.tasks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhUpdateTaskStudentMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      taskId: string;
      studentId: string;
      status: WslhStudentTaskStatus;
    }) => wslhApi.task.updateStatus({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.tasks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.taskDetail(activeClassId, vars.taskId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhBatchTaskStudentsMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      taskId: string;
      studentIds: string[];
      status: WslhStudentTaskStatus;
    }) => wslhApi.task.batchUpdate({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.tasks(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.taskDetail(activeClassId, vars.taskId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
      ]);
    },
  });
}

export function useWslhNoticesQuery(enabled = true) {
  const { linked } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.notices,
    queryFn: () => wslhApi.notices.list(),
    enabled: linked && enabled,
    staleTime: 180_000,
  });
}

export function useWslhSaveNoticeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      id?: string;
      version?: number;
      title: string;
      content: string;
      category?: string;
    }) => wslhApi.notices.save(params),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.notices });
    },
  });
}

export function useWslhDeleteNoticeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { id: string; version: number }) =>
      wslhApi.notices.delete(params.id, params.version),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.notices });
    },
  });
}

export function useWslhScheduleQuery(year: number, month: number, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.schedule(activeClassId, year, month),
    queryFn: () => wslhApi.schedule.list({ classId: activeClassId, year, month }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhAddScheduleItemMutation(year: number, month: number) {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (item: {
      title: string;
      date: string;
      month?: number;
      type?: string;
      description?: string;
      location?: string;
    }) =>
      wslhApi.schedule.addItem({
        classId: activeClassId,
        item: {
          ...item,
          month: item.month ?? month,
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.schedule(activeClassId, year, month) });
    },
  });
}

export function useWslhDeleteScheduleItemMutation(year: number, month: number) {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => wslhApi.schedule.deleteItem(id, activeClassId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.schedule(activeClassId, year, month) });
    },
  });
}

// === Tier 1 Native Homeroom Module Queries (Build 10) ===

export function useWslhSeatingQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.seating(activeClassId),
    queryFn: () => wslhApi.seating.context(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhSwapSeatMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { studentIdA: string; studentIdB: string }) =>
      wslhApi.seating.swap({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.seating(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.students(activeClassId) }),
      ]);
    },
  });
}

export function useWslhDutyTodayQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.dutyToday(activeClassId),
    queryFn: () => wslhApi.duty.getToday(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhDutyScheduleQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.dutySchedule(activeClassId),
    queryFn: () => wslhApi.duty.schedule({ classId: activeClassId, weeks: 2 }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhMarkDutyCompleteMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      date?: string;
      groupId?: string;
      note?: string;
      result?: 'qualified' | 'rework';
    }) => wslhApi.duty.markComplete({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      qc.setQueryData<Record<string, unknown> | undefined>(
        wslhKeys.dutyToday(activeClassId),
        (prev) =>
          prev
            ? {
                ...prev,
                todayLog: {
                  ...((prev.todayLog as Record<string, unknown>) || {}),
                  result: vars.result || 'qualified',
                  note: vars.note || '',
                  completedAt: new Date().toISOString(),
                },
              }
            : prev,
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.dutyToday(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dutySchedule(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.heartbeat(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.mobileReminders(activeClassId) }),
      ]);
    },
  });
}

export function useWslhAdjustDutyMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      date: string;
      originalStudentId: string;
      substituteStudentId: string;
      reason?: string;
    }) => wslhApi.duty.adjust({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.dutyToday(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dutySchedule(activeClassId) }),
      ]);
    },
  });
}

export function useWslhPeListQuery(date?: string, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.peList(activeClassId, date),
    queryFn: () => wslhApi.pe.list({ classId: activeClassId, ...(date ? { date } : {}) }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhPeSemesterStatQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.peSemesterStat(activeClassId),
    queryFn: () => wslhApi.pe.semesterStat({ classId: activeClassId }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhSubmitPeMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      date: string;
      sessionLabel?: string;
      statusMap: Record<string, WslhPeStatus>;
      remarkMap?: Record<string, string>;
    }) => wslhApi.pe.submit({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.peList(activeClassId, vars.date) }),
        qc.invalidateQueries({ queryKey: wslhKeys.peList(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.peSemesterStat(activeClassId) }),
      ]);
    },
  });
}

export function useWslhPraiseListQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.praiseList(activeClassId),
    queryFn: () => wslhApi.praise.list({ classId: activeClassId, limit: 40 }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhPraiseStatsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.praiseStats(activeClassId),
    queryFn: () => wslhApi.praise.stats(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhCreatePraiseMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentIds: string[];
      category: WslhPraiseCategory;
      fact: string;
      occurredAt: string;
      includeInGrowthReport?: boolean;
    }) => wslhApi.praise.create({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.praiseList(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.praiseStats(activeClassId) }),
        qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', activeClassId] }),
      ]);
    },
  });
}

export function useWslhGradesQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.grades(activeClassId),
    queryFn: () => wslhApi.grades.listImports(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhShopOverviewQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.shopOverview(activeClassId),
    queryFn: () => wslhApi.shop.overview(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhShopProductsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.shopProducts(activeClassId),
    queryFn: () => wslhApi.shop.products(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhShopOrdersQuery(
  status?: 'pending' | 'delivered' | 'cancelled',
  enabled = true,
) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.shopOrders(activeClassId, status),
    queryFn: () => wslhApi.shop.orders(activeClassId, status),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhUpdateShopOrderMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { orderId: string; operation: 'deliver' | 'cancel' }) =>
      wslhApi.shop.updateOrder(activeClassId, params.orderId, params.operation),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.shopOverview(activeClassId) }),
        qc.invalidateQueries({ queryKey: ['wslh', 'shop-orders', activeClassId] }),
        qc.invalidateQueries({ queryKey: wslhKeys.shopProducts(activeClassId) }),
      ]);
    },
  });
}

export function useWslhSaveShopProductMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      productId?: string;
      name: string;
      points: number;
      stock: number;
      description?: string;
      active?: boolean;
      expectedVersion?: number;
    }) => wslhApi.shop.saveProduct({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.shopOverview(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.shopProducts(activeClassId) }),
      ]);
    },
  });
}

export function useWslhClassTimetableQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.classTimetable(activeClassId),
    queryFn: () => wslhApi.timetable.get(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 120_000,
  });
}

// === L4 Proactive Heartbeat & Mobile Reminders ===

export function useWslhHeartbeatQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.heartbeat(activeClassId),
    queryFn: () => wslhApi.heartbeat.list({ classId: activeClassId, status: 'active' }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 45_000,
  });
}

export function useWslhGenerateHeartbeatMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => wslhApi.heartbeat.generate({ classId: activeClassId }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.heartbeat(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.mobileReminders(activeClassId) }),
      ]);
    },
  });
}

export function useWslhResolveHeartbeatMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { itemId: string; status: 'resolved' | 'dismissed'; reason?: string }) =>
      wslhApi.heartbeat.resolve({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.heartbeat(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.mobileReminders(activeClassId) }),
      ]);
    },
  });
}

export function useWslhMobileRemindersQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.mobileReminders(activeClassId),
    queryFn: async () => {
      const res = await wslhApi.mobileReminders.list(activeClassId);
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 45_000,
  });
}

export function useWslhDismissMobileReminderMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => wslhApi.mobileReminders.dismiss(itemId, activeClassId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.mobileReminders(activeClassId) });
    },
  });
}

// === Build 12: File URLs, Roster CRUD, Growth Reports & Class Reports ===

export function useWslhFileUrlsQuery(fileIds: string[], enabled = true) {
  const { linked } = useWslhSession();
  const key = fileIds.join('|');
  return useQuery({
    queryKey: wslhKeys.fileUrls(key),
    queryFn: async () => {
      const list = await wslhApi.uploads.getFileUrls(fileIds);
      const map: Record<string, string> = {};
      for (const item of list) {
        if (item.fileID && item.url) map[item.fileID] = item.url;
      }
      return map;
    },
    enabled: linked && fileIds.length > 0 && enabled,
    staleTime: 20 * 60_000,
  });
}

export function useWslhAddStudentMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      name: string;
      no: number;
      seatNo?: number;
      studentNo?: string;
      gender?: string;
      parentName?: string;
      parentPhone?: string;
      tags?: string[];
    }) => wslhApi.students.add({ classId: activeClassId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.students(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.seating(activeClassId) }),
      ]);
    },
  });
}

export function useWslhUpdateStudentMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentId: string;
      name?: string;
      no?: number;
      seatNo?: number;
      studentNo?: string;
      gender?: string;
      parentName?: string;
      parentPhone?: string;
      tags?: string[];
    }) => wslhApi.students.update({ classId: activeClassId, ...params }),
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.students(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.studentProfile(activeClassId, vars.studentId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.seating(activeClassId) }),
      ]);
    },
  });
}

export function useWslhDeleteStudentMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (studentId: string) => wslhApi.students.delete(studentId, activeClassId),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.students(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.seating(activeClassId) }),
      ]);
    },
  });
}

export function useWslhGrowthReportsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.growthReports(activeClassId),
    queryFn: () => wslhApi.growthReport.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}

export function useWslhGrowthReviewsQuery(jobId: string | null, enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.growthReviews(activeClassId, jobId || ''),
    queryFn: () => wslhApi.growthReport.reviews(jobId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(jobId) && enabled,
    staleTime: 15_000,
  });
}

export function useWslhUpdateGrowthReviewMutation(jobId: string) {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentId: string;
      revision: number;
      content: WslhGrowthReviewContent;
    }) => wslhApi.growthReport.updateReview({ classId: activeClassId, jobId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.growthReviews(activeClassId, jobId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) }),
      ]);
    },
  });
}

export function useWslhConfirmGrowthReviewMutation(jobId: string) {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { studentId: string; revision: number }) =>
      wslhApi.growthReport.confirmReview({ classId: activeClassId, jobId, ...params }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.growthReviews(activeClassId, jobId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) }),
      ]);
    },
  });
}

export function useWslhBatchConfirmGrowthReviewsMutation(jobId: string) {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (studentIds?: string[]) =>
      wslhApi.growthReport.batchConfirm({ classId: activeClassId, jobId, studentIds }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.growthReviews(activeClassId, jobId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) }),
      ]);
    },
  });
}

export function useWslhPublishGrowthReportMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => wslhApi.growthReport.publish(jobId, activeClassId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) });
    },
  });
}

export function useWslhGrowthPreflightQuery(enabled = false, termId?: string) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.growthPreflight(activeClassId, termId),
    queryFn: () => wslhApi.growthReport.preflight({ classId: activeClassId, termId }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhGrowthFilesQuery(jobId: string | null, enabled = false) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.growthFiles(activeClassId, jobId || ''),
    queryFn: () => wslhApi.growthReport.files(jobId!, activeClassId),
    enabled: linked && Boolean(activeClassId) && Boolean(jobId) && enabled,
    staleTime: 30_000,
  });
}

export function useWslhCreateGrowthReportMutation() {
  const { activeClassId, activeClassName } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params?: { termId?: string }) =>
      wslhApi.growthReport.create({
        classId: activeClassId,
        className: activeClassName || undefined,
        termId: params?.termId,
        requestToken: `edupi_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) });
    },
  });
}

export function useWslhProcessGrowthReportMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { jobId: string; resume?: boolean }) =>
      wslhApi.growthReport.process({ classId: activeClassId, ...params }),
    onSuccess: async (_data, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.growthReviews(activeClassId, vars.jobId) }),
      ]);
    },
  });
}

export function useWslhCancelGrowthReportMutation() {
  const { activeClassId } = useWslhSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => wslhApi.growthReport.cancel(jobId, activeClassId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: wslhKeys.growthReports(activeClassId) });
    },
  });
}

export function useWslhStudentTimelineQuery(
  studentId: string | null,
  filter: 'all' | 'positive' | 'attendance_participation' | 'class_participation' | 'risk_support' = 'all',
  enabled = true,
) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.studentTimeline(activeClassId, studentId || '', filter),
    queryFn: () =>
      wslhApi.studentTimeline.list({
        classId: activeClassId,
        studentId: studentId!,
        filter,
        limit: 50,
      }),
    enabled: linked && Boolean(activeClassId) && Boolean(studentId) && enabled,
    staleTime: 60_000,
  });
}

export function useWslhClassReportsQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.classReports(activeClassId),
    queryFn: () => wslhApi.classReport.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 180_000,
  });
}
