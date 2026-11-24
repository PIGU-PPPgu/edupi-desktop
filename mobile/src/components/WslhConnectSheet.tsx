import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';

import { WslhApiError, wslhApi, type WslhLoginTicket } from '@/api/wslh';
import { ClassRoleSheet } from '@/components/ClassRoleSheet';
import {
  formatClassRoleBadge,
  inferClassRole,
  saveClassRoleOverride,
  useClassRoleOverrides,
  useResolvedClassRole,
} from '@/state/classRole';
import { useDashboardData } from '@/state/queries';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Avatar,
  Button,
  Card,
  DissolveOrb,
  DotMatrixLoader,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface WslhConnectSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function WslhConnectSheet({ visible, onClose }: WslhConnectSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const {
    linked,
    profile,
    authContext,
    activeClassId,
    activeClassName,
    classes,
    isSubjectTeacher,
    completeLogin,
    selectClass,
    disconnect,
  } = useWslhSession();

  const { timetable } = useDashboardData();
  const roleOverrides = useClassRoleOverrides();
  const activeRole = useResolvedClassRole({
    linked,
    classId: activeClassId,
    className: activeClassName,
    isSubjectTeacher,
    timetable,
  });

  const [ticket, setTicket] = useState<WslhLoginTicket | null>(null);
  const [ticketHint, setTicketHint] = useState<string>('');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [appleBusy, setAppleBusy] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [switchingClassId, setSwitchingClassId] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [roleEditingTarget, setRoleEditingTarget] = useState<{
    classId: string;
    className: string;
    isSubject: boolean;
  } | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let mounted = true;
    void AppleAuthentication.isAvailableAsync()
      .then((ok) => {
        if (mounted) setAppleAvailable(ok);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Poll login ticket status every 2 seconds while waiting for mini-program confirmation
  useEffect(() => {
    if (!visible || !ticket || linked) return;
    let active = true;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const res = await wslhApi.pollLoginTicket(ticket.ticketId, ticket.secret);
          if (!active) return;
          if (res.status === 'confirmed' && res.sessionToken && res.session) {
            setTicket(null);
            setTicketHint('');
            await completeLogin({
              session: res.session,
              sessionToken: res.sessionToken,
              sessionExpiresAt: res.sessionExpiresAt || Date.now() + 7 * 24 * 3600_000,
            });
            triggerSuccessHaptic();
            showToast('已连接万事留痕班务引擎', 'success');
          } else if (res.status === 'expired' || res.status === 'cancelled') {
            setTicket(null);
            setTicketHint('');
            showToast('确认票据已过期，请重新发起连接', 'warning');
          }
        } catch {
          // keep polling across transient network blips
        }
      })();
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [completeLogin, linked, showToast, ticket, visible]);

  const openWechatUrl = async (url?: string) => {
    if (!url) return false;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return true;
      }
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  };

  const handleStartWechatBind = async () => {
    if (creatingTicket) return;
    setCreatingTicket(true);
    triggerLightHaptic();
    try {
      const created = await wslhApi.createLoginTicket();
      setTicket(created);
      setTicketHint('请在打开的万事留痕微信小程序中点击「确认登录」，确认后返回 EduPi 即自动完成绑定。');
      if (created.launchUrl) {
        const opened = await openWechatUrl(created.launchUrl);
        if (!opened) {
          setTicketHint('未能直接唤起微信，请使用微信扫描下方二维码确认绑定。');
        }
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发起万事留痕绑定失败', 'error');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleAppleSignIn = async () => {
    if (appleBusy) return;
    setAppleBusy(true);
    triggerLightHaptic();
    try {
      const challenge = await wslhApi.requestAppleChallenge();
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
        nonce: challenge.nonce,
      });
      if (!credential.identityToken) {
        throw new Error('未获取到 Apple 身份令牌');
      }
      const loginRes = await wslhApi.loginWithApple(
        credential.identityToken,
        challenge.challengeToken,
      );
      await completeLogin({
        session: loginRes.session,
        sessionToken: loginRes.sessionToken,
        sessionExpiresAt: loginRes.sessionExpiresAt,
      });
      triggerSuccessHaptic();
      showToast('已通过 Apple 登录万事留痕', 'success');
    } catch (err) {
      if (err instanceof WslhApiError && err.code === 'APPLE_IDENTITY_LINK_REQUIRED') {
        const linkTicket = (err.data as { ticket?: WslhLoginTicket } | undefined)?.ticket;
        if (linkTicket?.ticketId) {
          setTicket(linkTicket);
          setTicketHint('首次使用 Apple 登录需在万事留痕小程序确认一次账号关联，之后即可一键直登。');
          if (linkTicket.launchUrl) {
            void openWechatUrl(linkTicket.launchUrl);
          }
          return;
        }
      }
      const code = (err as { code?: string } | null)?.code;
      if (code === 'ERR_REQUEST_CANCELED') return;
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : 'Apple 登录失败', 'error');
    } finally {
      setAppleBusy(false);
    }
  };

  const handleSelectClass = async (classId: string) => {
    if (classId === activeClassId || switchingClassId) return;
    setSwitchingClassId(classId);
    try {
      await selectClass(classId);
      triggerSuccessHaptic();
      showToast('已切换当前班级并刷新令牌', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '切换班级失败', 'error');
    } finally {
      setSwitchingClassId(null);
    }
  };

  const handleDisconnect = () => {
    Alert.alert(
      '断开万事留痕连接',
      '断开后将吊销本机班务会话令牌并隐藏班务模块，不会删除小程序或云端任何真实数据。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '断开连接',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDisconnecting(true);
              try {
                await disconnect();
                triggerSuccessHaptic();
                showToast('已安全断开万事留痕连接', 'info');
                onClose();
              } finally {
                setDisconnecting(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleClose = () => {
    setTicket(null);
    setTicketHint('');
    onClose();
  };

  return (
    <Sheet visible={visible} title="万事留痕班务引擎" onClose={handleClose}>
      {linked ? (
        <View style={{ gap: spacing.lg }}>
          <Card>
            <View style={styles.profileRow}>
              <Avatar
                name={profile?.teacherName || authContext?.teacherName || '老师'}
                seed={authContext?.openid || profile?.classId || 'wslh'}
                size={46}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[typography.headline, { color: colors.text }]}>
                  {profile?.teacherName || authContext?.teacherName || '班主任'}
                </Text>
                <Text style={[typography.footnote, { color: colors.textMuted }]}>
                  {activeClassName || '未绑定班级'}
                  {authContext?.schoolName ? ` · ${authContext.schoolName}` : ''}
                </Text>
              </View>
              <Pill label={activeRole.badgeLabel} tone="accent" dot />
            </View>
          </Card>

          <GroupedList
            variant="flat"
            footer="为每个班级标注「班主任兼科任 / 纯班主任 / 仅科任 / 仅看班」及学科后，早读放学卡与 L4 提醒会自动按身份适配。">
            <Row
              title="当前班级身份标签"
              subtitle={`${activeClassName || '当前班级'} · ${activeRole.badgeLabel}${activeRole.isManualOverride ? '（已手动标注）' : '（自动识别）'}`}
              icon="person.text.rectangle"
              iconTone="accent"
              chevron
              onPress={() =>
                setRoleEditingTarget({
                  classId: activeClassId || 'default',
                  className: activeClassName || '当前班级',
                  isSubject: isSubjectTeacher,
                })
              }
            />
          </GroupedList>

          {classes.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="当前班级（与小程序同步）" />
              <GroupedList
                variant="flat"
                footer="切班时自动轮换本机安全令牌，考勤、积分、作业与名册同步切换。">
                {classes.map((cls) => {
                  const isCurrent = cls.classId === activeClassId;
                  const busy = switchingClassId === cls.classId;
                  const clsRole =
                    roleOverrides[cls.classId] ??
                    inferClassRole({
                      linked: true,
                      isSubjectTeacher: Boolean(cls.isSubjectTeacher),
                      className: cls.className || cls.classId,
                      timetable,
                    });
                  const roleTag = formatClassRoleBadge(clsRole);
                  return (
                    <Row
                      key={cls.classId}
                      title={cls.className || cls.classId}
                      subtitle={
                        cls.classCode ? `班级码 ${cls.classCode} · ${roleTag}` : roleTag
                      }
                      icon="person.2"
                      iconTone={isCurrent ? 'accent' : 'neutral'}
                      disabled={Boolean(switchingClassId)}
                      onPress={() => void handleSelectClass(cls.classId)}
                      trailing={
                        busy ? (
                          <DotMatrixLoader size={18} grid={3} />
                        ) : isCurrent ? (
                          <SymbolIcon
                            name="checkmark"
                            size={16}
                            color={colors.accent}
                            weight="semibold"
                          />
                        ) : null
                      }
                    />
                  );
                })}
              </GroupedList>
            </View>
          ) : null}

          <GroupedList variant="flat">
            <Row
              title={disconnecting ? '正在断开…' : '断开万事留痕连接'}
              subtitle="立即吊销本机 Bearer 会话令牌，随时可重新绑定"
              icon="link.badge.plus"
              iconTone="danger"
              destructive
              disabled={disconnecting}
              onPress={handleDisconnect}
            />
          </GroupedList>
        </View>
      ) : ticket ? (
        <View style={styles.pendingWrap}>
          <DissolveOrb state="searching" size={112} dots={78} />
          <View style={styles.pendingText}>
            <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
              等待小程序确认
            </Text>
            <Text
              style={[
                typography.footnote,
                { color: colors.textMuted, textAlign: 'center', maxWidth: 300 },
              ]}>
              {ticketHint}
            </Text>
          </View>
          <DotMatrixLoader size={26} grid={5} />

          {ticket.qrDataUrl ? (
            <View
              style={[
                styles.qrCard,
                {
                  backgroundColor: '#FFFFFF',
                  borderColor: colors.border,
                  borderRadius: radii.lg,
                },
              ]}>
              <Image
                source={{ uri: ticket.qrDataUrl }}
                style={styles.qrImg}
                contentFit="contain"
              />
            </View>
          ) : null}

          <View style={{ width: '100%', gap: spacing.sm }}>
            {ticket.launchUrl ? (
              <Button
                title="重新打开微信确认"
                icon="arrow.up.right.square"
                onPress={() => void openWechatUrl(ticket.launchUrl)}
                fullWidth
                size="lg"
              />
            ) : null}
            <Button
              title="取消等待"
              variant="secondary"
              onPress={() => {
                setTicket(null);
                setTicketHint('');
              }}
              fullWidth
            />
          </View>
        </View>
      ) : (
        <View style={styles.unlinkedWrap}>
          <DissolveOrb state="idle" size={118} dots={80} interactive />
          <View style={styles.pendingText}>
            <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
              连接万事留痕
            </Text>
            <Text
              style={[
                typography.footnote,
                { color: colors.textMuted, textAlign: 'center', maxWidth: 300 },
              ]}>
              绑定后直接共享微信小程序的真实班级名册、考勤、积分、随手留痕、作业与风险台账。
            </Text>
          </View>

          <View style={{ width: '100%', gap: spacing.sm }}>
            <Button
              title={creatingTicket ? '正在生成确认票据…' : '跳转微信小程序一键绑定'}
              icon="link"
              loading={creatingTicket}
              disabled={creatingTicket || appleBusy}
              onPress={() => void handleStartWechatBind()}
              fullWidth
              size="lg"
            />
            {appleAvailable ? (
              <Button
                title={appleBusy ? '正在验证 Apple 账号…' : '通过 Apple 账号登录'}
                icon="person.badge.key"
                variant="secondary"
                loading={appleBusy}
                disabled={creatingTicket || appleBusy}
                onPress={() => void handleAppleSignIn()}
                fullWidth
                size="lg"
              />
            ) : null}
          </View>

          <Text style={[typography.caption1, { color: colors.textDim, textAlign: 'center' }]}>
            令牌仅加密存储在本机钥匙串（SecureStore），支持 7 天静默续期。
          </Text>
        </View>
      )}
      <ClassRoleSheet
        key={`connect-role-${roleEditingTarget?.classId || 'none'}-${roleEditingTarget ? 'open' : 'closed'}`}
        visible={Boolean(roleEditingTarget)}
        className={roleEditingTarget?.className}
        currentConfig={
          roleEditingTarget
            ? roleOverrides[roleEditingTarget.classId] ??
              inferClassRole({
                linked: true,
                isSubjectTeacher: roleEditingTarget.isSubject,
                className: roleEditingTarget.className,
                timetable,
              })
            : activeRole.config
        }
        isManualOverride={Boolean(
          roleEditingTarget && roleOverrides[roleEditingTarget.classId],
        )}
        onSave={async (next) => {
          if (!roleEditingTarget) return;
          await saveClassRoleOverride(roleEditingTarget.classId, next);
        }}
        onResetAuto={
          roleEditingTarget?.classId === activeClassId ? activeRole.resetToAuto : undefined
        }
        onClose={() => setRoleEditingTarget(null)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  unlinkedWrap: {
    alignItems: 'center',
    gap: 18,
    paddingTop: 8,
  },
  pendingWrap: {
    alignItems: 'center',
    gap: 14,
    paddingTop: 6,
  },
  pendingText: {
    alignItems: 'center',
    gap: 6,
  },
  qrCard: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  qrImg: {
    width: 164,
    height: 164,
  },
});
