import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  fetchClassroomStudios,
  initClassroomStudiosFromRoster,
  pushClassroomMentorEvidenceToComments,
  recordClassroomMentorCheckin,
  setClassroomMentorRoles,
  suggestGraphMentorPairsApi,
  syncClassroomMentorGroups,
  undoClassroomMentorCheckin,
  type ClassroomStudioRecord,
  type ClassroomStudiosResponse,
  type GraphMentorPairProposal,
  type TypedStudioMap,
} from '@/api';
import type { IngestReflexResult } from '@/api/classroomStudios';
import {
  CommentsStudioView,
  DutyStudioView,
  ParentMeetingView,
  PointsStudioView,
  SeatingStudioView,
} from '@/components/ClassroomStudioViews';
import { MentorPairStudioView } from '@/components/MentorPairStudioView';
import { ReflexSuggestionCard } from '@/components/ReflexSuggestionCard';
import { SeatingPeekDock, type SeatingDockPayload } from '@/components/SeatingPeekDock';
import { WslhDutySheet } from '@/components/WslhDutyAndPeSheets';
import { WslhGrowthReportSheet } from '@/components/WslhGrowthAndReportSheets';
import { WslhShopAndScanSheet } from '@/components/WslhPraiseAndShopSheets';
import { WslhSeatingSheet } from '@/components/WslhSeatingAndGradesSheets';
import { queryKeys, useDashboardQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWorkspaceUiConfig } from '@/state/workspaceUiConfig';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  IconButton,
  Screen,
  SymbolIcon,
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
  MentorPairStudioState,
  ParentMeetingState,
  PointsStudioState,
  SeatingStudioState,
} from '@/utils/classroomStudioLogic';

function parseInitialTab(raw: unknown): ClassroomStudioKind {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'duty' || s === 'seating' || s === 'comments' || s === 'points') return s;
  if (s === 'meeting' || s === 'parent_meeting') return 'parent_meeting';
  if (s === 'mentor' || s === 'mentor_pair') return 'mentor_pair';
  return 'points';
}

const TAB_TITLES: Record<ClassroomStudioKind, string> = {
  points: '积分与商城',
  duty: '值日轮岗',
  seating: '座位编排',
  mentor_pair: '师徒提问',
  comments: '评语与成长档案',
  parent_meeting: '家长会提词',
};

export default function ClassroomStudioScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; className?: string }>();
  const { workspaceId } = useSession();
  const uiCfg = useWorkspaceUiConfig();
  const wslh = useWslhSession();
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
  const [mentorBusy, setMentorBusy] = useState(false);
  const [seatingDock, setSeatingDock] = useState<SeatingDockPayload | null>(null);
  const [activeReflex, setActiveReflex] = useState<IngestReflexResult | null>(null);

  // Unified WSLH live sheet bridges (single entry point per function!)
  const [wslhShopOpen, setWslhShopOpen] = useState(false);
  const [wslhDutyOpen, setWslhDutyOpen] = useState(false);
  const [wslhSeatingOpen, setWslhSeatingOpen] = useState(false);
  const [wslhGrowthOpen, setWslhGrowthOpen] = useState(false);

  const showMentorTab =
    uiCfg.config.enabled_modules.mentor_pair === true || activeTab === 'mentor_pair';

  const visibleTabs = useMemo(() => {
    const base: { id: ClassroomStudioKind; label: string }[] = [
      { id: 'points', label: '积分' },
      { id: 'duty', label: '值日' },
      { id: 'seating', label: '排座' },
    ];
    if (showMentorTab) {
      base.push({ id: 'mentor_pair', label: '师徒' });
    }
    base.push({ id: 'comments', label: '评语' });
    if (uiCfg.config.enabled_modules.parent_meeting !== false || activeTab === 'parent_meeting') {
      base.push({ id: 'parent_meeting', label: '家长会' });
    }
    return base;
  }, [showMentorTab, uiCfg.config.enabled_modules.parent_meeting, activeTab]);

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
      } else if (rec.kind === 'mentor_pair') {
        out.mentor_pair = rec as unknown as ClassroomStudioRecord<MentorPairStudioState>;
      }
    }
    return out;
  }, [studiosQuery.data?.studios]);

  const activeClass =
    selectedClass || studiosQuery.data?.active_class || wslh.activeClassName || rosterClasses[0] || '';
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

  const handleMentorSync = async () => {
    if (!workspaceId || !activeClass || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await syncClassroomMentorGroups(workspaceId, { className: activeClass });
      handlePatchRecord(res.studio);
      triggerSuccessHaptic();
      showToast(`已同步 ${res.studio.state_json.pairs?.length ?? 0} 个小组`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '同步小组失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const handleMentorSaveRoles = async (
    groupIndex: number,
    mentors: string[],
    apprentices: string[],
  ) => {
    if (!workspaceId || !activeClass || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await setClassroomMentorRoles(workspaceId, {
        className: activeClass,
        groupIndex,
        mentors,
        apprentices,
        expectedRevision: studioMap.mentor_pair?.revision,
      });
      handlePatchRecord(res.studio);
      triggerSuccessHaptic();
      showToast('已更新师徒角色', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存角色失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const handleMentorCheckin = async (payload: {
    groupIndex: number;
    rubricId: string;
    label: string;
    actor: 'mentor' | 'apprentice' | 'both';
    actorName: string;
    partnerName?: string;
    topic?: string;
    delta?: number;
    syncPoints: boolean;
  }) => {
    if (!workspaceId || !activeClass || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await recordClassroomMentorCheckin(workspaceId, {
        className: activeClass,
        ...payload,
        expectedRevision: studioMap.mentor_pair?.revision,
      });
      handlePatchRecord(res.studio);
      if (res.points_synced) void studiosQuery.refetch();
      if (res.reflex && res.reflex.level !== 'quiet') {
        setActiveReflex(res.reflex);
      }
      triggerSuccessHaptic();
      showToast(
        res.points_synced
          ? `已记 ${payload.actorName} · ${payload.label}（已同步积分）`
          : `已记 ${payload.actorName} · ${payload.label}`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '记录失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const handleMentorUndo = async (logId: string) => {
    if (!workspaceId || !activeClass || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await undoClassroomMentorCheckin(workspaceId, {
        className: activeClass,
        logId,
        syncPoints: true,
        expectedRevision: studioMap.mentor_pair?.revision,
      });
      handlePatchRecord(res.studio);
      if (res.undone.pointsLogId) void studiosQuery.refetch();
      triggerLightHaptic();
      showToast('已撤销该条师徒记录', 'info');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '撤销失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const handleMentorPushComments = async () => {
    if (!workspaceId || !activeClass || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await pushClassroomMentorEvidenceToComments(workspaceId, {
        className: activeClass,
      });
      handlePatchRecord(res.studio);
      triggerSuccessHaptic();
      showToast(
        res.touched_students > 0
          ? `已同步 ${res.touched_students} 名学生的师徒记录到评语素材`
          : '评语素材已是最新，无新增条目',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '同步到评语失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const handlePreviewGraphMentorPairs = async (): Promise<GraphMentorPairProposal | null> => {
    if (!workspaceId) return null;
    try {
      const res = await suggestGraphMentorPairsApi(workspaceId, {
        className: activeClass || undefined,
        apply: false,
      });
      triggerSuccessHaptic();
      return res.proposal;
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成图谱智能结对方案失败', 'error');
      return null;
    }
  };

  const handleApplyGraphMentorPairs = async () => {
    if (!workspaceId || mentorBusy) return;
    setMentorBusy(true);
    try {
      const res = await suggestGraphMentorPairsApi(workspaceId, {
        className: activeClass || undefined,
        apply: true,
      });
      if (res.studio) {
        handlePatchRecord(res.studio as ClassroomStudioRecord<MentorPairStudioState>);
      }
      await queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] });
      triggerSuccessHaptic();
      showToast(
        `已应用图谱智能结对（共 ${res.proposal.groups.length} 组，已避开 ${res.proposal.avoid_pairs_respected} 组冲突）`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '应用智能结对方案失败', 'error');
    } finally {
      setMentorBusy(false);
    }
  };

  const hasAnyStudio = (studiosQuery.data?.studios?.length ?? 0) > 0;

  const wslhBridge = wslh.linked
    ? activeTab === 'points'
      ? { label: '万事留痕商城/扫码', onPress: () => setWslhShopOpen(true) }
      : activeTab === 'duty'
        ? { label: '万事留痕今日验收', onPress: () => setWslhDutyOpen(true) }
        : activeTab === 'seating'
          ? { label: '万事留痕座位表', onPress: () => setWslhSeatingOpen(true) }
          : activeTab === 'comments'
            ? { label: '学期成长档案', onPress: () => setWslhGrowthOpen(true) }
            : null
    : null;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        title={TAB_TITLES[activeTab]}
        eyebrow={activeClass || '班级日常'}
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
        }
        headerRight={
          wslhBridge ? (
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                wslhBridge.onPress();
              }}
              style={[
                styles.bridgeBtn,
                { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
              ]}>
              <SymbolIcon name="arrow.triangle.2.circlepath" size={11} color={colors.accent} />
              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                {wslhBridge.label}
              </Text>
            </Pressable>
          ) : undefined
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

          {/* Studio Tab Bar */}
          <View
            style={[
              styles.tabBar,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
            ]}>
            {visibleTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    triggerSelectionHaptic();
                    if (t.id !== 'seating') setSeatingDock(null);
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
                        fontSize: visibleTabs.length >= 6 ? 11.5 : 12.5,
                      },
                    ]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {activeReflex && workspaceId ? (
            <View style={{ marginBottom: 12 }}>
              <ReflexSuggestionCard
                key={activeReflex.dedupe_key}
                workspaceId={workspaceId}
                reflex={activeReflex}
                onDismiss={() => setActiveReflex(null)}
                onActionExecuted={() => {
                  void studiosQuery.refetch();
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.dashboard(workspaceId),
                  });
                }}
              />
            </View>
          ) : null}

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
          ) : !hasAnyStudio && activeTab !== 'mentor_pair' ? (
            <View style={{ gap: 12 }}>
              <EmptyState
                icon="square.grid.2x2"
                title={activeClass ? `${activeClass} 暂无班务数据` : '暂无班务数据'}
                message="可从现有班级名册创建，座位表会在你确认列数与组数后再排布。"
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
              onReflex={setActiveReflex}
            />
          ) : activeTab === 'duty' ? (
            <DutyStudioView
              workspaceId={workspaceId}
              record={studioMap.duty}
              onUpdated={handlePatchRecord}
              onConflictRefresh={handleRefresh}
              onReflex={setActiveReflex}
            />
          ) : activeTab === 'seating' ? (
            <SeatingStudioView
              workspaceId={workspaceId}
              record={studioMap.seating}
              onUpdated={handlePatchRecord}
              onConflictRefresh={handleRefresh}
              onDockChange={setSeatingDock}
            />
          ) : activeTab === 'mentor_pair' ? (
            <MentorPairStudioView
              className={activeClass || '当前班级'}
              state={studioMap.mentor_pair?.state_json ?? null}
              rubric={uiCfg.config.mentor_rubric}
              busy={mentorBusy}
              onSyncFromSeating={handleMentorSync}
              onSaveRoles={handleMentorSaveRoles}
              onRecordCheckin={handleMentorCheckin}
              onUndoLog={handleMentorUndo}
              onPushToComments={handleMentorPushComments}
              onPreviewGraphPairs={handlePreviewGraphMentorPairs}
              onApplyGraphPairs={handleApplyGraphMentorPairs}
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

      {/* Non-blocking bottom collapsible peek sheet for Seating swap suggestions */}
      {activeTab === 'seating' ? <SeatingPeekDock payload={seatingDock} /> : null}

      {/* Unified WSLH live sheet bridges */}
      {wslh.linked ? (
        <>
          <WslhShopAndScanSheet
            visible={wslhShopOpen}
            initialTab="orders"
            onClose={() => setWslhShopOpen(false)}
          />
          <WslhDutySheet visible={wslhDutyOpen} onClose={() => setWslhDutyOpen(false)} />
          <WslhSeatingSheet visible={wslhSeatingOpen} onClose={() => setWslhSeatingOpen(false)} />
          <WslhGrowthReportSheet
            visible={wslhGrowthOpen}
            onClose={() => setWslhGrowthOpen(false)}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bridgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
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
