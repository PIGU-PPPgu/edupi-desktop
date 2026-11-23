import { BlurView } from 'expo-blur';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type StudentEventRecord } from '@/api';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { StudentGraphView } from '@/components/StudentGraphView';
import {
  useDashboardData,
  useDeleteStudentEventMutation,
  useStudentEventsQuery,
  useUpdateStudentProfileMutation,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  Button,
  Card,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  IconButton,
  Pill,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatShortDate, getTodayIso } from '@/utils/date';

type DossierTab = 'events' | 'graph' | 'trajectory' | 'parent';

export default function StudentDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const studentId = typeof id === 'string' ? decodeURIComponent(id) : '';
  const { colors, isDark, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();

  const { query: dashboardQuery, students } = useDashboardData();
  const eventsQuery = useStudentEventsQuery(studentId);
  const deleteEventMutation = useDeleteStudentEventMutation(studentId);
  const updateProfileMutation = useUpdateStudentProfileMutation();

  const [section, setSection] = useState<DossierTab>('events');
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<StudentEventRecord | null>(null);
  const [inspectingEvent, setInspectingEvent] = useState<StudentEventRecord | null>(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editClass, setEditClass] = useState('');
  const [editTraitsText, setEditTraitsText] = useState('');
  const [newParentNote, setNewParentNote] = useState('');

  const student = useMemo(
    () => students.find((item) => item.student_id === studentId) ?? null,
    [studentId, students],
  );

  const traits = useMemo(() => {
    const raw = Array.isArray(student?.profile?.traits) ? student.profile.traits : [];
    return raw.filter((trait): trait is string => typeof trait === 'string' && trait.trim().length > 0);
  }, [student]);

  const trajectory = useMemo(() => {
    const items = Array.isArray(student?.profile?.trajectory)
      ? [...student.profile.trajectory]
      : [];
    return items.sort((a, b) => (b?.date || '').localeCompare(a?.date || ''));
  }, [student]);

  const parentNotes = useMemo(() => {
    const items = Array.isArray(student?.profile?.parent_notes)
      ? [...student.profile.parent_notes]
      : [];
    return items.sort((a, b) => (b?.date || '').localeCompare(a?.date || ''));
  }, [student]);

  const events = Array.isArray(eventsQuery.data?.records) ? eventsQuery.data.records : [];
  const isRefreshing = dashboardQuery.isRefetching || eventsQuery.isRefetching;

  const handleRefresh = () => {
    void dashboardQuery.refetch();
    void eventsQuery.refetch();
  };

  const confirmDeleteEvent = (ev: StudentEventRecord) => {
    Alert.alert('删除观察记录', '删除后该记录将从学生档案中移除，且不可撤销。确认删除？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteEventMutation.mutateAsync({
                eventId: ev.id,
                expectedRevision: ev.revision,
              });
              triggerSuccessHaptic();
              setInspectingEvent(null);
              showToast('已删除观察记录', 'success');
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const openProfileEdit = () => {
    if (!student) return;
    setEditName(student.name || '');
    setEditClass(student.class_name || '');
    setEditTraitsText(traits.join('\n'));
    setNewParentNote('');
    setProfileEditOpen(true);
  };

  const handleSaveProfile = async () => {
    if (!student) return;
    if (!editName.trim()) {
      triggerErrorHaptic();
      showToast('学生姓名不能为空', 'warning');
      return;
    }
    const nextTraits = editTraitsText
      .split(/[\n,，；;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const existingNotes = Array.isArray(student.profile?.parent_notes)
      ? [...student.profile.parent_notes]
      : [];
    const nextParentNotes = newParentNote.trim()
      ? [...existingNotes, { date: getTodayIso(), note: newParentNote.trim() }]
      : existingNotes;
    try {
      await updateProfileMutation.mutateAsync({
        studentId: student.student_id,
        expectedRevision: student.revision,
        name: editName.trim(),
        className: editClass.trim(),
        traits: nextTraits,
        parentNotes: nextParentNotes,
      });
      triggerSuccessHaptic();
      showToast('学生档案已更新并同步', 'success');
      setProfileEditOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存档案失败', 'error');
    }
  };

  const navHeight = insets.top + COMPACT_NAV_HEIGHT;

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvasPlain }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.canvasPlain }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(event) => {
          const passed = event.nativeEvent.contentOffset.y > 76;
          if (passed !== scrolledHeader) {
            setScrolledHeader(passed);
          }
        }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
            progressViewOffset={navHeight}
          />
        }
        contentContainerStyle={{
          paddingTop: navHeight + 12,
          paddingHorizontal: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
          gap: spacing.lg,
        }}>
        {student ? (
          <>
            {/* Pure Notion Document Page Header */}
            <View style={[styles.pageHeader, { borderBottomColor: colors.separator }]}>
              <View style={styles.heroHeader}>
                <Avatar name={student.name || '学生'} seed={student.student_id} size={52} />
                <View style={styles.heroInfo}>
                  <Text style={[typography.title1, { color: colors.text }]}>{student.name}</Text>
                  <View style={styles.metaRow}>
                    <Pill label={student.class_name?.trim() || '未分班'} tone="neutral" />
                    <Pill label={`档案 v${student.revision ?? 1}`} tone="neutral" />
                  </View>
                </View>
              </View>

              {traits.length > 0 ? (
                <View style={styles.traitsWrap}>
                  {traits.map((trait, index) => (
                    <Pill key={`${trait}-${index}`} label={trait} tone="neutral" />
                  ))}
                </View>
              ) : null}
            </View>

            <SegmentedControl
              value={section}
              onChange={setSection}
              options={[
                { value: 'events', label: '观察', badge: events.length },
                { value: 'graph', label: '图谱' },
                { value: 'trajectory', label: '轨迹', badge: trajectory.length },
                { value: 'parent', label: '家校', badge: parentNotes.length },
              ]}
            />

            {section === 'graph' ? (
              <StudentGraphView
                events={events}
                students={students}
                singleStudent={student}
                loading={eventsQuery.isLoading}
                onSelectEvent={(ev) => setInspectingEvent(ev)}
                onQuickAddObservation={() => {
                  setEditingEvent(null);
                  setComposeOpen(true);
                }}
              />
            ) : null}

            {section === 'events' ? (
              eventsQuery.isLoading ? (
                <View style={{ gap: spacing.sm }}>
                  <SkeletonCard lines={2} />
                  <SkeletonCard lines={2} />
                </View>
              ) : eventsQuery.error ? (
                <EmptyState
                  icon="exclamationmark.triangle"
                  title="无法读取观察记录"
                  message={
                    eventsQuery.error instanceof Error
                      ? eventsQuery.error.message
                      : '请稍后下拉重试。'
                  }
                  actionLabel="重试"
                  onAction={() => {
                    void eventsQuery.refetch();
                  }}
                />
              ) : events.length > 0 ? (
                <View>
                  {events.map((ev) => {
                    const kindLabel = ev.kind === 'interaction' ? '互动观察' : '学情记录';
                    const kindTone = ev.kind === 'interaction' ? 'accent' : 'neutral';
                    const topic = ev.canonical_topic || ev.topic;
                    return (
                      <Pressable
                        key={ev.id}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setInspectingEvent(ev);
                        }}
                        style={({ pressed }) => [
                          styles.entryBlock,
                          {
                            borderBottomColor: colors.separator,
                            backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                          },
                        ]}>
                        <View style={styles.eventHeader}>
                          <Pill label={kindLabel} tone={kindTone} />
                          {topic ? <Pill label={topic} tone="neutral" /> : null}
                          <View style={{ flex: 1 }} />
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            {ev.observed_on ? formatShortDate(ev.observed_on) : ''}
                          </Text>
                        </View>
                        <Text style={[typography.body, { color: colors.text }]}>{ev.summary}</Text>
                        <View style={styles.eventFooter}>
                          <SymbolIcon name="clock" size={11} color={colors.textDim} />
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            修订 v{ev.revision}
                            {ev.history_count > 0 ? ` · ${ev.history_count} 次历史` : ''}
                          </Text>
                          <View style={{ flex: 1 }} />
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            点击编辑
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <EmptyState
                  icon="note.text"
                  title="暂无观察记录"
                  actionLabel="新增第一条记录"
                  onAction={() => {
                    setEditingEvent(null);
                    setComposeOpen(true);
                  }}
                />
              )
            ) : null}

            {section === 'trajectory' ? (
              trajectory.length > 0 ? (
                <View>
                  {trajectory.map((item, idx) => (
                    <View
                      key={`${item?.date || 't'}-${idx}`}
                      style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                      <View style={styles.eventHeader}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.textMuted, fontWeight: '600' },
                          ]}>
                          {item?.date ? formatShortDate(item.date) : '记录'}
                        </Text>
                        {item?.event ? <Pill label={item.event} tone="neutral" /> : null}
                        <View style={{ flex: 1 }} />
                        {typeof item?.score === 'number' ? (
                          <Pill label={`${item.score} 分`} tone="neutral" />
                        ) : null}
                      </View>
                      {item?.note ? (
                        <Text style={[typography.body, { color: colors.text }]}>{item.note}</Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <EmptyState icon="chart.line.uptrend.xyaxis" title="暂无成长轨迹" />
              )
            ) : null}

            {section === 'parent' ? (
              parentNotes.length > 0 ? (
                <View>
                  {parentNotes.map((item, idx) => (
                    <View
                      key={`${item?.date || 'p'}-${idx}`}
                      style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                      {item?.date ? (
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          {formatShortDate(item.date)}
                        </Text>
                      ) : null}
                      <Text style={[typography.body, { color: colors.text }]}>
                        {item?.note || '—'}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <EmptyState icon="person.2.wave.2" title="暂无家校备注" />
              )
            ) : null}
          </>
        ) : dashboardQuery.isLoading ? (
          <SkeletonCard lines={4} />
        ) : (
          <EmptyState icon="person.crop.circle.badge.questionmark" title="未找到该学生档案" />
        )}
      </ScrollView>

      {/* Custom Crash-Free Floating Top Bar (Zero RNSScreenStackHeaderSubview) */}
      <View
        pointerEvents="box-none"
        style={[
          styles.customNavBar,
          {
            height: navHeight,
            paddingTop: insets.top,
            paddingHorizontal: spacing.md,
          },
        ]}>
        {scrolledHeader ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              },
            ]}>
            <BlurView
              intensity={75}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassTint }]} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={10}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
          style={({ pressed }) => [
            styles.backButton,
            {
              backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
              borderColor: colors.border,
            },
          ]}>
          <SymbolIcon name="chevron.left" size={14} color={colors.text} weight="semibold" />
          <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>班级</Text>
        </Pressable>

        <Text
          numberOfLines={1}
          style={[
            typography.headline,
            styles.navTitle,
            {
              color: colors.text,
              opacity: scrolledHeader && student ? 1 : 0,
            },
          ]}>
          {student?.name || ''}
        </Text>

        <View style={styles.navRight}>
          {student ? (
            <View style={styles.navRightRow}>
              <IconButton
                icon="pencil"
                accessibilityLabel="编辑学生档案"
                variant="surface"
                size={30}
                onPress={openProfileEdit}
              />
              <IconButton
                icon="plus"
                accessibilityLabel="新增观察记录"
                variant="accent"
                size={30}
                onPress={() => {
                  setEditingEvent(null);
                  setComposeOpen(true);
                }}
              />
            </View>
          ) : null}
        </View>
      </View>

      <ObservationFormSheet
        visible={composeOpen}
        onClose={() => {
          setComposeOpen(false);
          setEditingEvent(null);
        }}
        fixedStudent={student}
        editingEvent={editingEvent}
      />

      <Sheet
        visible={profileEditOpen}
        title="编辑学生档案"
        onClose={() => setProfileEditOpen(false)}
        trailingLabel={updateProfileMutation.isPending ? '保存中…' : '保存'}
        trailingDisabled={updateProfileMutation.isPending}
        onTrailingPress={() => void handleSaveProfile()}>
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>学生姓名</Text>
            <TextInput
              value={editName}
              onChangeText={setEditName}
              placeholder="输入姓名"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>班级</Text>
            <TextInput
              value={editClass}
              onChangeText={setEditClass}
              placeholder="例如：703班"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              特征标签（每行或逗号分隔一条）
            </Text>
            <TextInput
              value={editTraitsText}
              onChangeText={setEditTraitsText}
              multiline
              placeholder="例如：计算认真、需要多鼓励提问"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editTextArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              追加一条家校沟通备注（可选）
            </Text>
            <TextInput
              value={newParentNote}
              onChangeText={setNewParentNote}
              multiline
              placeholder="记录今日与家长的沟通要点…"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editTextArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <Button
            title={updateProfileMutation.isPending ? '正在保存…' : '保存档案修改'}
            loading={updateProfileMutation.isPending}
            onPress={() => void handleSaveProfile()}
            fullWidth
            size="lg"
          />
        </View>
      </Sheet>

      <Sheet
        visible={Boolean(inspectingEvent)}
        title="观察记录详情"
        onClose={() => setInspectingEvent(null)}>
        {inspectingEvent ? (
          <View style={{ gap: spacing.lg }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <View style={styles.eventHeader}>
                  <Pill
                    label={inspectingEvent.kind === 'interaction' ? '互动观察' : '学情记录'}
                    tone={inspectingEvent.kind === 'interaction' ? 'accent' : 'neutral'}
                  />
                  {inspectingEvent.canonical_topic || inspectingEvent.topic ? (
                    <Pill
                      label={inspectingEvent.canonical_topic || inspectingEvent.topic || ''}
                      tone="neutral"
                    />
                  ) : null}
                  <View style={{ flex: 1 }} />
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    {inspectingEvent.observed_on
                      ? formatShortDate(inspectingEvent.observed_on)
                      : ''}
                  </Text>
                </View>
                <Text style={[typography.body, { color: colors.text, marginTop: 4 }]}>
                  {inspectingEvent.summary}
                </Text>
                <Text style={[typography.caption1, { color: colors.textDim, marginTop: 4 }]}>
                  当前版本 v{inspectingEvent.revision}
                  {Array.isArray(inspectingEvent.student_labels) &&
                  inspectingEvent.student_labels.length > 1
                    ? ` · 涉及 ${inspectingEvent.student_labels.join('、')}`
                    : ''}
                </Text>
              </View>
            </Card>

            {Array.isArray(inspectingEvent.history) && inspectingEvent.history.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  历史修订（{inspectingEvent.history.length}）
                </Text>
                {inspectingEvent.history
                  .slice()
                  .reverse()
                  .map((h, idx) => (
                    <View
                      key={`${h.revision ?? idx}-${idx}`}
                      style={[
                        styles.historyItem,
                        { borderColor: colors.separator, backgroundColor: colors.surfaceSoft },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        v{h.revision ?? idx}
                        {h.observed_on ? ` · ${formatShortDate(h.observed_on)}` : ''}
                      </Text>
                      <Text style={[typography.footnote, { color: colors.textMuted }]}>
                        {h.summary || '—'}
                      </Text>
                    </View>
                  ))}
              </View>
            ) : null}

            <View style={{ gap: spacing.sm }}>
              <Button
                title="编辑修订"
                icon="pencil"
                onPress={() => {
                  const target = inspectingEvent;
                  setInspectingEvent(null);
                  setEditingEvent(target);
                  setComposeOpen(true);
                }}
                fullWidth
                size="lg"
              />
              <Button
                title={deleteEventMutation.isPending ? '正在删除…' : '删除记录'}
                variant="destructive"
                icon="trash"
                loading={deleteEventMutation.isPending}
                onPress={() => confirmDeleteEvent(inspectingEvent)}
                fullWidth
                size="md"
              />
            </View>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  customNavBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  navTitle: {
    position: 'absolute',
    left: 88,
    right: 88,
    bottom: 11,
    textAlign: 'center',
  },
  navRight: {
    minWidth: 36,
    alignItems: 'flex-end',
  },
  navRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  editTextArea: {
    minHeight: 84,
    textAlignVertical: 'top',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  pageHeader: {
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroInfo: {
    flex: 1,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  traitsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  entryBlock: {
    paddingVertical: 14,
    paddingHorizontal: 2,
    gap: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  eventHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  eventFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  historyItem: {
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
});
