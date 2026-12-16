// Memoized Chat Message Bubble (M43 Performance & Usability Upgrade)
// - Isolates completed historical messages via React.memo + useMemo regex parsing so typing in the composer
//   or streaming tokens on the latest turn NEVER re-parses or re-renders older bubbles!
// - Adds 1-tap "存记忆" action alongside Copy / Speak / Regenerate / Fork / Share / Export Word-PPT-PDF.
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import type {
  ChatRuntimeSummary,
  ExecutionTarget,
  MobileChatMessage,
} from '@/api';
import { ChatAppActionCard, extractAppActionBlocks } from '@/components/ChatAppActionCard';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import {
  ChatWorkflowPipelineCard,
  extractWorkflowBlocksFromMarkdown,
} from '@/components/ChatWorkflowPipelineCard';
import {
  ChatStandardProposalGroup,
  extractClassroomStandardProposalsFromMarkdown,
} from '@/components/ChatStandardProposalCard';
import {
  ConnectorActionBatchGroup,
  extractConnectorActionsFromMarkdown,
} from '@/components/ConnectorActionCard';
import {
  extractWslhActionsFromMarkdown,
  WslhActionBatchGroup,
} from '@/components/WslhActionConfirmCard';
import { openInAppBrowserGlobal } from '@/state/appControl';
import { useTheme } from '@/theme';
import {
  BreathingDot,
  configureSpringLayout,
  DotMatrixLoader,
  extractThinkingFromMarkdown,
  MarkdownText,
  Pill,
  SymbolIcon,
  ThinkingMorphCard,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useReducedMotion,
  type ParsedThinkingBlock,
  type ThinkingDisplayMode,
} from '@/ui';
import { extractFilesFromMarkdown } from '@/utils/chatFileBlocks';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import { buildDocQuickTweaks } from '@/utils/docQuickTweaks';
import {
  extractQuestionBankLinks,
  parseUserMessageAttachments,
} from '@/utils/markdownParser';

const TOOL_LABELS: Record<string, string> = {
  read_students: '查询学生档案',
  read_tasks: '读取教学任务',
  read_schedule: '查看课表与校历',
  read_materials: '检索教学材料',
  read_memories: '读取工作区记忆',
  create_task: '创建教学任务',
  create_observation: '记录课堂观察',
  save_memory: '保存教学记忆',
  read_skill: '读取教学规范',
  jyeoo_question_bank: '菁优网题库',
  cn21jy_edu_resource: '21世纪教育',
  zhixue_class_report: '智学网学情',
  edupi_open_question_search: '全网公开搜题',
  edupi_web_search: '免登录全网检索',
  edupi_fetch_webpage: '读取公开网页',
  edupi_generate_docx: 'Word 排版',
  edupi_generate_word: 'Word 排版',
  edupi_edit_docx: '修改原 Word',
  edupi_generate_pptx: '制作 PPT',
  edupi_generate_xlsx: '生成 Excel',
  edupi_generate_pdf_latex: '印刷级 PDF 排版',
  edupi_compile_latex: '印刷级 PDF 排版',
  edupi_produce_teaching_doc: '排版成品文档',
  edupi_generate_image: '生成配图',
  edupi_generate_audio: '合成音频',
  edupi_generate_diagram: '绘制图示',
  edupi_python_compute: '核对答案与数据',
  edupi_bundle_files: '打包文件',
  edupi_parse_document: '解析文档',
  edupi_schedule_urgent_call: '预约提醒电话',
  edupi_core_skills: '教学方案',
  edupi_core_memory_recall: '查找历史记录',
  edupi_core_capability_package: '教学工具',
  edupi_core_reflection_and_parent: '课后记录与草稿检查',
  edupi_propose_classroom_standard: '提炼评价标准',
  edupi_app_control: '调整界面',
  edupi_manage_app_settings: '读写设置',
  zhixue_read_analytics: '智学网学情',
};

const THINKING_FILLER_RE =
  /^(?:理解问题|梳理思路|综合工具结果|整理最终回复|正在编写|正在整理文档内容|正在思考|准备回复)/u;

function extractExecutedToolTags(thinking: ParsedThinkingBlock | null): string[] {
  if (!thinking?.steps?.length) return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const step of thinking.steps) {
    const raw = (step.label || '').trim();
    if (!raw || THINKING_FILLER_RE.test(raw)) continue;
    const short = raw
      .replace(/Python\/SymPy\s*精确验算/gu, '核对答案')
      .replace(/排版 Word 原生公式文档/gu, 'Word 排版')
      .replace(/4-Agent 协作出稿/gu, '四步文档排版')
      .replace(/\s*·\s*.+$/u, '')
      .trim()
      .slice(0, 18);
    if (!short || seen.has(short)) continue;
    seen.add(short);
    tags.push(short);
    if (tags.length >= 4) break;
  }
  return tags;
}

function formatToolLabel(toolName: string | null | undefined): string | null {
  if (!toolName) return null;
  if (TOOL_LABELS[toolName]) return TOOL_LABELS[toolName];
  if (toolName.startsWith('wslh_')) return '同步万事留痕班务';
  if (toolName.startsWith('mcp_')) return `调用 MCP · ${toolName.slice(4)}`;
  return toolName;
}

export interface ContextualFollowUpChip {
  id: string;
  label: string;
  icon: 'sparkles' | 'list.bullet' | 'arrow.triangle.2.circlepath' | 'checkmark.circle';
  prompt: string;
}

export function buildContextualFollowUpChips(text: string): ContextualFollowUpChip[] {
  const clean = (text || '').trim();
  if (clean.length < 90) return [];
  const looksLikeQuestions =
    /(?:选择题|填空题|解答题|参考答案|真题|压轴题|练习题|第\s*1\s*题|一、)/u.test(clean);
  if (looksLikeQuestions) {
    return [
      {
        id: 'more-tiered',
        label: '换 3 道更有梯度的题',
        icon: 'arrow.triangle.2.circlepath',
        prompt:
          '请基于刚才的知识点，免登录全网再找 3 道梯度更明显（基础+中档+压轴）的公开真题并验算答案发给我。',
      },
      {
        id: 'detailed-steps',
        label: '补详细解题步骤',
        icon: 'list.bullet',
        prompt: '请为上面的每道题补齐详细解题步骤与学生易错点提示。',
      },
      {
        id: 'tiered-split',
        label: '拆基础/提高分层',
        icon: 'sparkles',
        prompt: '请把上面的题目拆成基础巩固与培优提高两套分层练习。',
      },
    ];
  }
  if (clean.length >= 140) {
    return [
      {
        id: 'condense-3',
        label: '精简成 3 条要点',
        icon: 'checkmark.circle',
        prompt: '请把上面回复精简成 3 条最核心、直接可用的教学要点。',
      },
      {
        id: 'mini-quiz',
        label: '配 4 道随堂小测',
        icon: 'sparkles',
        prompt: '请围绕上面的内容，顺手配 4 道带答案的 5 分钟随堂小测题。',
      },
    ];
  }
  return [];
}

export interface ChatMessageBubbleProps {
  msg: MobileChatMessage;
  workspaceId: string | null;
  activeSessionId: string | null;
  isLatestMessage: boolean;
  hasPendingTurn: boolean;
  isSpeaking: boolean;
  isForking: boolean;
  isSavingMemory: boolean;
  replayNonce: number;
  thinkingDisplayMode: ThinkingDisplayMode;
  appActionUndoTokens?: Record<string, string>;
  runtime: ChatRuntimeSummary;
  executionTarget: ExecutionTarget;
  onCancel: (messageId: string) => void;
  onRetry: (messageId: string) => void;
  onFork: (messageId: string) => void;
  onSpeak: (messageId: string, text: string) => void;
  onSaveMemory: (messageId: string, text: string) => void;
  onReplayThinking: (messageId: string) => void;
  onQuickConvert: (prompt: string) => void;
  onOpenConnectors: () => void;
  onOpenModelConfig: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ChatMessageBubble = React.memo(function ChatMessageBubble({
  msg,
  workspaceId,
  activeSessionId,
  isLatestMessage,
  hasPendingTurn,
  isSpeaking,
  isForking,
  isSavingMemory,
  replayNonce,
  thinkingDisplayMode,
  appActionUndoTokens,
  runtime,
  executionTarget,
  onCancel,
  onRetry,
  onFork,
  onSpeak,
  onSaveMemory,
  onReplayThinking,
  onQuickConvert,
  onOpenConnectors,
  onOpenModelConfig,
  onToast,
}: ChatMessageBubbleProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const reducedMotion = useReducedMotion();
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [expandedUserAttIdx, setExpandedUserAttIdx] = useState<number | null>(null);

  const userParsed = useMemo(() => {
    if (msg.role !== 'user') return null;
    return parseUserMessageAttachments(msg.content || '');
  }, [msg.content, msg.role]);

  const parsed = useMemo(() => {
    if (msg.role === 'user') return null;
    const thinkingRes = extractThinkingFromMarkdown(msg.content || '');
    const wfRes = extractWorkflowBlocksFromMarkdown(thinkingRes.cleanMarkdown);
    const wslhRes = extractWslhActionsFromMarkdown(wfRes.cleanMarkdown);
    const connRes = extractConnectorActionsFromMarkdown(wslhRes.cleanMarkdown);
    const filesRes = extractFilesFromMarkdown(connRes.cleanMarkdown);
    const stdRes = extractClassroomStandardProposalsFromMarkdown(filesRes.cleanMarkdown);
    const appActRes = extractAppActionBlocks(stdRes.cleanMarkdown);
    const questionBankLinks = extractQuestionBankLinks(appActRes.cleanMarkdown);
    return {
      thinking: thinkingRes.thinking,
      workflows: wfRes.workflows,
      actions: wslhRes.actions,
      connectorActions: connRes.actions,
      generatedFiles: filesRes.files,
      standardProposals: stdRes.proposals,
      appActions: appActRes.actions,
      questionBankLinks,
      cleanAnswerMarkdown: appActRes.cleanMarkdown,
    };
  }, [msg.content, msg.role]);

  const docQuickTweaks = useMemo(() => {
    if (!isLatestMessage || msg.role !== 'assistant' || msg.status !== 'completed') return [];
    const files = parsed?.generatedFiles ?? [];
    return files.length > 0 ? buildDocQuickTweaks(files) : [];
  }, [isLatestMessage, msg.role, msg.status, parsed?.generatedFiles]);

  const contextualFollowUps = useMemo(() => {
    if (!isLatestMessage || msg.role !== 'assistant' || msg.status !== 'completed') return [];
    const files = parsed?.generatedFiles ?? [];
    if (files.length > 0) return [];
    return buildContextualFollowUpChips(parsed?.cleanAnswerMarkdown || msg.content || '');
  }, [isLatestMessage, msg.content, msg.role, msg.status, parsed?.cleanAnswerMarkdown, parsed?.generatedFiles]);

  if (msg.role === 'user') {
    const userAttachments = userParsed?.attachments ?? [];
    const userDisplayText = userParsed?.text ?? (msg.content || '');
    return (
      <View style={styles.userRow}>
        <View style={styles.userColumn}>
          {userAttachments.length > 0 ? (
            <View style={styles.userAttachmentStack}>
              {userAttachments.map((att, idx) => {
                const canPreview = Boolean(att.extractedText);
                const isExpanded = canPreview && expandedUserAttIdx === idx;
                return (
                  <View
                    key={`${att.name}-${idx}`}
                    style={[
                      styles.userAttCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <Pressable
                      disabled={!canPreview}
                      accessibilityRole={canPreview ? 'button' : undefined}
                      onPress={() => {
                        if (!canPreview) return;
                        triggerLightHaptic();
                        configureSpringLayout(reducedMotion);
                        setExpandedUserAttIdx((prev) => (prev === idx ? null : idx));
                      }}
                      style={({ pressed }) => [
                        styles.userAttHeader,
                        { opacity: canPreview && pressed ? 0.7 : 1 },
                      ]}>
                      <View
                        style={[
                          styles.userAttBadge,
                          { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                        ]}>
                        <Text style={[styles.userAttBadgeText, { color: colors.accent }]}>
                          {att.badge}
                        </Text>
                      </View>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={[
                            typography.footnote,
                            { color: colors.text, fontWeight: '600' },
                          ]}>
                          {att.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[typography.caption2, { color: colors.textMuted }]}>
                          {canPreview
                            ? `已解析 ${att.charCount.toLocaleString()} 字 · ${isExpanded ? '收起原文' : '点按查看原文'}`
                            : att.kind === 'image'
                              ? '图片附件'
                              : '文件附件'}
                        </Text>
                      </View>
                      {canPreview ? (
                        <SymbolIcon
                          name={isExpanded ? 'chevron.up' : 'chevron.down'}
                          size={12}
                          color={colors.textMuted}
                        />
                      ) : null}
                    </Pressable>

                    {isExpanded && att.extractedText ? (
                      <View
                        style={[
                          styles.userAttPreviewWrap,
                          { borderTopColor: colors.separator },
                        ]}>
                        <ScrollView
                          nestedScrollEnabled
                          showsVerticalScrollIndicator
                          style={styles.userAttPreviewScroll}>
                          <Text
                            selectable
                            style={[
                              typography.caption1,
                              { color: colors.textMuted, lineHeight: 18 },
                            ]}>
                            {att.extractedText.length > 4000
                              ? `${att.extractedText.slice(0, 4000)}\n\n……（共 ${att.charCount.toLocaleString()} 字，已完整发给小派）`
                              : att.extractedText}
                          </Text>
                        </ScrollView>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {userDisplayText ? (
            <View
              style={[
                styles.userBubble,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.lg,
                },
              ]}>
              <Text selectable style={[typography.body, { color: colors.text }]}>
                {userDisplayText}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  const isPending = msg.status === 'queued' || msg.status === 'streaming';
  const toolLabel = formatToolLabel(msg.tool_name);
  const cleanAnswerMarkdown = parsed?.cleanAnswerMarkdown || '';
  const workflows = parsed?.workflows ?? [];
  const actions = parsed?.actions ?? [];
  const connectorActions = parsed?.connectorActions ?? [];
  const generatedFiles = parsed?.generatedFiles ?? [];
  const standardProposals = parsed?.standardProposals ?? [];
  const appActions = parsed?.appActions ?? [];
  const questionBankLinks = parsed?.questionBankLinks ?? [];
  const activeToolRunning = Boolean(
    msg.tool_name && (msg.tool_status === 'running' || (isPending && Boolean(msg.tool_status))),
  );

  const effectiveThinking: ParsedThinkingBlock | null =
    parsed?.thinking ??
    (msg.status === 'streaming' && !cleanAnswerMarkdown
      ? {
          state: 'thinking',
          elapsedMs: 0,
          steps: [
            {
              label:
                msg.tool_status && msg.tool_status !== 'running'
                  ? msg.tool_status
                  : toolLabel
                    ? `正在${toolLabel}`
                    : '理解问题与读取工作区上下文',
              shape: toolLabel ? 'bricks' : 'magnifier',
              status: 'active',
            },
          ],
          reasoning: '',
        }
      : null);

  return (
    <View
      style={[
        styles.assistantEditorial,
        {
          borderBottomColor: colors.separator,
        },
      ]}>
      <View style={styles.assistantHeader}>
        {isPending ? <BreathingDot size={6} color={colors.accent} /> : null}
        <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
          {msg.runner_kind === 'desktop'
            ? 'EduPi · 电脑端'
            : msg.runner_kind === 'cloud'
              ? 'EduPi'
              : 'EduPi'}
        </Text>
        {toolLabel && !effectiveThinking ? <Pill label={toolLabel} tone="neutral" /> : null}
        <View style={{ flex: 1 }} />
        {isPending ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => onCancel(msg.message_id)}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              停止
            </Text>
          </Pressable>
        ) : null}
      </View>

      {effectiveThinking ? (
        <ThinkingMorphCard
          thinking={effectiveThinking}
          isStreaming={isPending}
          answerStarted={cleanAnswerMarkdown.length > 0}
          activeToolRunning={activeToolRunning}
          displayMode={thinkingDisplayMode}
          replayNonce={replayNonce}
        />
      ) : null}

      {!isPending && effectiveThinking
        ? (() => {
            const usedTools = extractExecutedToolTags(effectiveThinking);
            if (usedTools.length === 0) return null;
            return (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -2 }}>
                {usedTools.map((tag) => (
                  <View
                    key={tag}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: radii.sm,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSoft,
                    }}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>{tag}</Text>
                  </View>
                ))}
              </View>
            );
          })()
        : null}

      {workflows.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          {workflows.map((wf) => (
            <ChatWorkflowPipelineCard
              key={wf.workflow_id}
              workflow={wf}
              isLive={isPending}
            />
          ))}
        </View>
      ) : null}

      {cleanAnswerMarkdown ||
      actions.length > 0 ||
      connectorActions.length > 0 ||
      generatedFiles.length > 0 ||
      standardProposals.length > 0 ||
      appActions.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          {cleanAnswerMarkdown ? <MarkdownText content={cleanAnswerMarkdown} /> : null}
          {questionBankLinks.length > 0 ? (
            <View style={styles.qbRefStrip}>
              {questionBankLinks.map((qbLink) => (
                <Pressable
                  key={qbLink.url}
                  accessibilityRole="button"
                  accessibilityLabel={`参考来源：${qbLink.label}`}
                  onPress={() => {
                    triggerLightHaptic();
                    openInAppBrowserGlobal(qbLink.url, qbLink.label);
                  }}
                  style={({ pressed }) => [
                    styles.qbRefPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.sm,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}>
                  <SymbolIcon name="link" size={11} color={colors.textMuted} />
                  <Text
                    numberOfLines={1}
                    style={[typography.caption2, { color: colors.textMuted, flexShrink: 1 }]}>
                    参考来源（{qbLink.provider === 'jyeoo' ? '菁优网' : '21世纪'}）：{qbLink.label}
                  </Text>
                  <SymbolIcon name="arrow.up.right" size={10} color={colors.textDim} />
                </Pressable>
              ))}
            </View>
          ) : null}
          {appActions.map((act) => (
            <ChatAppActionCard
              key={act.action_id}
              action={act}
              undoToken={appActionUndoTokens?.[act.action_id] ?? null}
            />
          ))}
          {generatedFiles.length > 0 ? (
            <ChatFileCardGroup files={generatedFiles} workspaceId={workspaceId} />
          ) : null}
          {!isPending && !hasPendingTurn && docQuickTweaks.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.docTweakRow}>
              {docQuickTweaks.map((chip) => (
                <Pressable
                  key={chip.id}
                  accessibilityRole="button"
                  accessibilityLabel={chip.label}
                  onPress={() => {
                    triggerLightHaptic();
                    onQuickConvert(chip.prompt);
                  }}
                  style={({ pressed }) => [
                    styles.docTweakChip,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.pill,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}>
                  <SymbolIcon name={chip.icon} size={12} color={colors.accent} />
                  <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                    {chip.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {standardProposals.length > 0 ? (
            <ChatStandardProposalGroup
              proposals={standardProposals}
              workspaceId={workspaceId}
            />
          ) : null}
          {actions.length > 0 ? <WslhActionBatchGroup actions={actions} /> : null}
          {connectorActions.length > 0 ? (
            <ConnectorActionBatchGroup
              actions={connectorActions}
              onOpenConnectors={onOpenConnectors}
            />
          ) : null}
        </View>
      ) : null}

      {/* Calm 3-Primary + Overflow Action Strip on Completed AI Replies */}
      {!isPending && msg.status === 'completed' && (cleanAnswerMarkdown || msg.content) ? (
        <View style={styles.msgFooterBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="复制回复正文"
            hitSlop={8}
            onPress={() => {
              void copyTextToClipboard(cleanAnswerMarkdown || msg.content).then((ok) => {
                if (ok) {
                  triggerSuccessHaptic();
                  onToast('已复制正文，可直接粘贴至微信', 'success');
                }
              });
            }}
            style={({ pressed }) => [
              styles.msgFooterBtn,
              {
                backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                borderRadius: radii.pill,
              },
            ]}>
            <SymbolIcon name="doc.on.doc" size={13} color={colors.textMuted} />
            <Text style={[typography.caption2, { color: colors.textMuted }]}>复制</Text>
          </Pressable>

          {generatedFiles.length === 0 &&
          !hasPendingTurn &&
          (cleanAnswerMarkdown || msg.content).length >= 240 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="将此回复直接排版成印刷版 PDF"
              hitSlop={6}
              onPress={() => {
                triggerLightHaptic();
                onQuickConvert(
                  '请直接把上一条内容整理并排版为一份干净的 A4 黑白印刷版 PDF (.pdf) 成品卡片，不要重复粘贴全文。',
                );
              }}
              style={({ pressed }) => [
                styles.msgFooterPillBtn,
                {
                  backgroundColor: pressed ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.pill,
                },
              ]}>
              <SymbolIcon name="doc.richtext" size={12} color={colors.accent} />
              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                排版 PDF
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="存为教学记忆"
            disabled={isSavingMemory}
            hitSlop={8}
            onPress={() => onSaveMemory(msg.message_id, cleanAnswerMarkdown || msg.content)}
            style={styles.msgFooterBtn}>
            <SymbolIcon
              name="bookmark"
              size={13}
              color={isSavingMemory ? colors.accent : colors.textMuted}
            />
            <Text
              style={[
                typography.caption2,
                { color: isSavingMemory ? colors.accent : colors.textMuted },
              ]}>
              {isSavingMemory ? '保存中' : '存记忆'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSpeaking ? '停止朗读' : '朗读回复'}
            hitSlop={8}
            onPress={() => onSpeak(msg.message_id, cleanAnswerMarkdown || msg.content)}
            style={styles.msgFooterBtn}>
            <SymbolIcon
              name={isSpeaking ? 'stop.circle.fill' : 'speaker.wave.2'}
              size={13}
              color={isSpeaking ? colors.accent : colors.textMuted}
            />
            <Text
              style={[
                typography.caption2,
                { color: isSpeaking ? colors.accent : colors.textMuted },
              ]}>
              {isSpeaking ? '停止' : '朗读'}
            </Text>
          </Pressable>

          {moreActionsOpen ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重新生成此回复"
                hitSlop={8}
                onPress={() => onRetry(msg.message_id)}
                style={styles.msgFooterBtn}>
                <SymbolIcon name="arrow.clockwise" size={13} color={colors.textMuted} />
                <Text style={[typography.caption2, { color: colors.textMuted }]}>重刷</Text>
              </Pressable>

              {activeSessionId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="从此处分叉新会话"
                  disabled={isForking}
                  hitSlop={8}
                  onPress={() => onFork(msg.message_id)}
                  style={styles.msgFooterBtn}>
                  <SymbolIcon
                    name="arrow.branch"
                    size={13}
                    color={isForking ? colors.accent : colors.textMuted}
                  />
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>分叉</Text>
                </Pressable>
              ) : null}

              {effectiveThinking ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="重播思考过程"
                  hitSlop={8}
                  onPress={() => {
                    triggerLightHaptic();
                    onReplayThinking(msg.message_id);
                  }}
                  style={styles.msgFooterBtn}>
                  <SymbolIcon name="clock.arrow.circlepath" size={13} color={colors.textMuted} />
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>思考</Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="分享回复"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  void Share.share({ message: cleanAnswerMarkdown || msg.content });
                }}
                style={styles.msgFooterBtn}>
                <SymbolIcon name="square.and.arrow.up" size={13} color={colors.textMuted} />
                <Text style={[typography.caption2, { color: colors.textMuted }]}>分享</Text>
              </Pressable>
            </>
          ) : null}

          <View style={{ flex: 1 }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={moreActionsOpen ? '收起更多操作' : '展开更多操作'}
            hitSlop={8}
            onPress={() => {
              triggerLightHaptic();
              configureSpringLayout(reducedMotion, 220);
              setMoreActionsOpen((v) => !v);
            }}
            style={styles.msgFooterBtn}>
            <SymbolIcon
              name={moreActionsOpen ? 'chevron.left' : 'ellipsis'}
              size={13}
              color={colors.textDim}
            />
          </Pressable>
        </View>
      ) : null}

      {/* 1-Tap Document Export + Contextual Follow-Up Strip (single calm horizontal row on latest reply) */}
      {!isPending &&
      !hasPendingTurn &&
      msg.status === 'completed' &&
      generatedFiles.length === 0 &&
      ((isLatestMessage && ((cleanAnswerMarkdown || msg.content).length >= 180 || contextualFollowUps.length > 0)) ||
        (!isLatestMessage && (cleanAnswerMarkdown || msg.content).length >= 420)) ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.convertChipScroll}>
          {(() => {
            const rawLen = (cleanAnswerMarkdown || msg.content).length;
            const excerpt = (cleanAnswerMarkdown || msg.content)
              .replace(/[#*`>\n]+/gu, ' ')
              .trim()
              .slice(0, 26);
            const targetRef = isLatestMessage
              ? '你上一条回复'
              : `前面关于「${excerpt}」的回复内容`;
            const exportItems =
              (isLatestMessage && rawLen >= 180) || (!isLatestMessage && rawLen >= 420)
                ? [
                    {
                      id: 'to-pdf',
                      label: '转为印刷 PDF',
                      icon: 'doc.richtext' as const,
                      prompt: `请把${targetRef}直接排版生成一份适合 A4 打印的印刷版 PDF (.pdf) 成品文件发给我，正文只保留 2 句简洁摘要。`,
                    },
                    {
                      id: 'to-word',
                      label: '转为 Word',
                      icon: 'doc.text' as const,
                      prompt: `请把${targetRef}直接排版生成一份可编辑的 Word (.docx) 成品文档发给我，正文只保留 2 句简洁摘要。`,
                    },
                    ...(isLatestMessage
                      ? [
                          {
                            id: 'to-ppt',
                            label: '做成 PPT',
                            icon: 'play.rectangle' as const,
                            prompt: `请把${targetRef}直接制作成一份 16:9 教学课件 PPT (.pptx) 发给我。`,
                          },
                        ]
                      : []),
                  ]
                : [];
            return [...exportItems, ...contextualFollowUps];
          })().map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                onQuickConvert(item.prompt);
              }}
              style={({ pressed }) => [
                styles.convertChip,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.pill,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}>
              <SymbolIcon name={item.icon} size={11} color={colors.accent} />
              <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {msg.status === 'queued' ? (
        <View style={styles.inlineStatus}>
          <DotMatrixLoader size={24} grid={5} />
          <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
            {runtime.desktop_online
              ? '已送达电脑端，等待开始生成…'
              : executionTarget === 'desktop'
                ? '当前选择了「电脑端」，等待电脑上线…'
                : '正在排队等待执行…'}
          </Text>
          {runtime.cloud_online ? (
            <Pressable accessibilityRole="button" onPress={() => onRetry(msg.message_id)}>
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                立即云端执行
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : msg.status === 'cancelled' ? (
        <Text style={[typography.footnote, { color: colors.textDim }]}>已中断本次生成。</Text>
      ) : msg.status === 'error' ? (
        <View style={{ gap: 8 }}>
          <Text style={[typography.footnote, { color: colors.danger }]}>
            {msg.error_message || '执行遇到问题，请重试。'}
          </Text>
          <View style={styles.errorActions}>
            <Pressable accessibilityRole="button" onPress={() => onRetry(msg.message_id)}>
              <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
                重新生成
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onOpenModelConfig}>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>检查模型配置</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  userColumn: {
    maxWidth: '88%',
    alignItems: 'flex-end',
    gap: 6,
  },
  userAttachmentStack: {
    width: '100%',
    gap: 6,
  },
  userAttCard: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    minWidth: 210,
  },
  userAttHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  userAttBadge: {
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  userAttBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  userAttPreviewWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  userAttPreviewScroll: {
    maxHeight: 200,
  },
  userBubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  assistantEditorial: {
    paddingVertical: 4,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  assistantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  msgFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
    paddingTop: 4,
  },
  msgFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  msgFooterPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  convertChipScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 2,
    paddingRight: 8,
  },
  docTweakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingTop: 2,
    paddingRight: 6,
  },
  docTweakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  convertChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  qbRefStrip: {
    gap: 5,
    marginTop: 2,
  },
  qbRefPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
