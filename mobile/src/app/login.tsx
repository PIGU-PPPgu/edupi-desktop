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
import Svg, { Circle, Path } from 'react-native-svg';

import { SUPABASE_URL } from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  PiMascot,
  type PiMood,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';

export default function LoginScreen() {
  const { colors, isDark, radii, spacing, typography } = useTheme();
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

  // Live reactive mascot mood driven by form focus & auth state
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

  // Eyes gently track left-to-right as the teacher types their account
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
      {/* Dreamy pastel sky backdrop */}
      <View pointerEvents="none" style={styles.skyBackdrop}>
        <LinearGradient
          colors={
            isDark
              ? ['#242857', '#1C1A3D', colors.canvas]
              : ['#CFE4FF', '#E9F3FF', colors.canvas]
          }
          locations={[0, 0.56, 1]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Svg
          width="100%"
          height={320}
          viewBox="0 0 390 320"
          preserveAspectRatio="xMidYMin slice">
          {isDark ? (
            <>
              <Circle cx="58" cy="78" r="3" fill="#FFE699" opacity={0.65} />
              <Circle cx="326" cy="92" r="2.8" fill="#A7C4FF" opacity={0.7} />
              <Circle cx="86" cy="176" r="2.2" fill="#FFA8C8" opacity={0.55} />
              <Path
                d="M322 148 L324.4 154.6 L331 157 L324.4 159.4 L322 166 L319.6 159.4 L313 157 L319.6 154.6 Z"
                fill="#FFE48F"
                opacity={0.55}
              />
            </>
          ) : (
            <>
              <Path
                d="M270 90 C274 77, 290 73, 302 79 C311 70, 331 73, 336 87 C348 88, 356 98, 355 109 C354 119, 345 126, 334 126 L272 126 C260 126, 252 118, 252 107 C252 98, 260 91, 270 90 Z"
                fill="#FFFFFF"
                opacity={0.75}
              />
              <Path
                d="M28 148 C31 139, 43 137, 51 141 C58 135, 72 137, 76 146 C84 147, 90 154, 89 162 C88 169, 82 174, 74 174 L30 174 C21 174, 15 168, 15 160 C15 154, 21 149, 28 148 Z"
                fill="#FFFFFF"
                opacity={0.65}
              />
            </>
          )}
        </Svg>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 36,
            paddingBottom: insets.bottom + spacing.xl,
            paddingHorizontal: spacing.lg,
          },
        ]}>
        <Animated.View
          entering={FadeInUp.springify().damping(16).stiffness(200)}
          style={styles.hero}>
          <View
            style={[
              styles.mascotHalo,
              {
                backgroundColor: isDark
                  ? 'rgba(111, 155, 255, 0.14)'
                  : 'rgba(255, 255, 255, 0.72)',
                borderColor: isDark
                  ? 'rgba(150, 184, 255, 0.24)'
                  : 'rgba(255, 255, 255, 0.95)',
              },
            ]}>
            <PiMascot size={138} mood={mascotMood} lookX={lookX} interactive sparkles />
          </View>

          <View style={styles.titleRow}>
            <Text style={[typography.largeTitle, { color: colors.text }]}>EduPi</Text>
            <View style={[styles.coralDot, { backgroundColor: colors.coral }]} />
          </View>
          <Text style={[typography.subheadline, { color: colors.textMuted }]}>
            {focusedField === 'password'
              ? showPassword
                ? '偷偷瞄一眼密码…'
                : '小派捂住眼睛啦'
              : '你的随身教学小助手'}
          </Text>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(90).springify().damping(16).stiffness(210)}
          style={styles.container}>
          <View
            style={[
              styles.formCard,
              {
                backgroundColor: colors.surface,
                borderColor:
                  focusedField !== 'none' ? colors.accentBorder : colors.border,
                borderBottomColor:
                  focusedField !== 'none' ? colors.accentBorder : colors.cardLip,
                borderRadius: radii.lg,
              },
              !isDark
                ? {
                    shadowColor: colors.shadowColor,
                    shadowOffset: { width: 0, height: 8 },
                    shadowOpacity: 0.07,
                    shadowRadius: 20,
                  }
                : null,
            ]}>
            <View style={styles.fieldRow}>
              <View
                style={[
                  styles.fieldIcon,
                  {
                    backgroundColor:
                      focusedField === 'account'
                        ? colors.candy.sky.soft
                        : colors.surfaceSoft,
                  },
                ]}>
                <SymbolIcon
                  name="person.fill"
                  size={15}
                  color={focusedField === 'account' ? colors.accent : colors.textDim}
                  weight="bold"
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
                { backgroundColor: colors.separator, marginLeft: 58 },
              ]}
            />

            <View style={styles.fieldRow}>
              <View
                style={[
                  styles.fieldIcon,
                  {
                    backgroundColor:
                      focusedField === 'password'
                        ? colors.candy.peach.soft
                        : colors.surfaceSoft,
                  },
                ]}>
                <SymbolIcon
                  name="lock.fill"
                  size={15}
                  color={focusedField === 'password' ? colors.coral : colors.textDim}
                  weight="bold"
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
                  { backgroundColor: colors.surfaceSoft },
                ]}>
                <SymbolIcon
                  name={showPassword ? 'eye.slash.fill' : 'eye.fill'}
                  size={15}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>
          </View>

          {error ? (
            <Animated.View
              entering={FadeInDown.springify().damping(15)}
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.dangerSoft,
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
            title={loading ? '正在进入…' : '开始今天的工作'}
            trailingIcon="arrow.right"
            onPress={() => void handleSubmit()}
            loading={loading}
            disabled={!canSubmit}
            fullWidth
            size="lg"
          />

          <View style={styles.serverRow}>
            <SymbolIcon name="lock.shield.fill" size={13} color={colors.textDim} />
            <Text style={[typography.caption1, { color: colors.textDim }]}>{hostLabel}</Text>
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
    height: 490,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  hero: {
    alignItems: 'center',
    marginBottom: 24,
    gap: 6,
  },
  mascotHalo: {
    width: 152,
    height: 152,
    borderRadius: 76,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  coralDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: 18,
  },
  formCard: {
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    paddingHorizontal: 14,
    gap: 12,
  },
  fieldIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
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
    borderRadius: 11,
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
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
});
