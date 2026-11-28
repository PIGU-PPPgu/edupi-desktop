// Core Student Profile Version History/Restore (`edupi-students`), Topic Alias (`set_topic_alias`) & Batch Roster Import
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  fetchCoreStudentHistory,
  importCoreStudentsRoster,
  restoreCoreStudentVersion,
  setStudentTopicAlias,
  type CoreStudentVersionRecord,
} from '@/api';
import { useSession } from '@/state/session';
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

export function StudentCoreToolsSheet({
  visible,
  onClose,
  studentId,
  studentName,
  defaultClassName,
  initialMode = 'history',
  onMutated,
}: {
  visible: boolean;
  onClose: () => void;
  studentId?: string;
  studentName?: string;
  defaultClassName?: string;
  initialMode?: 'history' | 'alias' | 'import';
  onMutated?: () => void;
}) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'history' | 'alias' | 'import'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [currentRev, setCurrentRev] = useState(0);
  const [loadedName, setLoadedName] = useState('');
  const [loadedUpdatedAt, setLoadedUpdatedAt] = useState<string | undefined>(undefined);
  const [versions, setVersions] = useState<CoreStudentVersionRecord[]>([]);
  const [busy, setBusy] = useState(false);

  // Topic alias
  const [aliasFrom, setAliasFrom] = useState('');
  const [aliasTo, setAliasTo] = useState('');

  // Batch roster import
  const [importClass, setImportClass] = useState(defaultClassName || '');
  const [rosterLines, setRosterLines] = useState('');

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible && !prevVisible) {
    setPrevVisible(true);
    setMode(initialMode);
    if (defaultClassName) setImportClass(defaultClassName);
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const loadHistory = useCallback(async () => {
    if (!workspaceId || !studentId) return;
    setLoading(true);
    try {
      const res = await fetchCoreStudentHistory(workspaceId, studentId);
      setCurrentRev(res.revision);
      setLoadedName(res.studentName || studentName || '');
      setLoadedUpdatedAt(res.updatedAt);
      setVersions(res.versions);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取档案版本失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, studentId, studentName, workspaceId]);

  useEffect(() => {
    if (!visible || mode !== 'history' || !studentId) return;
    const timer = setTimeout(() => {
      void loadHistory();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadHistory, mode, studentId, visible]);

  const handleRestore = async (v: CoreStudentVersionRecord) => {
    if (!workspaceId || !studentId || busy) return;
    setBusy(true);
    try {
      await restoreCoreStudentVersion(workspaceId, {
        studentId,
        studentName: loadedName || studentName || '学生',
        versionId: v.version_id,
        expectedRevision: currentRev,
        versionSide: 'before',
        expectedUpdatedAt: loadedUpdatedAt,
      });
      triggerSuccessHaptic();
      showToast(`已恢复「${studentName || '学生'}」至版本 v${v.revision}`, 'success');
      onMutated?.();
      await loadHistory();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '恢复失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAlias = async () => {
    if (!workspaceId || !aliasFrom.trim() || !aliasTo.trim() || busy) return;
    setBusy(true);
    try {
      await setStudentTopicAlias(workspaceId, aliasFrom.trim(), aliasTo.trim());
      triggerSuccessHaptic();
      showToast(`已将「${aliasFrom.trim()}」归并到规范主题「${aliasTo.trim()}」`, 'success');
      setAliasFrom('');
      setAliasTo('');
      onMutated?.();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存别名失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImportRoster = async () => {
    if (!workspaceId || !importClass.trim() || !rosterLines.trim() || busy) return;
    const parsed = rosterLines
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/[,\t，\s]+/).filter(Boolean);
        const traits = parts.slice(1).filter((p) => p.length > 0 && p.length <= 40);
        return {
          name: parts[0] || '',
          class_name: importClass.trim(),
          traits,
        };
      })
      .filter((r) => r.name.length > 0);
    if (parsed.length === 0) {
      showToast('请每行填写至少一个学生姓名', 'warning');
      return;
    }
    setBusy(true);
    try {
      await importCoreStudentsRoster(workspaceId, parsed);
      triggerSuccessHaptic();
      showToast(`已按 Core 规范导入 ${parsed.length} 名学生`, 'success');
      setRosterLines('');
      onMutated?.();
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '花名册导入失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={studentName ? `${studentName} · Core 档案治理` : 'Core 花名册与主题治理'}
      scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <SegmentedControl<'history' | 'alias' | 'import'>
          value={mode}
          onChange={setMode}
          options={[
            ...(studentId ? [{ value: 'history' as const, label: '版本恢复' }] : []),
            { value: 'alias', label: '主题合并' },
            { value: 'import', label: '批量导入' },
          ]}
        />

        {mode === 'history' && studentId ? (
          loading ? (
            <SkeletonCard lines={3} />
          ) : versions.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {versions.map((v) => (
                <Card key={v.version_id} variant="soft" padding="md">
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Pill label={`版本 v${v.revision}`} tone="accent" size="sm" />
                    <Text style={[typography.caption2, { color: colors.textDim }]}>
                      {(v.changed_at || '').slice(0, 16).replace('T', ' ')}
                    </Text>
                  </View>
                  {Array.isArray(v.changed_fields) && v.changed_fields.length > 0 ? (
                    <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                      变更字段：{v.changed_fields.join('、')}
                    </Text>
                  ) : null}
                  <View style={{ marginTop: spacing.sm }}>
                    <Button
                      title="恢复到此版本"
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => void handleRestore(v)}
                    />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState icon="clock.arrow.circlepath" title="暂无历史修订版本" message="每次编辑学生档案都会自动留存可回滚版本。" />
          )
        ) : null}

        {mode === 'alias' ? (
          <Card variant="soft" padding="md">
            <View style={{ gap: spacing.sm }}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                把不同叫法的错因/知识点合并成统一规范主题（调用 Core `set_topic_alias`），让学情统计不再分散。
              </Text>
              <TextInput
                value={aliasFrom}
                onChangeText={setAliasFrom}
                placeholder="旧叫法/别名，例如：一元二次算错"
                placeholderTextColor={colors.textDim}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
              />
              <TextInput
                value={aliasTo}
                onChangeText={setAliasTo}
                placeholder="归并后的规范主题，例如：一元二次方程求解"
                placeholderTextColor={colors.textDim}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
              />
              <Button title="保存主题归并" loading={busy} onPress={() => void handleSaveAlias()} fullWidth />
            </View>
          </Card>
        ) : null}

        {mode === 'import' ? (
          <Card variant="soft" padding="md">
            <View style={{ gap: spacing.sm }}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                每行一位学生（支持「姓名」或「姓名 学号 性别」），走 `edupi-students` 幂等导入，防重名串档。
              </Text>
              <TextInput
                value={importClass}
                onChangeText={setImportClass}
                placeholder="目标班级（如 705班）"
                placeholderTextColor={colors.textDim}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
              />
              <TextInput
                value={rosterLines}
                onChangeText={setRosterLines}
                placeholder={'张三 1 男\n李四 2 女\n王五'}
                placeholderTextColor={colors.textDim}
                multiline
                textAlignVertical="top"
                style={[styles.textArea, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
              />
              <Button title="一键导入花名册" loading={busy} onPress={() => void handleImportRoster()} fullWidth />
            </View>
          </Card>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  textArea: {
    minHeight: 120,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
});
