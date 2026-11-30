// Core Schedule Conflict Resolver (`schedule_conflicts_read/resolve`) + Material <-> Lesson Binding (`material_schedule_read/apply`)
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  fetchMaterialScheduleLinks,
  fetchScheduleConflicts,
  mutateMaterialScheduleLinkApi,
  resolveScheduleConflictApi,
  type CoreMaterialScheduleLink,
  type CoreScheduleConflict,
} from '@/api';
import { useDashboardQuery, useMaterialsQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

export function ScheduleCoreDrawer({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const dashboard = useDashboardQuery();
  const materialsQuery = useMaterialsQuery(visible);

  const [tab, setTab] = useState<'conflicts' | 'bindings'>('conflicts');
  const [loading, setLoading] = useState(false);
  const [conflicts, setConflicts] = useState<CoreScheduleConflict[]>([]);
  const [links, setLinks] = useState<CoreMaterialScheduleLink[]>([]);
  const [selectedMatId, setSelectedMatId] = useState<string>('');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [cRes, lRes] = await Promise.all([
        fetchScheduleConflicts(workspaceId),
        fetchMaterialScheduleLinks(workspaceId),
      ]);
      setConflicts(cRes.conflicts || []);
      setLinks(lRes.links || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载课表冲突与绑定失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, visible]);

  const handleResolve = async (c: CoreScheduleConflict, decision: 'resolved' | 'dismissed') => {
    if (!workspaceId || busy) return;
    setBusy(true);
    try {
      await resolveScheduleConflictApi(workspaceId, {
        conflictId: c.id,
        decision,
        strategy: decision === 'resolved' ? 'keep_calendar_adjust_lesson' : 'dismissed',
      });
      triggerSuccessHaptic();
      showToast(decision === 'resolved' ? '冲突已标记裁决' : '已忽略该冲突', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const materials = materialsQuery.data ?? [];
  const slots = dashboard.data?.timetable ?? [];

  const handleBind = async () => {
    if (!workspaceId || !selectedMatId || !selectedSlotId || busy) return;
    const slot = slots.find((s) => s.id === selectedSlotId);
    setBusy(true);
    try {
      await mutateMaterialScheduleLinkApi(workspaceId, {
        op: 'bind',
        materialId: selectedMatId,
        targetKind: 'timetable',
        targetId: selectedSlotId,
        targetLabel: slot ? `周${slot.day_of_week} 第${slot.period}节 ${slot.subject}` : selectedSlotId,
        className: slot?.class_name || null,
        subject: slot?.subject || null,
      });
      triggerSuccessHaptic();
      showToast('已将材料绑定到课节', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '绑定失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUnbind = async (l: CoreMaterialScheduleLink) => {
    if (!workspaceId || busy) return;
    setBusy(true);
    try {
      await mutateMaterialScheduleLinkApi(workspaceId, {
        op: 'unbind',
        materialId: l.material_id,
        targetKind: l.target_kind,
        targetId: l.target_id,
      });
      triggerLightHaptic();
      showToast('已解除该课节材料绑定', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '解绑失败，请稍后重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Core 课表冲突与材料绑定" scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <SegmentedControl<'conflicts' | 'bindings'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'conflicts', label: '冲突裁决', badge: conflicts.filter((c) => c.status === 'open').length },
            { value: 'bindings', label: '材料↔课节', badge: links.length },
          ]}
        />

        {loading ? (
          <SkeletonCard lines={3} />
        ) : tab === 'conflicts' ? (
          conflicts.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {conflicts.map((c) => (
                <Card key={c.id} variant="soft" padding="md">
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                      {c.title}
                    </Text>
                    <Pill
                      label={c.status === 'open' ? '待裁决' : c.status === 'resolved' ? '已裁决' : '已忽略'}
                      tone={c.status === 'open' ? 'warning' : 'success'}
                      size="sm"
                    />
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4, lineHeight: 18 }]}>
                    {c.summary}
                  </Text>
                  {c.status === 'open' ? (
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.sm }}>
                      <Button title="确认调课/停课" size="sm" disabled={busy} onPress={() => void handleResolve(c, 'resolved')} />
                      <Button title="忽略" size="sm" variant="secondary" disabled={busy} onPress={() => void handleResolve(c, 'dismissed')} />
                    </View>
                  ) : null}
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState icon="checkmark.circle" title="当前课表与校历无冲突" message="新增调休、考试或重叠节次时，Core 会自动检测并在此提醒裁决。" />
          )
        ) : (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="md">
              <Text style={[typography.caption1, { color: colors.textMuted, marginBottom: 6 }]}>
                1. 选择教学材料
              </Text>
              <View style={styles.chipWrap}>
                {materials.slice(0, 8).map((m) => {
                  const sel = selectedMatId === m.material_id;
                  return (
                    <Pressable
                      key={m.material_id}
                      onPress={() => setSelectedMatId(m.material_id)}
                      style={[
                        styles.chip,
                        {
                          borderColor: sel ? colors.accent : colors.border,
                          backgroundColor: sel ? colors.accentSoft : colors.surface,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text style={[typography.caption1, { color: sel ? colors.accent : colors.text }]} numberOfLines={1}>
                        {m.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[typography.caption1, { color: colors.textMuted, marginTop: spacing.sm, marginBottom: 6 }]}>
                2. 选择目标课节
              </Text>
              <View style={styles.chipWrap}>
                {slots.slice(0, 10).map((s) => {
                  const sel = selectedSlotId === s.id;
                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => setSelectedSlotId(s.id)}
                      style={[
                        styles.chip,
                        {
                          borderColor: sel ? colors.accent : colors.border,
                          backgroundColor: sel ? colors.accentSoft : colors.surface,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text style={[typography.caption1, { color: sel ? colors.accent : colors.text }]}>
                        周{s.day_of_week}第{s.period}节 {s.subject}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ marginTop: spacing.sm }}>
                <Button
                  title="绑定材料到该课节"
                  disabled={!selectedMatId || !selectedSlotId || busy}
                  loading={busy}
                  onPress={() => void handleBind()}
                  fullWidth
                />
              </View>
            </Card>

            <SectionHeader title={`已绑定关系（${links.length}）`} />
            {links.map((l) => (
              <Card key={l.id} variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                      {l.material_title || l.material_id}
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2 }]}>
                      → {l.target_label}
                    </Text>
                  </View>
                  <Button title="解绑" size="sm" variant="secondary" disabled={busy} onPress={() => void handleUnbind(l)} />
                </View>
              </Card>
            ))}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 200,
  },
});
