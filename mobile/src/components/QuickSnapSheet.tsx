// 「一拍即办」 Multimodal Teaching Snapper (M44)
// Turn real-world classroom paper/whiteboard photos into structured digital teaching assets in 1 tap:
//   1. 拍通知 / 监考表 / 校历 -> Smart calendar import & reminder extraction
//   2. 拍黑板板书 / 纸质讲义 -> Save to Materials (offline-safe Outbox!) + bind lesson + AI Markdown/LaTeX cleanup
//   3. 拍作业 / 错题 / 试卷 -> Link student + AI error diagnosis + 1-tap variant worksheet (Word/PDF)
//   4. 拍花名册 / 纸质成绩单 -> Structured roster or score table extraction

import { type SFSymbol } from 'expo-symbols';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  mutateMaterialScheduleLinkApi,
  type MobileStudent,
  type MobileTimetableItem,
} from '@/api';
import { useUploadMaterialMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatPeriodLabel, formatWeekdayLabel, getTodayIso } from '@/utils/date';

export type QuickSnapScene = 'board' | 'homework' | 'notice' | 'roster';

interface SceneSpec {
  id: QuickSnapScene;
  title: string;
  subtitle: string;
  icon: SFSymbol;
  placeholder: string;
  actionLabel: string;
}

const SNAP_SCENES: readonly SceneSpec[] = [
  {
    id: 'board',
    title: '拍黑板板书 / 讲义',
    subtitle: '存材料库并绑定课节 · 转清晰 Markdown / LaTeX 公式',
    icon: 'rectangle.on.rectangle.angled',
    placeholder: '可选备注（如：正方体展开图 11 种板书）',
    actionLabel: '存入材料库并 AI 整理板书',
  },
  {
    id: 'homework',
    title: '拍作业 / 错题 / 小测',
    subtitle: '定位错因 · 关联学生档案 · 一键出变式巩固卷',
    icon: 'doc.text.magnifyingglass',
    placeholder: '可选补充（如：帮我出 3 道同型变式 Word 练习）',
    actionLabel: 'AI 诊断错题并生成变式卷',
  },
  {
    id: 'notice',
    title: '拍通知 / 监考表 / 校历',
    subtitle: '自动提取日期截止点、监考与交付清单写入日程',
    icon: 'calendar.badge.plus',
    placeholder: '可选备注（如：期中监考表，提前 1 天提醒）',
    actionLabel: 'AI 解读通知并写入日程提醒',
  },
  {
    id: 'roster',
    title: '拍纸质花名册 / 成绩单',
    subtitle: 'OCR 结构化提取名单或成绩分布，直接汇总分析',
    icon: 'list.bullet.rectangle',
    placeholder: '可选备注（如：703 班单元小测手写登分表）',
    actionLabel: 'AI 提取结构化名单/成绩分析',
  },
];

export interface QuickSnapSheetProps {
  visible: boolean;
  onClose: () => void;
  initialScene?: QuickSnapScene;
  todayTimetable?: MobileTimetableItem[];
  students?: MobileStudent[];
  onOpenCalendarImport?: (photoUri: string, fileName: string) => void;
}

export function QuickSnapSheet({
  visible,
  onClose,
  initialScene = 'board',
  todayTimetable = [],
  students = [],
  onOpenCalendarImport,
}: QuickSnapSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const router = useRouter();
  const uploadMutation = useUploadMaterialMutation();

  const [scene, setScene] = useState<QuickSnapScene>(initialScene);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string>('snap.jpg');
  const [note, setNote] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(
    todayTimetable[0]?.id ?? null,
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeSpec = SNAP_SCENES.find((s) => s.id === scene) ?? SNAP_SCENES[0];

  const resetAndClose = () => {
    setPhotoUri(null);
    setNote('');
    onClose();
  };

  const handleCapture = async (useCamera: boolean) => {
    triggerLightHaptic();
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showToast('请在系统设置中允许 EduPi 使用相机', 'warning');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.82,
        });
        if (!res.canceled && res.assets[0]?.uri) {
          const asset = res.assets[0];
          setPhotoUri(asset.uri);
          setPhotoName(asset.fileName || `edupi-snap-${Date.now()}.jpg`);
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showToast('请在系统设置中允许访问照片库', 'warning');
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.82,
          allowsMultipleSelection: false,
        });
        if (!res.canceled && res.assets[0]?.uri) {
          const asset = res.assets[0];
          setPhotoUri(asset.uri);
          setPhotoName(asset.fileName || `edupi-photo-${Date.now()}.jpg`);
        }
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '无法打开相机或相册', 'error');
    }
  };

  const handleExecute = async () => {
    if (!photoUri) {
      showToast('请先拍一张照片或从相册选取', 'warning');
      return;
    }
    if (scene === 'notice' && onOpenCalendarImport) {
      const uri = photoUri;
      const name = photoName;
      resetAndClose();
      onOpenCalendarImport(uri, name);
      return;
    }

    setSubmitting(true);
    try {
      const selectedSlot = todayTimetable.find((s) => s.id === selectedSlotId) ?? null;
      const selectedStudent = students.find((s) => s.student_id === selectedStudentId) ?? null;

      // For board/handout snaps, also save directly into Materials library (with offline Outbox fallback!)
      if (scene === 'board' && workspaceId) {
        const title =
          note.trim() ||
          `${selectedSlot?.subject || '课堂'}板书 · ${getTodayIso()}`;
        const uploaded = await uploadMutation.mutateAsync({
          title,
          fileName: photoName,
          contentType: 'image/jpeg',
          fileUri: photoUri,
          kind: 'board_photo',
          subject: selectedSlot?.subject ?? null,
        });
        const matId =
          (uploaded as { material?: { id?: string } } | undefined)?.material?.id || null;
        if (matId && selectedSlot) {
          await mutateMaterialScheduleLinkApi(workspaceId, {
            op: 'bind',
            materialId: matId,
            targetKind: 'timetable',
            targetId: selectedSlot.id,
            targetLabel: `${formatWeekdayLabel(selectedSlot.day_of_week)} ${formatPeriodLabel(selectedSlot.period)} ${selectedSlot.subject || ''}`.trim(),
            className: selectedSlot.class_name || null,
            subject: selectedSlot.subject || null,
            note: title,
          }).catch(() => {});
        }
        const wasQueuedOffline = Boolean((uploaded as { offlineQueued?: boolean } | undefined)?.offlineQueued);
        if (wasQueuedOffline) {
          triggerSuccessHaptic();
          showToast('当前弱网：板书原图已存入离线队列，联网自动上传材料库', 'info');
          resetAndClose();
          return;
        }
      }

      const promptByScene: Record<QuickSnapScene, string> = {
        board: `请识别这张课堂板书/讲义照片，帮我整理成结构清晰的 Markdown 笔记（数学公式用标准 LaTeX），列出核心知识点与容易讲漏的前提条件。${selectedSlot ? `关联课节：${selectedSlot.class_name || ''} ${selectedSlot.subject || ''}。` : ''}${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        homework: `请深度分析这张作业/错题/试卷照片：1) 准确提取原题与学生作答；2) 指出核心错因与知识漏洞；3) 给出温和清晰的讲评思路；4) 顺手帮我出 3 道同类型变式巩固题（附参考答案），如我需要可直接转 Word/PDF。${selectedStudent ? `关联学生：${selectedStudent.name}（${selectedStudent.class_name || ''}），同时起草一条课堂观察记录供我确认。` : ''}${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        notice: `请解读这张学校通知/监考表/校历照片，提取全部日期、时间、地点、责任事项和提前准备交付物，列出清晰清单并询问我一键写入校历和日程提醒。${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        roster: `请 OCR 准确提取这张纸质花名册或成绩单中的全部姓名与数据，用 Markdown 表格列出；如含分数请顺手算均分、分档率与需重点关注学生。${note.trim() ? `补充说明：${note.trim()}` : ''}`,
      };

      const targetUri = photoUri;
      const targetName = photoName;
      triggerSuccessHaptic();
      resetAndClose();
      router.push({
        pathname: '/chat',
        params: {
          sharedUri: targetUri,
          sharedName: targetName,
          sharedMime: 'image/jpeg',
          prompt: promptByScene[scene],
        },
      } as unknown as Href);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '处理照片失败，请重试', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet visible={visible} title="一拍即办 · 教学现场捕手" onClose={resetAndClose}>
      <View style={{ gap: spacing.md }}>
        {/* 4 Scene Selector Grid */}
        <View style={styles.sceneGrid}>
          {SNAP_SCENES.map((item) => {
            const active = scene === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setScene(item.id);
                }}
                style={[
                  styles.sceneCard,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accent : colors.separator,
                    borderRadius: radii.md,
                  },
                ]}>
                <SymbolIcon
                  name={item.icon}
                  size={16}
                  color={active ? colors.accent : colors.textMuted}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    typography.footnote,
                    { color: active ? colors.accent : colors.text, fontWeight: '700' },
                  ]}>
                  {item.title}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[typography.caption2, { color: colors.textMuted, lineHeight: 15 }]}>
                  {item.subtitle}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Camera / Photo Preview Zone */}
        {photoUri ? (
          <Card variant="soft" padding="sm">
            <View style={{ gap: spacing.sm }}>
              <Image
                source={{ uri: photoUri }}
                style={[styles.previewImg, { borderRadius: radii.md }]}
                contentFit="cover"
              />
              <View style={styles.photoActionRow}>
                <Pill label={photoName} tone="neutral" />
                <View style={{ flex: 1 }} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCapture(true)}
                  style={[styles.reSnapBtn, { borderColor: colors.border, borderRadius: radii.pill }]}>
                  <SymbolIcon name="camera" size={12} color={colors.text} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    重拍
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCapture(false)}
                  style={[styles.reSnapBtn, { borderColor: colors.border, borderRadius: radii.pill }]}>
                  <SymbolIcon name="photo" size={12} color={colors.text} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    换图
                  </Text>
                </Pressable>
              </View>
            </View>
          </Card>
        ) : (
          <View style={styles.captureRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleCapture(true)}
              style={[
                styles.captureTile,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accent,
                  borderRadius: radii.lg,
                },
              ]}>
              <SymbolIcon name="camera.fill" size={24} color={colors.accent} />
              <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700' }]}>
                立即拍照
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                对准板书/错题/通知直拍
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleCapture(false)}
              style={[
                styles.captureTile,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.lg,
                },
              ]}>
              <SymbolIcon name="photo.on.rectangle" size={24} color={colors.text} />
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                从相册选图
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                导入刚才拍好的照片
              </Text>
            </Pressable>
          </View>
        )}

        {/* Contextual Lesson Slot Picker for Board/Handout */}
        {scene === 'board' && todayTimetable.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              自动绑定今日课节（可选）
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {todayTimetable.map((slot) => {
                const active = selectedSlotId === slot.id;
                return (
                  <Pressable
                    key={slot.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setSelectedSlotId(active ? null : slot.id);
                    }}
                    style={[
                      styles.ctxPill,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.separator,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.accent : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {formatPeriodLabel(slot.period)} · {slot.subject || '课程'}
                      {slot.class_name ? ` (${slot.class_name})` : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Contextual Student Picker for Homework / Wrong-Answer Snap */}
        {scene === 'homework' && students.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              关联学生档案（可选）
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {students.slice(0, 18).map((st) => {
                const active = selectedStudentId === st.student_id;
                return (
                  <Pressable
                    key={st.student_id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setSelectedStudentId(active ? null : st.student_id);
                    }}
                    style={[
                      styles.ctxPill,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.separator,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.accent : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {st.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Optional 1-line Teacher Note */}
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder={activeSpec.placeholder}
          placeholderTextColor={colors.textDim}
          style={[
            typography.body,
            styles.noteInput,
            {
              color: colors.text,
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}
        />

        <Button
          title={submitting ? '正在处理…' : activeSpec.actionLabel}
          icon="sparkles"
          loading={submitting}
          disabled={!photoUri || submitting}
          onPress={() => void handleExecute()}
          fullWidth
          size="lg"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sceneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sceneCard: {
    width: '48.5%',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    padding: 11,
    gap: 4,
  },
  captureRow: {
    flexDirection: 'row',
    gap: 10,
  },
  captureTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    paddingHorizontal: 10,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  previewImg: {
    width: '100%',
    height: 170,
  },
  photoActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reSnapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ctxPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noteInput: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
