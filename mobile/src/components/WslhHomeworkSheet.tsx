import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';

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
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [selectedId, setSelectedId] = useState<string | null>(initialRecordId);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [search, setSearch] = useState('');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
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
    for (const row of details) {
      map[row._id] = overrides[row._id] ?? row.status ?? (statusOptions[0]?.key || 'submitted');
    }
    return map;
  }, [details, overrides, statusOptions]);

  const filteredDetails = useMemo(() => {
    const q = search.trim().toLowerCase();
    return details.filter((row) => {
      if (!q) return true;
      return row.name.toLowerCase().includes(q) || String(row.no ?? '').includes(q);
    });
  }, [details, search]);

  const handleCycleStudent = (studentId: string) => {
    triggerSelectionHaptic();
    const cur = effectiveStatusMap[studentId];
    const keys = statusOptions.map((o) => o.key);
    const idx = keys.indexOf(cur);
    const next = keys[(idx + 1) % keys.length];
    setOverrides((prev) => ({ ...prev, [studentId]: next }));
  };

  const handleMarkAllFirst = () => {
    if (!statusOptions[0]) return;
    triggerLightHaptic();
    const next: Record<string, string> = {};
    for (const row of details) next[row._id] = statusOptions[0].key;
    setOverrides(next);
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
      triggerSuccessHaptic();
      showToast('已新建作业登记', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '新建作业失败', 'error');
    }
  };

  const handleSaveSubmission = async () => {
    if (!selectedId || !activeRecord) return;
    try {
      await submitMutation.mutateAsync({
        recordId: selectedId,
        statusMap: effectiveStatusMap,
        expectedVersion: activeRecord.version,
      });
      setOverrides({});
      triggerSuccessHaptic();
      showToast('作业登记已保存并同步至小程序', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存作业登记失败', 'error');
    }
  };

  const handleSyncToBehavior = async () => {
    if (!selectedId || !activeClassId || syncingBehavior) return;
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

  return (
    <>
      <Sheet
        visible={visible}
        title={
          selectedId && activeRecord
            ? activeRecord.title
            : `作业登记${activeClassName ? ` · ${activeClassName}` : ''}`
        }
        onClose={() => {
          setSelectedId(null);
          setOverrides({});
          onClose();
        }}
        trailingLabel={selectedId ? '返回列表' : '新建'}
        onTrailingPress={() => {
          if (selectedId) {
            setSelectedId(null);
            setOverrides({});
          } else {
            setCreateOpen(true);
          }
        }}>
        {selectedId ? (
          detailQuery.isLoading ? (
            <SkeletonCard lines={4} />
          ) : (
            <View style={{ gap: spacing.md }}>
              <View style={styles.detailActions}>
                <Button
                  title={`全员${statusOptions[0]?.label || '已交'}`}
                  variant="secondary"
                  size="sm"
                  onPress={handleMarkAllFirst}
                />
                <Button
                  title={syncingBehavior ? '预览中…' : '同步行为积分'}
                  icon="rosette"
                  variant="secondary"
                  size="sm"
                  loading={syncingBehavior}
                  onPress={() => void handleSyncToBehavior()}
                />
                <Button
                  title="复制未交名单"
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

              <SearchField value={search} onChangeText={setSearch} placeholder="按姓名筛选学生" />

              <GroupedList variant="flat" footer="点击学生行循环切换完成状态，完成后点底部保存。">
                {filteredDetails.map((row) => {
                  const statusKey = effectiveStatusMap[row._id];
                  const opt = statusOptions.find((o) => o.key === statusKey);
                  const isMissing = /missing|unsubmitted|未交/i.test(statusKey || '');
                  return (
                    <Row
                      key={row._id}
                      title={row.name}
                      subtitle={row.no ? `学号 #${row.no}` : undefined}
                      onPress={() => handleCycleStudent(row._id)}
                      trailing={
                        <Pill
                          label={opt?.label || statusKey}
                          tone={isMissing ? 'accent' : 'neutral'}
                          dot={isMissing}
                        />
                      }
                    />
                  );
                })}
              </GroupedList>

              <Button
                title={submitMutation.isPending ? '正在保存…' : '保存作业登记'}
                icon="checkmark"
                loading={submitMutation.isPending}
                onPress={() => void handleSaveSubmission()}
                fullWidth
                size="lg"
              />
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
      </Sheet>

      <Sheet
        visible={createOpen}
        title="新建作业登记"
        onClose={() => setCreateOpen(false)}
        trailingLabel={createMutation.isPending ? '创建中…' : '创建'}
        trailingDisabled={createMutation.isPending}
        onTrailingPress={() => void handleCreate()}>
        <View style={{ gap: spacing.md }}>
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
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  detailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
