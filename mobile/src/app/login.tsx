import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';

import { SUPABASE_URL } from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  IconButton,
  PiMascot,
  type PiMood,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';

export default function LoginScreen() {
  const { colors, fonts, isDark, radii, setSkinPreference, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn } = useSession();

  const [account, setAccount] = useState(() =>
    __DEV__ ? process.env.EXPO_PUBLIC_DEV_LOGIN_EMAIL?.trim() || '' : '',
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'none' | 'account' | 'password'>('none');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const didAttemptDevLogin = useRef(false);

  useEffect(() => {
    if (!__DEV__ || didAttemptDevLogin.current) return;
    const devEmail = process.env.EXPO_PUBLIC_DEV_LOGIN_EMAIL?.trim();
    const devPassword = process.env.EXPO_PUBLIC_DEV_LOGIN_PASSWORD;
    if (!devEmail || !devPassword) return;
    didAttemptDevLogin.current = true;
    void (async () => {
      await Promise.resolve();
      setLoading(true);
      try {
        await signIn(devEmail, devPassword);
      } catch (err) {
        setError(err instanceof Error ? err.message : '登录失败');
      } finally {
        setLoading(false);
      }
    })();
  }, [signIn]);

  const canSubmit = account.trim().length > 0 && password.length > 0 && !loading;
  const hostLabel = SUPABASE_URL.replace(/^https?:\/\//, '');

  const mascotMood: PiMood = error
    ? 'dizzy'
    : loading
      ? 'excited'
      : focusedField === 'password'
        ? showPassword
          ? 'peeking'
          : 'shy'
        : focusedField === 'account'
          ? 'happy'
          : 'waving';

  const lookX =
    focusedField === 'account'
      ? Math.max(-0.85, Math.min(0.85, (account.length - 10) / 14))
      : 0;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      await signIn(account, password);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      setError(err instanceof Error ? err.message : '登录失败，请检查账号和密码。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      {/* Hermes Obsidian Gold / Parchment Ambient Backdrop */}
      <View pointerEvents="none" style={styles.skyBackdrop}>
        <LinearGradient
          colors={
            isDark
              ? ['rgba(242, 193, 78, 0.16)', 'rgba(45, 212, 191, 0.06)', colors.canvas]
              : ['rgba(184, 129, 30, 0.18)', 'rgba(15, 140, 122, 0.05)', colors.canvas]
          }
          locations={[0, 0.54, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Svg
          width="100%"
          height={340}
          viewBox="0 0 390 340"
          preserveAspectRatio="xMidYMin slice">
          <Rect x="54" y="88" width="3" height="11" fill={colors.accent} opacity={0.55} />
          <Rect x="50" y="92" width="11" height="3" fill={colors.accent} opacity={0.55} />
          <Rect x="326" y="106" width="3" height="9" fill={colors.teal} opacity={0.65} />
          <Rect x="323" y="109" width="9" height="3" fill={colors.teal} opacity={0.65} />
          <Rect x="304" y="176" width="4" height="4" fill={colors.accent} opacity={0.45} />
          <Rect x="78" y="192" width="4" height="4" fill={colors.teal} opacity={0.45} />
        </Svg>
      </View>

      {/* Quick Skin Toggle on top-right */}
      <View style={[styles.skinToggle, { top: insets.top + 10, right: spacing.md }]}>
        <IconButton
          icon={isDark ? 'sun.max.fill' : 'moon.stars.fill'}
          accessibilityLabel="切换皮肤"
          size={38}
          onPress={() => setSkinPreference(isDark ? 'parchment' : 'obsidian')}
        />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 48,
            paddingBottom: insets.bottom + spacing.xl,
            paddingHorizontal: spacing.lg,
          },
        ]}>
        <Animated.View
          entering={FadeInUp.springify().damping(18).stiffness(220)}
          style={styles.hero}>
          <View
            style={[
              styles.mascotHalo,
              {
                backgroundColor: isDark
                  ? 'rgba(22, 25, 38, 0.85)'
                  : 'rgba(253, 251, 245, 0.92)',
                borderColor: colors.borderStrong,
              },
            ]}>
            <PiMascot size={136} mood={mascotMood} lookX={lookX} interactive sparkles />
          </View>

          <View style={styles.titleRow}>
            <Text style={[typography.largeTitle, { color: colors.text, fontFamily: fonts.serif }]}>
              EduPi
            </Text>
            <View style={[styles.tealDot, { backgroundColor: colors.teal }]} />
          </View>
          <Text
            style={[
              typography.caption1,
              {
                color: colors.textMuted,
                fontFamily: fonts.mono,
                letterSpacing: 0.6,
              },
            ]}>
            {focusedField === 'password'
              ? showPassword
                ? 'PEEK MODE · 密码可见'
                : 'SHIELD MODE · 已捂眼保护'
              : 'TEACHER AI WORKSPACE'}
          </Text>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(80).springify().damping(18).stiffness(220)}
          style={styles.container}>
          <View
            style={[
              styles.formCard,
              {
                backgroundColor: colors.surface,
                borderColor:
                  focusedField !== 'none' ? colors.borderStrong : colors.border,
                borderRadius: radii.lg,
              },
            ]}>
            <View style={styles.fieldRow}>
              <View
                style={[
                  styles.fieldIcon,
                  {
                    backgroundColor:
                      focusedField === 'account' ? colors.accentSoft : colors.surfaceSoft,
                    borderColor:
                      focusedField === 'account' ? colors.accentBorder : 'transparent',
                  },
                ]}>
                <SymbolIcon
                  name="person.fill"
                  size={15}
                  color={focusedField === 'account' ? colors.accent : colors.textDim}
                  weight="semibold"
                />
              </View>
              <TextInput
                value={account}
                onChangeText={(next) => {
                  setAccount(next);
                  if (error) setError(null);
                }}
                onFocus={() => setFocusedField('account')}
                onBlur={() => setFocusedField((prev) => (prev === 'account' ? 'none' : prev))}
                placeholder="用户名或邮箱"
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
                { backgroundColor: colors.separator, marginLeft: 56 },
              ]}
            />

            <View style={styles.fieldRow}>
              <View
                style={[
                  styles.fieldIcon,
                  {
                    backgroundColor:
                      focusedField === 'password' ? colors.candy.mint.soft : colors.surfaceSoft,
                    borderColor:
                      focusedField === 'password' ? colors.candy.mint.border : 'transparent',
                  },
                ]}>
                <SymbolIcon
                  name="lock.fill"
                  size={15}
                  color={focusedField === 'password' ? colors.teal : colors.textDim}
                  weight="semibold"
                />
              </View>
              <TextInput
                ref={passwordInputRef}
                value={password}
                onChangeText={(next) => {
                  setPassword(next);
                  if (error) setError(null);
                }}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField((prev) => (prev === 'password' ? 'none' : prev))}
                placeholder="输入密码"
                placeholderTextColor={colors.textDim}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={() => void handleSubmit()}
                style={[typography.body, styles.input, { color: colors.text }]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
                hitSlop={10}
                onPress={() => {
                  triggerLightHaptic();
                  setShowPassword((prev) => !prev);
                }}
                style={[
                  styles.eyeBtn,
                  { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
                ]}>
                <SymbolIcon
                  name={showPassword ? 'eye.slash.fill' : 'eye.fill'}
                  size={14}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>
          </View>

          {error ? (
            <Animated.View
              entering={FadeInDown.springify().damping(16)}
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.dangerSoft,
                  borderColor: colors.danger,
                  borderRadius: radii.md,
                },
              ]}>
              <SymbolIcon
                name="exclamationmark.circle.fill"
                size={16}
                color={colors.danger}
                weight="bold"
              />
              <Text style={[typography.footnote, { color: colors.danger, flex: 1, fontWeight: '600' }]}>
                {error}
              </Text>
            </Animated.View>
          ) : null}

          <Button
            title={loading ? '正在接入工作台…' : '进入工作台'}
            trailingIcon="arrow.right"
            onPress={() => void handleSubmit()}
            loading={loading}
            disabled={!canSubmit}
            fullWidth
            size="lg"
          />

          <View style={styles.serverRow}>
            <SymbolIcon name="lock.shield.fill" size={12} color={colors.textDim} />
            <Text style={[typography.caption1, { color: colors.textDim, fontFamily: fonts.mono }]}>
              {hostLabel}
            </Text>
          </View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  skyBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 460,
  },
  skinToggle: {
    position: 'absolute',
    zIndex: 20,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  hero: {
    alignItems: 'center',
    marginBottom: 26,
    gap: 8,
  },
  mascotHalo: {
    width: 152,
    height: 152,
    borderRadius: 76,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  tealDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: 18,
  },
  formCard: {
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: 14,
    gap: 12,
  },
  fieldIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    paddingVertical: 14,
  },
  eyeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
});
