// M62: In-App Persistent-Session Browser Sheet (for Jyeoo PaperUrl & 21cnjy Resource Downloads)
// 100% user-operated visible WKWebView:
// - Shares persistent iOS WKWebsiteDataStore cookies (`sharedCookiesEnabled`) locally on device so the teacher
//   only logs in once and future PaperUrl / resource pages open already authenticated.
// - Intercepts user-triggered file downloads (`onFileDownload` via native WKHTTPCookieStore URLSession downloader,
//   plus client-side `blob:` / `data:` anchor downloads) and offers 1-tap:
//     1) Bring back to active Chat composer for AI editing / variants / answer keys
//     2) Save permanently into EduPi Materials library
//     3) Print / Share via native iOS Share Sheet (AirPrint / WeChat / Files)

import { useQueryClient } from '@tanstack/react-query';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import {
  downloadFileWithWebViewCookies,
  saveBase64FileToCache,
} from 'edupi-duplex-audio';
import { uploadAndIntakeMaterial } from '@/api';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { shareQrImageToWeChat } from '@/utils/qrShare';

export interface InAppDownloadedFile {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface InAppBrowserViewProps {
  url: string;
  initialTitle?: string;
  onClose: () => void;
  onSendFileToChat: (file: InAppDownloadedFile) => void;
}

export interface InAppBrowserSheetProps {
  visible: boolean;
  url: string | null;
  initialTitle?: string;
  onClose: () => void;
  onSendFileToChat: (file: InAppDownloadedFile) => void;
}

const DIRECT_BINARY_EXT_RE = /\.(docx|doc|pdf|pptx|ppt|xlsx|xls|zip|rar)$/i;

export function normalizeInAppBrowserUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'http:' &&
      (host === 'jyeoo.com' ||
        host.endsWith('.jyeoo.com') ||
        host === '21cnjy.com' ||
        host.endsWith('.21cnjy.com'))
    ) {
      parsed.protocol = 'https:';
      return parsed.toString();
    }
  } catch {
    // keep raw url
  }
  return clean;
}

// Lightweight injected helper strictly for:
// 1) Forwarding user-clicked client-side `blob:` / `data:` download anchors to React Native
// 2) Scanning visible WeChat login QR images ONLY when user taps "存登录码"
const INJECTED_BROWSER_HELPER_JS = `
(function() {
  if (window.__edupiInAppBrowserHooked) return;
  window.__edupiInAppBrowserHooked = true;

  function forwardBlobUrl(href, fileName) {
    try {
      fetch(href)
        .then(function(r) { return r.blob(); })
        .then(function(blob) {
          if (!blob || blob.size > 30 * 1024 * 1024) return;
          var reader = new FileReader();
          reader.onloadend = function() {
            if (typeof reader.result === 'string' && window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'blob_download',
                fileName: fileName || '试卷下载',
                mimeType: blob.type || 'application/octet-stream',
                dataUrl: reader.result
              }));
            }
          };
          reader.readAsDataURL(blob);
        })
        .catch(function() {});
    } catch (e) {}
  }

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    try {
      var href = this.getAttribute('href') || this.href || '';
      var dl = this.getAttribute('download');
      if (href && (href.indexOf('blob:') === 0 || (dl !== null && href.indexOf('data:') === 0))) {
        forwardBlobUrl(href, dl || document.title || '试卷下载');
        return;
      }
    } catch (e) {}
    return origClick.apply(this, arguments);
  };

  document.addEventListener('click', function(ev) {
    try {
      var el = ev.target;
      while (el && el.tagName !== 'A') el = el.parentElement;
      if (!el) return;
      var href = el.getAttribute('href') || el.href || '';
      var dl = el.getAttribute('download');
      if (href && (href.indexOf('blob:') === 0 || (dl !== null && href.indexOf('data:') === 0))) {
        ev.preventDefault();
        forwardBlobUrl(href, dl || el.textContent || document.title || '试卷下载');
      }
    } catch (e) {}
  }, true);

  window.__edupiScanLoginQr = function() {
    try {
      var imgs = Array.prototype.slice.call(document.querySelectorAll('img, canvas'));
      for (var i = 0; i < imgs.length; i++) {
        var el = imgs[i];
        var rect = el.getBoundingClientRect();
        if (rect.width < 110 || rect.height < 110) continue;
        var ratio = rect.width / Math.max(1, rect.height);
        if (ratio < 0.78 || ratio > 1.28) continue;
        if (el.tagName === 'CANVAS') {
          try {
            var d = el.toDataURL('image/png');
            if (d && d.length > 500) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'login_qr', src: d }));
              return;
            }
          } catch (e) {}
        } else if (el.src) {
          var s = String(el.src);
          var hint = (s + ' ' + (el.alt || '') + ' ' + (el.className || '')).toLowerCase();
          if (hint.indexOf('qr') >= 0 || hint.indexOf('wechat') >= 0 || hint.indexOf('wx') >= 0 || hint.indexOf('code') >= 0 || s.indexOf('data:image/') === 0) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'login_qr', src: s }));
            return;
          }
        }
      }
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'login_qr', src: '' }));
    } catch (e) {}
  };
})();
true;
`;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileBadge(fileName: string, mimeType: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.docx') || lower.endsWith('.doc') || mimeType.includes('word')) return 'WORD';
  if (lower.endsWith('.pdf') || mimeType.includes('pdf')) return 'PDF';
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt') || mimeType.includes('presentation')) return 'PPT';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || mimeType.includes('sheet')) return 'EXCEL';
  if (lower.endsWith('.zip') || lower.endsWith('.rar')) return 'ZIP';
  return 'FILE';
}

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl.slice(0, 32);
  }
}

export function InAppBrowserView({
  url,
  initialTitle,
  onClose,
  onSendFileToChat,
}: InAppBrowserViewProps) {
  const { colors, isDark, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  const normalizedInitialUrl = useMemo(() => normalizeInAppBrowserUrl(url || ''), [url]);
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const currentUrlRef = useRef<string>(normalizedInitialUrl);
  const pageTitleRef = useRef<string>(initialTitle || '');
  const downloadInFlightRef = useRef(false);

  const [sourceUrl, setSourceUrl] = useState<string>(normalizedInitialUrl);
  const [currentUrl, setCurrentUrl] = useState<string>(normalizedInitialUrl);
  const [pageTitle, setPageTitle] = useState<string>(initialTitle?.trim() || '题库浏览器');
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [progress, setProgress] = useState(normalizedInitialUrl ? 0.15 : 0);
  const [downloadingText, setDownloadingText] = useState<string | null>(null);
  const [downloadedFile, setDownloadedFile] = useState<InAppDownloadedFile | null>(null);
  const [savingToLibrary, setSavingToLibrary] = useState(false);
  const [savedToLibrary, setSavedToLibrary] = useState(false);

  const isHttps = useMemo(() => currentUrl.startsWith('https://'), [currentUrl]);
  const hostLabel = useMemo(() => extractHost(currentUrl || sourceUrl), [currentUrl, sourceUrl]);

  const startNativeCookieDownload = useCallback(
    async (downloadUrl: string) => {
      if (downloadInFlightRef.current) return;
      downloadInFlightRef.current = true;
      setDownloadingText('正在带着登录态下载试卷文件…');
      setDownloadedFile(null);
      setSavedToLibrary(false);
      triggerLightHaptic();
      try {
        const res = await downloadFileWithWebViewCookies(
          downloadUrl,
          currentUrlRef.current,
          pageTitleRef.current,
        );
        if (!res.ok || !res.uri || !res.fileName) {
          triggerErrorHaptic();
          showToast(res.error || '下载失败，请先确认已在当前网页登录', 'warning');
          return;
        }
        setDownloadedFile({
          uri: res.uri,
          fileName: res.fileName,
          mimeType: res.mimeType || 'application/octet-stream',
          sizeBytes: res.sizeBytes || 0,
        });
        triggerSuccessHaptic();
        showToast(`已下载「${res.fileName}」`, 'success');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '文件下载失败', 'error');
      } finally {
        setDownloadingText(null);
        downloadInFlightRef.current = false;
      }
    },
    [showToast],
  );

  const handleWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: {
        type?: string;
        fileName?: string;
        mimeType?: string;
        dataUrl?: string;
        src?: string;
      };
      try {
        msg = JSON.parse(event.nativeEvent.data) as typeof msg;
      } catch {
        return;
      }

      if (msg.type === 'blob_download' && msg.dataUrl) {
        if (downloadInFlightRef.current) return;
        downloadInFlightRef.current = true;
        setDownloadingText('正在保存下载文件…');
        setDownloadedFile(null);
        setSavedToLibrary(false);
        void saveBase64FileToCache(
          msg.dataUrl,
          msg.fileName || pageTitleRef.current || '试卷下载',
          msg.mimeType || 'application/octet-stream',
        )
          .then((res) => {
            if (!res.ok || !res.uri || !res.fileName) {
              triggerErrorHaptic();
              showToast(res.error || '保存文件失败', 'warning');
              return;
            }
            setDownloadedFile({
              uri: res.uri,
              fileName: res.fileName,
              mimeType: res.mimeType || 'application/octet-stream',
              sizeBytes: res.sizeBytes || 0,
            });
            triggerSuccessHaptic();
            showToast(`已保存「${res.fileName}」`, 'success');
          })
          .finally(() => {
            setDownloadingText(null);
            downloadInFlightRef.current = false;
          });
        return;
      }

      if (msg.type === 'login_qr') {
        if (!msg.src) {
          showToast('当前页未检测到微信二维码，请先点网页上的「微信登录」', 'info');
          return;
        }
        void shareQrImageToWeChat(msg.src, {
          prefix: 'edupi-qb-login-qr',
          dialogTitle: '转发登录二维码到微信扫码',
        }).then((res) => {
          if (!res.ok) {
            showToast(res.error || '未能调起微信扫码分享', 'warning');
          }
        });
      }
    },
    [showToast],
  );

  const handleShareOrPrint = async () => {
    if (!downloadedFile) return;
    triggerLightHaptic();
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        showToast('当前设备暂不支持系统分享面板', 'warning');
        return;
      }
      await Sharing.shareAsync(downloadedFile.uri, {
        mimeType: downloadedFile.mimeType,
        dialogTitle: downloadedFile.fileName,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开分享面板失败', 'error');
    }
  };

  const handleSaveToMaterials = async () => {
    if (!downloadedFile || !workspaceId || savingToLibrary) return;
    setSavingToLibrary(true);
    triggerLightHaptic();
    try {
      const cleanTitle = downloadedFile.fileName.replace(/\.[^.]+$/, '') || downloadedFile.fileName;
      await uploadAndIntakeMaterial(workspaceId, {
        title: cleanTitle.slice(0, 120),
        fileName: downloadedFile.fileName,
        contentType: downloadedFile.mimeType,
        fileUri: downloadedFile.uri,
        kind: 'document',
      });
      setSavedToLibrary(true);
      void queryClient.invalidateQueries({ queryKey: queryKeys.materials(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
      triggerSuccessHaptic();
      showToast('已存入 EduPi 材料库，小派可随时检索改题', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '存入材料库失败', 'error');
    } finally {
      setSavingToLibrary(false);
    }
  };

  const handleBringBackToChat = () => {
    if (!downloadedFile) return;
    triggerSuccessHaptic();
    onSendFileToChat(downloadedFile);
  };

  if (!sourceUrl) return null;

  const headerTopInset = Platform.OS === 'ios' ? Math.max(insets.top, 44) : insets.top;

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas, paddingTop: headerTopInset }]}>
        {/* Top Browser Chrome */}
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.separator,
            },
          ]}>
          <View style={styles.headerSide}>
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                onClose();
              }}
              hitSlop={8}
              style={[styles.iconBtn, { backgroundColor: colors.surfaceSoft }]}>
              <SymbolIcon name="xmark" size={16} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={() => webRef.current?.goBack()}
              disabled={!canGoBack}
              hitSlop={6}
              style={[styles.iconBtn, { opacity: canGoBack ? 1 : 0.35 }]}>
              <SymbolIcon name="chevron.left" size={17} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={() => webRef.current?.goForward()}
              disabled={!canGoForward}
              hitSlop={6}
              style={[styles.iconBtn, { opacity: canGoForward ? 1 : 0.35 }]}>
              <SymbolIcon name="chevron.right" size={17} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.titleBox}>
            <Text style={[styles.titleText, { color: colors.text }]} numberOfLines={1}>
              {pageTitle}
            </Text>
            <View style={styles.hostRow}>
              <SymbolIcon
                name={isHttps ? 'lock.fill' : 'globe'}
                size={10}
                color={colors.textMuted}
              />
              <Text style={[styles.hostText, { color: colors.textMuted }]} numberOfLines={1}>
                {hostLabel}
              </Text>
            </View>
          </View>

          <View style={styles.headerSideRight}>
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                webRef.current?.injectJavaScript('window.__edupiScanLoginQr && window.__edupiScanLoginQr(); true;');
              }}
              hitSlop={6}
              style={styles.iconBtn}
              accessibilityLabel="转发微信登录二维码">
              <SymbolIcon name="qrcode" size={16} color={colors.textMuted} />
            </Pressable>
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                webRef.current?.reload();
              }}
              hitSlop={6}
              style={styles.iconBtn}
              accessibilityLabel="刷新页面">
              <SymbolIcon name="arrow.clockwise" size={16} color={colors.textMuted} />
            </Pressable>
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                void Linking.openURL(currentUrl || sourceUrl).catch(() => {});
              }}
              hitSlop={6}
              style={styles.iconBtn}
              accessibilityLabel="在 Safari 中打开">
              <SymbolIcon name="safari" size={16} color={colors.textMuted} />
            </Pressable>
          </View>
        </View>

        {/* Loading Progress Hairline */}
        {progress > 0 && progress < 1 ? (
          <View style={[styles.progressTrack, { backgroundColor: colors.separator }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.max(8, Math.round(progress * 100))}%`,
                  backgroundColor: colors.accent,
                },
              ]}
            />
          </View>
        ) : null}

        {/* Subtle Login Persistence Strip */}
        <View
          style={[
            styles.hintBar,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.035)' : 'rgba(20,20,19,0.03)',
              borderBottomColor: colors.separator,
            },
          ]}>
          <SymbolIcon name="checkmark.shield" size={12} color={colors.accent} />
          <Text style={[styles.hintText, { color: colors.textMuted }]} numberOfLines={1}>
            本机记住登录态 · 点网页「下载」即可一键收进 EduPi
          </Text>
        </View>

        {/* Persistent-Session WKWebView */}
        <View style={styles.webWrap}>
          <WebView
            ref={webRef}
            source={{ uri: sourceUrl }}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            domStorageEnabled
            cacheEnabled
            javaScriptEnabled
            javaScriptCanOpenWindowsAutomatically
            setSupportMultipleWindows
            allowsBackForwardNavigationGestures
            originWhitelist={['https://*', 'http://*', 'weixin://*']}
            injectedJavaScript={INJECTED_BROWSER_HELPER_JS}
            onMessage={handleWebMessage}
            onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress)}
            onNavigationStateChange={(nav: WebViewNavigation) => {
              setCanGoBack(nav.canGoBack);
              setCanGoForward(nav.canGoForward);
              if (nav.url) {
                setCurrentUrl(nav.url);
                currentUrlRef.current = nav.url;
              }
              if (nav.title && nav.title.trim()) {
                setPageTitle(nav.title.trim());
                pageTitleRef.current = nav.title.trim();
              }
            }}
            onOpenWindow={(event) => {
              const targetUrl = event.nativeEvent.targetUrl;
              if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
                try {
                  const parsed = new URL(targetUrl);
                  if (DIRECT_BINARY_EXT_RE.test(parsed.pathname)) {
                    void startNativeCookieDownload(targetUrl);
                    return;
                  }
                } catch {
                  // fall through to navigate
                }
                setSourceUrl(targetUrl);
              }
            }}
            onFileDownload={({ nativeEvent }) => {
              if (nativeEvent.downloadUrl) {
                void startNativeCookieDownload(nativeEvent.downloadUrl);
              }
            }}
            onShouldStartLoadWithRequest={(req) => {
              const reqUrl = req.url || '';
              if (reqUrl.startsWith('weixin://') || reqUrl.startsWith('alipays://')) {
                void Linking.openURL(reqUrl).catch(() => {});
                return false;
              }
              try {
                const parsed = new URL(reqUrl);
                if (
                  (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
                  DIRECT_BINARY_EXT_RE.test(parsed.pathname)
                ) {
                  void startNativeCookieDownload(reqUrl);
                  return false;
                }
              } catch {
                // ignore malformed url
              }
              return true;
            }}
          />
        </View>

        {/* Active Download Indicator */}
        {downloadingText ? (
          <View
            style={[
              styles.downloadToast,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.separator,
                paddingBottom: Math.max(14, insets.bottom + 8),
              },
            ]}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.downloadToastText, { color: colors.text }]}>{downloadingText}</Text>
          </View>
        ) : null}

        {/* Captured Download Action Dock */}
        {downloadedFile && !downloadingText ? (
          <View
            style={[
              styles.downloadDock,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.separator,
                paddingBottom: Math.max(16, insets.bottom + 10),
              },
            ]}>
            <View style={styles.fileHeaderRow}>
              <View
                style={[
                  styles.fileBadge,
                  { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                ]}>
                <Text style={[styles.fileBadgeText, { color: colors.accent }]}>
                  {getFileBadge(downloadedFile.fileName, downloadedFile.mimeType)}
                </Text>
              </View>
              <View style={styles.fileMeta}>
                <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>
                  {downloadedFile.fileName}
                </Text>
                <Text style={[styles.fileSize, { color: colors.textMuted }]}>
                  已下载到本机{downloadedFile.sizeBytes ? ` · ${formatBytes(downloadedFile.sizeBytes)}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => setDownloadedFile(null)}
                hitSlop={8}
                style={styles.dismissBtn}>
                <SymbolIcon name="xmark" size={14} color={colors.textMuted} />
              </Pressable>
            </View>

            <View style={styles.actionRow}>
              <Pressable
                onPress={handleBringBackToChat}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.accent, borderRadius: radii.md },
                ]}>
                <SymbolIcon name="bubbles.and.sparkles.fill" size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>带回对话给小派</Text>
              </Pressable>

              <Pressable
                onPress={() => void handleSaveToMaterials()}
                disabled={savingToLibrary || savedToLibrary}
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderRadius: radii.md,
                    opacity: savingToLibrary ? 0.6 : 1,
                  },
                ]}>
                {savingToLibrary ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <SymbolIcon
                    name={savedToLibrary ? 'checkmark.circle.fill' : 'folder.badge.plus'}
                    size={15}
                    color={savedToLibrary ? colors.accent : colors.text}
                  />
                )}
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                  {savedToLibrary ? '已入库' : '存材料库'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleShareOrPrint()}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                ]}>
                <SymbolIcon name="square.and.arrow.up" size={15} color={colors.text} />
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>打印/分享</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
  );
}

export function InAppBrowserSheet({
  visible,
  url,
  initialTitle,
  onClose,
  onSendFileToChat,
}: InAppBrowserSheetProps) {
  if (!visible || !url) return null;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}>
      <InAppBrowserView
        url={url}
        initialTitle={initialTitle}
        onClose={onClose}
        onSendFileToChat={(file) => {
          onClose();
          setTimeout(() => onSendFileToChat(file), 220);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    height: 50,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  headerSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerSideRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBox: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  titleText: {
    fontSize: 14,
    fontWeight: '600',
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 1,
  },
  hostText: {
    fontSize: 11,
  },
  progressTrack: {
    height: 2,
    width: '100%',
  },
  progressFill: {
    height: 2,
  },
  hintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hintText: {
    fontSize: 12,
  },
  webWrap: {
    flex: 1,
  },
  downloadToast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingTop: 14,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  downloadToastText: {
    fontSize: 14,
    fontWeight: '500',
  },
  downloadDock: {
    paddingTop: 14,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  fileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fileBadge: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  fileBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  fileMeta: {
    flex: 1,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '600',
  },
  fileSize: {
    fontSize: 12,
    marginTop: 2,
  },
  dismissBtn: {
    padding: 4,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryBtn: {
    flex: 1.35,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  secondaryBtn: {
    flex: 1,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
