import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDashboardData, useWorkspaceStudentEventsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import { Sheet, triggerSelectionHaptic } from '@/ui';

import { StudentGraphView } from './StudentGraphView';

interface ClassGraphSheetProps {
  visible: boolean;
  onClose: () => void;
  initialClass?: string;
}

export function ClassGraphSheet({
  visible,
  onClose,
  initialClass = 'ALL',
}: ClassGraphSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { students, classes } = useDashboardData();
  const eventsQuery = useWorkspaceStudentEventsQuery(visible);
  const [selectedClass, setSelectedClass] = useState<string>(initialClass);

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

  return (
    <Sheet
      visible={visible}
      title="班级关系图谱"
      onClose={onClose}
      trailingLabel={eventsQuery.isRefetching ? '刷新中…' : '刷新'}
      trailingDisabled={eventsQuery.isRefetching}
      onTrailingPress={() => void eventsQuery.refetch()}>
      <View style={{ gap: spacing.md }}>
        {classes.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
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
                      borderRadius: radii.sm,
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      {
                        color: active ? colors.canvas : colors.textMuted,
                        fontWeight: active ? '600' : '400',
                      },
                    ]}>
                    {cls === 'ALL' ? `全部班级 (${students.length})` : cls}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <StudentGraphView
          events={filteredEvents}
          students={filteredStudents}
          loading={eventsQuery.isLoading}
          onOpenStudent={(sid) => {
            onClose();
            router.push(`/student/${encodeURIComponent(sid)}`);
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
});
