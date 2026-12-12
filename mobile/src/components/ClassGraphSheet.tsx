import { useRouter } from 'expo-router';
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
import {
  useDashboardData,
  useFusedStudentGraphQuery,
  useGraphBatchNoteMutation,
  useWorkspaceStudentEventsQuery,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Pill,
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
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { showToast } = useToast();
  const { students, classes } = useDashboardData();
  const [selectedClass, setSelectedClass] = useState<string>(initialClass);
  const eventsQuery = useWorkspaceStudentEventsQuery(visible);
  const fusedGraphQuery = useFusedStudentGraphQuery({
    className: selectedClass,
    enabled: visible,
  });
  const batchNoteMutation = useGraphBatchNoteMutation();

  const [blindspotModalOpen, setBlindspotModalOpen] = useState(false);
  const [selectedTagsByStudent, setSelectedTagsByStudent] = useState<Record<string, string[]>>({});
  const [noteByStudent, setNoteByStudent] = useState<Record<string, string>>({});
  const [bulkFreeText, setBulkFreeText] = useState('');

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

        {/* M90 Coverage Radar & 15s Quiet-Student Blindspot Entry */}
        {radar && radar.total_students > 0 ? (
          <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs + 2 }}>
            <View
              style={[
                styles.radarCard,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                  全班覆盖度雷达（智学网 + 排座/结对 + 观察自动融合）
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  知识 {radar.knowledge_covered}/{radar.total_students} · 关系 {radar.relation_covered}/
                  {radar.total_students} · 观察 {radar.observation_covered}/{radar.total_students}
                </Text>
              </View>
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
                <SymbolIcon name="sparkles" size={12} color={colors.accent} weight="semibold" />
                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                  {radar.blindspot_count > 0 ? `${radar.blindspot_count} 位安静生补一句` : '批量快记 / 导成绩'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Full-Height Interactive Fused Graph Studio */}
        <View style={[styles.canvasHost, { paddingHorizontal: spacing.md, paddingTop: spacing.sm }]}>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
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
});
