import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useWslhSession } from '@/state/wslhSession';

import { wslhApi } from './client';
import type {
  WslhAttendanceStatus,
  WslhFollowUpMethod,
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
};

export function useWslhDashboardQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.dashboard(activeClassId),
    queryFn: () => wslhApi.dashboard.get(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 25_000,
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
    staleTime: 20_000,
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
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.attendance(activeClassId, vars.date, vars.slot) }),
        qc.invalidateQueries({ queryKey: wslhKeys.dashboard(activeClassId) }),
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
    staleTime: 20_000,
  });
}

export function useWslhBehaviorSummaryQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.behaviorSummary(activeClassId),
    queryFn: () => wslhApi.behavior.summary({ classId: activeClassId }),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 30_000,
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
    staleTime: 20_000,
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
    staleTime: 20_000,
  });
}

export function useWslhHomeworkListQuery(enabled = true) {
  const { linked, activeClassId } = useWslhSession();
  return useQuery({
    queryKey: wslhKeys.homeworkList(activeClassId),
    queryFn: () => wslhApi.homework.list(activeClassId),
    enabled: linked && Boolean(activeClassId) && enabled,
    staleTime: 20_000,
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
    onSuccess: async (_d, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: wslhKeys.homeworkList(activeClassId) }),
        qc.invalidateQueries({ queryKey: wslhKeys.homeworkDetail(activeClassId, vars.recordId) }),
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
    staleTime: 20_000,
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
    staleTime: 20_000,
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
    staleTime: 20_000,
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
    staleTime: 30_000,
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
    staleTime: 30_000,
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
