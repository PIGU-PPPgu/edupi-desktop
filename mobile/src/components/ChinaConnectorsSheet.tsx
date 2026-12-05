import { type Href, useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  type ChinaConnectorCategory,
  type ChinaConnectorRecord,
} from '@/api';
import {
  useDeleteConnectorMutation,
  useExecuteConnectorActionMutation,
  useTestConnectorMutation,
  useToggleConnectorMutation,
  useUpsertConnectorMutation,
  useWorkspaceConnectorsQuery,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface ChinaConnectorsSheetProps {
  visible: boolean;
  onClose: () => void;
}

type FilterKey = 'all' | 'connected' | ChinaConnectorCategory;

const FILTER_TABS: readonly { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部生态' },
  { key: 'connected', label: '已连接' },
  { key: 'collab', label: '办公协作' },
  { key: 'notes', label: '知识笔记' },
  { key: 'docs', label: '文档云盘' },
  { key: 'campus', label: '校园出行' },
];

export function ChinaConnectorsSheet({ visible, onClose }: ChinaConnectorsSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();

  const connectorsQuery = useWorkspaceConnectorsQuery(visible);
  const upsertMutation = useUpsertConnectorMutation();
  const testMutation = useTestConnectorMutation();
  const toggleMutation = useToggleConnectorMutation();
  const deleteMutation = useDeleteConnectorMutation();
  const sendMutation = useExecuteConnectorActionMutation();

  const [filter, setFilter] = useState<FilterKey>('all');
  const [editing, setEditing] = useState<ChinaConnectorRecord | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [sendTestOnSave, setSendTestOnSave] = useState(false);

  const [quickSendTarget, setQuickSendTarget] = useState<ChinaConnectorRecord | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickBody, setQuickBody] = useState('');

  const payload = connectorsQuery.data;
  const connectors = useMemo(() => payload?.connectors ?? [], [payload?.connectors]);
  const desktopExtended = payload?.desktop_extended ?? [];
  const connectedCount = payload?.connected_count ?? 0;

  const filtered = useMemo(() => {
    if (filter === 'all') return connectors;
    if (filter === 'connected') return connectors.filter((c) => c.configured);
    return connectors.filter((c) => c.category === filter);
  }, [connectors, filter]);

  const openEditor = (item: ChinaConnectorRecord) => {
    triggerLightHaptic();
    const init: Record<string, string> = {};
    for (const f of item.fields) {
      init[f.key] = f.secret ? '' : item.masked_fields[f.key] || '';
    }
    setFieldValues(init);
    setSendTestOnSave(false);
    setEditing(item);
  };

  const handleSaveConnector = async () => {
    if (!editing) return;
    for (const f of editing.fields) {
      const val = (fieldValues[f.key] || '').trim();
      const alreadyHas = Boolean(editing.has_fields[f.key]);
      if (f.required && !val && !alreadyHas) {
        triggerErrorHaptic();
        showToast(`请填写 ${f.label}`, 'warning');
        return;
      }
    }
    try {
      const res = await upsertMutation.mutateAsync({
        connectorId: editing.connector_id,
        credentials: fieldValues,
        enabled: true,
        test: true,
        sendTestMessage: sendTestOnSave,
      });
      if (res.connector.last_status === 'error') {
        triggerErrorHaptic();
        showToast(`已保存，但连接校验失败：${res.connector.last_error || '请检查凭证'}`, 'warning');
      } else {
        triggerSuccessHaptic();
        showToast(res.test_summary || `已接入 ${editing.name}`, 'success');
      }
      setEditing(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleTestConnector = async (item: ChinaConnectorRecord, sendMsg = false) => {
    try {
      const res = await testMutation.mutateAsync({
        connectorId: item.connector_id,
        sendTestMessage: sendMsg,
      });
      triggerSuccessHaptic();
      showToast(res.summary || `${item.name} 连通正常`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '连接测试失败', 'error');
    }
  };

  const handleDeleteConnector = (item: ChinaConnectorRecord) => {
    Alert.alert('移除连接器配置', `确认清除「${item.name}」的云端凭证并停用？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteMutation.mutateAsync(item.connector_id);
              setEditing(null);
              triggerSuccessHaptic();
              showToast(`已移除 ${item.name}`, 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '移除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const handleQuickSend = async () => {
    if (!quickSendTarget) return;
    if (!quickBody.trim()) {
      showToast('请输入要发送的内容', 'warning');
      return;
    }
    try {
      const res = await sendMutation.mutateAsync({
        connectorId: quickSendTarget.connector_id,
        title: quickTitle.trim() || undefined,
        content: quickBody.trim(),
      });
      triggerSuccessHaptic();
      showToast(res.summary || '发送成功', 'success');
      setQuickSendTarget(null);
      setQuickTitle('');
      setQuickBody('');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发送失败', 'error');
    }
  };

  const closeMainOrSub = () => {
    if (editing) {
      setEditing(null);
      return;
    }
    if (quickSendTarget) {
      setQuickSendTarget(null);
      return;
    }
    onClose();
  };

  const sheetTitle = editing
    ? `配置 ${editing.name}`
    : quickSendTarget
      ? `发送到 ${quickSendTarget.name}`
      : '中国生态连接器';

  return (
    <Sheet
      visible={visible}
      title={sheetTitle}
      onClose={closeMainOrSub}
      trailingLabel={
        editing || quickSendTarget
          ? '返回列表'
          : connectorsQuery.isRefetching
            ? '刷新中…'
            : '刷新'
      }
      trailingDisabled={!editing && !quickSendTarget && connectorsQuery.isRefetching}
      onTrailingPress={() => {
        if (editing) {
          setEditing(null);
        } else if (quickSendTarget) {
          setQuickSendTarget(null);
        } else {
          void connectorsQuery.refetch();
        }
      }}>
      {editing ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setEditing(null);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回连接器列表
            </Text>
          </Pressable>

          <Card variant="soft" padding="sm">
            <View style={{ gap: 6 }}>
              <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                {editing.setup_hint}
              </Text>
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(editing.doc_url).catch(() => {})}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  查看官方获取凭证文档 →
                </Text>
              </Pressable>
            </View>
          </Card>

          {editing.fields.map((field) => {
            const existingMasked = editing.masked_fields[field.key];
            const alreadySavedSecret = field.secret && editing.has_fields[field.key];
            return (
              <View key={field.key} style={{ gap: 6 }}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    {field.label}
                    {field.required ? ' *' : ''}
                  </Text>
                  {alreadySavedSecret ? (
                    <Text style={[typography.caption2, { color: colors.success }]}>
                      已保存 ({existingMasked})，留空保持不变
                    </Text>
                  ) : null}
                </View>
                <TextInput
                  value={fieldValues[field.key] ?? ''}
                  onChangeText={(txt) =>
                    setFieldValues((prev) => ({ ...prev, [field.key]: txt }))
                  }
                  placeholder={alreadySavedSecret ? '输入新密钥以覆盖，留空则保留原配置' : field.placeholder}
                  placeholderTextColor={colors.textDim}
                  secureTextEntry={field.secret}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.textInput,
                    {
                      color: colors.text,
                      backgroundColor: colors.surface,
                      borderColor: colors.borderStrong,
                      borderRadius: radii.md,
                    },
                  ]}
                />
                {field.helper ? (
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {field.helper}
                  </Text>
                ) : null}
              </View>
            );
          })}

          {editing.auth_mode === 'webhook' ? (
            <View style={[styles.toggleRow, { borderTopColor: colors.separator }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  保存时顺便发送一条验证消息
                </Text>
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  关闭则只做格式校验，不会打扰群成员
                </Text>
              </View>
              <Switch
                value={sendTestOnSave}
                onValueChange={setSendTestOnSave}
                trackColor={{ true: colors.accent, false: colors.borderStrong }}
              />
            </View>
          ) : null}

          <View style={{ gap: spacing.xs, marginTop: 4 }}>
            <Button
              title={upsertMutation.isPending ? '保存并校验中…' : '保存并测试连通'}
              icon="checkmark.circle.fill"
              loading={upsertMutation.isPending}
              onPress={() => void handleSaveConnector()}
              fullWidth
              size="lg"
            />
            {editing.configured ? (
              <Button
                title="清除此连接器凭证"
                variant="destructive"
                loading={deleteMutation.isPending}
                onPress={() => handleDeleteConnector(editing)}
                fullWidth
              />
            ) : null}
          </View>
        </View>
      ) : quickSendTarget ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setQuickSendTarget(null);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回连接器列表
            </Text>
          </Pressable>

          {quickSendTarget.connector_id !== 'flomo' ? (
            <TextInput
              value={quickTitle}
              onChangeText={setQuickTitle}
              placeholder="标题（例如：七年级3班今日作业与提醒）"
              placeholderTextColor={colors.textDim}
              style={[
                styles.textInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.borderStrong,
                  borderRadius: radii.md,
                },
              ]}
            />
          ) : null}
          <TextInput
            value={quickBody}
            onChangeText={setQuickBody}
            multiline
            placeholder={
              quickSendTarget.connector_id === 'flomo'
                ? '输入课堂灵感、学生观察或课后反思（自动追加 #EduPi）…'
                : '输入要发送的通知内容（支持 Markdown）…'
            }
            placeholderTextColor={colors.textDim}
            style={[
              styles.textInput,
              styles.multilineInput,
              {
                color: colors.text,
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                borderRadius: radii.md,
              },
            ]}
          />
          <Button
            title={sendMutation.isPending ? '发送中…' : `确认发送到 ${quickSendTarget.name}`}
            icon="paperplane.fill"
            loading={sendMutation.isPending}
            onPress={() => void handleQuickSend()}
            fullWidth
            size="lg"
          />
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          {/* Compact Status Summary Banner */}
          <Card variant="soft" padding="sm">
            <View style={styles.bannerRow}>
              <View style={[styles.bannerIcon, { backgroundColor: colors.accentSoft }]}>
                <SymbolIcon name="link" size={16} color={colors.accent} weight="semibold" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  已启用 {connectedCount} / {connectors.length} 个云端连接器
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  凭证加密保存在云端空间；AI 调用外发通知时始终弹出确认卡由您审核发送。
                </Text>
              </View>
            </View>
          </Card>

          {/* Featured Zhixue Dual-Path Academic Data Connector — navigates to full-screen /zhixue (zero nested modals!) */}
          <Card
            variant="elevated"
            padding="sm"
            onPress={() => {
              triggerLightHaptic();
              onClose();
              setTimeout(() => {
                router.push('/zhixue' as Href);
              }, 140);
            }}>
            <View style={styles.cardTop}>
              <View
                style={[
                  styles.connectorIconBox,
                  { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                ]}>
                <SymbolIcon name="chart.bar.doc.horizontal.fill" size={16} color={colors.accent} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.titleLine}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    智学网 · 学情双通直连
                  </Text>
                  <Pill label="手机 + 桌面" tone="accent" />
                </View>
                <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                  支持手机内网页登录纯 HTTP 抓取，及电脑端自动上云；AI 直接诊断波动并出分层巩固卷。
                </Text>
              </View>
              <SymbolIcon name="chevron.right" size={13} color={colors.textDim} weight="semibold" />
            </View>
          </Card>

          {/* Category Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            {FILTER_TABS.map((item) => {
              const active = filter === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setFilter(item.key);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                      borderColor: active ? colors.text : colors.separator,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      {
                        color: active ? colors.canvas : colors.textMuted,
                        fontWeight: active ? '700' : '500',
                      },
                    ]}>
                    {item.label}
                    {item.key === 'connected' && connectedCount > 0 ? ` (${connectedCount})` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Connector Cards */}
          {connectorsQuery.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon="link.badge.plus"
              title={filter === 'connected' ? '尚未配置任何连接器' : '该分类暂无连接器'}
              message="点击「全部生态」挑选飞书、钉钉、企业微信、flomo、语雀或高德天气，几秒即可接入。"
              actionLabel={filter !== 'all' ? '查看全部生态' : undefined}
              onAction={filter !== 'all' ? () => setFilter('all') : undefined}
            />
          ) : (
            <View style={{ gap: spacing.sm }}>
              {filtered.map((item) => {
                const isOk = item.configured && item.enabled && item.last_status !== 'error';
                const hasErr = item.configured && item.last_status === 'error';
                return (
                  <Card
                    key={item.connector_id}
                    variant={isOk ? 'elevated' : 'surface'}
                    padding="sm"
                    onPress={() => openEditor(item)}>
                    <View style={{ gap: 8 }}>
                      <View style={styles.cardTop}>
                        <View
                          style={[
                            styles.connectorIconBox,
                            {
                              backgroundColor: isOk ? colors.accentSoft : colors.surfaceSoft,
                              borderRadius: radii.sm,
                            },
                          ]}>
                          <SymbolIcon
                            name={item.icon as SFSymbol}
                            size={16}
                            color={isOk ? colors.accent : colors.textMuted}
                          />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.titleLine}>
                            <Text
                              numberOfLines={1}
                              style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                              {item.name}
                            </Text>
                            <Pill label={item.category_label} tone="neutral" />
                          </View>
                          <Text
                            numberOfLines={2}
                            style={[typography.caption1, { color: colors.textMuted }]}>
                            {item.subtitle}
                          </Text>
                        </View>
                        {item.configured ? (
                          <Switch
                            value={item.enabled}
                            onValueChange={(val) =>
                              void toggleMutation.mutateAsync({
                                connectorId: item.connector_id,
                                enabled: val,
                              })
                            }
                            trackColor={{ true: colors.accent, false: colors.borderStrong }}
                          />
                        ) : (
                          <Pill label="去接入" tone="accent" />
                        )}
                      </View>

                      {/* Capabilities & Status Footer */}
                      <View style={styles.capRow}>
                        {item.capabilities.slice(0, 2).map((cap) => (
                          <View
                            key={cap}
                            style={[
                              styles.capTag,
                              { backgroundColor: colors.surfaceSoft, borderRadius: radii.xs },
                            ]}>
                            <Text style={[typography.caption2, { color: colors.textMuted }]}>
                              {cap}
                            </Text>
                          </View>
                        ))}
                      </View>

                      {item.configured ? (
                        <View style={[styles.statusFooter, { borderTopColor: colors.separator }]}>
                          <Text
                            numberOfLines={1}
                            style={[
                              typography.caption2,
                              {
                                flex: 1,
                                color: hasErr
                                  ? colors.danger
                                  : isOk
                                    ? colors.success
                                    : colors.textDim,
                              },
                            ]}>
                            {hasErr
                              ? `异常：${item.last_error || '请重新测试'}`
                              : typeof item.meta?.summary === 'string'
                                ? item.meta.summary
                                : item.enabled
                                  ? '已启用 · AI 对话可调用'
                                  : '已暂停'}
                          </Text>
                          <View style={styles.inlineBtns}>
                            {item.supports_send && item.enabled && !item.mcp_bridge ? (
                              <Pressable
                                accessibilityRole="button"
                                hitSlop={6}
                                onPress={() => {
                                  triggerLightHaptic();
                                  setQuickSendTarget(item);
                                  setQuickTitle('');
                                  setQuickBody('');
                                }}
                                style={[
                                  styles.miniAction,
                                  { backgroundColor: colors.accentSoft, borderRadius: radii.xs },
                                ]}>
                                <Text
                                  style={[
                                    typography.caption2,
                                    { color: colors.accent, fontWeight: '700' },
                                  ]}>
                                  发一条
                                </Text>
                              </Pressable>
                            ) : null}
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={6}
                              disabled={testMutation.isPending}
                              onPress={() => void handleTestConnector(item, false)}
                              style={[
                                styles.miniAction,
                                { backgroundColor: colors.surfaceSoft, borderRadius: radii.xs },
                              ]}>
                              <Text
                                style={[
                                  typography.caption2,
                                  { color: colors.text, fontWeight: '600' },
                                ]}>
                                验活
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
            </View>
          )}

          {/* Honest Desktop-Extended Open Connector Section */}
          {desktopExtended.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title={`桌面端扩展生态 · ${payload?.desktop_online ? 'Mac 在线协同' : 'Mac 离线'}`}
              />
              <GroupedList
                variant="flat"
                footer="桌面端内置 1550+ Open Connector（含 OAuth2 与 IMAP 邮件），当 Mac 在线且运行空间设为「自动/电脑端」时可协同调用。">
                {desktopExtended.map((item) => (
                  <Row
                    key={item.id}
                    title={item.name}
                    subtitle={item.desc}
                    icon="desktopcomputer"
                    trailing={<Pill label={item.status_hint} tone="neutral" />}
                  />
                ))}
              </GroupedList>
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bannerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  connectorIconBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  capRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  capTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniAction: {
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  textInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14.5,
  },
  multilineInput: {
    minHeight: 120,
    textAlignVertical: 'top',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
