import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDashboardData, useWorkspaceStudentEventsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import { SymbolIcon, triggerLightHaptic, triggerSelectionHaptic } from '@/ui';

import { type GraphKind, StudentGraphView } from './StudentGraphView';

interface ClassGraphSheetProps {
  visible: boolean;
  onClose: () => void;
  initialClass?: string;
  initialKind?: GraphKind;
}

export function ClassGraphSheet({
  visible,
  onClose,
  initialClass = 'ALL',
  initialKind = 'learning',
}: ClassGraphSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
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
              知识与关系图谱
            </Text>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
              {selectedClass === 'ALL' ? '全部班级' : selectedClass} · {filteredStudents.length} 名学生 ·{' '}
              {filteredEvents.length} 条记录
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={eventsQuery.isRefetching}
            hitSlop={10}
            onPress={() => {
              triggerLightHaptic();
              void eventsQuery.refetch();
            }}
            style={({ pressed }) => [
              styles.refreshBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.pill,
                opacity: eventsQuery.isRefetching ? 0.5 : pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon
              name="arrow.clockwise"
              size={12}
              color={colors.accent}
              weight="semibold"
            />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              {eventsQuery.isRefetching ? '刷新中' : '刷新'}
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

        {/* Full-Height Interactive Graph Studio */}
        <View style={[styles.canvasHost, { paddingHorizontal: spacing.md, paddingTop: spacing.sm }]}>
          <StudentGraphView
            events={filteredEvents}
            students={filteredStudents}
            loading={eventsQuery.isLoading}
            fullScreen
            initialKind={initialKind}
            onOpenStudent={(sid) => {
              onClose();
              router.push(`/student/${encodeURIComponent(sid)}`);
            }}
          />
        </View>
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
  canvasHost: {
    flex: 1,
  },
});
