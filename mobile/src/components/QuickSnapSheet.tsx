// 「一键上传」 Multimodal Teaching Uploader & Snapper (M44 -> M59)
// Supports Camera, Photo Library, AND Multi-Format Files (Word/Excel/CSV/PDF/PPT/TXT):
//   1. 板书 / 讲义 / 课件 -> Save to Materials (offline-safe Outbox!) + bind lesson + AI cleanup
//   2. 作业 / 错题 / 试卷 -> Link student + AI error diagnosis + 1-tap variant worksheet
//   3. 通知 / 监考表 / 校历 -> Smart calendar import & reminder extraction
//   4. 花名册 / 成绩单 -> Structured roster or score table extraction
//   5. 课堂评价标准 / 观察量表 -> Auto-extract multi-level rubric into School Skill & Classroom Live

import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { type SFSymbol } from 'expo-symbols';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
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
  type GradePhotoToGraphResponse,
  type MobileStudent,
  type MobileTimetableItem,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import {
  useGradePhotoToGraphMutation,
  useUploadMaterialMutation,
} from '@/state/queries';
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
import { buildHomeworkVariantPdfPrompt } from '@/utils/studentDossierHelpers';

export type QuickSnapScene = 'board' | 'homework' | 'notice' | 'roster' | 'standard';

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
    title: '板书 / 讲义 / 课件',
    subtitle: '存材料库并绑定课节 · 转清晰笔记或课件梳理',
    icon: 'rectangle.on.rectangle.angled',
    placeholder: '可选备注（如：正方体展开图板书 / 本节教案）',
    actionLabel: '存入材料库并交给小派处理',
  },
  {
    id: 'homework',
    title: '作业 / 错题 / 试卷',
    subtitle: '定位错因 · 关联学生档案 · 一键出变式巩固卷',
    icon: 'doc.text.magnifyingglass',
    placeholder: '可选补充（如：帮我出 3 道同型变式 Word 练习）',
    actionLabel: 'AI 诊断错题并生成变式卷',
  },
  {
    id: 'notice',
    title: '通知 / 监考表 / 校历',
    subtitle: '自动提取日期截止点、监考与交付清单写入日程',
    icon: 'calendar.badge.plus',
    placeholder: '可选备注（如：期中监考表，提前 1 天提醒）',
    actionLabel: 'AI 解读通知并写入日程提醒',
  },
  {
    id: 'roster',
    title: '花名册 / 成绩表',
    subtitle: '支持拍照或 Excel/CSV，直接汇总分析与分档',
    icon: 'list.bullet.rectangle',
    placeholder: '可选备注（如：703 班单元小测成绩分析）',
    actionLabel: 'AI 提取结构化名单/成绩分析',
  },
  {
    id: 'standard',
    title: '课堂评价标准 / 观察量表',
    subtitle: '拍照或上传 Word/Excel/CSV/PDF，一键沉淀为本校 Skill',
    icon: 'sparkles',
    placeholder: '可选补充（如：同步用于教案评审和课堂实录打分）',
    actionLabel: 'AI 解析评价标准并生成 Skill 卡片',
  },
];

function inferUploadMime(fileName: string, rawMime?: string | null): string {
  if (rawMime && rawMime.trim() && rawMime !== 'application/octet-stream') return rawMime.trim();
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.tsv')) return 'text/plain';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

function isImageAsset(fileName: string, mime: string): boolean {
  return mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|heif)$/iu.test(fileName);
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface QuickSnapSheetProps {
  visible: boolean;
  onClose: () => void;
  initialScene?: QuickSnapScene;
  initialStudentId?: string | null;
  todayTimetable?: MobileTimetableItem[];
  students?: MobileStudent[];
  onOpenCalendarImport?: (photoUri: string, fileName: string) => void;
}

export function QuickSnapSheet({
  visible,
  onClose,
  initialScene = 'board',
  initialStudentId = null,
  todayTimetable = [],
  students = [],
  onOpenCalendarImport,
}: QuickSnapSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const router = useRouter();
  const uploadMutation = useUploadMaterialMutation();
  const gradePhotoMutation = useGradePhotoToGraphMutation();

  const [sceneOverride, setSceneOverride] = useState<QuickSnapScene | null>(null);
  const [assetUri, setAssetUri] = useState<string | null>(null);
  const [assetName, setAssetName] = useState<string>('upload.jpg');
  const [assetMime, setAssetMime] = useState<string>('image/jpeg');
  const [assetSize, setAssetSize] = useState<number | null>(null);
  const [extraImages, setExtraImages] = useState<
    { uri: string; name: string; mime: string; size: number | null }[]
  >([]);
  const [note, setNote] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(
    todayTimetable[0]?.id ?? null,
  );
  const [selectedStudentOverride, setSelectedStudentOverride] = useState<string | null | undefined>(
    undefined,
  );
  const [submitting, setSubmitting] = useState(false);
  const [gradingToGraph, setGradingToGraph] = useState(false);
  const [graphSnapResult, setGraphSnapResult] = useState<GradePhotoToGraphResponse | null>(null);
  const [studentSearch, setStudentSearch] = useState('');

  const scene = sceneOverride ?? initialScene;
  const selectedStudentId =
    selectedStudentOverride === undefined ? initialStudentId : selectedStudentOverride;

  // M129 (P6): Full-class searchable student list (no more 20-student cap!)
  const orderedStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const filtered = q
      ? students.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            String(s.class_name || '').toLowerCase().includes(q),
        )
      : students;
    if (!selectedStudentId) return filtered;
    const chosen = students.find((s) => s.student_id === selectedStudentId);
    if (!chosen) return filtered;
    return [chosen, ...filtered.filter((s) => s.student_id !== selectedStudentId)];
  }, [selectedStudentId, studentSearch, students]);

  const activeSpec = SNAP_SCENES.find((s) => s.id === scene) ?? SNAP_SCENES[0];
  const assetIsImage = assetUri ? isImageAsset(assetName, assetMime) : false;

  const resetAndClose = () => {
    setSceneOverride(null);
    setSelectedStudentOverride(undefined);
    setAssetUri(null);
    setAssetName('upload.jpg');
    setAssetMime('image/jpeg');
    setAssetSize(null);
    setExtraImages([]);
    setNote('');
    setStudentSearch('');
    setGraphSnapResult(null);
    onClose();
  };

  const handleCapture = async (useCamera: boolean, appendMode = false) => {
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
          const fname = asset.fileName || `edupi-snap-${Date.now()}.jpg`;
          const fmime = inferUploadMime(fname, asset.mimeType || 'image/jpeg');
          if (appendMode && assetUri && assetIsImage) {
            setExtraImages((prev) =>
              prev.length >= 3
                ? prev
                : [...prev, { uri: asset.uri, name: fname, mime: fmime, size: asset.fileSize ?? null }],
            );
          } else {
            setAssetUri(asset.uri);
            setAssetName(fname);
            setAssetMime(fmime);
            setAssetSize(asset.fileSize ?? null);
            setExtraImages([]);
          }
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
          allowsMultipleSelection: true,
          selectionLimit: 4,
          preferredAssetRepresentationMode:
            ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        });
        if (!res.canceled && res.assets.length > 0 && res.assets[0]?.uri) {
          const normalized = res.assets.slice(0, 4).map((asset, idx) => {
            const fname = asset.fileName || `edupi-photo-${Date.now()}-${idx + 1}.jpg`;
            return {
              uri: asset.uri,
              name: fname,
              mime: inferUploadMime(fname, asset.mimeType || 'image/jpeg'),
              size: asset.fileSize ?? null,
            };
          });
          if (appendMode && assetUri && assetIsImage) {
            setExtraImages((prev) => [...prev, ...normalized].slice(0, 3));
          } else {
            const [first, ...rest] = normalized;
            setAssetUri(first.uri);
            setAssetName(first.name);
            setAssetMime(first.mime);
            setAssetSize(first.size);
            setExtraImages(rest);
          }
        }
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '无法打开相机或相册', 'error');
    }
  };

  const handlePickFile = async () => {
    triggerLightHaptic();
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const asset = picked.assets[0];
      const fname = asset.name || `document-${Date.now()}`;
      const lower = fname.toLowerCase();
      if (lower.endsWith('.doc') || lower.endsWith('.xls')) {
        showToast('暂不支持旧版 .doc / .xls 二进制格式，请另存为 .docx / .xlsx / PDF 或截图上传', 'warning');
        return;
      }
      if (typeof asset.size === 'number' && asset.size > 10 * 1024 * 1024) {
        showToast('单个文件不能超过 10MB，请压缩后重试', 'warning');
        return;
      }
      setAssetUri(asset.uri);
      setAssetName(fname);
      setAssetMime(inferUploadMime(fname, asset.mimeType));
      setAssetSize(asset.size ?? null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '选取文件失败', 'error');
    }
  };

  const handleExecute = async () => {
    if (!assetUri) {
      showToast('请先拍照、从相册选图或选取文档文件', 'warning');
      return;
    }
    if (scene === 'notice' && assetIsImage && onOpenCalendarImport) {
      const uri = assetUri;
      const name = assetName;
      resetAndClose();
      onOpenCalendarImport(uri, name);
      return;
    }

    setSubmitting(true);
    try {
      const selectedSlot = todayTimetable.find((s) => s.id === selectedSlotId) ?? null;
      const selectedStudent = students.find((s) => s.student_id === selectedStudentId) ?? null;

      // For board/handout uploads, also save directly into Materials library (with offline Outbox fallback!)
      if (scene === 'board' && workspaceId) {
        const title =
          note.trim() ||
          (assetIsImage
            ? `${selectedSlot?.subject || '课堂'}板书 · ${getTodayIso()}`
            : assetName.replace(/\.[^.]+$/u, ''));
        const uploaded = await uploadMutation.mutateAsync({
          title,
          fileName: assetName,
          contentType: assetMime,
          fileUri: assetUri,
          kind: assetIsImage ? 'classroom_record' : 'lesson_note',
          subject: selectedSlot?.subject ?? null,
        });
        const matId =
          (uploaded as { materialId?: string; material?: { id?: string } } | undefined)?.materialId ||
          (uploaded as { material?: { id?: string } } | undefined)?.material?.id ||
          null;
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
          showToast('当前弱网：文件已存入离线队列，联网后自动上传至材料库', 'info');
          resetAndClose();
          return;
        }
      }

      const promptByScene: Record<QuickSnapScene, string> = {
        board: `请读取我上传的课堂板书/讲义/课件（${assetName}），帮我整理核心知识点、易漏前提条件与可直接使用的课堂摘要（数学公式用标准 LaTeX）。${selectedSlot ? `关联课节：${selectedSlot.class_name || ''} ${selectedSlot.subject || ''}。` : ''}${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        homework: `请深度分析这份作业/错题/试卷（${assetName}）：1) 准确提取原题与作答；2) 指出核心错因与知识漏洞；3) 给出温和清晰的讲评思路；4) 顺手帮我出 3 道同类型变式巩固题（附参考答案），如我需要可直接转 Word/PDF。${selectedStudent ? `关联学生：${selectedStudent.name}（${selectedStudent.class_name || ''}），同时起草一条课堂观察记录供我确认。` : ''}${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        notice: `请解读这份学校通知/监考表/校历（${assetName}），提取全部日期、时间、地点、责任事项和提前准备交付物，列出清晰清单并询问我一键写入校历和日程提醒。${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        roster: `请准确提取这份花名册或成绩表（${assetName}）中的全部姓名与数据，用结构化表格汇总；如含分数请顺手计算均分、分档率与需重点关注学生。${note.trim() ? `补充说明：${note.trim()}` : ''}`,
        standard: `请完整读取我上传的这份学校/集团课堂评价标准（${assetName}），逐项拆解出所有一级维度、二级细项指标与分级表现描述，并生成一键保存确认卡片，方便我将其沉淀为本校专属 Skill（同步用于审教案、生成教案与课堂实录逐项分析）。${note.trim() ? `补充说明：${note.trim()}` : ''}`,
      };

      const targetUri = assetUri;
      const targetName = assetName;
      const targetMime = assetMime;
      const extraUrisJson = extraImages.length > 0 ? JSON.stringify(extraImages.map((e) => e.uri)) : '';
      triggerSuccessHaptic();
      resetAndClose();
      router.push({
        pathname: '/chat',
        params: {
          sharedUri: targetUri,
          sharedName: targetName,
          sharedMime: targetMime,
          ...(extraUrisJson ? { extraImageUris: extraUrisJson } : {}),
          prompt: promptByScene[scene],
        },
      } as unknown as Href);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '处理上传内容失败，请重试', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGradePhotoToGraph = async () => {
    if (!assetUri || !assetIsImage) {
      showToast('请先拍摄或选择一张清晰的作业/试卷照片', 'warning');
      return;
    }
    if (
      /\.(heic|heif)$/iu.test(assetName) ||
      assetMime.toLowerCase().includes('heic') ||
      assetMime.toLowerCase().includes('heif')
    ) {
      showToast('请使用 JPEG/PNG 照片，或点「立即拍照」获取标准格式图片', 'warning');
      return;
    }
    setGradingToGraph(true);
    setGraphSnapResult(null);
    try {
      const allImages = [
        { uri: assetUri, name: assetName, mime: assetMime },
        ...extraImages,
      ];
      const selectedStudent = students.find((s) => s.student_id === selectedStudentId) ?? null;
      let latestRes: GradePhotoToGraphResponse | null = null;
      const mergedPatterns = new Set<string>();
      let totalInserted = 0;
      let totalPatterns = 0;
      for (const img of allImages) {
        if (/\.(heic|heif)$/iu.test(img.name) || img.mime.toLowerCase().includes('heic')) continue;
        const f = new ExpoFile(img.uri);
        const b64 = await f.base64();
        const res = await gradePhotoMutation.mutateAsync({
          imageBase64: b64,
          mimeType: img.mime.startsWith('image/') ? img.mime : 'image/jpeg',
          studentId: selectedStudent?.student_id ?? null,
          studentName: selectedStudent?.name ?? null,
          className: selectedStudent?.class_name ?? null,
          note: note.trim() || null,
        });
        latestRes = res;
        totalInserted += res.inserted_events || 0;
        totalPatterns += res.updated_error_patterns || 0;
        for (const p of res.diagnosis.error_patterns || []) mergedPatterns.add(p);
      }
      if (!latestRes) {
        showToast('未找到可识别的 JPEG/PNG 图片', 'warning');
        return;
      }
      const mergedRes: GradePhotoToGraphResponse = {
        ...latestRes,
        inserted_events: totalInserted,
        updated_error_patterns: totalPatterns,
        diagnosis: {
          ...latestRes.diagnosis,
          error_patterns: Array.from(mergedPatterns).slice(0, 6),
        },
      };
      setGraphSnapResult(mergedRes);
      triggerSuccessHaptic();
      const pageHint = allImages.length > 1 ? `（共 ${allImages.length} 张）` : '';
      if (mergedRes.matched_student) {
        showToast(
          `已识别「${mergedRes.diagnosis.topic}」${pageHint}并写入 ${mergedRes.matched_student.name} 的知识图谱`,
          'success',
        );
      } else {
        showToast(
          `已识别「${mergedRes.diagnosis.topic}」${pageHint}，选定关联学生后可自动写入个人图谱`,
          'info',
        );
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '拍照识错写入图谱失败，请重试', 'error');
    } finally {
      setGradingToGraph(false);
    }
  };

  const extTag = assetName.includes('.')
    ? assetName.split('.').pop()?.toUpperCase() || 'FILE'
    : 'FILE';

  return (
    <Sheet visible={visible} title="一键上传 · 拍照与多格式文档" onClose={resetAndClose}>
      <View style={{ gap: spacing.md }}>
        {/* Compact Horizontal Scene Selector Strip (Pigou Progressive Disclosure — lifts camera actions above the fold) */}
        <View style={{ gap: 6 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7 }}>
            {SNAP_SCENES.map((item) => {
              const active = scene === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    triggerLightHaptic();
                    setSceneOverride(item.id);
                  }}
                  style={[
                    styles.scenePill,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: active ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <SymbolIcon
                    name={item.icon}
                    size={13}
                    color={active ? colors.accent : colors.textMuted}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption1,
                      { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '600' },
                    ]}>
                    {item.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted, paddingHorizontal: 2 }]}>
            {activeSpec.subtitle}
          </Text>
        </View>

        {/* Camera / Photo / File Preview Zone */}
        {assetUri ? (
          <Card variant="soft" padding="sm">
            <View style={{ gap: spacing.sm }}>
              {assetIsImage ? (
                <Image
                  source={{ uri: assetUri }}
                  style={[styles.previewImg, { borderRadius: radii.md }]}
                  contentFit="cover"
                />
              ) : (
                <View
                  style={[
                    styles.docPreviewBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <View
                    style={[
                      styles.docExtBadge,
                      { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                    ]}>
                    <SymbolIcon name="doc.text.fill" size={18} color={colors.accent} />
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '800' }]}>
                      {extTag}
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={2}
                      style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                      {assetName}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      已就绪{assetSize ? ` · ${formatFileSize(assetSize)}` : ''} · 将自动提取完整内容
                    </Text>
                  </View>
                </View>
              )}
              <View style={styles.photoActionRow}>
                {assetIsImage ? <Pill label={assetName} tone="neutral" /> : null}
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
                {assetIsImage && extraImages.length < 3 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="再拍一张连续入库"
                    onPress={() => void handleCapture(true, true)}
                    style={[
                      styles.reSnapBtn,
                      {
                        borderColor: colors.accent,
                        backgroundColor: colors.accentSoft,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <SymbolIcon name="plus" size={11} color={colors.accent} />
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      再拍一张 ({1 + extraImages.length}/4)
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCapture(false)}
                  style={[styles.reSnapBtn, { borderColor: colors.border, borderRadius: radii.pill }]}>
                  <SymbolIcon name="photo" size={12} color={colors.text} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    多选图
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handlePickFile()}
                  style={[styles.reSnapBtn, { borderColor: colors.border, borderRadius: radii.pill }]}>
                  <SymbolIcon name="doc" size={12} color={colors.text} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    换文件
                  </Text>
                </Pressable>
              </View>
              {extraImages.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
                  {extraImages.map((img, idx) => (
                    <View key={`${img.uri}-${idx}`} style={styles.extraThumbWrap}>
                      <Image
                        source={{ uri: img.uri }}
                        style={[styles.extraThumb, { borderRadius: radii.sm }]}
                        contentFit="cover"
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="移除此附加照片"
                        hitSlop={6}
                        onPress={() =>
                          setExtraImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        style={[styles.extraThumbRemove, { backgroundColor: colors.text }]}>
                        <SymbolIcon name="xmark" size={9} color={colors.canvas} />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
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
              <SymbolIcon name="camera.fill" size={22} color={colors.accent} />
              <Text style={[typography.footnote, { color: colors.accent, fontWeight: '700' }]}>
                立即拍照
              </Text>
              <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                板书/错题/纸质表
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
              <SymbolIcon name="photo.on.rectangle" size={22} color={colors.text} />
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                相册选图
              </Text>
              <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                微信截图/照片
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handlePickFile()}
              style={[
                styles.captureTile,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.lg,
                },
              ]}>
              <SymbolIcon name="doc.badge.plus" size={22} color={colors.text} />
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                选取文件
              </Text>
              <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                Word/Excel/PDF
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

        {/* Contextual Student Picker for Homework / Wrong-Answer Snap (Full-Class Searchable) */}
        {scene === 'homework' && students.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              关联学生档案（全班 {students.length} 人可选）
            </Text>
            {students.length > 8 ? (
              <TextInput
                value={studentSearch}
                onChangeText={setStudentSearch}
                placeholder="输入姓名或班级快速定位学生…"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderRadius: radii.sm,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                  },
                ]}
              />
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {orderedStudents.map((st) => {
                const active = selectedStudentId === st.student_id;
                return (
                  <Pressable
                    key={st.student_id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setSelectedStudentOverride(active ? null : st.student_id);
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

        {graphSnapResult ? (
          <Card variant="soft" padding="sm">
            <View style={{ gap: 6 }}>
              <View style={styles.sceneHeaderRow}>
                <SymbolIcon name="checkmark.circle.fill" size={16} color={colors.success} />
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                  {graphSnapResult.diagnosis.subject} · {graphSnapResult.diagnosis.topic}
                </Text>
                <Pill
                  label={
                    graphSnapResult.diagnosis.mastery === 'weak'
                      ? '待巩固'
                      : graphSnapResult.diagnosis.mastery === 'solid'
                        ? '掌握稳固'
                        : '巩固中'
                  }
                  tone={graphSnapResult.diagnosis.mastery === 'weak' ? 'accent' : 'neutral'}
                />
              </View>
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                {graphSnapResult.diagnosis.summary}
              </Text>
              {graphSnapResult.diagnosis.error_patterns.length > 0 ? (
                <View style={styles.photoActionRow}>
                  {graphSnapResult.diagnosis.error_patterns.map((pat) => (
                    <Pill key={pat} label={pat} tone="neutral" />
                  ))}
                </View>
              ) : null}
              <Text style={[typography.caption2, { color: colors.accent }]}>
                {graphSnapResult.matched_student
                  ? `已同步至 ${graphSnapResult.matched_student.name} 图谱（新增 ${graphSnapResult.inserted_events} 条记录 / ${graphSnapResult.updated_error_patterns} 项错因）`
                  : '未匹配到指定学生：请上方选择学生后再点一次写入图谱'}
              </Text>
              <Button
                title="针对这些错题免登录搜 3 道变式题出 PDF"
                icon="doc.richtext"
                variant="primary"
                size="sm"
                fullWidth
                onPress={() => {
                  const selectedStudent = students.find((s) => s.student_id === selectedStudentId) ?? null;
                  const studentLabel = graphSnapResult.matched_student?.name || selectedStudent?.name || null;
                  const variantPrompt = buildHomeworkVariantPdfPrompt({
                    subject: graphSnapResult.diagnosis.subject,
                    topic: graphSnapResult.diagnosis.topic,
                    errorPatterns: graphSnapResult.diagnosis.error_patterns,
                    studentName: studentLabel,
                    className: selectedStudent?.class_name || null,
                    count: 3,
                  });
                  triggerSuccessHaptic();
                  if (workspaceId) {
                    void triggerHeadlessJob({
                      workspaceId,
                      jobKind: 'variant_practice',
                      title: `${studentLabel || '错题'} ${graphSnapResult.diagnosis.topic || '变式'} 巩固卷`,
                      prompt: variantPrompt,
                      className: selectedStudent?.class_name || undefined,
                      subject: graphSnapResult.diagnosis.subject || undefined,
                      studentName: studentLabel || undefined,
                    })
                      .then(() => {
                        showToast('已在后台生成变式巩固单，做好后顶部横幅一键预览打印', 'success');
                      })
                      .catch(() => {
                        showToast('后台启动失败，请稍后重试');
                      });
                    resetAndClose();
                    return;
                  }
                  resetAndClose();
                  router.push({
                    pathname: '/chat',
                    params: { prompt: variantPrompt, autoSend: '1' },
                  } as unknown as Href);
                }}
              />
            </View>
          </Card>
        ) : null}

        {scene === 'homework' && assetUri && assetIsImage ? (
          <Button
            title={gradingToGraph ? '正在识错并写入图谱…' : '直接识错写入学生知识图谱'}
            icon="point.3.connected.trianglepath.dotted"
            variant="secondary"
            loading={gradingToGraph}
            disabled={submitting || gradingToGraph}
            onPress={() => void handleGradePhotoToGraph()}
            fullWidth
            size="md"
          />
        ) : null}

        <Button
          title={submitting ? '正在处理…' : activeSpec.actionLabel}
          icon="sparkles"
          loading={submitting}
          disabled={!assetUri || submitting || gradingToGraph}
          onPress={() => void handleExecute()}
          fullWidth
          size="lg"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scenePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sceneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sceneCard: {
    width: '48.5%',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 4,
  },
  sceneCardWide: {
    width: '100%',
  },
  sceneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  captureRow: {
    flexDirection: 'row',
    gap: 8,
  },
  captureTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 6,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  previewImg: {
    width: '100%',
    height: 170,
  },
  docPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  docExtBadge: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  photoActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  reSnapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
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
  extraThumbWrap: {
    position: 'relative',
  },
  extraThumb: {
    width: 58,
    height: 58,
  },
  extraThumbRemove: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
