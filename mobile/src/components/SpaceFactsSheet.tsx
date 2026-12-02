import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  decideCoreReviewApi,
  fetchCoreReviewQueue,
  listCoreEntities,
  restoreCoreEntity,
  type CoreEntityRecord,
  type CoreReviewQueueItem,
  type EducationFactRecord,
} from '@/api';
import {
  queryKeys,
  useCaptureFactMutation,
  useDeletedFactsQuery,
  useFactsQuery,
  useMutateFactMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';

interface SpaceFactsSheetProps {
  visible: boolean;
  onClose: () => void;
}

type FactScope = 'candidate' | 'core_review' | 'accepted' | 'deleted';

export function SpaceFactsSheet({ visible, onClose }: SpaceFactsSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const factsQuery = useFactsQuery(visible);
  const deletedQuery = useDeletedFactsQuery(visible);
  const mutateFact = useMutateFactMutation();
  const captureFact = useCaptureFactMutation();

  const [scope, setScope] = useState<FactScope>('candidate');
  const [capturing, setCapturing] = useState(false);
  const [predicate, setPredicate] = useState('');
  const [value, setValue] = useState('');
  const [coreItems, setCoreItems] = useState<CoreReviewQueueItem[]>([]);
  const [deletedEntities, setDeletedEntities] = useState<CoreEntityRecord[]>([]);
  const [coreBusyKey, setCoreBusyKey] = useState<string | null>(null);
  const [coreLoadError, setCoreLoadError] = useState<string | null>(null);
  const coreBusy = Boolean(coreBusyKey);

  const loadCoreQueues = useCallback(async (showErrToast = false) => {
    if (!workspaceId) return;
    try {
      setCoreLoadError(null);
      const [revRes, entList] = await Promise.all([
        fetchCoreReviewQueue(workspaceId),
        listCoreEntities(workspaceId).catch(() => [] as CoreEntityRecord[]),
      ]);
      setCoreItems(revRes.items || []);
      setDeletedEntities(entList.filter((e) => Boolean(e.deleted_at)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载 Core 审核队列失败';
      setCoreLoadError(msg);
      if (showErrToast) showToast(msg, 'error');
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void loadCoreQueues(scope === 'core_review');
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCoreQueues, scope, visible]);

  const handleCoreReviewDecision = async (
    item: CoreReviewQueueItem,
    decision: 'accept' | 'modify' | 'reject',
  ) => {
    if (!workspaceId || coreBusy) return;
    const key = `${item.command_type}:${item.target_id}:${decision}`;
    setCoreBusyKey(key);
    try {
      await decideCoreReviewApi(workspaceId, {
        commandType: item.command_type,
        targetId: item.target_id,
        decision,
      });
      setCoreItems((prev) =>
        prev.filter((x) => !(x.command_type === item.command_type && x.target_id === item.target_id)),
      );
      triggerSuccessHaptic();
      const actionText = decision === 'reject' ? '已拒绝' : decision === 'modify' ? '已修订确认' : '已采纳';
      showToast(`${actionText}（${item.domain_label}）`, 'success');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.facts(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.deletedFacts(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.resources(workspaceId, 'memories') }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(workspaceId) }),
        loadCoreQueues(false),
      ]);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : 'Core 审核提交失败', 'error');
    } finally {
      setCoreBusyKey(null);
    }
  };

  const handleRestoreEntity = async (ent: CoreEntityRecord) => {
    if (!workspaceId || !ent.fingerprint || ent.tombstone_revision === undefined || coreBusy) return;
    setCoreBusyKey(`restore:${ent.kind}:${ent.id}`);
    try {
      await restoreCoreEntity(workspaceId, {
        kind: ent.kind,
        id: ent.id,
        expectedFingerprint: ent.fingerprint,
        tombstoneRevision: ent.tombstone_revision,
      });
      triggerSuccessHaptic();
      showToast('已按防覆盖凭证恢复对象', 'success');
      await loadCoreQueues(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '恢复失败', 'error');
    } finally {
      setCoreBusyKey(null);
    }
  };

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
  const paginatedFacts = usePaginatedList(visibleList, {
    initialSize: 8,
    pageSize: 8,
    resetKey: scope,
  });
  const paginatedCoreItems = usePaginatedList(coreItems, {
    initialSize: 8,
    pageSize: 8,
    resetKey: scope,
  });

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
              { value: 'candidate', label: '事实', badge: candidates.length },
              { value: 'core_review', label: 'Core审核', badge: coreItems.length },
              { value: 'accepted', label: '已采纳', badge: accepted.length },
              { value: 'deleted', label: '回收站', badge: deletedList.length + deletedEntities.length },
            ]}
          />

          {scope !== 'core_review' ? (
            <Button
              title="录入新事实"
              icon="plus"
              variant="secondary"
              onPress={() => setCapturing(true)}
              fullWidth
            />
          ) : null}

          {scope === 'core_review' ? (
            coreLoadError ? (
              <Card>
                <View style={{ gap: spacing.sm }}>
                  <Text style={[typography.footnote, { color: colors.danger }]}>
                    加载失败：{coreLoadError}
                  </Text>
                  <Button
                    title="重新加载"
                    size="sm"
                    variant="secondary"
                    onPress={() => void loadCoreQueues(true)}
                  />
                </View>
              </Card>
            ) : coreItems.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {paginatedCoreItems.visibleItems.map((item) => {
                  const itemKey = `${item.command_type}:${item.target_id}`;
                  return (
                    <Card key={itemKey}>
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.factHeader}>
                          <Pill label={item.domain_label} tone="accent" size="sm" />
                          <Text style={[typography.caption2, { color: colors.textDim }]}>
                            {item.command_type}
                          </Text>
                        </View>
                        <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                          {item.title}
                        </Text>
                        <Text style={[typography.footnote, { color: colors.textMuted }]}>
                          {item.summary}
                        </Text>
                        <View style={styles.actionRow}>
                          <Button
                            title="采纳"
                            size="sm"
                            loading={coreBusyKey === `${itemKey}:accept`}
                            disabled={coreBusy}
                            onPress={() => void handleCoreReviewDecision(item, 'accept')}
                          />
                          <Button
                            title="修订确认"
                            size="sm"
                            variant="secondary"
                            loading={coreBusyKey === `${itemKey}:modify`}
                            disabled={coreBusy}
                            onPress={() => void handleCoreReviewDecision(item, 'modify')}
                          />
                          <Button
                            title="拒绝"
                            size="sm"
                            variant="destructive"
                            loading={coreBusyKey === `${itemKey}:reject`}
                            disabled={coreBusy}
                            onPress={() => void handleCoreReviewDecision(item, 'reject')}
                          />
                        </View>
                      </View>
                    </Card>
                  );
                })}
                <ListFoldFooter
                  visibleCount={paginatedCoreItems.visibleCount}
                  totalCount={paginatedCoreItems.totalCount}
                  initialSize={paginatedCoreItems.initialSize}
                  nextStep={paginatedCoreItems.nextStep}
                  hasMore={paginatedCoreItems.hasMore}
                  canCollapse={paginatedCoreItems.canCollapse}
                  currentPage={paginatedCoreItems.currentPage}
                  totalPages={paginatedCoreItems.totalPages}
                  unitLabel="条审核"
                  onLoadMore={paginatedCoreItems.loadMore}
                  onCollapse={paginatedCoreItems.collapse}
                />
              </View>
            ) : (
              <EmptyState icon="checkmark.shield" title="全部 6 类 Core 审核项均已清零" />
            )
          ) : isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : visibleList.length > 0 || (scope === 'deleted' && deletedEntities.length > 0) ? (
            <View style={{ gap: spacing.sm }}>
              {scope === 'deleted'
                ? deletedEntities.map((ent) => (
                    <Card key={`${ent.kind}:${ent.id}`}>
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.factHeader}>
                          <Pill label={`实体回收 · ${ent.kind}`} tone="neutral" size="sm" />
                        </View>
                        <Text style={[typography.body, { color: colors.text }]}>
                          {ent.title || ent.summary || ent.id}
                        </Text>
                        <Button
                          title="凭证核对恢复"
                          size="sm"
                          disabled={coreBusy || !ent.fingerprint}
                          onPress={() => void handleRestoreEntity(ent)}
                        />
                      </View>
                    </Card>
                  ))
                : null}
              {paginatedFacts.visibleItems.map((fact) => (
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
              <ListFoldFooter
                visibleCount={paginatedFacts.visibleCount}
                totalCount={paginatedFacts.totalCount}
                initialSize={paginatedFacts.initialSize}
                nextStep={paginatedFacts.nextStep}
                hasMore={paginatedFacts.hasMore}
                canCollapse={paginatedFacts.canCollapse}
                currentPage={paginatedFacts.currentPage}
                totalPages={paginatedFacts.totalPages}
                unitLabel="条记录"
                onLoadMore={paginatedFacts.loadMore}
                onCollapse={paginatedFacts.collapse}
              />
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
