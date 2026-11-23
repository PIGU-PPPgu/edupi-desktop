import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { type EducationFactRecord } from '@/api';
import {
  useCaptureFactMutation,
  useDeletedFactsQuery,
  useFactsQuery,
  useMutateFactMutation,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface SpaceFactsSheetProps {
  visible: boolean;
  onClose: () => void;
}

type FactScope = 'candidate' | 'accepted' | 'deleted';

export function SpaceFactsSheet({ visible, onClose }: SpaceFactsSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const factsQuery = useFactsQuery(visible);
  const deletedQuery = useDeletedFactsQuery(visible);
  const mutateFact = useMutateFactMutation();
  const captureFact = useCaptureFactMutation();

  const [scope, setScope] = useState<FactScope>('candidate');
  const [capturing, setCapturing] = useState(false);
  const [predicate, setPredicate] = useState('');
  const [value, setValue] = useState('');

  const allActive = useMemo(() => factsQuery.data ?? [], [factsQuery.data]);
  const deletedList = useMemo(() => deletedQuery.data ?? [], [deletedQuery.data]);

  const candidates = useMemo(
    () => allActive.filter((f) => f.status === 'candidate' || f.status === 'held'),
    [allActive],
  );
  const accepted = useMemo(
    () => allActive.filter((f) => f.status === 'accepted'),
    [allActive],
  );

  const visibleList: EducationFactRecord[] =
    scope === 'candidate' ? candidates : scope === 'accepted' ? accepted : deletedList;

  const handleReview = async (
    fact: EducationFactRecord,
    decision: 'accept' | 'reject' | 'hold',
  ) => {
    try {
      await mutateFact.mutateAsync({
        action: 'review',
        factId: fact.fact_id,
        expectedRevision: fact.revision,
        decision,
      });
      triggerSuccessHaptic();
      showToast(decision === 'accept' ? '已采纳该事实' : '已更新审核状态', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleDelete = async (fact: EducationFactRecord) => {
    try {
      await mutateFact.mutateAsync({
        action: 'delete',
        factId: fact.fact_id,
        expectedRevision: fact.revision,
      });
      triggerSuccessHaptic();
      showToast('已移入回收站', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleRestore = async (fact: EducationFactRecord) => {
    try {
      await mutateFact.mutateAsync({
        action: 'restore',
        factId: fact.fact_id,
        expectedRevision: fact.revision,
      });
      triggerSuccessHaptic();
      showToast('已从回收站恢复', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '恢复失败', 'error');
    }
  };

  const handleCapture = async () => {
    if (!predicate.trim() || !value.trim() || captureFact.isPending) return;
    try {
      await captureFact.mutateAsync({
        entityId: 'workspace',
        factKind: 'general',
        predicate: predicate.trim(),
        value: value.trim(),
      });
      triggerSuccessHaptic();
      showToast('已录入待审核事实', 'success');
      setPredicate('');
      setValue('');
      setCapturing(false);
      setScope('candidate');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '录入失败', 'error');
    }
  };

  const isLoading = scope === 'deleted' ? deletedQuery.isLoading : factsQuery.isLoading;

  return (
    <Sheet
      visible={visible}
      title={capturing ? '录入教学事实' : '审核中心'}
      onClose={() => {
        if (capturing) {
          setCapturing(false);
        } else {
          onClose();
        }
      }}>
      {capturing ? (
        <View style={{ gap: spacing.lg }}>
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              主题 / 维度
            </Text>
            <TextInput
              value={predicate}
              onChangeText={setPredicate}
              placeholder="例如：函数图像常见错因"
              placeholderTextColor={colors.textDim}
              autoFocus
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
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              事实内容
            </Text>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder="填写待确认的教学事实或学情发现…"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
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
          <Button
            title={captureFact.isPending ? '正在提交…' : '提交至待审核'}
            onPress={() => void handleCapture()}
            loading={captureFact.isPending}
            disabled={!predicate.trim() || !value.trim() || captureFact.isPending}
            fullWidth
            size="lg"
          />
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <SegmentedControl<FactScope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'candidate', label: '待审核', badge: candidates.length },
              { value: 'accepted', label: '已采纳', badge: accepted.length },
              { value: 'deleted', label: '回收站', badge: deletedList.length },
            ]}
          />

          <Button
            title="录入新事实"
            icon="plus"
            variant="secondary"
            onPress={() => setCapturing(true)}
            fullWidth
          />

          {isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : visibleList.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {visibleList.map((fact) => (
                <Card key={fact.fact_id}>
                  <View style={{ gap: spacing.xs }}>
                    <View style={styles.factHeader}>
                      <Pill
                        label={fact.predicate}
                        tone={scope === 'candidate' ? 'accent' : 'neutral'}
                      />
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        v{fact.revision}
                      </Text>
                    </View>
                    <Text style={[typography.body, { color: colors.text }]}>{fact.value}</Text>
                    <View style={styles.actionRow}>
                      {scope === 'candidate' ? (
                        <>
                          <Button
                            title="采纳"
                            size="sm"
                            loading={mutateFact.isPending}
                            onPress={() => void handleReview(fact, 'accept')}
                          />
                          <Button
                            title="驳回"
                            size="sm"
                            variant="secondary"
                            disabled={mutateFact.isPending}
                            onPress={() => void handleReview(fact, 'reject')}
                          />
                          <Button
                            title="删除"
                            size="sm"
                            variant="destructive"
                            disabled={mutateFact.isPending}
                            onPress={() => void handleDelete(fact)}
                          />
                        </>
                      ) : scope === 'accepted' ? (
                        <Button
                          title="移入回收站"
                          size="sm"
                          variant="destructive"
                          disabled={mutateFact.isPending}
                          onPress={() => void handleDelete(fact)}
                        />
                      ) : (
                        <Button
                          title="恢复原状态"
                          size="sm"
                          loading={mutateFact.isPending}
                          onPress={() => void handleRestore(fact)}
                        />
                      )}
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState
              icon="checkmark.shield"
              title={
                scope === 'candidate'
                  ? '暂无待审核事实'
                  : scope === 'accepted'
                    ? '暂无已采纳事实'
                    : '回收站为空'
              }
            />
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  factHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 110,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
