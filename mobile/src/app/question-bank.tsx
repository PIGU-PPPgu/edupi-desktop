// Question Bank MCP Connectors Screen (/question-bank)
// Connects 菁优网 (yoyoai) and 21世纪教育 (21cnjy) via OAuth 2.1 + PKCE + DCR (or 21cnjy API Key).
// Inside the in-app OAuth WebView:
//   - Intercepts `http://127.0.0.1:38421/oauth/callback?code=...&state=...` natively and exchanges via WorkClaw.
//   - Scans main frame + iframes (including open.weixin.qq.com) for visible WeChat login QR codes and
//     lights up a 1-tap "转发二维码到微信扫码" + "存相册" action dock so teachers never need to screenshot.

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
  disconnectQuestionBankMobile,
  exchangeQuestionBankOAuth,
  fetchQuestionBankStatuses,
  saveQuestionBankApiKeyMobile,
  saveQuestionBankClientCredentialsMobile,
  startQuestionBankOAuth,
  testQuestionBankMobile,
  type QuestionBankProviderId,
  type QuestionBankProviderStatus,
} from '@/api';
import { triggerDeviceMcpBridgeDrain } from '@/components/GlobalAppControlHost';
import { openInAppBrowserGlobal } from '@/state/appControl';
import {
  exchangeDirectOAuthFromDevice,
  probeMcpToolsDirectFromDevice,
  startDirectOAuthFromDevice,
  type DirectOAuthSession,
} from '@/utils/questionBankDirect';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { saveQrImageToPhotos, shareQrImageToWeChat } from '@/utils/qrShare';

const CALLBACK_PREFIX = 'http://127.0.0.1:38421/oauth/callback';

const FALLBACK_PROVIDERS: QuestionBankProviderStatus[] = [
  {
    id: 'jyeoo',
    name: '菁优网（yoyoai）',
    short_name: '菁优网',
    tagline: '全国各学科真题试卷检索、智能组卷与双向细目表',
    note: '支持微信扫码、手机号验证码或账号密码登录授权。',
    supports_api_key: false,
    connected: false,
    auth_mode: null,
    expires_at: null,
    connected_at: null,
    last_tested_at: null,
    last_error: null,
    tool_count: 0,
    tools: [],
  },
  {
    id: '21cnjy',
    name: '21世纪教育',
    short_name: '21世纪教育',
    tagline: 'K12 课件、教案、试卷与教学素材检索及下载',
    note: '搜索与预览普通账号即用；下载资源包需校网通账号，也支持粘贴 MCP 密钥直连。',
    supports_api_key: true,
    connected: false,
    auth_mode: null,
    expires_at: null,
    connected_at: null,
    last_tested_at: null,
    last_error: null,
    tool_count: 0,
    tools: [],
  },
];

// Injected into BOTH main frame and cross-origin iframes (e.g. open.weixin.qq.com/connect/qrconnect)
// to detect login QR images/canvases and hand them to the native 1-tap WeChat Share Dock.
const QR_DETECTOR_INJECTED_JS = `
(function() {
  if (window.__edupiQbQrHooked) return;
  window.__edupiQbQrHooked = true;
  var lastSent = '';

  function scoreElement(el, rect) {
    var w = rect.width || 0;
    var h = rect.height || 0;
    if (w < 96 || h < 96 || w > 520 || h > 520) return -1;
    var ratio = w / h;
    if (ratio < 0.78 || ratio > 1.28) return -1;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.1) return -1;

    var hint = ((el.className || '') + ' ' + (el.id || '') + ' ' + (el.alt || '') + ' ' + (el.src || '') + ' ' + (window.location.href || '')).toLowerCase();
    var score = 10;
    if (/qrcode|qr[_-]?code|qrconnect|wxlogin|weixin|wechat|scan|erweima/.test(hint)) score += 60;
    if (el.tagName === 'IMG' && /^data:image\\//i.test(el.src || '')) score += 20;
    if (el.tagName === 'CANVAS') score += 25;
    if (w >= 140 && w <= 340) score += 15;
    return score;
  }

  function extractQrValue(el) {
    try {
      if (el.tagName === 'CANVAS') {
        var data = el.toDataURL('image/png');
        if (data && data.length > 200) return data;
      }
      if (el.tagName === 'IMG') {
        var src = el.currentSrc || el.src || '';
        if (!src) return null;
        if (/^data:image\\//i.test(src)) return src;
        if (/^https?:\\/\\//i.test(src)) {
          try {
            var c = document.createElement('canvas');
            c.width = el.naturalWidth || el.width || 240;
            c.height = el.naturalHeight || el.height || 240;
            var ctx = c.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, c.width, c.height);
              ctx.drawImage(el, 0, 0, c.width, c.height);
              var png = c.toDataURL('image/png');
              if (png && png.length > 200) return png;
            }
          } catch (_tainted) {
            return src;
          }
          return src;
        }
      }
    } catch (_e) {}
    return null;
  }

  function scanAndPost(force) {
    try {
      var nodes = document.querySelectorAll('img, canvas');
      var best = null;
      var bestScore = -1;
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var rect = el.getBoundingClientRect();
        var s = scoreElement(el, rect);
        if (s > bestScore) {
          var val = extractQrValue(el);
          if (val) {
            bestScore = s;
            best = val;
          }
        }
      }
      if (best && (force || best !== lastSent)) {
        lastSent = best;
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'QB_QR_DETECTED',
            image: best,
            sourceUrl: window.location.href || ''
          }));
        }
      }
    } catch (_err) {}
  }

  window.__edupiScanQbQr = function() { scanAndPost(true); };
  scanAndPost(false);
  var observer = new MutationObserver(function() { scanAndPost(false); });
  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  }
  setInterval(function() { scanAndPost(false); }, 1800);
})();
true;
`;

function parseCallbackParams(rawUrl: string): { code: string | null; state: string | null; error: string | null } {
  try {
    const parsed = new URL(rawUrl);
    return {
      code: parsed.searchParams.get('code'),
      state: parsed.searchParams.get('state'),
      error: parsed.searchParams.get('error_description') || parsed.searchParams.get('error'),
    };
  } catch {
    return { code: null, state: null, error: '回调地址解析失败' };
  }
}

export default function QuestionBankScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { workspaceId } = useSession();

  const [providers, setProviders] = useState<QuestionBankProviderStatus[]>(FALLBACK_PROVIDERS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyProvider, setBusyProvider] = useState<QuestionBankProviderId | null>(null);
  const [apiKeyOpen, setApiKeyOpen] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');

  // In-app OAuth WebView state
  const [oauthFlow, setOauthFlow] = useState<{
    provider: QuestionBankProviderId;
    providerName: string;
    authorizeUrl: string;
    expectedState: string;
    directSession?: DirectOAuthSession;
  } | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const [webCurrentUrl, setWebCurrentUrl] = useState('');
  const [exchanging, setExchanging] = useState(false);
  const [detectedQrImage, setDetectedQrImage] = useState<string | null>(null);
  const [sharingQr, setSharingQr] = useState(false);
  const [savingQr, setSavingQr] = useState(false);

  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const callbackHandledRef = useRef(false);

  const loadStatuses = useCallback(
    async (silent = false) => {
      if (!workspaceId) return;
      if (!silent) setLoading(true);
      try {
        const list = await fetchQuestionBankStatuses(workspaceId);
        if (list.length > 0) {
          setProviders(list);
          queryClient.setQueryData(['question-banks-status', workspaceId], list);
        }
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : '读取题库连接状态失败', 'error');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [queryClient, showToast, workspaceId],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadStatuses(false);
    }, 0);
    return () => clearTimeout(t);
  }, [loadStatuses]);

  const connectedCount = useMemo(() => providers.filter((p) => p.connected).length, [providers]);

  const handleStartOAuth = async (item: QuestionBankProviderStatus) => {
    if (!workspaceId || busyProvider) return;
    triggerLightHaptic();
    setBusyProvider(item.id);
    try {
      // 21cnjy blocks overseas CDN nodes (region_block), so run DCR & PKCE directly from the phone's Mainland IP.
      if (item.id === '21cnjy') {
        const direct = await startDirectOAuthFromDevice(item.id);
        callbackHandledRef.current = false;
        setDetectedQrImage(null);
        setWebLoading(true);
        setWebCurrentUrl(direct.authorizeUrl);
        setOauthFlow({
          provider: item.id,
          providerName: item.short_name,
          authorizeUrl: direct.authorizeUrl,
          expectedState: direct.state,
          directSession: direct,
        });
        return;
      }

      try {
        const flow = await startQuestionBankOAuth(workspaceId, item.id);
        callbackHandledRef.current = false;
        setDetectedQrImage(null);
        setWebLoading(true);
        setWebCurrentUrl(flow.authorize_url);
        setOauthFlow({
          provider: item.id,
          providerName: item.short_name,
          authorizeUrl: flow.authorize_url,
          expectedState: flow.state,
        });
      } catch (cloudErr) {
        const msg = cloudErr instanceof Error ? cloudErr.message : '';
        if (/region_block|403|地域/i.test(msg)) {
          const direct = await startDirectOAuthFromDevice(item.id);
          callbackHandledRef.current = false;
          setDetectedQrImage(null);
          setWebLoading(true);
          setWebCurrentUrl(direct.authorizeUrl);
          setOauthFlow({
            provider: item.id,
            providerName: item.short_name,
            authorizeUrl: direct.authorizeUrl,
            expectedState: direct.state,
            directSession: direct,
          });
          return;
        }
        throw cloudErr;
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发起授权失败，请稍后重试', 'error');
    } finally {
      setBusyProvider(null);
    }
  };

  const handleOAuthCallbackUrl = useCallback(
    async (callbackUrl: string) => {
      if (!oauthFlow || !workspaceId || callbackHandledRef.current) return;
      callbackHandledRef.current = true;

      const { code, state, error } = parseCallbackParams(callbackUrl);
      if (error) {
        triggerErrorHaptic();
        setOauthFlow(null);
        showToast(`授权已取消或失败：${error}`, 'warning');
        return;
      }
      if (!code || !state || state !== oauthFlow.expectedState) {
        triggerErrorHaptic();
        setOauthFlow(null);
        showToast('授权回调校验失败，请重新点击连接', 'error');
        return;
      }

      setExchanging(true);
      try {
        let res: { ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number };
        if (oauthFlow.directSession) {
          const tokenData = await exchangeDirectOAuthFromDevice(oauthFlow.directSession, code);
          res = await saveQuestionBankClientCredentialsMobile(workspaceId, {
            provider: oauthFlow.provider,
            authMode: 'oauth',
            clientId: oauthFlow.directSession.clientId,
            redirectUri: oauthFlow.directSession.redirectUri,
            tokenEndpoint: oauthFlow.directSession.tokenEndpoint,
            accessToken: tokenData.accessToken,
            refreshToken: tokenData.refreshToken,
            expiresAt: tokenData.expiresAt,
            scope: tokenData.scope,
            tools: tokenData.tools,
          });
        } else {
          res = await exchangeQuestionBankOAuth(workspaceId, {
            provider: oauthFlow.provider,
            code,
            state,
          });
        }
        if (Array.isArray(res.providers) && res.providers.length > 0) {
          setProviders(res.providers);
          queryClient.setQueryData(['question-banks-status', workspaceId], res.providers);
        } else {
          await loadStatuses(true);
        }
        triggerSuccessHaptic();
        showToast(
          `${oauthFlow.providerName}已连接${res.tool_count ? `（${res.tool_count} 个工具就绪）` : ''}`,
          'success',
        );
        setOauthFlow(null);
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '换取授权凭证失败，请重试', 'error');
        setOauthFlow(null);
      } finally {
        setExchanging(false);
      }
    },
    [loadStatuses, oauthFlow, queryClient, showToast, workspaceId],
  );

  const handleTest = async (item: QuestionBankProviderStatus) => {
    if (!workspaceId || busyProvider) return;
    triggerLightHaptic();
    setBusyProvider(item.id);
    try {
      // For Mainland-only providers (21cnjy), kick the on-device MCP bridge right after calling cloud test
      // so the iPhone immediately claims & executes tools/list over Mainland network!
      if (item.id === '21cnjy') {
        setTimeout(() => triggerDeviceMcpBridgeDrain(), 250);
      }
      const res = await testQuestionBankMobile(workspaceId, item.id);
      if (Array.isArray(res.providers)) {
        setProviders(res.providers);
        queryClient.setQueryData(['question-banks-status', workspaceId], res.providers);
      }
      triggerSuccessHaptic();
      showToast(`${item.short_name}连接正常，可用 ${res.tool_count ?? 0} 个题库工具`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '检测失败', 'error');
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = (item: QuestionBankProviderStatus) => {
    if (!workspaceId || busyProvider) return;
    triggerLightHaptic();
    Alert.alert(`断开${item.short_name}？`, '断开后小派将暂停调用该题库，随时可重新授权。', [
      { text: '取消', style: 'cancel' },
      {
        text: '断开',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusyProvider(item.id);
            try {
              const res = await disconnectQuestionBankMobile(workspaceId, item.id);
              if (Array.isArray(res.providers)) {
                setProviders(res.providers);
                queryClient.setQueryData(['question-banks-status', workspaceId], res.providers);
              }
              showToast(`已断开${item.short_name}`, 'info');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '断开失败', 'error');
            } finally {
              setBusyProvider(null);
            }
          })();
        },
      },
    ]);
  };

  const handleSaveApiKey = async () => {
    if (!workspaceId || busyProvider) return;
    const key = apiKeyDraft.trim();
    if (!key) {
      showToast('请先粘贴 21世纪教育 MCP 密钥', 'warning');
      return;
    }
    triggerLightHaptic();
    setBusyProvider('21cnjy');
    try {
      // Verify 21cnjy API key directly from the phone's Mainland IP so overseas cloud region_block never blocks setup.
      let res: { ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number };
      try {
        const tools = await probeMcpToolsDirectFromDevice('21cnjy', { 'X-Api-Key': key });
        res = await saveQuestionBankClientCredentialsMobile(workspaceId, {
          provider: '21cnjy',
          authMode: 'api_key',
          apiKey: key,
          tools,
        });
      } catch {
        res = await saveQuestionBankApiKeyMobile(workspaceId, {
          provider: '21cnjy',
          apiKey: key,
        });
      }
      if (Array.isArray(res.providers)) {
        setProviders(res.providers);
        queryClient.setQueryData(['question-banks-status', workspaceId], res.providers);
      }
      setApiKeyDraft('');
      setApiKeyOpen(false);
      triggerSuccessHaptic();
      showToast(`21世纪教育密钥验证通过（${res.tool_count ?? 0} 个工具就绪）`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '密钥校验失败', 'error');
    } finally {
      setBusyProvider(null);
    }
  };

  const handleShareDetectedQr = async () => {
    if (sharingQr || !oauthFlow) return;
    triggerLightHaptic();
    if (!detectedQrImage) {
      webRef.current?.injectJavaScript('window.__edupiScanQbQr && window.__edupiScanQbQr(); true;');
      showToast('正在抓取页面上的微信二维码，请先在网页点「微信登录」', 'info');
      return;
    }
    setSharingQr(true);
    try {
      const res = await shareQrImageToWeChat(detectedQrImage, {
        prefix: `${oauthFlow.provider}-qr`,
        dialogTitle: `转发${oauthFlow.providerName}二维码到微信扫码`,
      });
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '转发失败，可改用「存相册」', 'warning');
        return;
      }
      triggerSuccessHaptic();
      showToast('发给微信「文件传输助手」后长按识别，确认完切回 EduPi 自动完成授权', 'success');
    } finally {
      setSharingQr(false);
    }
  };

  const handleSaveDetectedQr = async () => {
    if (savingQr) return;
    triggerLightHaptic();
    if (!detectedQrImage) {
      webRef.current?.injectJavaScript('window.__edupiScanQbQr && window.__edupiScanQbQr(); true;');
      showToast('未检测到二维码，请先切换到微信扫码界面', 'info');
      return;
    }
    setSavingQr(true);
    try {
      const res = await saveQrImageToPhotos(detectedQrImage);
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '保存相册失败', 'warning');
        return;
      }
      triggerSuccessHaptic();
      showToast('二维码已存相册！切去微信扫一扫选相册确认，回来自动授权', 'success');
    } finally {
      setSavingQr(false);
    }
  };

  const handleWebMessage = (evt: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(evt.nativeEvent.data) as { type?: string; image?: string };
      if (data.type === 'QB_QR_DETECTED' && typeof data.image === 'string' && data.image.length > 20) {
        setDetectedQrImage(data.image);
      }
    } catch {
      // Ignore non-JSON messages from third-party login pages
    }
  };

  // =========================================================================
  // FULL-SCREEN IN-APP OAUTH WEBVIEW + ONE-TAP WECHAT QR SHARE DOCK
  // =========================================================================
  if (oauthFlow) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvasPlain, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.separator, backgroundColor: colors.canvasPlain }]}>
          <Pressable
            accessibilityRole="button"
            disabled={exchanging}
            onPress={() => {
              triggerLightHaptic();
              setOauthFlow(null);
            }}
            style={styles.headerBtn}>
            <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
            <Text style={[typography.subheadline, { color: colors.text }]}>取消</Text>
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[typography.headline, { color: colors.text }]}>授权{oauthFlow.providerName}</Text>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
              {webCurrentUrl.replace(/^https?:\/\//, '').slice(0, 32)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              webRef.current?.reload();
            }}
            style={styles.headerBtn}>
            <SymbolIcon name="arrow.clockwise" size={16} color={colors.accent} />
          </Pressable>
        </View>

        <View style={{ flex: 1, position: 'relative' }}>
          <WebView
            ref={webRef}
            source={{ uri: oauthFlow.authorizeUrl }}
            javaScriptEnabled
            domStorageEnabled
            incognito
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled={false}
            injectedJavaScript={QR_DETECTOR_INJECTED_JS}
            injectedJavaScriptForMainFrameOnly={false}
            onLoadStart={(e) => {
              setWebLoading(true);
              setWebCurrentUrl(e.nativeEvent.url || oauthFlow.authorizeUrl);
            }}
            onLoadEnd={() => {
              setWebLoading(false);
              webRef.current?.injectJavaScript('window.__edupiScanQbQr && window.__edupiScanQbQr(); true;');
            }}
            onShouldStartLoadWithRequest={(req) => {
              if (req.url && req.url.startsWith(CALLBACK_PREFIX)) {
                void handleOAuthCallbackUrl(req.url);
                return false;
              }
              return true;
            }}
            onNavigationStateChange={(nav: WebViewNavigation) => {
              if (nav.url) {
                setWebCurrentUrl(nav.url);
                if (nav.url.startsWith(CALLBACK_PREFIX)) {
                  void handleOAuthCallbackUrl(nav.url);
                }
              }
            }}
            onMessage={handleWebMessage}
            style={{ flex: 1, backgroundColor: '#FFFFFF' }}
          />

          {webLoading || exchanging ? (
            <View style={[styles.loadingOverlay, { backgroundColor: 'rgba(255,255,255,0.84)' }]}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={[typography.subheadline, { color: '#111111', fontWeight: '600' }]}>
                {exchanging ? '正在完成安全授权并拉取题库工具…' : '正在打开官方登录授权页…'}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Bottom Smart QR Dock: 1-tap Forward to WeChat / Save to Photos */}
        <View
          style={[
            styles.qrDock,
            {
              backgroundColor: colors.canvasPlain,
              borderTopColor: colors.separator,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}>
          {detectedQrImage ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 8,
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: colors.separator,
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Image source={{ uri: detectedQrImage }} style={{ width: 40, height: 40 }} resizeMode="contain" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    已检测到登录二维码
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>
                    转发给微信文件传输助手，长按识别即可自动登录
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={sharingQr ? '调起微信…' : '转发二维码到微信扫码'}
                    icon="paperplane.fill"
                    variant="primary"
                    size="md"
                    fullWidth
                    loading={sharingQr}
                    onPress={() => void handleShareDetectedQr()}
                  />
                </View>
                <Button
                  title={savingQr ? '保存中' : '存相册'}
                  icon="square.and.arrow.down"
                  variant="secondary"
                  size="md"
                  loading={savingQr}
                  onPress={() => void handleSaveDetectedQr()}
                />
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, flex: 1, lineHeight: 18 }]}>
                支持手机号登录；点页面「微信扫码」出现二维码后，底部会自动出现一键转发微信按钮。
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  webRef.current?.injectJavaScript('window.__edupiScanQbQr && window.__edupiScanQbQr(); true;');
                  showToast('已重新扫描页面二维码', 'info');
                }}
                style={[
                  styles.scanChip,
                  { borderColor: colors.separator, backgroundColor: colors.surface, borderRadius: radii.pill },
                ]}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>抓二维码</Text>
              </Pressable>
            </View>
          )}
        </View>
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
        <Text style={[typography.headline, { color: colors.text }]}>题库与教学资源</Text>
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => {
            triggerLightHaptic();
            void loadStatuses(false);
          }}
          style={styles.headerBtn}>
          <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '600' }]}>
            {loading ? '刷新中' : '刷新'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.lg,
          paddingBottom: Math.max(insets.bottom, 20) + 28,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadStatuses(true);
            }}
          />
        }>
        <Card>
          <View style={{ gap: 6 }}>
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
              {connectedCount > 0 ? `已接入 ${connectedCount} / ${providers.length} 个题库` : '接入官方题库与课件资源'}
            </Text>
            <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
              授权后在首页直接说「搜 4 套初二数学期末真题」「按双向细目表组一份圆专题卷」或「找二次函数课件」，小派会自动调用题库并整理结果。
            </Text>
          </View>
        </Card>

        {providers.map((item) => {
          const busy = busyProvider === item.id;
          return (
            <Card key={item.id}>
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[typography.headline, { color: colors.text }]}>{item.name}</Text>
                    <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 19 }]}>
                      {item.tagline}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: item.connected ? 'rgba(22, 134, 109, 0.14)' : colors.surface,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: item.connected ? '#16866D' : colors.textMuted,
                          fontWeight: '600',
                        },
                      ]}>
                      {item.connected
                        ? item.auth_mode === 'api_key'
                          ? '已连接 · 密钥'
                          : '已连接'
                        : '未连接'}
                    </Text>
                  </View>
                </View>

                {item.connected ? (
                  <View style={{ gap: 4 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      {item.tool_count > 0 ? `已加载 ${item.tool_count} 个工具` : '连接已就绪'}
                      {item.tools.length > 0
                        ? ` · ${item.tools.slice(0, 3).map((t) => t.name).join('、')}`
                        : ''}
                    </Text>
                  </View>
                ) : null}

                {item.last_error ? (
                  <Text style={[typography.caption1, { color: colors.danger }]}>{item.last_error}</Text>
                ) : null}

                {item.connected ? (
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title={busy ? '检测中…' : '测试连接'}
                        icon="checkmark.circle"
                        variant="secondary"
                        size="md"
                        fullWidth
                        loading={busy}
                        onPress={() => void handleTest(item)}
                      />
                    </View>
                    <Button
                      title="打开网页"
                      icon="safari"
                      variant="secondary"
                      size="md"
                      disabled={busy}
                      onPress={() => {
                        triggerLightHaptic();
                        const homeUrl =
                          item.id === 'jyeoo' ? 'https://www.jyeoo.com/' : 'https://www.21cnjy.com/';
                        openInAppBrowserGlobal(homeUrl, item.short_name);
                      }}
                    />
                    <Button
                      title="断开"
                      variant="secondary"
                      size="md"
                      disabled={busy}
                      onPress={() => handleDisconnect(item)}
                    />
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <Button
                      title={busy ? '正在打开授权页…' : '微信扫码 / 账号授权连接'}
                      icon="link"
                      variant="primary"
                      size="md"
                      fullWidth
                      loading={busy}
                      onPress={() => void handleStartOAuth(item)}
                    />

                    {item.supports_api_key ? (
                      <View style={{ gap: 8 }}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            setApiKeyOpen((v) => !v);
                          }}
                          style={{ paddingVertical: 4 }}>
                          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                            {apiKeyOpen ? '收起校网通 MCP 密钥直连 ↑' : '已有校网通 MCP 密钥？点此直连 →'}
                          </Text>
                        </Pressable>

                        {apiKeyOpen ? (
                          <View style={{ gap: 8 }}>
                            <TextInput
                              value={apiKeyDraft}
                              onChangeText={setApiKeyDraft}
                              placeholder="粘贴 21世纪教育 MCP API Key"
                              placeholderTextColor={colors.textDim}
                              secureTextEntry
                              autoCapitalize="none"
                              autoCorrect={false}
                              style={[
                                styles.input,
                                {
                                  borderColor: colors.separator,
                                  backgroundColor: colors.canvasPlain,
                                  color: colors.text,
                                  borderRadius: radii.md,
                                },
                              ]}
                            />
                            <Button
                              title={busy ? '验证中…' : '保存密钥并验证'}
                              icon="key"
                              variant="secondary"
                              size="md"
                              fullWidth
                              loading={busy}
                              disabled={!apiKeyDraft.trim()}
                              onPress={() => void handleSaveApiKey()}
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                )}

                <Text style={[typography.caption2, { color: colors.textDim, lineHeight: 17 }]}>{item.note}</Text>
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    minWidth: 56,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  input: {
    height: 42,
    paddingHorizontal: 12,
    borderWidth: 1,
    fontSize: 14,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  qrDock: {
    paddingHorizontal: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  scanChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
});
