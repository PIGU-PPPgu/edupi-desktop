import * as ImagePicker from 'expo-image-picker';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { wslhApi } from '@/api/wslh';
import {
  useWslhAddRiskRecordMutation,
  useWslhBatchTaskStudentsMutation,
  useWslhCreateClassTaskMutation,
  useWslhCreateRiskMutation,
  useWslhDeleteNoticeMutation,
  useWslhNoticesQuery,
  useWslhRiskDetailQuery,
  useWslhSaveNoticeMutation,
  useWslhStudentsQuery,
  useWslhTaskDetailQuery,
  useWslhUpdateRiskStatusMutation,
  useWslhUpdateTaskStudentMutation,
} from '@/api/wslh/queries';
import type {
  WslhNoticeTemplate,
  WslhRiskLevel,
  WslhRiskStatus,
  WslhStudentTaskStatus,
  WslhTaskType,
} from '@/api/wslh/types';
import { WslhCloudPhotoStrip } from '@/components/WslhCloudPhotoStrip';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  buildParentDraftPrompt,
  copyTextToClipboard,
  formatTaskPendingGroupNotice,
} from '@/utils/copyTemplates';

const RISK_LEVEL_LABEL: Record<WslhRiskLevel, string> = {
  urgent: '紧急',
  important: '重要',
  observation: '观察',
};

const RISK_STATUS_LABEL: Record<WslhRiskStatus, string> = {
  active: '处置中',
  monitored: '持续观察',
  closed: '已结案',
};

export function WslhRiskDetailSheet({
  riskId,
  onClose,
}: {
  riskId: string | null;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const { activeClassId, activeClassName } = useWslhSession();

  const detailQuery = useWslhRiskDetailQuery(riskId, Boolean(riskId));
  const addRecordMutation = useWslhAddRiskRecordMutation();
  const updateStatusMutation = useWslhUpdateRiskStatusMutation();

  const [recordContent, setRecordContent] = useState('');
  const [recordAction, setRecordAction] = useState('家校沟通与跟进');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [evidenceFileIds, setEvidenceFileIds] = useState<string[]>([]);

  const risk = detailQuery.data ?? null;

  const handleAttachEvidence = async () => {
    if (!risk || !activeClassId) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast('请允许访问照片库', 'warning');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]?.base64) return;
      const asset = res.assets[0];
      const ext = asset.mimeType === 'image/png' ? 'png' : 'jpg';
      const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
      setUploadingPhoto(true);
      const uploaded = await wslhApi.uploads.uploadRiskEvidence({
        kind: 'risk',
        classId: activeClassId,
        targetId: risk.id || risk._id || '',
        files: [
          {
            name: asset.fileName || `evidence_${Date.now()}.${ext}`,
            type: mime,
            dataBase64: asset.base64!,
          },
        ],
      });
      setEvidenceFileIds((prev) => [...prev, ...(uploaded.fileIDs || [])]);
      triggerSuccessHaptic();
      showToast('已上传风险证据照片', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '证据照片上传失败', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddRecord = async () => {
    if (!riskId || !recordContent.trim()) {
      triggerErrorHaptic();
      showToast('请输入处置记录正文', 'warning');
      return;
    }
    try {
      await addRecordMutation.mutateAsync({
        riskId,
        recordAction: recordAction.trim() || '处置跟进',
        content: recordContent.trim(),
        attachments: evidenceFileIds.map((url) => ({ type: 'image', url })),
      });
      setRecordContent('');
      setEvidenceFileIds([]);
      triggerSuccessHaptic();
      showToast('已追加风险处置记录', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '写入失败', 'error');
    }
  };

  const handleStatusChange = async (next: WslhRiskStatus) => {
    if (!riskId) return;
    try {
      await updateStatusMutation.mutateAsync({ riskId, status: next });
      triggerSuccessHaptic();
      showToast(`已切换状态为「${RISK_STATUS_LABEL[next]}」`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '状态切换失败', 'error');
    }
  };

  return (
    <Sheet visible={Boolean(riskId)} title="风险台账详情" onClose={onClose}>
      {detailQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : risk ? (
        <View style={{ gap: spacing.lg }}>
          <Card>
            <View style={{ gap: 6 }}>
              <View style={styles.pillRow}>
                <Pill
                  label={RISK_LEVEL_LABEL[risk.level] || risk.level}
                  tone={risk.level === 'urgent' ? 'accent' : 'neutral'}
                  dot={risk.level === 'urgent'}
                />
                <Pill label={RISK_STATUS_LABEL[risk.status] || risk.status} tone="neutral" />
                {risk.studentName ? <Pill label={risk.studentName} tone="neutral" /> : null}
              </View>
              <Text style={[typography.title2, { color: colors.text }]}>{risk.title}</Text>
              <Text style={[typography.body, { color: colors.textMuted }]}>{risk.reason}</Text>
              <View style={{ marginTop: 4 }}>
                <Button
                  title={`AI 起草给 ${risk.studentName || '家长'} 的沟通话术`}
                  icon="sparkles"
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    triggerLightHaptic();
                    onClose();
                    router.push({
                      pathname: '/chat',
                      params: {
                        prompt: buildParentDraftPrompt({
                          studentName: risk.studentName || '该生',
                          className: activeClassName,
                          scenario: `风险台账沟通：${risk.title}`,
                          facts: risk.reason,
                        }),
                      },
                    } as unknown as Href);
                  }}
                />
              </View>
            </View>
          </Card>

          <SegmentedControl<WslhRiskStatus>
            value={risk.status}
            onChange={(next) => void handleStatusChange(next)}
            options={[
              { value: 'active', label: '处置中' },
              { value: 'monitored', label: '持续观察' },
              { value: 'closed', label: '已结案' },
            ]}
          />

          {risk.status !== 'closed' ? (
            <Card>
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="追加处置记录" />
                <TextInput
                  value={recordAction}
                  onChangeText={setRecordAction}
                  placeholder="处置动作（如：电话联系家长 / 谈心记录）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.footnote,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}
                />
                <TextInput
                  value={recordContent}
                  onChangeText={setRecordContent}
                  multiline
                  textAlignVertical="top"
                  placeholder="记录沟通要点、学生情绪状态及后续约定…"
                  placeholderTextColor={colors.textDim}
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
                <View style={styles.inlineRow}>
                  <Button
                    title={uploadingPhoto ? '上传中…' : '上传证据照'}
                    icon="camera"
                    variant="secondary"
                    size="sm"
                    loading={uploadingPhoto}
                    onPress={() => void handleAttachEvidence()}
                  />
                  {evidenceFileIds.length > 0 ? (
                    <Pill label={`已附 ${evidenceFileIds.length} 张`} tone="accent" />
                  ) : null}
                </View>
                <Button
                  title={addRecordMutation.isPending ? '正在写入…' : '保存处置记录'}
                  loading={addRecordMutation.isPending}
                  disabled={!recordContent.trim() || addRecordMutation.isPending}
                  onPress={() => void handleAddRecord()}
                  fullWidth
                />
              </View>
            </Card>
          ) : null}

          <View style={{ gap: spacing.xs }}>
            <SectionHeader title={`处置留痕（${risk.records?.length ?? 0}）`} />
            {(risk.records ?? []).length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                {(risk.records ?? []).map((rec, idx) => (
                  <Card key={rec.id || rec._id || String(idx)}>
                    <View style={{ gap: 4 }}>
                      <View style={styles.pillRow}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          {rec.action}
                        </Text>
                        <View style={{ flex: 1 }} />
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          {rec.time}
                        </Text>
                      </View>
                      {rec.content ? (
                        <Text style={[typography.footnote, { color: colors.textMuted }]}>
                          {rec.content}
                        </Text>
                      ) : null}
                      {Array.isArray(rec.attachments) && rec.attachments.length > 0 ? (
                        <WslhCloudPhotoStrip
                          fileIds={rec.attachments
                            .filter((a) => !a.type || a.type === 'image')
                            .map((a) => a.url)
                            .filter(Boolean)}
                        />
                      ) : null}
                    </View>
                  </Card>
                ))}
              </View>
            ) : (
              <EmptyState icon="shield" title="暂无处置记录" />
            )}
          </View>
        </View>
      ) : (
        <EmptyState icon="exclamationmark.triangle" title="未找到该风险台账" />
      )}
    </Sheet>
  );
}

export function WslhCreateRiskSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const studentsQuery = useWslhStudentsQuery(visible);
  const createMutation = useWslhCreateRiskMutation();

  const [studentId, setStudentId] = useState<string>('');
  const [level, setLevel] = useState<WslhRiskLevel>('important');
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );
  const picked = students.find((s) => (s._id || s.id) === studentId) ?? null;

  const handleSave = async () => {
    if (!picked || !title.trim()) {
      triggerErrorHaptic();
      showToast('请选择学生并填写风险标题', 'warning');
      return;
    }
    try {
      await createMutation.mutateAsync({
        studentId: picked._id || picked.id || '',
        studentName: picked.name,
        level,
        type: '日常安全与情绪',
        title: title.trim(),
        reason: reason.trim() || title.trim(),
      });
      setTitle('');
      setReason('');
      setStudentId('');
      triggerSuccessHaptic();
      showToast('已创建风险台账并同步至小程序', 'success');
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建失败', 'error');
    }
  };

  return (
    <Sheet visible={visible} title="登记风险台账" onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<WslhRiskLevel>
          value={level}
          onChange={setLevel}
          options={[
            { value: 'observation', label: '观察' },
            { value: 'important', label: '重要' },
            { value: 'urgent', label: '紧急' },
          ]}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}>
          {students.slice(0, 40).map((st) => {
            const sid = st._id || st.id || '';
            const active = studentId === sid;
            return (
              <Pressable
                key={sid}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setStudentId(sid);
                }}
                style={[
                  styles.chip,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: active ? colors.accent : colors.surfaceSoft,
                  },
                ]}>
                <Text style={[typography.caption1, { color: active ? '#FFFFFF' : colors.text }]}>
                  {st.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="风险标题（如：课间情绪波动 / 连续缺勤）"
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
        <TextInput
          value={reason}
          onChangeText={setReason}
          multiline
          textAlignVertical="top"
          placeholder="详细情况说明与已采取措施…"
          placeholderTextColor={colors.textDim}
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
        <Button
          title={createMutation.isPending ? '正在提交…' : '创建风险台账'}
          loading={createMutation.isPending}
          disabled={!picked || !title.trim() || createMutation.isPending}
          onPress={() => void handleSave()}
          fullWidth
          size="lg"
        />
      </View>
    </Sheet>
  );
}

export function WslhTaskDetailSheet({
  taskId,
  onClose,
}: {
  taskId: string | null;
  onClose: () => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const detailQuery = useWslhTaskDetailQuery(taskId, Boolean(taskId));
  const updateStudentMutation = useWslhUpdateTaskStudentMutation();
  const batchMutation = useWslhBatchTaskStudentsMutation();
  const [urging, setUrging] = useState(false);

  const task = detailQuery.data?.task ?? null;
  const details = useMemo(
    () => (Array.isArray(detailQuery.data?.details) ? detailQuery.data.details : []),
    [detailQuery.data],
  );
  const doneStatus: WslhStudentTaskStatus = task?.type === 'notice' ? 'confirmed' : 'submitted';
  const pendingIds = details
    .filter((d) => d.status === 'pending')
    .map((d) => d.studentId || d._id || '')
    .filter(Boolean);

  const handleToggle = async (studentId: string, cur: WslhStudentTaskStatus) => {
    if (!taskId) return;
    const next: WslhStudentTaskStatus = cur === 'pending' ? doneStatus : 'pending';
    try {
      await updateStudentMutation.mutateAsync({ taskId, studentId, status: next });
      triggerSelectionHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    }
  };

  const handleMarkAllDone = async () => {
    if (!taskId || pendingIds.length === 0) return;
    try {
      await batchMutation.mutateAsync({ taskId, studentIds: pendingIds, status: doneStatus });
      triggerSuccessHaptic();
      showToast(`已批量标记 ${pendingIds.length} 人完成`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '批量标记失败', 'error');
    }
  };

  const handleUrge = async () => {
    if (!taskId || urging) return;
    setUrging(true);
    try {
      await wslhApi.task.urge(taskId, '提醒尽快完成确认/提交', activeClassId);
      triggerSuccessHaptic();
      showToast('已记录催办提醒', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '催办失败', 'error');
    } finally {
      setUrging(false);
    }
  };

  return (
    <Sheet
      visible={Boolean(taskId)}
      title={task?.title || '通知与收集进度'}
      onClose={onClose}>
      {detailQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : task ? (
        <View style={{ gap: spacing.md }}>
          <Card>
            <View style={{ gap: 6 }}>
              <View style={styles.pillRow}>
                <Pill label={task.type === 'notice' ? '通知确认' : '材料收集'} tone="accent" />
                <Pill label={`${task.completedCount} / ${task.totalCount} 已完成`} tone="neutral" />
              </View>
              {task.desc ? (
                <Text style={[typography.body, { color: colors.textMuted }]}>{task.desc}</Text>
              ) : null}
            </View>
          </Card>

          {pendingIds.length > 0 ? (
            <View style={styles.inlineRow}>
              <Button
                title={`全员标为${task.type === 'notice' ? '已确认' : '已提交'}`}
                variant="secondary"
                size="sm"
                loading={batchMutation.isPending}
                onPress={() => void handleMarkAllDone()}
              />
              <Button
                title={urging ? '催办中…' : `催办未完成 (${pendingIds.length})`}
                icon="bell"
                size="sm"
                loading={urging}
                onPress={() => void handleUrge()}
              />
              <Button
                title="复制未完成名单"
                icon="doc.on.doc"
                variant="secondary"
                size="sm"
                onPress={() => {
                  const pendingNames = details
                    .filter((d) => d.status === 'pending')
                    .map((d) => d.name);
                  const text = formatTaskPendingGroupNotice({
                    className: activeClassName,
                    title: task.title,
                    type: task.type === 'collection' ? 'collection' : 'notice',
                    pendingNames,
                    completedCount: task.completedCount,
                    totalCount: task.totalCount,
                  });
                  void copyTextToClipboard(text).then((ok) => {
                    if (ok) {
                      triggerSuccessHaptic();
                      showToast('提醒名单已复制，可直接粘贴微信群', 'success');
                    }
                  });
                }}
              />
            </View>
          ) : null}

          <GroupedList variant="flat">
            {details.map((row) => {
              const sid = row.studentId || row._id || '';
              const isDone = row.status !== 'pending';
              return (
                <Row
                  key={sid}
                  title={row.name}
                  subtitle={row.no ? `学号 #${row.no}` : undefined}
                  onPress={() => void handleToggle(sid, row.status)}
                  trailing={
                    <Pill
                      label={isDone ? (task.type === 'notice' ? '已确认' : '已提交') : '待处理'}
                      tone={isDone ? 'neutral' : 'accent'}
                      dot={!isDone}
                    />
                  }
                />
              );
            })}
          </GroupedList>
        </View>
      ) : (
        <EmptyState icon="bell" title="未找到该通知收集" />
      )}
    </Sheet>
  );
}

export function WslhNoticeLibrarySheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const noticesQuery = useWslhNoticesQuery(visible);
  const saveMutation = useWslhSaveNoticeMutation();
  const deleteMutation = useWslhDeleteNoticeMutation();
  const createTaskMutation = useWslhCreateClassTaskMutation();

  const [editing, setEditing] = useState<WslhNoticeTemplate | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('常规通知');
  const [content, setContent] = useState('');

  const openNew = () => {
    setEditing(null);
    setTitle('');
    setCategory('常规通知');
    setContent('');
    setFormOpen(true);
  };

  const openEdit = (item: WslhNoticeTemplate) => {
    setEditing(item);
    setTitle(item.title);
    setCategory(item.category || '常规通知');
    setContent(item.content);
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!title.trim() || !content.trim()) {
      triggerErrorHaptic();
      showToast('请填写模板标题与正文', 'warning');
      return;
    }
    try {
      await saveMutation.mutateAsync({
        ...(editing ? { id: editing.id, version: editing.version } : {}),
        title: title.trim().slice(0, 60),
        category: category.trim().slice(0, 24),
        content,
      });
      setFormOpen(false);
      triggerSuccessHaptic();
      showToast('通知模板已保存', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handlePublishAsTask = (item: WslhNoticeTemplate, type: WslhTaskType) => {
    Alert.alert(
      type === 'notice' ? '发布班级通知' : '发起材料收集',
      `确认基于模板「${item.title}」在当前班级发起${type === 'notice' ? '通知确认' : '材料收集'}？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认发布',
          onPress: () => {
            void (async () => {
              try {
                await createTaskMutation.mutateAsync({
                  type,
                  title: item.title,
                  desc: item.content,
                });
                triggerSuccessHaptic();
                showToast('已发布至工作区通知与收集，小程序同步可见', 'success');
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '发布失败', 'error');
              }
            })();
          },
        },
      ],
    );
  };

  const handleDelete = (item: WslhNoticeTemplate) => {
    Alert.alert('删除模板', `确认删除「${item.title}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteMutation.mutateAsync({ id: item.id, version: item.version });
              triggerSuccessHaptic();
              showToast('已删除模板', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  return (
    <>
      <Sheet
        visible={visible}
        title="通知模板库"
        onClose={onClose}
        trailingLabel="新建"
        onTrailingPress={openNew}>
        {noticesQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : (noticesQuery.data ?? []).length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            {(noticesQuery.data ?? []).map((item) => (
              <Card key={item.id}>
                <View style={{ gap: 8 }}>
                  <View style={styles.pillRow}>
                    <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                      {item.title}
                    </Text>
                    {item.category ? <Pill label={item.category} tone="neutral" /> : null}
                  </View>
                  <Text numberOfLines={3} style={[typography.footnote, { color: colors.textMuted }]}>
                    {item.content}
                  </Text>
                  <View style={styles.inlineRow}>
                    <Button
                      title="发通知"
                      size="sm"
                      variant="secondary"
                      onPress={() => handlePublishAsTask(item, 'notice')}
                    />
                    <Button
                      title="发收集"
                      size="sm"
                      variant="secondary"
                      onPress={() => handlePublishAsTask(item, 'collection')}
                    />
                    <View style={{ flex: 1 }} />
                    <IconButton
                      icon="pencil"
                      accessibilityLabel="编辑模板"
                      variant="ghost"
                      size={28}
                      onPress={() => {
                        triggerLightHaptic();
                        openEdit(item);
                      }}
                    />
                    <IconButton
                      icon="trash"
                      accessibilityLabel="删除模板"
                      variant="ghost"
                      size={28}
                      onPress={() => handleDelete(item)}
                    />
                  </View>
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState
            icon="bell"
            title="暂无常用通知模板"
            actionLabel="新建通知模板"
            onAction={openNew}
          />
        )}
      </Sheet>

      <Sheet
        visible={formOpen}
        title={editing ? '编辑通知模板' : '新建通知模板'}
        onClose={() => setFormOpen(false)}
        trailingLabel={saveMutation.isPending ? '保存中…' : '保存'}
        trailingDisabled={saveMutation.isPending}
        onTrailingPress={() => void handleSave()}>
        <View style={{ gap: spacing.md }}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="通知标题"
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
          <TextInput
            value={category}
            onChangeText={setCategory}
            maxLength={24}
            placeholder="分类（如：安全提醒 / 家长会）"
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
          <TextInput
            value={content}
            onChangeText={setContent}
            multiline
            textAlignVertical="top"
            placeholder="通知正文内容…"
            placeholderTextColor={colors.textDim}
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
          <Button
            title={saveMutation.isPending ? '正在保存…' : '保存模板'}
            loading={saveMutation.isPending}
            onPress={() => void handleSave()}
            fullWidth
            size="lg"
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
