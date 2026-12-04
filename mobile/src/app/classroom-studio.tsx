import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  fetchClassroomStudios,
  initClassroomStudiosFromRoster,
  type ClassroomStudioRecord,
  type ClassroomStudiosResponse,
  type TypedStudioMap,
} from '@/api';
import {
  CommentsStudioView,
  DutyStudioView,
  ParentMeetingView,
  PointsStudioView,
  SeatingStudioView,
} from '@/components/ClassroomStudioViews';
import { useDashboardQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  IconButton,
  Screen,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import type {
  ClassroomStudioKind,
  CommentsStudioState,
  DutyStudioState,
  ParentMeetingState,
  PointsStudioState,
  SeatingStudioState,
} from '@/utils/classroomStudioLogic';

const TABS: readonly { id: ClassroomStudioKind; label: string }[] = [
  { id: 'points', label: '积分' },
  { id: 'duty', label: '值日' },
  { id: 'seating', label: '排座' },
  { id: 'comments', label: '评语' },
  { id: 'parent_meeting', label: '家长会' },
];

function parseInitialTab(raw: unknown): ClassroomStudioKind {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'duty' || s === 'seating' || s === 'comments' || s === 'points') return s;
  if (s === 'meeting' || s === 'parent_meeting') return 'parent_meeting';
  return 'points';
}

export default function ClassroomStudioScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; className?: string }>();
  const { workspaceId } = useSession();
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const paramTab = parseInitialTab(params.tab);
  const [tabSelection, setTabSelection] = useState<{
    forParam: ClassroomStudioKind;
    value: ClassroomStudioKind;
  }>({ forParam: paramTab, value: paramTab });
  const activeTab = tabSelection.forParam === paramTab ? tabSelection.value : paramTab;
  const setActiveTab = useCallback(
    (next: ClassroomStudioKind) => {
      setTabSelection({ forParam: paramTab, value: next });
    },
    [paramTab],
  );
  const [selectedClass, setSelectedClass] = useState<string | undefined>(() =>
    params.className ? String(params.className) : undefined,
  );
  const [initializing, setInitializing] = useState(false);

  const dashboard = useDashboardQuery();
  const rosterClasses = useMemo(() => {
    const set = new Set<string>();
    for (const s of dashboard.data?.students ?? []) {
      const cn = String(s.class_name || '').trim();
      if (cn) set.add(cn);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  }, [dashboard.data?.students]);

  const queryKey = useMemo(
    () => ['classroom-studios', workspaceId, selectedClass ?? 'auto'] as const,
    [workspaceId, selectedClass],
  );

  const studiosQuery = useQuery({
    queryKey,
    enabled: Boolean(workspaceId),
    queryFn: () => fetchClassroomStudios(workspaceId!, selectedClass),
    staleTime: 30_000,
  });

  const studioMap: TypedStudioMap = useMemo(() => {
    const out: TypedStudioMap = {};
    for (const rec of studiosQuery.data?.studios ?? []) {
      if (rec.kind === 'points') {
        out.points = rec as unknown as ClassroomStudioRecord<PointsStudioState>;
      } else if (rec.kind === 'duty') {
        out.duty = rec as unknown as ClassroomStudioRecord<DutyStudioState>;
      } else if (rec.kind === 'seating') {
        out.seating = rec as unknown as ClassroomStudioRecord<SeatingStudioState>;
      } else if (rec.kind === 'comments') {
        out.comments = rec as unknown as ClassroomStudioRecord<CommentsStudioState>;
      } else if (rec.kind === 'parent_meeting') {
        out.parent_meeting = rec as unknown as ClassroomStudioRecord<ParentMeetingState>;
      }
    }
    return out;
  }, [studiosQuery.data?.studios]);

  const activeClass = selectedClass || studiosQuery.data?.active_class || rosterClasses[0] || '';
  const allClasses = useMemo(() => {
    const set = new Set<string>([...(studiosQuery.data?.classes ?? []), ...rosterClasses]);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  }, [studiosQuery.data?.classes, rosterClasses]);

  const handlePatchRecord = useCallback(
    <T,>(next: ClassroomStudioRecord<T>) => {
      queryClient.setQueryData<ClassroomStudiosResponse | undefined>(queryKey, (prev) => {
        if (!prev) return prev;
        const exists = prev.studios.some(
          (r) => r.kind === next.kind && r.class_name === next.class_name,
        );
        const studios = exists
          ? prev.studios.map((r) =>
              r.kind === next.kind && r.class_name === next.class_name
                ? (next as unknown as ClassroomStudioRecord)
                : r,
            )
          : [...prev.studios, next as unknown as ClassroomStudioRecord];
        return { ...prev, studios };
      });
    },
    [queryClient, queryKey],
  );

  const handleRefresh = useCallback(() => {
    void studiosQuery.refetch();
  }, [studiosQuery]);

  const handleInitFromRoster = async (cls: string) => {
    if (!workspaceId || !cls || initializing) return;
    setInitializing(true);
    try {
      const res = await initClassroomStudiosFromRoster(workspaceId, cls);
      await studiosQuery.refetch();
      triggerSuccessHaptic();
      showToast(`已为 ${cls} 创建 ${res.created_kinds.length} 项班务表`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '初始化失败', 'error');
    } finally {
      setInitializing(false);
    }
  };

  const hasAnyStudio = (studiosQuery.data?.studios?.length ?? 0) > 0;

  return (
    <Screen
      title="班务工具"
      eyebrow={activeClass ? `${activeClass} · 积分 / 值日 / 排座 / 评语 / 家长会` : '班级日常工具'}
      background="plain"
      refreshing={studiosQuery.isRefetching}
      onRefresh={handleRefresh}
      headerLeft={
        <IconButton
          icon="chevron.left"
          accessibilityLabel="返回"
          variant="ghost"
          size={34}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
        />
      }>
      <View style={{ gap: spacing.sm, paddingBottom: spacing.xl }}>
        {/* Class picker when multiple classes exist */}
        {allClasses.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}>
            {allClasses.map((cls) => {
              const on = cls === activeClass;
              return (
                <Pressable
                  key={cls}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelectedClass(cls);
                  }}
                  style={[
                    styles.classChip,
                    {
                      backgroundColor: on ? colors.surfaceSoft : colors.surface,
                      borderColor: on ? colors.borderStrong : colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: on ? colors.text : colors.textMuted, fontWeight: on ? '600' : '400' },
                    ]}>
                    {cls}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* 5-Tab Bar */}
        <View
          style={[
            styles.tabBar,
            { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
          ]}>
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setActiveTab(t.id);
                }}
                style={[
                  styles.tabItem,
                  active
                    ? { backgroundColor: colors.surface, borderColor: colors.border }
                    : { borderColor: 'transparent' },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption1,
                    {
                      color: active ? colors.text : colors.textMuted,
                      fontWeight: active ? '600' : '500',
                    },
                  ]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {studiosQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : studiosQuery.isError ? (
          <EmptyState
            icon="exclamationmark.triangle"
            title="加载失败"
            message={
              studiosQuery.error instanceof Error ? studiosQuery.error.message : '请下拉刷新重试'
            }
            actionLabel="重试"
            onAction={handleRefresh}
          />
        ) : !hasAnyStudio ? (
          <View style={{ gap: 12 }}>
            <EmptyState
              icon="square.grid.2x2"
              title={activeClass ? `${activeClass} 暂无班务数据` : '暂无班务数据'}
              message="可从现有班级名册直接创建，或从电脑端同步排座与积分表。"
            />
            {activeClass && rosterClasses.includes(activeClass) ? (
              <Button
                title={initializing ? '正在创建...' : `从 ${activeClass} 名册创建`}
                variant="primary"
                disabled={initializing}
                onPress={() => void handleInitFromRoster(activeClass)}
              />
            ) : null}
          </View>
        ) : !workspaceId ? null : activeTab === 'points' ? (
          <PointsStudioView
            workspaceId={workspaceId}
            record={studioMap.points}
            onUpdated={handlePatchRecord}
            onConflictRefresh={handleRefresh}
          />
        ) : activeTab === 'duty' ? (
          <DutyStudioView
            workspaceId={workspaceId}
            record={studioMap.duty}
            onUpdated={handlePatchRecord}
            onConflictRefresh={handleRefresh}
          />
        ) : activeTab === 'seating' ? (
          <SeatingStudioView
            workspaceId={workspaceId}
            record={studioMap.seating}
            onUpdated={handlePatchRecord}
            onConflictRefresh={handleRefresh}
          />
        ) : activeTab === 'comments' ? (
          <CommentsStudioView
            workspaceId={workspaceId}
            record={studioMap.comments}
            onUpdated={handlePatchRecord}
            onConflictRefresh={handleRefresh}
          />
        ) : (
          <ParentMeetingView record={studioMap.parent_meeting} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  classChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabBar: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
});
