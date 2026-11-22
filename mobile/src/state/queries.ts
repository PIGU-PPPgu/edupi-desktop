import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import {
  fetchMobileDashboard,
  fetchStudentEvents,
  fetchWorkspaceResources,
  type MobileCalendarItem,
  type MobileStudent,
  type MobileTask,
  type MobileTimetableItem,
} from '@/api';
import { getIsoWeekday, getTodayIso } from '@/utils/date';

import { useSession } from './session';

export const queryKeys = {
  dashboard: (workspaceId: string | null) => ['dashboard', workspaceId] as const,
  studentEvents: (workspaceId: string | null, studentId: string) =>
    ['student-events', workspaceId, studentId] as const,
  resources: (workspaceId: string | null, shelf: 'materials' | 'memories') =>
    ['resources', workspaceId, shelf] as const,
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
