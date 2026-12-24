import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import {
  ackAllReminders,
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
  deleteWorkspaceConnector,
  deleteWorkspaceMcpServer,
  deleteWorkspaceSkill,
  discoverWorkspaceMcpTools,
  executeWorkspaceConnectorAction,
  fetchAgentMemoryGovernance,
  fetchAiModelConfig,
  fetchArtifactsList,
  fetchChatSessions,
  fetchVoiceModelConfig,
  fetchClassroomObjects,
  fetchClassroomProfile,
  fetchClassroomRecordings,
  fetchClassroomStandards,
  fetchDeletedEducationFacts,
  fetchDocumentTemplates,
  fetchEducationFacts,
  fetchClassTrendsAndPreClass,
  fetchClassZeroNameDigest,
  fetchFusedStudentGraph,
  fetchProactiveTransparency,
  fetchStudentRemediation,
  gradePhotoToGraphApi,
  mutateAgentMemoryApi,
  mutateProactiveRuleApi,
  fetchHarnessState,
  fetchL4Cockpit,
  fetchMaterialsList,
  fetchMemoriesList,
  fetchMobileDashboard,
  fetchRemindersList,
  fetchStudentEvents,
  fetchWorkspaceConnectors,
  fetchWorkspaceResources,
  moveTaskStage,
  mutateEducationFact,
  restoreMaterialMetadata,
  runL4Dream,
  saveAiModelConfig,
  saveDeliverableSpecApi,
  saveL4Policy,
  saveVoiceModelConfig,
  setExecutionTarget,
  setThinkingLevel,
  setToolPreset,
  submitClassroomProfileFeedback,
  submitGraphBatchNote,
  submitL4InsightFeedback,
  submitL4OpportunityFeedback,
  testWorkspaceConnector,
  toggleWorkspaceConnector,
  toggleWorkspaceMcpServer,
  toggleWorkspaceSkill,
  updateMaterialMetadata,
  updateScheduleItem,
  updateStudentEvent,
  updateStudentProfile,
  updateTaskFields,
  uploadAndIntakeMaterial,
  upsertMemory,
  upsertWorkspaceConnector,
  upsertWorkspaceMcpServer,
  upsertWorkspaceSkill,
  type AgentMemoryMutatePayload,
  type ClassroomDomain,
  type ExecutionTarget,
  type GraphBatchNoteEntry,
  type MobileCalendarItem,
  type MobileDashboardPayload,
  type MobileStudent,
  type MobileTask,
  type MobileTimetableItem,
  type ReminderRecord,
  type StudentParentNote,
  type TaskStage,
  type ThinkingLevel,
  type ToolPreset,
} from '@/api';
import {
  getIsoWeekday,
  getTodayIso,
  sortDatedItemsByProximity,
  sortTasksByProximity,
  splitDatedItemsUpcomingAndPast,
} from '@/utils/date';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import {
  enqueueOfflineOutbox,
  persistFileForOutbox,
} from '@/utils/offlineOutbox';

import { useSession } from './session';

/**
 * Native iOS HIG pull-to-refresh state:
 * ONLY spins the top RefreshControl when the user actively pulls down,
 * NEVER hijacked by background SWR `isRefetching` during tab switches.
 */
export function usePullToRefresh(refetchFn: () => Promise<unknown> | void) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    Promise.resolve()
      .then(() => refetchFn())
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, [refetchFn]);
  return { refreshing, onRefresh };
}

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
  voiceModelConfig: (workspaceId: string | null) => ['voice-model-config', workspaceId] as const,
  harness: (workspaceId: string | null) => ['harness', workspaceId] as const,
  chatSessions: (workspaceId: string | null) => ['chat-sessions', workspaceId] as const,
  workspaceStudentEvents: (workspaceId: string | null) =>
    ['workspace-student-events', workspaceId] as const,
  reminders: (workspaceId: string | null) => ['reminders', workspaceId] as const,
  artifacts: (workspaceId: string | null, taskId?: string) =>
    ['artifacts', workspaceId, taskId || 'all'] as const,
  l4Cockpit: (workspaceId: string | null) => ['l4-cockpit', workspaceId] as const,
  connectors: (workspaceId: string | null) => ['connectors', workspaceId] as const,
  classroomProfile: (workspaceId: string | null) => ['classroom-profile', workspaceId] as const,
  classroomRecordings: (workspaceId: string | null) =>
    ['classroom-recordings', workspaceId] as const,
  classroomStandards: (workspaceId: string | null) =>
    ['classroom-standards', workspaceId] as const,
  documentTemplates: (workspaceId: string | null) =>
    ['document-templates', workspaceId] as const,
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
    const rawTasks: MobileTask[] = query.data?.tasks ?? [];
    const rawCalendar: MobileCalendarItem[] = query.data?.calendar ?? [];
    const timetable: MobileTimetableItem[] = query.data?.timetable ?? [];

    const tasks = sortTasksByProximity(rawTasks, todayIso);
    const pendingTasks = tasks.filter((task) => task.stage !== 'done');
    const reviewTasks = pendingTasks.filter((task) => task.stage === 'review');

    const todayTimetable = timetable
      .filter((slot) => slot.day_of_week === todayWeekday)
      .sort((a, b) => (a.period ?? 99) - (b.period ?? 99));

    const sortedTimetable = [...timetable].sort((a, b) => {
      const dayDiff = (a.day_of_week ?? 99) - (b.day_of_week ?? 99);
      if (dayDiff !== 0) return dayDiff;
      return (a.period ?? 99) - (b.period ?? 99);
    });

    const calendar = sortDatedItemsByProximity(rawCalendar, (item) => item.date, {
      getEnd: (item) => item.end_date,
      getTitle: (item) => item.name,
      todayIso,
    });
    const { upcoming: upcomingCalendar, past: pastCalendar } = splitDatedItemsUpcomingAndPast(
      rawCalendar,
      (item) => item.date,
      {
        getEnd: (item) => item.end_date,
        getTitle: (item) => item.name,
        todayIso,
      },
    );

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
      pastCalendar,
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
    staleTime: 180_000,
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
    staleTime: 180_000,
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
    staleTime: 180_000,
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
    staleTime: 180_000,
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
    staleTime: 180_000,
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
    staleTime: 180_000,
  });
}

// =============================================================================
// Mutations (Real Cloud Persistence + Optimistic UI + Cache Invalidation)
// =============================================================================

export function useCreateTaskMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: { title: string; dueDate?: string | null; note?: string | null }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      try {
        return await createTask(workspaceId, params);
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const queued = enqueueOfflineOutbox({
            workspaceId,
            kind: 'create_task',
            label: `待同步任务：${params.title}`,
            payload: params,
          });
          // Optimistically show the offline task immediately in Dashboard cache
          const key = queryKeys.dashboard(workspaceId);
          const prev = queryClient.getQueryData<MobileDashboardPayload>(key);
          if (prev) {
            const optimisticTask: MobileTask = {
              task_id: `offline-${queued.id}`,
              title: params.title,
              stage: 'todo',
              status: 'open',
              due_date: params.dueDate ?? null,
              note: params.note ? `[待同步] ${params.note}` : '[弱网待同步]',
              revision: 1,
              updated_at: new Date().toISOString(),
            };
            queryClient.setQueryData<MobileDashboardPayload>(key, {
              ...prev,
              tasks: [optimisticTask, ...prev.tasks],
            });
          }
          return { ok: true, offlineQueued: true, outboxId: queued.id };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if ((res as { offlineQueued?: boolean } | undefined)?.offlineQueued) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useMoveTaskStageMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      taskId: string;
      toStage: TaskStage;
      expectedRevision: number;
      note?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      try {
        return await moveTaskStage(workspaceId, params);
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const queued = enqueueOfflineOutbox({
            workspaceId,
            kind: 'move_task_stage',
            label: `待同步任务状态 → ${params.toStage}`,
            payload: params,
          });
          return { ok: true, offlineQueued: true, outboxId: queued.id };
        }
        throw err;
      }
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
    onSettled: async (res) => {
      if ((res as { offlineQueued?: boolean } | undefined)?.offlineQueued) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
    },
  });
}

export function useCreateStudentEventMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      studentIds: string[];
      kind: 'learning' | 'interaction';
      summary: string;
      topic?: string | null;
      observedOn?: string | null;
      className?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      try {
        return await createStudentEvent(workspaceId, params);
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const queued = enqueueOfflineOutbox({
            workspaceId,
            kind: 'create_student_event',
            label: `待同步观察：${params.summary.slice(0, 22)}`,
            payload: params,
          });
          return { ok: true, offlineQueued: true, outboxId: queued.id };
        }
        throw err;
      }
    },
    onSuccess: async (res, variables) => {
      if ((res as { offlineQueued?: boolean } | undefined)?.offlineQueued) return;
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
    mutationFn: async (params: { memoryId?: string; category: string; content: string }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      try {
        return await upsertMemory(workspaceId, params);
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const queued = enqueueOfflineOutbox({
            workspaceId,
            kind: 'upsert_memory',
            label: `待同步记忆：${params.content.slice(0, 22)}`,
            payload: params,
          });
          return { ok: true, offlineQueued: true, outboxId: queued.id };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if ((res as { offlineQueued?: boolean } | undefined)?.offlineQueued) return;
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
    mutationFn: async (params: {
      title: string;
      fileName: string;
      contentType: string;
      fileUri: string;
      kind?: string;
      subject?: string | null;
      classId?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      try {
        return await uploadAndIntakeMaterial(workspaceId, params);
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const durableUri = persistFileForOutbox(params.fileUri, params.fileName);
          const queued = enqueueOfflineOutbox({
            workspaceId,
            kind: 'upload_material',
            label: `待上传材料：${params.title}`,
            payload: { ...params, fileUri: durableUri },
          });
          return { ok: true, offlineQueued: true, outboxId: queued.id };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if ((res as { offlineQueued?: boolean } | undefined)?.offlineQueued) return;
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
    staleTime: 180_000,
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

export function useVoiceModelConfigQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.voiceModelConfig(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchVoiceModelConfig(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 60_000,
  });
}

export function useSaveVoiceModelConfigMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof saveVoiceModelConfig>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return saveVoiceModelConfig(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.voiceModelConfig(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.aiModelConfig(workspaceId) }),
      ]);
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
    onMutate: async (params) => {
      if (!workspaceId) return;
      const key = queryKeys.reminders(workspaceId);
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<ReminderRecord[]>(key);
      const nextAck = params.acknowledged !== false ? new Date().toISOString() : null;
      if (Array.isArray(prev)) {
        queryClient.setQueryData<ReminderRecord[]>(
          key,
          prev.map((r) => (r.reminder_id === params.reminderId ? { ...r, acknowledged_at: nextAck } : r)),
        );
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (workspaceId && ctx?.prev) {
        queryClient.setQueryData(queryKeys.reminders(workspaceId), ctx.prev);
      }
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.reminders(workspaceId) });
    },
  });
}

export function useAckAllRemindersMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return ackAllReminders(workspaceId);
    },
    onMutate: async () => {
      if (!workspaceId) return;
      const key = queryKeys.reminders(workspaceId);
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<ReminderRecord[]>(key);
      const nowIso = new Date().toISOString();
      if (Array.isArray(prev)) {
        queryClient.setQueryData<ReminderRecord[]>(
          key,
          prev.map((r) => (r.acknowledged_at ? r : { ...r, acknowledged_at: nowIso })),
        );
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (workspaceId && ctx?.prev) {
        queryClient.setQueryData(queryKeys.reminders(workspaceId), ctx.prev);
      }
    },
    onSettled: async () => {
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
    staleTime: 180_000,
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
    staleTime: 180_000,
  });
}

export function useFusedStudentGraphQuery(params?: {
  className?: string;
  studentId?: string;
  enabled?: boolean;
}) {
  const { workspaceId, phase } = useSession();
  const className = params?.className || 'ALL';
  const studentId = params?.studentId || '';
  return useQuery({
    queryKey: ['fused-student-graph', workspaceId, className, studentId] as const,
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchFusedStudentGraph(workspaceId, {
        className: className !== 'ALL' ? className : undefined,
        studentId: studentId || undefined,
      });
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && (params?.enabled ?? true),
    staleTime: 25_000,
  });
}

export function useGraphBatchNoteMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      entries?: GraphBatchNoteEntry[];
      rawText?: string;
      sourceKind?: 'quick_note' | 'grade_import';
      defaultTopic?: string;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return submitGraphBatchNote(workspaceId, payload);
    },
    onSuccess: async () => {
      if (!workspaceId) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['student-remediation', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: ['student-events', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
    },
  });
}

export function useStudentRemediationQuery(params: {
  studentId?: string;
  className?: string;
  enabled?: boolean;
}) {
  const { workspaceId, phase } = useSession();
  const studentId = params.studentId || '';
  const className = params.className || 'ALL';
  return useQuery({
    queryKey: ['student-remediation', workspaceId, studentId, className] as const,
    queryFn: () => {
      if (!workspaceId || !studentId) throw new Error('缺少学生或工作区信息。');
      return fetchStudentRemediation(workspaceId, {
        studentId,
        className: className !== 'ALL' ? className : undefined,
      });
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && Boolean(studentId) && (params.enabled ?? true),
    staleTime: 30_000,
    retry: false,
  });
}

export function useGradePhotoToGraphMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      imageBase64?: string;
      imageDataUrl?: string;
      mimeType?: string;
      studentId?: string | null;
      studentName?: string | null;
      className?: string | null;
      note?: string | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return gradePhotoToGraphApi(workspaceId, payload);
    },
    onSuccess: async () => {
      if (!workspaceId) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['student-remediation', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: ['student-events', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
    },
  });
}

export function useProactiveTransparencyQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: ['proactive-transparency', workspaceId] as const,
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchProactiveTransparency(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 20_000,
    retry: false,
  });
}

export function useProactiveRuleMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      op: 'add_rule' | 'remove_rule' | 'mute_entity' | 'unmute_entity' | 'reset_domain_fatigue';
      rule?: string;
      target?: string;
      reason?: string;
      days?: number | null;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return mutateProactiveRuleApi(workspaceId, payload);
    },
    onSuccess: async () => {
      if (!workspaceId) return;
      await queryClient.invalidateQueries({ queryKey: ['proactive-transparency', workspaceId] });
    },
  });
}

export function useClassZeroNameDigestQuery(params?: {
  className?: string;
  enabled?: boolean;
}) {
  const { workspaceId, phase } = useSession();
  const className = params?.className || 'ALL';
  return useQuery({
    queryKey: ['class-zero-name-digest', workspaceId, className] as const,
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassZeroNameDigest(workspaceId, className !== 'ALL' ? className : undefined);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && (params?.enabled ?? true),
    staleTime: 30_000,
    retry: false,
  });
}

export function useClassTrendsAndPreClassQuery(params?: {
  className?: string;
  enabled?: boolean;
}) {
  const { workspaceId, phase } = useSession();
  const className = params?.className || 'ALL';
  return useQuery({
    queryKey: ['class-trends-preclass', workspaceId, className] as const,
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassTrendsAndPreClass(workspaceId, className !== 'ALL' ? className : undefined);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && (params?.enabled ?? true),
    staleTime: 45_000,
    retry: false,
  });
}

export function useAgentMemoryGovernanceQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: ['agent-memory-governance', workspaceId] as const,
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchAgentMemoryGovernance(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 20_000,
    retry: false,
  });
}

export function useAgentMemoryMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AgentMemoryMutatePayload) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return mutateAgentMemoryApi(workspaceId, payload);
    },
    onSuccess: async () => {
      if (!workspaceId) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['agent-memory-governance', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) }),
      ]);
    },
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
      ]);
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
      ]);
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
      ]);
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

export function useL4CockpitQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.l4Cockpit(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchL4Cockpit(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 180_000,
  });
}

export function useSaveL4PolicyMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof saveL4Policy>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return saveL4Policy(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) });
    },
  });
}

export function useSaveDeliverableSpecMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof saveDeliverableSpecApi>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return saveDeliverableSpecApi(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) }),
      ]);
    },
  });
}

export function useL4OpportunityFeedbackMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof submitL4OpportunityFeedback>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return submitL4OpportunityFeedback(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) });
    },
  });
}

export function useL4InsightFeedbackMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof submitL4InsightFeedback>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return submitL4InsightFeedback(workspaceId, params);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) });
    },
  });
}

export function useRunL4DreamMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return runL4Dream(workspaceId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) });
    },
  });
}

export function useWorkspaceConnectorsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.connectors(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchWorkspaceConnectors(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 180_000,
  });
}

export function useUpsertConnectorMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof upsertWorkspaceConnector>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return upsertWorkspaceConnector(workspaceId, params);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connectors(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
    },
  });
}

export function useTestConnectorMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { connectorId: string; sendTestMessage?: boolean }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return testWorkspaceConnector(workspaceId, params.connectorId, {
        sendTestMessage: params.sendTestMessage,
      });
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connectors(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
    },
  });
}

export function useToggleConnectorMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { connectorId: string; enabled: boolean }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return toggleWorkspaceConnector(workspaceId, params.connectorId, params.enabled);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connectors(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
    },
  });
}

export function useDeleteConnectorMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (connectorId: string) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return deleteWorkspaceConnector(workspaceId, connectorId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connectors(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
    },
  });
}

export function useExecuteConnectorActionMutation() {
  const { workspaceId } = useSession();
  return useMutation({
    mutationFn: (params: Parameters<typeof executeWorkspaceConnectorAction>[1]) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return executeWorkspaceConnectorAction(workspaceId, params);
    },
  });
}

export function useClassroomProfileQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.classroomProfile(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassroomProfile(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 3 * 60_000,
  });
}

export function useClassroomRecordingsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.classroomRecordings(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassroomRecordings(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 60_000,
  });
}

export function useClassroomStandardsQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.classroomStandards(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchClassroomStandards(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 60_000,
  });
}

export function useDocumentTemplatesQuery(enabled = true) {
  const { workspaceId, phase } = useSession();
  return useQuery({
    queryKey: queryKeys.documentTemplates(workspaceId),
    queryFn: () => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return fetchDocumentTemplates(workspaceId);
    },
    enabled: phase === 'ready' && Boolean(workspaceId) && enabled,
    staleTime: 60_000,
  });
}

export function useClassroomProfileFeedbackMutation() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      op: 'adopt' | 'dismiss' | 'remove';
      dimensionKey: string;
      label?: string;
      reason?: string;
    }) => {
      if (!workspaceId) throw new Error('尚未选择工作区。');
      return submitClassroomProfileFeedback(workspaceId, params);
    },
    onSuccess: (updated) => {
      if (workspaceId) {
        queryClient.setQueryData(queryKeys.classroomProfile(workspaceId), updated);
      }
    },
  });
}
