// Plain-language ("说人话版") What's New Popup & Release History Sheet
// - Auto-presents ONCE after every App update (currentBuild > lastSeenBuild)
// - Checks cloud `mode=app_release` for newer TestFlight builds and prompts gently with 1-tap update link
// - Zero technical jargon — written strictly for teachers!
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fetchAppReleaseInfo, type ServerAppReleaseRecord } from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import { Button, Card, Pill, Sheet, SymbolIcon, triggerLightHaptic } from '@/ui';
import { getOnboardingState } from '@/utils/onboarding';
import {
  CURRENT_APP_BUILD,
  CURRENT_APP_VERSION,
  getDismissedServerReleaseBuild,
  getLastSeenReleaseBuild,
  LOCAL_RELEASE_NOTES,
  markReleaseBuildSeen,
  markServerReleaseBuildDismissed,
  type ReleaseHighlight,
  type ReleaseNoteEntry,
} from '@/utils/releaseNotes';

function normalizeHighlights(raw: unknown): ReleaseHighlight[] {
  if (!Array.isArray(raw)) return [];
  const out: ReleaseHighlight[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ icon: 'sparkles', title: item.trim(), desc: '' });
    } else if (item && typeof item === 'object') {
      const obj = item as Partial<ReleaseHighlight>;
      const title = String(obj.title || '').trim();
      const desc = String(obj.desc || '').trim();
      if (title || desc) {
        out.push({
          icon: obj.icon || 'sparkles',
          title: title || desc,
          desc: title ? desc : '',
        });
      }
    }
  }
  return out;
}

export function WhatsNewAutoHost() {
  const { phase, workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<'just_updated' | 'newer_available'>('just_updated');
  const [release, setRelease] = useState<ReleaseNoteEntry | ServerAppReleaseRecord | null>(null);
  const [testFlightUrl, setTestFlightUrl] = useState<string>('itms-beta://');

  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    let cancelled = false;
    (async () => {
      const [lastSeen, dismissedServerBuild, onboardingState] = await Promise.all([
        getLastSeenReleaseBuild(),
        getDismissedServerReleaseBuild(),
        getOnboardingState(workspaceId),
      ]);
      // Brand-new account/install: defer to OnboardingWelcomeModal so two modals never collide!
      if (lastSeen === 0 && !onboardingState.welcomeCompleted) {
        void markReleaseBuildSeen(CURRENT_APP_BUILD);
        return;
      }
      let serverLatest: ServerAppReleaseRecord | null = null;
      try {
        const res = await fetchAppReleaseInfo(workspaceId);
        if (res.ok && res.latest) serverLatest = res.latest;
      } catch {
        // Offline or network transient: fall back cleanly to bundled local release notes
      }
      if (cancelled) return;

      // Case 1: Server has a strictly NEWER TestFlight build than installed native build -> notify ONCE per build
      if (
        serverLatest &&
        Number(serverLatest.build_number) > CURRENT_APP_BUILD &&
        (serverLatest.force_prompt || Number(serverLatest.build_number) > dismissedServerBuild)
      ) {
        setMode('newer_available');
        setRelease(serverLatest);
        setTestFlightUrl(serverLatest.testflight_url || 'itms-beta://');
        setVisible(true);
        return;
      }

      // Case 2: First open after updating to a new build -> show What's New ONCE and immediately record seen
      if (lastSeen < CURRENT_APP_BUILD) {
        void markReleaseBuildSeen(CURRENT_APP_BUILD);
        const localCurrent =
          LOCAL_RELEASE_NOTES.find((r) => r.build_number === CURRENT_APP_BUILD) ||
          LOCAL_RELEASE_NOTES[0];
        setMode('just_updated');
        setRelease(
          serverLatest && Number(serverLatest.build_number) === CURRENT_APP_BUILD
            ? serverLatest
            : localCurrent,
        );
        setVisible(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, workspaceId]);

  const handleDismiss = () => {
    triggerLightHaptic();
    setVisible(false);
    if (mode === 'just_updated') {
      void markReleaseBuildSeen(CURRENT_APP_BUILD);
    } else if (release?.build_number) {
      void markServerReleaseBuildDismissed(Number(release.build_number));
    }
  };

  if (!visible || !release) return null;
  const highlights = normalizeHighlights(release.highlights);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleDismiss}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.xl,
            },
          ]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pill
              label={
                mode === 'newer_available'
                  ? `发现新版本 ${release.version} (${release.build_number})`
                  : `EduPi 已更新至 ${CURRENT_APP_VERSION} (${CURRENT_APP_BUILD})`
              }
              tone="accent"
              size="sm"
            />
            <Pressable onPress={handleDismiss} hitSlop={12}>
              <SymbolIcon name="xmark.circle.fill" size={22} color={colors.textDim} />
            </Pressable>
          </View>

          <Text style={[typography.title2, { color: colors.text, marginTop: spacing.md }]}>
            {mode === 'newer_available' ? '有新版本可以更新啦' : '这次更新了什么'}
          </Text>
          <Text style={[typography.footnote, { color: colors.textMuted, marginTop: 4, lineHeight: 20 }]}>
            {release.summary}
          </Text>

          <ScrollView style={{ maxHeight: 330, marginTop: spacing.md }} showsVerticalScrollIndicator={false}>
            <View style={{ gap: spacing.sm }}>
              {highlights.map((item, idx) => (
                <View
                  key={`${item.title}-${idx}`}
                  style={[
                    styles.highlightRow,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <View
                    style={[
                      styles.iconBadge,
                      { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                    ]}>
                    <SymbolIcon
                      name={(item.icon || 'sparkles') as SFSymbol}
                      size={16}
                      color={colors.accent}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                      {item.title}
                    </Text>
                    {item.desc ? (
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textMuted, marginTop: 2, lineHeight: 18 },
                        ]}>
                        {item.desc}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
            {mode === 'newer_available' ? (
              <>
                <Button title="稍后" variant="secondary" onPress={handleDismiss} style={{ flex: 1 }} />
                <Button
                  title="去 TestFlight 更新"
                  onPress={() => {
                    handleDismiss();
                    void Linking.openURL(testFlightUrl).catch(() => {});
                  }}
                  style={{ flex: 1.5 }}
                />
              </>
            ) : (
              <Button title="知道了，开始使用" onPress={handleDismiss} fullWidth />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function ReleaseChangelogSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const [serverHistory, setServerHistory] = useState<ServerAppReleaseRecord[]>([]);

  useEffect(() => {
    if (!visible || !workspaceId) return;
    void fetchAppReleaseInfo(workspaceId)
      .then((res) => {
        if (res.ok && Array.isArray(res.history)) setServerHistory(res.history);
      })
      .catch(() => {});
  }, [visible, workspaceId]);

  const mergedNotes: ReleaseNoteEntry[] = (() => {
    const byBuild = new Map<number, ReleaseNoteEntry>();
    for (const local of LOCAL_RELEASE_NOTES) byBuild.set(local.build_number, local);
    for (const srv of serverHistory) {
      byBuild.set(srv.build_number, {
        build_number: srv.build_number,
        version: srv.version,
        date: (srv.published_at || '').slice(0, 10) || '近期',
        title: srv.title,
        summary: srv.summary,
        highlights: normalizeHighlights(srv.highlights),
      });
    }
    return [...byBuild.values()].sort((a, b) => b.build_number - a.build_number);
  })();

  return (
    <Sheet visible={visible} onClose={onClose} title="更新日志（说人话版）" scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[typography.footnote, { color: colors.textMuted }]}>
            当前安装版本：{CURRENT_APP_VERSION} (Build {CURRENT_APP_BUILD})
          </Text>
          <Pill label="持续进化中" tone="accent" size="sm" />
        </View>

        {/* M120: Editorial Vertical Timeline Changelog */}
        <View style={styles.timelineList}>
          {mergedNotes.map((entry, entryIdx) => {
            const isLatest = entryIdx === 0;
            const isCurrent = entry.build_number === CURRENT_APP_BUILD;
            const isLast = entryIdx === mergedNotes.length - 1;
            return (
              <View key={entry.build_number} style={styles.timelineRow}>
                <View style={styles.timelineRailCol}>
                  <View
                    style={[
                      styles.timelineDotHalo,
                      {
                        backgroundColor: isLatest || isCurrent ? colors.accentSoft : 'transparent',
                      },
                    ]}>
                    <View
                      style={[
                        styles.timelineDot,
                        {
                          backgroundColor: isLatest || isCurrent ? colors.accent : colors.textDim,
                          borderColor: colors.surface,
                        },
                      ]}
                    />
                  </View>
                  {!isLast ? (
                    <View style={[styles.timelineConnector, { backgroundColor: colors.separator }]} />
                  ) : null}
                </View>

                <View style={{ flex: 1, paddingBottom: isLast ? 0 : spacing.md }}>
                  <Card variant="soft" padding="md">
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Pill
                          label={`${entry.version} (Build ${entry.build_number})`}
                          tone={isCurrent || isLatest ? 'accent' : 'neutral'}
                          size="sm"
                        />
                        {isCurrent ? (
                          <Pill label="当前安装" tone="accent" size="sm" />
                        ) : isLatest ? (
                          <Pill label="最新" tone="accent" size="sm" />
                        ) : null}
                      </View>
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textDim, fontVariant: ['tabular-nums'] },
                        ]}>
                        {entry.date}
                      </Text>
                    </View>
                    <Text style={[typography.headline, { color: colors.text, marginTop: spacing.xs }]}>
                      {entry.title}
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2, lineHeight: 18 }]}>
                      {entry.summary}
                    </Text>
                    <View style={{ gap: 8, marginTop: spacing.sm }}>
                      {entry.highlights.map((h, idx) => (
                        <View
                          key={`${entry.build_number}-${idx}`}
                          style={[
                            styles.historyHighlight,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.separator,
                              borderRadius: radii.sm,
                            },
                          ]}>
                          <SymbolIcon name={(h.icon || 'sparkles') as SFSymbol} size={14} color={colors.accent} />
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                              {h.title}
                            </Text>
                            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                              {h.desc}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </Card>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    padding: 20,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  iconBadge: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyHighlight: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timelineList: {
    gap: 0,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  timelineRailCol: {
    width: 18,
    alignItems: 'center',
  },
  timelineDotHalo: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  timelineConnector: {
    width: StyleSheet.hairlineWidth * 2,
    flex: 1,
    marginTop: 4,
    marginBottom: -14,
  },
});
