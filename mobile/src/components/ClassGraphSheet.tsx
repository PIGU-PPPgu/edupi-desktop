import * as Clipboard from 'expo-clipboard';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type GraphBatchNoteEntry } from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import {
  useClassZeroNameDigestQuery,
  useDashboardData,
  useFusedStudentGraphQuery,
  useGraphBatchNoteMutation,
  useWorkspaceStudentEventsQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SegmentedControl,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

import { type GraphKind, StudentGraphView } from './StudentGraphView';

interface ClassGraphSheetProps {
  visible: boolean;
  onClose: () => void;
  initialClass?: string;
  initialKind?: GraphKind;
}

const QUIET_STUDENT_QUICK_TAGS = [
  '稳扎稳打',
  '计算细心',
  '爱独立思考',
  '书写工整',
  '听讲专注',
  '乐于助人',
  '偶有粗心',
  '可多鼓励发言',
] as const;

export function ClassGraphSheet({
  visible,
  onClose,
  initialClass = 'ALL',
  initialKind = 'learning',
}: ClassGraphSheetProps) {
  const { chartPalette, colors, isDark, radii, shadows, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const { students, classes } = useDashboardData();
  const [selectedClass, setSelectedClass] = useState<string>(initialClass);
  const [lastInitialClass, setLastInitialClass] = useState<string>(initialClass);
  if (initialClass !== lastInitialClass) {
    setLastInitialClass(initialClass);
    setSelectedClass(initialClass);
  }
  const eventsQuery = useWorkspaceStudentEventsQuery(visible);
  const fusedGraphQuery = useFusedStudentGraphQuery({
    className: selectedClass,
    enabled: visible,
  });
  const batchNoteMutation = useGraphBatchNoteMutation();

  const [blindspotModalOpen, setBlindspotModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'graph' | 'heatmap'>('graph');
  const [heatmapDensity, setHeatmapDensity] = useState<'matrix' | 'cards'>('matrix');
  const [focusedTopicKey, setFocusedTopicKey] = useState<string | null>(null);
  const [digestModalOpen, setDigestModalOpen] = useState(false);
  const [selectedTagsByStudent, setSelectedTagsByStudent] = useState<Record<string, string[]>>({});
  const [noteByStudent, setNoteByStudent] = useState<Record<string, string>>({});
  const [bulkFreeText, setBulkFreeText] = useState('');
  const digestQuery = useClassZeroNameDigestQuery({
    className: selectedClass,
    enabled: visible && digestModalOpen,
  });

  const filteredStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    return students.filter((s) => (s.class_name?.trim() || '未分班') === selectedClass);
  }, [selectedClass, students]);

  const filteredStudentIds = useMemo(
    () => new Set(filteredStudents.map((s) => s.student_id)),
    [filteredStudents],
  );

  const filteredEvents = useMemo(() => {
    const all = Array.isArray(eventsQuery.data?.records) ? eventsQuery.data.records : [];
    if (selectedClass === 'ALL') return all;
    return all.filter((ev) => {
      if (ev.class_name && ev.class_name.trim() === selectedClass) return true;
      if (Array.isArray(ev.student_ids)) {
        return ev.student_ids.some((id) => filteredStudentIds.has(id));
      }
      return false;
    });
  }, [eventsQuery.data, filteredStudentIds, selectedClass]);

  const fusedGraph = fusedGraphQuery.data ?? null;
  const radar = fusedGraph?.coverage_radar ?? null;
  const blindspotBatch = useMemo(
    () => (radar?.blindspot_students ?? []).slice(0, 5),
    [radar],
  );

  const studentIdByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of filteredStudents) {
      if (s.name && s.student_id) map.set(s.name.trim(), s.student_id);
    }
    for (const s of students) {
      if (s.name && s.student_id && !map.has(s.name.trim())) {
        map.set(s.name.trim(), s.student_id);
      }
    }
    return map;
  }, [filteredStudents, students]);

  const sortedHeatmapTopics = useMemo(() => {
    const topics = fusedGraph?.topic_summaries ?? [];
    return [...topics].sort((a, b) => {
      if (b.weak_students.length !== a.weak_students.length) {
        return b.weak_students.length - a.weak_students.length;
      }
      const ra = a.avg_score_rate ?? 100;
      const rb = b.avg_score_rate ?? 100;
      return ra - rb;
    });
  }, [fusedGraph]);

  const focusedTopic = useMemo(() => {
    if (sortedHeatmapTopics.length === 0) return null;
    if (!focusedTopicKey) return sortedHeatmapTopics[0];
    return (
      sortedHeatmapTopics.find((t) => `${t.subject}-${t.topic}` === focusedTopicKey) ??
      sortedHeatmapTopics[0]
    );
  }, [focusedTopicKey, sortedHeatmapTopics]);

  const resolveHeatLevel = (topic: (typeof sortedHeatmapTopics)[number]): number => {
    const weakCnt = topic.weak_students.length;
    const totalCnt = Math.max(
      1,
      weakCnt + topic.developing_students.length + topic.solid_students.length,
    );
    const weakRatio = weakCnt / totalCnt;
    const avgPct =
      typeof topic.avg_score_rate === 'number'
        ? topic.avg_score_rate <= 1
          ? topic.avg_score_rate * 100
          : topic.avg_score_rate
        : null;
    if (weakRatio >= 0.45 || (avgPct !== null && avgPct < 60)) return 5;
    if (weakRatio >= 0.28 || (avgPct !== null && avgPct < 72)) return 4;
    if (weakRatio >= 0.14 || (avgPct !== null && avgPct < 82)) return 3;
    if (weakCnt > 0 || topic.developing_students.length > 0) return 2;
    return 1;
  };

  const handleOpenStudentByName = (name: string) => {
    const sid = studentIdByName.get(name.trim());
    if (!sid) {
      showToast(`暂未在名册中定位到「${name}」`, 'info');
      return;
    }
    triggerLightHaptic();
    onClose();
    router.push(`/student/${encodeURIComponent(sid)}`);
  };

  const handleCopyZeroNameDigest = async () => {
    const md = digestQuery.data?.digest?.markdown;
    if (!md) return;
    await Clipboard.setStringAsync(md);
    triggerSuccessHaptic();
    showToast('零姓名班级学情简报已复制，可直接粘贴到家长群', 'success');
  };

  const toggleStudentTag = (studentId: string, tag: string) => {
    triggerSelectionHaptic();
    setSelectedTagsByStudent((prev) => {
      const cur = prev[studentId] ?? [];
      const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag].slice(0, 4);
      return { ...prev, [studentId]: next };
    });
  };

  const handleSubmitBlindspotNotes = async () => {
    const entries: GraphBatchNoteEntry[] = [];
    for (const stu of blindspotBatch) {
      const tags = selectedTagsByStudent[stu.student_id] ?? [];
      const summary = (noteByStudent[stu.student_id] || '').trim();
      if (tags.length === 0 && !summary) continue;
      entries.push({
        student_id: stu.student_id,
        student_name: stu.name,
        class_name: stu.class_name,
        kind: 'learning',
        topic: tags[0] || '课堂观察补盲',
        summary: summary || `课堂印象：${tags.join('、')}`,
        tags,
      });
    }
    const trimmedRaw = bulkFreeText.trim();
    if (entries.length === 0 && !trimmedRaw) {
      showToast('请先点选标签或输入至少一条学生表现', 'error');
      return;
    }

    try {
      const scoreLines = trimmedRaw
        .split(/\n+/u)
        .filter((ln) => /\d{1,3}(?:\.\d)?\s*(?:分|%|$|\|)/u.test(ln)).length;
      const res = await batchNoteMutation.mutateAsync({
        entries,
        rawText: trimmedRaw || undefined,
        sourceKind: scoreLines >= 3 ? 'grade_import' : 'quick_note',
        defaultTopic: scoreLines >= 3 ? '阶段测验成绩' : '课堂观察补盲',
      });
      triggerSuccessHaptic();
      setSelectedTagsByStudent({});
      setNoteByStudent({});
      setBulkFreeText('');
      setBlindspotModalOpen(false);
      showToast(
        `已入图谱：新增 ${res.inserted_events} 条记录${res.updated_traits > 0 ? `，更新 ${res.updated_traits} 位学生特点` : ''}`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '补盲保存失败，请稍后重试', 'error');
    }
  };

  const isRefreshing = eventsQuery.isRefetching || fusedGraphQuery.isRefetching;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}>
      <View
        style={[
          styles.root,
          {
            backgroundColor: colors.canvas,
            paddingTop: insets.top + 6,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}>
        {/* Compact Full-Screen Studio Header */}
        <View style={[styles.header, { borderBottomColor: colors.separator }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭图谱"
            hitSlop={10}
            onPress={() => {
              triggerLightHaptic();
              onClose();
            }}
            style={({ pressed }) => [
              styles.closePill,
              { backgroundColor: colors.surfaceSoft, opacity: pressed ? 0.72 : 1 },
            ]}>
            <SymbolIcon name="xmark" size={14} color={colors.text} weight="semibold" />
          </Pressable>

          <View style={styles.titleBlock}>
            <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
              全班知识与关系图谱
            </Text>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
              {selectedClass === 'ALL' ? '全部班级' : selectedClass} · {filteredStudents.length} 名学生
              {fusedGraph
                ? ` · 知识 ${fusedGraph.knowledge_items.length} · 关系 ${fusedGraph.relationship_edges.length}`
                : ` · ${filteredEvents.length} 条记录`}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={isRefreshing}
            hitSlop={10}
            onPress={() => {
              triggerLightHaptic();
              void Promise.all([eventsQuery.refetch(), fusedGraphQuery.refetch()]);
            }}
            style={({ pressed }) => [
              styles.refreshBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.pill,
                opacity: isRefreshing ? 0.5 : pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon
              name="arrow.clockwise"
              size={12}
              color={colors.accent}
              weight="semibold"
            />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              {isRefreshing ? '刷新中' : '刷新'}
            </Text>
          </Pressable>
        </View>

        {/* Class Filter Strip (Compact, Non-Squeezing) */}
        {classes.length > 1 ? (
          <View style={styles.filterWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.filterRow, { paddingHorizontal: spacing.md }]}>
              {['ALL', ...classes].map((cls) => {
                const active = selectedClass === cls;
                return (
                  <Pressable
                    key={cls}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedClass(cls);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderRadius: radii.pill,
                        backgroundColor: active ? colors.text : colors.surfaceSoft,
                        borderColor: active ? colors.text : colors.separator,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: active ? colors.canvas : colors.textMuted,
                          fontWeight: active ? '700' : '500',
                        },
                      ]}>
                      {cls === 'ALL' ? `全部班级 (${students.length})` : cls}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* M90 Visual 3-Axis Coverage Radar Strip & 15s Quiet-Student Blindspot Entry */}
        {radar && radar.total_students > 0 ? (
          <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs + 2 }}>
            <View
              style={[
                styles.radarCard,
                shadows.sm,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={styles.radarTopRow}>
                <Text
                  numberOfLines={1}
                  style={[typography.caption2, { color: colors.textDim, fontWeight: '600', flex: 1 }]}>
                  全班图谱覆盖度（智学 + 排座 + 观察）
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setBlindspotModalOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.blindspotBtn,
                    {
                      backgroundColor: colors.accentSoft,
                      borderRadius: radii.pill,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}>
                  <SymbolIcon name="sparkles" size={11} color={colors.accent} weight="semibold" />
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                    {radar.blindspot_count > 0 ? `${radar.blindspot_count} 位安静生补一句` : '批量快记 / 导成绩'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.radarMeterRow}>
                {(
                  [
                    {
                      key: 'knowledge',
                      label: '知识',
                      val: radar.knowledge_covered,
                      color: chartPalette.slate,
                    },
                    {
                      key: 'relation',
                      label: '关系',
                      val: radar.relation_covered,
                      color: chartPalette.pine,
                    },
                    {
                      key: 'observation',
                      label: '观察',
                      val: radar.observation_covered,
                      color: chartPalette.terracotta,
                    },
                  ] as const
                ).map((axis) => {
                  const pct = Math.min(100, Math.round((axis.val / Math.max(1, radar.total_students)) * 100));
                  return (
                    <View key={axis.key} style={styles.radarMeterCol}>
                      <View style={styles.radarMeterLabelRow}>
                        <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                          {axis.label}
                        </Text>
                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                          ]}>
                          {axis.val}/{radar.total_students}
                        </Text>
                      </View>
                      <View style={[styles.radarBarTrack, { backgroundColor: colors.track }]}>
                        <View
                          style={{
                            width: `${Math.max(axis.val > 0 ? 6 : 0, pct)}%`,
                            height: '100%',
                            borderRadius: 2,
                            backgroundColor: axis.color,
                          }}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          </View>
        ) : null}

        {/* M93 View Switcher (Graph | Heatmap Matrix) + Zero-Name Parent Digest */}
        <View style={[styles.modeToolbar, { paddingHorizontal: spacing.md, paddingTop: spacing.xs + 2 }]}>
          <View style={{ flex: 1 }}>
            <SegmentedControl
              value={viewMode}
              onChange={(next) => {
                triggerSelectionHaptic();
                setViewMode(next as 'graph' | 'heatmap');
              }}
              options={[
                { value: 'graph', label: '连线图谱' },
                {
                  value: 'heatmap',
                  label:
                    sortedHeatmapTopics.length > 0
                      ? `热力矩阵 (${sortedHeatmapTopics.length})`
                      : '热力矩阵',
                },
              ]}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setDigestModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.digestBtn,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.border,
                borderRadius: radii.md,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon name="checkmark.shield.fill" size={13} color={colors.success} />
            <Text style={[typography.caption2, { color: colors.text, fontWeight: '700' }]}>
              零姓名简报
            </Text>
          </Pressable>
        </View>

        {/* Full-Height Interactive Fused Graph OR M93 Class Knowledge Heatmap Matrix */}
        <View style={[styles.canvasHost, { paddingHorizontal: spacing.md, paddingTop: spacing.sm }]}>
          {viewMode === 'graph' ? (
            <StudentGraphView
              events={filteredEvents}
              students={filteredStudents}
              fusedGraph={fusedGraph}
              loading={eventsQuery.isLoading && fusedGraphQuery.isLoading}
              fullScreen
              initialKind={initialKind}
              onOpenStudent={(sid) => {
                onClose();
                router.push(`/student/${encodeURIComponent(sid)}`);
              }}
            />
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.sm, paddingBottom: 24 }}>
              <View style={styles.heatmapLegendRow}>
                {heatmapDensity === 'matrix' ? (
                  <View style={styles.heatScaleRow}>
                    <Text style={[typography.caption2, { color: colors.textDim }]}>稳固</Text>
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <View
                        key={`hl-${lvl}`}
                        style={[
                          styles.heatScaleSwatch,
                          {
                            backgroundColor: chartPalette.heatmapScale[lvl],
                            borderColor: colors.separator,
                          },
                        ]}
                      />
                    ))}
                    <Text style={[typography.caption2, { color: colors.textDim }]}>待补强</Text>
                  </View>
                ) : (
                  <>
                    <View style={styles.legendItem}>
                      <View style={[styles.legendDot, { backgroundColor: colors.danger }]} />
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>薄弱待补</Text>
                    </View>
                    <View style={styles.legendItem}>
                      <View style={[styles.legendDot, { backgroundColor: colors.warning }]} />
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>巩固中</Text>
                    </View>
                    <View style={styles.legendItem}>
                      <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>掌握稳固</Text>
                    </View>
                  </>
                )}
                <View style={{ flex: 1 }} />
                {sortedHeatmapTopics.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setHeatmapDensity((prev) => (prev === 'matrix' ? 'cards' : 'matrix'));
                    }}
                    style={({ pressed }) => [
                      styles.densityTogglePill,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.separator,
                        borderRadius: radii.pill,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}>
                    <SymbolIcon
                      name={heatmapDensity === 'matrix' ? 'list.bullet' : 'square.grid.3x3'}
                      size={11}
                      color={colors.accent}
                      weight="semibold"
                    />
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                      {heatmapDensity === 'matrix' ? '展开明细' : '方阵总览'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {sortedHeatmapTopics.length === 0 ? (
                <EmptyState
                  icon="square.grid.3x3"
                  title="暂无知识点热力数据"
                  message="同步智学网作业、粘贴成绩单或拍一张错题照片写入图谱后，全班热力矩阵会自动生成。"
                />
              ) : (() => {
                const renderTopicCard = (topic: (typeof sortedHeatmapTopics)[number]) => {
                  const weakCnt = topic.weak_students.length;
                  const devCnt = topic.developing_students.length;
                  const solidCnt = topic.solid_students.length;
                  const totalCnt = Math.max(1, weakCnt + devCnt + solidCnt);
                  const avgPct =
                    typeof topic.avg_score_rate === 'number'
                      ? topic.avg_score_rate <= 1
                        ? Math.round(topic.avg_score_rate * 100)
                        : Math.round(topic.avg_score_rate)
                      : null;

                  return (
                    <Card key={`${topic.subject}-${topic.topic}`} variant="elevated" padding="sm">
                      <View style={{ gap: 8 }}>
                        <View style={styles.heatmapHeaderRow}>
                          <Text
                            style={[
                              typography.callout,
                              { color: colors.text, fontWeight: '700', flex: 1 },
                            ]}>
                            {topic.topic}
                          </Text>
                          {topic.subject ? <Pill label={topic.subject} tone="neutral" /> : null}
                          {avgPct !== null ? (
                            <Pill
                              label={`均分 ${avgPct}%`}
                              tone={avgPct < 72 ? 'accent' : 'neutral'}
                            />
                          ) : null}
                        </View>

                        {/* Proportional 3-Band Heatmap Bar */}
                        <View
                          style={[
                            styles.heatmapBarTrack,
                            { backgroundColor: colors.track, borderRadius: radii.pill },
                          ]}>
                          {weakCnt > 0 ? (
                            <View
                              style={{
                                flex: weakCnt / totalCnt,
                                backgroundColor: colors.danger,
                                height: '100%',
                              }}
                            />
                          ) : null}
                          {devCnt > 0 ? (
                            <View
                              style={{
                                flex: devCnt / totalCnt,
                                backgroundColor: colors.warning,
                                height: '100%',
                              }}
                            />
                          ) : null}
                          {solidCnt > 0 ? (
                            <View
                              style={{
                                flex: solidCnt / totalCnt,
                                backgroundColor: colors.success,
                                height: '100%',
                              }}
                            />
                          ) : null}
                        </View>

                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                          ]}>
                          待补弱 {weakCnt} 人 · 巩固中 {devCnt} 人 · 掌握稳固 {solidCnt} 人
                        </Text>

                        {weakCnt > 0 ? (
                          <View style={{ gap: 4 }}>
                            <Text style={[typography.caption2, { color: colors.danger, fontWeight: '700' }]}>
                              薄弱待补（{weakCnt}）
                            </Text>
                            <View style={styles.tagWrap}>
                              {topic.weak_students.slice(0, 12).map((name) => (
                                <Pressable
                                  key={`w-${name}`}
                                  accessibilityRole="button"
                                  onPress={() => handleOpenStudentByName(name)}
                                  style={[
                                    styles.studentChip,
                                    {
                                      backgroundColor: colors.accentSoft,
                                      borderColor: colors.accent,
                                      borderRadius: radii.pill,
                                    },
                                  ]}>
                                  <Text
                                    style={[
                                      typography.caption2,
                                      { color: colors.accent, fontWeight: '600' },
                                    ]}>
                                    {name}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        ) : null}

                        {devCnt > 0 ? (
                          <View style={{ gap: 4 }}>
                            <Text style={[typography.caption2, { color: colors.warning, fontWeight: '700' }]}>
                              巩固中（{devCnt}）
                            </Text>
                            <View style={styles.tagWrap}>
                              {topic.developing_students.slice(0, 10).map((name) => (
                                <Pressable
                                  key={`d-${name}`}
                                  accessibilityRole="button"
                                  onPress={() => handleOpenStudentByName(name)}
                                  style={[
                                    styles.studentChip,
                                    {
                                      backgroundColor: colors.surfaceSoft,
                                      borderColor: colors.border,
                                      borderRadius: radii.pill,
                                    },
                                  ]}>
                                  <Text style={[typography.caption2, { color: colors.text }]}>
                                    {name}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        ) : null}

                        {topic.peer_tutor_suggestions.length > 0 ? (
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>
                            安全互助建议：
                            {topic.peer_tutor_suggestions
                              .slice(0, 2)
                              .map((p) => `${p.tutor} → ${p.learner}`)
                              .join('；')}
                          </Text>
                        ) : null}

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            const clsTitle = selectedClass === 'ALL' ? '本班' : selectedClass;
                            const prompt = `为${clsTitle}排版一份围绕「${topic.subject ? `${topic.subject}·` : ''}${topic.topic}」的 A4 分层巩固练习单（基础过关 3 题 + 巩固提升 2 题 + 拓展挑战 1 题，附简明答案与易错提醒），卷面严禁出现任何学生姓名。`;
                            if (workspaceId) {
                              void triggerHeadlessJob({
                                workspaceId,
                                jobKind: 'variant_practice',
                                title: `${clsTitle}「${topic.topic}」分层巩固卷`,
                                prompt,
                                className: selectedClass === 'ALL' ? undefined : selectedClass,
                                subject: topic.subject || undefined,
                              })
                                .then(() => {
                                  triggerSuccessHaptic();
                                  showToast(`已在后台排版「${topic.topic}」分层巩固卷，做好直接预览打印`, 'success');
                                  onClose();
                                })
                                .catch(() => {
                                  showToast('后台生成启动失败，请稍后重试');
                                });
                              return;
                            }
                            onClose();
                            router.push({
                              pathname: '/chat',
                              params: { prompt, autoSend: '1' },
                            } as unknown as Href);
                          }}
                          style={[
                            styles.topicActionBtn,
                            {
                              backgroundColor: colors.surfaceSoft,
                              borderColor: colors.separator,
                              borderRadius: radii.md,
                            },
                          ]}>
                          <SymbolIcon name="doc.richtext" size={13} color={colors.accent} />
                          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                            出「{topic.topic}」全班分层巩固卷 (PDF)
                          </Text>
                        </Pressable>
                      </View>
                    </Card>
                  );
                };

                if (heatmapDensity === 'cards') {
                  return sortedHeatmapTopics.map((topic) => renderTopicCard(topic));
                }

                return (
                  <View style={{ gap: spacing.sm }}>
                    {/* Pigou Activity-Heatmap Inspired 5-Level Matrix Grid */}
                    <View style={styles.matrixGrid}>
                      {sortedHeatmapTopics.map((topic) => {
                        const key = `${topic.subject}-${topic.topic}`;
                        const active = focusedTopic
                          ? `${focusedTopic.subject}-${focusedTopic.topic}` === key
                          : false;
                        const level = resolveHeatLevel(topic);
                        const tileBg = chartPalette.heatmapScale[level];
                        const isHighHeat = level >= 4;
                        const textCol = isHighHeat ? (isDark ? '#141413' : '#FFFFFF') : colors.text;
                        const subCol = isHighHeat
                          ? isDark
                            ? 'rgba(20,20,19,0.78)'
                            : 'rgba(255,255,255,0.86)'
                          : colors.textMuted;
                        const avgPct =
                          typeof topic.avg_score_rate === 'number'
                            ? topic.avg_score_rate <= 1
                              ? Math.round(topic.avg_score_rate * 100)
                              : Math.round(topic.avg_score_rate)
                            : null;

                        return (
                          <Pressable
                            key={key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setFocusedTopicKey(key);
                            }}
                            style={({ pressed }) => [
                              styles.matrixTile,
                              {
                                backgroundColor: tileBg,
                                borderColor: active ? colors.text : colors.separator,
                                borderWidth: active ? 1.6 : StyleSheet.hairlineWidth,
                                borderRadius: radii.md,
                                opacity: pressed ? 0.85 : 1,
                              },
                            ]}>
                            <Text
                              numberOfLines={2}
                              style={[typography.caption1, { color: textCol, fontWeight: '700', lineHeight: 16 }]}>
                              {topic.topic}
                            </Text>
                            <View style={styles.matrixMetaRow}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  typography.caption2,
                                  { color: subCol, fontWeight: '600', fontVariant: ['tabular-nums'] },
                                ]}>
                                {topic.weak_students.length > 0
                                  ? `待补 ${topic.weak_students.length}人`
                                  : avgPct !== null
                                    ? `均分 ${avgPct}%`
                                    : '掌握良好'}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>

                    {focusedTopic ? (
                      <View style={{ gap: 6 }}>
                        <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                          当前选中知识点明细（点学生姓名直达档案）
                        </Text>
                        {renderTopicCard(focusedTopic)}
                      </View>
                    ) : null}
                  </View>
                );
              })()}
            </ScrollView>
          )}
        </View>

        {/* 15-Second Quiet-Student Blindspot Quick-Note & Grade Paste Modal */}
        <Modal
          visible={blindspotModalOpen}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setBlindspotModalOpen(false)}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={[styles.root, { backgroundColor: colors.canvas, paddingTop: 14 }]}>
            <View style={[styles.header, { borderBottomColor: colors.separator }]}>
              <View style={styles.titleBlock}>
                <Text style={[typography.headline, { color: colors.text }]}>
                  15 秒给安静同学补一句
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  挑出最久未记录的 5 位同学点选标签，或直接粘贴成绩表/批量口述自动入图谱
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => setBlindspotModalOpen(false)}
                style={[styles.closePill, { backgroundColor: colors.surfaceSoft }]}>
                <SymbolIcon name="xmark" size={14} color={colors.text} weight="semibold" />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={{ padding: spacing.md, gap: spacing.md, paddingBottom: 32 }}
              keyboardShouldPersistTaps="handled">
              {blindspotBatch.map((stu) => {
                const picked = selectedTagsByStudent[stu.student_id] ?? [];
                return (
                  <View
                    key={stu.student_id}
                    style={[
                      styles.blindspotCard,
                      {
                        backgroundColor: colors.surfaceElevated,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <View style={styles.blindspotCardTop}>
                      <Text style={[typography.callout, { color: colors.text, fontWeight: '700' }]}>
                        {stu.name}
                      </Text>
                      {stu.class_name ? <Pill label={stu.class_name} tone="neutral" /> : null}
                      {typeof stu.avg_score_rate === 'number' ? (
                        <Pill label={`均分率 ${stu.avg_score_rate}%`} tone="accent" />
                      ) : null}
                      <View style={{ flex: 1 }} />
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {stu.observation_count === 0 ? '暂无观察记录' : `${stu.days_since_last_observation ?? 30}天前`}
                      </Text>
                    </View>

                    <View style={styles.tagWrap}>
                      {QUIET_STUDENT_QUICK_TAGS.map((tag) => {
                        const on = picked.includes(tag);
                        return (
                          <Pressable
                            key={tag}
                            accessibilityRole="button"
                            onPress={() => toggleStudentTag(stu.student_id, tag)}
                            style={{
                              paddingHorizontal: 9,
                              paddingVertical: 4,
                              borderRadius: radii.pill,
                              backgroundColor: on ? colors.accent : colors.surfaceSoft,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: on ? colors.accent : colors.separator,
                            }}>
                            <Text
                              style={[
                                typography.caption2,
                                {
                                  color: on ? '#FFFFFF' : colors.textMuted,
                                  fontWeight: on ? '700' : '500',
                                },
                              ]}>
                              {tag}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <TextInput
                      value={noteByStudent[stu.student_id] ?? ''}
                      onChangeText={(val) =>
                        setNoteByStudent((prev) => ({ ...prev, [stu.student_id]: val }))
                      }
                      placeholder={`可选：补一句关于${stu.name}的具体表现（如：几何证明步骤规范）`}
                      placeholderTextColor={colors.textDim}
                      style={[
                        styles.noteInput,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                  </View>
                );
              })}

              {/* Bulk Voice Dictation or Grade Table Paste Box */}
              <View
                style={[
                  styles.blindspotCard,
                  {
                    backgroundColor: colors.surfaceElevated,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <Text style={[typography.callout, { color: colors.text, fontWeight: '700' }]}>
                  或粘贴成绩表 / 语音连说多条表现
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  支持直接粘贴「姓名 分数」成绩表，或连说「甲和乙今天互助讲题很积极，丙一元一次方程移项漏变号」，小派会自动拆解入图谱。
                </Text>
                <TextInput
                  multiline
                  value={bulkFreeText}
                  onChangeText={setBulkFreeText}
                  placeholder="粘贴成绩表或语音输入多条观察..."
                  placeholderTextColor={colors.textDim}
                  style={[
                    styles.bulkInput,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.sm,
                    },
                  ]}
                />
              </View>

              <Button
                title={batchNoteMutation.isPending ? '正在写入图谱...' : '保存并刷新全班图谱'}
                variant="primary"
                fullWidth
                loading={batchNoteMutation.isPending}
                onPress={() => {
                  void handleSubmitBlindspotNotes();
                }}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        </Modal>

        {/* M93 Zero-Name Parent Meeting Class Diagnosis Digest Modal */}
        <Modal
          visible={digestModalOpen}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setDigestModalOpen(false)}>
          <View style={[styles.root, { backgroundColor: colors.canvas, paddingTop: 14 }]}>
            <View style={[styles.header, { borderBottomColor: colors.separator }]}>
              <View style={styles.titleBlock}>
                <Text style={[typography.headline, { color: colors.text }]}>
                  零姓名家长会学情诊断简报
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  班级聚合数据自动生成 · 全文经硬校验零学生姓名泄漏
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => setDigestModalOpen(false)}
                style={[styles.closePill, { backgroundColor: colors.surfaceSoft }]}>
                <SymbolIcon name="xmark" size={14} color={colors.text} weight="semibold" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ padding: spacing.md, gap: spacing.md, paddingBottom: 32 }}>
              {digestQuery.isLoading ? (
                <View style={{ gap: spacing.sm }}>
                  <SkeletonCard lines={3} />
                  <SkeletonCard lines={4} />
                </View>
              ) : digestQuery.data?.digest ? (
                <>
                  <Card variant="soft" padding="sm">
                    <View style={{ gap: 6 }}>
                      <View style={styles.heatmapHeaderRow}>
                        <SymbolIcon name="checkmark.shield.fill" size={16} color={colors.success} />
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                          {digestQuery.data.digest.class_name} · 零姓名校验通过（0 姓名泄漏）
                        </Text>
                      </View>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        班级人数 {digestQuery.data.digest.total_students} 人 · 已汇总学情{' '}
                        {digestQuery.data.digest.knowledge_covered} 人
                        {digestQuery.data.digest.avg_class_score_rate !== null
                          ? ` · 近期均分率 ${digestQuery.data.digest.avg_class_score_rate}%`
                          : ''}
                      </Text>
                    </View>
                  </Card>

                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                      一、班级整体态势
                    </Text>
                    {digestQuery.data.digest.highlights.map((h, idx) => (
                      <Text
                        key={`hl-${idx}`}
                        style={[typography.footnote, { color: colors.text, lineHeight: 20 }]}>
                        • {h}
                      </Text>
                    ))}
                  </View>

                  {digestQuery.data.digest.top_weak_topics.length > 0 ? (
                    <View style={{ gap: 8 }}>
                      <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                        二、重点知识点分布（纯聚合人数）
                      </Text>
                      {digestQuery.data.digest.top_weak_topics.map((t) => (
                        <Card key={`dig-${t.subject}-${t.topic}`} variant="soft" padding="sm">
                          <View style={{ gap: 4 }}>
                            <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                              {t.subject} · {t.topic}
                              {t.avg_score_rate !== null ? `（班级均分 ${t.avg_score_rate}%）` : ''}
                            </Text>
                            <Text style={[typography.caption2, { color: colors.textMuted }]}>
                              掌握稳固 {t.solid_count} 人 · 巩固中 {t.developing_count} 人 · 待补弱 {t.weak_count} 人
                            </Text>
                            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                              {t.home_school_tip}
                            </Text>
                          </View>
                        </Card>
                      ))}
                    </View>
                  ) : null}

                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                      三、家校协同建议
                    </Text>
                    {digestQuery.data.digest.home_school_actions.map((act, idx) => (
                      <Text
                        key={`act-${idx}`}
                        style={[typography.footnote, { color: colors.text, lineHeight: 20 }]}>
                        {idx + 1}. {act}
                      </Text>
                    ))}
                  </View>

                  <View style={{ gap: spacing.sm, marginTop: 4 }}>
                    <Button
                      title="一键复制发家长群（零姓名安全版）"
                      icon="doc.on.doc"
                      fullWidth
                      onPress={() => void handleCopyZeroNameDigest()}
                    />
                    <Button
                      title="后台生成家长会发言稿与演示大纲"
                      icon="doc.richtext"
                      variant="secondary"
                      fullWidth
                      onPress={() => {
                        triggerLightHaptic();
                        const prompt = digestQuery.data!.digest.expand_prompt;
                        if (workspaceId) {
                          void triggerHeadlessJob({
                            workspaceId,
                            jobKind: 'generate_doc',
                            title: `${selectedClass === 'ALL' ? '本班' : selectedClass} 家长会发言稿与大纲`,
                            prompt,
                            className: selectedClass === 'ALL' ? undefined : selectedClass,
                            format: 'word_docx',
                            includeExamHeader: false,
                          })
                            .then(() => {
                              triggerSuccessHaptic();
                              showToast('已在后台生成家长会发言稿 Word，做好后在横幅直接打开', 'success');
                              setDigestModalOpen(false);
                              onClose();
                            })
                            .catch(() => {
                              showToast('后台启动失败，请稍后重试');
                            });
                          return;
                        }
                        setDigestModalOpen(false);
                        onClose();
                        router.push({
                          pathname: '/chat',
                          params: { prompt, autoSend: '1' },
                        } as unknown as Href);
                      }}
                    />
                  </View>
                </>
              ) : (
                <EmptyState
                  icon="doc.text"
                  title="暂时无法生成诊断简报"
                  message="请先刷新班级图谱或确保网络畅通后重试。"
                />
              )}
            </ScrollView>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: 1,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 30,
  },
  filterWrap: {
    paddingTop: 10,
  },
  filterRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  radarCard: {
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  radarTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  radarMeterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  radarMeterCol: {
    flex: 1,
    gap: 4,
  },
  radarMeterLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  radarBarTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  blindspotBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  canvasHost: {
    flex: 1,
  },
  blindspotCard: {
    padding: 12,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  blindspotCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  noteInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  bulkInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 88,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  modeToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  digestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 34,
    borderWidth: StyleSheet.hairlineWidth,
  },
  heatmapLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  heatScaleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heatScaleSwatch: {
    width: 11,
    height: 11,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  densityTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  matrixGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  matrixTile: {
    width: '31.5%',
    flexGrow: 1,
    minHeight: 62,
    paddingHorizontal: 9,
    paddingVertical: 8,
    justifyContent: 'space-between',
    gap: 4,
  },
  matrixMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  heatmapHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heatmapBarTrack: {
    flexDirection: 'row',
    height: 8,
    overflow: 'hidden',
    width: '100%',
  },
  studentChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topicActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
});
