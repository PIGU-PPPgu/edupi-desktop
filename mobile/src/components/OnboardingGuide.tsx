// Non-blocking Apple-style 3-step Beginner Onboarding Modal + Auto-Checking Home GettingStartedCard
// Strictly follows EduPi UI contract: progressive reveal, one primary action per step, zero forced gates!
import { type SFSymbol } from 'expo-symbols';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@/theme';
import {
  Button,
  Card,
  DissolveOrb,
  Pill,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';
import { KEY_PROVIDER_HINTS, STARTER_PROMPTS } from '@/utils/onboarding';

export interface OnboardingProgressSnapshot {
  isOwner: boolean;
  hasAiReady: boolean;
  hasSchedule: boolean;
  hasStudents: boolean;
  hasChat: boolean;
  voiceTrialRemaining: number;
}

export interface OnboardingWelcomeModalProps {
  visible: boolean;
  progress: OnboardingProgressSnapshot;
  onClose: () => void;
  onOpenAiConfig: () => void;
  onOpenSchedule: () => void;
  onOpenClasses: () => void;
  onOpenChatWithPrompt: (prompt?: string) => void;
}

export function OnboardingWelcomeModal({
  visible,
  progress,
  onClose,
  onOpenAiConfig,
  onOpenSchedule,
  onOpenClasses,
  onOpenChatWithPrompt,
}: OnboardingWelcomeModalProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [showKeyGuide, setShowKeyGuide] = useState(false);

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible && !prevVisible) {
    setPrevVisible(true);
    setStep(0);
    setShowKeyGuide(false);
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const handleSkipAll = () => {
    triggerLightHaptic();
    onClose();
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleSkipAll}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.xl,
            },
          ]}>
          {/* Top progress dots + always-available Skip */}
          <View style={styles.topRow}>
            <View style={styles.dotsRow}>
              {[0, 1, 2].map((idx) => (
                <View
                  key={idx}
                  style={[
                    styles.stepDot,
                    {
                      width: step === idx ? 20 : 7,
                      backgroundColor: step === idx ? colors.accent : colors.borderStrong,
                    },
                  ]}
                />
              ))}
            </View>
            <Pressable onPress={handleSkipAll} hitSlop={12}>
              <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '600' }]}>
                先自己逛逛
              </Text>
            </Pressable>
          </View>

          <ScrollView
            style={{ maxHeight: 430 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: spacing.xs }}>
            {step === 0 ? (
              <View style={{ alignItems: 'center', gap: spacing.sm }}>
                <DissolveOrb variant="pi" state="idle" size={118} dots={96} />
                <Pill label="欢迎加入 EduPi 内测" tone="accent" size="sm" />
                <Text
                  style={[
                    typography.title2,
                    { color: colors.text, textAlign: 'center', marginTop: 2 },
                  ]}>
                  你好，我是你的随身助教小派
                </Text>
                <Text
                  style={[
                    typography.footnote,
                    { color: colors.textMuted, textAlign: 'center', lineHeight: 20, maxWidth: 300 },
                  ]}>
                  记课表、管班级、分析学情、备课出文档，动动嘴就能帮你干活。花 30 秒了解一下，随时可跳过。
                </Text>

                <View style={{ width: '100%', gap: 8, marginTop: spacing.xs }}>
                  {(
                    [
                      {
                        icon: 'key.fill' as SFSymbol,
                        title: '1. 填好自己的 AI 密钥（可先跳过）',
                        desc: '服务端 AES-256 加密存储，用多少算多少，安全隔离。',
                      },
                      {
                        icon: 'calendar.badge.clock' as SFSymbol,
                        title: '2. 拍张课表或导入名单',
                        desc: '小派就能知道你今天上什么课、带哪些学生。',
                      },
                      {
                        icon: 'waveform' as SFSymbol,
                        title: '3. 直接发消息或打电话给小派',
                        desc: '备课出 Word/PPT、记学生观察、拟家长通知一句话搞定。',
                      },
                    ] as const
                  ).map((item) => (
                    <View
                      key={item.title}
                      style={[
                        styles.featureRow,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <View
                        style={[
                          styles.iconBadge,
                          { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                        ]}>
                        <SymbolIcon name={item.icon} size={15} color={colors.accent} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          {item.title}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2 }]}>
                          {item.desc}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {step === 1 ? (
              <View style={{ gap: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={[
                      styles.iconBadgeLg,
                      { backgroundColor: colors.accentSoft, borderRadius: radii.md },
                    ]}>
                    <SymbolIcon name="lock.shield.fill" size={20} color={colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.headline, { color: colors.text }]}>
                      在哪里填 AI 密钥（不强制）
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2 }]}>
                      {progress.isOwner
                        ? '您是主账号，已默认开启全量能力，可随时切换自定义模型。'
                        : progress.hasAiReady
                          ? '您已配好自己的 AI 密钥，随时可开始和小派对话。'
                          : '进入「积累 → 云端 AI 模型与密钥」即可填写；现在也可先跳过逛逛界面。'}
                    </Text>
                  </View>
                </View>

                <Card variant="soft" padding="md">
                  <Text style={[typography.caption1, { color: colors.text, lineHeight: 19 }]}>
                    • <Text style={{ fontWeight: '600' }}>文字对话 / 备课出文档</Text>：填入您自己的 DeepSeek、通义或 OpenAI Key 即可使用（AES-256 加密落库，管理员也看不到明文）。{'\n'}
                    • <Text style={{ fontWeight: '600' }}>实时语音通话</Text>：
                    {progress.isOwner
                      ? '您的主账号不限次数。'
                      : `内测赠送 ${progress.voiceTrialRemaining} 次免费语音体验；填上自己的通义或 OpenAI 语音 Key 后不限次。`}
                  </Text>
                </Card>

                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setShowKeyGuide((v) => !v);
                  }}
                  style={[
                    styles.collapseToggle,
                    { borderColor: colors.border, borderRadius: radii.md },
                  ]}>
                  <SymbolIcon name="questionmark.circle" size={16} color={colors.accent} />
                  <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600', flex: 1 }]}>
                    不知道去哪申请 API Key？点这里看 10 秒攻略
                  </Text>
                  <SymbolIcon
                    name={showKeyGuide ? 'chevron.up' : 'chevron.down'}
                    size={13}
                    color={colors.textDim}
                  />
                </Pressable>

                {showKeyGuide ? (
                  <View style={{ gap: 8 }}>
                    {KEY_PROVIDER_HINTS.map((p) => (
                      <View
                        key={p.id}
                        style={[
                          styles.hintCard,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                            {p.name}
                          </Text>
                          <Pill label={p.badge} tone="neutral" size="sm" />
                        </View>
                        <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4, lineHeight: 18 }]}>
                          {p.steps}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {!progress.hasAiReady ? (
                  <Button
                    title="现在去填 API Key"
                    onPress={() => {
                      triggerLightHaptic();
                      onClose();
                      onOpenAiConfig();
                    }}
                    fullWidth
                  />
                ) : (
                  <Pill label="AI 模型已就绪，直接进入下一步" tone="success" size="sm" />
                )}
              </View>
            ) : null}

            {step === 2 ? (
              <View style={{ gap: spacing.sm }}>
                <Text style={[typography.headline, { color: colors.text }]}>
                  选一件最想试的事，立刻上手
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  所有入口都能在底部 Tab 随时找到，首页也会为您保留一份可随时隐藏的小清单。
                </Text>

                <View style={{ gap: 8 }}>
                  <Pressable
                    onPress={() => {
                      triggerLightHaptic();
                      onClose();
                      onOpenSchedule();
                    }}
                    style={[
                      styles.actionTile,
                      { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
                    ]}>
                    <View style={[styles.iconBadge, { backgroundColor: colors.accentSoft, borderRadius: radii.sm }]}>
                      <SymbolIcon name="calendar" size={16} color={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                        拍照/导入课表与校历
                      </Text>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        首页就会显示「正在上课」与下节课倒计时
                      </Text>
                    </View>
                    <SymbolIcon name="chevron.right" size={13} color={colors.textDim} />
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      triggerLightHaptic();
                      onClose();
                      onOpenClasses();
                    }}
                    style={[
                      styles.actionTile,
                      { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
                    ]}>
                    <View style={[styles.iconBadge, { backgroundColor: colors.accentSoft, borderRadius: radii.sm }]}>
                      <SymbolIcon name="person.3.fill" size={16} color={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                        导入班级名册 / 绑定智学网
                      </Text>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        解锁座位表、值日周历、双源成绩分析与观察档案
                      </Text>
                    </View>
                    <SymbolIcon name="chevron.right" size={13} color={colors.textDim} />
                  </Pressable>

                  <View style={{ marginTop: 2, gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      或者直接点一句试试问小派：
                    </Text>
                    {STARTER_PROMPTS.map((sp) => (
                      <Pressable
                        key={sp.id}
                        onPress={() => {
                          triggerSuccessHaptic();
                          onClose();
                          onOpenChatWithPrompt(sp.prompt);
                        }}
                        style={[
                          styles.promptChip,
                          {
                            backgroundColor: colors.accentSoft,
                            borderColor: colors.accentBorder,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <SymbolIcon name="sparkles" size={13} color={colors.accent} />
                        <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600', flex: 1 }]}>
                          {sp.label}
                        </Text>
                        <SymbolIcon name="arrow.up.right" size={12} color={colors.accent} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              </View>
            ) : null}
          </ScrollView>

          {/* Bottom step controls */}
          <View style={styles.footerRow}>
            {step > 0 ? (
              <Button
                title="上一步"
                variant="secondary"
                onPress={() => {
                  triggerLightHaptic();
                  setStep((s) => (s === 2 ? 1 : 0));
                }}
                style={{ flex: 0.9 }}
              />
            ) : null}
            {step === 0 ? (
              <Button
                title="开始 30 秒上手"
                onPress={() => {
                  triggerLightHaptic();
                  setStep(1);
                }}
                style={{ flex: 1 }}
              />
            ) : step === 1 ? (
              <Button
                title={progress.hasAiReady ? '下一步' : '稍后再填，看怎么用'}
                variant={progress.hasAiReady ? 'primary' : 'secondary'}
                onPress={() => {
                  triggerLightHaptic();
                  setStep(2);
                }}
                style={{ flex: 1.4 }}
              />
            ) : (
              <Button
                title="进入 EduPi"
                onPress={() => {
                  triggerSuccessHaptic();
                  onClose();
                }}
                style={{ flex: 1.4 }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export interface GettingStartedCardProps {
  progress: OnboardingProgressSnapshot;
  onDismiss: () => void;
  onOpenTutorial: () => void;
  onOpenAiConfig: () => void;
  onOpenSchedule: () => void;
  onOpenClasses: () => void;
  onOpenChat: () => void;
}

export function GettingStartedCard({
  progress,
  onDismiss,
  onOpenTutorial,
  onOpenAiConfig,
  onOpenSchedule,
  onOpenClasses,
  onOpenChat,
}: GettingStartedCardProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const [collapsed, setCollapsed] = useState(false);

  const items: {
    key: string;
    done: boolean;
    title: string;
    subtitle: string;
    onPress: () => void;
  }[] = [
    {
      key: 'ai',
      done: progress.isOwner || progress.hasAiReady,
      title: '填入你的 AI 模型密钥',
      subtitle: progress.isOwner
        ? '主账号已就绪'
        : progress.hasAiReady
          ? '已加密保存'
          : '去填 DeepSeek / 通义 / OpenAI Key（不强制）',
      onPress: onOpenAiConfig,
    },
    {
      key: 'schedule',
      done: progress.hasSchedule,
      title: '导入课表或校历',
      subtitle: progress.hasSchedule ? '已导入，首页将按节次提醒' : '拍照或手录课表，解锁正在上课提醒',
      onPress: onOpenSchedule,
    },
    {
      key: 'students',
      done: progress.hasStudents,
      title: '导入班级学生或关联学情',
      subtitle: progress.hasStudents ? '已建立学生名单' : '支持批量粘贴名册或连智学网/万事留痕',
      onPress: onOpenClasses,
    },
    {
      key: 'chat',
      done: progress.hasChat,
      title: '和小派完成第一次对话',
      subtitle: progress.hasChat ? '已体验 AI 助手' : '试试让小派备课、出题或记学生观察',
      onPress: onOpenChat,
    },
  ];

  const doneCount = items.filter((it) => it.done).length;
  if (doneCount >= items.length) return null;

  return (
    <Card variant="surface" padding="md" style={{ borderColor: colors.accentBorder }}>
      <View style={styles.checklistHeader}>
        <Pressable
          onPress={() => {
            triggerLightHaptic();
            setCollapsed((c) => !c);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Pill label={`新手上手 ${doneCount}/${items.length}`} tone="accent" size="sm" />
          <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
            {collapsed ? '点击展开引导清单' : '按需完成，随时可跳过'}
          </Text>
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable onPress={onOpenTutorial} hitSlop={8}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              看教程
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              onDismiss();
            }}
            hitSlop={8}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>隐藏</Text>
          </Pressable>
        </View>
      </View>

      {/* Subtle progress bar */}
      <View
        style={[
          styles.progressTrack,
          { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill, marginTop: spacing.xs },
        ]}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${Math.max(10, Math.round((doneCount / items.length) * 100))}%`,
              backgroundColor: colors.accent,
              borderRadius: radii.pill,
            },
          ]}
        />
      </View>

      {!collapsed ? (
        <View style={{ gap: 6, marginTop: spacing.sm }}>
          {items.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => {
                triggerLightHaptic();
                item.onPress();
              }}
              style={({ pressed }) => [
                styles.checkRow,
                {
                  backgroundColor: item.done ? 'transparent' : colors.surfaceSoft,
                  borderRadius: radii.md,
                  opacity: pressed ? 0.78 : item.done ? 0.62 : 1,
                },
              ]}>
              <SymbolIcon
                name={item.done ? 'checkmark.circle.fill' : 'circle'}
                size={18}
                color={item.done ? colors.success : colors.accent}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    typography.footnote,
                    {
                      color: colors.text,
                      fontWeight: item.done ? '500' : '600',
                      textDecorationLine: item.done ? 'line-through' : 'none',
                    },
                  ]}>
                  {item.title}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 1 }]}>
                  {item.subtitle}
                </Text>
              </View>
              {!item.done ? (
                <SymbolIcon name="chevron.right" size={12} color={colors.textDim} />
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    padding: 20,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepDot: {
    height: 7,
    borderRadius: 4,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 11,
  },
  iconBadge: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  iconBadgeLg: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapseToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  hintCard: {
    padding: 11,
    borderWidth: 1,
  },
  actionTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderWidth: 1,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  checklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressTrack: {
    height: 4,
    width: '100%',
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
});
