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

import { SUPABASE_URL } from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  BorderBeamCard,
  BrandMark,
  Button,
  DissolveOrb,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
} from '@/ui';

export default function LoginScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn } = useSession();

  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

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

  const canSubmit = account.trim().length > 0 && password.length > 0 && !loading;
  const hostLabel = SUPABASE_URL.replace(/^https?:\/\//, '');

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      await signIn(account, password);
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
      style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 28,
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
          {/* Interactive 3D Particle Sphere (LeiBox Dissolve ThinkingOrb) */}
          <View style={styles.orbHero}>
            <DissolveOrb
              state={loading ? 'thinking' : error ? 'error' : 'idle'}
              size={156}
              dots={96}
              interactive
            />
            <BrandMark size={38} withWordmark subtitle="教学协作工作台" />
          </View>

          <BorderBeamCard radius={radii.lg} active={loading || account.length > 0 || password.length > 0}>
            <View
              style={[
                styles.formCard,
                {
                  backgroundColor: colors.surface,
                  borderRadius: radii.lg,
                },
              ]}>
              <View style={styles.fieldRow}>
                <Text
                  style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                  账号
                </Text>
                <TextInput
                  value={account}
                  onChangeText={(next) => {
                    setAccount(next);
                    if (error) setError(null);
                  }}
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
                  { backgroundColor: colors.separator, marginLeft: spacing.md },
                ]}
              />

              <View style={styles.fieldRow}>
                <Text
                  style={[typography.subheadline, styles.fieldLabel, { color: colors.textMuted }]}>
                  密码
                </Text>
                <TextInput
                  ref={passwordInputRef}
                  value={password}
                  onChangeText={(next) => {
                    setPassword(next);
                    if (error) setError(null);
                  }}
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
                  }}>
                  <SymbolIcon
                    name={showPassword ? 'eye.slash' : 'eye'}
                    size={16}
                    color={colors.textDim}
                  />
                </Pressable>
              </View>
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
            title={loading ? '正在登录…' : '登录'}
            onPress={() => void handleSubmit()}
            loading={loading}
            disabled={!canSubmit}
            fullWidth
            size="lg"
          />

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
    gap: 18,
  },
  orbHero: {
    alignItems: 'center',
    gap: 14,
    marginBottom: 6,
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
    width: 40,
    fontWeight: '500',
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
    gap: 6,
    marginTop: 4,
  },
});
