import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export function triggerLightHaptic() {
  if (Platform.OS !== 'ios') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function triggerMediumHaptic() {
  if (Platform.OS !== 'ios') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

export function triggerSelectionHaptic() {
  if (Platform.OS !== 'ios') return;
  void Haptics.selectionAsync().catch(() => {});
}

export function triggerSuccessHaptic() {
  if (Platform.OS !== 'ios') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function triggerErrorHaptic() {
  if (Platform.OS !== 'ios') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
}
