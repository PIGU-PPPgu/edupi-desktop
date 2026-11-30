import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { redeemInviteCodeApi, SUPABASE_URL } from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  BorderBeamCard,
  BrandMark,
  Button,
  DissolveOrb,
  SegmentedControl,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';

type AuthMode = 'login' | 'invite';

export default function LoginScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn } = useSession();

  const [mode, setMode] = useState<AuthMode>('login');
  const [inviteCode, setInviteCode] = useState('');
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const displayNameInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [entranceOpacity] = useState(() => new RNAnimated.Value(0));
  const [entranceY] = useState(() => new RNAnimated.Value(12));

  useEffect(() => {
    RNAnimated.parallel([
      RNAnimated.timing(entranceOpacity, {
        toValue: 1,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      RNAnimated.timing(entranceY, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [entranceOpacity, entranceY]);

  const canSubmitLogin = account.trim().length > 0 && password.length > 0 && !loading;
  const canSubmitInvite =
    inviteCode.trim().length >= 4 &&
    account.trim().length >= 3 &&
    password.length >= 6 &&
    !loading;
  const canSubmit = mode === 'login' ? canSubmitLogin : canSubmitInvite;
  const hostLabel = SUPABASE_URL.replace(/^https?:\/\//, '');

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      if (mode === 'login') {
        await signIn(account, password);
      } else {
        const res = await redeemInviteCodeApi({
          code: inviteCode,
          account,
          password,
          displayName: displayName.trim() || undefined,
        });
        triggerSuccessHaptic();
        await signIn(res.login_account, password);
      }
    } catch (err) {
      triggerErrorHaptic();
      setError(
        err instanceof Error
          ? err.message
          : mode === 'login'
            ? '登录失败，请检查账号和密码。'
            : '激活失败，请核对邀请码与账号后重试。',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + spacing.xl,
            paddingHorizontal: spacing.lg,
          },
        ]}>
        <RNAnimated.View
          style={[
            styles.container,
            {
              opacity: entranceOpacity,
              transform: [{ translateY: entranceY }],
            },
          ]}>
          {/* Interactive 3D π Particle Cloud */}
          <View style={styles.orbHero}>
            <DissolveOrb
              variant="pi"
              state={loading ? 'thinking' : error ? 'error' : 'idle'}
              size={mode === 'invite' ? 132 : 164}
              dots={136}
              interactive
            />
            <BrandMark size={38} withWordmark subtitle="教学协作工作台" />
          </View>

          <SegmentedControl<AuthMode>
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            options={[
              { value: 'login', label: '已有账号登录' },
              { value: 'invite', label: '邀请码激活' },
            ]}
          />

          <BorderBeamCard
            radius={radii.lg}
            active={loading || inviteCode.length > 0 || account.length > 0 || password.length > 0}>
            <View
              style={[
                styles.formCard,
                {
                  backgroundColor: colors.surface,
                  borderRadius: radii.lg,
                },
              ]}>
              {mode === 'invite' ? (
                <>
                  <View style={styles.fieldRow}>
                    <Text
                      style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                      邀请码
                    </Text>
                    <TextInput
                      value={inviteCode}
                      onChangeText={(next) => {
                        setInviteCode(next.toUpperCase());
                        if (error) setError(null);
                      }}
                      placeholder="例如 EDUPI-A7K9"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      returnKeyType="next"
                      onSubmitEditing={() => accountInputRef.current?.focus()}
                      style={[typography.body, styles.input, { color: colors.text }]}
                    />
                  </View>
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: colors.separator, marginLeft: spacing.md },
                    ]}
                  />
                </>
              ) : null}

              <View style={styles.fieldRow}>
                <Text
                  style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                  {mode === 'invite' ? '自建账号' : '账号'}
                </Text>
                <TextInput
                  ref={accountInputRef}
                  value={account}
                  onChangeText={(next) => {
                    setAccount(next);
                    if (error) setError(null);
                  }}
                  placeholder={mode === 'invite' ? '英文字母/数字或邮箱' : '用户名或邮箱'}
                  placeholderTextColor={colors.textDim}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  style={[typography.body, styles.input, { color: colors.text }]}
                />
              </View>

              <View
                style={[
                  styles.divider,
                  { backgroundColor: colors.separator, marginLeft: spacing.md },
                ]}
              />

              <View style={styles.fieldRow}>
                <Text
                  style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                  {mode === 'invite' ? '设密码' : '密码'}
                </Text>
                <TextInput
                  ref={passwordInputRef}
                  value={password}
                  onChangeText={(next) => {
                    setPassword(next);
                    if (error) setError(null);
                  }}
                  placeholder={mode === 'invite' ? '至少 6 位' : '输入密码'}
                  placeholderTextColor={colors.textDim}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete={mode === 'invite' ? 'new-password' : 'password'}
                  textContentType={mode === 'invite' ? 'newPassword' : 'password'}
                  returnKeyType={mode === 'invite' ? 'next' : 'go'}
                  onSubmitEditing={() => {
                    if (mode === 'invite') {
                      displayNameInputRef.current?.focus();
                    } else {
                      void handleSubmit();
                    }
                  }}
                  style={[typography.body, styles.input, { color: colors.text }]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
                  hitSlop={10}
                  onPress={() => {
                    triggerLightHaptic();
                    setShowPassword((prev) => !prev);
                  }}>
                  <SymbolIcon
                    name={showPassword ? 'eye.slash' : 'eye'}
                    size={16}
                    color={colors.textDim}
                  />
                </Pressable>
              </View>

              {mode === 'invite' ? (
                <>
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: colors.separator, marginLeft: spacing.md },
                    ]}
                  />
                  <View style={styles.fieldRow}>
                    <Text
                      style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                      称呼
                    </Text>
                    <TextInput
                      ref={displayNameInputRef}
                      value={displayName}
                      onChangeText={(next) => {
                        setDisplayName(next);
                        if (error) setError(null);
                      }}
                      placeholder="选填，如：王老师"
                      placeholderTextColor={colors.textDim}
                      returnKeyType="go"
                      onSubmitEditing={() => void handleSubmit()}
                      style={[typography.body, styles.input, { color: colors.text }]}
                    />
                  </View>
                </>
              ) : null}
            </View>
          </BorderBeamCard>

          {error ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.dangerSoft,
                  borderRadius: radii.md,
                },
              ]}>
              <SymbolIcon
                name="exclamationmark.circle.fill"
                size={15}
                color={colors.danger}
                weight="semibold"
              />
              <Text style={[typography.footnote, { color: colors.danger, flex: 1 }]}>{error}</Text>
            </View>
          ) : null}

          <Button
            title={
              mode === 'login'
                ? loading
                  ? '正在登录…'
                  : '登录'
                : loading
                  ? '正在激活…'
                  : '激活并进入 EduPi'
            }
            onPress={() => void handleSubmit()}
            loading={loading}
            disabled={!canSubmit}
            fullWidth
            size="lg"
          />

          {mode === 'invite' ? (
            <Text style={[typography.caption1, { color: colors.textDim, textAlign: 'center' }]}>
              账号与密码由你自己设定，激活后自动登录进入个人空间。
            </Text>
          ) : null}

          <View style={styles.serverRow}>
            <SymbolIcon name="lock.shield" size={12} color={colors.textDim} />
            <Text style={[typography.caption1, { color: colors.textDim }]}>{hostLabel}</Text>
          </View>
        </RNAnimated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    gap: 16,
  },
  orbHero: {
    alignItems: 'center',
    gap: 12,
    marginBottom: 4,
  },
  formCard: {
    overflow: 'hidden',
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 14,
    gap: 12,
  },
  fieldLabel: {
    width: 58,
  },
  input: {
    flex: 1,
    paddingVertical: 12,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 4,
  },
});
