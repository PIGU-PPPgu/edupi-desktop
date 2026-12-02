import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  fetchMaterialVersions,
  type MaterialRecord,
  type MaterialVersionEntry,
} from '@/api';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import {
  useMaterialsQuery,
  useRestoreMaterialMetadataMutation,
  useUpdateMaterialMetadataMutation,
  useUploadMaterialMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  ListFoldFooter,
  Pill,
  Row,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { getFileKindVisual, materialToGeneratedFile } from '@/utils/chatFileBlocks';

interface SpaceMaterialsSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function SpaceMaterialsSheet({ visible, onClose }: SpaceMaterialsSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();

  const materialsQuery = useMaterialsQuery(visible);
  const uploadMutation = useUploadMaterialMutation();
  const updateMetaMutation = useUpdateMaterialMetadataMutation();
  const restoreMetaMutation = useRestoreMaterialMetadataMutation();

  const [editing, setEditing] = useState<MaterialRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editClassId, setEditClassId] = useState('');
  const [versions, setVersions] = useState<MaterialVersionEntry[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const handlePickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast('请在系统设置中允许访问照片库', 'warning');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      const fileName = asset.fileName || `photo-${Date.now()}.jpg`;
      await uploadMutation.mutateAsync({
        title: fileName.replace(/\.[^.]+$/, ''),
        fileName,
        contentType: asset.mimeType || 'image/jpeg',
        fileUri: asset.uri,
        kind: 'classroom_record',
      });
      triggerSuccessHaptic();
      showToast('照片已上传至云端材料库', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '照片上传失败', 'error');
    }
  };

  const handlePickDocument = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      await uploadMutation.mutateAsync({
        title: asset.name.replace(/\.[^.]+$/, ''),
        fileName: asset.name,
        contentType: asset.mimeType || 'application/octet-stream',
        fileUri: asset.uri,
        kind: 'lesson_note',
      });
      triggerSuccessHaptic();
      showToast('文件已上传至云端材料库', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '文件上传失败', 'error');
    }
  };

  const openEditor = (mat: MaterialRecord) => {
    setEditing(mat);
    setEditTitle(mat.title);
    setEditSubject(mat.subject || '');
    setEditClassId(mat.class_id || '');
    setVersions([]);
    if (workspaceId && mat.metadata_history_count > 0) {
      setLoadingVersions(true);
      void fetchMaterialVersions(workspaceId, mat.material_id)
        .then((list) => setVersions(list))
        .catch(() => {})
        .finally(() => setLoadingVersions(false));
    }
  };

  const handleSaveMeta = async () => {
    if (!editing || !editTitle.trim()) return;
    try {
      await updateMetaMutation.mutateAsync({
        materialId: editing.material_id,
        expectedRevision: editing.metadata_revision,
        patch: {
          title: editTitle.trim(),
          subject: editSubject.trim() || null,
          class_id: editClassId.trim() || null,
        },
      });
      triggerSuccessHaptic();
      showToast('材料信息已更新并留存版本历史', 'success');
      setEditing(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleRestoreVersion = async (ver: MaterialVersionEntry) => {
    if (!editing) return;
    try {
      await restoreMetaMutation.mutateAsync({
        materialId: editing.material_id,
        expectedRevision: editing.metadata_revision,
        versionId: ver.version_id,
        versionSide: 'before',
      });
      triggerSuccessHaptic();
      showToast(`已恢复至 v${ver.revision} 修改前版本`, 'success');
      setEditing(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '版本恢复失败', 'error');
    }
  };

  const materials = materialsQuery.data ?? [];
  const paginatedMaterials = usePaginatedList(materials, { initialSize: 8, pageSize: 8 });
  const editingFileCard = editing ? materialToGeneratedFile(editing) : null;

  return (
    <Sheet
      visible={visible}
      title={editing ? (editingFileCard ? '预览与编辑材料' : '编辑材料信息') : '材料库'}
      onClose={() => {
        if (editing) {
          setEditing(null);
        } else {
          onClose();
        }
      }}>
      {editing ? (
        <View style={{ gap: spacing.lg }}>
          {editingFileCard ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                文件预览与转发
              </Text>
              <ChatFileCardGroup files={[editingFileCard]} workspaceId={workspaceId} />
            </View>
          ) : null}
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              标题
            </Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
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
          <View style={styles.twoCol}>
            <View style={{ flex: 1, gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                学科
              </Text>
              <TextInput
                value={editSubject}
                onChangeText={setEditSubject}
                placeholder="例如：数学"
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
            <View style={{ flex: 1, gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                班级
              </Text>
              <TextInput
                value={editClassId}
                onChangeText={setEditClassId}
                placeholder="例如：测试一班"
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
          </View>

          <Button
            title={updateMetaMutation.isPending ? '正在保存…' : '保存信息'}
            onPress={() => void handleSaveMeta()}
            loading={updateMetaMutation.isPending}
            disabled={!editTitle.trim() || updateMetaMutation.isPending}
            fullWidth
            size="lg"
          />

          {loadingVersions ? (
            <SkeletonCard lines={2} />
          ) : versions.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                历史版本（点击恢复）
              </Text>
              {versions
                .slice()
                .reverse()
                .map((ver) => (
                  <Card key={ver.version_id} padding="sm">
                    <View style={styles.versionRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          v{ver.revision} · 修改字段：{ver.changed_fields.join('、') || '信息'}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          原标题：{String(ver.before_values?.title || '—')}
                        </Text>
                      </View>
                      <Button
                        title="恢复"
                        variant="secondary"
                        size="sm"
                        loading={restoreMetaMutation.isPending}
                        onPress={() => void handleRestoreVersion(ver)}
                      />
                    </View>
                  </Card>
                ))}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <View style={styles.uploadRow}>
            <View style={{ flex: 1 }}>
              <Button
                title={uploadMutation.isPending ? '上传中…' : '选取文件'}
                icon="doc.badge.plus"
                loading={uploadMutation.isPending}
                onPress={() => void handlePickDocument()}
                fullWidth
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="相册照片"
                icon="photo"
                variant="secondary"
                disabled={uploadMutation.isPending}
                onPress={() => void handlePickPhoto()}
                fullWidth
              />
            </View>
          </View>

          {materialsQuery.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : materials.length > 0 ? (
            <View>
              <GroupedList variant="flat">
                {paginatedMaterials.visibleItems.map((mat) => {
                  const fileCard = materialToGeneratedFile(mat);
                  const visual = fileCard ? getFileKindVisual(fileCard.file_kind) : null;
                  return (
                    <Row
                      key={mat.material_id}
                      title={mat.title}
                      subtitle={
                        [mat.subject, mat.class_id, `v${mat.metadata_revision}`]
                          .filter(Boolean)
                          .join(' · ') || undefined
                      }
                      icon={(visual?.icon || 'doc.text') as never}
                      trailing={
                        visual ? (
                          <Pill label={visual.badge} tone="accent" />
                        ) : mat.kind ? (
                          <Pill label={mat.kind} tone="neutral" />
                        ) : undefined
                      }
                      chevron
                      onPress={() => openEditor(mat)}
                    />
                  );
                })}
              </GroupedList>
              <ListFoldFooter
                visibleCount={paginatedMaterials.visibleCount}
                totalCount={paginatedMaterials.totalCount}
                initialSize={paginatedMaterials.initialSize}
                nextStep={paginatedMaterials.nextStep}
                hasMore={paginatedMaterials.hasMore}
                canCollapse={paginatedMaterials.canCollapse}
                currentPage={paginatedMaterials.currentPage}
                totalPages={paginatedMaterials.totalPages}
                unitLabel="份材料"
                onLoadMore={paginatedMaterials.loadMore}
                onCollapse={paginatedMaterials.collapse}
              />
            </View>
          ) : (
            <EmptyState
              icon="folder"
              title="暂无已接收材料"
              message="点击上方上传讲义、试卷或课堂照片，将自动同步至桌面端。"
            />
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  uploadRow: {
    flexDirection: 'row',
    gap: 10,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
