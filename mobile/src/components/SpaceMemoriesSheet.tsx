import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { type MemoryRecord } from '@/api';
import {
  useAgentMemoryMutation,
  useMemoriesQuery,
  useUpsertMemoryMutation,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  GroupedList,
  ListFoldFooter,
  Pill,
  Row,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';

const CATEGORIES = [
  { key: 'teaching', label: '教学习惯' },
  { key: 'class', label: '班级规矩' },
  { key: 'preferences', label: '个人偏好' },
  { key: 'semester', label: '学期安排' },
  { key: 'school', label: '学校要求' },
] as const;

interface SpaceMemoriesSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function SpaceMemoriesSheet({ visible, onClose }: SpaceMemoriesSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const memoriesQuery = useMemoriesQuery(visible);
  const upsertMutation = useUpsertMemoryMutation();
  const deleteMemoryMutation = useAgentMemoryMutation();

  const [editing, setEditing] = useState<MemoryRecord | 'new' | null>(null);
  const [category, setCategory] = useState('teaching');
  const [content, setContent] = useState('');

  const startNew = () => {
    setEditing('new');
    setCategory('teaching');
    setContent('');
  };

  const startEdit = (mem: MemoryRecord) => {
    setEditing(mem);
    const validKey = CATEGORIES.some((c) => c.key === mem.category) ? mem.category : 'teaching';
    setCategory(validKey);
    setContent(mem.content);
  };

  const handleDelete = async () => {
    if (!editing || editing === 'new' || deleteMemoryMutation.isPending) return;
    try {
      await deleteMemoryMutation.mutateAsync({ op: 'delete', memory_id: editing.memory_id });
      triggerSuccessHaptic();
      showToast('已删除该条教学记忆', 'success');
      setEditing(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '删除记忆失败', 'error');
    }
  };

  const handleSave = async () => {
    if (!content.trim() || upsertMutation.isPending) return;
    try {
      await upsertMutation.mutateAsync({
        memoryId: editing && editing !== 'new' ? editing.memory_id : undefined,
        category,
        content: content.trim(),
      });
      triggerSuccessHaptic();
      showToast(editing === 'new' ? '已新增教育记忆' : '教育记忆已更新', 'success');
      setEditing(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存教育记忆失败', 'error');
    }
  };

  const memories = memoriesQuery.data ?? [];
  const paginatedMemories = usePaginatedList(memories, { initialSize: 8, pageSize: 8 });

  return (
    <Sheet
      visible={visible}
      title={editing === 'new' ? '新增教育记忆' : editing ? '编辑教育记忆' : '教育记忆'}
      onClose={() => {
        if (editing) {
          setEditing(null);
        } else {
          onClose();
        }
      }}>
      {editing ? (
        <View style={{ gap: spacing.lg }}>
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              分类
            </Text>
            <View style={styles.chipRow}>
              {CATEGORIES.map((cat) => {
                const active = category === cat.key;
                return (
                  <Pressable
                    key={cat.key}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setCategory(cat.key);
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
                        typography.caption1,
                        { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              记忆内容
            </Text>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="例如：讲一次函数时先用生活图像引入，再给代数推导…"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
              autoFocus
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
            title={upsertMutation.isPending ? '正在保存…' : '保存记忆'}
            onPress={() => void handleSave()}
            loading={upsertMutation.isPending}
            disabled={!content.trim() || upsertMutation.isPending}
            fullWidth
            size="lg"
          />
          {editing !== 'new' ? (
            <Button
              title={deleteMemoryMutation.isPending ? '正在删除…' : '删除此条记忆'}
              variant="secondary"
              onPress={() => void handleDelete()}
              loading={deleteMemoryMutation.isPending}
              disabled={deleteMemoryMutation.isPending}
              fullWidth
            />
          ) : null}
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <Button title="新增教育记忆" icon="plus" onPress={startNew} fullWidth />
          {memoriesQuery.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : memories.length > 0 ? (
            <View>
              <GroupedList variant="flat">
                {paginatedMemories.visibleItems.map((mem) => (
                  <Row
                    key={mem.memory_id}
                    title={mem.content}
                    subtitle={`v${mem.revision}`}
                    icon="brain.head.profile"
                    trailing={
                      <Pill
                        label={
                          CATEGORIES.find((c) => c.key === mem.category)?.label || mem.category
                        }
                        tone="neutral"
                      />
                    }
                    chevron
                    onPress={() => startEdit(mem)}
                  />
                ))}
              </GroupedList>
              <ListFoldFooter
                visibleCount={paginatedMemories.visibleCount}
                totalCount={paginatedMemories.totalCount}
                initialSize={paginatedMemories.initialSize}
                nextStep={paginatedMemories.nextStep}
                hasMore={paginatedMemories.hasMore}
                canCollapse={paginatedMemories.canCollapse}
                currentPage={paginatedMemories.currentPage}
                totalPages={paginatedMemories.totalPages}
                unitLabel="条记忆"
                onLoadMore={paginatedMemories.loadMore}
                onCollapse={paginatedMemories.collapse}
              />
            </View>
          ) : (
            <EmptyState
              icon="brain.head.profile"
              title="暂无教育记忆"
              message="记录你的教学风格、班级习惯或重点约定，AI 协作会自动遵循。"
            />
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  textArea: {
    minHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
