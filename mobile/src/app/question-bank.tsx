// Question Bank MCP Connectors Screen (/question-bank)
// Connects 菁优网 (yoyoai) and 21世纪教育 (21cnjy) via OAuth 2.1 + PKCE + DCR (or 21cnjy API Key).
// Inside the in-app OAuth WebView:
//   - Intercepts `http://127.0.0.1:38421/oauth/callback?code=...&state=...` natively and exchanges via WorkClaw.
//   - Scans main frame + iframes (including open.weixin.qq.com) for visible WeChat login QR codes and
//     lights up a 1-tap "转发二维码到微信扫码" + "存相册" action dock so teachers never need to screenshot.

import { useQueryClient } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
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
  searchOpenQuestionsMobile,
  startQuestionBankOAuth,
  testQuestionBankMobile,
  type OpenQuestionCitation,
  type OpenQuestionItem,
  type QuestionBankProviderId,
  type QuestionBankProviderStatus,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { triggerDeviceMcpBridgeDrain } from '@/components/GlobalAppControlHost';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { openInAppBrowserGlobal } from '@/state/appControl';
import {
  exchangeDirectOAuthFromDevice,
  probeMcpToolsDirectFromDevice,
  startDirectOAuthFromDevice,
  type DirectOAuthSession,
} from '@/utils/questionBankDirect';
import {
  loadPersistedQuestionBasketSync,
  savePersistedQuestionBasket,
  type PaperPageLayout,
} from '@/utils/questionBasketStore';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  MarkdownText,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { saveQrImageToPhotos, shareQrImageToWeChat } from '@/utils/qrShare';

const OPEN_GRADES = ['不限', '七年级', '八年级', '九年级', '高一', '高二', '高三'] as const;
const OPEN_SUBJECTS = ['数学', '物理', '英语', '语文', '化学', '生物', '历史', '地理'] as const;
const OPEN_TYPES = ['综合', '选择题', '填空题', '解答题', '压轴题'] as const;
const OPEN_DIFFICULTIES = ['中档', '基础', '拔高', '压轴'] as const;
const HOT_SEARCH_TOPICS = [
  { label: '一次函数与面积', grade: '八年级', subject: '数学', query: '一次函数图像与面积 期末真题' },
  { label: '全等三角形证明', grade: '八年级', subject: '数学', query: '全等三角形 辅助线 证明真题' },
  { label: '一元二次方程应用', grade: '九年级', subject: '数学', query: '一元二次方程 实际应用 期末真题' },
  { label: '牛顿第二定律', grade: '高一', subject: '物理', query: '牛顿第二定律 受力分析 经典真题' },
  { label: '英语阅读理解', grade: '八年级', subject: '英语', query: '八年级英语 期末阅读理解真题' },
] as const;

export function buildSelectedQuestionsComposePrompt(
  selected: readonly OpenQuestionItem[],
  format: 'pdf' | 'word',
  meta: { grade?: string; subject?: string; query?: string },
): string {
  const titleHint = [meta.grade && meta.grade !== '不限' ? meta.grade : '', meta.subject || '', meta.query || '专题练习卷']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 48);
  const formatDesc =
    format === 'word'
      ? '可编辑 Word (.docx) 试卷（含班级姓名得分栏、原生公式与独立分页参考答案）'
      : '适合 A4 打印的印刷级 PDF (.pdf) 试卷（含班级姓名栏与独立分页参考答案解析）';
  // M129 (P6): Preserve complete question stems & answers (no 750-char silent truncation!)
  const bodyLines = selected.map((q, i) => {
    const ansBlock = q.answer ? `\n参考解析要点：${q.answer}` : '';
    return `【第 ${i + 1} 题 · ${q.question_type} · ${q.difficulty}】\n${q.stem}${ansBlock}`;
  });
  return [
    `请基于我在公开搜题台选好的以下 ${selected.length} 道真题（主题：${titleHint}），先用 Python 精确验算所有数值与答案，再直接排版生成一份${formatDesc}，交出成品文件卡片，聊天气泡只保留 2 句简洁摘要。`,
    '',
    ...bodyLines,
  ].join('\n');
}

export function buildSelectedQuestionsMarkdown(
  selected: readonly OpenQuestionItem[],
  meta: { grade?: string; subject?: string; query?: string },
): { title: string; contentMarkdown: string; answerKey: string } {
  const title = [meta.grade && meta.grade !== '不限' ? meta.grade : '', meta.subject || '', meta.query || '专题练习卷']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 60) || '精选真题练习卷';
  const stemLines = selected.map(
    (q, i) =>
      `### ${i + 1}. （${q.question_type} · ${q.difficulty}）\n\n${q.stem.trim()}${q.source_title ? `\n\n*来源：${q.source_title}*` : ''}`,
  );
  const answerLines = selected
    .map((q, i) =>
      q.answer && q.answer.trim()
        ? `**第 ${i + 1} 题参考答案与解析**\n\n${q.answer.trim()}`
        : `**第 ${i + 1} 题**\n\n（请结合课堂讲解核对答案）`,
    );
  return {
    title,
    contentMarkdown: `# ${title}\n\n${stemLines.join('\n\n')}`,
    answerKey: answerLines.join('\n\n'),
  };
}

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
  const routeParams = useLocalSearchParams<{ q?: string; subject?: string }>();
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

  // M107: Visual Open-Web Question Search & Basket Composer Workbench
  const [viewTab, setViewTab] = useState<'open' | 'private'>('open');
  const [searchQuery, setSearchQuery] = useState(() => (typeof routeParams.q === 'string' ? routeParams.q.trim() : ''));
  const [selectedGrade, setSelectedGrade] = useState<string>('八年级');
  const [selectedSubject, setSelectedSubject] = useState<string>(() => {
    const incoming = typeof routeParams.subject === 'string' ? routeParams.subject.trim() : '';
    return incoming && (OPEN_SUBJECTS as readonly string[]).includes(incoming) ? incoming : '数学';
  });
  const [selectedType, setSelectedType] = useState<string>('综合');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('中档');
  const [searchingOpen, setSearchingOpen] = useState(false);
  const [openResults, setOpenResults] = useState<OpenQuestionItem[]>([]);
  const [openCitations, setOpenCitations] = useState<OpenQuestionCitation[]>([]);
  const [skippedGatedCount, setSkippedGatedCount] = useState(0);
  const [lastSearchMs, setLastSearchMs] = useState<number | null>(null);
  const [initialSavedBasket] = useState(() => loadPersistedQuestionBasketSync(workspaceId));
  const [selectedIds, setSelectedIds] = useState<string[]>(
    () => initialSavedBasket?.selectedIds ?? [],
  );
  // M129 (P6) + M131: Persistent multi-query question basket (persisted per workspace on disk)
  const [basketById, setBasketById] = useState<Record<string, OpenQuestionItem>>(
    () => initialSavedBasket?.basketById ?? {},
  );
  const [includeAnswers, setIncludeAnswers] = useState<boolean>(
    () => initialSavedBasket?.includeAnswers ?? true,
  );
  const [pageLayout, setPageLayout] = useState<PaperPageLayout>(
    () => initialSavedBasket?.pageLayout ?? 'a4_portrait',
  );
  const hydratedBasketWorkspaceRef = useRef<string | null>(workspaceId);
  const [composingFormat, setComposingFormat] = useState<'pdf' | 'word' | null>(null);
  const [expandedAnswerIds, setExpandedAnswerIds] = useState<Record<string, boolean>>({});
  const [searchError, setSearchError] = useState<string | null>(null);
  // M119: Collapsible filter drawer — auto-folds after results arrive to maximize question reading space
  const [filtersExpanded, setFiltersExpanded] = useState(true);

  useEffect(() => {
    if (!workspaceId || hydratedBasketWorkspaceRef.current === workspaceId) return;
    hydratedBasketWorkspaceRef.current = workspaceId;
    const timer = setTimeout(() => {
      const saved = loadPersistedQuestionBasketSync(workspaceId);
      setSelectedIds(saved?.selectedIds ?? []);
      setBasketById(saved?.basketById ?? {});
      setIncludeAnswers(saved?.includeAnswers ?? true);
      setPageLayout(saved?.pageLayout ?? 'a4_portrait');
    }, 0);
    return () => clearTimeout(timer);
  }, [workspaceId]);

  useEffect(() => {
    if (!workspaceId || hydratedBasketWorkspaceRef.current !== workspaceId) return;
    savePersistedQuestionBasket({
      workspaceId,
      selectedIds,
      basketById,
      includeAnswers,
      pageLayout,
    });
  }, [basketById, includeAnswers, pageLayout, selectedIds, workspaceId]);

  const handleOpenQuestionSearch = useCallback(
    async (overrides?: { query?: string; grade?: string; subject?: string }) => {
      if (!workspaceId || searchingOpen) return;
      const q = (overrides?.query ?? searchQuery).trim();
      if (!q) {
        showToast('请先输入知识点或点下方热门专题', 'warning');
        return;
      }
      const grade = overrides?.grade ?? selectedGrade;
      const subject = overrides?.subject ?? selectedSubject;
      if (overrides?.query !== undefined) setSearchQuery(q);
      if (overrides?.grade !== undefined) setSelectedGrade(grade);
      if (overrides?.subject !== undefined) setSelectedSubject(subject);

      triggerLightHaptic();
      setSearchingOpen(true);
      setSearchError(null);
      try {
        const res = await searchOpenQuestionsMobile(workspaceId, {
          query: q,
          grade: grade === '不限' ? '' : grade,
          subject,
          question_type: selectedType === '综合' ? '' : selectedType,
          difficulty: selectedDifficulty,
          count: 5,
        });
        const incoming = res.questions || [];
        setOpenResults(incoming);
        setOpenCitations(res.open_citations?.length ? res.open_citations : res.citations || []);
        setSkippedGatedCount(res.skipped_gated_domains || 0);
        setLastSearchMs(res.ms ?? null);
        // Merge incoming questions into persistent basket without wiping previously selected items from earlier searches
        setBasketById((prev) => {
          const next = { ...prev };
          for (const item of incoming) {
            next[item.id] = item;
          }
          return next;
        });
        setSelectedIds((prev) => {
          if (prev.length === 0) return incoming.map((item) => item.id);
          const merged = new Set(prev);
          for (const item of incoming) merged.add(item.id);
          return Array.from(merged);
        });
        setExpandedAnswerIds({});
        if ((res.questions || []).length > 0) {
          setFiltersExpanded(false);
        }
        triggerSuccessHaptic();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '全网公开搜题失败，请重试';
        setSearchError(msg);
        triggerErrorHaptic();
      } finally {
        setSearchingOpen(false);
      }
    },
    [
      searchQuery,
      searchingOpen,
      selectedDifficulty,
      selectedGrade,
      selectedSubject,
      selectedType,
      showToast,
      workspaceId,
    ],
  );

  const selectedQuestionItems = useMemo(
    () =>
      selectedIds
        .map((id) => basketById[id] || openResults.find((q) => q.id === id))
        .filter((q): q is OpenQuestionItem => Boolean(q)),
    [basketById, openResults, selectedIds],
  );

  const toggleSelectQuestion = useCallback((id: string) => {
    triggerSelectionHaptic();
    const matched = openResults.find((q) => q.id === id);
    if (matched) {
      setBasketById((prev) => ({ ...prev, [id]: matched }));
    }
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, [openResults]);

  const handleComposeSelected = useCallback(
    (format: 'pdf' | 'word') => {
      if (selectedQuestionItems.length === 0 || composingFormat) return;
      triggerSuccessHaptic();
      if (workspaceId) {
        const { title, contentMarkdown, answerKey } = buildSelectedQuestionsMarkdown(
          selectedQuestionItems,
          { grade: selectedGrade, subject: selectedSubject, query: searchQuery },
        );
        setComposingFormat(format);
        void triggerHeadlessJob({
          workspaceId,
          jobKind: 'compose_paper',
          title,
          contentMarkdown,
          answerKey: includeAnswers ? answerKey : '',
          subject: selectedSubject,
          format: format === 'word' ? 'word_docx' : 'latex_pdf',
          includeExamHeader: true,
          pageLayout,
        })
          .then(() => {
            showToast(
              `已提交后台直出（${selectedQuestionItems.length} 题 · ${format === 'word' ? 'Word' : 'PDF'} · ${includeAnswers ? '含答案解析' : '纯学生卷'} · ${pageLayout === 'a3_two_col' ? 'A3 双栏' : 'A4 单栏'}）`,
              'success',
            );
          })
          .catch((err) => {
            triggerErrorHaptic();
            showToast(err instanceof Error ? err.message : '直出排版启动失败，请稍后重试', 'error');
          })
          .finally(() => setComposingFormat(null));
        return;
      }
      const prompt = buildSelectedQuestionsComposePrompt(selectedQuestionItems, format, {
        grade: selectedGrade,
        subject: selectedSubject,
        query: searchQuery,
      });
      router.push({
        pathname: '/chat',
        params: {
          prompt,
          autoSend: '1',
        },
      } as Href);
    },
    [
      composingFormat,
      includeAnswers,
      pageLayout,
      router,
      searchQuery,
      selectedGrade,
      selectedQuestionItems,
      selectedSubject,
      showToast,
      workspaceId,
    ],
  );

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
        <Text style={[typography.headline, { color: colors.text }]}>公开搜题与组卷</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerSelectionHaptic();
            setViewTab((prev) => (prev === 'open' ? 'private' : 'open'));
          }}
          style={[
            styles.privateSwitchPill,
            {
              backgroundColor: viewTab === 'private' ? colors.accentSoft : colors.surfaceSoft,
              borderColor: viewTab === 'private' ? colors.accent : colors.border,
              borderRadius: radii.pill,
            },
          ]}>
          <Text
            style={[
              typography.caption1,
              {
                color: viewTab === 'private' ? colors.accent : colors.textMuted,
                fontWeight: '600',
              },
            ]}>
            {viewTab === 'private'
              ? '返回搜题'
              : connectedCount > 0
                ? `私有库(${connectedCount})`
                : '私有账号'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.md,
          paddingBottom:
            Math.max(insets.bottom, 20) +
            (viewTab === 'open' && selectedQuestionItems.length > 0 ? 112 : 28),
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
        {viewTab === 'open' ? (
          <>
            <HeadlessJobsBanner workspaceId={workspaceId} />
            <Card>
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <SymbolIcon name="globe.asia.australia.fill" size={15} color={colors.accent} />
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                      免登录全网公开搜题
                    </Text>
                  </View>
                  <Pill label="无需外部账号" tone="accent" />
                </View>

                <View
                  style={[
                    styles.searchInputBox,
                    {
                      backgroundColor: colors.canvasPlain,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="magnifyingglass" size={15} color={colors.textDim} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="输入知识点或真题关键词，如：一次函数与面积 期末"
                    placeholderTextColor={colors.textDim}
                    returnKeyType="search"
                    onSubmitEditing={() => void handleOpenQuestionSearch()}
                    style={[typography.body, styles.searchInputField, { color: colors.text }]}
                  />
                  {searchQuery.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清空搜索词"
                      hitSlop={8}
                      onPress={() => setSearchQuery('')}>
                      <SymbolIcon name="xmark.circle.fill" size={15} color={colors.textDim} />
                    </Pressable>
                  ) : null}
                </View>

                {/* M119: Collapsible Filter Summary & Toggle Bar */}
                <View style={styles.filterSummaryRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                    <SymbolIcon name="line.3.horizontal.decrease.circle" size={13} color={colors.accent} />
                    <Text
                      numberOfLines={1}
                      style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
                      筛选条件：{selectedGrade} · {selectedSubject} · {selectedType} · {selectedDifficulty}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={filtersExpanded ? '收起筛选条件' : '展开筛选条件'}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setFiltersExpanded((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.filterTogglePill,
                      {
                        backgroundColor: filtersExpanded ? colors.surfaceSoft : colors.accentSoft,
                        borderColor: filtersExpanded ? colors.separator : colors.accentBorder,
                        borderRadius: radii.pill,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        {
                          color: filtersExpanded ? colors.textMuted : colors.accent,
                          fontWeight: '600',
                        },
                      ]}>
                      {filtersExpanded ? '收起筛选' : '调整筛选'}
                    </Text>
                    <SymbolIcon
                      name={filtersExpanded ? 'chevron.up' : 'chevron.down'}
                      size={10}
                      color={filtersExpanded ? colors.textMuted : colors.accent}
                      weight="semibold"
                    />
                  </Pressable>
                </View>

                {/* 4 Compact Filter Chip Rows (collapsible once results load) */}
                {filtersExpanded ? (
                  <View style={{ gap: 8 }}>
                    {(
                      [
                        { label: '年级', items: OPEN_GRADES, value: selectedGrade, setter: setSelectedGrade },
                        { label: '学科', items: OPEN_SUBJECTS, value: selectedSubject, setter: setSelectedSubject },
                        { label: '题型', items: OPEN_TYPES, value: selectedType, setter: setSelectedType },
                        { label: '难度', items: OPEN_DIFFICULTIES, value: selectedDifficulty, setter: setSelectedDifficulty },
                      ] as const
                    ).map((group) => (
                      <View key={group.label} style={styles.filterGroupRow}>
                        <Text style={[typography.caption2, { color: colors.textDim, width: 30, fontWeight: '600' }]}>
                          {group.label}
                        </Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.filterChipRow}>
                          {group.items.map((opt) => {
                            const active = group.value === opt;
                            return (
                              <Pressable
                                key={opt}
                                accessibilityRole="button"
                                onPress={() => {
                                  triggerSelectionHaptic();
                                  group.setter(opt);
                                }}
                                style={[
                                  styles.filterPill,
                                  {
                                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                                    borderColor: active ? colors.accent : colors.separator,
                                    borderRadius: radii.pill,
                                  },
                                ]}>
                                <Text
                                  style={[
                                    typography.caption1,
                                    {
                                      color: active ? colors.accent : colors.textMuted,
                                      fontWeight: active ? '700' : '500',
                                    },
                                  ]}>
                                  {opt}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      </View>
                    ))}
                  </View>
                ) : null}

                <Button
                  title={searchingOpen ? '正在全网提取公开真题…' : '免登录全网找真题'}
                  icon="magnifyingglass"
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={searchingOpen}
                  disabled={searchingOpen || !searchQuery.trim()}
                  onPress={() => void handleOpenQuestionSearch()}
                />

                {/* Hot Starter Topic Chips (auto-hidden once question cards are displayed) */}
                {openResults.length === 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterChipRow}>
                    {HOT_SEARCH_TOPICS.map((topic) => (
                      <Pressable
                        key={topic.label}
                        accessibilityRole="button"
                        disabled={searchingOpen}
                        onPress={() =>
                          void handleOpenQuestionSearch({
                            query: topic.query,
                            grade: topic.grade,
                            subject: topic.subject,
                          })
                        }
                        style={[
                          styles.topicPill,
                          {
                            backgroundColor: colors.canvasPlain,
                            borderColor: colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <SymbolIcon name="sparkles" size={11} color={colors.accent} />
                        <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                          {topic.label}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            </Card>

            {searchError ? (
              <Card>
                <View style={{ gap: 6 }}>
                  <Text style={[typography.footnote, { color: colors.danger }]}>{searchError}</Text>
                </View>
              </Card>
            ) : null}

            {openResults.length > 0 ? (
              <View style={{ gap: 10 }}>
                <View style={styles.resultsHeaderRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                      找到 {openResults.length} 道公开真题
                      {lastSearchMs ? ` · ${(lastSearchMs / 1000).toFixed(1)}s` : ''}
                    </Text>
                    {skippedGatedCount > 0 ? (
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        已自动跳过 {skippedGatedCount} 个需登录或付费下载的外部站点
                      </Text>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      if (selectedIds.length === openResults.length) {
                        setSelectedIds([]);
                      } else {
                        setSelectedIds(openResults.map((q) => q.id));
                      }
                    }}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      {selectedIds.length === openResults.length ? '全部取消' : '全选入篮'}
                    </Text>
                  </Pressable>
                </View>

                {openResults.map((q) => {
                  const checked = selectedIds.includes(q.id);
                  const ansOpen = Boolean(expandedAnswerIds[q.id]);
                  return (
                    <Card key={q.id}>
                      <View style={{ gap: 10 }}>
                        <View style={styles.questionCardHead}>
                          <Pressable
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked }}
                            accessibilityLabel={checked ? '移出选题篮' : '加入选题篮'}
                            onPress={() => toggleSelectQuestion(q.id)}
                            style={styles.questionCheckRow}>
                            <SymbolIcon
                              name={checked ? 'checkmark.circle.fill' : 'circle'}
                              size={20}
                              color={checked ? colors.accent : colors.textDim}
                            />
                            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                              第 {q.index} 题
                            </Text>
                          </Pressable>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Pill label={q.question_type} tone="neutral" />
                            <Pill label={q.difficulty} tone={checked ? 'accent' : 'neutral'} />
                          </View>
                        </View>

                        <MarkdownText content={q.stem} />

                        <View style={styles.questionCardFooter}>
                          {q.answer ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => {
                                triggerLightHaptic();
                                setExpandedAnswerIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
                              }}
                              style={styles.answerToggleBtn}>
                              <SymbolIcon
                                name={ansOpen ? 'chevron.up' : 'chevron.down'}
                                size={11}
                                color={colors.accent}
                                weight="semibold"
                              />
                              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                                {ansOpen ? '收起答案解析' : '查看参考答案与解析'}
                              </Text>
                            </Pressable>
                          ) : (
                            <Text style={[typography.caption2, { color: colors.textDim }]}>
                              出卷时自动由 Python 验算补全解析
                            </Text>
                          )}
                          {q.source_url ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => {
                                triggerLightHaptic();
                                openInAppBrowserGlobal(q.source_url, q.source_title || '公开来源');
                              }}
                              style={styles.sourceRefBtn}>
                              <Text
                                numberOfLines={1}
                                style={[typography.caption2, { color: colors.textMuted, maxWidth: 140 }]}>
                                {q.source_title}
                              </Text>
                              <SymbolIcon name="arrow.up.right" size={10} color={colors.textDim} />
                            </Pressable>
                          ) : null}
                        </View>

                        {ansOpen && q.answer ? (
                          <View
                            style={[
                              styles.answerBox,
                              {
                                backgroundColor: colors.surfaceSoft,
                                borderColor: colors.separator,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            <MarkdownText content={q.answer} />
                          </View>
                        ) : null}
                      </View>
                    </Card>
                  );
                })}

                {openCitations.length > 0 ? (
                  <View style={{ gap: 4, paddingHorizontal: 2 }}>
                    <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                      公开来源参考（均无需登录）
                    </Text>
                    {openCitations.slice(0, 4).map((cite) => (
                      <Pressable
                        key={cite.url}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          openInAppBrowserGlobal(cite.url, cite.title);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 2 }}>
                        <SymbolIcon name="link" size={11} color={colors.textMuted} />
                        <Text
                          numberOfLines={1}
                          style={[typography.caption2, { color: colors.textMuted, flex: 1 }]}>
                          {cite.title}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : !searchingOpen ? (
              <Card>
                <View style={{ gap: 6 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    选好题目，一键直出印刷 PDF 或可编辑 Word
                  </Text>
                  <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                    点上方任意热门专题，或输入章节知识点开始搜索。搜出的公开真题可直接勾选加入底部「选题篮」，交给小派自动验算答案并排好整套试卷。
                  </Text>
                </View>
              </Card>
            ) : null}
          </>
        ) : (
          <>
            <Card>
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    {connectedCount > 0 ? `已接入 ${connectedCount} / ${providers.length} 个私有题库账号` : '可选：绑定学校/个人私有题库账号'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={loading}
                    onPress={() => {
                      triggerLightHaptic();
                      void loadStatuses(false);
                    }}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      {loading ? '刷新中' : '刷新状态'}
                    </Text>
                  </Pressable>
                </View>
                <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                  平时找真题和组卷默认使用免登录全网公开搜题即可；仅当您希望调用自有菁优网或 21 世纪教育账号资源时，再在此按需连接。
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
          </>
        )}
      </ScrollView>

      {/* M107 Floating Question Basket Dock */}
      {viewTab === 'open' && selectedQuestionItems.length > 0 ? (
        <View
          style={[
            styles.basketDock,
            {
              backgroundColor: colors.canvasPlain,
              borderTopColor: colors.separator,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}>
          <View style={styles.basketHeadRow}>
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
              选题篮 · 已选 {selectedQuestionItems.length} 题（自动持久保存）
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setSelectedIds([]);
                setBasketById({});
              }}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>清空题篮</Text>
            </Pressable>
          </View>
          <View style={styles.basketOptionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setIncludeAnswers((prev) => !prev);
              }}
              style={[
                styles.filterTogglePill,
                {
                  backgroundColor: includeAnswers ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: includeAnswers ? colors.accent : colors.border,
                  borderRadius: radii.pill,
                },
              ]}>
              <SymbolIcon
                name={includeAnswers ? 'checkmark.circle.fill' : 'doc.plaintext'}
                size={11}
                color={includeAnswers ? colors.accent : colors.textMuted}
              />
              <Text
                style={[
                  typography.caption2,
                  { color: includeAnswers ? colors.accent : colors.textMuted, fontWeight: '600' },
                ]}>
                {includeAnswers ? '教师版 · 含参考答案' : '学生版 · 不含答案'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setPageLayout((prev) => (prev === 'a4_portrait' ? 'a3_two_col' : 'a4_portrait'));
              }}
              style={[
                styles.filterTogglePill,
                {
                  backgroundColor:
                    pageLayout === 'a3_two_col' ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: pageLayout === 'a3_two_col' ? colors.accent : colors.border,
                  borderRadius: radii.pill,
                },
              ]}>
              <SymbolIcon
                name={pageLayout === 'a3_two_col' ? 'rectangle.split.2x1' : 'doc'}
                size={11}
                color={pageLayout === 'a3_two_col' ? colors.accent : colors.textMuted}
              />
              <Text
                style={[
                  typography.caption2,
                  {
                    color: pageLayout === 'a3_two_col' ? colors.accent : colors.textMuted,
                    fontWeight: '600',
                  },
                ]}>
                {pageLayout === 'a3_two_col' ? 'A3 双栏卷' : 'A4 单栏卷'}
              </Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button
                title={composingFormat === 'pdf' ? '排版中…' : '排印刷 PDF 卷'}
                icon="doc.richtext"
                variant="primary"
                size="md"
                loading={composingFormat === 'pdf'}
                disabled={composingFormat !== null}
                fullWidth
                onPress={() => handleComposeSelected('pdf')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={composingFormat === 'word' ? '排版中…' : '排可编辑 Word'}
                icon="doc.text"
                variant="secondary"
                size="md"
                loading={composingFormat === 'word'}
                disabled={composingFormat !== null}
                fullWidth
                onPress={() => handleComposeSelected('word')}
              />
            </View>
          </View>
        </View>
      ) : null}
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
  privateSwitchPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    minHeight: 42,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInputField: {
    flex: 1,
    paddingVertical: 8,
  },
  filterSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 4,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topicPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  questionCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  questionCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  questionCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  answerToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  sourceRefBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  answerBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  basketDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 8,
  },
  basketHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  basketOptionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
});
