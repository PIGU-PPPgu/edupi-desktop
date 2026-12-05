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
import { useWslhNoticesQuery, useWslhRecordingsQuery } from '@/api/wslh/queries';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { SpaceInsightsSheet } from '@/components/SpaceInsightsSheet';
import { SpaceMaterialsSheet } from '@/components/SpaceMaterialsSheet';
import { SpaceMemoriesSheet } from '@/components/SpaceMemoriesSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhNoticeLibrarySheet } from '@/components/WslhRiskAndNoticeSheets';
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
  const { query, reviewTasks, students } = useDashboardData();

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
  const wslhNoticesQuery = useWslhNoticesQuery(wslh.linked);

  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [noticeLibraryOpen, setNoticeLibraryOpen] = useState(false);

  const handleManualRefresh = useCallback(async () => {
    await Promise.all([
      query.refetch(),
      materialsQuery.refetch(),
      memoriesQuery.refetch(),
      factsQuery.refetch(),
      classroomProfileQuery.refetch(),
      docTemplatesQuery.refetch(),
      zhixueQuery.refetch(),
      ...(wslh.linked
        ? [wslhRecordingsQuery.refetch(), wslhNoticesQuery.refetch()]
        : []),
    ]);
  }, [
    classroomProfileQuery,
    docTemplatesQuery,
    factsQuery,
    materialsQuery,
    memoriesQuery,
    query,
    wslh.linked,
    wslhNoticesQuery,
    wslhRecordingsQuery,
    zhixueQuery,
  ]);
  const { refreshing, onRefresh } = usePullToRefresh(handleManualRefresh);

  const materialsCount = materialsQuery.data?.length ?? 0;
  const memoriesCount = memoriesQuery.data?.length ?? 0;
  const templatesCount = (docTemplatesQuery.data ?? []).filter((t) => t.enabled).length;
  const recordingsCount = wslhRecordingsQuery.data?.items?.length ?? 0;
  const noticesCount = wslhNoticesQuery.data?.length ?? 0;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;
  const totalReviewBadge = pendingFactsCount + reviewTasks.length;

  const zhixue = zhixueQuery.data;
  const latestZhixueSnap =
    zhixue?.snapshots?.find((s) => s.students_count > 0 || s.reports_count > 0) ??
    zhixue?.snapshots?.[0] ??
    null;
  const recordedClassesCount = classroomProfileQuery.data?.recorded_sessions_count ?? 0;

  const assetTiles: AssetTileItem[] = [
    {
      key: 'materials',
      title: '材料与课件',
      meta: materialsCount > 0 ? `已沉淀 ${materialsCount} 份文档` : '教案 · 试卷 · PPT',
      icon: 'folder.fill',
      onPress: () => {
        triggerLightHaptic();
        setMaterialsOpen(true);
      },
    },
    {
      key: 'zhixue',
      title: '智学网学情',
      meta: latestZhixueSnap
        ? `${latestZhixueSnap.class_name} · ${latestZhixueSnap.month} · ${latestZhixueSnap.reports_count} 份`
        : zhixue?.connected
          ? '已直连 · 点击抓数'
          : '扫码直连 · 月报 PDF',
      icon: 'chart.bar.doc.horizontal.fill',
      highlight: Boolean(zhixue?.connected),
      badge: zhixue?.connected ? '已连' : undefined,
      onPress: () => {
        triggerLightHaptic();
        router.push('/zhixue' as Href);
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
      title: '重点与关系图谱',
      meta: `${students.length} 名学生 · 周教学重点`,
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
      label: '待我确认',
      value: totalReviewBadge,
      accent: totalReviewBadge > 0,
      onPress: () => {
        triggerLightHaptic();
        setFactsOpen(true);
      },
    },
  ];

  return (
    <Screen
      hideTitle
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
      {/* #1 Focal Hero Card: Latest Teaching Asset Highlight (Zhixue or Asset Summary) */}
      <Card variant="elevated" padding="lg">
        <View style={{ gap: spacing.md }}>
          {latestZhixueSnap ? (
            <View style={{ gap: spacing.sm }}>
              <View style={styles.heroTopRow}>
                <Pill label="最新学情沉淀" tone="accent" />
                {typeof latestZhixueSnap.avg_score_rate === 'number' ? (
                  <Pill label={`均分率 ${latestZhixueSnap.avg_score_rate}%`} tone="neutral" />
                ) : null}
              </View>
              <View style={{ gap: 3 }}>
                <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                  {latestZhixueSnap.class_name} · {latestZhixueSnap.subject_name}（{latestZhixueSnap.month}）
                </Text>
                <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
                  {latestZhixueSnap.reports_count} 份作业 · {latestZhixueSnap.students_count} 名学生
                  {latestZhixueSnap.weak_points?.[0]?.title
                    ? ` · 重点补弱：${latestZhixueSnap.weak_points[0].title}`
                    : ''}
                </Text>
              </View>
              <Button
                title="查看学情与一键出月报 PDF"
                icon="doc.richtext"
                variant="primary"
                size="sm"
                fullWidth
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/zhixue' as Href);
                }}
              />
            </View>
          ) : (
            <View style={{ gap: spacing.sm }}>
              <Pill label="我的教学知识库" tone="neutral" />
              <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                把每一次备课、作业与课堂观察留在手边
              </Text>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                连接智学网或录一节课，小派会自动帮你沉淀学情与教学记忆。
              </Text>
              <Button
                title="连接智学网同步学情"
                icon="chart.bar.doc.horizontal.fill"
                variant="primary"
                size="sm"
                fullWidth
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/zhixue' as Href);
                }}
              />
            </View>
          )}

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
      </View>

      {/* 3. Compact Teaching Archives (Pure Records Only) */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="更多教学档案" />
        <GroupedList variant="flat">
          <Row
            title="班务工具"
            subtitle="积分 · 值日 · 排座 · 评语审校 · 家长会提词"
            icon="person.3"
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/classroom-studio' as Href);
            }}
          />
          <Row
            title="作业联动"
            subtitle="缺交与待订正 · 联动积分、变式卷与提醒草稿"
            icon="arrow.triangle.branch"
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/homework-action' as Href);
            }}
          />
          <Row
            title="云空间"
            subtitle="配额统计 · 去重 · 全文与公式检索 · 回收站"
            icon="icloud"
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/cloud-space' as Href);
            }}
          />
          <Row
            title="文档模板库"
            subtitle="学案 · 分层作业 · 试卷 · 校本教研（纯空行印刷）"
            icon="doc.richtext"
            value={templatesCount > 0 ? `${templatesCount} 套启用` : '去配置'}
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/templates' as Href);
            }}
          />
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
          <Row
            title="班级方案"
            subtitle="成绩分析 · 座位表 · 值日安排"
            icon="square.grid.2x2"
            chevron
            onPress={() => setClassroomOpen(true)}
          />
          {wslh.linked ? (
            <>
              <Row
                title="谈话录音库"
                subtitle="家校谈话录音与文字转写"
                icon="waveform"
                value={recordingsCount > 0 ? `${recordingsCount} 条` : undefined}
                chevron
                onPress={() => setRecordingsOpen(true)}
              />
              <Row
                title="通知模板库"
                subtitle="常用家长通知模板"
                icon="megaphone"
                value={noticesCount > 0 ? `${noticesCount} 份` : undefined}
                chevron
                onPress={() => setNoticeLibraryOpen(true)}
              />
            </>
          ) : null}
        </GroupedList>
      </View>

      {/* Clean Single Entry to Dedicated Settings Screen */}
      <GroupedList variant="flat">
        <Row
          title="全部设置与连接管理"
          subtitle="AI 密钥 · 主动交付 · 外部连接 · 隐私与账户"
          icon="gearshape"
          chevron
          onPress={() => {
            triggerLightHaptic();
            router.push('/settings' as Href);
          }}
        />
      </GroupedList>

      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />
      <SpaceInsightsSheet visible={insightsOpen} onClose={() => setInsightsOpen(false)} />
      <SpaceMaterialsSheet visible={materialsOpen} onClose={() => setMaterialsOpen(false)} />
      <SpaceMemoriesSheet visible={memoriesOpen} onClose={() => setMemoriesOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />
      <TeachingPrioritiesAndReflectionSheet
        visible={teachingNotesOpen}
        initialTab="priorities"
        onClose={() => setTeachingNotesOpen(false)}
      />

      {wslh.linked ? (
        <>
          <WslhQuickNoteSheet
            key="archive-recordings"
            visible={recordingsOpen}
            initialTab="recordings"
            onClose={() => setRecordingsOpen(false)}
          />
          <WslhNoticeLibrarySheet
            visible={noticeLibraryOpen}
            onClose={() => setNoticeLibraryOpen(false)}
          />
        </>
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
});
