import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import {
  ackReminder,
  addCalendarItem,
  addTimetableSlot,
  captureEducationFact,
  createStudentEvent,
  createTask,
  deleteReminder,
  deleteScheduleItem,
  deleteStudentEvent,
  deleteTaskSoft,
  deleteWorkspaceMcpServer,
  deleteWorkspaceSkill,
  discoverWorkspaceMcpTools,
  fetchAiModelConfig,
  fetchArtifactsList,
  fetchChatSessions,
  fetchClassroomObjects,
  fetchDeletedEducationFacts,
  fetchEducationFacts,
  fetchHarnessState,
  fetchMaterialsList,
  fetchMemoriesList,
  fetchMobileDashboard,
  fetchRemindersList,
  fetchStudentEvents,
  fetchWorkspaceResources,
  moveTaskStage,
  mutateEducationFact,
  restoreMaterialMetadata,
  saveAiModelConfig,
  setExecutionTarget,
  setThinkingLevel,
  setToolPreset,
  toggleWorkspaceMcpServer,
  toggleWorkspaceSkill,
  updateMaterialMetadata,
  updateScheduleItem,
  updateStudentEvent,
  updateStudentProfile,
  updateTaskFields,
  uploadAndIntakeMaterial,
  upsertMemory,
  upsertWorkspaceMcpServer,
  upsertWorkspaceSkill,
  type ClassroomDomain,
  type ExecutionTarget,
  type MobileCalendarItem,
  type MobileDashboardPayload,
  type MobileStudent,
  type MobileTask,
  type MobileTimetableItem,
  type StudentParentNote,
  type TaskStage,
  type ThinkingLevel,
  type ToolPreset,
} from '@/api';
import { getIsoWeekday, getTodayIso } from '@/utils/date';

import { useSession } from './session';

export const queryKeys = {
  dashboard: (workspaceId: string | null) => ['dashboard', workspaceId] as const,
  studentEvents: (workspaceId: string | null, studentId: string) =>
    ['student-events', workspaceId, studentId] as const,
  resources: (workspaceId: string | null, shelf: 'materials' | 'memories') =>
    ['resources', workspaceId, shelf] as const,
  materials: (workspaceId: string | null) => ['materials', workspaceId] as const,
  memories: (workspaceId: string | null) => ['memories', workspaceId] as const,
  facts: (workspaceId: string | null) => ['facts', workspaceId] as const,
  deletedFacts: (workspaceId: string | null) => ['deleted-facts', workspaceId] as const,
  classroom: (workspaceId: string | null, domain: ClassroomDomain) =>
    ['classroom', workspaceId, domain] as const,
  aiModelConfig: (workspaceId: string | null) => ['ai-model-config', workspaceId] as const,
  harness: (workspaceId: string | null) => ['harness', workspaceId] as const,
  chatSessions: (workspaceId: string | null) => ['chat-sessions', workspaceId] as const,
  workspaceStudentEvents: (workspaceId: string | null) =>
    ['workspace-student-events', workspaceId] as const,
  reminders: (workspaceId: string | null) => ['reminders', workspaceId] as const,
  artifacts: (workspaceId: string | null, taskId?: string) =>
    ['artifacts', workspaceId, taskId || 'all'] as const,
};

export function useDashboardQuery() {
  const { workspaceId, phase } = useSession();

  return useQuery({
    queryKey: queryKeys.dashboard(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchMobileDashboard(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId),
    staleTime: 60_000,
  });
}

export function useDashboardData() {
  const query = useDashboardQuery();
  const todayIso = getTodayIso();
  const todayWeekday = getIsoWeekday();

  const derived = useMemo(() => {
    const students: MobileStudent[] = query.data?.students ?? [];
    const tasks: MobileTask[] = query.data?.tasks ?? [];
    const calendar: MobileCalendarItem[] = query.data?.calendar ?? [];
    const timetable: MobileTimetableItem[] = query.data?.timetable ?? [];

    const pendingTasks = tasks
      .filter((task) => task.stage !== 'done')
      .sort((a, b) => {
        const dueA = a.due_date || '9999-12-31';
        const dueB = b.due_date || '9999-12-31';
        if (dueA !== dueB) return dueA.localeCompare(dueB);
        return a.title.localeCompare(b.title, 'zh-CN');
      });

    const reviewTasks = pendingTasks.filter((task) => task.stage === 'review');

    const todayTimetable = timetable
      .filter((slot) => slot.day_of_week === todayWeekday)
      .sort((a, b) => (a.period ?? 99) - (b.period ?? 99));

    const sortedTimetable = [...timetable].sort((a, b) => {
      const dayDiff = (a.day_of_week ?? 99) - (b.day_of_week ?? 99);
      if (dayDiff !== 0) return dayDiff;
      return (a.period ?? 99) - (b.period ?? 99);
    });

    const upcomingCalendar = calendar
      .filter((item) => {
        const end = item.end_date || item.date;
        return Boolean(end && end >= todayIso);
      })
      .sort((a, b) => {
        const dateA = a.date || '9999-12-31';
        const dateB = b.date || '9999-12-31';
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        return a.name.localeCompare(b.name, 'zh-CN');
      });

    const classSet = new Set<string>();
    for (const student of students) {
      classSet.add(student.class_name?.trim() || '未分班');
    }
    const classes = Array.from(classSet).sort((a, b) => a.localeCompare(b, 'zh-CN'));

    return {
      students,
      tasks,
      pendingTasks,
      reviewTasks,
      calendar,
      upcomingCalendar,
      timetable: sortedTimetable,
      todayTimetable,
      classes,
    };
  }, [query.data, todayIso, todayWeekday]);

  return {
    query,
    ...derived,
  };
}

export function useStudentEventsQuery(studentId: string) {
  const { workspaceId, phase } = useSession();

  return useQuery({
    queryKey: queryKeys.studentEvents(workspaceId, studentId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchStudentEvents(workspaceId, { studentId, limit: 50 });
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && Boolean(studentId),
    staleTime: 30_000,
  });
}

export function useResourcesQuery(shelf: 'materials' | 'memories', enabled = true) {
  const { workspaceId, phase } = useSession();

  return useQuery({
    queryKey: queryKeys.resources(workspaceId, shelf),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchWorkspaceResources(workspaceId, shelf);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 60_000,
  });
}

export function useMaterialsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.materials(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchMaterialsList(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useMemoriesQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.memories(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchMemoriesList(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useFactsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.facts(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchEducationFacts(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useDeletedFactsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.deletedFacts(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchDeletedEducationFacts(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useClassroomObjectsQuery(domain: ClassroomDomain, enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.classroom(workspaceId, domain),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassroomObjects(workspaceId, domain);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

// =============================================================================
// Mutations (Real Cloud Persistence + Optimistic UI + Cache Invalidation)
// =============================================================================

export function useCreateTaskMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: { title: string; dueDate?: string | null; note?: string | null }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return createTask(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useMoveTaskStageMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      taskId: string;
      toStage: TaskStage;
      expectedRevision: number;
      note?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return moveTaskStage(workspaceId, params);
    },
    onMutate: async (variables) => {
      const key = queryKeys.dashboard(workspaceId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<MobileDashboardPayload>(key);
      if (previous) {
        queryClient.setQueryData<MobileDashboardPayload>(key, {
          ...previous,
          tasks: previous.tasks.map((task) =>
            task.task_id === variables.taskId
              ? {
                  ...task,
                  stage: variables.toStage,
                  revision: task.revision + 1,
                }
              : task,
          ),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.dashboard(workspaceId), context.previous);
      }
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useCreateStudentEventMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      studentIds: string[];
      kind: 'learning' | 'interaction';
      summary: string;
      topic?: string | null;
      observedOn?: string | null;
      className?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return createStudentEvent(workspaceId, params);
    },
    onSuccess: async (_data, variables) => {
      await Promise.all([
        ...variables.studentIds.map((sid) =>
          queryClient.invalidateQueries({ queryKey: queryKeys.studentEvents(workspaceId, sid) }),
        ),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
    },
  });
}

export function useUpdateStudentEventMutation(studentId: string) {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      eventId: string;
      expectedRevision: number;
      summary?: string;
      topic?: string | null;
      observedOn?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return updateStudentEvent(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.studentEvents(workspaceId, studentId),
      });
    },
  });
}

export function useDeleteStudentEventMutation(studentId: string) {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: { eventId: string; expectedRevision: number }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteStudentEvent(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.studentEvents(workspaceId, studentId),
      });
    },
  });
}

export function useUpsertMemoryMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: { memoryId?: string; category: string; content: string }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return upsertMemory(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.resources(workspaceId, 'memories') }),
      ]);
    },
  });
}

export function useUploadMaterialMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      title: string;
      fileName: string;
      contentType: string;
      fileUri: string;
      kind?: string;
      subject?: string | null;
      classId?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return uploadAndIntakeMaterial(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.materials(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.resources(workspaceId, 'materials') }),
      ]);
    },
  });
}

export function useUpdateMaterialMetadataMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      materialId: string;
      expectedRevision: number;
      patch: {
        title?: string;
        kind?: string;
        subject?: string | null;
        class_id?: string | null;
      };
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return updateMaterialMetadata(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.materials(workspaceId) });
    },
  });
}

export function useRestoreMaterialMetadataMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      materialId: string;
      expectedRevision: number;
      versionId: string;
      versionSide?: 'before' | 'after';
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return restoreMaterialMetadata(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.materials(workspaceId) });
    },
  });
}

export function useMutateFactMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof mutateEducationFact>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return mutateEducationFact(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.facts(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.deletedFacts(workspaceId) }),
      ]);
    },
  });
}

export function useCaptureFactMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof captureEducationFact>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return captureEducationFact(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.facts(workspaceId) });
    },
  });
}

export function useAddCalendarItemMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof addCalendarItem>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return addCalendarItem(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useAddTimetableSlotMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof addTimetableSlot>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return addTimetableSlot(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useAiModelConfigQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.aiModelConfig(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchAiModelConfig(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useSaveAiModelConfigMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof saveAiModelConfig>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return saveAiModelConfig(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.aiModelConfig(workspaceId) });
    },
  });
}

export function useRemindersQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.reminders(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchRemindersList(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 20_000,
  });
}

export function useAckReminderMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { reminderId: string; acknowledged?: boolean }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return ackReminder(workspaceId, params.reminderId, params.acknowledged);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.reminders(workspaceId) });
    },
  });
}

export function useDeleteReminderMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reminderId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteReminder(workspaceId, reminderId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.reminders(workspaceId) });
    },
  });
}

export function useArtifactsQuery(taskId?: string, enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.artifacts(workspaceId, taskId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchArtifactsList(workspaceId, taskId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useUpdateTaskMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof updateTaskFields>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return updateTaskFields(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useDeleteTaskMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { taskId: string; expectedRevision?: number }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteTaskSoft(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useUpdateScheduleItemMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof updateScheduleItem>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return updateScheduleItem(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useDeleteScheduleItemMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inputId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteScheduleItem(workspaceId, inputId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useUpdateStudentProfileMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      studentId: string;
      expectedRevision?: number;
      name?: string;
      className?: string;
      traits?: string[];
      parentNotes?: StudentParentNote[];
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return updateStudentProfile(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useWorkspaceStudentEventsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.workspaceStudentEvents(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchStudentEvents(workspaceId, { limit: 60 });
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

export function useChatSessionsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.chatSessions(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchChatSessions(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 15_000,
  });
}

export function useHarnessQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.harness(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchHarnessState(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 20_000,
  });
}

export function useSetToolPresetMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preset: ToolPreset) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return setToolPreset(workspaceId, preset);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useSetThinkingLevelMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (level: ThinkingLevel) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return setThinkingLevel(workspaceId, level);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.chatSessions(workspaceId) }),
      ]);
    },
  });
}

export function useSetExecutionTargetMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (target: ExecutionTarget) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return setExecutionTarget(workspaceId, target);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.chatSessions(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.aiModelConfig(workspaceId) }),
      ]);
    },
  });
}

export function useUpsertSkillMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof upsertWorkspaceSkill>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return upsertWorkspaceSkill(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useToggleSkillMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { skillId: string; enabled: boolean }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return toggleWorkspaceSkill(workspaceId, params.skillId, params.enabled);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useDeleteSkillMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (skillId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteWorkspaceSkill(workspaceId, skillId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useUpsertMcpServerMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof upsertWorkspaceMcpServer>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return upsertWorkspaceMcpServer(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useDiscoverMcpToolsMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (serverId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return discoverWorkspaceMcpTools(workspaceId, serverId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useToggleMcpServerMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { serverId: string; enabled: boolean }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return toggleWorkspaceMcpServer(workspaceId, params.serverId, params.enabled);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}

export function useDeleteMcpServerMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (serverId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteWorkspaceMcpServer(workspaceId, serverId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
    },
  });
}
