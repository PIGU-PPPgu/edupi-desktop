import { useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { type MobileStudent, type StudentEventRecord } from '@/api';
import { evaluateIngestReflex, type IngestReflexResult } from '@/api/classroomStudios';
import { ReflexSuggestionCard } from '@/components/ReflexSuggestionCard';
import {
  queryKeys,
  useCreateStudentEventMutation,
  useDashboardData,
  useUpdateStudentEventMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  SearchField,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getTodayIso } from '@/utils/date';

interface ObservationFormSheetProps {
  visible: boolean;
  onClose: () => void;
  /** When opened from a specific student dossier, locks selection to this student. */
  fixedStudent?: MobileStudent | null;
  /** When provided, edits this existing observation via update_event. */
  editingEvent?: StudentEventRecord | null;
}

export function ObservationFormSheet({
  visible,
  onClose,
  fixedStudent = null,
  editingEvent = null,
}: ObservationFormSheetProps) {
  const isEditing = Boolean(editingEvent);
  const title = isEditing
    ? '修订观察记录'
    : fixedStudent
      ? `记录 · ${fixedStudent.name}`
      : '记录学生观察';

  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {visible ? (
        <ObservationFormBody
          key={`${editingEvent?.id ?? 'new'}-${fixedStudent?.student_id ?? 'multi'}`}
          onClose={onClose}
          fixedStudent={fixedStudent}
          editingEvent={editingEvent}
        />
      ) : null}
    </Sheet>
  );
}

function ObservationFormBody({
  onClose,
  fixedStudent,
  editingEvent,
}: {
  onClose: () => void;
  fixedStudent: MobileStudent | null;
  editingEvent: StudentEventRecord | null;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  const { students } = useDashboardData();

  const createMutation = useCreateStudentEventMutation();
  const updateMutation = useUpdateStudentEventMutation(
    fixedStudent?.student_id || editingEvent?.student_ids[0] || '',
  );

  const isEditing = Boolean(editingEvent);

  const [kind, setKind] = useState<'learning' | 'interaction'>(() =>
    editingEvent?.kind === 'interaction' ? 'interaction' : 'learning',
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    editingEvent ? editingEvent.student_ids : fixedStudent ? [fixedStudent.student_id] : [],
  );
  const [studentSearch, setStudentSearch] = useState('');
  const [topic, setTopic] = useState(
    () => editingEvent?.topic || editingEvent?.canonical_topic || '',
  );
  const [observedOn, setObservedOn] = useState(() => editingEvent?.observed_on || getTodayIso());
  const [summary, setSummary] = useState(() => editingEvent?.summary || '');
  const [savedReflex, setSavedReflex] = useState<IngestReflexResult | null>(null);
  const [evaluatingReflex, setEvaluatingReflex] = useState(false);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const list = q
      ? students.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.class_name || '').toLowerCase().includes(q),
        )
      : students;
    return list.slice(0, 24);
  }, [studentSearch, students]);

  const toggleStudent = (sid: string) => {
    triggerSelectionHaptic();
    setSelectedIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid],
    );
  };

  const pending = createMutation.isPending || updateMutation.isPending || evaluatingReflex;
  const canSubmit =
    summary.trim().length > 0 && (isEditing || selectedIds.length > 0) && !pending;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const cleanDate = observedOn.trim();
    if (cleanDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      triggerErrorHaptic();
      showToast('观察日期请使用 YYYY-MM-DD 格式', 'warning');
      return;
    }

    try {
      if (editingEvent) {
        await updateMutation.mutateAsync({
          eventId: editingEvent.id,
          expectedRevision: editingEvent.revision,
          summary: summary.trim(),
          topic: topic.trim() || null,
          observedOn: cleanDate || null,
        });
        triggerSuccessHaptic();
        showToast('观察记录已修订并同步', 'success');
      } else {
        const created = await createMutation.mutateAsync({
          studentIds: selectedIds,
          kind,
          summary: summary.trim(),
          topic: topic.trim() || null,
          observedOn: cleanDate || null,
          className: fixedStudent?.class_name || null,
        });
        triggerSuccessHaptic();
        const isOfflineQueued = Boolean(
          (created as { offlineQueued?: boolean } | undefined)?.offlineQueued,
        );
        showToast(
          isOfflineQueued ? '已暂存离线队列，联网后同步' : '已记录并同步到学生档案',
          'success',
        );
        if (!isOfflineQueued && workspaceId) {
          const pickedStudents = fixedStudent
            ? [fixedStudent]
            : students.filter((s) => selectedIds.includes(s.student_id));
          const resolvedIds = pickedStudents.map((s) => s.student_id);
          const resolvedNames = pickedStudents.map((s) => s.name).filter(Boolean);
          const resolvedClass =
            fixedStudent?.class_name ||
            pickedStudents.find((s) => s.class_name)?.class_name ||
            null;
          const createdEventId =
            (
              created as
                | { record?: { id?: string }; event?: { id?: string }; id?: string }
                | undefined
            )?.record?.id ||
            (created as { event?: { id?: string }; id?: string } | undefined)?.event?.id ||
            (created as { id?: string } | undefined)?.id ||
            null;
          setEvaluatingReflex(true);
          try {
            const rfxRes = await evaluateIngestReflex(workspaceId, {
              source: 'student_event',
              eventId: createdEventId,
              studentIds: resolvedIds.length > 0 ? resolvedIds : selectedIds,
              studentNames: resolvedNames,
              className: resolvedClass,
              kind,
              summary: summary.trim(),
              topic: topic.trim() || null,
              observedOn: cleanDate || null,
            });
            if (rfxRes?.reflex && rfxRes.reflex.level !== 'quiet') {
              setSavedReflex(rfxRes.reflex);
              return;
            }
          } catch {
            // Non-blocking: observation already saved safely
          } finally {
            setEvaluatingReflex(false);
          }
        }
      }
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存观察记录失败', 'error');
    }
  };

  if (savedReflex && workspaceId) {
    return (
      <View style={{ gap: spacing.md }}>
        <ReflexSuggestionCard
          key={savedReflex.dedupe_key}
          workspaceId={workspaceId}
          reflex={savedReflex}
          onDismiss={onClose}
          onActionExecuted={() => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
            void queryClient.invalidateQueries({ queryKey: ['classroom-studios', workspaceId] });
          }}
        />
        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <Button
              title="再记一条"
              variant="secondary"
              fullWidth
              onPress={() => {
                setSavedReflex(null);
                setSummary('');
                setTopic('');
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="完成" variant="primary" fullWidth onPress={onClose} />
          </View>
        </View>
      </View>
    );
  }

  return (
      <View style={{ gap: spacing.lg }}>
        {!isEditing ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              记录类型
            </Text>
            <SegmentedControl<'learning' | 'interaction'>
              value={kind}
              onChange={setKind}
              options={[
                { value: 'learning', label: '学情记录' },
                { value: 'interaction', label: '互动观察' },
              ]}
            />
          </View>
        ) : null}

        {!isEditing && !fixedStudent ? (
          <View style={{ gap: spacing.xs }}>
            <View style={styles.labelRow}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                关联学生（可多选，按档案 ID 绑定）
              </Text>
              {selectedIds.length > 0 ? (
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  已选 {selectedIds.length} 人
                </Text>
              ) : null}
            </View>
            <SearchField
              value={studentSearch}
              onChangeText={setStudentSearch}
              placeholder="搜索姓名或班级"
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.studentChips}>
              {filteredStudents.map((stu) => {
                const selected = selectedIds.includes(stu.student_id);
                  return (
                  <Pressable
                    key={stu.student_id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => toggleStudent(stu.student_id)}
                    style={[
                      styles.studentChip,
                      {
                        borderRadius: radii.sm,
                        backgroundColor: selected ? colors.text : colors.surfaceSoft,
                        borderColor: selected ? colors.text : colors.border,
                      },
                    ]}>
                    {selected ? (
                      <SymbolIcon name="checkmark" size={11} color={colors.canvas} weight="bold" />
                    ) : null}
                    <Text
                      style={[
                        typography.footnote,
                        {
                          color: selected ? colors.canvas : colors.text,
                          fontWeight: selected ? '600' : '400',
                        },
                      ]}>
                      {stu.name}
                    </Text>
                    {stu.class_name ? (
                      <Text
                        style={[
                          typography.caption2,
                          { color: selected ? colors.canvas : colors.textDim, opacity: selected ? 0.8 : 1 },
                        ]}>
                        {stu.class_name}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        <View style={{ gap: spacing.xs }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
            观察内容
          </Text>
          <TextInput
            value={summary}
            onChangeText={setSummary}
            placeholder="记录课堂表现、解题思路或同伴互动细节…"
            placeholderTextColor={colors.textDim}
            multiline
            textAlignVertical="top"
            autoFocus={Boolean(fixedStudent || isEditing)}
            style={[
              typography.body,
              styles.textArea,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
        </View>

        <View style={styles.twoCol}>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              知识点 / 主题
            </Text>
            <TextInput
              value={topic}
              onChangeText={setTopic}
              placeholder="例如：一次函数"
              placeholderTextColor={colors.textDim}
              style={[
                typography.subheadline,
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>
          <View style={{ width: 132, gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              观察日期
            </Text>
            <TextInput
              value={observedOn}
              onChangeText={setObservedOn}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textDim}
              keyboardType="numbers-and-punctuation"
              style={[
                typography.subheadline,
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>
        </View>

        <Button
          title={pending ? '正在同步…' : isEditing ? '保存修订' : '保存记录'}
          onPress={() => void handleSubmit()}
          loading={pending}
          disabled={!canSubmit}
          fullWidth
          size="lg"
        />
      </View>
  );
}

const styles = StyleSheet.create({
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  studentChips: {
    gap: 8,
    paddingVertical: 4,
  },
  studentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 112,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
});
