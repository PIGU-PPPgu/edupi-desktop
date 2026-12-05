import { type Href, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import {
  fetchCoreCatalog,
  type CoreSkillItem,
  type ThinkingLevel,
  type ToolPreset,
  type WorkspaceMcpServerRecord,
  type WorkspaceSkillRecord,
} from '@/api';
import { useSession } from '@/state/session';
import {
  useDeleteMcpServerMutation,
  useDeleteSkillMutation,
  useDiscoverMcpToolsMutation,
  useHarnessQuery,
  useSetThinkingLevelMutation,
  useSetToolPresetMutation,
  useToggleMcpServerMutation,
  useToggleSkillMutation,
  useUpsertMcpServerMutation,
  useUpsertSkillMutation,
} from '@/state/queries';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  MarkdownText,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface HarnessSkillsMcpSheetProps {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'tools' | 'skills' | 'core47' | 'mcp';
}

const MCP_PRESETS = [
  {
    id: 'preset-deepwiki',
    name: 'DeepWiki',
    url: 'https://mcp.deepwiki.com/mcp',
    desc: '免密钥查询 GitHub 开源仓库架构与文档',
  },
  {
    id: 'preset-context7',
    name: 'Context7',
    url: 'https://mcp.context7.com/mcp',
    desc: '实时检索最新框架与学科工具官方文档',
  },
  {
    id: 'preset-exa',
    name: 'Exa Search',
    url: 'https://mcp.exa.ai/mcp',
    desc: '高质量语义联网搜索与资料查证',
  },
] as const;

export function HarnessSkillsMcpSheet({
  visible,
  onClose,
  initialTab = 'tools',
}: HarnessSkillsMcpSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const router = useRouter();
  const { showToast } = useToast();
  const wslh = useWslhSession();
  const harnessQuery = useHarnessQuery(visible);
  const setPresetMutation = useSetToolPresetMutation();
  const setThinkingMutation = useSetThinkingLevelMutation();
  const upsertSkillMutation = useUpsertSkillMutation();
  const toggleSkillMutation = useToggleSkillMutation();
  const deleteSkillMutation = useDeleteSkillMutation();
  const upsertMcpMutation = useUpsertMcpServerMutation();
  const discoverMcpMutation = useDiscoverMcpToolsMutation();
  const toggleMcpMutation = useToggleMcpServerMutation();
  const deleteMcpMutation = useDeleteMcpServerMutation();

  const [tab, setTab] = useState<'tools' | 'skills' | 'core47' | 'mcp'>(initialTab);
  const [coreSkills, setCoreSkills] = useState<CoreSkillItem[]>([]);
  const [coreCategories, setCoreCategories] = useState<string[]>(['全部']);
  const [coreCat, setCoreCat] = useState('全部');
  const [coreSearch, setCoreSearch] = useState('');
  const [inspectSkill, setInspectSkill] = useState<WorkspaceSkillRecord | null>(null);

  useEffect(() => {
    if (!visible || !workspaceId) return;
    void fetchCoreCatalog(workspaceId)
      .then((res) => {
        setCoreSkills(res.skills || []);
        setCoreCategories(res.categories || ['全部']);
      })
      .catch(() => {});
  }, [visible, workspaceId]);
  const [addSkillOpen, setAddSkillOpen] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillContent, setSkillContent] = useState('');

  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpToken, setMcpToken] = useState('');
  const [discoveringId, setDiscoveringId] = useState<string | null>(null);

  const harness = harnessQuery.data;
  const skills = harness?.skills ?? [];
  const mcpServers = harness?.mcp_servers ?? [];
  const builtinTools = harness?.builtin_tools ?? [];
  const wslhTools = harness?.wslh_tools ?? [];
  const desktopOnlyTools = harness?.desktop_only_tools ?? [];

  const handlePresetChange = async (next: ToolPreset) => {
    try {
      await setPresetMutation.mutateAsync(next);
      triggerSuccessHaptic();
      showToast('工具预设已保存', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '切换失败', 'error');
    }
  };

  const handleThinkingChange = async (next: ThinkingLevel) => {
    try {
      await setThinkingMutation.mutateAsync(next);
      triggerSuccessHaptic();
      showToast('模型思考深度已保存', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleSaveSkill = async () => {
    if (!skillName.trim() || !skillContent.trim()) {
      triggerErrorHaptic();
      showToast('请填写技能名称与规范正文', 'warning');
      return;
    }
    try {
      await upsertSkillMutation.mutateAsync({
        name: skillName.trim(),
        description: skillDesc.trim() || '自定义教学技能',
        content: skillContent.trim(),
      });
      triggerSuccessHaptic();
      showToast('已保存教学技能', 'success');
      setAddSkillOpen(false);
      setSkillName('');
      setSkillDesc('');
      setSkillContent('');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleDeleteSkill = (skill: WorkspaceSkillRecord) => {
    Alert.alert('删除技能', `确认删除「${skill.name}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteSkillMutation.mutateAsync(skill.skill_id);
              setInspectSkill(null);
              triggerSuccessHaptic();
              showToast('已删除技能', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const handleAddMcp = async (preset?: (typeof MCP_PRESETS)[number]) => {
    const targetName = preset ? preset.name : mcpName.trim();
    const targetUrl = preset ? preset.url : mcpUrl.trim();
    if (!targetName || !targetUrl) {
      triggerErrorHaptic();
      showToast('请填写 MCP 名称与 HTTPS 地址', 'warning');
      return;
    }
    try {
      const res = await upsertMcpMutation.mutateAsync({
        serverId: preset?.id,
        name: targetName,
        url: targetUrl,
        bearerToken: preset ? undefined : mcpToken.trim() || undefined,
        source: preset ? 'preset' : 'custom',
        discover: true,
      });
      triggerSuccessHaptic();
      const count = res.server?.tool_count ?? 0;
      if (res.server?.last_error) {
        showToast(`已保存，但探测受限：${res.server.last_error.slice(0, 60)}`, 'warning');
      } else {
        showToast(`已接入 ${targetName}（发现 ${count} 个工具）`, 'success');
      }
      if (!preset) {
        setAddMcpOpen(false);
        setMcpName('');
        setMcpUrl('');
        setMcpToken('');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '接入 MCP 失败', 'error');
    }
  };

  const handleDiscoverMcp = async (srv: WorkspaceMcpServerRecord) => {
    setDiscoveringId(srv.server_id);
    try {
      const res = await discoverMcpMutation.mutateAsync(srv.server_id);
      triggerSuccessHaptic();
      showToast(`已刷新 ${srv.name}：发现 ${res.tool_count} 个工具`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '探测失败', 'error');
    } finally {
      setDiscoveringId(null);
    }
  };

  const handleDeleteMcp = (srv: WorkspaceMcpServerRecord) => {
    Alert.alert('移除 MCP 服务', `确认移除「${srv.name}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '移除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteMcpMutation.mutateAsync(srv.server_id);
              triggerSuccessHaptic();
              showToast('已移除 MCP 服务', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '移除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const activeSubView = inspectSkill ? 'inspect' : addSkillOpen ? 'addSkill' : addMcpOpen ? 'addMcp' : 'main';
  const clearSubViews = () => {
    setInspectSkill(null);
    setAddSkillOpen(false);
    setAddMcpOpen(false);
  };

  const sheetTitle =
    activeSubView === 'inspect'
      ? inspectSkill?.name || 'Skill 详情'
      : activeSubView === 'addSkill'
        ? '新建教学 Skill'
        : activeSubView === 'addMcp'
          ? '接入 HTTPS MCP 服务'
          : 'Agent Harness · Skills 与 MCP';

  const sheetTrailingLabel =
    activeSubView === 'inspect'
      ? '返回列表'
      : activeSubView === 'addSkill'
        ? upsertSkillMutation.isPending
          ? '保存中…'
          : '保存'
        : activeSubView === 'addMcp'
          ? upsertMcpMutation.isPending
            ? '探测中…'
            : '保存'
          : harnessQuery.isRefetching
            ? '刷新中…'
            : '刷新';

  const sheetTrailingDisabled =
    activeSubView === 'addSkill'
      ? upsertSkillMutation.isPending
      : activeSubView === 'addMcp'
        ? upsertMcpMutation.isPending
        : activeSubView === 'main' && harnessQuery.isRefetching;

  return (
    <Sheet
      visible={visible}
      title={sheetTitle}
      onClose={() => {
        if (activeSubView !== 'main') {
          clearSubViews();
        } else {
          onClose();
        }
      }}
      trailingLabel={sheetTrailingLabel}
      trailingDisabled={sheetTrailingDisabled}
      onTrailingPress={() => {
        if (activeSubView === 'inspect') {
          setInspectSkill(null);
        } else if (activeSubView === 'addSkill') {
          void handleSaveSkill();
        } else if (activeSubView === 'addMcp') {
          void handleAddMcp();
        } else {
          void harnessQuery.refetch();
        }
      }}>
      {activeSubView === 'inspect' && inspectSkill ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setInspectSkill(null);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回列表
            </Text>
          </Pressable>
          {inspectSkill.description ? (
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              {inspectSkill.description}
            </Text>
          ) : null}
          <Card>
            <MarkdownText content={inspectSkill.content} />
          </Card>
          {inspectSkill.source !== 'builtin' ? (
            <Button
              title="删除此技能"
              variant="destructive"
              icon="trash"
              onPress={() => handleDeleteSkill(inspectSkill)}
              fullWidth
            />
          ) : null}
        </View>
      ) : activeSubView === 'addSkill' ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setAddSkillOpen(false);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回技能列表
            </Text>
          </Pressable>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>技能名称</Text>
            <TextInput
              value={skillName}
              onChangeText={setSkillName}
              placeholder="例如：数学压轴题分步讲评规范"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>触发场景简介</Text>
            <TextInput
              value={skillDesc}
              onChangeText={setSkillDesc}
              placeholder="什么时候让 AI 自动加载此 Skill"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>SKILL.md 规范正文</Text>
            <TextInput
              value={skillContent}
              onChangeText={setSkillContent}
              multiline
              textAlignVertical="top"
              placeholder="写出步骤要求、输出结构与检查清单…"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.textArea,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <Button
            title={upsertSkillMutation.isPending ? '正在保存…' : '保存 Skill'}
            loading={upsertSkillMutation.isPending}
            onPress={() => void handleSaveSkill()}
            fullWidth
            size="lg"
          />
        </View>
      ) : activeSubView === 'addMcp' ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setAddMcpOpen(false);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回 MCP 列表
            </Text>
          </Pressable>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>服务名称</Text>
            <TextInput
              value={mcpName}
              onChangeText={setMcpName}
              placeholder="例如：教研题库 MCP"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>MCP Endpoint URL</Text>
            <TextInput
              value={mcpUrl}
              onChangeText={setMcpUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://example.com/mcp"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              Bearer Token（可选，仅安全保存在服务端）
            </Text>
            <TextInput
              value={mcpToken}
              onChangeText={setMcpToken}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="若服务无需鉴权请留空"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
          </View>
          <Button
            title={upsertMcpMutation.isPending ? '正在接入并探测工具…' : '保存并探测工具'}
            loading={upsertMcpMutation.isPending}
            onPress={() => void handleAddMcp()}
            fullWidth
            size="lg"
          />
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <SegmentedControl<'tools' | 'skills' | 'core47' | 'mcp'>
            value={tab}
            onChange={setTab}
            options={[
              {
                value: 'tools',
                label: '工具',
                badge: builtinTools.length + (wslh.linked ? wslhTools.length : 0),
              },
              { value: 'skills', label: '空间', badge: skills.filter((s) => s.enabled).length },
              { value: 'core47', label: 'Core47', badge: coreSkills.length || 47 },
              { value: 'mcp', label: 'MCP', badge: mcpServers.filter((m) => m.enabled).length },
            ]}
          />

          {harnessQuery.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={3} />
            </View>
          ) : tab === 'tools' ? (
            <View style={{ gap: spacing.lg }}>
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="工具权限预设" />
                <SegmentedControl<ToolPreset>
                  value={harness?.tool_preset || 'full'}
                  onChange={(next) => void handlePresetChange(next)}
                  options={[
                    { value: 'full', label: '全功能含 MCP' },
                    { value: 'teaching_only', label: '仅教学工具' },
                    { value: 'none', label: '纯对话' },
                  ]}
                />
              </View>

              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="默认思考深度" />
                <SegmentedControl<ThinkingLevel>
                  value={harness?.thinking_level || 'off'}
                  onChange={(next) => void handleThinkingChange(next)}
                  options={[
                    { value: 'off', label: '关闭' },
                    { value: 'low', label: '低' },
                    { value: 'medium', label: '中' },
                    { value: 'high', label: '高' },
                  ]}
                />
              </View>

              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`云端实时工具（${builtinTools.length}）`} />
                <GroupedList variant="flat">
                  {builtinTools.map((tool) => (
                    <Row
                      key={tool.name}
                      title={tool.label}
                      subtitle={tool.description || tool.name}
                      trailing={<Pill label={tool.category || '云端'} tone="neutral" />}
                    />
                  ))}
                </GroupedList>
              </View>

              {wslhTools.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader
                    title={`万事留痕班务工具（${wslhTools.length}） · ${wslh.linked ? `已接入 ${wslh.activeClassName || ''}` : '未绑定'}`}
                  />
                  <GroupedList
                    variant="flat"
                    footer={
                      wslh.linked
                        ? '只读工具按轮次临时透传安全凭证；所有写操作均由 AI 生成确认卡片，需老师手动点击「确认写入万事留痕」才执行。'
                        : '在「积累 → 万事留痕班务引擎」绑定后，AI 对话将自动解锁这 12 项班务读写工具。'
                    }>
                    {wslhTools.map((tool) => (
                      <Row
                        key={tool.name}
                        title={tool.label}
                        subtitle={tool.description}
                        trailing={
                          <Pill
                            label={tool.mode === 'read' ? '只读查询' : '人工确认写入'}
                            tone={wslh.linked && tool.mode === 'propose_write' ? 'accent' : 'neutral'}
                          />
                        }
                      />
                    ))}
                  </GroupedList>
                </View>
              ) : null}

              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`电脑端专属能力（${desktopOnlyTools.length}）`} />
                <GroupedList
                  variant="flat"
                  footer="当顶部工作区切换到「电脑端」且 Mac 在线时，以上本地能力自动解锁。">
                  {desktopOnlyTools.map((tool) => (
                    <Row
                      key={tool.name}
                      title={tool.label}
                      subtitle={tool.reason}
                      trailing={<Pill label="电脑端" tone="neutral" />}
                    />
                  ))}
                </GroupedList>
              </View>
            </View>
          ) : tab === 'skills' ? (
            <View style={{ gap: spacing.md }}>
              <Button
                title="新建自定义教学 Skill"
                icon="plus"
                onPress={() => setAddSkillOpen(true)}
                fullWidth
              />
              {skills.length > 0 ? (
                <GroupedList variant="flat">
                  {skills.map((skill) => (
                    <Row
                      key={skill.skill_id}
                      title={skill.name}
                      subtitle={skill.description || skill.skill_id}
                      subtitleLines={2}
                      onPress={() => {
                        triggerLightHaptic();
                        setInspectSkill(skill);
                      }}
                      trailing={
                        <View style={styles.switchWrap}>
                          <Pill
                            label={
                              skill.source === 'builtin'
                                ? '内置'
                                : skill.source === 'desktop_sync'
                                  ? '电脑同步'
                                  : '自定义'
                            }
                            tone="neutral"
                          />
                          <Switch
                            value={skill.enabled}
                            onValueChange={(val) =>
                              void toggleSkillMutation.mutateAsync({
                                skillId: skill.skill_id,
                                enabled: val,
                              })
                            }
                            trackColor={{ true: colors.accent, false: colors.borderStrong }}
                          />
                        </View>
                      }
                    />
                  ))}
                </GroupedList>
              ) : (
                <EmptyState icon="sparkles" title="暂无教学技能" />
              )}
            </View>
          ) : tab === 'mcp' ? (
            <View style={{ gap: spacing.lg }}>
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="一键接入常用远程 MCP" />
                <GroupedList variant="flat">
                  {MCP_PRESETS.map((preset) => {
                    const installed = mcpServers.some(
                      (s) => s.server_id === preset.id || s.url === preset.url,
                    );
                    return (
                      <Row
                        key={preset.id}
                        title={preset.name}
                        subtitle={preset.desc}
                        trailing={
                          installed ? (
                            <Pill label="已接入" tone="accent" />
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              disabled={upsertMcpMutation.isPending}
                              onPress={() => void handleAddMcp(preset)}
                              style={[
                                styles.miniBtn,
                                { backgroundColor: colors.text, borderRadius: radii.sm },
                              ]}>
                              <Text
                                style={[
                                  typography.caption1,
                                  { color: colors.canvas, fontWeight: '600' },
                                ]}>
                                接入
                              </Text>
                            </Pressable>
                          )
                        }
                      />
                    );
                  })}
                </GroupedList>
              </View>

              <Button
                title="添加自定义 HTTPS MCP 服务"
                icon="plus"
                variant="secondary"
                onPress={() => setAddMcpOpen(true)}
                fullWidth
              />

              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`已配置 MCP（${mcpServers.length}）`} />
                {mcpServers.length > 0 ? (
                  <View style={{ gap: spacing.sm }}>
                    {mcpServers.map((srv) => {
                      const isHttp = srv.transport === 'http';
                      const toolNames = (srv.cached_tools || [])
                        .slice(0, 4)
                        .map((t) => t.name)
                        .join('、');
                      return (
                        <Card key={srv.server_id}>
                          <View style={{ gap: 8 }}>
                            <View style={styles.mcpHeader}>
                              <View style={{ flex: 1, gap: 2 }}>
                                <View style={styles.mcpTitleRow}>
                                  <Text style={[typography.headline, { color: colors.text }]}>
                                    {srv.name}
                                  </Text>
                                  <Pill
                                    label={isHttp ? `HTTP · ${srv.tool_count} 工具` : '仅电脑端 stdio'}
                                    tone={isHttp && srv.tool_count > 0 ? 'accent' : 'neutral'}
                                  />
                                </View>
                                {srv.url ? (
                                  <Text
                                    numberOfLines={1}
                                    style={[typography.caption1, { color: colors.textDim }]}>
                                    {srv.url}
                                  </Text>
                                ) : null}
                              </View>
                              <Switch
                                value={srv.enabled}
                                disabled={!isHttp}
                                onValueChange={(val) =>
                                  void toggleMcpMutation.mutateAsync({
                                    serverId: srv.server_id,
                                    enabled: val,
                                  })
                                }
                                trackColor={{ true: colors.accent, false: colors.borderStrong }}
                              />
                            </View>

                            {toolNames ? (
                              <Text
                                numberOfLines={2}
                                style={[typography.caption1, { color: colors.textMuted }]}>
                                工具：{toolNames}
                                {srv.tool_count > 4 ? ` 等 ${srv.tool_count} 项` : ''}
                              </Text>
                            ) : null}

                            {srv.last_error ? (
                              <Text style={[typography.caption1, { color: colors.danger }]}>
                                探测提示：{srv.last_error}
                              </Text>
                            ) : null}

                            <View style={styles.mcpActions}>
                              {isHttp ? (
                                <Pressable
                                  accessibilityRole="button"
                                  disabled={discoveringId === srv.server_id}
                                  onPress={() => void handleDiscoverMcp(srv)}>
                                  <Text
                                    style={[
                                      typography.caption1,
                                      { color: colors.accent, fontWeight: '600' },
                                    ]}>
                                    {discoveringId === srv.server_id ? '探测中…' : '探测工具'}
                                  </Text>
                                </Pressable>
                              ) : null}
                              <Pressable
                                accessibilityRole="button"
                                onPress={() => handleDeleteMcp(srv)}>
                                <Text style={[typography.caption1, { color: colors.danger }]}>
                                  移除
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        </Card>
                      );
                    })}
                  </View>
                ) : (
                  <EmptyState
                    icon="link"
                    title="尚未接入远程 MCP"
                    message="点击上方快捷预设即可在云端实时调用外部检索与工具服务。"
                  />
                )}
              </View>
            </View>
          ) : null}
          {tab === 'core47' ? (
            <View style={{ gap: spacing.md }}>
              <TextInput
                value={coreSearch}
                onChangeText={setCoreSearch}
                placeholder="搜索 47 项 Core 官方教学技能（如：家长会、评语、座位、几何）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {coreCategories.map((cat) => {
                  const active = coreCat === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCoreCat(cat)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: radii.pill,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                      }}>
                      <Text style={[typography.caption1, { color: active ? colors.accent : colors.text }]}>
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ gap: spacing.xs }}>
                {coreSkills
                  .filter((sk) => {
                    if (coreCat !== '全部' && sk.category !== coreCat) return false;
                    const q = coreSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${sk.id} ${sk.name} ${sk.description} ${sk.category}`.toLowerCase().includes(q);
                  })
                  .map((sk) => (
                    <Card key={sk.id} variant="soft" padding="md">
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                          {sk.name}
                        </Text>
                        <Pill label={sk.category} tone="neutral" size="sm" />
                      </View>
                      <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]} numberOfLines={2}>
                        {sk.description}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.xs }}>
                        <Button
                          title="在对话中使用"
                          size="sm"
                          onPress={() => {
                            onClose();
                            router.push({
                              pathname: '/chat',
                              params: {
                                prompt: `请先调用 edupi_core_skills(action="read", skill_id="${sk.id}") 读取「${sk.name}」规范，然后结合我当前班级数据帮我完成这项任务。`,
                              },
                            } as unknown as Href);
                          }}
                        />
                        <Button
                          title="查看规范"
                          size="sm"
                          variant="secondary"
                          onPress={() =>
                            setInspectSkill({
                              skill_id: sk.id,
                              name: sk.name,
                              description: sk.description,
                              content: sk.guide,
                              enabled: true,
                              source: 'builtin',
                              updated_at: '',
                            })
                          }
                        />
                      </View>
                    </Card>
                  ))}
              </View>
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  switchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  mcpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mcpTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  mcpActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    marginTop: 2,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 132,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
