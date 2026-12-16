// Global Spotlight-style Instant Search across Students, Tasks, Materials, Memories, Chats & 47 Core Skills (M43)
// Zero network wait on keystroke — searches local React Query caches instantaneously!
import { type Href, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { fetchCoreCatalog, type CoreSkillItem } from '@/api';
import {
  useChatSessionsQuery,
  useDashboardData,
  useMaterialsQuery,
  useMemoriesQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  EmptyState,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
} from '@/ui';
import {
  appendRecentSearch,
  splitHighlightSegments,
  type GlobalSearchScope,
} from '@/utils/searchHistoryHelpers';

const SEARCH_HISTORY_KEY = 'edupi_global_search_history_v1';

export interface GlobalSearchSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelectTask?: (taskId: string) => void;
}

export function GlobalSearchSheet({
  visible,
  onClose,
  onSelectTask,
}: GlobalSearchSheetProps) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<GlobalSearchScope>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [coreSkills, setCoreSkills] = useState<CoreSkillItem[]>([]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void SecureStore.getItemAsync(SEARCH_HISTORY_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setRecentSearches(
            parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0),
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible]);

  const recordSearchTerm = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = appendRecentSearch(prev, clean, 6);
      void SecureStore.setItemAsync(SEARCH_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const { students, tasks, timetable, calendar } = useDashboardData();
  const materialsQuery = useMaterialsQuery(visible);
  const memoriesQuery = useMemoriesQuery(visible);
  const sessionsQuery = useChatSessionsQuery(visible);

  useEffect(() => {
    if (!visible || !workspaceId || coreSkills.length > 0) return;
    let cancelled = false;
    void fetchCoreCatalog(workspaceId)
      .then((res) => {
        if (!cancelled && Array.isArray(res.skills)) setCoreSkills(res.skills);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [coreSkills.length, visible, workspaceId]);

  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!q) {
      return {
        students: students.slice(0, 4),
        tasks: tasks.filter((t) => t.stage !== 'done').slice(0, 4),
        sessions: (sessionsQuery.data?.sessions ?? []).slice(0, 3),
        materials: (materialsQuery.data ?? []).slice(0, 3),
        memories: (memoriesQuery.data ?? []).slice(0, 2),
        skills: coreSkills.slice(0, 4),
        schedule: [] as { id: string; title: string; subtitle: string }[],
      };
    }

    const hitStudents = students
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.class_name || '').toLowerCase().includes(q) ||
          (s.profile?.traits || []).some((tr) => String(tr).toLowerCase().includes(q)),
      )
      .slice(0, 8);

    const hitTasks = tasks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.note || '').toLowerCase().includes(q),
      )
      .slice(0, 6);

    const hitSessions = (sessionsQuery.data?.sessions ?? [])
      .filter(
        (s) =>
          (s.title || '').toLowerCase().includes(q) ||
          (s.last_message_preview || '').toLowerCase().includes(q),
      )
      .slice(0, 5);

    const hitMaterials = (materialsQuery.data ?? [])
      .filter(
        (m) =>
          (m.title || '').toLowerCase().includes(q) ||
          (m.subject || '').toLowerCase().includes(q) ||
          (m.kind || '').toLowerCase().includes(q),
      )
      .slice(0, 5);

    const hitMemories = (memoriesQuery.data ?? [])
      .filter(
        (m) =>
          (m.content || '').toLowerCase().includes(q) ||
          (m.category || '').toLowerCase().includes(q),
      )
      .slice(0, 5);

    const hitSkills = coreSkills
      .filter(
        (sk) =>
          sk.name.toLowerCase().includes(q) ||
          sk.description.toLowerCase().includes(q) ||
          sk.category.toLowerCase().includes(q),
      )
      .slice(0, 6);

    const hitSchedule = [
      ...timetable
        .filter(
          (slot) =>
            (slot.subject || '').toLowerCase().includes(q) ||
            (slot.class_name || '').toLowerCase().includes(q),
        )
        .map((slot) => ({
          id: `tt-${slot.id}`,
          title: `${slot.subject || '课程'}${slot.class_name ? ` · ${slot.class_name}` : ''}`,
          subtitle: `周${slot.day_of_week ?? ''} 第${slot.period ?? ''}节`,
        })),
      ...calendar
        .filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.notes || '').toLowerCase().includes(q),
        )
        .map((c) => ({
          id: `cal-${c.id}`,
          title: c.name,
          subtitle: c.date || '校历日程',
        })),
    ].slice(0, 5);

    return {
      students: hitStudents,
      tasks: hitTasks,
      sessions: hitSessions,
      materials: hitMaterials,
      memories: hitMemories,
      skills: hitSkills,
      schedule: hitSchedule,
    };
  }, [calendar, coreSkills, materialsQuery.data, memoriesQuery.data, q, sessionsQuery.data?.sessions, students, tasks, timetable]);

  const totalCount =
    results.students.length +
    results.tasks.length +
    results.sessions.length +
    results.materials.length +
    results.memories.length +
    results.skills.length +
    results.schedule.length;

  const scopePills: { key: GlobalSearchScope; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: totalCount },
    { key: 'students', label: '学生', count: results.students.length },
    { key: 'tasks', label: '任务', count: results.tasks.length },
    { key: 'skills', label: '技能', count: results.skills.length },
    { key: 'sessions', label: '对话', count: results.sessions.length },
    { key: 'schedule', label: '课表', count: results.schedule.length },
    { key: 'materials', label: '材料', count: results.materials.length },
  ];

  const showScope = (key: GlobalSearchScope) => scope === 'all' || scope === key;

  const scopedCount =
    scope === 'all'
      ? totalCount
      : scopePills.find((p) => p.key === scope)?.count ?? 0;

  const navigate = (href: Href) => {
    if (q) recordSearchTerm(query);
    triggerLightHaptic();
    onClose();
    router.push(href);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="全局极速搜索" scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon name="magnifyingglass" size={16} color={colors.accent} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => recordSearchTerm(query)}
            autoFocus
            returnKeyType="search"
            placeholder="搜学生、待办、课表、材料、历史对话、47 项技能…"
            placeholderTextColor={colors.textDim}
            style={[typography.body, { color: colors.text, flex: 1, paddingVertical: 10 }]}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <SymbolIcon name="xmark.circle.fill" size={16} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>

        {/* M118: Category Scope Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}>
          {scopePills.map((item) => {
            const active = scope === item.key;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setScope(item.key);
                }}
                style={[
                  styles.scopePill,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accentBorder : colors.separator,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: active ? colors.accent : colors.textMuted,
                      fontWeight: active ? '700' : '500',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {q && item.count > 0 ? `${item.label} ${item.count}` : item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!q ? (
          <View style={{ gap: 8 }}>
            {recentSearches.length > 0 ? (
              <View style={{ gap: 6 }}>
                <View style={styles.recentHeader}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                    最近搜索
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setRecentSearches([]);
                      void SecureStore.deleteItemAsync(SEARCH_HISTORY_KEY).catch(() => {});
                    }}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>清空</Text>
                  </Pressable>
                </View>
                <View style={styles.hintWrap}>
                  {recentSearches.map((term) => (
                    <Pressable
                      key={`rec-${term}`}
                      onPress={() => {
                        triggerLightHaptic();
                        setQuery(term);
                      }}
                      style={[
                        styles.hintChip,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.text }]}>{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.hintWrap}>
              {(['评语', '期中', '家长', '备课'] as const).map((kw) => (
                <Pressable
                  key={kw}
                  onPress={() => {
                    triggerLightHaptic();
                    setQuery(kw);
                    recordSearchTerm(kw);
                  }}
                  style={[
                    styles.hintChip,
                    { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.pill },
                  ]}>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>{kw}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.matchSummaryRow}>
            <Text style={[typography.caption2, { color: colors.textMuted }]}>
              {`关键词 `}
              {splitHighlightSegments(query.trim(), query.trim()).map((seg, i) => (
                <Text
                  key={`hl-${i}`}
                  style={{ color: seg.match ? colors.accent : colors.text, fontWeight: '700' }}>
                  {seg.text}
                </Text>
              ))}
              {` · 命中 ${scopedCount} 项`}
            </Text>
          </View>
        )}

        {scopedCount === 0 ? (
          <EmptyState
            icon="magnifyingglass"
            title={`没找到「${query.trim()}」`}
            message="试试直接问小派，它会跨档案和技能库帮你深挖。"
            actionLabel="直接去问小派"
            onAction={() =>
              navigate({
                pathname: '/chat',
                params: { prompt: `请帮我在工作区中检索并梳理与「${query.trim()}」相关的全部信息。` },
              } as unknown as Href)
            }
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {showScope('students') && results.students.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `学生档案 (${results.students.length})` : '常用学生'} />
                <GroupedList variant="flat">
                  {results.students.map((st) => (
                    <Row
                      key={st.student_id}
                      title={st.name}
                      subtitle={st.class_name || '未分班'}
                      icon="person.crop.circle"
                      chevron
                      onPress={() => navigate(`/student/${encodeURIComponent(st.student_id)}` as Href)}
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {showScope('tasks') && results.tasks.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `教学任务 (${results.tasks.length})` : '待处理任务'} />
                <GroupedList variant="flat">
                  {results.tasks.map((t) => (
                    <Row
                      key={t.task_id}
                      title={t.title}
                      subtitle={t.due_date ? `截止 ${t.due_date}` : t.note || undefined}
                      icon="checklist"
                      trailing={<Pill label={t.stage === 'done' ? '已完成' : '进行中'} tone={t.stage === 'done' ? 'neutral' : 'accent'} size="sm" />}
                      chevron
                      onPress={() => {
                        triggerLightHaptic();
                        onClose();
                        if (onSelectTask) {
                          onSelectTask(t.task_id);
                        } else {
                          router.push('/(tabs)/tasks' as Href);
                        }
                      }}
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {showScope('skills') && results.skills.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `Core 教学技能 (${results.skills.length})` : '热门 Core 技能'} />
                <GroupedList variant="flat">
                  {results.skills.map((sk) => (
                    <Row
                      key={sk.id}
                      title={sk.name}
                      subtitle={sk.description}
                      subtitleLines={1}
                      icon={'sparkles' as SFSymbol}
                      iconTone="accent"
                      trailing={<Pill label={sk.category} tone="neutral" size="sm" />}
                      chevron
                      onPress={() =>
                        navigate({
                          pathname: '/chat',
                          params: {
                            prompt: `请使用 Core 教学技能「${sk.name}」（skill: ${sk.slug}）帮我处理当前教学任务。`,
                          },
                        } as unknown as Href)
                      }
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {showScope('sessions') && results.sessions.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `历史对话 (${results.sessions.length})` : '最近对话'} />
                <GroupedList variant="flat">
                  {results.sessions.map((s) => (
                    <Row
                      key={s.session_id}
                      title={s.title || 'AI 协作会话'}
                      subtitle={s.last_message_preview || undefined}
                      subtitleLines={1}
                      icon="bubble.left.and.bubble.right"
                      chevron
                      onPress={() =>
                        navigate({
                          pathname: '/chat',
                          params: { sessionId: s.session_id },
                        } as unknown as Href)
                      }
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {showScope('schedule') && results.schedule.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`课表与校历 (${results.schedule.length})`} />
                <GroupedList variant="flat">
                  {results.schedule.map((sc) => (
                    <Row
                      key={sc.id}
                      title={sc.title}
                      subtitle={sc.subtitle}
                      icon="calendar"
                      chevron
                      onPress={() => navigate('/schedule' as Href)}
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {showScope('materials') && results.materials.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `教学材料 (${results.materials.length})` : '最近材料'} />
                <GroupedList variant="flat">
                  {results.materials.map((m) => (
                    <Row
                      key={m.material_id}
                      title={m.title}
                      subtitle={[m.kind, m.subject].filter(Boolean).join(' · ') || undefined}
                      icon="doc.text"
                      chevron
                      onPress={() =>
                        navigate({
                          pathname: '/chat',
                          params: { prompt: `请结合我工作区里的材料「${m.title}」，帮我整理要点或生成衍生教学内容。` },
                        } as unknown as Href)
                      }
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {scope === 'all' && results.memories.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={q ? `教学记忆 (${results.memories.length})` : '工作区记忆'} />
                <GroupedList variant="flat">
                  {results.memories.map((mem) => (
                    <Row
                      key={mem.memory_id}
                      title={mem.content}
                      subtitle={mem.category}
                      subtitleLines={1}
                      icon="brain"
                      chevron
                      onPress={() => navigate('/(tabs)/workbench' as Href)}
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {q ? (
              <GroupedList variant="flat">
                <Row
                  title={`免登录全网搜公开真题：「${query.trim()}」`}
                  subtitle="直达公开搜题与组卷台或让小派检索变式题"
                  icon="globe.asia.australia.fill"
                  iconTone="accent"
                  chevron
                  onPress={() =>
                    navigate({
                      pathname: '/chat',
                      params: {
                        prompt: `请免登录全网公开检索关于「${query.trim()}」的 4 道典型真题与解析。`,
                        autoSend: '1',
                      },
                    } as unknown as Href)
                  }
                />
              </GroupedList>
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  hintWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hintChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scopePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  matchSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
