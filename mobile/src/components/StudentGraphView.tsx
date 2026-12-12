import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';

import {
  type FusedStudentGraphPayload,
  type KnowledgeMasteryLevel,
  type MobileStudent,
  type StudentEventRecord,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  Pill,
  SegmentedControl,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
} from '@/ui';
import { formatShortDate } from '@/utils/date';
import {
  buildGraphModel,
  type GraphEdge,
  type GraphKind,
  type GraphRecordItem,
  type GraphSourceFilter,
} from '@/utils/studentGraphBuilder';

export type { GraphKind, GraphRecordItem };

const COLUMNS = ['student', 'record', 'topic'] as const;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 1.85;

function legendFor(kind: GraphKind): [string, string, string] {
  if (kind === 'family') return ['学生', '家校沟通记录', '联系人 / 方式'];
  if (kind === 'interaction') return ['学生', '同伴互动事件', '互动主题'];
  return ['学生', '学情与掌握证据', '知识点 / 主题'];
}

function masteryLabel(m?: KnowledgeMasteryLevel): string | null {
  if (m === 'weak') return '薄弱待补';
  if (m === 'solid') return '掌握稳固';
  if (m === 'developing') return '巩固中';
  return null;
}

const SOURCE_FILTER_OPTIONS: readonly { value: GraphSourceFilter; label: string }[] = [
  { value: 'all', label: '全部来源' },
  { value: 'zhixue', label: '智学网' },
  { value: 'seating_team', label: '排座与结对' },
  { value: 'event', label: '课堂观察' },
  { value: 'profile_recording', label: '档案与实录' },
];

interface StudentGraphViewProps {
  events: StudentEventRecord[];
  students: MobileStudent[];
  singleStudent?: MobileStudent | null;
  fusedGraph?: FusedStudentGraphPayload | null;
  loading?: boolean;
  fullScreen?: boolean;
  initialKind?: GraphKind;
  onSelectEvent?: (event: StudentEventRecord) => void;
  onOpenStudent?: (studentId: string) => void;
  onQuickAddObservation?: () => void;
}

export function StudentGraphView({
  events,
  students,
  singleStudent = null,
  fusedGraph = null,
  loading = false,
  fullScreen = false,
  initialKind = 'learning',
  onSelectEvent,
  onOpenStudent,
  onQuickAddObservation,
}: StudentGraphViewProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<GraphKind>(initialKind);
  const [sourceFilter, setSourceFilter] = useState<GraphSourceFilter>('all');
  const [zoom, setZoom] = useState(fullScreen ? 1.0 : 0.92);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 370, height: fullScreen ? 560 : 450 });
  const [expandedModalOpen, setExpandedModalOpen] = useState(false);

  const learningCount = useMemo(
    () => buildGraphModel('learning', events, students, singleStudent, { fusedGraph, sourceFilter }).records.length,
    [events, fusedGraph, singleStudent, sourceFilter, students],
  );
  const interactionCount = useMemo(
    () => buildGraphModel('interaction', events, students, singleStudent, { fusedGraph, sourceFilter }).records.length,
    [events, fusedGraph, singleStudent, sourceFilter, students],
  );
  const familyCount = useMemo(
    () => buildGraphModel('family', events, students, singleStudent, { fusedGraph, sourceFilter }).records.length,
    [events, fusedGraph, singleStudent, sourceFilter, students],
  );

  const graph = useMemo(
    () => buildGraphModel(kind, events, students, singleStudent, { fusedGraph, sourceFilter }),
    [events, fusedGraph, kind, singleStudent, sourceFilter, students],
  );

  const focusedTopicSummary = useMemo(() => {
    if (!focusedNodeId || !focusedNodeId.startsWith('topic:') || !fusedGraph?.topic_summaries) {
      return null;
    }
    const label = focusedNodeId.slice('topic:'.length);
    return fusedGraph.topic_summaries.find((t) => t.topic === label) ?? null;
  }, [focusedNodeId, fusedGraph]);

  const handleKindChange = (next: GraphKind) => {
    setKind(next);
    setFocusedNodeId(null);
    setSelectedRecordId(null);
  };

  // Generous, breathable studio-grade geometry (column-specific widths!)
  const padX = fullScreen ? 32 : 22;
  const padY = fullScreen ? 46 : 38;
  const colWidths = useMemo(
    () =>
      fullScreen
        ? { student: 168, record: 256, topic: 184 }
        : { student: 146, record: 218, topic: 162 },
    [fullScreen],
  );
  const columnGap = fullScreen ? 92 : 72;
  const nodeHeight = fullScreen ? 64 : 56;
  const rowStep = fullScreen ? 86 : 76;

  const colX = useMemo(
    () => ({
      student: padX,
      record: padX + colWidths.student + columnGap,
      topic: padX + colWidths.student + columnGap + colWidths.record + columnGap,
    }),
    [colWidths.record, colWidths.student, columnGap, padX],
  );

  const naturalCanvasWidth =
    padX * 2 + colWidths.student + colWidths.record + colWidths.topic + columnGap * 2;
  const baseCanvasWidth = Math.max(naturalCanvasWidth, viewportSize.width);

  const columnCounts = useMemo(
    () => ({
      student: graph.nodes.filter((n) => n.kind === 'student').length,
      record: graph.nodes.filter((n) => n.kind === 'record').length,
      topic: graph.nodes.filter((n) => n.kind === 'topic').length,
    }),
    [graph.nodes],
  );
  const maxColCount = Math.max(1, columnCounts.student, columnCounts.record, columnCounts.topic);
  const baseCanvasHeight = Math.max(
    fullScreen ? viewportSize.height : 420,
    padY + maxColCount * rowStep + 64,
  );

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; width: number }>();
    COLUMNS.forEach((col) => {
      const colNodes = graph.nodes.filter((n) => n.kind === col);
      const totalStackH = Math.max(0, (colNodes.length - 1) * rowStep + nodeHeight);
      const availH = baseCanvasHeight - padY - 36;
      const startY = padY + Math.max(12, (availH - totalStackH) / 2);
      colNodes.forEach((node, rowIdx) => {
        map.set(node.id, {
          x: colX[col],
          y: startY + rowIdx * rowStep,
          width: colWidths[col],
        });
      });
    });
    return map;
  }, [baseCanvasHeight, colWidths, colX, graph.nodes, nodeHeight, padY, rowStep]);

  const focusedNode = useMemo(
    () => graph.nodes.find((n) => n.id === focusedNodeId) ?? null,
    [focusedNodeId, graph.nodes],
  );

  const activeRecordIds = useMemo(() => {
    if (focusedNode) return new Set(focusedNode.recordIds);
    if (selectedRecordId) return new Set([selectedRecordId]);
    return new Set<string>();
  }, [focusedNode, selectedRecordId]);

  const selectedRecord = useMemo(
    () => (selectedRecordId ? graph.records.find((r) => r.id === selectedRecordId) ?? null : null),
    [graph.records, selectedRecordId],
  );

  const relatedRecords = useMemo(() => {
    if (!focusedNode) return [];
    return graph.records.filter((r) => focusedNode.recordIds.includes(r.id));
  }, [focusedNode, graph.records]);

  const legend = legendFor(kind);
  const scaledW = Math.round(baseCanvasWidth * zoom);
  const scaledH = Math.round(baseCanvasHeight * zoom);

  const handleViewportLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    if (w > 120) {
      setViewportSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: Math.max(300, h) },
      );
    }
  };

  const clampZoom = (v: number) =>
    Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(v * 100) / 100));

  const fitCanvas = () => {
    triggerSelectionHaptic();
    const fitW = (viewportSize.width - 12) / baseCanvasWidth;
    setZoom(clampZoom(Math.min(1.05, fitW)));
  };

  const resetZoom = () => {
    triggerSelectionHaptic();
    setZoom(fullScreen ? 1.0 : 0.92);
  };

  const edgeColor = (tone: GraphEdge['tone'], active: boolean) => {
    if (active) return colors.accent;
    if (tone === 'supportive') return isDark ? '#5EC295' : '#15815A';
    if (tone === 'tense') return isDark ? '#F5A64A' : '#C26D1F';
    return colors.borderStrong;
  };

  const hasDetail = Boolean(focusedNode || selectedRecord);

  const detailContent = focusedNode ? (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.detailHeader}>
        <Pill
          label={
            focusedNode.kind === 'student'
              ? '学生'
              : kind === 'family'
                ? '联系人'
                : kind === 'interaction'
                  ? '互动主题'
                  : '知识点'
          }
          tone="accent"
        />
        <Text numberOfLines={1} style={[typography.headline, { color: colors.text, flex: 1 }]}>
          {focusedNode.label}
        </Text>
        {focusedNode.studentId && onOpenStudent && !singleStudent ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenStudent(focusedNode.studentId!)}
            style={[styles.detailActionPill, { backgroundColor: colors.accentSoft }]}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              查看档案 →
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭详情"
          hitSlop={10}
          onPress={() => {
            triggerLightHaptic();
            setFocusedNodeId(null);
          }}
          style={[styles.detailCloseBtn, { backgroundColor: colors.surfaceSoft }]}>
          <SymbolIcon name="xmark" size={11} color={colors.textMuted} weight="semibold" />
        </Pressable>
      </View>
      <Text style={[typography.caption1, { color: colors.textDim }]}>
        关联 {relatedRecords.length} 条记录（点击条目展开详情）
      </Text>
      {focusedTopicSummary && focusedTopicSummary.peer_tutor_suggestions.length > 0 ? (
        <View
          style={{
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: radii.sm + 2,
            backgroundColor: colors.accentSoft,
            gap: 2,
          }}>
          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
            知识点互助结对建议（已避开排座避让组合）
          </Text>
          {focusedTopicSummary.peer_tutor_suggestions.slice(0, 2).map((s, idx) => (
            <Text key={`${s.tutor}-${s.learner}-${idx}`} style={[typography.caption1, { color: colors.text }]}>
              • {s.tutor}（稳固）→ 帮扶 {s.learner}（待补）
            </Text>
          ))}
        </View>
      ) : null}
      <ScrollView
        style={{ maxHeight: fullScreen ? 170 : 220 }}
        nestedScrollEnabled
        showsVerticalScrollIndicator>
        {relatedRecords.slice(0, 10).map((rec) => (
          <Pressable
            key={rec.id}
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              if (rec.rawEvent && onSelectEvent) {
                onSelectEvent(rec.rawEvent);
              } else {
                setFocusedNodeId(null);
                setSelectedRecordId(rec.id);
              }
            }}
            style={({ pressed }) => [
              styles.relatedItem,
              {
                borderTopColor: colors.separator,
                backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
              },
            ]}>
            <View style={styles.relatedTop}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
                {rec.students.join('、')}
                {rec.topic ? ` · ${rec.topic}` : ''}
                {rec.sourceLabel ? ` · ${rec.sourceLabel}` : ''}
              </Text>
              {rec.date ? (
                <Text style={[typography.caption1, { color: colors.textDim }]}>
                  {formatShortDate(rec.date)}
                </Text>
              ) : null}
            </View>
            <Text numberOfLines={2} style={[typography.footnote, { color: colors.text }]}>
              {rec.summary}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  ) : selectedRecord ? (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.detailHeader}>
        <Pill
          label={
            selectedRecord.sourceLabel ||
            (selectedRecord.source === 'event'
              ? '观察记录'
              : selectedRecord.source === 'trajectory'
                ? '成长轨迹'
                : '家校备注')
          }
          tone="accent"
        />
        {selectedRecord.mastery ? (
          <Pill
            label={
              typeof selectedRecord.scoreRate === 'number'
                ? `${masteryLabel(selectedRecord.mastery)} ${selectedRecord.scoreRate}%`
                : masteryLabel(selectedRecord.mastery) || '学情'
            }
            tone={selectedRecord.mastery === 'weak' ? 'danger' : selectedRecord.mastery === 'solid' ? 'success' : 'neutral'}
          />
        ) : null}
        {selectedRecord.topic ? <Pill label={selectedRecord.topic} tone="neutral" /> : null}
        <View style={{ flex: 1 }} />
        {selectedRecord.date ? (
          <Text style={[typography.caption1, { color: colors.textDim }]}>
            {formatShortDate(selectedRecord.date)}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭详情"
          hitSlop={10}
          onPress={() => {
            triggerLightHaptic();
            setSelectedRecordId(null);
          }}
          style={[styles.detailCloseBtn, { backgroundColor: colors.surfaceSoft }]}>
          <SymbolIcon name="xmark" size={11} color={colors.textMuted} weight="semibold" />
        </Pressable>
      </View>
      <Text style={[typography.body, { color: colors.text }]}>{selectedRecord.summary}</Text>
      {selectedRecord.fullSummary ? (
        <Text style={[typography.caption1, { color: colors.textDim, lineHeight: 18 }]}>
          原始合记：{selectedRecord.fullSummary}
        </Text>
      ) : null}
      <View style={styles.detailFooter}>
        <SymbolIcon name="person.2" size={12} color={colors.textDim} />
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          涉及：{selectedRecord.students.join('、')}
          {selectedRecord.coStudents && selectedRecord.coStudents.length > 0
            ? `（同场另记：${selectedRecord.coStudents.join('、')}）`
            : ''}
        </Text>
        {selectedRecord.rawEvent && onSelectEvent ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onSelectEvent(selectedRecord.rawEvent!)}
            style={[styles.detailActionPill, { backgroundColor: colors.accentSoft }]}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              编辑 / 历史 →
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <View style={[fullScreen ? styles.fullScreenRoot : null, { gap: fullScreen ? spacing.sm : spacing.md }]}>
      {/* Mode Switcher + Embedded Full-Screen Action */}
      <View style={styles.topBarRow}>
        <View style={{ flex: 1 }}>
          <SegmentedControl<GraphKind>
            value={kind}
            onChange={handleKindChange}
            options={[
              { value: 'learning', label: '知识图谱', badge: learningCount },
              { value: 'interaction', label: '关系图谱', badge: interactionCount },
              { value: 'family', label: '家校图谱', badge: familyCount },
            ]}
          />
        </View>
        {!fullScreen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="全屏查看图谱"
            onPress={() => {
              triggerLightHaptic();
              setExpandedModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.expandBtn,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.border,
                borderRadius: radii.sm + 2,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon
              name="arrow.up.left.and.arrow.down.right"
              size={13}
              color={colors.text}
              weight="semibold"
            />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              全屏
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Multi-Source Filter Pills (M90 Fused Graph) */}
      {fusedGraph && kind !== 'family' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingVertical: 1 }}>
          {SOURCE_FILTER_OPTIONS.map((opt) => {
            const active = sourceFilter === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setSourceFilter(opt.value);
                  setFocusedNodeId(null);
                  setSelectedRecordId(null);
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: radii.pill,
                  backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: active ? colors.accent : colors.separator,
                }}>
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: active ? colors.accent : colors.textMuted,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Spacious Interactive 2D Graph Studio Canvas */}
      <View
        onLayout={handleViewportLayout}
        style={[
          styles.viewport,
          fullScreen ? styles.viewportFullScreen : { height: 470 },
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: fullScreen ? radii.xl : radii.lg,
          },
        ]}>
        {/* Top Floating Legend Pill Strip */}
        <View
          pointerEvents="box-none"
          style={[
            styles.canvasTopStrip,
            {
              borderBottomColor: colors.separator,
              backgroundColor: isDark ? 'rgba(38,38,35,0.92)' : 'rgba(250,247,240,0.94)',
            },
          ]}>
          <View style={styles.legendRow}>
            {legend.map((item, idx) => (
              <View key={item} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    {
                      backgroundColor:
                        idx === 0 ? colors.text : idx === 1 ? colors.accent : colors.textMuted,
                    },
                  ]}
                />
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
                  {item}
                </Text>
              </View>
            ))}
          </View>
          {focusedNodeId || selectedRecordId ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setFocusedNodeId(null);
                setSelectedRecordId(null);
              }}
              style={[styles.resetHighlightChip, { backgroundColor: colors.accentSoft }]}>
              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                显示全部
              </Text>
            </Pressable>
          ) : (
            <Text style={[typography.caption2, { color: colors.textDim }]}>
              {graph.nodes.length} 节点 · {graph.edges.length} 连线
            </Text>
          )}
        </View>

        {loading ? (
          <View style={styles.emptyWrap}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>正在构建图谱画布…</Text>
          </View>
        ) : graph.records.length === 0 ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon={
                kind === 'family'
                  ? 'person.2.wave.2'
                  : kind === 'interaction'
                    ? 'point.3.connected.trianglepath.dotted'
                    : 'chart.xyaxis.line'
              }
              title={
                kind === 'family'
                  ? '暂无家校关系节点'
                  : kind === 'interaction'
                    ? '暂无同伴关系记录'
                    : '暂无知识图谱记录'
              }
              message={
                kind === 'family'
                  ? '在学生档案中补充家校沟通备注后，这里会自动生成人物与联络图谱。'
                  : '新增学情或同伴互动观察记录后，学生、事件与知识点关联会自动呈现。'
              }
              actionLabel={kind !== 'family' && onQuickAddObservation ? '记录一条观察' : undefined}
              onAction={kind !== 'family' ? onQuickAddObservation : undefined}
            />
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <ScrollView
              horizontal
              nestedScrollEnabled
              bounces
              showsHorizontalScrollIndicator
              contentContainerStyle={{ minWidth: scaledW }}>
              <ScrollView
                nestedScrollEnabled
                bounces
                showsVerticalScrollIndicator
                contentContainerStyle={{ width: scaledW, height: scaledH }}>
                <View style={{ width: scaledW, height: scaledH, position: 'relative' }}>
                  <Svg
                    width={scaledW}
                    height={scaledH}
                    viewBox={`0 0 ${baseCanvasWidth} ${baseCanvasHeight}`}
                    style={StyleSheet.absoluteFill}>
                    <Defs>
                      <Pattern
                        id="graphDotGrid"
                        width="24"
                        height="24"
                        patternUnits="userSpaceOnUse">
                        <Circle
                          cx="12"
                          cy="12"
                          r="1.15"
                          fill={isDark ? 'rgba(216,203,179,0.12)' : 'rgba(17,17,17,0.09)'}
                        />
                      </Pattern>
                    </Defs>
                    <Rect
                      x="0"
                      y="0"
                      width={baseCanvasWidth}
                      height={baseCanvasHeight}
                      fill="url(#graphDotGrid)"
                    />

                    {/* Smooth Cubic Bezier Relationship Edges */}
                    {graph.edges.map((edge) => {
                      const from = positions.get(edge.from);
                      const to = positions.get(edge.to);
                      if (!from || !to) return null;
                      const x1 = from.x + from.width;
                      const y1 = from.y + nodeHeight / 2;
                      const x2 = to.x;
                      const y2 = to.y + nodeHeight / 2;
                      const c1x = x1 + columnGap * 0.5;
                      const c2x = x2 - columnGap * 0.5;
                      const d = `M${x1},${y1} C${c1x},${y1} ${c2x},${y2} ${x2},${y2}`;
                      const isActive = activeRecordIds.has(edge.recordId);
                      const isDimmed = activeRecordIds.size > 0 && !isActive;
                      const stroke = edgeColor(edge.tone, isActive);
                      return (
                        <G key={`${edge.from}:${edge.to}:${edge.recordId}`}>
                          <Path
                            d={d}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={isActive ? 2.8 : 1.65}
                            strokeOpacity={isDimmed ? 0.14 : isActive ? 0.96 : 0.58}
                          />
                          <Circle
                            cx={x1}
                            cy={y1}
                            r={isActive ? 3.5 : 2.3}
                            fill={stroke}
                            fillOpacity={isDimmed ? 0.14 : 0.85}
                          />
                          <Circle
                            cx={x2}
                            cy={y2}
                            r={isActive ? 3.5 : 2.3}
                            fill={stroke}
                            fillOpacity={isDimmed ? 0.14 : 0.85}
                          />
                        </G>
                      );
                    })}
                  </Svg>

                  {/* Column Header Labels Inside Canvas */}
                  {COLUMNS.map((col, idx) => (
                    <View
                      key={col}
                      pointerEvents="none"
                      style={[
                        styles.columnHeaderTag,
                        {
                          left: colX[col] * zoom,
                          top: 10 * zoom,
                          width: colWidths[col] * zoom,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: Math.max(10, Math.round(11.5 * zoom)),
                          fontWeight: '700',
                          color: colors.textDim,
                          letterSpacing: 0.4,
                        }}>
                        {legend[idx]} ({columnCounts[col]})
                      </Text>
                    </View>
                  ))}

                  {/* Spacious Native Pressable Nodes */}
                  {graph.nodes.map((node) => {
                    const pos = positions.get(node.id);
                    if (!pos) return null;
                    const isRecord = node.kind === 'record';
                    const isSelected = isRecord
                      ? selectedRecordId === node.recordIds[0]
                      : focusedNodeId === node.id;
                    const isConnected =
                      activeRecordIds.size === 0 ||
                      node.recordIds.some((rid) => activeRecordIds.has(rid));

                    const bg = isSelected
                      ? colors.accent
                      : node.kind === 'student'
                        ? colors.text
                        : node.kind === 'record'
                          ? colors.surfaceElevated
                          : colors.surfaceSoft;
                    const fg = isSelected
                      ? '#FFFFFF'
                      : node.kind === 'student'
                        ? colors.canvas
                        : colors.text;
                    const border = isSelected
                      ? colors.accent
                      : node.kind === 'record'
                        ? colors.borderStrong
                        : colors.border;

                    const badgeCount = node.recordIds.length;
                    const showBadge = !isRecord && badgeCount > 1;

                    return (
                      <Pressable
                        key={node.id}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          if (isRecord) {
                            const rid = node.recordIds[0];
                            setFocusedNodeId(null);
                            setSelectedRecordId((prev) => (prev === rid ? null : rid));
                          } else {
                            setSelectedRecordId(null);
                            setFocusedNodeId((prev) => (prev === node.id ? null : node.id));
                          }
                        }}
                        style={({ pressed }) => [
                          styles.graphNode,
                          {
                            left: pos.x * zoom,
                            top: pos.y * zoom,
                            width: pos.width * zoom,
                            minHeight: Math.max(44, nodeHeight * zoom),
                            backgroundColor: bg,
                            borderColor: border,
                            borderRadius: Math.max(9, 12 * zoom),
                            opacity: pressed ? 0.85 : isConnected ? 1 : 0.24,
                            paddingHorizontal: Math.max(10, 12 * zoom),
                            paddingVertical: Math.max(7, 9 * zoom),
                            shadowColor: colors.shadowColor,
                            shadowOpacity: isDark ? 0.25 : isSelected ? 0.14 : 0.06,
                            shadowRadius: isSelected ? 8 : 4,
                            shadowOffset: { width: 0, height: 2 },
                          },
                        ]}>
                        <View style={styles.nodeInnerRow}>
                          <Text
                            numberOfLines={isRecord ? 3 : 2}
                            style={{
                              flex: 1,
                              fontSize: Math.max(
                                11.5,
                                Math.round((isRecord ? 13 : 14) * zoom),
                              ),
                              lineHeight: Math.max(
                                15.5,
                                Math.round((isRecord ? 18 : 19) * zoom),
                              ),
                              fontWeight: node.kind === 'student' || isSelected ? '700' : '500',
                              color: fg,
                            }}>
                            {node.label}
                          </Text>
                          {showBadge ? (
                            <View
                              style={[
                                styles.nodeCountBadge,
                                {
                                  backgroundColor: isSelected
                                    ? 'rgba(255,255,255,0.24)'
                                    : node.kind === 'student'
                                      ? 'rgba(255,255,255,0.16)'
                                      : colors.accentSoft,
                                },
                              ]}>
                              <Text
                                style={{
                                  fontSize: Math.max(10, Math.round(11 * zoom)),
                                  fontWeight: '700',
                                  color: isSelected
                                    ? '#FFFFFF'
                                    : node.kind === 'student'
                                      ? colors.canvas
                                      : colors.accent,
                                }}>
                                {badgeCount}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </ScrollView>

            {/* Floating Bottom-Right Zoom Studio Controls */}
            <View
              style={[
                styles.floatingZoomBar,
                {
                  bottom: fullScreen && hasDetail ? 12 : 12,
                  backgroundColor: isDark ? 'rgba(38,38,35,0.94)' : 'rgba(252,249,244,0.95)',
                  borderColor: colors.borderStrong,
                  borderRadius: radii.pill,
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="缩小图谱"
                hitSlop={6}
                onPress={() => {
                  triggerSelectionHaptic();
                  setZoom((z) => clampZoom(z - 0.15));
                }}
                style={styles.floatZoomBtn}>
                <Text style={[typography.headline, { color: colors.text }]}>−</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重置为 100%"
                onPress={resetZoom}
                style={styles.floatZoomPct}>
                <Text style={[typography.caption1, styles.zoomText, { color: colors.textMuted }]}>
                  {Math.round(zoom * 100)}%
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="放大图谱"
                hitSlop={6}
                onPress={() => {
                  triggerSelectionHaptic();
                  setZoom((z) => clampZoom(z + 0.15));
                }}
                style={styles.floatZoomBtn}>
                <Text style={[typography.headline, { color: colors.text }]}>+</Text>
              </Pressable>
              <View style={[styles.floatDivider, { backgroundColor: colors.separator }]} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="适应屏幕宽度"
                onPress={fitCanvas}
                style={styles.floatFitBtn}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  适应
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Full-Screen Mode: Floating Bottom Detail Drawer so Canvas Never Shrinks */}
        {fullScreen && hasDetail ? (
          <View
            style={[
              styles.floatingDetailDrawer,
              {
                backgroundColor: colors.surfaceElevated,
                borderTopColor: colors.borderStrong,
                paddingBottom: Math.max(12, insets.bottom > 0 ? 12 : 12),
              },
            ]}>
            {detailContent}
          </View>
        ) : null}
      </View>

      {/* Embedded Mode: Standard Detail Card Below Canvas */}
      {!fullScreen && hasDetail ? <Card variant="elevated">{detailContent}</Card> : null}

      {/* Self-Contained Full-Screen Modal when Opened from Embedded Single-Student View */}
      {!fullScreen ? (
        <Modal
          visible={expandedModalOpen}
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => setExpandedModalOpen(false)}>
          <View
            style={[
              styles.modalRoot,
              {
                backgroundColor: colors.canvas,
                paddingTop: insets.top + 8,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.separator }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭全屏图谱"
                hitSlop={10}
                onPress={() => {
                  triggerLightHaptic();
                  setExpandedModalOpen(false);
                }}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surfaceSoft }]}>
                <SymbolIcon name="xmark" size={14} color={colors.text} weight="semibold" />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
                  {singleStudent ? `${singleStudent.name} · 知识与关系图谱` : '知识与关系图谱'}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  双指拖拽画布 · 点击任意节点查看关联证据
                </Text>
              </View>
            </View>
            <View style={{ flex: 1, paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
              <StudentGraphView
                events={events}
                students={students}
                singleStudent={singleStudent}
                fusedGraph={fusedGraph}
                loading={loading}
                fullScreen
                initialKind={kind}
                onSelectEvent={(ev) => {
                  setExpandedModalOpen(false);
                  onSelectEvent?.(ev);
                }}
                onOpenStudent={(sid) => {
                  setExpandedModalOpen(false);
                  onOpenStudent?.(sid);
                }}
                onQuickAddObservation={
                  onQuickAddObservation
                    ? () => {
                        setExpandedModalOpen(false);
                        onQuickAddObservation();
                      }
                    : undefined
                }
              />
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fullScreenRoot: {
    flex: 1,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  viewport: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  viewportFullScreen: {
    flex: 1,
    minHeight: 420,
  },
  canvasTopStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  resetHighlightChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  columnHeaderTag: {
    position: 'absolute',
  },
  emptyWrap: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 260,
  },
  graphNode: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  nodeInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nodeCountBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingZoomBar: {
    position: 'absolute',
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    height: 34,
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  floatZoomBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatZoomPct: {
    paddingHorizontal: 4,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomText: {
    minWidth: 38,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  floatDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    marginHorizontal: 4,
  },
  floatFitBtn: {
    paddingHorizontal: 8,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingDetailDrawer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  detailActionPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  detailCloseBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  relatedItem: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  relatedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
