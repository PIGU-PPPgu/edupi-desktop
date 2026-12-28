// Pure Teaching Asset & Knowledge Vault (「积累」 Tab — M50 Clean Separation)
// Mental Model:
//   - 「积累」 = Teacher's personal teaching assets, live Zhixue analytics, classroom reflections & knowledge graph.
//   - Top-right ⚙️ 「设置」 (/settings) = ALL system settings, AI keys, connectors, delivery rules & admin tools.
//   - Zero background spinner hijack: RefreshControl spins ONLY on manual pull-to-refresh!

import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchZhixueStatus } from '@/api';
import { useWslhRecordingsQuery } from '@/api/wslh/queries';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { SourceHealthCard } from '@/components/SourceHealthCard';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { SpaceInsightsSheet } from '@/components/SpaceInsightsSheet';
import { SpaceMaterialsSheet } from '@/components/SpaceMaterialsSheet';
import { SpaceMemoriesSheet } from '@/components/SpaceMemoriesSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import {
  useClassroomProfileQuery,
  useDashboardData,
  useDocumentTemplatesQuery,
  useFactsQuery,
  useMaterialsQuery,
  useMemoriesQuery,
  usePullToRefresh,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import { computeZeroPiiWeeklyImpact } from '@/utils/weeklyImpactLogic';
import {
  Button,
  Card,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  SymbolIcon,
  triggerLightHaptic,
} from '@/ui';

interface AssetTileItem {
  key: string;
  title: string;
  meta: string;
  icon: SFSymbol;
  highlight?: boolean;
  badge?: string;
  onPress: () => void;
}

export default function ArchiveScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { query, students, tasks } = useDashboardData();

  const materialsQuery = useMaterialsQuery(true);
  const memoriesQuery = useMemoriesQuery(true);
  const factsQuery = useFactsQuery(true);
  const classroomProfileQuery = useClassroomProfileQuery(true);
  const docTemplatesQuery = useDocumentTemplatesQuery(true);
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 3 * 60_000,
    retry: false,
  });
  const wslhRecordingsQuery = useWslhRecordingsQuery(wslh.linked);

  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);
  const [recordingsOpen, setRecordingsOpen] = useState(false);

  const handleManualRefresh = useCallback(async () => {
    await Promise.all([
      query.refetch(),
      materialsQuery.refetch(),
      memoriesQuery.refetch(),
      factsQuery.refetch(),
      classroomProfileQuery.refetch(),
      docTemplatesQuery.refetch(),
      zhixueQuery.refetch(),
      ...(wslh.linked ? [wslhRecordingsQuery.refetch()] : []),
    ]);
  }, [
    classroomProfileQuery,
    docTemplatesQuery,
    factsQuery,
    materialsQuery,
    memoriesQuery,
    query,
    wslh.linked,
    wslhRecordingsQuery,
    zhixueQuery,
  ]);
  const { refreshing, onRefresh } = usePullToRefresh(handleManualRefresh);

  const materialsCount = materialsQuery.data?.length ?? 0;
  const memoriesCount = memoriesQuery.data?.length ?? 0;
  const templatesCount = (docTemplatesQuery.data ?? []).filter((t) => t.enabled).length;
  const recordingsCount = wslhRecordingsQuery.data?.items?.length ?? 0;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;

  const zhixue = zhixueQuery.data;
  const latestZhixueSnap =
    zhixue?.snapshots?.find((s) => s.students_count > 0 || s.reports_count > 0) ??
    zhixue?.snapshots?.[0] ??
    null;
  const recordedClassesCount = classroomProfileQuery.data?.recorded_sessions_count ?? 0;
  const completedTasksCount = tasks.filter((t) => t.stage === 'done').length;
  const weeklyImpact = computeZeroPiiWeeklyImpact({
    completedTasksCount,
    materialsCount,
    memoriesCount,
    recordedClassesCount,
    enabledTemplatesCount: templatesCount,
  });

  const assetTiles: AssetTileItem[] = [
    {
      key: 'cloud_space',
      title: '云空间',
      meta: '全文检索 · 去重 · 回收站',
      icon: 'icloud',
      onPress: () => {
        triggerLightHaptic();
        router.push('/cloud-space' as Href);
      },
    },
    {
      key: 'templates',
      title: '文档模板库',
      meta: templatesCount > 0 ? `已启用 ${templatesCount} 套版式` : '学案 · 分层作业 · 试卷',
      icon: 'doc.richtext',
      highlight: templatesCount > 0,
      onPress: () => {
        triggerLightHaptic();
        router.push('/templates' as Href);
      },
    },
    {
      key: 'classroom',
      title: '课堂实录复盘',
      meta:
        recordedClassesCount > 0
          ? `已录 ${recordedClassesCount} 节 · ${classroomProfileQuery.data?.stage_label || '适配中'}`
          : '一键免填开录 · 渐进适配',
      icon: 'waveform.path.ecg',
      onPress: () => {
        triggerLightHaptic();
        router.push('/classroom-live' as Href);
      },
    },
    {
      key: 'focus_graph',
      title: '班级知识图谱',
      meta: `${students.length} 名学生 · 掌握热图与关系`,
      icon: 'point.3.connected.trianglepath.dotted',
      onPress: () => {
        triggerLightHaptic();
        setGraphOpen(true);
      },
    },
  ];

  const metrics = [
    {
      key: 'materials',
      label: '教学材料',
      value: materialsCount,
      accent: false,
      onPress: () => {
        triggerLightHaptic();
        setMaterialsOpen(true);
      },
    },
    {
      key: 'memories',
      label: '教学记忆',
      value: memoriesCount,
      accent: false,
      onPress: () => {
        triggerLightHaptic();
        setMemoriesOpen(true);
      },
    },
    {
      key: 'review',
      label: '待审事实',
      value: pendingFactsCount,
      accent: pendingFactsCount > 0,
      onPress: () => {
        triggerLightHaptic();
        setFactsOpen(true);
      },
    },
  ];

  return (
    <Screen
      hideTitle
      scrollToTopKey="workbench"
      eyebrow="教学资产与学情沉淀"
      background="plain"
      refreshing={refreshing}
      onRefresh={onRefresh}
      headerRight={
        <IconButton
          icon="gearshape"
          accessibilityLabel="打开设置"
          variant="ghost"
          size={34}
          onPress={() => {
            triggerLightHaptic();
            router.push('/settings' as Href);
          }}
        />
      }>
      {/* #1 Focal Hero Card: EduPi Native Teaching Asset Vault (M124: External connectors demoted to helpers!) */}
      <Card variant="elevated" padding="lg">
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: spacing.sm }}>
            <View style={styles.heroTopRow}>
              <Pill label="我的教学资产库" tone="accent" />
              {recordedClassesCount > 0 ? (
                <Pill label={`已录 ${recordedClassesCount} 节课`} tone="neutral" />
              ) : null}
            </View>
            <View style={{ gap: 3 }}>
              <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                {materialsCount + memoriesCount + recordedClassesCount > 0
                  ? `已沉淀 ${materialsCount} 份材料 · ${memoriesCount} 条教学记忆`
                  : '把每一次备课、作业与课堂观察留在手边'}
              </Text>
              <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
                {latestZhixueSnap
                  ? `含已同步学情：${latestZhixueSnap.class_name} ${latestZhixueSnap.subject_name}${typeof latestZhixueSnap.avg_score_rate === 'number' ? `（均分率 ${latestZhixueSnap.avg_score_rate}%）` : ''}`
                  : `${students.length} 名学生图谱 · ${templatesCount} 套启用版式 · 随时检索复用`}
              </Text>
            </View>
            <Button
              title="打开云空间检索教学文件"
              icon="icloud"
              variant="primary"
              size="sm"
              fullWidth
              onPress={() => {
                triggerLightHaptic();
                router.push('/cloud-space' as Href);
              }}
            />
          </View>

          {/* Crisp 3-Metric Vault Strip */}
          <View style={[styles.metricRow, { borderTopColor: colors.separator }]}>
            {metrics.map((m, idx) => (
              <React.Fragment key={m.key}>
                {idx > 0 ? (
                  <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={m.onPress}
                  style={({ pressed }) => [styles.metricCell, { opacity: pressed ? 0.65 : 1 }]}>
                  <Text
                    style={[
                      typography.title3,
                      {
                        color: m.accent ? colors.accent : colors.text,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {m.value}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[typography.caption2, { color: colors.textMuted, fontWeight: '500' }]}>
                    {m.label}
                  </Text>
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        </View>
      </Card>

      {/* M151: Zero-PII Weekly Time-Saved & Impact Card (aligned with Desktop Phase 17) */}
      <Card variant="surface" padding="md">
        <View style={{ gap: 10 }}>
          <View style={styles.heroTopRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolIcon name="clock.badge.checkmark" size={15} color={colors.accent} />
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                本周提效与资产复盘
              </Text>
            </View>
            <Pill label="零学生隐私" tone="neutral" size="sm" />
          </View>
          <View style={{ gap: 2 }}>
            <Text style={[typography.headline, { color: colors.accent, fontWeight: '700' }]}>
              {weeklyImpact.headline}
            </Text>
            <Text style={[typography.caption2, { color: colors.textMuted }]}>
              {weeklyImpact.subline}
            </Text>
          </View>
          <View style={[styles.metricRow, { borderTopColor: colors.separator }]}>
            {weeklyImpact.pillars.map((p, idx) => (
              <React.Fragment key={p.id}>
                {idx > 0 ? (
                  <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                ) : null}
                <View style={styles.metricCell}>
                  <Text
                    style={[
                      typography.subheadline,
                      { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                    ]}>
                    {p.valueText}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>{p.label}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </View>
      </Card>

      {/* 2. Pure 2x2 Teaching Asset Grid (Zero Settings Mixed In!) */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="四大核心资产" />
        <View style={styles.tileGrid}>
          {[assetTiles.slice(0, 2), assetTiles.slice(2, 4)].map((pair, rIdx) => (
            <View key={rIdx} style={styles.tileRow}>
              {pair.map((tile) => (
                <Pressable
                  key={tile.key}
                  accessibilityRole="button"
                  onPress={tile.onPress}
                  style={({ pressed }) => [
                    styles.tileCard,
                    {
                      backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                      borderColor: tile.highlight ? colors.accentBorder : colors.border,
                      borderRadius: radii.lg,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}>
                  <View style={styles.tileTop}>
                    <View
                      style={[
                        styles.tileIconWrap,
                        {
                          backgroundColor: tile.highlight ? colors.accentSoft : colors.surfaceSoft,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon
                        name={tile.icon}
                        size={17}
                        color={tile.highlight ? colors.accent : colors.text}
                      />
                    </View>
                    {tile.badge ? <Pill label={tile.badge} tone="accent" /> : null}
                  </View>
                  <View style={{ gap: 2 }}>
                    <Text numberOfLines={1} style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      {tile.title}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {tile.meta}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ))}
        </View>

        {/* M119: 1-Tap Direct Entry to Open-Web Question Bank & Paper Composer */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开公开搜题与免登录组卷"
          onPress={() => {
            triggerLightHaptic();
            router.push('/question-bank' as Href);
          }}
          style={({ pressed }) => [
            styles.openBankBanner,
            {
              backgroundColor: pressed ? colors.accentSoft : colors.surface,
              borderColor: colors.accentBorder,
              borderRadius: radii.lg,
              transform: [{ scale: pressed ? 0.985 : 1 }],
            },
          ]}>
          <View
            style={[
              styles.tileIconWrap,
              { backgroundColor: colors.accentSoft, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="globe.asia.australia.fill" size={17} color={colors.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                公开搜题与组卷
              </Text>
              <Pill label="免登录" tone="accent" />
            </View>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
              全网免登录检索真题 · 勾题直出 PDF / Word 练习卷
            </Text>
          </View>
          <SymbolIcon name="chevron.right" size={13} color={colors.accent} weight="semibold" />
        </Pressable>
      </View>

      {/* M84-A / M124: External Data Source Helpers (Optional Sync Bar — Never a Primary Gate!) */}
      <SourceHealthCard workspaceId={workspaceId} />

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="可选外部数据副手" />
        <GroupedList variant="flat">
          <Row
            title="智学网学情副手"
            subtitle={
              latestZhixueSnap
                ? `已同步 ${latestZhixueSnap.class_name} · ${latestZhixueSnap.subject_name}（${latestZhixueSnap.month}）`
                : '可选接入 · 同步后自动写入学生成绩轨迹与图谱'
            }
            icon="chart.bar.doc.horizontal.fill"
            value={latestZhixueSnap ? '去同步' : '可选接入'}
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/zhixue' as Href);
            }}
          />
        </GroupedList>
      </View>

      {/* 3. Compact Teaching Archives (Pure Records Only — Zero Duplicates With Hero / Top Strip / Grid) */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="更多教学档案" />
        <GroupedList variant="flat">
          <Row
            title="教学重点与周复盘"
            subtitle="本周教学主线与 30 秒课后随记"
            icon="flag.fill"
            chevron
            onPress={() => setTeachingNotesOpen(true)}
          />
          <Row
            title="观察与成长洞察"
            subtitle={`${students.length} 名学生掌握度与重点跟进`}
            icon="chart.bar.xaxis"
            chevron
            onPress={() => setInsightsOpen(true)}
          />
          {wslh.linked ? (
            <Row
              title="谈话录音库"
              subtitle="家校谈话录音与文字转写"
              icon="waveform"
              value={recordingsCount > 0 ? `${recordingsCount} 条` : undefined}
              chevron
              onPress={() => setRecordingsOpen(true)}
            />
          ) : null}
        </GroupedList>
      </View>

      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />
      <SpaceInsightsSheet visible={insightsOpen} onClose={() => setInsightsOpen(false)} />
      <SpaceMaterialsSheet visible={materialsOpen} onClose={() => setMaterialsOpen(false)} />
      <SpaceMemoriesSheet visible={memoriesOpen} onClose={() => setMemoriesOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <TeachingPrioritiesAndReflectionSheet
        visible={teachingNotesOpen}
        initialTab="priorities"
        onClose={() => setTeachingNotesOpen(false)}
      />

      {wslh.linked ? (
        <WslhQuickNoteSheet
          key="archive-recordings"
          visible={recordingsOpen}
          initialTab="recordings"
          onClose={() => setRecordingsOpen(false)}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 2,
  },
  tileGrid: {
    gap: 12,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 12,
  },
  tileCard: {
    flex: 1,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tileIconWrap: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openBankBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
