// Zhixue (智学网) Dual-Path Integration Sheet
// Scheme A: Native iOS WKWebView teacher login -> captures authenticated Zhixue token/cookies -> Cloud pure-HTTP sync
// Scheme B: Displays Desktop-synced snapshots seamlessly in the same view & connects directly to AI Chat analysis
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { readNativeWebCookies } from 'edupi-duplex-audio';

import {
  disconnectZhixue,
  fetchZhixueStatus,
  saveZhixueConfig,
  saveZhixueSession,
  syncZhixueCloud,
  type ZhixueSnapshotAnalytics,
  type ZhixueStatusPayload,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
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

interface ZhixueConnectSheetProps {
  visible: boolean;
  onClose: () => void;
}

const DEFAULT_SUBJECTS = [
  { code: '01', name: '语文' },
  { code: '02', name: '数学' },
  { code: '03', name: '英语' },
  { code: '04', name: '物理' },
  { code: '05', name: '化学' },
  { code: '06', name: '生物' },
  { code: '07', name: '政治/道法' },
  { code: '08', name: '历史' },
  { code: '09', name: '地理' },
  { code: '10', name: '科学' },
];

const DEFAULT_PHASES = [
  { code: '03', name: '小学' },
  { code: '04', name: '初中' },
  { code: '05', name: '高中' },
];

function formatZhixueScopeLabel(scope: string): string {
  if (scope === 'recent') return '最新扫描';
  if (scope === 'term') return '本学期全部';
  return scope;
}

function getMonthChoices(availableMonths?: string[]): { value: string; label: string }[] {
  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;
  const curStr = `${curY}-${String(curM).padStart(2, '0')}`;
  const prevDate = new Date(curY, curM - 2, 1);
  const prevStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const monthSet = new Set<string>();
  for (let offset = 0; offset < 6; offset += 1) {
    const d = new Date(curY, curM - 1 - offset, 1);
    monthSet.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  if (Array.isArray(availableMonths)) {
    for (const m of availableMonths) {
      if (typeof m === 'string' && /^\d{4}-\d{2}$/.test(m.trim())) {
        monthSet.add(m.trim());
      }
    }
  }
  const sortedMonths = [...monthSet].sort((a, b) => b.localeCompare(a));
  return [
    { value: 'recent', label: '最新扫描（含早先出题）' },
    { value: 'term', label: '本学期全部' },
    ...sortedMonths.map((m) => ({
      value: m,
      label: m === curStr ? `本月 (${m})` : m === prevStr ? `上月 (${m})` : m,
    })),
  ];
}

// Injected into official https://www.zhixue.com/login.html inside WKWebView.
// Only runs standard same-origin getToken check after teacher completes their own login.
const ZHIXUE_CAPTURE_SCRIPT = `
(function() {
  if (window.__edupiZhixueWatcher) return;
  window.__edupiZhixueWatcher = true;
  function extractToken(val, seen) {
    if (!seen) seen = new Set();
    if (typeof val === 'string' && val.trim().length > 20) return val.trim();
    if (!val || typeof val !== 'object' || seen.has(val)) return '';
    seen.add(val);
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      var found = extractToken(val[keys[i]], seen);
      if (found) return found;
    }
    return '';
  }
  window.__edupiCheckZhixueToken = function(isManual) {
    fetch('https://www.zhixue.com/container/app/token/getToken', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        var tok = extractToken(data);
        if (tok) {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'ZHIXUE_AUTH',
            token: tok,
            cookies: document.cookie || '',
            url: location.href
          }));
        } else if (isManual) {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'ZHIXUE_NOT_READY',
            cookies: document.cookie || '',
            url: location.href
          }));
        }
      })
      .catch(function() {
        if (isManual) {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'ZHIXUE_NOT_READY',
            cookies: document.cookie || '',
            url: location.href
          }));
        }
      });
  };
  setInterval(function() {
    if (location.hostname.indexOf('zhixue.com') !== -1) {
      window.__edupiCheckZhixueToken(false);
    }
  }, 2400);
})();
true;
`;

export function ZhixueConnectSheet({ visible, onClose }: ZhixueConnectSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const router = useRouter();

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ZhixueStatusPayload | null>(null);
  const [className, setClassName] = useState('');
  const [subjectCode, setSubjectCode] = useState('02');
  const [phaseCode, setPhaseCode] = useState('04');
  const [month, setMonth] = useState(() => getMonthChoices()[0].value);
  const [syncing, setSyncing] = useState(false);
  const [savingAuth, setSavingAuth] = useState(false);

  // Native WebView Auth Modal
  const [webAuthOpen, setWebAuthOpen] = useState(false);
  const [webLoading, setWebLoading] = useState(true);
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const capturedOnceRef = useRef(false);

  // Advanced manual token/cookie fallback
  const [manualOpen, setManualOpen] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [manualCookie, setManualCookie] = useState('');

  const monthChoices = useMemo(
    () => getMonthChoices(status?.available_months),
    [status?.available_months],
  );

  const loadStatus = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const data = await fetchZhixueStatus(workspaceId);
      setStatus(data);
      if (data.config.class_name) setClassName(data.config.class_name);
      if (data.config.subject_code) setSubjectCode(data.config.subject_code);
      if (data.config.phase_code) setPhaseCode(data.config.phase_code);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取智学网状态失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      void loadStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [loadStatus, visible]);

  const handleSaveCapturedSession = useCallback(
    async (token: string, cookieHeader: string) => {
      if (!workspaceId || savingAuth) return;
      setSavingAuth(true);
      try {
        const nativeCookies = await readNativeWebCookies('zhixue.com');
        const mergedCookie = [
          cookieHeader.trim(),
          ...nativeCookies.map((c) => `${c.name}=${c.value}`),
        ]
          .filter(Boolean)
          .join('; ');
        const res = await saveZhixueSession(workspaceId, {
          token: token.trim() || undefined,
          cookieHeader: mergedCookie || undefined,
          className: className.trim() || undefined,
          subjectCode,
          phaseCode,
          verify: true,
        });
        setWebAuthOpen(false);
        setManualOpen(false);
        setManualToken('');
        setManualCookie('');
        triggerSuccessHaptic();
        showToast(
          res.teacher_name
            ? `已连接智学网（${res.teacher_name}）`
            : '智学网云端授权成功，可立即抓取学情',
          'success',
        );
        await loadStatus();
      } catch (err) {
        capturedOnceRef.current = false;
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '智学网登录校验失败', 'error');
      } finally {
        setSavingAuth(false);
      }
    },
    [className, loadStatus, phaseCode, savingAuth, showToast, subjectCode, workspaceId],
  );

  const handleWebMessage = (evt: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(evt.nativeEvent.data) as {
        type?: string;
        token?: string;
        cookies?: string;
      };
      if (msg.type === 'ZHIXUE_AUTH' && msg.token && !capturedOnceRef.current) {
        capturedOnceRef.current = true;
        void handleSaveCapturedSession(msg.token, msg.cookies || '');
      } else if (msg.type === 'ZHIXUE_NOT_READY') {
        showToast('暂未检测到登录态，请先在网页内完成账号或扫码登录', 'warning');
      }
    } catch {
      // ignore non-JSON messages
    }
  };

  const handleSyncNow = async () => {
    if (!workspaceId || syncing) return;
    setSyncing(true);
    triggerLightHaptic();
    try {
      await saveZhixueConfig(workspaceId, {
        className: className.trim(),
        subjectCode,
        phaseCode,
      });
      const res = await syncZhixueCloud(workspaceId, {
        month,
        className: className.trim() || undefined,
        subjectCode,
        phaseCode,
      });
      triggerSuccessHaptic();
      showToast(
        `同步完成：${res.snapshot.class_name} ${res.snapshot.reports_count} 份作业，${res.snapshot.students_count} 名学生`,
        'success',
      );
      await loadStatus();
    } catch (err) {
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '智学网云端同步失败';
      showToast(msg, 'error');
      if (msg.includes('登录') || msg.includes('过期') || msg.includes('失效')) {
        void loadStatus();
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = () => {
    if (!workspaceId) return;
    Alert.alert('断开智学网连接', '将清除云端保存的智学网登录令牌，历史已同步快照可继续保留。', [
      { text: '取消', style: 'cancel' },
      {
        text: '断开授权',
        style: 'destructive',
        onPress: () => {
          void disconnectZhixue(workspaceId, false)
            .then(() => {
              triggerSuccessHaptic();
              showToast('已断开智学网授权', 'info');
              return loadStatus();
            })
            .catch(() => showToast('断开失败', 'error'));
        },
      },
    ]);
  };

  const handleAskAiAnalyze = (snap: ZhixueSnapshotAnalytics) => {
    triggerLightHaptic();
    onClose();
    router.push({
      pathname: '/chat',
      params: {
        prompt: `请调用 zhixue_class_report 读取「${snap.class_name}」${snap.month} 的智学网${snap.subject_name}学情快照，结合薄弱作业与低分学生名单做诊断，再用 edupi_generate_word 生成一份含参考答案的分层错题巩固卷。`,
      },
    } as unknown as Href);
  };

  const subjects = status?.subjects?.length ? status.subjects : DEFAULT_SUBJECTS;
  const phases = status?.phases?.length ? status.phases : DEFAULT_PHASES;
  const snapshots = status?.snapshots ?? [];

  if (webAuthOpen && visible) {
    return (
      <Sheet
        visible={visible}
        title="登录智学网教师端"
        onClose={() => setWebAuthOpen(false)}
        trailingLabel={savingAuth ? '验证中…' : '我已登录'}
        trailingDisabled={savingAuth}
        onTrailingPress={() => {
          triggerLightHaptic();
          webRef.current?.injectJavaScript('window.__edupiCheckZhixueToken && window.__edupiCheckZhixueToken(true); true;');
        }}>
        <View style={{ height: 560, gap: 8 }}>
          {webLoading ? (
            <View style={styles.webLoadingBar}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.textMuted }]}>正在打开智学网官方登录页…</Text>
            </View>
          ) : null}
          <WebView
            ref={webRef}
            source={{ uri: 'https://www.zhixue.com/login.html' }}
            userAgent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15"
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            javaScriptEnabled
            domStorageEnabled
            injectedJavaScript={ZHIXUE_CAPTURE_SCRIPT}
            onLoadEnd={() => setWebLoading(false)}
            onMessage={handleWebMessage}
            style={{ flex: 1, borderRadius: radii.md }}
          />
        </View>
      </Sheet>
    );
  }

  return (
    <>
      <Sheet
        visible={visible}
        title="智学网双通直连"
        onClose={onClose}
        trailingLabel={loading ? '刷新中…' : '刷新'}
        trailingDisabled={loading}
        onTrailingPress={() => void loadStatus()}>
        {loading && !status ? (
          <View style={{ gap: spacing.sm }}>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            {/* Dual-Path Connection Hero Card */}
            <Card variant="elevated" padding="sm">
              <View style={{ gap: 10 }}>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View
                      style={[
                        styles.iconBadge,
                        {
                          backgroundColor: status?.connected ? colors.accentSoft : colors.surfaceSoft,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon
                        name="chart.bar.doc.horizontal.fill"
                        size={17}
                        color={status?.connected ? colors.accent : colors.textMuted}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                        {status?.connected
                          ? `云端直连就绪${status.teacher_name ? ` · ${status.teacher_name}` : ''}`
                          : snapshots.length > 0
                            ? '已接收桌面端同步数据'
                            : '智学网未授权'}
                      </Text>
                      <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                        {status?.last_error && status.last_status === 'needs_login'
                          ? status.last_error
                          : status?.last_sync_summary ||
                            '手机端网页登录可纯 HTTP 云端抓取；电脑桌面端同步后亦自动上云。'}
                      </Text>
                    </View>
                  </View>
                  <Pill
                    label={
                      status?.connected
                        ? '已直连'
                        : status?.desktop_online
                          ? '桌面在线'
                          : '未连接'
                    }
                    tone={status?.connected ? 'accent' : 'neutral'}
                    dot={status?.connected}
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title={status?.connected ? '重新登录续期' : '网页登录连接智学网'}
                      icon="globe"
                      variant={status?.connected ? 'secondary' : 'primary'}
                      onPress={() => {
                        triggerLightHaptic();
                        capturedOnceRef.current = false;
                        setWebLoading(true);
                        setWebAuthOpen(true);
                      }}
                      fullWidth
                    />
                  </View>
                  {status?.has_cloud_auth ? (
                    <Button
                      title="断开"
                      variant="secondary"
                      onPress={handleDisconnect}
                    />
                  ) : null}
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setManualOpen((v) => !v);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    {manualOpen ? '收起高级手动凭证' : '学校 SSO 登录异常？展开手动填入 Token / Cookie'}
                  </Text>
                  <SymbolIcon
                    name={manualOpen ? 'chevron.up' : 'chevron.down'}
                    size={10}
                    color={colors.textDim}
                  />
                </Pressable>

                {manualOpen ? (
                  <View style={{ gap: 8, paddingTop: 4 }}>
                    <TextInput
                      value={manualToken}
                      onChangeText={setManualToken}
                      placeholder="粘贴智学网 token（可选）"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                    <TextInput
                      value={manualCookie}
                      onChangeText={setManualCookie}
                      placeholder="粘贴 zhixue.com Cookie（可选）"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                    <Button
                      title={savingAuth ? '校验保存中…' : '校验并保存凭证'}
                      loading={savingAuth}
                      disabled={savingAuth || (!manualToken.trim() && !manualCookie.trim())}
                      onPress={() => void handleSaveCapturedSession(manualToken, manualCookie)}
                      fullWidth
                    />
                  </View>
                ) : null}
              </View>
            </Card>

            {/* Sync Configuration & Instant Cloud Fetch */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="云端即时抓取配置（方案 A）" />
              <Card padding="sm">
                <View style={{ gap: 12 }}>
                  {/* Class Name */}
                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                      班级名称（留空自动识别首个授课班级）
                    </Text>
                    <TextInput
                      value={className}
                      onChangeText={setClassName}
                      placeholder="例如：七年级3班 或 高一(2)班"
                      placeholderTextColor={colors.textDim}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}
                    />
                    {status?.available_classes && status.available_classes.length > 0 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {status.available_classes.map((cls) => {
                          const active = className === cls.className;
                          return (
                            <Pressable
                              key={cls.classId}
                              onPress={() => {
                                triggerSelectionHaptic();
                                setClassName(cls.className);
                              }}
                              style={[
                                styles.chip,
                                {
                                  backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                                  borderColor: active ? colors.accent : colors.border,
                                  borderRadius: radii.pill,
                                },
                              ]}>
                              <Text
                                style={[
                                  typography.caption1,
                                  { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                                ]}>
                                {cls.className}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    ) : null}
                  </View>

                  {/* Phase & Month */}
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                        学段
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {phases.map((p) => {
                          const active = phaseCode === p.code;
                          return (
                            <Pressable
                              key={p.code}
                              onPress={() => {
                                triggerSelectionHaptic();
                                setPhaseCode(p.code);
                              }}
                              style={[
                                styles.chip,
                                {
                                  flex: 1,
                                  alignItems: 'center',
                                  backgroundColor: active ? colors.text : colors.surfaceSoft,
                                  borderColor: active ? colors.text : colors.border,
                                  borderRadius: radii.sm,
                                },
                              ]}>
                              <Text
                                style={[
                                  typography.caption1,
                                  { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                                ]}>
                                {p.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  </View>

                  {/* Subject Picker */}
                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                      学科
                    </Text>
                    <View style={styles.chipWrap}>
                      {subjects.map((sub) => {
                        const active = subjectCode === sub.code;
                        return (
                          <Pressable
                            key={sub.code}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSubjectCode(sub.code);
                            }}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                                borderColor: active ? colors.accent : colors.border,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: active ? colors.accent : colors.textMuted, fontWeight: active ? '700' : '500' },
                              ]}>
                              {sub.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Month / Scope Picker */}
                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                      抓取范围（支持跨月捕获最新扫描与全学期月份）
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {monthChoices.map((mc) => {
                        const active = month === mc.value;
                        return (
                          <Pressable
                            key={mc.value}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setMonth(mc.value);
                            }}
                            style={[
                              styles.chip,
                              {
                                alignItems: 'center',
                                backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                                borderColor: active ? colors.accent : colors.border,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: active ? colors.accent : colors.textMuted, fontWeight: active ? '700' : '500' },
                              ]}>
                              {mc.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <Button
                    title={syncing ? '云端抓取解析中…' : `立即云端抓取 · ${formatZhixueScopeLabel(month)}`}
                    icon="arrow.triangle.2.circlepath"
                    loading={syncing}
                    disabled={syncing || !status?.connected}
                    onPress={() => void handleSyncNow()}
                    fullWidth
                    size="lg"
                  />
                </View>
              </Card>
            </View>

            {/* Synced Snapshots (Unified Cloud + Desktop Scheme B View) */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title={`已同步学情快照（${snapshots.length}）`} />
              {snapshots.length === 0 ? (
                <EmptyState
                  icon="chart.bar.xaxis"
                  title="暂无智学网快照"
                  message="点上方「网页登录连接智学网」云端直抓，或在 Mac 桌面端同步智学网后自动上云。"
                />
              ) : (
                <View style={{ gap: spacing.sm }}>
                  {snapshots.map((snap) => (
                    <Card key={snap.snapshot_key} padding="sm">
                      <View style={{ gap: 8 }}>
                        <View style={styles.rowBetween}>
                          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                            {snap.class_name} · {snap.subject_name} ({formatZhixueScopeLabel(snap.month)})
                          </Text>
                          <Pill
                            label={snap.source === 'desktop' ? '桌面同步' : '云端直抓'}
                            tone={snap.source === 'desktop' ? 'neutral' : 'accent'}
                          />
                        </View>
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>
                          作业 {snap.reports_count} 份 · 学生 {snap.students_count} 人
                          {snap.avg_score_rate !== null ? ` · 平均得分率 ${snap.avg_score_rate}%` : ''}
                        </Text>
                        <View style={styles.tierRow}>
                          <Pill label={`优 ${snap.tiers.excellent_85_plus}`} tone="neutral" />
                          <Pill label={`良 ${snap.tiers.good_70_84}`} tone="neutral" />
                          <Pill label={`及格 ${snap.tiers.pass_60_69}`} tone="neutral" />
                          <Pill
                            label={`关注 ${snap.tiers.attention_under_60}`}
                            tone={snap.tiers.attention_under_60 > 0 ? 'accent' : 'neutral'}
                          />
                        </View>
                        {snap.weak_points.length > 0 ? (
                          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textDim }]}>
                            薄弱项：{snap.weak_points.slice(0, 2).map((w) => `${w.title}(${w.avgScoreRate ?? '-'}%)`).join('；')}
                          </Text>
                        ) : null}
                        <Button
                          title="让小派分析并出分层巩固卷"
                          icon="sparkles"
                          variant="secondary"
                          size="sm"
                          onPress={() => handleAskAiAnalyze(snap)}
                          fullWidth
                        />
                      </View>
                    </Card>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconBadge: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tierRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  webRoot: {
    flex: 1,
  },
  webHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  webLoadingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
});
