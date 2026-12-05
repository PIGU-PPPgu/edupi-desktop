import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { WslhApiError, wslhApi, type WslhSecondaryFeature } from '@/api/wslh';
import { useTheme } from '@/theme';
import { Button, DotMatrixLoader, EmptyState, IconButton, Sheet } from '@/ui';

interface WslhWebViewSheetProps {
  feature: WslhSecondaryFeature | null;
  onClose: () => void;
}

export function WslhWebViewSheet({ feature, onClose }: WslhWebViewSheetProps) {
  const { colors, spacing, typography } = useTheme();
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);

  const [entryUrl, setEntryUrl] = useState<string | null>(null);
  const [loadingTicket, setLoadingTicket] = useState(false);
  const [webLoading, setWebLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isGatewayGap, setIsGatewayGap] = useState(false);

  const loadEntry = useCallback(async (target: WslhSecondaryFeature) => {
    setLoadingTicket(true);
    setErrorMsg(null);
    setIsGatewayGap(false);
    setEntryUrl(null);
    try {
      const res = await wslhApi.requestWebViewTicket(target.route, target.params);
      setEntryUrl(res.entryUrl);
    } catch (err) {
      if (err instanceof WslhApiError && (err.status === 404 || err.code === 'NOT_FOUND')) {
        setIsGatewayGap(true);
        setErrorMsg(
          '万事留痕网关尚未上线 /api/mobile/webview-ticket 免登桥接接口。部署该接口后，此处将自动免密直达目标班务页面。',
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : '无法建立 WebView 安全会话');
      }
    } finally {
      setLoadingTicket(false);
    }
  }, []);

  useEffect(() => {
    if (!feature) {
      return;
    }
    let active = true;
    void (async () => {
      if (active) await loadEntry(feature);
    })();
    return () => {
      active = false;
    };
  }, [feature, loadEntry]);

  return (
    <Sheet
      visible={Boolean(feature)}
      title={feature?.label || '班务工作台'}
      onClose={onClose}
      scrollable={false}
      trailingLabel={entryUrl ? '刷新' : undefined}
      onTrailingPress={entryUrl ? () => webRef.current?.reload() : undefined}>
      <View style={styles.container}>
        {loadingTicket ? (
          <View style={styles.center}>
            <DotMatrixLoader size={28} grid={5} />
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              正在签发一次性安全会话…
            </Text>
          </View>
        ) : errorMsg ? (
          <View style={styles.center}>
            <EmptyState
              icon={isGatewayGap ? 'lock.shield' : 'exclamationmark.triangle'}
              title={isGatewayGap ? '等待网关桥接接口上线' : '页面暂不可打开'}
              message={errorMsg}
            />
            {feature ? (
              <View style={{ width: '100%', paddingHorizontal: spacing.md }}>
                <Button title="重新尝试" onPress={() => void loadEntry(feature)} fullWidth />
              </View>
            ) : null}
          </View>
        ) : entryUrl ? (
          <>
            <View style={[styles.webWrap, { borderColor: colors.separator }]}>
              <WebView
                ref={webRef}
                source={{ uri: entryUrl }}
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                javaScriptEnabled
                domStorageEnabled
                allowsBackForwardNavigationGestures
                onLoadStart={() => setWebLoading(true)}
                onLoadEnd={() => setWebLoading(false)}
                onNavigationStateChange={(nav) => setCanGoBack(nav.canGoBack)}
                style={{ flex: 1, backgroundColor: colors.canvas }}
              />
              {webLoading ? (
                <View
                  pointerEvents="none"
                  style={[styles.loadingBar, { backgroundColor: colors.accent }]}
                />
              ) : null}
            </View>
            <View style={[styles.toolbar, { borderTopColor: colors.separator }]}>
              <IconButton
                icon="chevron.left"
                accessibilityLabel="后退"
                variant="ghost"
                size={30}
                disabled={!canGoBack}
                onPress={() => webRef.current?.goBack()}
              />
              <Text numberOfLines={1} style={[typography.caption1, { color: colors.textDim, flex: 1, textAlign: 'center' }]}>
                万事留痕安全工作台 · {feature?.label}
              </Text>
              <IconButton
                icon="arrow.clockwise"
                accessibilityLabel="刷新页面"
                variant="ghost"
                size={30}
                onPress={() => webRef.current?.reload()}
              />
            </View>
          </>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    marginHorizontal: -18,
    marginVertical: -18,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  webWrap: {
    flex: 1,
    position: 'relative',
  },
  loadingBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
});
