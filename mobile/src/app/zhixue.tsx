// Full-Screen Zhixue (智学网) Dual-Path Integration Route (/zhixue)
// Zero nested <Modal>s — switches cleanly inline between Overview and Full-Screen WKWebView Login!
// Dual-Layer Auth Capture:
//   1. In-page JS `fetch('/container/app/token/getToken', { credentials: 'include' })`
//   2. Native Swift `WKWebsiteDataStore.default().httpCookieStore` (`readNativeWebCookies`) capturing HttpOnly cookies!
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import {
  endAiLiveActivity,
  readNativeWebCookies,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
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
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';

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

const DESKTOP_SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';

function getMonthChoices(): { value: string; label: string }[] {
  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;
  const prevDate = new Date(curY, curM - 2, 1);
  const prevY = prevDate.getFullYear();
  const prevM = prevDate.getMonth() + 1;
  const curStr = `${curY}-${String(curM).padStart(2, '0')}`;
  const prevStr = `${prevY}-${String(prevM).padStart(2, '0')}`;
  return [
    { value: curStr, label: `本月 (${curStr})` },
    { value: prevStr, label: `上月 (${prevStr})` },
  ];
}

// Injected into official https://www.zhixue.com/login.html inside full-screen WKWebView.
// Makes desktop login card readable on iPhone & checks same-origin `getToken` after teacher signs in.
const ZHIXUE_WEB_HELPER_SCRIPT = `
(function() {
  try {
    var vp = document.querySelector('meta[name="viewport"]');
    if (!vp) {
      vp = document.createElement('meta');
      vp.name = 'viewport';
      document.head && document.head.appendChild(vp);
    }
    vp.content = 'width=device-width, initial-scale=0.82, maximum-scale=2.0, user-scalable=yes';
  } catch (e) {}

  if (window.__edupiZhixueWatcherV2) return;
  window.__edupiZhixueWatcherV2 = true;

  function extractToken(val, seen) {
    if (!seen) seen = new Set();
    if (typeof val === 'string' && val.trim().length > 20) return val.trim();
    if (!val || typeof val !== 'object' || seen.has(val)) return '';
    seen.add(val);
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      var got = extractToken(val[keys[i]], seen);
      if (got) return got;
    }
    return '';
  }

  function scanStorageForToken() {
    try {
      var stores = [window.localStorage, window.sessionStorage];
      for (var s = 0; s < stores.length; s++) {
        var st = stores[s];
        if (!st) continue;
        for (var i = 0; i < st.length; i++) {
          var k = st.key(i) || '';
          if (/token/i.test(k)) {
            var v = st.getItem(k) || '';
            if (v.length > 24 && v.length < 3000) return v.replace(/^"|"$/g, '');
          }
        }
      }
    } catch (e) {}
    return '';
  }

  window.__edupiCaptureZhixue = async function(manual) {
    var foundToken = '';
    try {
      var resp = await fetch('https://www.zhixue.com/container/app/token/getToken', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (resp.ok) {
        var j = await resp.json().catch(function() { return null; });
        foundToken = extractToken(j);
      }
    } catch (e) {}
    if (!foundToken) {
      foundToken = scanStorageForToken();
    }
    if (foundToken || manual) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'ZHIXUE_AUTH_RESULT',
          token: foundToken || '',
          cookies: document.cookie || '',
          url: window.location.href || '',
          manual: Boolean(manual)
        }));
      }
    }
  };

  setInterval(function() {
    if (location.hostname.indexOf('zhixue.com') !== -1) {
      window.__edupiCaptureZhixue(false);
    }
  }, 2500);
})();
true;
`;

export default function ZhixueScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [viewMode, setViewMode] = useState<'overview' | 'web_login'>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<ZhixueStatusPayload | null>(null);
  const [className, setClassName] = useState('');
  const [subjectCode, setSubjectCode] = useState('02');
  const [phaseCode, setPhaseCode] = useState('04');
  const [month, setMonth] = useState(() => getMonthChoices()[0].value);
  const [syncing, setSyncing] = useState(false);
  const [savingAuth, setSavingAuth] = useState(false);

  // Full-screen inline WKWebView state (ZERO nested <Modal>!)
  const [webLoading, setWebLoading] = useState(true);
  const [webUrl, setWebUrl] = useState('https://www.zhixue.com/login.html');
  const [webHint, setWebHint] = useState('请输入智学网教师账号密码或切换扫码登录');
  const [webKey, setWebKey] = useState(1);
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const capturedOnceRef = useRef(false);

  // Collapsible manual Token/Cookie fallback
  const [manualOpen, setManualOpen] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [manualCookie, setManualCookie] = useState('');

  const monthChoices = useMemo(() => getMonthChoices(), []);

  const syncWidgetWithSnapshots = useCallback((data: ZhixueStatusPayload) => {
    const latest = data.snapshots[0];
    if (!latest) return;
    patchEduPiWidgetSnapshot({
      zhixueClassName: latest.class_name,
      zhixueAvgRate: typeof latest.avg_score_rate === 'number' ? latest.avg_score_rate : undefined,
      zhixueFocusCount: latest.tiers.attention_under_60,
      zhixueLatestReport: latest.recent_reports[0]?.title || undefined,
    });
  }, []);

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!workspaceId) return;
      if (!silent) setLoading(true);
      try {
        const data = await fetchZhixueStatus(workspaceId);
        setStatus(data);
        if (data.config.class_name) setClassName(data.config.class_name);
        if (data.config.subject_code) setSubjectCode(data.config.subject_code);
        if (data.config.phase_code) setPhaseCode(data.config.phase_code);
        syncWidgetWithSnapshots(data);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '读取智学网状态失败', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast, syncWidgetWithSnapshots, workspaceId],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [loadStatus]);

  // Combine in-page token/cookies WITH native WKHTTPCookieStore (reads real HttpOnly cookies!)
  const collectNativeZhixueCookieHeader = useCallback(async (jsCookies: string): Promise<{ header: string; count: number }> => {
    const [zxCookies, cyCookies] = await Promise.all([
      readNativeWebCookies('zhixue.com'),
      readNativeWebCookies('changyan.com'),
    ]);
    const map = new Map<string, string>();
    // Start with JS-visible cookies
    for (const part of jsCookies.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) map.set(k, v);
      }
    }
    // Merge native HttpOnly cookies (override with authoritative values from WKHTTPCookieStore)
    for (const c of [...cyCookies, ...zxCookies]) {
      if (c.name && c.value) {
        map.set(c.name, c.value);
      }
    }
    const pairs = Array.from(map.entries()).map(([k, v]) => `${k}=${v}`);
    return { header: pairs.join('; '), count: map.size };
  }, []);

  const verifyAndSaveCapturedAuth = useCallback(
    async (rawToken: string, jsCookies: string, manualTrigger: boolean) => {
      if (!workspaceId || savingAuth) return;
      setSavingAuth(true);
      setWebHint('正在校验智学网教师登录态…');
      try {
        const nativeCookies = await collectNativeZhixueCookieHeader(jsCookies);
        const token = rawToken.trim();
        const cookieHeader = nativeCookies.header.trim();

        if (!token && !cookieHeader) {
          capturedOnceRef.current = false;
          setWebHint('尚未检测到登录态，请先在下方网页完成账号密码或扫码登录');
          if (manualTrigger) {
            showToast('尚未检测到智学网登录态，请先在网页中点“登录”进入主页后再点捕获', 'warning');
          }
          return;
        }

        const res = await saveZhixueSession(workspaceId, {
          token: token || undefined,
          cookieHeader: cookieHeader || undefined,
          className: className.trim() || undefined,
          subjectCode,
          phaseCode,
          verify: true,
        });

        setViewMode('overview');
        setManualOpen(false);
        setManualToken('');
        setManualCookie('');
        triggerSuccessHaptic();
        showToast(
          res.teacher_name
            ? `智学网已直连（${res.teacher_name}）`
            : '智学网云端授权成功，立即点击抓数即可',
          'success',
        );
        await loadStatus(true);
      } catch (err) {
        capturedOnceRef.current = false;
        const msg = err instanceof Error ? err.message : '智学网登录校验失败';
        setWebHint(manualTrigger ? `校验未通过：${msg}` : '请完成登录后点击右上角「完成捕获」');
        if (manualTrigger) {
          triggerErrorHaptic();
          showToast(msg, 'error');
        }
      } finally {
        setSavingAuth(false);
      }
    },
    [
      className,
      collectNativeZhixueCookieHeader,
      loadStatus,
      phaseCode,
      savingAuth,
      showToast,
      subjectCode,
      workspaceId,
    ],
  );

  const handleWebMessage = (evt: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(evt.nativeEvent.data) as {
        type?: string;
        token?: string;
        cookies?: string;
        url?: string;
        manual?: boolean;
      };
      if (msg.type !== 'ZHIXUE_AUTH_RESULT') return;
      const tok = (msg.token || '').trim();
      const cookies = (msg.cookies || '').trim();
      const manual = Boolean(msg.manual);
      if (!manual && !tok) return;
      if (!manual && capturedOnceRef.current) return;
      capturedOnceRef.current = true;
      void verifyAndSaveCapturedAuth(tok, cookies, manual);
    } catch {
      // ignore non-JSON messages
    }
  };

  const handleWebNavChange = (nav: WebViewNavigation) => {
    if (nav.url) {
      setWebUrl(nav.url);
      // Once redirected away from login.html to Zhixue container/teacher home, immediately probe token + HttpOnly cookies!
      const isPostLoginUrl =
        nav.url.includes('zhixue.com') &&
        !nav.url.includes('login.html') &&
        (nav.url.includes('/container/') || nav.url.includes('gece.zhixue.com') || nav.url.includes('/teacher'));
      if (isPostLoginUrl && !capturedOnceRef.current && !savingAuth) {
        setWebHint('已检测到登录跳转，正在自动捕获安全会话…');
        webRef.current?.injectJavaScript('window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;');
        // Also proactively read HttpOnly cookies natively right after redirect settles
        setTimeout(() => {
          if (!capturedOnceRef.current && !savingAuth) {
            capturedOnceRef.current = true;
            void verifyAndSaveCapturedAuth('', '', false);
          }
        }, 1200);
      }
    }
  };

  const handleManualCaptureTap = () => {
    triggerLightHaptic();
    capturedOnceRef.current = false;
    // Trigger in-page getToken AND fallback straight to native WKHTTPCookieStore capture
    webRef.current?.injectJavaScript('window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(true); true;');
    setTimeout(() => {
      if (!savingAuth && !capturedOnceRef.current) {
        capturedOnceRef.current = true;
        void verifyAndSaveCapturedAuth('', '', true);
      }
    }, 900);
  };

  const handleSyncNow = async () => {
    if (!workspaceId || syncing) return;
    setSyncing(true);
    triggerLightHaptic();
    const syncSid = `zhixue-sync-${month}`;
    startOrUpdateAiLiveActivity({
      sessionId: syncSid,
      activityKind: 'zhixue_sync',
      status: 'running',
      taskTitle: `抓取智学网 ${month} 学情`,
      stepText: className.trim() ? `正在同步 ${className.trim()} 作业与成绩…` : '正在拉取班级作业报告…',
      runnerLabel: '云端',
      progress: 0.4,
    });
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
      endAiLiveActivity({
        sessionId: syncSid,
        status: 'completed',
        taskTitle: `${res.snapshot.class_name} 学情已同步`,
        stepText: `${res.snapshot.reports_count} 份作业 · 均分率 ${res.snapshot.avg_score_rate ?? '--'}%`,
        runnerLabel: '云端',
        dismissAfterSeconds: 20,
      });
      await loadStatus(true);
    } catch (err) {
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '同步失败';
      showToast(msg, 'error');
      endAiLiveActivity({
        sessionId: syncSid,
        status: 'error',
        taskTitle: '智学网同步未完成',
        stepText: msg.slice(0, 40),
        runnerLabel: '云端',
        dismissAfterSeconds: 12,
      });
      await loadStatus(true);
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = () => {
    if (!workspaceId) return;
    Alert.alert('断开智学网云端授权', '断开后将清除云端登录令牌；已抓取的班级学情快照仍可保留供 AI 查阅。', [
      { text: '取消', style: 'cancel' },
      {
        text: '断开并保留快照',
        onPress: () => {
          void (async () => {
            try {
              await disconnectZhixue(workspaceId, false);
              triggerSuccessHaptic();
              showToast('已断开智学网云端授权', 'info');
              await loadStatus(true);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '操作失败', 'error');
            }
          })();
        },
      },
      {
        text: '彻底清除全部数据',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await disconnectZhixue(workspaceId, true);
              triggerSuccessHaptic();
              showToast('已断开并清空智学网快照', 'info');
              await loadStatus(true);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '操作失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const handleAskAiAnalyze = (snap: ZhixueSnapshotAnalytics) => {
    triggerLightHaptic();
    const prompt = `请调用 zhixue_class_report 读取我已同步的智学网「${snap.class_name}」${snap.month}（${snap.subject_name}）学情快照，给我：1）班级四分层与核心失分薄弱点诊断；2）重点关注学生的针对性帮扶建议；3）直接用 Word 生成一份分层巩固练习卷（含答案解析）发给我。`;
    router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
  };

  const subjects = status?.subjects?.length ? status.subjects : DEFAULT_SUBJECTS;
  const phases = status?.phases?.length ? status.phases : DEFAULT_PHASES;
  const snapshots = status?.snapshots ?? [];
  const connected = Boolean(status?.connected);

  // =========================================================================
  // INLINE FULL-SCREEN WKWEBVIEW MODE (ZERO NESTED <Modal> — ALWAYS REACTIVE!)
  // =========================================================================
  if (viewMode === 'web_login') {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvasPlain, paddingTop: insets.top }]}>
        <View style={[styles.webHeader, { borderBottomColor: colors.separator }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setViewMode('overview');
            }}
            style={styles.headerBtn}>
            <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
            <Text style={[typography.subheadline, { color: colors.text }]}>返回</Text>
          </Pressable>

          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[typography.headline, { color: colors.text }]}>登录智学网教师端</Text>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
              {webUrl.replace(/^https?:\/\//, '').slice(0, 34)}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={savingAuth}
            onPress={handleManualCaptureTap}
            style={[
              styles.captureBtn,
              { backgroundColor: colors.accent, borderRadius: radii.pill, opacity: savingAuth ? 0.6 : 1 },
            ]}>
            <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
              {savingAuth ? '验证中…' : '我已登录'}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.webStatusBar, { backgroundColor: colors.surfaceSoft, borderBottomColor: colors.separator }]}>
          {webLoading || savingAuth ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SymbolIcon name="lock.shield.fill" size={13} color={colors.accent} />
          )}
          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
            {webHint}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setWebLoading(true);
              setWebKey((k) => k + 1);
            }}
            style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
            <SymbolIcon name="arrow.clockwise" size={14} color={colors.textMuted} />
          </Pressable>
        </View>

        <WebView
          key={webKey}
          ref={webRef}
          source={{ uri: 'https://www.zhixue.com/login.html' }}
          userAgent={DESKTOP_SAFARI_UA}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          javaScriptEnabled
          domStorageEnabled
          scalesPageToFit
          allowsBackForwardNavigationGestures
          injectedJavaScript={ZHIXUE_WEB_HELPER_SCRIPT}
          onLoadStart={() => setWebLoading(true)}
          onLoadEnd={() => {
            setWebLoading(false);
            webRef.current?.injectJavaScript('window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;');
          }}
          onNavigationStateChange={handleWebNavChange}
          onMessage={handleWebMessage}
          style={{ flex: 1 }}
        />
      </View>
    );
  }

  // =========================================================================
  // OVERVIEW MODE
  // =========================================================================
  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.canvas, paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Native Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: colors.separator, backgroundColor: colors.canvasPlain }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
          style={styles.headerBtn}>
          <SymbolIcon name="chevron.left" size={17} color={colors.text} weight="semibold" />
          <Text style={[typography.subheadline, { color: colors.text }]}>返回</Text>
        </Pressable>
        <Text style={[typography.headline, { color: colors.text }]}>智学网学情直连</Text>
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => {
            triggerLightHaptic();
            void loadStatus();
          }}
          style={styles.headerBtn}>
          <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '600' }]}>
            {loading ? '刷新中' : '刷新'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: insets.bottom + 36 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadStatus(true);
            }}
            tintColor={colors.accent}
          />
        }>
        {loading && !status ? (
          <View style={{ gap: spacing.sm }}>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={4} />
          </View>
        ) : (
          <>
            {/* Status Card */}
            <Card variant="elevated" padding="md">
              <View style={{ gap: spacing.sm }}>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View
                      style={[
                        styles.iconBadge,
                        {
                          backgroundColor: connected ? colors.accentSoft : colors.surfaceSoft,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon
                        name="chart.bar.doc.horizontal.fill"
                        size={18}
                        color={connected ? colors.accent : colors.textMuted}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.headline, { color: colors.text }]}>
                        {connected
                          ? `已直连 · ${status?.teacher_name || '智学网教师端'}`
                          : snapshots.length > 0
                            ? '已有学情快照 · 可重登刷新'
                            : '智学网 · 手机直连 + 桌面双通'}
                      </Text>
                      <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                        {status?.school_name
                          ? `${status.school_name}${status.last_sync_summary ? ` · ${status.last_sync_summary}` : ''}`
                          : '手机内直接登录智学网，云端纯 HTTP 自动抓数（无需开电脑）；桌面端同步后亦会自动上云。'}
                      </Text>
                    </View>
                  </View>
                  <Pill
                    label={connected ? '云端直连' : snapshots.length > 0 ? '已有快照' : '未连接'}
                    tone={connected ? 'accent' : 'neutral'}
                  />
                </View>

                {status?.last_error ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: radii.sm,
                      backgroundColor: colors.dangerSoft,
                    }}>
                    <Text style={[typography.caption1, { color: colors.danger }]}>
                      上次提示：{status.last_error}
                    </Text>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title={connected ? '重新网页登录' : '打开智学网网页登录'}
                      icon="safari"
                      variant="primary"
                      size="md"
                      fullWidth
                      onPress={() => {
                        triggerLightHaptic();
                        capturedOnceRef.current = false;
                        setWebLoading(true);
                        setWebHint('请输入智学网教师账号密码，或点右上角二维码图标扫码');
                        setWebUrl('https://www.zhixue.com/login.html');
                        setViewMode('web_login');
                      }}
                    />
                  </View>
                  {connected ? (
                    <Button title="断开" variant="secondary" size="md" onPress={handleDisconnect} />
                  ) : null}
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setManualOpen((v) => !v);
                  }}
                  style={{ paddingTop: 4 }}>
                  <Text style={[typography.caption1, { color: colors.accent }]}>
                    {manualOpen ? '收起手动 Token / Cookie 粘贴 ▴' : '电脑浏览器已登录？可手动粘贴 Token / Cookie ▾'}
                  </Text>
                </Pressable>

                {manualOpen ? (
                  <View style={{ gap: 8, paddingTop: 6 }}>
                    <TextInput
                      value={manualToken}
                      onChangeText={setManualToken}
                      placeholder="粘贴智学网 getToken 返回的 token（可选）"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                    <TextInput
                      value={manualCookie}
                      onChangeText={setManualCookie}
                      placeholder="或粘贴 www.zhixue.com 请求头 Cookie（可选）"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="none"
                      autoCorrect={false}
                      multiline
                      style={[
                        styles.input,
                        {
                          minHeight: 62,
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                    <Button
                      title={savingAuth ? '正在校验并加密保存…' : '验证并绑定云端直连'}
                      variant="primary"
                      size="sm"
                      fullWidth
                      loading={savingAuth}
                      disabled={savingAuth || (!manualToken.trim() && !manualCookie.trim())}
                      onPress={() => void verifyAndSaveCapturedAuth(manualToken, manualCookie, true)}
                    />
                  </View>
                ) : null}
              </View>
            </Card>

            {/* Sync Scope & 1-Tap Cloud Sync */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="抓取范围与一键同步" />
              <Card variant="surface" padding="md">
                <View style={{ gap: spacing.sm }}>
                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      目标班级名称（留空则自动匹配第一个执教班级）
                    </Text>
                    <TextInput
                      value={className}
                      onChangeText={setClassName}
                      placeholder="例如：初二(3)班 或 703班"
                      placeholderTextColor={colors.textDim}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.sm,
                        },
                      ]}
                    />
                    {(status?.available_classes?.length ?? 0) > 0 ? (
                      <View style={styles.chipWrap}>
                        {status!.available_classes.map((cls) => (
                          <Pressable
                            key={cls.classId || cls.className}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setClassName(cls.className);
                            }}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: className === cls.className ? colors.accent : colors.surfaceSoft,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption2,
                                {
                                  color: className === cls.className ? '#FFFFFF' : colors.text,
                                  fontWeight: '600',
                                },
                              ]}>
                              {cls.className}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                  </View>

                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>学段</Text>
                    <View style={styles.chipWrap}>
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
                                backgroundColor: active ? colors.text : colors.surfaceSoft,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: active ? colors.canvas : colors.text, fontWeight: active ? '700' : '500' },
                              ]}>
                              {p.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>学科</Text>
                    <View style={styles.chipWrap}>
                      {subjects.map((s) => {
                        const active = subjectCode === s.code;
                        return (
                          <Pressable
                            key={s.code}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSubjectCode(s.code);
                            }}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? colors.accent : colors.surfaceSoft,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: active ? '#FFFFFF' : colors.text, fontWeight: active ? '700' : '500' },
                              ]}>
                              {s.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>月份</Text>
                    <View style={styles.chipWrap}>
                      {monthChoices.map((m) => {
                        const active = month === m.value;
                        return (
                          <Pressable
                            key={m.value}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setMonth(m.value);
                            }}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? colors.text : colors.surfaceSoft,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: active ? colors.canvas : colors.text, fontWeight: active ? '700' : '500' },
                              ]}>
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <Button
                    title={syncing ? '正在云端直抓智学网数据…' : `立即抓取 ${month} 作业与成绩`}
                    icon="arrow.triangle.2.circlepath"
                    variant="primary"
                    size="md"
                    fullWidth
                    loading={syncing}
                    disabled={syncing || !connected}
                    onPress={() => void handleSyncNow()}
                  />
                </View>
              </Card>
            </View>

            {/* Synced Snapshots */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title={`已同步学情快照（${snapshots.length}）`} />
              {snapshots.length === 0 ? (
                <EmptyState
                  icon="chart.bar"
                  title="尚未抓取到学情快照"
                  message="点上方「打开智学网网页登录」授权后一键抓数，小派即可随时查阅成绩并生成分层巩固卷。"
                />
              ) : (
                <View style={{ gap: spacing.sm }}>
                  {snapshots.map((snap) => (
                    <Card key={snap.snapshot_key} variant="elevated" padding="md">
                      <View style={{ gap: spacing.sm }}>
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.headline, { color: colors.text }]}>
                              {snap.class_name} · {snap.subject_name}（{snap.month}）
                            </Text>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>
                              {snap.source === 'desktop' ? '电脑端自动同步' : '云端直连抓取'} · {snap.reports_count}{' '}
                              份作业 · {snap.students_count} 名学生
                            </Text>
                          </View>
                          {typeof snap.avg_score_rate === 'number' ? (
                            <Pill label={`均分率 ${snap.avg_score_rate}%`} tone="accent" />
                          ) : null}
                        </View>

                        <View style={styles.tierRow}>
                          <View style={[styles.tierBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm }]}>
                            <Text style={[typography.headline, { color: colors.success }]}>
                              {snap.tiers.excellent_85_plus}
                            </Text>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>优秀 ≥85%</Text>
                          </View>
                          <View style={[styles.tierBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm }]}>
                            <Text style={[typography.headline, { color: colors.accent }]}>{snap.tiers.good_70_84}</Text>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>良好 70-84</Text>
                          </View>
                          <View style={[styles.tierBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm }]}>
                            <Text style={[typography.headline, { color: colors.text }]}>{snap.tiers.pass_60_69}</Text>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>及格 60-69</Text>
                          </View>
                          <View style={[styles.tierBox, { backgroundColor: colors.dangerSoft, borderRadius: radii.sm }]}>
                            <Text style={[typography.headline, { color: colors.danger }]}>
                              {snap.tiers.attention_under_60}
                            </Text>
                            <Text style={[typography.caption2, { color: colors.danger }]}>关注 &lt;60%</Text>
                          </View>
                        </View>

                        {snap.focus_students.length > 0 ? (
                          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                            重点关注：{snap.focus_students.slice(0, 5).map((s) => `${s.name}(${s.rate}%)`).join('、')}
                          </Text>
                        ) : null}

                        <Button
                          title="让小派深度分析并生成分层巩固卷"
                          icon="sparkles"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onPress={() => handleAskAiAnalyze(snap)}
                        />
                      </View>
                    </Card>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minWidth: 56,
    paddingVertical: 4,
  },
  webHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  captureBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  webStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconBadge: {
    width: 38,
    height: 38,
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
  },
  tierRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tierBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    gap: 2,
  },
});
