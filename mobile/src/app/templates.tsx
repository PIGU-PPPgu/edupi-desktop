import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  deleteDocumentTemplate,
  extractDocumentTemplate,
  saveDocumentTemplateSkill,
  toggleDocumentTemplate,
  type DocTemplateCategory,
  type DocumentTemplateProposal,
  type DocumentTemplateSkill,
  type DocumentTemplateSpec,
} from '@/api';
import { triggerHeadlessJob, type HeadlessJobKind } from '@/api/headlessJobs';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { WslhNoticeLibrarySheet } from '@/components/WslhRiskAndNoticeSheets';
import { queryKeys, useDocumentTemplatesQuery, usePullToRefresh } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  GroupedList,
  IconButton,
  ListFoldFooter,
  Pill,
  Row,
  Screen,
  SearchField,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';

const CATEGORY_TABS: readonly { id: 'all' | DocTemplateCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'study_guide', label: '学案' },
  { id: 'homework', label: '作业' },
  { id: 'exam', label: '试卷' },
  { id: 'lesson_plan', label: '教案' },
  { id: 'research', label: '校本教研' },
  { id: 'notice', label: '通知' },
];

const CATEGORY_LABELS: Record<DocTemplateCategory, string> = {
  study_guide: '学案',
  homework: '作业',
  exam: '试卷',
  lesson_plan: '教案',
  research: '校本教研',
  notice: '通知',
};

const CATEGORY_TOPIC_PRESETS: Record<DocTemplateCategory, readonly string[]> = {
  study_guide: ['新课导学案', '单元复习学案', '易错专题突破'],
  homework: ['本节课后分层作业', '周末巩固练习', '错题重练清单'],
  exam: ['随堂 15 分钟小测', '单元阶段检测卷', '期中模拟卷'],
  lesson_plan: ['新授课教学设计', '公开课详案', '试卷讲评教案'],
  research: ['教研主题发言稿', '单元集体备课方案', '教学反思总结'],
  notice: ['阶段家长通知', '活动安全告知书', '放假安排通知'],
};

function mapTemplateCategoryToJobKind(cat: DocTemplateCategory): HeadlessJobKind {
  if (cat === 'exam') return 'compose_paper';
  if (cat === 'homework') return 'layered_homework';
  if (cat === 'lesson_plan') return 'lecture_plan';
  return 'generate_doc';
}

const MARGIN_PRESETS: readonly { label: string; value: { top: number; bottom: number; left: number; right: number } }[] = [
  { label: '窄边距 1.27cm', value: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 } },
  { label: '标准 2.0cm', value: { top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 } },
  { label: '考卷 2.54/1.91', value: { top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 } },
];

function createDefaultSpec(category: DocTemplateCategory): DocumentTemplateSpec {
  if (category === 'homework') {
    return {
      preset: 'homework_compact',
      color_mode: 'bw_print',
      page_layout: 'a4_portrait',
      margins_cm: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 },
      font_east_asia: '新宋体',
      font_ascii: 'Times New Roman',
      body_size_pt: 10.5,
      title_size_pt: 14,
      line_spacing: 1.5,
      paragraph_before_pt: 0,
      paragraph_after_pt: 0,
      header_style: 'single_line_compact',
      show_watermark_header: false,
      show_page_number_footer: false,
      no_essay_underlines: true,
      preserve_blank_lines: true,
      question_blank_lines: 0,
      calc_blank_lines: 5,
      essay_blank_lines: 6,
      challenge_blank_lines: 9,
      add_solve_prefix: false,
    };
  }
  if (category === 'exam') {
    return {
      preset: 'exam_formal',
      color_mode: 'bw_print',
      page_layout: 'a4_portrait',
      margins_cm: { top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 },
      font_east_asia: '新宋体',
      font_ascii: 'Times New Roman',
      body_size_pt: 10.5,
      title_size_pt: 15.5,
      line_spacing: 1.45,
      paragraph_before_pt: 0,
      paragraph_after_pt: 0,
      header_style: 'single_line_compact',
      show_watermark_header: false,
      show_page_number_footer: true,
      no_essay_underlines: true,
      preserve_blank_lines: true,
      question_blank_lines: 0,
      calc_blank_lines: 5,
      essay_blank_lines: 10,
      challenge_blank_lines: 16,
      add_solve_prefix: false,
    };
  }
  if (category === 'research' || category === 'lesson_plan' || category === 'notice') {
    return {
      preset: 'research_formal',
      color_mode: 'bw_print',
      page_layout: 'a4_portrait',
      margins_cm: { top: 2.05, bottom: 2.05, left: 2.3, right: 2.3 },
      font_east_asia: '宋体',
      font_ascii: 'Times New Roman',
      body_size_pt: 10.5,
      title_size_pt: 16,
      line_spacing: 1.35,
      paragraph_before_pt: 0,
      paragraph_after_pt: 2,
      header_style: 'centered_title',
      show_watermark_header: false,
      show_page_number_footer: category === 'research',
      no_essay_underlines: true,
      preserve_blank_lines: true,
      question_blank_lines: 0,
      calc_blank_lines: 0,
      essay_blank_lines: 0,
      challenge_blank_lines: 0,
      add_solve_prefix: false,
    };
  }
  return {
    preset: 'study_guide_lesson',
    color_mode: 'bw_print',
    page_layout: 'a4_portrait',
    margins_cm: { top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 },
    font_east_asia: '宋体',
    font_ascii: 'Times New Roman',
    body_size_pt: 10.5,
    title_size_pt: 15,
    line_spacing: 1.45,
    paragraph_before_pt: 0,
    paragraph_after_pt: 0,
    header_style: 'two_line_lesson',
    show_watermark_header: false,
    show_page_number_footer: false,
    no_essay_underlines: true,
    preserve_blank_lines: true,
    question_blank_lines: 0,
    calc_blank_lines: 4,
    essay_blank_lines: 6,
    challenge_blank_lines: 10,
    add_solve_prefix: false,
  };
}

function formatSpecTags(spec?: DocumentTemplateSpec): string[] {
  const s = spec || {};
  const tags: string[] = [];
  tags.push(s.output_format === 'word_docx' ? 'Word 文档' : '印刷版 PDF');
  const pageTag =
    s.page_layout === 'a3_two_col'
      ? 'A3 双栏'
      : s.page_layout === 'b4_two_col'
        ? 'B4 双栏'
        : 'A4';
  tags.push(`${pageTag} ${s.color_mode === 'editorial' ? '彩版' : '纯黑白'}`);

  const m = s.margins_cm;
  if (m && typeof m.top === 'number' && typeof m.left === 'number') {
    tags.push(m.top === m.left ? `边距 ${m.top}cm` : `边距 ${m.top}/${m.left}cm`);
  }

  if (s.no_essay_underlines !== false) {
    tags.push('纯空行 · 无横线');
  }

  const calc = Number(s.calc_blank_lines || 0);
  const essay = Number(s.essay_blank_lines || 0);
  const chal = Number(s.challenge_blank_lines || 0);
  const qGap = Number(s.question_blank_lines || 0);
  if (qGap > 0) {
    tags.push(`题间空 ${qGap} 行`);
  }
  if (calc > 0 || essay > 0 || chal > 0) {
    tags.push(`留白 ${calc}/${essay}/${chal} 行`);
  }
  tags.push(s.add_solve_prefix ? '首行含解：' : '不加解：');
  return tags;
}

interface StepperRowProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (next: number) => void;
}

function StepperRow({ label, value, min = 0, max = 24, unit = '行', onChange }: StepperRowProps) {
  const { colors, radii, typography } = useTheme();
  return (
    <View style={styles.stepperRow}>
      <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>{label}</Text>
      <View style={styles.stepperControls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`减少${label}`}
          disabled={value <= min}
          onPress={() => {
            triggerSelectionHaptic();
            onChange(Math.max(min, value - 1));
          }}
          style={[
            styles.stepperBtn,
            {
              borderColor: colors.border,
              backgroundColor: colors.surfaceSoft,
              borderRadius: radii.sm,
              opacity: value <= min ? 0.35 : 1,
            },
          ]}>
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>−</Text>
        </Pressable>
        <Text
          style={[
            typography.subheadline,
            { color: colors.text, fontWeight: '600', minWidth: 50, textAlign: 'center' },
          ]}>
          {value} {unit}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`增加${label}`}
          disabled={value >= max}
          onPress={() => {
            triggerSelectionHaptic();
            onChange(Math.min(max, value + 1));
          }}
          style={[
            styles.stepperBtn,
            {
              borderColor: colors.border,
              backgroundColor: colors.surfaceSoft,
              borderRadius: radii.sm,
              opacity: value >= max ? 0.35 : 1,
            },
          ]}>
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function DocumentTemplatesScreen() {
  const router = useRouter();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const templatesQuery = useDocumentTemplatesQuery(Boolean(workspaceId));
  const { refreshing, onRefresh } = usePullToRefresh(templatesQuery.refetch);

  const [selectedCategory, setSelectedCategory] = useState<'all' | DocTemplateCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [noticeLibraryOpen, setNoticeLibraryOpen] = useState(false);

  // M141: In-place Headless Generation Modal state
  const [directGenTemplate, setDirectGenTemplate] = useState<DocumentTemplateSkill | null>(null);
  const [directGenTopic, setDirectGenTopic] = useState('');
  const [directGenClass, setDirectGenClass] = useState('');
  const [directGenFormat, setDirectGenFormat] = useState<'latex_pdf' | 'word_docx'>('latex_pdf');
  const [directGenSubmitting, setDirectGenSubmitting] = useState(false);

  // Editor / Import Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'import' | 'edit'>('import');
  const [editingSkillId, setEditingSkillId] = useState<string | undefined>(undefined);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<DocTemplateCategory>('homework');
  const [formDesc, setFormDesc] = useState('');
  const [formSpec, setFormSpec] = useState<DocumentTemplateSpec>(() => createDefaultSpec('homework'));
  const [formCustomRules, setFormCustomRules] = useState('');
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [formSourcePath, setFormSourcePath] = useState('');
  const [rawImportText, setRawImportText] = useState('');
  const [analysisMetrics, setAnalysisMetrics] = useState<DocumentTemplateProposal['analysis_metrics']>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);

  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: templates.length };
    for (const t of templates) {
      counts[t.template_category] = (counts[t.template_category] || 0) + 1;
    }
    return counts;
  }, [templates]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (selectedCategory !== 'all' && t.template_category !== selectedCategory) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (CATEGORY_LABELS[t.template_category] || '').includes(q)
      );
    });
  }, [searchQuery, selectedCategory, templates]);

  const paginated = usePaginatedList(filteredTemplates, { initialSize: 8, pageSize: 8 });

  const invalidateTemplates = async () => {
    if (!workspaceId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.documentTemplates(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
    ]);
  };

  const openImportSheet = () => {
    triggerLightHaptic();
    const initialCat: DocTemplateCategory = selectedCategory === 'all' ? 'homework' : selectedCategory;
    setEditingSkillId(undefined);
    setFormName('');
    setFormCategory(initialCat);
    setFormDesc('');
    setFormSpec(createDefaultSpec(initialCat));
    setFormCustomRules('');
    setFormIsDefault(false);
    setFormSourcePath('');
    setRawImportText('');
    setAnalysisMetrics(null);
    setSheetMode('import');
    setSheetOpen(true);
  };

  const openEditSheet = (tpl: DocumentTemplateSkill) => {
    triggerLightHaptic();
    setEditingSkillId(tpl.skill_id);
    setFormName(tpl.name);
    setFormCategory(tpl.template_category || 'homework');
    setFormDesc(tpl.description || '');
    setFormSpec({
      ...createDefaultSpec(tpl.template_category || 'homework'),
      ...(tpl.template_spec_json || {}),
    });
    setFormCustomRules('');
    setFormIsDefault(Boolean(tpl.is_default_template));
    setFormSourcePath(tpl.source_storage_path || '');
    setAnalysisMetrics(null);
    setSheetMode('edit');
    setSheetOpen(true);
  };

  const applyProposalToForm = (proposal: DocumentTemplateProposal) => {
    setEditingSkillId(undefined);
    setFormName(proposal.name || '');
    setFormCategory(proposal.category || 'homework');
    setFormDesc(proposal.description || '');
    setFormSpec({
      ...createDefaultSpec(proposal.category || 'homework'),
      ...(proposal.template_spec || {}),
    });
    setFormCustomRules(proposal.custom_rules || '');
    setFormSourcePath(proposal.source_storage_path || '');
    setAnalysisMetrics(proposal.analysis_metrics || null);
    setSheetMode('edit');
  };

  const handlePickDocument = async () => {
    if (!workspaceId || extracting) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/pdf',
          'text/plain',
          'text/markdown',
        ],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setExtracting(true);
      triggerLightHaptic();
      const file = new ExpoFile(asset.uri);
      const b64 = await file.base64();
      const proposal = await extractDocumentTemplate(workspaceId, {
        fileBase64: b64,
        fileName: asset.name || '模板.docx',
        category: selectedCategory === 'all' ? undefined : selectedCategory,
      });
      applyProposalToForm(proposal);
      triggerSuccessHaptic();
      showToast('已解析真实版式参数，确认后保存即可', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '解析文件失败', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handlePickImage = async () => {
    if (!workspaceId || extracting) return;
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.72,
      });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      setExtracting(true);
      triggerLightHaptic();
      const asset = picked.assets[0];
      const proposal = await extractDocumentTemplate(workspaceId, {
        imageBase64: asset.base64 ?? undefined,
        fileName: asset.fileName || '模板截图.jpg',
        category: selectedCategory === 'all' ? undefined : selectedCategory,
      });
      applyProposalToForm(proposal);
      triggerSuccessHaptic();
      showToast('已从截图提炼模板结构', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '识别截图失败', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractFromText = async () => {
    if (!workspaceId || extracting) return;
    const trimmed = rawImportText.trim();
    if (trimmed.length < 10) {
      showToast('请先粘贴一段模板说明或样稿正文', 'error');
      return;
    }
    setExtracting(true);
    triggerLightHaptic();
    try {
      const proposal = await extractDocumentTemplate(workspaceId, {
        rawText: trimmed,
        category: selectedCategory === 'all' ? undefined : selectedCategory,
      });
      applyProposalToForm(proposal);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提炼模板失败', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!workspaceId || saving) return;
    const cleanName = formName.trim();
    if (!cleanName) {
      showToast('请填写模板名称', 'error');
      return;
    }
    setSaving(true);
    try {
      await saveDocumentTemplateSkill(workspaceId, {
        skillId: editingSkillId,
        name: cleanName,
        category: formCategory,
        description: formDesc.trim(),
        templateSpec: formSpec,
        customRules: formCustomRules.trim() || undefined,
        enabled: true,
        isDefaultTemplate: formIsDefault,
        sourceStoragePath: formSourcePath || undefined,
      });
      await invalidateTemplates();
      triggerSuccessHaptic();
      setSheetOpen(false);
      showToast(editingSkillId ? '模板已更新' : '已保存为专属文档模板 Skill', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存模板失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (
    tpl: DocumentTemplateSkill,
    patch: { enabled?: boolean; isDefaultTemplate?: boolean },
  ) => {
    if (!workspaceId || busyRef.current) return;
    busyRef.current = tpl.skill_id;
    setBusyId(tpl.skill_id);
    triggerLightHaptic();
    try {
      await toggleDocumentTemplate(workspaceId, {
        skillId: tpl.skill_id,
        ...patch,
      });
      await invalidateTemplates();
      triggerSuccessHaptic();
      if (patch.isDefaultTemplate) {
        showToast(`已设为「${CATEGORY_LABELS[tpl.template_category]}」默认模板`, 'success');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  };

  const handleDelete = (tpl: DocumentTemplateSkill) => {
    if (!workspaceId || busyRef.current) return;
    Alert.alert('删除文档模板', `确定删除「${tpl.name}」吗？删除后小派将不再自动套用该模板。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          busyRef.current = tpl.skill_id;
          setBusyId(tpl.skill_id);
          deleteDocumentTemplate(workspaceId, tpl.skill_id)
            .then(() => invalidateTemplates())
            .then(() => {
              triggerSuccessHaptic();
              showToast('已删除模板', 'success');
            })
            .catch((err) => {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            })
            .finally(() => {
              busyRef.current = null;
              setBusyId(null);
            });
        },
      },
    ]);
  };

  const handleUseTemplateInChat = (tpl: DocumentTemplateSkill) => {
    triggerLightHaptic();
    const catName = CATEGORY_LABELS[tpl.template_category] || '文档';
    const isWord = tpl.template_spec_json?.output_format === 'word_docx';
    const fmtLabel = isWord ? '可编辑 Word（公式可双击修改）' : '印刷版 PDF';
    const prompt = `请按我的「${tpl.name}」（template_id=${tpl.skill_id}）模板做一份${catName}（默认 ${fmtLabel}，解答题留空行、不画横线、不加解：）。课题/要求：`;
    router.push({ pathname: '/chat', params: { prompt } } as Href);
  };

  const openDirectGenSheet = (tpl: DocumentTemplateSkill) => {
    triggerLightHaptic();
    setDirectGenTemplate(tpl);
    setDirectGenTopic('');
    setDirectGenClass(wslh.activeClassName || '');
    setDirectGenFormat(
      tpl.template_spec_json?.output_format === 'word_docx' ? 'word_docx' : 'latex_pdf',
    );
  };

  const handleSubmitDirectGen = async () => {
    if (!workspaceId || !directGenTemplate || directGenSubmitting) return;
    const topic = directGenTopic.trim();
    if (!topic) {
      triggerErrorHaptic();
      showToast('请先填写课题或出稿要求', 'warning');
      return;
    }
    setDirectGenSubmitting(true);
    triggerLightHaptic();
    try {
      const catName = CATEGORY_LABELS[directGenTemplate.template_category] || '文档';
      const fmtLabel =
        directGenFormat === 'word_docx' ? '可编辑 Word（公式可双击修改）' : '印刷版 PDF';
      const classStr = directGenClass.trim();
      const prompt = `请严格按模板「${directGenTemplate.name}」（template_id=${directGenTemplate.skill_id}，分类：${catName}）生成一份${fmtLabel}。${classStr ? `适用班级：${classStr}。` : ''}要求遵循模板留白与纯空行黑白印刷规范（解答题留空行、不画横线、不加解：）。课题与具体要求：${topic}`;
      const job = await triggerHeadlessJob({
        workspaceId,
        jobKind: mapTemplateCategoryToJobKind(directGenTemplate.template_category),
        title: `${topic}（${directGenTemplate.name}）`,
        prompt,
        className: classStr || undefined,
        format: directGenFormat,
        includeExamHeader: directGenTemplate.template_category === 'exam',
        pageLayout:
          directGenTemplate.template_spec_json?.page_layout === 'a3_two_col'
            ? 'a3_two_col'
            : 'a4_portrait',
      });
      triggerSuccessHaptic();
      setDirectGenTemplate(null);
      setDirectGenTopic('');
      showToast(
        job.offlineQueued
          ? '当前弱网，已加入离线待发队列，联网后自动生成成稿'
          : '已启动后台出稿，完成后可直接在顶部横幅预览或转发',
        job.offlineQueued ? 'info' : 'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '启动后台出稿失败', 'error');
    } finally {
      setDirectGenSubmitting(false);
    }
  };

  return (
    <Screen
      title="文档模板库"
      eyebrow="按类设为默认 · 自动锁定纯空行黑白印刷"
      background="plain"
      refreshing={refreshing}
      onRefresh={onRefresh}
      headerLeft={
        <IconButton
          icon="chevron.left"
          accessibilityLabel="返回"
          variant="ghost"
          size={34}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
        />
      }
      headerRight={
        <Button
          title="导入"
          icon="plus"
          variant="primary"
          size="sm"
          onPress={openImportSheet}
        />
      }>
      <HeadlessJobsBanner workspaceId={workspaceId} />
      {/* Category filter bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}>
        {CATEGORY_TABS.map((tab) => {
          const active = selectedCategory === tab.id;
          const cnt = categoryCounts[tab.id] || 0;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setSelectedCategory(tab.id);
              }}
              style={[
                styles.catChip,
                {
                  borderRadius: radii.pill,
                  backgroundColor: active ? colors.accent : colors.surface,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}>
              <Text
                style={[
                  typography.footnote,
                  {
                    color: active ? colors.accentContrast : colors.text,
                    fontWeight: active ? '600' : '500',
                  },
                ]}>
                {tab.label}
                {cnt > 0 ? ` ${cnt}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {templates.length > 4 ? (
        <SearchField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="搜索模板名称或适用场景"
        />
      ) : null}

      {/* Bridge to existing Homeroom Notice Library when viewing Notice category */}
      {selectedCategory === 'notice' && wslh.linked ? (
        <GroupedList variant="flat">
          <Row
            title="班级家长通知模板库"
            subtitle="查看并套用已有班级通知话术模板"
            icon="megaphone"
            chevron
            onPress={() => {
              triggerLightHaptic();
              setNoticeLibraryOpen(true);
            }}
          />
        </GroupedList>
      ) : null}

      {/* Template list */}
      {templatesQuery.isLoading && templates.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : filteredTemplates.length === 0 ? (
        <EmptyState
          icon="doc.text"
          title="当前分类还没有文档模板"
          message="上传一份你平时用的 Word 学案、作业或试卷，自动提取页边距与留白行数"
          actionLabel="上传原件提取模板"
          onAction={openImportSheet}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {paginated.visibleItems.map((tpl) => {
            const specTags = formatSpecTags(tpl.template_spec_json);
            const isBusy = busyId === tpl.skill_id;
            return (
              <View
                key={tpl.skill_id}
                style={[
                  styles.tplCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.lg,
                    opacity: tpl.enabled ? 1 : 0.65,
                  },
                ]}>
                <View style={styles.tplHeader}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.tplTitleRow}>
                      <Text
                        numberOfLines={1}
                        style={[typography.headline, { color: colors.text, flexShrink: 1 }]}>
                        {tpl.name}
                      </Text>
                      <Pill label={CATEGORY_LABELS[tpl.template_category] || '文档'} tone="neutral" />
                      {tpl.is_default_template ? <Pill label="本类默认" tone="accent" /> : null}
                    </View>
                    {tpl.description ? (
                      <Text
                        numberOfLines={2}
                        style={[typography.footnote, { color: colors.textMuted }]}>
                        {tpl.description}
                      </Text>
                    ) : null}
                  </View>
                  <Switch
                    value={tpl.enabled}
                    disabled={isBusy}
                    onValueChange={(val) => {
                      void handleToggle(tpl, { enabled: val });
                    }}
                    trackColor={{ false: colors.border, true: colors.accent }}
                  />
                </View>

                <View style={styles.tagWrap}>
                  {specTags.map((tag) => (
                    <View
                      key={tag}
                      style={[
                        styles.specTag,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        {tag}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={[styles.tplActions, { borderTopColor: colors.separator }]}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openDirectGenSheet(tpl)}
                    style={[
                      styles.primaryInlineBtn,
                      { backgroundColor: colors.accentSoft, borderRadius: radii.md },
                    ]}>
                    <SymbolIcon name="sparkles" size={14} color={colors.accent} />
                    <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
                      按此模板出稿
                    </Text>
                  </Pressable>

                  <View style={styles.secondaryActions}>
                    {!tpl.is_default_template ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={isBusy}
                        onPress={() => {
                          void handleToggle(tpl, { isDefaultTemplate: true });
                        }}
                        style={styles.textActionBtn}>
                        <Text style={[typography.footnote, { color: colors.textMuted }]}>
                          设为默认
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      disabled={isBusy}
                      onPress={() => openEditSheet(tpl)}
                      style={styles.textActionBtn}>
                      <Text style={[typography.footnote, { color: colors.textMuted }]}>
                        调参数
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isBusy}
                      onPress={() => handleDelete(tpl)}
                      style={styles.textActionBtn}>
                      <Text style={[typography.footnote, { color: colors.danger }]}>删除</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          })}

          <ListFoldFooter
            visibleCount={paginated.visibleCount}
            totalCount={paginated.totalCount}
            initialSize={paginated.initialSize}
            nextStep={paginated.nextStep}
            hasMore={paginated.hasMore}
            canCollapse={paginated.canCollapse}
            currentPage={paginated.currentPage}
            totalPages={paginated.totalPages}
            unitLabel="套"
            onLoadMore={paginated.loadMore}
            onCollapse={paginated.collapse}
          />
        </View>
      )}

      {/* Import / Edit Modal Sheet */}
      <Sheet
        visible={sheetOpen}
        onClose={() => {
          if (!saving && !extracting) setSheetOpen(false);
        }}
        title={
          editingSkillId
            ? '调整模板版式参数'
            : sheetMode === 'import'
              ? '上传原件自动提炼模板'
              : '确认并保存模板'
        }>
        {sheetMode === 'import' ? (
          <View style={{ gap: spacing.md }}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              上传你平时用的 Word（.docx）原件，后台会直接读取真实页边距、字体与空行留白数。
            </Text>

            <View style={styles.importBtnRow}>
              <Button
                title={extracting ? '解析中…' : '选择 Word / PDF'}
                icon="doc.richtext"
                variant="primary"
                size="md"
                disabled={extracting}
                onPress={() => {
                  void handlePickDocument();
                }}
                style={{ flex: 1 }}
              />
              <Button
                title="从截图识别"
                icon="photo"
                variant="secondary"
                size="md"
                disabled={extracting}
                onPress={() => {
                  void handlePickImage();
                }}
                style={{ flex: 1 }}
              />
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                或粘贴样稿 / 要求文字
              </Text>
              <TextInput
                value={rawImportText}
                onChangeText={setRawImportText}
                multiline
                placeholder="例如：每天 B 层数学作业，A4 窄边距 1.27cm，单行标题+班级姓名，计算题空 5 行、解答题空 6 行，不要画横线、不要加解："
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.multilineInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
              <View style={styles.importFooterRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setSheetMode('edit');
                  }}
                  style={styles.textActionBtn}>
                  <Text style={[typography.footnote, { color: colors.textMuted }]}>
                    跳过解析，手动配置
                  </Text>
                </Pressable>
                <Button
                  title="提炼参数"
                  variant="secondary"
                  size="sm"
                  disabled={extracting || rawImportText.trim().length < 10}
                  onPress={() => {
                    void handleExtractFromText();
                  }}
                />
              </View>
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {analysisMetrics ? (
              <View
                style={[
                  styles.metricsBanner,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  已从原件实测版式参数
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  {analysisMetrics.page_size || 'A4'} · {analysisMetrics.font_east_asia || '宋体'}{' '}
                  {analysisMetrics.body_size_pt || 10.5}pt · 独立横线{' '}
                  {analysisMetrics.standalone_underline_lines ?? 0} 处
                  {Array.isArray(analysisMetrics.blank_runs) && analysisMetrics.blank_runs.length > 0
                    ? ` · 实测空行 [${analysisMetrics.blank_runs.slice(0, 6).join(', ')}]`
                    : ''}
                </Text>
              </View>
            ) : null}

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                模板名称
              </Text>
              <TextInput
                value={formName}
                onChangeText={setFormName}
                placeholder="如：每日 B 层数学补充作业"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.singleInput,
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
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                分类
              </Text>
              <View style={styles.catGrid}>
                {CATEGORY_TABS.filter((c) => c.id !== 'all').map((cat) => {
                  const cid = cat.id as DocTemplateCategory;
                  const active = formCategory === cid;
                  return (
                    <Pressable
                      key={cid}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setFormCategory(cid);
                      }}
                      style={[
                        styles.catChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active ? colors.accent : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? colors.accentContrast : colors.text,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {cat.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                默认文件格式与纸张
              </Text>
              <View style={styles.catGrid}>
                {(
                  [
                    { id: 'latex_pdf', label: '印刷版 PDF（推荐打印）' },
                    { id: 'word_docx', label: 'Word 文档（可双击改公式）' },
                  ] as const
                ).map((fmt) => {
                  const active = (formSpec.output_format || 'latex_pdf') === fmt.id;
                  return (
                    <Pressable
                      key={fmt.id}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setFormSpec((prev) => ({ ...prev, output_format: fmt.id }));
                      }}
                      style={[
                        styles.catChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? colors.accent : colors.text,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {fmt.label}
                      </Text>
                    </Pressable>
                  );
                })}
                {(
                  [
                    { id: 'a4_portrait', label: 'A4 竖版单栏' },
                    { id: 'a3_two_col', label: 'A3 横向双栏' },
                  ] as const
                ).map((lay) => {
                  const active = (formSpec.page_layout || 'a4_portrait') === lay.id;
                  return (
                    <Pressable
                      key={lay.id}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setFormSpec((prev) => ({ ...prev, page_layout: lay.id }));
                      }}
                      style={[
                        styles.catChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? colors.accent : colors.text,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {lay.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                页边距预设
              </Text>
              <View style={styles.catGrid}>
                {MARGIN_PRESETS.map((preset) => {
                  const cur = formSpec.margins_cm;
                  const active =
                    cur &&
                    Math.abs((cur.top ?? 2) - preset.value.top) < 0.05 &&
                    Math.abs((cur.left ?? 2) - preset.value.left) < 0.05;
                  return (
                    <Pressable
                      key={preset.label}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setFormSpec((prev) => ({ ...prev, margins_cm: preset.value }));
                      }}
                      style={[
                        styles.catChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? colors.accent : colors.text,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View
              style={[
                styles.specBox,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <StepperRow
                label="每题题间空行（含选填）"
                value={Number(formSpec.question_blank_lines || 0)}
                min={0}
                max={6}
                onChange={(v) => setFormSpec((prev) => ({ ...prev, question_blank_lines: v }))}
              />
              <StepperRow
                label="计算 / 方程题留白"
                value={Number(formSpec.calc_blank_lines || 0)}
                min={0}
                max={16}
                onChange={(v) => setFormSpec((prev) => ({ ...prev, calc_blank_lines: v }))}
              />
              <StepperRow
                label="解答 / 应用题留白"
                value={Number(formSpec.essay_blank_lines || 0)}
                min={0}
                max={20}
                onChange={(v) => setFormSpec((prev) => ({ ...prev, essay_blank_lines: v }))}
              />
              <StepperRow
                label="压轴 / 作图大题留白"
                value={Number(formSpec.challenge_blank_lines || 0)}
                min={0}
                max={24}
                onChange={(v) => setFormSpec((prev) => ({ ...prev, challenge_blank_lines: v }))}
              />
            </View>

            <View
              style={[
                styles.specBox,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={styles.switchRow}>
                <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                  纯黑白印刷（去彩色标题与水印）
                </Text>
                <Switch
                  value={formSpec.color_mode !== 'editorial'}
                  onValueChange={(v) =>
                    setFormSpec((prev) => ({ ...prev, color_mode: v ? 'bw_print' : 'editorial' }))
                  }
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                  解答题严禁横线（自动转纯空行）
                </Text>
                <Switch
                  value={formSpec.no_essay_underlines !== false}
                  onValueChange={(v) =>
                    setFormSpec((prev) => ({ ...prev, no_essay_underlines: v }))
                  }
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                  解答题首行自动加「解：」
                </Text>
                <Switch
                  value={Boolean(formSpec.add_solve_prefix)}
                  onValueChange={(v) => setFormSpec((prev) => ({ ...prev, add_solve_prefix: v }))}
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                  页脚显示「第 X 页 共 Y 页」
                </Text>
                <Switch
                  value={Boolean(formSpec.show_page_number_footer)}
                  onValueChange={(v) =>
                    setFormSpec((prev) => ({ ...prev, show_page_number_footer: v }))
                  }
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                  设为「{CATEGORY_LABELS[formCategory]}」默认模板
                </Text>
                <Switch
                  value={formIsDefault}
                  onValueChange={setFormIsDefault}
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                一句话说明（小派自动识别何时套用）
              </Text>
              <TextInput
                value={formDesc}
                onChangeText={setFormDesc}
                placeholder="如：日常 B 层数学分层练习，窄边距、单行顶栏、纯空行留白"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.singleInput,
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
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                补充写作习惯（可选）
              </Text>
              <TextInput
                value={formCustomRules}
                onChangeText={setFormCustomRules}
                multiline
                placeholder="如：标题格式为「X月X日B层数学作业」，末尾不附答案或另起一页放答案"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.multilineInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                    minHeight: 72,
                  },
                ]}
              />
            </View>

            <Button
              title={saving ? '保存中…' : editingSkillId ? '保存修改' : '保存为模板 Skill'}
              variant="primary"
              size="md"
              fullWidth
              disabled={saving || !formName.trim()}
              onPress={() => {
                void handleSaveTemplate();
              }}
            />
          </View>
        )}
      </Sheet>

      {/* M141: In-place Headless Document Generation Modal */}
      <Sheet
        visible={Boolean(directGenTemplate)}
        onClose={() => {
          if (!directGenSubmitting) setDirectGenTemplate(null);
        }}
        title="按模板后台直出">
        {directGenTemplate ? (
          <View style={{ gap: spacing.md }}>
            <View
              style={[
                styles.metricsBanner,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={styles.tplTitleRow}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  {directGenTemplate.name}
                </Text>
                <Pill
                  label={CATEGORY_LABELS[directGenTemplate.template_category] || '文档'}
                  tone="accent"
                />
              </View>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {formatSpecTags(directGenTemplate.template_spec_json).slice(0, 4).join(' · ')}
              </Text>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                交付格式
              </Text>
              <View style={styles.importBtnRow}>
                {(
                  [
                    { id: 'latex_pdf', label: '印刷版 PDF' },
                    { id: 'word_docx', label: '可编辑 Word' },
                  ] as const
                ).map((fmt) => {
                  const active = directGenFormat === fmt.id;
                  return (
                    <Pressable
                      key={fmt.id}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setDirectGenFormat(fmt.id);
                      }}
                      style={[
                        styles.catChip,
                        {
                          flex: 1,
                          alignItems: 'center',
                          borderRadius: radii.md,
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.footnote,
                          {
                            color: active ? colors.accent : colors.text,
                            fontWeight: active ? '700' : '500',
                          },
                        ]}>
                        {fmt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                课题与具体要求
              </Text>
              <View style={styles.catGrid}>
                {(CATEGORY_TOPIC_PRESETS[directGenTemplate.template_category] || []).map(
                  (preset) => (
                    <Pressable
                      key={preset}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setDirectGenTopic((prev) =>
                          prev.trim() ? `${prev.trim()} · ${preset}` : preset,
                        );
                      }}
                      style={[
                        styles.catChip,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                        },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        + {preset}
                      </Text>
                    </Pressable>
                  ),
                )}
              </View>
              <TextInput
                value={directGenTopic}
                onChangeText={setDirectGenTopic}
                multiline
                placeholder="例如：一元一次方程应用题（工程与行程），基础 6 题 + 提高 2 题，40 分钟份量"
                placeholderTextColor={colors.textDim}
                style={[
                  styles.multilineInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                    minHeight: 84,
                  },
                ]}
              />
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                适用班级（可选）
              </Text>
              <TextInput
                value={directGenClass}
                onChangeText={setDirectGenClass}
                placeholder="如：七(2)班，留空则通用"
                placeholderTextColor={colors.textDim}
                style={[
                  styles.singleInput,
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
              <Button
                title={directGenSubmitting ? '正在启动后台出稿…' : '后台直出成稿'}
                icon="sparkles"
                variant="primary"
                size="md"
                fullWidth
                loading={directGenSubmitting}
                disabled={directGenSubmitting || !directGenTopic.trim()}
                onPress={() => void handleSubmitDirectGen()}
              />
              <Button
                title="进对话细聊"
                variant="secondary"
                size="sm"
                fullWidth
                disabled={directGenSubmitting}
                onPress={() => {
                  const target = directGenTemplate;
                  setDirectGenTemplate(null);
                  handleUseTemplateInChat(target);
                }}
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      {wslh.linked ? (
        <WslhNoticeLibrarySheet
          visible={noticeLibraryOpen}
          onClose={() => setNoticeLibraryOpen(false)}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  loadingWrap: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tplCard: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  tplHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tplTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  specTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tplActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  primaryInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  secondaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textActionBtn: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  importBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  importFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  metricsBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 3,
  },
  singleInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  multilineInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 92,
    textAlignVertical: 'top',
  },
  specBox: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBtn: {
    width: 30,
    height: 30,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
