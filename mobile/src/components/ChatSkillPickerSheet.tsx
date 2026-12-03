// Quick Chat Skill & Capability Package Picker (M43)
// Surfaces all 47 real Core teaching skills + 4 official Core capability packages directly inside Chat composer!
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchCoreCatalog,
  type CoreCapabilityPackageItem,
  type CoreSkillItem,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  Pill,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';

export interface ChatSkillPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelectPrompt: (prompt: string, sendNow?: boolean) => void;
}

const CATEGORY_ALL = '全部';

export function ChatSkillPickerSheet({
  visible,
  onClose,
  onSelectPrompt,
}: ChatSkillPickerSheetProps) {
  const router = useRouter();
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();

  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'skills' | 'packages'>('skills');
  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState(CATEGORY_ALL);
  const [skills, setSkills] = useState<CoreSkillItem[]>([]);
  const [packages, setPackages] = useState<CoreCapabilityPackageItem[]>([]);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const res = await fetchCoreCatalog(workspaceId);
      setSkills(Array.isArray(res.skills) ? res.skills : []);
      setPackages(Array.isArray(res.capabilities) ? res.capabilities : []);
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!visible || skills.length > 0) return;
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, skills.length, visible]);

  const categories = useMemo(() => {
    const set = new Set<string>([CATEGORY_ALL]);
    for (const s of skills) {
      if (s.category) set.add(s.category);
    }
    return [...set];
  }, [skills]);

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (selectedCat !== CATEGORY_ALL && s.category !== selectedCat) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [query, selectedCat, skills]);

  const filteredPackages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return packages;
    return packages.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q) ||
        p.capability_id.toLowerCase().includes(q),
    );
  }, [packages, query]);

  const handlePickSkill = (sk: CoreSkillItem, sendNow: boolean) => {
    triggerSuccessHaptic();
    const prompt = `请使用 Core 教学技能「${sk.name}」（skill: ${sk.slug}），结合我的教学工作区数据帮我完成这项工作。如果需要先确认班级、学科或日期，请简短问我 1~2 个关键问题后直接产出。`;
    onClose();
    onSelectPrompt(prompt, sendNow);
  };

  const handlePickPackage = (pkg: CoreCapabilityPackageItem) => {
    triggerSuccessHaptic();
    const prompt = `请调用官方 Core 能力包「${pkg.title}」（capability_id: ${pkg.capability_id}），基于工作区已有真实记录生成结构化草稿与证据缺口清单（不自动外发）。`;
    onClose();
    onSelectPrompt(prompt, true);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Core 技能与能力包速选" scrollable>
      <View style={{ gap: spacing.sm, paddingBottom: spacing.xl }}>
        {/* Direct jump to categorized Document Template Library */}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerLightHaptic();
            onClose();
            router.push('/templates' as Href);
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            borderRadius: radii.md,
            backgroundColor: colors.surface,
            gap: 8,
          }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <SymbolIcon name="doc.richtext" size={16} color={colors.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                我的文档模板库（学案 / 作业 / 试卷）
              </Text>
              <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                纯黑白印刷、纯空行留白与默认模板管理
              </Text>
            </View>
          </View>
          <SymbolIcon name="chevron.right" size={13} color={colors.textDim} />
        </Pressable>

        {/* Search Input */}
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon name="magnifyingglass" size={14} color={colors.textDim} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索 47 项教学技能或 4 大能力包（如：评语、备课、家长会）"
            placeholderTextColor={colors.textDim}
            style={[typography.footnote, { color: colors.text, flex: 1, paddingVertical: 8 }]}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <SymbolIcon name="xmark.circle.fill" size={14} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>

        {/* Tab switch: 47 Skills vs 4 Capability Packages */}
        <View style={styles.tabRow}>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              setTab('skills');
            }}
            style={[
              styles.tabPill,
              {
                backgroundColor: tab === 'skills' ? colors.accentSoft : colors.surfaceSoft,
                borderColor: tab === 'skills' ? colors.accent : colors.border,
                borderRadius: radii.pill,
              },
            ]}>
            <Text
              style={[
                typography.caption1,
                {
                  color: tab === 'skills' ? colors.accent : colors.textMuted,
                  fontWeight: '600',
                },
              ]}>
              47 项教学技能 ({filteredSkills.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              setTab('packages');
            }}
            style={[
              styles.tabPill,
              {
                backgroundColor: tab === 'packages' ? colors.accentSoft : colors.surfaceSoft,
                borderColor: tab === 'packages' ? colors.accent : colors.border,
                borderRadius: radii.pill,
              },
            ]}>
            <Text
              style={[
                typography.caption1,
                {
                  color: tab === 'packages' ? colors.accent : colors.textMuted,
                  fontWeight: '600',
                },
              ]}>
              4 大官方能力包 ({filteredPackages.length})
            </Text>
          </Pressable>
        </View>

        {/* Category Filter Chips for Skills */}
        {tab === 'skills' && categories.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
            {categories.map((cat) => {
              const active = selectedCat === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => {
                    triggerLightHaptic();
                    setSelectedCat(cat);
                  }}
                  style={[
                    styles.catChip,
                    {
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: active ? colors.canvas : colors.textMuted,
                        fontWeight: active ? '600' : '500',
                      },
                    ]}>
                    {cat}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {loading && skills.length === 0 ? (
          <View style={{ paddingVertical: 32, alignItems: 'center' }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : tab === 'skills' ? (
          filteredSkills.length > 0 ? (
            <View style={{ gap: 8 }}>
              {filteredSkills.map((sk) => (
                <Card key={sk.id} variant="soft" padding="sm">
                  <View style={styles.cardTop}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                      {sk.name}
                    </Text>
                    <Pill label={sk.category} tone="neutral" size="sm" />
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[typography.caption1, { color: colors.textMuted, marginTop: 4, lineHeight: 17 }]}>
                    {sk.description}
                  </Text>
                  <View style={styles.actionRow}>
                    <Pressable
                      onPress={() => handlePickSkill(sk, false)}
                      style={[
                        styles.miniBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        填入输入框
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handlePickSkill(sk, true)}
                      style={[
                        styles.miniBtn,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, borderRadius: radii.sm },
                      ]}>
                      <SymbolIcon name="sparkles" size={11} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                        立即调用
                      </Text>
                    </Pressable>
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState icon="magnifyingglass" title="没找到匹配的技能" message="换个关键词试试，例如「备课」「评语」「家长」。" />
          )
        ) : filteredPackages.length > 0 ? (
          <View style={{ gap: 8 }}>
            {filteredPackages.map((pkg) => (
              <Card key={pkg.capability_id} variant="soft" padding="md">
                <View style={styles.cardTop}>
                  <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                    {pkg.title}
                  </Text>
                  <Pill label="不自动外发" tone="accent" size="sm" />
                </View>
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4, lineHeight: 18 }]}>
                  交付物：{(pkg.deliverables || []).map((d) => d.title).join(' · ') || '结构化草稿与缺口清单'}
                </Text>
                <Pressable
                  onPress={() => handlePickPackage(pkg)}
                  style={[
                    styles.pkgBtn,
                    { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, borderRadius: radii.md },
                  ]}>
                  <SymbolIcon name="bolt.fill" size={13} color={colors.accent} />
                  <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
                    一键在对话中执行该能力包
                  </Text>
                </Pressable>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState icon="cube.box" title="暂无匹配的能力包" />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
  },
  catChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  miniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pkgBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    marginTop: 10,
    borderWidth: 1,
  },
});
