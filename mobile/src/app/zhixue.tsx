// Full-Screen Zhixue (智学网) Dual-Path Integration Route (/zhixue)
// Mobile-First Design:
//   - Zero nested RN modals — switches inline between Overview and Full-Screen WebView Login.
//   - Surgical CSS beautifier hides PC banners/footers on login.html and centers ONLY the crisp login/QR card!
//   - Zero-Password QR Mode (default): auto-displays Zhixue official QR code + 1-tap Save-to-Photos
//     (`saveBase64ImageToPhotos`) -> scan from Photos in 智学网教师端 App -> return to EduPi auto-connects!
//   - Dual-Layer Capture: JS `getToken` + Native Swift `WKWebsiteDataStore.default().httpCookieStore` (HttpOnly cookies!).
import { type Href, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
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
  endAiLiveActivity,
  readNativeWebCookies,
  startOrUpdateAiLiveActivity,
  zhixueCreateNativeQr,
  zhixuePollNativeQr,
} from 'edupi-duplex-audio';
import { saveQrImageToPhotos, shareQrImageToWeChat } from '@/utils/qrShare';
import {
  disconnectZhixue,
  fetchZhixueStatus,
  generateZhixueMonthlyReport,
  saveZhixueConfig,
  saveZhixueSession,
  syncZhixueCloud,
  type ZhixueMonthlyReportResponse,
  type ZhixueSnapshotAnalytics,
  type ZhixueStatusPayload,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SectionHeader,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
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

type WebLoginTab = 'qr' | 'account' | 'raw';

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

  // Include recent 6 calendar months + any earlier/additional months discovered on Zhixue (covers Sep/Oct/Nov/Dec full term)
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

// Surgical CSS applied ONLY on www.zhixue.com/login.html to strip giant PC banners/footers
// and center the official login/QR box cleanly for one-handed iPhone interaction.
const ZHIXUE_MOBILE_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 100vw !important;
    max-width: 100vw !important;
    overflow-x: hidden !important;
    overflow-y: auto !important;
    height: auto !important;
    background: #F4F5F7 !important;
    -webkit-text-size-adjust: 100% !important;
  }
  .cl_header, .header, .top_nav, .footer, .cl_footer,
  .imgList, .btnList, #fp-nav, .fp-nav, .download_app_box,
  .note_msg, .team_partner, .section:not(:first-child),
  .fp-section:not(:first-child), .page_down, .arrow_down {
    display: none !important;
  }
  .cl_banner, #imgPlay, .fp-section, .fp-tableCell, #fullpage {
    position: static !important;
    width: 100% !important;
    min-width: 0 !important;
    height: auto !important;
    min-height: 0 !important;
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    transform: none !important;
  }
  .cl_login_box {
    position: relative !important;
    top: auto !important;
    right: auto !important;
    left: auto !important;
    bottom: auto !important;
    float: none !important;
    margin: 14px auto 24px auto !important;
    width: calc(100vw - 24px) !important;
    max-width: 400px !important;
    min-height: 360px !important;
    height: auto !important;
    padding: 22px 20px 24px 20px !important;
    box-sizing: border-box !important;
    border-radius: 20px !important;
    background: #FFFFFF !important;
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.08) !important;
  }
  .cl_login_head {
    margin-bottom: 14px !important;
  }
  .cl_login_head span {
    font-size: 19px !important;
    font-weight: 700 !important;
    color: #1A1A1A !important;
  }
  .cl_login_switch {
    top: 14px !important;
    right: 14px !important;
  }
  .cl_login_fill, #divLogin {
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  #txtUserName, #txtPassword, #txtImageCode, #txtName {
    width: 100% !important;
    height: 48px !important;
    line-height: 48px !important;
    font-size: 16px !important;
    padding: 0 14px !important;
    margin-bottom: 12px !important;
    border-radius: 12px !important;
    border: 1px solid #D9DCE3 !important;
    box-sizing: border-box !important;
    background: #F9FAFB !important;
    background-image: none !important;
  }
  #signup_button {
    display: block !important;
    width: 100% !important;
    height: 48px !important;
    line-height: 48px !important;
    font-size: 16px !important;
    font-weight: 700 !important;
    border-radius: 12px !important;
    margin: 14px 0 10px 0 !important;
    text-align: center !important;
    background: #0DC2B3 !important;
    color: #FFFFFF !important;
  }
  .qr_login_panel {
    width: 100% !important;
    text-align: center !important;
    padding: 8px 0 !important;
  }
  .qr_login_tips {
    font-size: 14px !important;
    line-height: 1.6 !important;
    margin-bottom: 14px !important;
  }
  .qr_code_content {
    margin: 0 auto 12px auto !important;
    width: 214px !important;
    height: 214px !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    border-radius: 16px !important;
    border: 1px solid #E8ECEF !important;
    background: #FFFFFF !important;
    position: relative !important;
  }
  #qrCode, #qrCode canvas, #qrCode img {
    width: 192px !important;
    height: 192px !important;
    margin: 0 auto !important;
    display: block !important;
  }
  .thirdparty_tips {
    margin-top: 16px !important;
  }
  .thirdparty_box {
    display: flex !important;
    justify-content: center !important;
    align-items: center !important;
    gap: 28px !important;
    margin-top: 12px !important;
  }
  .thirdparty_box a {
    margin: 0 !important;
  }
  .pwd_remember {
    font-size: 14px !important;
    margin-top: 4px !important;
  }
  #slide-div, .account-freeze-confirm, .jump-url-confirm {
    width: calc(100vw - 32px) !important;
    max-width: 380px !important;
    left: 50% !important;
    transform: translateX(-50%) !important;
    margin-left: 0 !important;
    box-sizing: border-box !important;
  }
`;

const ZHIXUE_WEB_HELPER_SCRIPT = `
(function() {
  var MOBILE_CSS = ${JSON.stringify(ZHIXUE_MOBILE_CSS)};

  function setViewport(mobile) {
    try {
      var vp = document.querySelector('meta[name="viewport"]');
      if (!vp) {
        vp = document.createElement('meta');
        vp.name = 'viewport';
        if (document.head) document.head.appendChild(vp);
      }
      vp.content = mobile
        ? 'width=device-width, initial-scale=1.0, maximum-scale=1.5, user-scalable=yes'
        : 'width=1200, initial-scale=0.35, maximum-scale=2.0, user-scalable=yes';
    } catch (e) {}
  }

  window.__edupiSetLayoutMode = function(mode) {
    var existing = document.getElementById('edupi-mobile-css');
    var onLoginPage = location.pathname.indexOf('login') !== -1 || Boolean(document.querySelector('.cl_login_box'));
    if (mode === 'raw' || !onLoginPage) {
      if (existing) existing.remove();
      setViewport(false);
      return;
    }
    setViewport(true);
    if (!existing && document.head) {
      var st = document.createElement('style');
      st.id = 'edupi-mobile-css';
      st.textContent = MOBILE_CSS;
      document.head.appendChild(st);
    }
    // Destroy fullPage lock if loaded so vertical scroll works naturally
    try {
      if (window.jQuery && window.jQuery.fn && window.jQuery.fn.fullpage && typeof window.jQuery.fn.fullpage.destroy === 'function') {
        window.jQuery.fn.fullpage.destroy('all');
      }
    } catch (e) {}

    // Switch Zhixue login tab to requested mode ('qr' or 'account')
    try {
      var sw = document.getElementById('loginSwitch');
      if (sw) {
        var cur = sw.getAttribute('data-type');
        // Note: data-type="qr" means button offers "switch to qr" (currently on account tab);
        // data-type="account" means currently showing QR panel.
        if (mode === 'qr' && cur === 'qr') {
          sw.click();
        } else if (mode === 'account' && cur === 'account') {
          sw.click();
        }
      }
    } catch (e) {}

    if (mode === 'qr') {
      setTimeout(function() { window.__edupiReadQrImage && window.__edupiReadQrImage(); }, 700);
      setTimeout(function() { window.__edupiReadQrImage && window.__edupiReadQrImage(); }, 1800);
    }
  };

  window.__edupiRefreshQr = function() {
    try {
      var btn = document.getElementById('qrCodeRefresh');
      var mask = document.getElementById('qrCodeMask');
      if (btn) btn.click();
      else if (mask) mask.click();
      setTimeout(function() { window.__edupiReadQrImage && window.__edupiReadQrImage(); }, 800);
    } catch (e) {}
  };

  window.__edupiReadQrImage = function() {
    try {
      var qrRoot = document.getElementById('qrCode');
      if (!qrRoot) return;
      var dataUrl = '';
      var canvas = qrRoot.querySelector('canvas');
      if (canvas && canvas.width > 40) {
        // Draw onto a crisp white-padded 320x320 canvas so Photos scan is 100% reliable!
        var out = document.createElement('canvas');
        out.width = 360;
        out.height = 360;
        var ctx = out.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, 360, 360);
          ctx.drawImage(canvas, 36, 36, 288, 288);
          dataUrl = out.toDataURL('image/png');
        }
      } else {
        var img = qrRoot.querySelector('img');
        if (img && img.src && img.src.indexOf('data:image') === 0) {
          dataUrl = img.src;
        }
      }
      if (dataUrl && window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'ZHIXUE_QR_DATA',
          dataUrl: dataUrl
        }));
      }
    } catch (e) {}
  };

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
    // Never probe token while mid-SSO redirect on changyan.com
    if (location.hostname.indexOf('changyan.com') !== -1 || location.pathname.indexOf('/sso/') !== -1) {
      return;
    }
    var foundToken = '';
    var endpoints = [
      { url: 'https://www.zhixue.com/container/app/token/getToken', method: 'POST' },
      { url: 'https://www.zhixue.com/zxbReport/base/common/getToken', method: 'GET' }
    ];
    for (var idx = 0; idx < endpoints.length && !foundToken; idx++) {
      try {
        var ep = endpoints[idx];
        var resp = await fetch(ep.url, {
          method: ep.method,
          credentials: 'include',
          headers: ep.method === 'POST' ? { 'Content-Type': 'application/json' } : {},
          body: ep.method === 'POST' ? '{}' : undefined
        });
        if (resp.ok) {
          var j = await resp.json().catch(function() { return null; });
          foundToken = extractToken(j);
        }
      } catch (e) {}
    }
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

  if (!window.__edupiZhixueWatcherV4) {
    window.__edupiZhixueWatcherV4 = true;
    setInterval(function() {
      if (location.hostname.indexOf('zhixue.com') !== -1 && location.pathname.indexOf('/sso/') === -1) {
        window.__edupiCaptureZhixue(false);
        if (location.pathname.indexOf('login') !== -1) {
          window.__edupiReadQrImage();
        }
      }
    }, 2200);
  }
})();
true;
`;

export default function ZhixueScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [viewMode, setViewMode] = useState<'overview' | 'native_qr' | 'web_login'>('overview');
  const [webLoginTab, setWebLoginTab] = useState<WebLoginTab>('qr');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<ZhixueStatusPayload | null>(null);
  const [className, setClassName] = useState('');
  const [subjectCode, setSubjectCode] = useState('02');
  const [phaseCode, setPhaseCode] = useState('04');
  const [month, setMonth] = useState(() => getMonthChoices()[0].value);
  const [syncing, setSyncing] = useState(false);
  const [savingAuth, setSavingAuth] = useState(false);
  const [generatingReportKey, setGeneratingReportKey] = useState<string | null>(null);
  const [generatedReports, setGeneratedReports] = useState<Record<string, ZhixueMonthlyReportResponse>>({});

  // Native Mainland-IP URLSession QR Login state (ZERO WKWebView / ZERO iOS ITP!)
  const [nativeQrLoading, setNativeQrLoading] = useState(false);
  const [nativeQrDeviceId, setNativeQrDeviceId] = useState<string | null>(null);
  const [nativeQrCodeId, setNativeQrCodeId] = useState<string | null>(null);
  const [nativeQrImage, setNativeQrImage] = useState<string | null>(null);
  const [nativeQrStage, setNativeQrStage] = useState<
    'idle' | 'waiting' | 'scanned' | 'verifying' | 'expired' | 'error'
  >('idle');
  const [nativeQrMessage, setNativeQrMessage] = useState(
    '点「转发到微信扫码」直接发给文件传输助手并长按识别，或存相册用智学网 App 扫，确认后自动直连',
  );
  const nativeQrPollingRef = useRef(false);
  const nativeQrDoneRef = useRef(false);

  // Full-screen inline WKWebView state (zero nested RN Modal!)
  const [webLoading, setWebLoading] = useState(true);
  const [webUrl, setWebUrl] = useState('https://www.zhixue.com/login.html');
  const [webHint, setWebHint] = useState('忘密码推荐：直接转发二维码到微信长按识别，或存相册扫码');
  const [webKey, setWebKey] = useState(1);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [savingQr, setSavingQr] = useState(false);
  const [sharingQr, setSharingQr] = useState(false);
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const capturedOnceRef = useRef(false);

  // Collapsible manual Token/Cookie fallback
  const [manualOpen, setManualOpen] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [manualCookie, setManualCookie] = useState('');

  const monthChoices = useMemo(
    () => getMonthChoices(status?.available_months),
    [status?.available_months],
  );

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
    for (const part of jsCookies.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) map.set(k, v);
      }
    }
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
          setWebHint('尚未检测到登录态，扫码确认或点击登录后会自动捕获');
          if (manualTrigger) {
            showToast('尚未检测到智学网登录态，请完成扫码或点击登录后再试', 'warning');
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
        setWebHint(manualTrigger ? `校验未通过：${msg}` : '扫码或登录成功后将自动连接');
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

  // =========================================================================
  // NATIVE URLSESSION QR LOGIN FLOW (ZERO WKWebView / ZERO ITP BOUNCE-BACK!)
  // =========================================================================
  const startNativeQrSession = useCallback(async () => {
    setNativeQrLoading(true);
    setNativeQrStage('waiting');
    setNativeQrMessage('正在从智学网获取安全登录二维码…');
    nativeQrDoneRef.current = false;
    nativeQrPollingRef.current = false;
    try {
      const res = await zhixueCreateNativeQr();
      if (!res.ok || !res.deviceId || !res.codeId || !res.qrDataUrl) {
        setNativeQrStage('error');
        setNativeQrMessage(res.error || '二维码获取失败，请点刷新或改用网页登录');
        return;
      }
      setNativeQrDeviceId(res.deviceId);
      setNativeQrCodeId(res.codeId);
      setNativeQrImage(res.qrDataUrl);
      setNativeQrStage('waiting');
      setNativeQrMessage('点下方「保存二维码到相册」→ 智学网教师端扫一扫选相册确认，切回即可自动连接');
    } catch (err) {
      setNativeQrStage('error');
      setNativeQrMessage(err instanceof Error ? err.message : '二维码获取异常');
    } finally {
      setNativeQrLoading(false);
    }
  }, []);

  const pollNativeQrOnce = useCallback(async () => {
    if (
      !workspaceId ||
      !nativeQrDeviceId ||
      !nativeQrCodeId ||
      nativeQrPollingRef.current ||
      nativeQrDoneRef.current
    ) {
      return;
    }
    nativeQrPollingRef.current = true;
    try {
      const res = await zhixuePollNativeQr(nativeQrDeviceId, nativeQrCodeId);
      if (nativeQrDoneRef.current) return;
      if (res.status === 'scanned') {
        setNativeQrStage('scanned');
        setNativeQrMessage('已检测到扫码！请在「智学网教师端」点击确认登录…');
        return;
      }
      if (res.status === 'expired') {
        setNativeQrStage('expired');
        setNativeQrMessage('二维码已过期，点下方刷新即可重新生成');
        return;
      }
      if (res.status === 'error') {
        setNativeQrStage('error');
        setNativeQrMessage(res.error || '智学网校验异常，请刷新二维码重试');
        return;
      }
      if (res.status === 'authenticated') {
        nativeQrDoneRef.current = true;
        setNativeQrStage('verifying');
        setNativeQrMessage('扫码确认成功！正在写入云端安全会话…');
        try {
          const saved = await saveZhixueSession(workspaceId, {
            token: (res.token || '').trim() || undefined,
            cookieHeader: (res.cookieHeader || '').trim() || undefined,
            className: className.trim() || undefined,
            subjectCode,
            phaseCode,
            verify: true,
          });
          setViewMode('overview');
          triggerSuccessHaptic();
          showToast(
            saved.teacher_name
              ? `智学网已直连（${saved.teacher_name}）`
              : '智学网云端授权成功，立即点击抓数即可',
            'success',
          );
          await loadStatus(true);
        } catch (err) {
          nativeQrDoneRef.current = false;
          setNativeQrStage('error');
          const msg = err instanceof Error ? err.message : '云端校验失败';
          setNativeQrMessage(`登录校验未通过：${msg}。请刷新二维码重试`);
          triggerErrorHaptic();
          showToast(msg, 'error');
        }
      }
    } finally {
      nativeQrPollingRef.current = false;
    }
  }, [className, loadStatus, nativeQrCodeId, nativeQrDeviceId, phaseCode, showToast, subjectCode, workspaceId]);

  useEffect(() => {
    if (viewMode !== 'native_qr' || !nativeQrDeviceId || !nativeQrCodeId) return;
    if (nativeQrStage === 'expired' || nativeQrStage === 'verifying') return;
    const timer = setInterval(() => {
      void pollNativeQrOnce();
    }, 2000);
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void pollNativeQrOnce();
        setTimeout(() => {
          void pollNativeQrOnce();
        }, 1200);
      }
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [nativeQrCodeId, nativeQrDeviceId, nativeQrStage, pollNativeQrOnce, viewMode]);

  const handleShareNativeQrToWeChat = async () => {
    if (sharingQr) return;
    triggerLightHaptic();
    if (!nativeQrImage) {
      showToast('二维码正在生成，请稍候 1 秒', 'info');
      return;
    }
    setSharingQr(true);
    try {
      const res = await shareQrImageToWeChat(nativeQrImage, {
        prefix: 'zhixue-qr',
        dialogTitle: '转发智学网登录二维码到微信',
      });
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '转发失败，可改用「存相册」', 'warning');
        return;
      }
      triggerSuccessHaptic();
      setNativeQrMessage('已在微信发给文件传输助手？长按图片识别确认后，切回 EduPi 2 秒内自动直连');
    } finally {
      setSharingQr(false);
    }
  };

  const handleSaveNativeQrToPhotos = async () => {
    if (savingQr) return;
    triggerLightHaptic();
    if (!nativeQrImage) {
      showToast('二维码正在生成，请稍候 1 秒', 'info');
      return;
    }
    setSavingQr(true);
    try {
      const res = await saveQrImageToPhotos(nativeQrImage);
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '保存相册失败，可直接截屏保存', 'warning');
        return;
      }
      triggerSuccessHaptic();
      showToast('二维码已存相册！切去「智学网教师端」→ 扫一扫 → 右上角选相册确认', 'success');
      setNativeQrMessage('二维码已存相册！扫码确认后切回 EduPi，2 秒内自动直连');
    } finally {
      setSavingQr(false);
    }
  };

  // Immediately re-check Zhixue auth when teacher switches back from 智学网教师端 App after scanning QR!
  useEffect(() => {
    if (viewMode !== 'web_login') return;
    let t1: ReturnType<typeof setTimeout> | null = null;
    let t2: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        // Give QR SSO redirect (open.changyan.com -> www.zhixue.com) a moment to complete cleanly
        t1 = setTimeout(() => {
          webRef.current?.injectJavaScript(
            'window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;',
          );
        }, 900);
        t2 = setTimeout(() => {
          webRef.current?.injectJavaScript(
            'window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;',
          );
        }, 2600);
      }
    });
    return () => {
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
      sub.remove();
    };
  }, [viewMode]);

  const applyWebTab = useCallback((nextTab: WebLoginTab) => {
    triggerSelectionHaptic();
    setWebLoginTab(nextTab);
    if (nextTab === 'qr') {
      setWebHint('点下方「保存二维码到相册」→ 智学网教师端 App 扫一扫选相册，回来自动连上');
    } else if (nextTab === 'account') {
      setWebHint('已为您居中适配手机屏幕；底部也支持微信 / QQ 或找回密码');
    } else {
      setWebHint('原始电脑版网页视图，可双指缩放查看');
    }
    webRef.current?.injectJavaScript(
      `window.__edupiSetLayoutMode && window.__edupiSetLayoutMode('${nextTab}'); true;`,
    );
  }, []);

  const handleShareQrToWeChat = async () => {
    if (sharingQr) return;
    triggerLightHaptic();
    if (!qrDataUrl) {
      webRef.current?.injectJavaScript('window.__edupiReadQrImage && window.__edupiReadQrImage(); true;');
      showToast('二维码正在生成，请稍候 1 秒后再转发', 'info');
      return;
    }
    setSharingQr(true);
    try {
      const res = await shareQrImageToWeChat(qrDataUrl, {
        prefix: 'zhixue-web-qr',
        dialogTitle: '转发智学网登录二维码到微信',
      });
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '转发失败，可改用「存相册」', 'warning');
        return;
      }
      triggerSuccessHaptic();
      setWebHint('发到微信后长按二维码识别登录，确认完切回 EduPi 自动连接');
    } finally {
      setSharingQr(false);
    }
  };

  const handleSaveQrToPhotos = async () => {
    if (savingQr) return;
    triggerLightHaptic();
    if (!qrDataUrl) {
      webRef.current?.injectJavaScript('window.__edupiReadQrImage && window.__edupiReadQrImage(); true;');
      showToast('二维码正在生成，请稍候 1 秒后再点保存', 'info');
      return;
    }
    setSavingQr(true);
    try {
      const res = await saveQrImageToPhotos(qrDataUrl);
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '保存相册失败，也可直接截屏保存', 'warning');
        return;
      }
      triggerSuccessHaptic();
      showToast('二维码已存相册！打开「智学网教师端」→ 扫一扫 → 右上角选相册确认登录', 'success');
      setWebHint('二维码已存相册！切去智学网 App 扫一扫确认，回来自动登录');
    } finally {
      setSavingQr(false);
    }
  };

  const handleWebMessage = (evt: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(evt.nativeEvent.data) as {
        type?: string;
        token?: string;
        cookies?: string;
        url?: string;
        manual?: boolean;
        dataUrl?: string;
      };
      if (msg.type === 'ZHIXUE_QR_DATA' && msg.dataUrl) {
        setQrDataUrl(msg.dataUrl);
        return;
      }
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
      const isSsoJump = nav.url.includes('changyan.com') || nav.url.includes('/sso/');
      if (isSsoJump) {
        setWebHint('扫码已确认，正在完成智学网安全跳转，请稍候 1–2 秒…');
        return;
      }
      const isPostLoginUrl =
        nav.url.includes('zhixue.com') &&
        !nav.url.includes('login') &&
        !nav.url.includes('/sso/');
      if (isPostLoginUrl && !capturedOnceRef.current && !savingAuth) {
        setWebHint('已检测到登录成功，正在自动捕获安全会话…');
        webRef.current?.injectJavaScript('window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;');
        setTimeout(() => {
          if (!capturedOnceRef.current && !savingAuth) {
            capturedOnceRef.current = true;
            void verifyAndSaveCapturedAuth('', '', false);
          }
        }, 1400);
      }
    }
  };

  const handleManualCaptureTap = () => {
    triggerLightHaptic();
    if (webUrl.includes('changyan.com') || webUrl.includes('/sso/')) {
      showToast('正在完成智学网跳转，请稍等 1–2 秒后再点确认', 'info');
      return;
    }
    capturedOnceRef.current = false;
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
    const scopeLabel = formatZhixueScopeLabel(month);
    startOrUpdateAiLiveActivity({
      sessionId: syncSid,
      activityKind: 'zhixue_sync',
      status: 'running',
      taskTitle: `抓取智学网 ${scopeLabel} 学情`,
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

  const handleGenerateMonthlyReport = async (snap: ZhixueSnapshotAnalytics) => {
    if (!workspaceId || generatingReportKey) return;
    triggerLightHaptic();
    setGeneratingReportKey(snap.snapshot_key);
    try {
      const res = await generateZhixueMonthlyReport(workspaceId, {
        month: snap.month,
        className: snap.class_name,
        includeStudentPack: true,
      });
      setGeneratedReports((prev) => ({ ...prev, [snap.snapshot_key]: res }));
      triggerSuccessHaptic();
      showToast(
        res.students_with_knowledge_map > 0
          ? `月报已生成：总报 PDF + ${res.students_with_knowledge_map} 生知识图谱手册已存入材料库`
          : '月度班级学情总报 PDF 已生成并存入材料库',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成月度学情报告失败', 'error');
    } finally {
      setGeneratingReportKey(null);
    }
  };

  const subjects = status?.subjects?.length ? status.subjects : DEFAULT_SUBJECTS;
  const phases = status?.phases?.length ? status.phases : DEFAULT_PHASES;
  const snapshots = status?.snapshots ?? [];
  const paginatedSnapshots = usePaginatedList(snapshots, { initialSize: 4, pageSize: 4 });
  const connected = Boolean(status?.connected);

  // =========================================================================
  // NATIVE ZERO-ITP QR LOGIN MODE (DEFAULT · NO WKWEBVIEW BOUNCE-BACK!)
  // =========================================================================
  if (viewMode === 'native_qr') {
    const stagePill =
      nativeQrStage === 'scanned'
        ? { label: '已扫码 · 请在智学网确认', tone: 'accent' as const }
        : nativeQrStage === 'verifying'
          ? { label: '正在校验教师会话…', tone: 'accent' as const }
          : nativeQrStage === 'expired'
            ? { label: '二维码已过期', tone: 'neutral' as const }
            : nativeQrStage === 'error'
              ? { label: '获取异常', tone: 'neutral' as const }
              : { label: '等待扫码（自动检测中）', tone: 'accent' as const };

    return (
      <View style={[styles.root, { backgroundColor: colors.canvas, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.separator, backgroundColor: colors.canvasPlain }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setViewMode('overview');
            }}
            style={styles.headerBtn}>
            <SymbolIcon name="chevron.left" size={17} color={colors.text} weight="semibold" />
            <Text style={[typography.subheadline, { color: colors.text }]}>返回</Text>
          </Pressable>
          <Text style={[typography.headline, { color: colors.text }]}>智学网扫码直连</Text>
          <Pressable
            accessibilityRole="button"
            disabled={nativeQrLoading}
            onPress={() => {
              triggerLightHaptic();
              void startNativeQrSession();
            }}
            style={styles.headerBtn}>
            <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '600' }]}>刷新</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            gap: spacing.lg,
            alignItems: 'center',
            paddingBottom: insets.bottom + 36,
          }}>
          <Pill label={stagePill.label} tone={stagePill.tone} />

          <Card variant="elevated" padding="lg" style={{ width: '100%', maxWidth: 360, alignItems: 'center', gap: 16 }}>
            <View
              style={{
                width: 228,
                height: 228,
                borderRadius: 18,
                backgroundColor: '#FFFFFF',
                borderWidth: 1,
                borderColor: colors.separator,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}>
              {nativeQrLoading || !nativeQrImage ? (
                <ActivityIndicator size="large" color={colors.accent} />
              ) : (
                <Image
                  source={{ uri: nativeQrImage }}
                  style={{ width: 220, height: 220 }}
                  resizeMode="contain"
                />
              )}
              {nativeQrStage === 'expired' ? (
                <Pressable
                  onPress={() => void startNativeQrSession()}
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: 'rgba(0,0,0,0.68)', alignItems: 'center', justifyContent: 'center', gap: 8 },
                  ]}>
                  <SymbolIcon name="arrow.clockwise" size={26} color="#FFFFFF" />
                  <Text style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700' }]}>
                    点此刷新二维码
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Text style={[typography.footnote, { color: colors.textMuted, textAlign: 'center', lineHeight: 20 }]}>
              {nativeQrMessage}
            </Text>

            <View style={{ width: '100%', gap: 10 }}>
              <Button
                title={sharingQr ? '正在调起微信分享…' : '转发二维码到微信扫码'}
                icon="paperplane.fill"
                variant="primary"
                size="md"
                fullWidth
                loading={sharingQr}
                disabled={nativeQrLoading || !nativeQrImage}
                onPress={() => void handleShareNativeQrToWeChat()}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={savingQr ? '保存中…' : '存到相册'}
                    icon="square.and.arrow.down"
                    variant="secondary"
                    size="md"
                    fullWidth
                    loading={savingQr}
                    disabled={nativeQrLoading || !nativeQrImage}
                    onPress={() => void handleSaveNativeQrToPhotos()}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="已扫，检测"
                    icon="checkmark.circle"
                    variant="secondary"
                    size="md"
                    fullWidth
                    disabled={nativeQrLoading || !nativeQrCodeId}
                    onPress={() => {
                      triggerLightHaptic();
                      void pollNativeQrOnce();
                    }}
                  />
                </View>
              </View>
            </View>
          </Card>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              capturedOnceRef.current = false;
              setWebLoginTab('account');
              setWebLoading(true);
              setWebHint('已为您居中适配手机屏幕；支持账号密码 / 微信登录');
              setWebUrl('https://www.zhixue.com/login.html');
              setViewMode('web_login');
            }}
            style={{ paddingVertical: 8 }}>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              改用账号密码 / 微信网页登录 →
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  // =========================================================================
  // INLINE FULL-SCREEN BEAUTIFIED WKWEBVIEW MODE (QR + ACCOUNT + RAW)
  // =========================================================================
  if (viewMode === 'web_login') {
    const isOnLoginPage = webUrl.includes('login');
    const tabItems: { key: WebLoginTab; label: string }[] = [
      { key: 'qr', label: '扫码登录（忘密码）' },
      { key: 'account', label: '账号 / 微信' },
      { key: 'raw', label: '原网页' },
    ];

    return (
      <View style={[styles.root, { backgroundColor: colors.canvasPlain, paddingTop: insets.top }]}>
        {/* Top Nav Bar */}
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
            <Text style={[typography.headline, { color: colors.text }]}>登录智学网</Text>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
              {isOnLoginPage ? '已为手机居中优化' : webUrl.replace(/^https?:\/\//, '').slice(0, 30)}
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

        {/* 3-Mode Segmented Bar: shown only on login page so post-login pages have full view */}
        {isOnLoginPage ? (
          <View style={[styles.modeBar, { backgroundColor: colors.canvasPlain, borderBottomColor: colors.separator }]}>
            {tabItems.map((tab) => {
              const active = webLoginTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  onPress={() => applyWebTab(tab.key)}
                  style={[
                    styles.modeTab,
                    {
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption1,
                      {
                        color: active ? colors.canvas : colors.textMuted,
                        fontWeight: active ? '700' : '500',
                      },
                    ]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* Hint & Reload Status Bar */}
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
              setQrDataUrl(null);
              setWebLoading(true);
              setWebUrl('https://www.zhixue.com/login.html');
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
          originWhitelist={['https://*', 'http://*']}
          mixedContentMode="compatibility"
          userAgent={DESKTOP_SAFARI_UA}
          incognito
          sharedCookiesEnabled={false}
          thirdPartyCookiesEnabled={false}
          javaScriptEnabled
          domStorageEnabled
          scalesPageToFit
          allowsBackForwardNavigationGestures
          injectedJavaScript={ZHIXUE_WEB_HELPER_SCRIPT}
          onLoadStart={() => setWebLoading(true)}
          onLoadEnd={() => {
            setWebLoading(false);
            webRef.current?.injectJavaScript(
              `window.__edupiSetLayoutMode && window.__edupiSetLayoutMode('${webLoginTab}'); window.__edupiCaptureZhixue && window.__edupiCaptureZhixue(false); true;`,
            );
          }}
          onError={(evt) => {
            const desc = evt.nativeEvent?.description || '网页加载中断';
            setWebLoading(false);
            setWebHint(`跳转受阻（${desc.slice(0, 36)}），点右上角刷新重试`);
          }}
          renderError={() => (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14, backgroundColor: colors.canvas }}>
              <SymbolIcon name="wifi.exclamationmark" size={32} color={colors.accent} />
              <Text style={[typography.headline, { color: colors.text, textAlign: 'center' }]}>
                智学网安全跳转被中断
              </Text>
              <Text style={[typography.footnote, { color: colors.textMuted, textAlign: 'center' }]}>
                请点下方按钮重新加载登录页；若已扫码确认，也可点右上角「我已登录」。
              </Text>
              <Button
                title="重新加载智学网登录"
                variant="primary"
                onPress={() => {
                  triggerLightHaptic();
                  setQrDataUrl(null);
                  setWebLoading(true);
                  setWebUrl('https://www.zhixue.com/login.html');
                  setWebKey((k) => k + 1);
                }}
              />
            </View>
          )}
          onNavigationStateChange={handleWebNavChange}
          onMessage={handleWebMessage}
          style={{ flex: 1, backgroundColor: '#F4F5F7' }}
        />

        {/* Zero-Password QR Action Dock: shown ONLY on login page in QR tab */}
        {isOnLoginPage && webLoginTab === 'qr' ? (
          <View
            style={[
              styles.qrActionDock,
              {
                backgroundColor: colors.canvasPlain,
                borderTopColor: colors.separator,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}>
            <View style={{ flex: 1 }}>
              <Button
                title={sharingQr ? '分享中…' : '转发微信扫码'}
                icon="paperplane.fill"
                variant="primary"
                size="md"
                fullWidth
                loading={sharingQr}
                onPress={() => void handleShareQrToWeChat()}
              />
            </View>
            <Button
              title={savingQr ? '保存中' : '存相册'}
              icon="square.and.arrow.down"
              variant="secondary"
              size="md"
              loading={savingQr}
              onPress={() => void handleSaveQrToPhotos()}
            />
            <Button
              title="刷新"
              icon="arrow.clockwise"
              variant="secondary"
              size="md"
              onPress={() => {
                triggerLightHaptic();
                setQrDataUrl(null);
                webRef.current?.injectJavaScript('window.__edupiRefreshQr && window.__edupiRefreshQr(); true;');
              }}
            />
          </View>
        ) : null}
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
                          : '忘记密码也能登：一键存二维码到相册 → 智学网教师端 App 扫一扫确认，回来即自动抓数。'}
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
                      title={connected ? '重新扫码直连' : '扫码直连（推荐 · 忘密码也能登）'}
                      icon="qrcode"
                      variant="primary"
                      size="md"
                      fullWidth
                      onPress={() => {
                        triggerLightHaptic();
                        setViewMode('native_qr');
                        void startNativeQrSession();
                      }}
                    />
                  </View>
                  {connected ? (
                    <Button title="断开" variant="secondary" size="md" onPress={handleDisconnect} />
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      capturedOnceRef.current = false;
                      setWebLoginTab('account');
                      setWebLoading(true);
                      setWebHint('已为您居中适配手机屏幕；底部也支持微信 / QQ 或找回密码');
                      setWebUrl('https://www.zhixue.com/login.html');
                      setViewMode('web_login');
                    }}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      用账号密码 / 微信登录 →
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setManualOpen((v) => !v);
                    }}>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      {manualOpen ? '收起手动粘贴 ▴' : '手动粘贴 Token ▾'}
                    </Text>
                  </Pressable>
                </View>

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
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      抓取范围（支持跨月捕获最新扫描与全学期任意月份）
                    </Text>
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
                    title={
                      syncing
                        ? '正在云端直抓智学网数据…'
                        : `立即抓取 · ${formatZhixueScopeLabel(month)}`
                    }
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
                  message="点上方「扫码登录（忘密码也能登）」授权后一键抓数，小派即可随时查阅成绩并生成分层巩固卷。"
                />
              ) : (
                <View style={{ gap: spacing.sm }}>
                  {paginatedSnapshots.visibleItems.map((snap) => (
                    <Card key={snap.snapshot_key} variant="elevated" padding="md">
                      <View style={{ gap: spacing.sm }}>
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.headline, { color: colors.text }]}>
                              {snap.class_name} · {snap.subject_name}（{formatZhixueScopeLabel(snap.month)}）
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

                        {snap.weak_points && snap.weak_points.length > 0 ? (
                          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                            薄弱知识点：
                            {snap.weak_points
                              .slice(0, 3)
                              .map((w) =>
                                w.avgScoreRate !== null && w.avgScoreRate !== undefined
                                  ? `${w.title}(${w.avgScoreRate}%)`
                                  : w.title,
                              )
                              .join(' · ')}
                          </Text>
                        ) : null}

                        {snap.focus_students.length > 0 ? (
                          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                            重点关注：{snap.focus_students.slice(0, 5).map((s) => `${s.name}(${s.rate}%)`).join('、')}
                          </Text>
                        ) : null}

                        {(() => {
                          const pack = generatedReports[snap.snapshot_key];
                          const isBusy = generatingReportKey === snap.snapshot_key;
                          return (
                            <View style={{ gap: 8 }}>
                              <Button
                                title={
                                  isBusy
                                    ? '正在生成总报与每生知识图谱…'
                                    : '生成月度学情 PDF + 每生知识图谱包'
                                }
                                icon="doc.richtext"
                                variant="primary"
                                size="sm"
                                fullWidth
                                loading={isBusy}
                                disabled={Boolean(generatingReportKey)}
                                onPress={() => void handleGenerateMonthlyReport(snap)}
                              />
                              {pack ? (
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                  {pack.class_report_pdf?.signed_url ? (
                                    <Pressable
                                      accessibilityRole="button"
                                      onPress={() => {
                                        triggerLightHaptic();
                                        void WebBrowser.openBrowserAsync(
                                          pack.class_report_pdf!.signed_url!,
                                          {
                                            presentationStyle:
                                              WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
                                            dismissButtonStyle: 'close',
                                            controlsColor: colors.accent,
                                          },
                                        );
                                      }}
                                      style={[
                                        styles.chip,
                                        { backgroundColor: colors.accentSoft, borderRadius: radii.pill },
                                      ]}>
                                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                        打开班级总报 PDF ({pack.class_report_pdf.size_label || 'PDF'})
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                  {pack.student_pack_pdf?.signed_url ? (
                                    <Pressable
                                      accessibilityRole="button"
                                      onPress={() => {
                                        triggerLightHaptic();
                                        void WebBrowser.openBrowserAsync(
                                          pack.student_pack_pdf!.signed_url!,
                                          {
                                            presentationStyle:
                                              WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
                                            dismissButtonStyle: 'close',
                                            controlsColor: colors.accent,
                                          },
                                        );
                                      }}
                                      style={[
                                        styles.chip,
                                        { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill },
                                      ]}>
                                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                        打开每生知识图谱手册 ({pack.students_with_knowledge_map}人)
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                  {pack.bundle_zip?.signed_url ? (
                                    <Pressable
                                      accessibilityRole="button"
                                      onPress={() => {
                                        triggerLightHaptic();
                                        void WebBrowser.openBrowserAsync(
                                          pack.bundle_zip!.signed_url!,
                                          {
                                            presentationStyle:
                                              WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
                                            dismissButtonStyle: 'close',
                                            controlsColor: colors.accent,
                                          },
                                        );
                                      }}
                                      style={[
                                        styles.chip,
                                        { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill },
                                      ]}>
                                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                        下载完整 ZIP ({pack.bundle_zip.size_label || 'ZIP'})
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                </View>
                              ) : null}
                              <Button
                                title="让小派分析薄弱点并出分层巩固卷"
                                icon="doc.text"
                                variant="secondary"
                                size="sm"
                                fullWidth
                                onPress={() => handleAskAiAnalyze(snap)}
                              />
                            </View>
                          );
                        })()}
                      </View>
                    </Card>
                  ))}
                  <ListFoldFooter
                    visibleCount={paginatedSnapshots.visibleCount}
                    totalCount={paginatedSnapshots.totalCount}
                    initialSize={paginatedSnapshots.initialSize}
                    nextStep={paginatedSnapshots.nextStep}
                    hasMore={paginatedSnapshots.hasMore}
                    canCollapse={paginatedSnapshots.canCollapse}
                    currentPage={paginatedSnapshots.currentPage}
                    totalPages={paginatedSnapshots.totalPages}
                    unitLabel="份快照"
                    onLoadMore={paginatedSnapshots.loadMore}
                    onCollapse={paginatedSnapshots.collapse}
                  />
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
  modeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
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
  qrActionDock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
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
