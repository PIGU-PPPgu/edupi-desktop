import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchCoreV2Anticipatory,
  updateCoreV2AnticipatoryPrefs,
  type AnticipatoryScenarioId,
  type CommunicationStyleMode,
  type CoreV2AnticipatoryPayload,
  type DeliverableDeliveryMode,
  type DeliverableOutputFormat,
  type DeliverablePolicyMap,
  type DeliverableStyleSpec,
  type DeliverableTypeId,
  type L4CockpitPayload,
  type L4PolicyConfig,
} from '@/api';
import { useSaveDeliverableSpecMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
} from '@/ui';

type CategoryTab = 'teaching' | 'learning' | 'admin_parent';

interface LocalDeliverableDef {
  type: DeliverableTypeId;
  tab: CategoryTab;
  label: string;
  shortDesc: string;
  allowedFormats: DeliverableOutputFormat[];
  defaultMode: DeliverableDeliveryMode;
  defaultFormat: DeliverableOutputFormat;
  draftOnlyGuard?: boolean;
  themeOptions?: { id: string; label: string }[];
  sectionPresets: string[];
  rulePresets: string[];
  chatStarter: string;
}

export const LOCAL_DELIVERABLE_DEFS: readonly LocalDeliverableDef[] = [
  {
    type: 'study_guide',
    tab: 'teaching',
    label: '导学案 / 学案',
    shortDesc: '课前预习、课堂探究、分层训练与答案页',
    allowedFormats: ['docx', 'markdown'],
    defaultMode: 'auto_deliver',
    defaultFormat: 'docx',
    sectionPresets: ['学习目标', '3分钟课前预习', '课堂核心探究', '分层训练A/B/C', '独立分页答案'],
    rulePresets: ['留足学生作答空位', '题量精简一页A4能印下', '每题附核对解析'],
    chatStarter:
      '我们花 30 秒定一下以后【导学案/学案】的模板吧：请最多问我 2-3 个带选项的短问题（栏目结构、题量、要不要单独答案页、默认出 Word 还是文字），我答完你直接记成长期记忆。',
  },
  {
    type: 'lesson_plan',
    tab: 'teaching',
    label: '教案 / 教学设计',
    shortDesc: '重难点、40分钟环节时长、追问句与板书',
    allowedFormats: ['docx', 'markdown'],
    defaultMode: 'auto_deliver',
    defaultFormat: 'docx',
    sectionPresets: ['素养目标与重难点', '40分钟环节时长', '关键追问与易错点', '板书设计', '随堂检测'],
    rulePresets: ['环节时间写清分钟数', '附3句核心追问话术', '精简可直接上讲台看'],
    chatStarter:
      '我们来定一下以后【教案/教学设计】的习惯吧：请最多问我 2-3 个带选项的短问题（详案还是简案、必备板块、要不要带板书和易错点），聊完直接记成长期记忆。',
  },
  {
    type: 'mini_quiz',
    tab: 'teaching',
    label: '随堂小练 / 出口条',
    shortDesc: '3-5 题分层小测、核对答案与错因标注',
    allowedFormats: ['docx', 'markdown'],
    defaultMode: 'auto_deliver',
    defaultFormat: 'docx',
    sectionPresets: ['班级姓名得分栏', '基础题×2', '变式题×1', '拓展选做×1', '独立答案与错因'],
    rulePresets: ['5分钟能做完(≤4题)', '数学题先验算再出答案', '附A/B/C分层判定'],
    chatStarter:
      '我们来定一下以后【随堂小练/出口条】的标准吧：请最多问我 2-3 个带选项的短问题（几道题、难度配比、答案放最后还是另起一页），聊完直接记成长期记忆。',
  },
  {
    type: 'ppt_deck',
    tab: 'teaching',
    label: 'PPT 教学课件',
    shortDesc: '16:9 宽屏课件，按你的配色与版式自动出稿',
    allowedFormats: ['pptx', 'markdown'],
    defaultMode: 'ask_first',
    defaultFormat: 'pptx',
    themeOptions: [
      { id: 'warm_editorial', label: '暖奶油纸面' },
      { id: 'academy_navy', label: '学院深蓝大字' },
      { id: 'forest_chalk', label: '黑板森绿板书' },
    ],
    sectionPresets: ['情境导入页', '核心探究页', '例题与错因对比', '随堂互动测', '课堂小结页'],
    rulePresets: ['每页≤30字少字大图', '附讲台演讲者备注', '控制在6-8页精炼版'],
    chatStarter:
      '我们先沟通好以后【PPT 教学课件】的版式规范吧：请最多问我 2-3 个带选项的短问题（配色风格、每页字数密度、必含页面和要不要讲稿），也可以让我发一份满意的旧课件当样板，聊完直接记成长期记忆。',
  },
  {
    type: 'student_followup',
    tab: 'learning',
    label: '学生跟进与错题单',
    shortDesc: '针对薄弱点自动整理复核要点与微练习',
    allowedFormats: ['markdown', 'docx'],
    defaultMode: 'auto_deliver',
    defaultFormat: 'markdown',
    sectionPresets: ['客观现象核对', '2道针对微练习', '下次课复查标准'],
    rulePresets: ['绝不贴负面标签', '10分钟课后能讲完', '附举一反三原题'],
    chatStarter:
      '我们来定一下【学生跟进与错题单】的风格吧：请最多问我 2 个带选项的短问题（偏重谈话提纲还是错题微练习、输出文档还是纯文字），聊完直接记成长期记忆。',
  },
  {
    type: 'lesson_review',
    tab: 'learning',
    label: '课后反思与改进',
    shortDesc: '结合课表/课堂实录整理简明复盘建议',
    allowedFormats: ['markdown'],
    defaultMode: 'ask_first',
    defaultFormat: 'markdown',
    sectionPresets: ['评价边界', '一句话诊断', '改进话术', '下节3题最小验证'],
    rulePresets: ['直说问题不客套', '只写有证据的结论', '兼容Obsidian格式'],
    chatStarter:
      '我们来定一下【课后反思】的写法吧：请最多问我 2 个带选项的短问题（更看重节奏、提问质量还是作业反馈，字数希望多精简），聊完直接记成长期记忆。',
  },
  {
    type: 'admin_report',
    tab: 'admin_parent',
    label: '总结 / 方案 / 汇报',
    shortDesc: '临近截止日提前做好 80% 可改交成品',
    allowedFormats: ['docx', 'markdown'],
    defaultMode: 'auto_deliver',
    defaultFormat: 'docx',
    sectionPresets: ['核心数据与亮点', '主要做法', '下一步安排', '提交前核对清单'],
    rulePresets: ['缺失数据用【待核对】标出', '精炼务实少官话', '直接出A4 Word'],
    chatStarter:
      '我们来定一下【行政总结/方案】的写作偏好吧：请最多问我 2 个带选项的短问题（学校公文风格还是简洁要点风、默认出 Word 还是纯文字），聊完直接记成长期记忆。',
  },
  {
    type: 'parent_message',
    tab: 'admin_parent',
    label: '家长沟通草稿',
    shortDesc: '仅提前写好草稿待审，绝不自动外发家长',
    allowedFormats: ['markdown'],
    defaultMode: 'ask_first',
    defaultFormat: 'markdown',
    draftOnlyGuard: true,
    sectionPresets: ['先肯定1个具体亮点', '客观说需配合的小事', '温和礼貌收尾'],
    rulePresets: ['150字内微信一口气读完', '口吻像熟人说人话', '绝不自动外发'],
    chatStarter:
      '我们来定一下【家长沟通草稿】的语气偏好吧：请最多问我 2 个带选项的短问题（偏亲切家常还是克制专业、大概控制多少字），聊完直接记成长期记忆。',
  },
];

export function buildDeliverableChatPrompt(type: DeliverableTypeId, contextHint?: string): string {
  const def = LOCAL_DELIVERABLE_DEFS.find((d) => d.type === type);
  const base = def?.chatStarter || '我们来定一下这项教学交付物的版式与风格偏好吧，请最多问我 2-3 个带选项的短问题，聊完记成长期记忆。';
  return contextHint ? `${base}\n（当前参考：${contextHint}）` : base;
}

export function summarizeDeliverablePolicy(cockpit?: L4CockpitPayload | null) {
  const pol = cockpit?.policy?.deliverablePolicies;
  const specs = cockpit?.deliverable_specs ?? [];
  let autoCount = 0;
  for (const def of LOCAL_DELIVERABLE_DEFS) {
    const mode = pol?.[def.type]?.mode ?? def.defaultMode;
    if (mode === 'auto_deliver') autoCount += 1;
  }
  const configuredCount = specs.filter((s) => s.configured).length;
  return { autoCount, configuredCount, totalCount: LOCAL_DELIVERABLE_DEFS.length };
}

export interface ProactiveDeliveryPolicySheetProps {
  visible: boolean;
  onClose: () => void;
  l4Cockpit: L4CockpitPayload | null;
  savingPolicy?: boolean;
  initialFocusType?: DeliverableTypeId | null;
  onSavePolicy: (patch: {
    deliverablePolicies?: Partial<DeliverablePolicyMap>;
    requireStyleBeforeAutoDeliver?: boolean;
    communicationStyle?: CommunicationStyleMode;
  }) => void;
  onStartStyleChat: (type: DeliverableTypeId, prompt: string) => void;
  onSavedToast?: (msg: string) => void;
}

export function ProactiveDeliveryPolicySheet({
  visible,
  onClose,
  l4Cockpit,
  savingPolicy = false,
  initialFocusType = null,
  onSavePolicy,
  onStartStyleChat,
  onSavedToast,
}: ProactiveDeliveryPolicySheetProps) {
  const { colors, typography, spacing, radii } = useTheme();
  const { workspaceId } = useSession();
  const saveSpecMutation = useSaveDeliverableSpecMutation();
  const [anticipatory, setAnticipatory] = useState<CoreV2AnticipatoryPayload | null>(null);
  const [savingAnticipatory, setSavingAnticipatory] = useState(false);

  useEffect(() => {
    if (!visible || !workspaceId) return;
    let alive = true;
    void fetchCoreV2Anticipatory(workspaceId)
      .then((res) => {
        if (alive) setAnticipatory(res);
      })
      .catch(() => {
        // optional enhancement when offline
      });
    return () => {
      alive = false;
    };
  }, [visible, workspaceId]);

  const handleUpdateAnticipatory = async (patch: {
    enabled?: boolean;
    daily_max_runs?: number;
    scenario_switches?: Partial<Record<AnticipatoryScenarioId, boolean>>;
  }) => {
    if (!workspaceId || savingAnticipatory) return;
    setSavingAnticipatory(true);
    try {
      const updated = await updateCoreV2AnticipatoryPrefs(workspaceId, patch);
      setAnticipatory(updated);
      triggerLightHaptic();
      onSavedToast?.('已更新校历提前备好设置');
    } catch {
      onSavedToast?.('更新提前备好设置失败，请稍后重试');
    } finally {
      setSavingAnticipatory(false);
    }
  };

  const initialTab: CategoryTab = useMemo(() => {
    if (!initialFocusType) return 'teaching';
    return LOCAL_DELIVERABLE_DEFS.find((d) => d.type === initialFocusType)?.tab ?? 'teaching';
  }, [initialFocusType]);

  const [tab, setTab] = useState<CategoryTab>(initialTab);
  const [editingType, setEditingType] = useState<DeliverableTypeId | null>(initialFocusType);
  const [draftTheme, setDraftTheme] = useState<string>('warm_editorial');
  const [draftSections, setDraftSections] = useState<string[]>([]);
  const [draftRules, setDraftRules] = useState<string[]>([]);
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [draftFormat, setDraftFormat] = useState<DeliverableOutputFormat>('docx');

  const cloudPolicy: L4PolicyConfig | null = l4Cockpit?.policy ?? null;
  const commStyle: CommunicationStyleMode = cloudPolicy?.communicationStyle ?? 'ultra_brief';
  const requireStyle = cloudPolicy?.requireStyleBeforeAutoDeliver !== false;

  const specByType = useMemo(() => {
    const map = new Map<DeliverableTypeId, DeliverableStyleSpec>();
    for (const s of l4Cockpit?.deliverable_specs ?? []) {
      map.set(s.deliverable_type, s);
    }
    return map;
  }, [l4Cockpit?.deliverable_specs]);

  const visibleDefs = useMemo(
    () => LOCAL_DELIVERABLE_DEFS.filter((d) => d.tab === tab),
    [tab],
  );

  const openQuickEditor = (def: LocalDeliverableDef) => {
    if (editingType === def.type) {
      setEditingType(null);
      return;
    }
    triggerSelectionHaptic();
    const spec = specByType.get(def.type);
    const polItem = cloudPolicy?.deliverablePolicies?.[def.type];
    setEditingType(def.type);
    setDraftTheme(spec?.style_theme || def.themeOptions?.[0]?.id || '');
    setDraftSections(spec?.sections?.length ? [...spec.sections] : def.sectionPresets.slice(0, 3));
    setDraftRules(spec?.layout_rules?.length ? [...spec.layout_rules] : def.rulePresets.slice(0, 2));
    setDraftNotes(spec?.custom_notes || '');
    setDraftFormat(polItem?.outputFormat || spec?.output_format || def.defaultFormat);
  };

  const toggleChip = (list: string[], value: string, setter: (next: string[]) => void) => {
    triggerSelectionHaptic();
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const handleSaveQuickSpec = async (def: LocalDeliverableDef) => {
    try {
      const currentMode = cloudPolicy?.deliverablePolicies?.[def.type]?.mode ?? def.defaultMode;
      await saveSpecMutation.mutateAsync({
        deliverableType: def.type,
        deliveryMode: currentMode,
        outputFormat: draftFormat,
        styleTheme: draftTheme || null,
        sections: draftSections,
        layoutRules: draftRules,
        customNotes: draftNotes.trim(),
        source: 'policy_sheet',
      });
      triggerLightHaptic();
      setEditingType(null);
      onSavedToast?.(`已记住「${def.label}」版式规范`);
    } catch {
      onSavedToast?.('保存失败，请稍后重试');
    }
  };

  const { autoCount, configuredCount } = summarizeDeliverablePolicy(l4Cockpit);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="主动交付权限与版式记忆">
      <View style={{ gap: spacing.md }}>
        <Text style={[typography.caption1, { color: colors.textMuted }]}>
          当前 {autoCount} 项允许直接做好 · {configuredCount} 项已记住你的版式
        </Text>
        {/* 1. Plain-Speech Conciseness Control */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="小派说话风格" />
          <SegmentedControl<CommunicationStyleMode>
            value={commStyle}
            onChange={(val) => {
              triggerSelectionHaptic();
              onSavePolicy({ communicationStyle: val });
            }}
            options={[
              { value: 'ultra_brief', label: '极简人话' },
              { value: 'balanced', label: '适中' },
              { value: 'detailed', label: '详细' },
            ]}
          />
          <Text style={[typography.caption1, { color: colors.textMuted, paddingHorizontal: 2 }]}>
            {commStyle === 'detailed'
              ? '保留完整步骤与例子，依然先给结论不客套。'
              : commStyle === 'balanced'
                ? '120–260 字先结论后要点，适合常规备课沟通。'
                : '默认推荐：3–5 行说清重点，长成品直接放进文档卡片不刷屏。'}
          </Text>
        </View>

        {/* 2. Consult-Before-Auto-Deliver Guardrail */}
        <GroupedList variant="flat">
          <Row
            title="未定版式前，先沟通一次"
            subtitle="没聊过版式的品类会先问你 30 秒，记住后再静默直出成品"
            trailing={
              <Switch
                value={requireStyle}
                disabled={savingPolicy}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onSavePolicy({ requireStyleBeforeAutoDeliver: val });
                }}
              />
            }
          />
        </GroupedList>

        {/* 3. Category Tabs + 8 Deliverable Cards */}
        <View style={{ gap: spacing.sm }}>
          <SectionHeader title="分类授权：允许小派提前做什么" />
          <SegmentedControl<CategoryTab>
            value={tab}
            onChange={(next) => {
              triggerSelectionHaptic();
              setTab(next);
              setEditingType(null);
            }}
            options={[
              { value: 'teaching', label: '教学备课 (4)' },
              { value: 'learning', label: '学情反思 (2)' },
              { value: 'admin_parent', label: '行政与家校 (2)' },
            ]}
          />

          <View style={{ gap: spacing.sm }}>
            {visibleDefs.map((def) => {
              const polItem = cloudPolicy?.deliverablePolicies?.[def.type] ?? {
                mode: def.defaultMode,
                outputFormat: def.defaultFormat,
              };
              const spec = specByType.get(def.type);
              const isEditing = editingType === def.type;
              const isConfigured = Boolean(spec?.configured);

              return (
                <Card key={def.type} variant="elevated" padding="sm">
                  <View style={{ gap: 10 }}>
                    {/* Header */}
                    <View style={styles.headerRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                          {def.label}
                        </Text>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {def.shortDesc}
                        </Text>
                      </View>
                      <Pill
                        label={isConfigured ? '已定版式' : '未定版式'}
                        tone={isConfigured ? 'success' : 'neutral'}
                      />
                    </View>

                    {/* 3-level Autonomy Mode */}
                    <SegmentedControl<DeliverableDeliveryMode>
                      value={polItem.mode}
                      onChange={(nextMode) => {
                        triggerSelectionHaptic();
                        onSavePolicy({
                          deliverablePolicies: {
                            [def.type]: {
                              mode: nextMode,
                              outputFormat: polItem.outputFormat,
                            },
                          },
                        });
                      }}
                      options={[
                        {
                          value: 'auto_deliver',
                          label: def.draftOnlyGuard ? '提前写草稿' : '直接做好',
                        },
                        { value: 'ask_first', label: '先问我' },
                        { value: 'remind_only', label: '仅提醒' },
                      ]}
                    />

                    {/* Format Toggle when multiple formats supported */}
                    {def.allowedFormats.length > 1 ? (
                      <View style={styles.formatRow}>
                        <Text style={[typography.caption2, { color: colors.textDim }]}>成品格式</Text>
                        <View style={styles.chipWrap}>
                          {def.allowedFormats.map((fmt) => {
                            const active = polItem.outputFormat === fmt;
                            const label =
                              fmt === 'pptx'
                                ? 'PPT (.pptx)'
                                : fmt === 'docx'
                                  ? 'Word (.docx)'
                                  : '手机纯文本';
                            return (
                              <Pressable
                                key={fmt}
                                onPress={() => {
                                  triggerSelectionHaptic();
                                  onSavePolicy({
                                    deliverablePolicies: {
                                      [def.type]: {
                                        mode: polItem.mode,
                                        outputFormat: fmt,
                                      },
                                    },
                                  });
                                }}
                                style={[
                                  styles.miniChip,
                                  {
                                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                                    borderColor: active ? colors.accent : colors.border,
                                    borderRadius: radii.pill,
                                  },
                                ]}>
                                <Text
                                  style={[
                                    typography.caption2,
                                    {
                                      color: active ? colors.accent : colors.textMuted,
                                      fontWeight: active ? '700' : '500',
                                    },
                                  ]}>
                                  {label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    {/* Remembered Spec Preview */}
                    {isConfigured && spec?.summary ? (
                      <View
                        style={[
                          styles.specBox,
                          { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                        ]}>
                        <Text
                          style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}
                          numberOfLines={2}>
                          记忆规范：{spec.summary}
                        </Text>
                      </View>
                    ) : null}

                    {/* Action Row: Quick Configure vs Chat with Pi */}
                    <View style={styles.actionRow}>
                      <Button
                        title={isEditing ? '收起快捷设置' : isConfigured ? '改版式偏好' : '30秒定版式'}
                        icon="slider.horizontal.3"
                        size="sm"
                        variant="secondary"
                        onPress={() => openQuickEditor(def)}
                        style={{ flex: 1 }}
                      />
                      <Button
                        title="和小派聊一下"
                        icon="bubble.left.and.bubble.right"
                        size="sm"
                        variant="primary"
                        onPress={() => {
                          triggerLightHaptic();
                          onClose();
                          onStartStyleChat(def.type, def.chatStarter);
                        }}
                        style={{ flex: 1 }}
                      />
                    </View>

                    {/* Inline 30s Quick Style Spec Editor */}
                    {isEditing ? (
                      <View
                        style={[
                          styles.editorBox,
                          {
                            borderColor: colors.border,
                            backgroundColor: colors.canvas,
                            borderRadius: radii.md,
                          },
                        ]}>
                        {def.themeOptions && def.themeOptions.length > 0 ? (
                          <View style={{ gap: 6 }}>
                            <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                              视觉版式风格
                            </Text>
                            <View style={styles.chipWrap}>
                              {def.themeOptions.map((opt) => {
                                const selected = draftTheme === opt.id;
                                return (
                                  <Pressable
                                    key={opt.id}
                                    onPress={() => {
                                      triggerSelectionHaptic();
                                      setDraftTheme(opt.id);
                                    }}
                                    style={[
                                      styles.chip,
                                      {
                                        backgroundColor: selected ? colors.accent : colors.surfaceSoft,
                                        borderColor: selected ? colors.accent : colors.border,
                                        borderRadius: radii.pill,
                                      },
                                    ]}>
                                    <Text
                                      style={[
                                        typography.caption2,
                                        {
                                          color: selected ? colors.canvas : colors.text,
                                          fontWeight: selected ? '700' : '500',
                                        },
                                      ]}>
                                      {opt.label}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>
                        ) : null}

                        <View style={{ gap: 6 }}>
                          <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                            固定栏目 / 页面结构
                          </Text>
                          <View style={styles.chipWrap}>
                            {def.sectionPresets.map((sec) => {
                              const selected = draftSections.includes(sec);
                              return (
                                <Pressable
                                  key={sec}
                                  onPress={() => toggleChip(draftSections, sec, setDraftSections)}
                                  style={[
                                    styles.chip,
                                    {
                                      backgroundColor: selected ? colors.accentSoft : colors.surfaceSoft,
                                      borderColor: selected ? colors.accent : colors.border,
                                      borderRadius: radii.pill,
                                    },
                                  ]}>
                                  <Text
                                    style={[
                                      typography.caption2,
                                      {
                                        color: selected ? colors.accent : colors.textMuted,
                                        fontWeight: selected ? '700' : '500',
                                      },
                                    ]}>
                                    {sec}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>

                        <View style={{ gap: 6 }}>
                          <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                            版式与内容要求
                          </Text>
                          <View style={styles.chipWrap}>
                            {def.rulePresets.map((rule) => {
                              const selected = draftRules.includes(rule);
                              return (
                                <Pressable
                                  key={rule}
                                  onPress={() => toggleChip(draftRules, rule, setDraftRules)}
                                  style={[
                                    styles.chip,
                                    {
                                      backgroundColor: selected ? colors.accentSoft : colors.surfaceSoft,
                                      borderColor: selected ? colors.accent : colors.border,
                                      borderRadius: radii.pill,
                                    },
                                  ]}>
                                  <Text
                                    style={[
                                      typography.caption2,
                                      {
                                        color: selected ? colors.accent : colors.textMuted,
                                        fontWeight: selected ? '700' : '500',
                                      },
                                    ]}>
                                    {rule}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>

                        <TextInput
                          value={draftNotes}
                          onChangeText={setDraftNotes}
                          placeholder="一句补充习惯（例：数学题别太偏，答案放最后一页）"
                          placeholderTextColor={colors.textDim}
                          style={[
                            styles.noteInput,
                            typography.caption1,
                            {
                              color: colors.text,
                              borderColor: colors.border,
                              backgroundColor: colors.surface,
                              borderRadius: radii.sm,
                            },
                          ]}
                        />

                        <Button
                          title={saveSpecMutation.isPending ? '记忆中…' : '记成长期记忆'}
                          icon="checkmark.circle.fill"
                          size="sm"
                          variant="primary"
                          loading={saveSpecMutation.isPending}
                          onPress={() => void handleSaveQuickSpec(def)}
                          fullWidth
                        />
                      </View>
                    ) : null}

                    {def.draftOnlyGuard ? (
                      <View style={styles.guardRow}>
                        <SymbolIcon name="lock.shield" size={12} color={colors.textDim} />
                        <Text style={[typography.caption2, { color: colors.textDim }]}>
                          安全底线：家校消息绝不自动外发，仅生成草稿供你复核。
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </Card>
              );
            })}
          </View>
        </View>

        {anticipatory ? (
          <View style={{ gap: 8 }}>
            <SectionHeader title="校历提前备好（提前 1–7 天）" />
            <Text style={[typography.caption2, { color: colors.textMuted, marginTop: -4 }]}>
              临近重要教学节点静默备好待审成品，先自动核对防串档，绝不自动外发。
            </Text>
            <Card variant="soft" padding="md">
              <View style={{ gap: 10 }}>
                <View style={styles.formatRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                      开启校历提前备稿
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      每天最多自动备稿 {anticipatory.prefs.daily_max_runs} 份，超额顺延次日
                    </Text>
                  </View>
                  <Switch
                    value={anticipatory.prefs.enabled}
                    disabled={savingAnticipatory}
                    onValueChange={(v) => void handleUpdateAnticipatory({ enabled: v })}
                  />
                </View>

                <View style={styles.formatRow}>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>每日自动备稿上限</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {[2, 3, 5].map((n) => {
                      const active = anticipatory.prefs.daily_max_runs === n;
                      return (
                        <Pressable
                          key={n}
                          disabled={savingAnticipatory}
                          onPress={() => void handleUpdateAnticipatory({ daily_max_runs: n })}
                          style={[
                            styles.miniChip,
                            {
                              borderRadius: radii.pill,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accentSoft : colors.surface,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption2,
                              {
                                color: active ? colors.accent : colors.textMuted,
                                fontWeight: active ? '700' : '500',
                              },
                            ]}>
                            {n} 份/天
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {anticipatory.scenarios.map((sc) => (
                  <View
                    key={sc.id}
                    style={[
                      styles.formatRow,
                      {
                        paddingTop: 8,
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      },
                    ]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[typography.caption1, { color: colors.text, fontWeight: '500' }]}>
                        {sc.title}（提前 {sc.lead_days} 天）
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textDim }]} numberOfLines={1}>
                        {sc.summary}
                      </Text>
                    </View>
                    <Switch
                      value={sc.enabled}
                      disabled={savingAnticipatory || !anticipatory.prefs.enabled}
                      onValueChange={(v) =>
                        void handleUpdateAnticipatory({ scenario_switches: { [sc.id]: v } })
                      }
                    />
                  </View>
                ))}
              </View>
            </Card>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  formatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  specBox: {
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  editorBox: {
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  noteInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  guardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
