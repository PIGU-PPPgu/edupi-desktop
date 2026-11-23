import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { type MobileStudent, type StudentEventRecord } from '@/api';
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

export type GraphKind = 'learning' | 'interaction' | 'family';

interface GraphNode {
  id: string;
  kind: 'student' | 'record' | 'topic';
  label: string;
  studentId?: string;
  recordIds: string[];
}

interface GraphEdge {
  from: string;
  to: string;
  recordId: string;
  tone?: 'supportive' | 'tense' | 'neutral';
}

export interface GraphRecordItem {
  id: string;
  summary: string;
  date?: string | null;
  topic?: string | null;
  students: string[];
  kind: GraphKind;
  source: 'event' | 'trajectory' | 'parent_note';
  rawEvent?: StudentEventRecord;
}

interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  records: GraphRecordItem[];
}

const COLUMNS = ['student', 'record', 'topic'] as const;
const MAX_RECORDS = 48;
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1.75;

function inferFamilyContact(note: string): string {
  if (/母亲|妈妈|母/.test(note)) return '母亲';
  if (/父亲|爸爸|父/.test(note)) return '父亲';
  if (/爷爷|奶奶|祖父|祖母/.test(note)) return '祖辈';
  if (/外公|外婆|姥姥|姥爷/.test(note)) return '外祖辈';
  if (/家访|面谈/.test(note)) return '家访沟通';
  if (/微信|群/.test(note)) return '微信沟通';
  if (/电话|致电/.test(note)) return '电话沟通';
  return '家长联系';
}

function inferInteractionTone(summary: string): 'supportive' | 'tense' | 'neutral' {
  if (/合作|互助|帮助|分享|默契|鼓励|带动|积极|配合|友好/.test(summary)) return 'supportive';
  if (/冲突|争吵|分歧|打闹|矛盾|摩擦|紧张|抵触|排斥|受伤/.test(summary)) return 'tense';
  return 'neutral';
}

function resolveEventNames(
  ev: StudentEventRecord,
  students: MobileStudent[],
  singleStudent?: MobileStudent | null,
): string[] {
  if (Array.isArray(ev.student_labels) && ev.student_labels.length > 0) {
    return ev.student_labels.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  }
  if (Array.isArray(ev.student_ids) && ev.student_ids.length > 0) {
    const byId = new Map(students.map((s) => [s.student_id, s.name]));
    return ev.student_ids.map((id) => byId.get(id) || id);
  }
  return singleStudent?.name ? [singleStudent.name] : ['学生'];
}

function buildGraphModel(
  kind: GraphKind,
  events: StudentEventRecord[],
  students: MobileStudent[],
  singleStudent?: MobileStudent | null,
): GraphModel {
  const records: GraphRecordItem[] = [];
  const targetStudents = singleStudent ? [singleStudent] : students;

  if (kind === 'learning') {
    const learningEvents = events.filter((e) => e.kind !== 'interaction');
    for (const ev of learningEvents) {
      const names = resolveEventNames(ev, students, singleStudent);
      records.push({
        id: `ev:${ev.id}`,
        summary: ev.summary,
        date: ev.observed_on,
        topic: ev.canonical_topic || ev.topic || '课堂观察',
        students: names,
        kind: 'learning',
        source: 'event',
        rawEvent: ev,
      });
    }
    // Enrich learning graph with student profile trajectory points so existing 703班 dossiers light up immediately
    for (const st of targetStudents) {
      const traj = Array.isArray(st.profile?.trajectory) ? st.profile.trajectory : [];
      for (let i = traj.length - 1; i >= 0 && records.length < MAX_RECORDS; i -= 1) {
        const item = traj[i];
        const summary = [
          item?.event,
          typeof item?.score === 'number' ? `${item.score}分` : null,
          item?.note,
        ]
          .filter(Boolean)
          .join(' · ')
          .trim();
        if (!summary) continue;
        records.push({
          id: `traj:${st.student_id}:${i}`,
          summary,
          date: item?.date || null,
          topic: item?.event?.trim() || '学业轨迹',
          students: [st.name || '学生'],
          kind: 'learning',
          source: 'trajectory',
        });
      }
    }
  } else if (kind === 'interaction') {
    const interactionEvents = events.filter((e) => e.kind === 'interaction');
    for (const ev of interactionEvents) {
      const names = resolveEventNames(ev, students, singleStudent);
      records.push({
        id: `ev:${ev.id}`,
        summary: ev.summary,
        date: ev.observed_on,
        topic: ev.canonical_topic || ev.topic || '同伴互动',
        students: names,
        kind: 'interaction',
        source: 'event',
        rawEvent: ev,
      });
    }
  } else {
    // Family graph ('家校人物图'): built from student.profile.parent_notes
    for (const st of targetStudents) {
      const notes = Array.isArray(st.profile?.parent_notes) ? st.profile.parent_notes : [];
      for (let i = notes.length - 1; i >= 0 && records.length < MAX_RECORDS; i -= 1) {
        const item = notes[i];
        const text = item?.note?.trim();
        if (!text) continue;
        records.push({
          id: `fam:${st.student_id}:${i}`,
          summary: text,
          date: item?.date || null,
          topic: inferFamilyContact(text),
          students: [st.name || '学生'],
          kind: 'family',
          source: 'parent_note',
        });
      }
    }
  }

  const selected = records.slice(0, MAX_RECORDS);
  const studentIdByName = new Map<string, string>();
  for (const st of targetStudents) {
    if (st.name) studentIdByName.set(st.name.trim(), st.student_id);
  }

  const nodeMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeSet = new Set<string>();

  const addNode = (
    id: string,
    nodeKind: GraphNode['kind'],
    label: string,
    recordId: string,
    studentId?: string,
  ) => {
    const existing = nodeMap.get(id);
    if (existing) {
      if (!existing.recordIds.includes(recordId)) existing.recordIds.push(recordId);
      return;
    }
    nodeMap.set(id, { id, kind: nodeKind, label, recordIds: [recordId], studentId });
  };

  const addEdge = (edge: GraphEdge) => {
    const key = `${edge.from}\u0000${edge.to}\u0000${edge.recordId}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push(edge);
  };

  for (const rec of selected) {
    const recNodeId = `record:${rec.id}`;
    addNode(recNodeId, 'record', rec.summary, rec.id);
    const tone = kind === 'interaction' ? inferInteractionTone(rec.summary) : 'neutral';

    for (const rawName of rec.students) {
      const cleanName = rawName.trim() || '学生';
      const sid = studentIdByName.get(cleanName);
      const stNodeId = `student:${sid || cleanName}`;
      addNode(stNodeId, 'student', cleanName, rec.id, sid);
      addEdge({ from: stNodeId, to: recNodeId, recordId: rec.id, tone });
    }

    if (rec.topic) {
      const topicId = `topic:${rec.topic}`;
      addNode(topicId, 'topic', rec.topic, rec.id);
      addEdge({ from: recNodeId, to: topicId, recordId: rec.id, tone });
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
    records: selected,
  };
}

function legendFor(kind: GraphKind): [string, string, string] {
  if (kind === 'family') return ['学生', '家校记录', '联系人'];
  if (kind === 'interaction') return ['学生', '互动事件', '活动主题'];
  return ['学生', '学习记录', '知识点 / 节点'];
}

interface StudentGraphViewProps {
  events: StudentEventRecord[];
  students: MobileStudent[];
  singleStudent?: MobileStudent | null;
  loading?: boolean;
  onSelectEvent?: (event: StudentEventRecord) => void;
  onOpenStudent?: (studentId: string) => void;
  onQuickAddObservation?: () => void;
}

export function StudentGraphView({
  events,
  students,
  singleStudent = null,
  loading = false,
  onSelectEvent,
  onOpenStudent,
  onQuickAddObservation,
}: StudentGraphViewProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const [kind, setKind] = useState<GraphKind>('learning');
  const [zoom, setZoom] = useState(0.85);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(340);

  const learningCount = useMemo(
    () => buildGraphModel('learning', events, students, singleStudent).records.length,
    [events, singleStudent, students],
  );
  const interactionCount = useMemo(
    () => buildGraphModel('interaction', events, students, singleStudent).records.length,
    [events, singleStudent, students],
  );
  const familyCount = useMemo(
    () => buildGraphModel('family', events, students, singleStudent).records.length,
    [events, singleStudent, students],
  );

  const graph = useMemo(
    () => buildGraphModel(kind, events, students, singleStudent),
    [events, kind, singleStudent, students],
  );

  const handleKindChange = (next: GraphKind) => {
    setKind(next);
    setFocusedNodeId(null);
    setSelectedRecordId(null);
  };

  const baseCanvasWidth = Math.max(540, viewportWidth);
  const nodeWidth = Math.min(156, Math.max(122, (baseCanvasWidth - 84) / 3));
  const columnGap = (baseCanvasWidth - 28 - 3 * nodeWidth) / 2;
  const rowStep = 66;
  const maxColCount = Math.max(
    1,
    ...COLUMNS.map((col) => graph.nodes.filter((n) => n.kind === col).length),
  );
  const baseCanvasHeight = Math.max(240, maxColCount * rowStep + 36);

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    COLUMNS.forEach((col, colIdx) => {
      const colNodes = graph.nodes.filter((n) => n.kind === col);
      const startY = Math.max(18, (baseCanvasHeight - colNodes.length * rowStep) / 2);
      colNodes.forEach((node, rowIdx) => {
        map.set(node.id, {
          x: 14 + colIdx * (nodeWidth + columnGap),
          y: startY + rowIdx * rowStep,
        });
      });
    });
    return map;
  }, [baseCanvasHeight, columnGap, graph.nodes, nodeWidth]);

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
    if (w > 120) setViewportWidth(w);
  };

  const clampZoom = (v: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(v * 100) / 100));

  const fitCanvas = () => {
    triggerSelectionHaptic();
    const fitW = (viewportWidth - 8) / baseCanvasWidth;
    setZoom(clampZoom(Math.min(1, fitW)));
  };

  const edgeColor = (tone: GraphEdge['tone'], active: boolean) => {
    if (active) return colors.accent;
    if (tone === 'supportive') return '#15815a';
    if (tone === 'tense') return '#c26d1f';
    return colors.borderStrong;
  };

  return (
    <View style={{ gap: spacing.md }}>
      <SegmentedControl<GraphKind>
        value={kind}
        onChange={handleKindChange}
        options={[
          { value: 'learning', label: '学习图谱', badge: learningCount },
          { value: 'interaction', label: '互动图谱', badge: interactionCount },
          { value: 'family', label: '家校图谱', badge: familyCount },
        ]}
      />

      {/* Zoom & Legend Toolbar */}
      <View style={styles.toolbar}>
        <View style={styles.zoomGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="缩小图谱"
            onPress={() => {
              triggerSelectionHaptic();
              setZoom((z) => clampZoom(z - 0.15));
            }}
            style={[styles.toolBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.border }]}>
            <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>−</Text>
          </Pressable>
          <Text style={[typography.caption1, styles.zoomText, { color: colors.textMuted }]}>
            {Math.round(zoom * 100)}%
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="放大图谱"
            onPress={() => {
              triggerSelectionHaptic();
              setZoom((z) => clampZoom(z + 0.15));
            }}
            style={[styles.toolBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.border }]}>
            <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={fitCanvas}
            style={[styles.toolChip, { backgroundColor: colors.surfaceSoft, borderColor: colors.border }]}>
            <Text style={[typography.caption1, { color: colors.text }]}>适应</Text>
          </Pressable>
          {(focusedNodeId || selectedRecordId) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setFocusedNodeId(null);
                setSelectedRecordId(null);
              }}
              style={[styles.toolChip, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                全部
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* 3-Column Legend */}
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
            <Text style={[typography.caption1, { color: colors.textDim }]}>{item}</Text>
          </View>
        ))}
      </View>

      {/* Interactive 2D Scrollable SVG Graph Viewport */}
      <View
        onLayout={handleViewportLayout}
        style={[
          styles.viewport,
          {
            backgroundColor: colors.surface,
            borderColor: colors.separator,
            borderRadius: radii.lg,
          },
        ]}>
        {loading ? (
          <View style={styles.emptyWrap}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>正在构建图谱…</Text>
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
                    ? '暂无同伴互动记录'
                    : '暂无学习图谱记录'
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
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            contentContainerStyle={{ minWidth: scaledW }}>
            <ScrollView
              nestedScrollEnabled
              showsVerticalScrollIndicator
              style={{ maxHeight: 380 }}
              contentContainerStyle={{ width: scaledW, height: scaledH }}>
              <View style={{ width: scaledW, height: scaledH, position: 'relative' }}>
                <Svg
                  width={scaledW}
                  height={scaledH}
                  viewBox={`0 0 ${baseCanvasWidth} ${baseCanvasHeight}`}
                  style={StyleSheet.absoluteFill}>
                  {graph.edges.map((edge) => {
                    const from = positions.get(edge.from);
                    const to = positions.get(edge.to);
                    if (!from || !to) return null;
                    const x1 = from.x + nodeWidth;
                    const y1 = from.y + 22;
                    const x2 = to.x;
                    const y2 = to.y + 22;
                    const c1x = x1 + columnGap * 0.48;
                    const c2x = x2 - columnGap * 0.48;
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
                          strokeWidth={isActive ? 2.4 : 1.35}
                          strokeOpacity={isDimmed ? 0.16 : isActive ? 0.96 : 0.55}
                        />
                        {isActive ? (
                          <Circle
                            cx={(x1 + x2) / 2}
                            cy={(y1 + y2) / 2}
                            r={3.2}
                            fill={colors.accent}
                          />
                        ) : null}
                      </G>
                    );
                  })}
                </Svg>

                {/* Scaled Native Pressable Nodes */}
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
                        ? colors.canvasPlain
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
                      style={[
                        styles.graphNode,
                        {
                          left: pos.x * zoom,
                          top: pos.y * zoom,
                          width: nodeWidth * zoom,
                          minHeight: Math.max(36, 44 * zoom),
                          backgroundColor: bg,
                          borderColor: border,
                          borderRadius: Math.max(7, 10 * zoom),
                          opacity: isConnected ? 1 : 0.28,
                          paddingHorizontal: Math.max(6, 9 * zoom),
                          paddingVertical: Math.max(4, 6 * zoom),
                        },
                      ]}>
                      <Text
                        numberOfLines={2}
                        style={{
                          fontSize: Math.max(10, Math.round(12 * zoom)),
                          lineHeight: Math.max(13, Math.round(15.5 * zoom)),
                          fontWeight: node.kind === 'student' || isSelected ? '600' : '500',
                          color: fg,
                        }}>
                        {node.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </ScrollView>
        )}
      </View>

      {/* Focused Node Detail Tray */}
      {focusedNode ? (
        <Card>
          <View style={{ gap: spacing.xs }}>
            <View style={styles.detailHeader}>
              <Pill
                label={
                  focusedNode.kind === 'student'
                    ? '学生'
                    : kind === 'family'
                      ? '联系人'
                      : kind === 'interaction'
                        ? '活动主题'
                        : '知识点'
                }
                tone="accent"
              />
              <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                {focusedNode.label}
              </Text>
              {focusedNode.studentId && onOpenStudent && !singleStudent ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onOpenStudent(focusedNode.studentId!)}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    查看档案 →
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              关联 {relatedRecords.length} 条记录（点击查看详情）
            </Text>
            {relatedRecords.slice(0, 6).map((rec) => (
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
                style={[styles.relatedItem, { borderTopColor: colors.separator }]}>
                <View style={styles.relatedTop}>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>
                    {rec.students.join('、')}
                    {rec.topic ? ` · ${rec.topic}` : ''}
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
          </View>
        </Card>
      ) : null}

      {/* Selected Record Detail Card */}
      {selectedRecord ? (
        <Card>
          <View style={{ gap: spacing.xs }}>
            <View style={styles.detailHeader}>
              <Pill
                label={
                  selectedRecord.source === 'event'
                    ? '观察记录'
                    : selectedRecord.source === 'trajectory'
                      ? '成长轨迹'
                      : '家校备注'
                }
                tone="accent"
              />
              {selectedRecord.topic ? <Pill label={selectedRecord.topic} tone="neutral" /> : null}
              <View style={{ flex: 1 }} />
              {selectedRecord.date ? (
                <Text style={[typography.caption1, { color: colors.textDim }]}>
                  {formatShortDate(selectedRecord.date)}
                </Text>
              ) : null}
            </View>
            <Text style={[typography.body, { color: colors.text }]}>{selectedRecord.summary}</Text>
            <View style={styles.detailFooter}>
              <SymbolIcon name="person.2" size={12} color={colors.textDim} />
              <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
                涉及：{selectedRecord.students.join('、')}
              </Text>
              {selectedRecord.rawEvent && onSelectEvent ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onSelectEvent(selectedRecord.rawEvent!)}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    编辑 / 历史 →
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zoomGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolBtn: {
    width: 30,
    height: 28,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomText: {
    minWidth: 40,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  toolChip: {
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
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
  viewport: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    minHeight: 240,
  },
  emptyWrap: {
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 200,
  },
  graphNode: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    justifyContent: 'center',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  detailFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  relatedItem: {
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  relatedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
