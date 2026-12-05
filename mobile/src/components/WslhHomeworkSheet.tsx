import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { wslhApi } from '@/api/wslh';
import {
  useWslhCreateHomeworkMutation,
  useWslhHomeworkDetailQuery,
  useWslhHomeworkListQuery,
  useWslhSubmitHomeworkMutation,
} from '@/api/wslh/queries';
import type { WslhHomeworkRecord } from '@/api/wslh/types';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  GroupedList,
  Pill,
  Row,
  SearchField,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard, formatHomeworkMissingGroupNotice } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';

const DEFAULT_OPTIONS = [
  { key: 'submitted', label: '已交' },
  { key: 'missing', label: '未交' },
  { key: 'late', label: '补交' },
  { key: 'excellent', label: '优秀' },
];

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

function statusPalette(key: string, label: string) {
  const combined = `${key} ${label}`;
  if (/missing|unsubmitted|未交|缺交/i.test(combined)) {
    return {
      color: '#DC2626',
      bgLight: 'rgba(220, 38, 38, 0.12)',
      bgDark: 'rgba(248, 113, 113, 0.2)',
      highlight: true,
    };
  }
  if (/late|补交|订正/i.test(combined)) {
    return {
      color: '#D97706',
      bgLight: 'rgba(217, 119, 6, 0.12)',
      bgDark: 'rgba(245, 158, 11, 0.18)',
      highlight: true,
    };
  }
  if (/excellent|优秀|表扬|A/i.test(combined)) {
    return {
      color: '#2563EB',
      bgLight: 'rgba(37, 99, 235, 0.12)',
      bgDark: 'rgba(96, 165, 250, 0.18)',
      highlight: true,
    };
  }
  return {
    color: '#16A34A',
    bgLight: 'rgba(22, 163, 74, 0.08)',
    bgDark: 'rgba(34, 197, 94, 0.14)',
    highlight: false,
  };
}

interface WslhHomeworkSheetProps {
  visible: boolean;
  onClose: () => void;
  initialRecordId?: string | null;
}

export function WslhHomeworkSheet({
  visible,
  onClose,
  initialRecordId = null,
}: WslhHomeworkSheetProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [selectedId, setSelectedId] = useState<string | null>(initialRecordId);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [search, setSearch] = useState('');
  const [brushKey, setBrushKey] = useState<string>('cycle');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [syncingBehavior, setSyncingBehavior] = useState(false);

  const listQuery = useWslhHomeworkListQuery(visible);
  const detailQuery = useWslhHomeworkDetailQuery(selectedId, visible && Boolean(selectedId));
  const createMutation = useWslhCreateHomeworkMutation();
  const submitMutation = useWslhSubmitHomeworkMutation();

  const records = useMemo(
    () => (Array.isArray(listQuery.data) ? listQuery.data : []),
    [listQuery.data],
  );

  const activeRecord: WslhHomeworkRecord | null = detailQuery.data?.record ?? null;
  const statusOptions = useMemo(() => {
    if (Array.isArray(activeRecord?.statusOptions) && activeRecord.statusOptions.length > 0) {
      return activeRecord.statusOptions;
    }
    return DEFAULT_OPTIONS;
  }, [activeRecord?.statusOptions]);

  const details = useMemo(
    () => (Array.isArray(detailQuery.data?.details) ? detailQuery.data.details : []),
    [detailQuery.data],
  );

  const effectiveStatusMap = useMemo(() => {
    const map: Record<string, string> = {};
    const fallback = activeRecord?.defaultStatus || statusOptions[0]?.key || 'submitted';
    for (const row of details) {
      map[row._id] = overrides[row._id] ?? (row.status && row.status !== 'unmarked' ? row.status : fallback);
    }
    return map;
  }, [activeRecord?.defaultStatus, details, overrides, statusOptions]);

  const filteredDetails = useMemo(() => {
    const q = search.trim().toLowerCase();
    return details.filter((row) => {
      if (!q) return true;
      return row.name.toLowerCase().includes(q) || String(row.no ?? '').includes(q);
    });
  }, [details, search]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const opt of statusOptions) counts[opt.key] = 0;
    for (const val of Object.values(effectiveStatusMap)) {
      counts[val] = (counts[val] ?? 0) + 1;
    }
    return counts;
  }, [effectiveStatusMap, statusOptions]);

  // Serialized auto-save queue with live version chaining so rapid taps NEVER hit VERSION_CONFLICT
  const versionRef = useRef<number | undefined>(undefined);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const pendingPayloadRef = useRef<{
    recordId: string;
    statusMap: Record<string, string>;
    toastText?: string;
  } | null>(null);

  useEffect(() => {
    if (typeof activeRecord?.version === 'number') {
      versionRef.current = activeRecord.version;
    }
  }, [activeRecord?._id, activeRecord?.version]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const flushPersist = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      while (pendingPayloadRef.current) {
        const payload = pendingPayloadRef.current;
        pendingPayloadRef.current = null;
        if (Object.keys(payload.statusMap).length === 0) continue;
        setSaveState('saving');
        try {
          const res = await submitMutation.mutateAsync({
            recordId: payload.recordId,
            statusMap: payload.statusMap,
            expectedVersion: versionRef.current,
          });
          if (typeof res?.version === 'number') {
            versionRef.current = res.version;
          }
          if (payload.toastText) {
            triggerSuccessHaptic();
            showToast(payload.toastText, 'success');
          }
          setSaveState(pendingPayloadRef.current ? 'pending' : 'saved');
        } catch (err) {
          if (err instanceof Error && /VERSION_CONFLICT|已被其他教师更新/i.test(err.message)) {
            void detailQuery.refetch();
          }
          setSaveState('error');
          triggerErrorHaptic();
          showToast(err instanceof Error ? err.message : '自动保存作业失败', 'error');
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const scheduleAutoSave = (
    nextStatusMap: Record<string, string>,
    options: { immediate?: boolean; toastText?: string } = {},
  ) => {
    if (!selectedId || Object.keys(nextStatusMap).length === 0) return;
    pendingPayloadRef.current = {
      recordId: selectedId,
      statusMap: nextStatusMap,
      toastText: options.toastText,
    };
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (options.immediate) {
      void flushPersist();
      return;
    }
    setSaveState('pending');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushPersist();
    }, 400);
  };

  const flushIfPending = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingPayloadRef.current) {
      void flushPersist();
    }
  };

  const handleTapStudent = (studentId: string) => {
    triggerSelectionHaptic();
    const cur = effectiveStatusMap[studentId];
    const keys = statusOptions.map((o) => o.key);
    const defaultKey = keys[0] || 'submitted';
    let next: string;
    if (brushKey === 'cycle') {
      const idx = keys.indexOf(cur);
      next = keys[(idx + 1) % keys.length];
    } else {
      next = cur === brushKey ? defaultKey : brushKey;
    }
    const nextOverrides = { ...overrides, [studentId]: next };
    const nextMap = { ...effectiveStatusMap, [studentId]: next };
    setOverrides(nextOverrides);
    scheduleAutoSave(nextMap);
  };

  const handleMarkAllFirstAndSave = () => {
    if (!statusOptions[0] || details.length === 0) return;
    triggerLightHaptic();
    const firstKey = statusOptions[0].key;
    const next: Record<string, string> = {};
    for (const row of details) next[row._id] = firstKey;
    setOverrides(next);
    scheduleAutoSave(next, {
      immediate: true,
      toastText: `已将全班标记为「${statusOptions[0].label}」并同步小程序`,
    });
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      triggerErrorHaptic();
      showToast('请输入作业名称', 'warning');
      return;
    }
    try {
      const res = await createMutation.mutateAsync({
        title: title.trim(),
        subject: subject.trim() || undefined,
        date: getTodayIso(),
      });
      setTitle('');
      setSubject('');
      setCreateOpen(false);
      setSelectedId(res.recordId);
      setOverrides({});
      setSaveState('idle');
      versionRef.current = undefined;
      triggerSuccessHaptic();
      showToast('已新建作业登记', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '新建作业失败', 'error');
    }
  };

  const handleSyncToBehavior = async () => {
    if (!selectedId || !activeClassId || syncingBehavior) return;
    flushIfPending();
    setSyncingBehavior(true);
    try {
      const preview = await wslhApi.homework.behaviorPreview({
        classId: activeClassId,
        recordId: selectedId,
      });
      if (!preview || preview.studentCount === 0) {
        showToast('当前作业状态配置未映射行为分值', 'info');
        return;
      }
      const desc = preview.groups
        .map((g) => `${g.label}（${g.points > 0 ? `+${g.points}` : g.points}分 · ${g.studentCount}人）`)
        .join('\n');
      Alert.alert('同步至行为积分', `即将为 ${preview.studentCount} 名学生写入积分：\n${desc}`, [
        { text: '取消', style: 'cancel' },
        {
          text: '确认同步',
          onPress: () => {
            void (async () => {
              try {
                await wslhApi.homework.behaviorApply({
                  classId: activeClassId,
                  recordId: selectedId,
                  expectedVersion: preview.version,
                  expectedSignature: preview.signature,
                  includeDefault: preview.includeDefault,
                });
                triggerSuccessHaptic();
                showToast('作业积分已同步到行为记录', 'success');
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '同步积分失败', 'error');
              }
            })();
          },
        },
      ]);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '预览积分失败', 'error');
    } finally {
      setSyncingBehavior(false);
    }
  };

  const savePillLabel =
    saveState === 'saving'
      ? '同步中…'
      : saveState === 'pending'
        ? '即将自动保存…'
        : saveState === 'error'
          ? '同步失败 · 点保存重试'
          : saveState === 'saved'
            ? '已自动同步'
            : '点卡即自动保存';

  return (
    <Sheet
      visible={visible}
      title={
        createOpen
          ? '新建作业登记'
          : selectedId && activeRecord
            ? activeRecord.title
            : `作业登记${activeClassName ? ` · ${activeClassName}` : ''}`
      }
      onClose={() => {
        if (createOpen) {
          setCreateOpen(false);
          return;
        }
        flushIfPending();
        setSelectedId(null);
        setOverrides({});
        setSaveState('idle');
        onClose();
      }}
      trailingLabel={
        createOpen
          ? createMutation.isPending
            ? '创建中…'
            : '创建'
          : selectedId
            ? '返回列表'
            : '新建'
      }
      trailingDisabled={createOpen && createMutation.isPending}
      onTrailingPress={() => {
        if (createOpen) {
          void handleCreate();
        } else if (selectedId) {
          flushIfPending();
          setSelectedId(null);
          setOverrides({});
          setSaveState('idle');
          versionRef.current = undefined;
        } else {
          setCreateOpen(true);
        }
      }}>
      {createOpen ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setCreateOpen(false);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回作业列表
            </Text>
          </Pressable>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>作业名称</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="例如：第 3 章 整式的加减 课后练习"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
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
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>学科（可选）</Text>
            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="例如：数学"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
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
          <Button
            title={createMutation.isPending ? '正在创建…' : '创建并进入登记'}
            loading={createMutation.isPending}
            disabled={!title.trim() || createMutation.isPending}
            onPress={() => void handleCreate()}
            fullWidth
            size="lg"
          />
        </View>
      ) : (
        <>
        {selectedId ? (
          detailQuery.isLoading ? (
            <SkeletonCard lines={4} />
          ) : (
            <View style={{ gap: spacing.md }}>
              {/* Live Summary Counts + Auto-Save Pill */}
              <View style={styles.topMetaRow}>
                <View style={styles.countPills}>
                  {statusOptions.map((opt) => {
                    const pal = statusPalette(opt.key, opt.label);
                    const count = statusCounts[opt.key] ?? 0;
                    return (
                      <View
                        key={opt.key}
                        style={[
                          styles.countBadge,
                          {
                            borderRadius: radii.sm,
                            backgroundColor: isDark ? pal.bgDark : pal.bgLight,
                          },
                        ]}>
                        <Text style={[typography.caption2, { color: pal.color, fontWeight: '700' }]}>
                          {opt.label} {count}
                        </Text>
                      </View>
                    );
                  })}
                </View>
                <Pill
                  label={savePillLabel}
                  tone={saveState === 'error' ? 'accent' : 'neutral'}
                  dot={saveState === 'saving' || saveState === 'pending'}
                />
              </View>

              {/* Quick Actions */}
              <View style={styles.detailActions}>
                <Button
                  title={`全员${statusOptions[0]?.label || '已交'}`}
                  variant="accent"
                  size="sm"
                  loading={saveState === 'saving'}
                  onPress={handleMarkAllFirstAndSave}
                />
                <Button
                  title={syncingBehavior ? '预览中…' : '同步行为分'}
                  icon="rosette"
                  variant="secondary"
                  size="sm"
                  loading={syncingBehavior}
                  onPress={() => void handleSyncToBehavior()}
                />
                <Button
                  title="复制未交"
                  icon="doc.on.doc"
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    const missingNames = details
                      .filter((r) => /missing|unsubmitted|未交/i.test(effectiveStatusMap[r._id] || ''))
                      .map((r) => r.name);
                    const text = formatHomeworkMissingGroupNotice({
                      className: activeClassName,
                      title: activeRecord?.title || '作业登记',
                      subject: activeRecord?.subject,
                      date: activeRecord?.date,
                      missingNames,
                    });
                    void copyTextToClipboard(text).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('未交提醒已复制，可直接粘贴微信群', 'success');
                      }
                    });
                  }}
                />
              </View>

              {/* Quick-Paint Brush Bar */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.brushRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setBrushKey('cycle');
                  }}
                  style={[
                    styles.brushChip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: brushKey === 'cycle' ? colors.text : colors.surfaceSoft,
                      borderColor: brushKey === 'cycle' ? colors.text : colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      {
                        color: brushKey === 'cycle' ? colors.canvas : colors.textMuted,
                        fontWeight: brushKey === 'cycle' ? '600' : '500',
                      },
                    ]}>
                    循环点选
                  </Text>
                </Pressable>
                {statusOptions.map((opt) => {
                  const active = brushKey === opt.key;
                  const pal = statusPalette(opt.key, opt.label);
                  return (
                    <Pressable
                      key={opt.key}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setBrushKey(opt.key);
                      }}
                      style={[
                        styles.brushChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active ? pal.color : colors.surfaceSoft,
                          borderColor: active ? pal.color : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? '#FFFFFF' : colors.textMuted,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        标{opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <SearchField value={search} onChangeText={setSearch} placeholder="按姓名或学号快搜" />

              {/* Mini-Program Style 4-Column Compact Student Card Grid */}
              <View style={styles.studentGrid}>
                {filteredDetails.map((row) => {
                  const statusKey = effectiveStatusMap[row._id];
                  const opt = statusOptions.find((o) => o.key === statusKey);
                  const label = opt?.label || statusKey;
                  const pal = statusPalette(statusKey, label);
                  return (
                    <Pressable
                      key={row._id}
                      accessibilityRole="button"
                      accessibilityLabel={`${row.name}，${label}`}
                      onPress={() => handleTapStudent(row._id)}
                      style={[
                        styles.gridCard,
                        {
                          borderRadius: radii.md,
                          backgroundColor: pal.highlight
                            ? isDark
                              ? pal.bgDark
                              : pal.bgLight
                            : colors.surfaceSoft,
                          borderColor: pal.highlight ? pal.color : colors.separator,
                          borderWidth: pal.highlight ? 1.5 : StyleSheet.hairlineWidth,
                        },
                      ]}>
                      {row.no ? (
                        <Text style={[typography.caption2, { color: colors.textDim, fontSize: 10 }]}>
                          #{row.no}
                        </Text>
                      ) : null}
                      <Text
                        numberOfLines={1}
                        style={[
                          typography.footnote,
                          { color: colors.text, fontWeight: pal.highlight ? '700' : '600' },
                        ]}>
                        {row.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          typography.caption2,
                          { color: pal.color, fontWeight: '700', marginTop: 2 },
                        ]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {saveState === 'error' ? (
                <Button
                  title="重新保存同步"
                  icon="arrow.clockwise"
                  variant="accent"
                  onPress={() =>
                    scheduleAutoSave(effectiveStatusMap, {
                      immediate: true,
                      toastText: '作业登记已同步至小程序',
                    })
                  }
                  fullWidth
                />
              ) : null}
            </View>
          )
        ) : listQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : records.length > 0 ? (
          <GroupedList variant="flat">
            {records.map((rec) => {
              const summaryEntries = rec.summary
                ? Object.entries(rec.summary)
                    .filter(([, count]) => count > 0)
                    .slice(0, 3)
                    .map(([k, v]) => `${k}:${v}`)
                    .join(' · ')
                : '';
              return (
                <Row
                  key={rec._id}
                  title={rec.title}
                  subtitle={[rec.subject, rec.date, summaryEntries].filter(Boolean).join(' · ')}
                  icon="book.closed"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    setSelectedId(rec._id);
                    setOverrides({});
                    setSaveState('idle');
                    versionRef.current = rec.version;
                  }}
                />
              );
            })}
          </GroupedList>
        ) : (
          <EmptyState
            icon="book.closed"
            title="暂无作业登记"
            actionLabel="新建作业登记"
            onAction={() => setCreateOpen(true)}
          />
        )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  countPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  detailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  brushRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brushChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  studentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  gridCard: {
    width: '23.2%',
    minHeight: 72,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
