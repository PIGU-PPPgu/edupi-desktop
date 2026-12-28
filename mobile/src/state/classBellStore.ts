// M152–M153: Persistent Store & Global Event Bus for School Bell Schedule,
// Daily Dismissed Bell Prompts, and Instant 3-Second Bell Prompt Simulation.

import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

import {
  type ActiveBellPromptMatch,
  type ClassBellSettings,
  createDefaultClassBellSettings,
  formatSlotLessonTitle,
  normalizeClassBellSettings,
} from '@/utils/classBellSchedule';
import { getTodayIso } from '@/utils/date';

const BELL_SETTINGS_KEY = 'edupi_class_bell_settings_v1';
const BELL_DISMISSED_KEY = 'edupi_class_bell_dismissed_v1';

let cachedSettings: ClassBellSettings = createDefaultClassBellSettings();
let hydrated = false;
let mutationEpoch = 0;
let hydratePromise: Promise<ClassBellSettings> | null = null;
const settingsListeners = new Set<(next: ClassBellSettings) => void>();

let dismissedDateIso = '';
let dismissedSlotKeys = new Set<string>();
let dismissedHydrated = false;
const dismissedListeners = new Set<() => void>();

type BellPromptTriggerListener = (match: ActiveBellPromptMatch) => void;
const promptTriggerListeners = new Set<BellPromptTriggerListener>();
let pendingManualBellPrompt: ActiveBellPromptMatch | null = null;

function emitSettings() {
  for (const fn of settingsListeners) {
    try {
      fn(cachedSettings);
    } catch {
      // ignore
    }
  }
}

function emitDismissed() {
  for (const fn of dismissedListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function getClassBellSettingsSync(): ClassBellSettings {
  return cachedSettings;
}

export function subscribeClassBellSettings(
  listener: (next: ClassBellSettings) => void,
): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export async function readClassBellSettings(): Promise<ClassBellSettings> {
  if (hydrated) return cachedSettings;
  if (hydratePromise) return hydratePromise;
  const startEpoch = mutationEpoch;
  hydratePromise = (async () => {
    try {
      const raw = await SecureStore.getItemAsync(BELL_SETTINGS_KEY);
      if (raw && mutationEpoch === startEpoch) {
        const parsed = JSON.parse(raw) as Partial<ClassBellSettings>;
        cachedSettings = normalizeClassBellSettings(parsed);
        emitSettings();
      }
      hydrated = true;
      return cachedSettings;
    } catch {
      hydrated = true;
      return cachedSettings;
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

export async function saveClassBellSettings(
  next: ClassBellSettings | ((prev: ClassBellSettings) => ClassBellSettings),
): Promise<ClassBellSettings> {
  mutationEpoch += 1;
  hydrated = true;
  const resolved = normalizeClassBellSettings(
    typeof next === 'function' ? next(cachedSettings) : next,
  );
  cachedSettings = resolved;
  emitSettings();
  try {
    await SecureStore.setItemAsync(BELL_SETTINGS_KEY, JSON.stringify(resolved));
  } catch {
    // non-fatal
  }
  return resolved;
}

export function useClassBellSettings(): {
  settings: ClassBellSettings;
  updateSettings: (
    next: ClassBellSettings | ((prev: ClassBellSettings) => ClassBellSettings),
  ) => void;
} {
  const [settings, setSettings] = useState<ClassBellSettings>(cachedSettings);

  useEffect(() => {
    const unsub = subscribeClassBellSettings(setSettings);
    void readClassBellSettings().then(setSettings);
    return unsub;
  }, []);

  const updateSettings = useCallback(
    (next: ClassBellSettings | ((prev: ClassBellSettings) => ClassBellSettings)) => {
      void saveClassBellSettings(next);
    },
    [],
  );

  return { settings, updateSettings };
}

export async function readDismissedBellKeys(): Promise<Set<string>> {
  const today = getTodayIso();
  if (dismissedHydrated && dismissedDateIso === today) {
    return dismissedSlotKeys;
  }
  try {
    const raw = await SecureStore.getItemAsync(BELL_DISMISSED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; keys?: string[] };
      if (parsed.date === today && Array.isArray(parsed.keys)) {
        dismissedDateIso = today;
        dismissedSlotKeys = new Set(parsed.keys.filter((k) => typeof k === 'string'));
        dismissedHydrated = true;
        return dismissedSlotKeys;
      }
    }
  } catch {
    // ignore
  }
  dismissedDateIso = today;
  dismissedSlotKeys = new Set<string>();
  dismissedHydrated = true;
  return dismissedSlotKeys;
}

export function getDismissedBellKeysSync(): Set<string> {
  const today = getTodayIso();
  if (dismissedDateIso !== today) {
    dismissedDateIso = today;
    dismissedSlotKeys = new Set<string>();
  }
  return dismissedSlotKeys;
}

export async function markBellSlotDismissed(slotKey: string): Promise<void> {
  const today = getTodayIso();
  if (dismissedDateIso !== today) {
    dismissedDateIso = today;
    dismissedSlotKeys = new Set<string>();
  }
  dismissedSlotKeys.add(slotKey);
  dismissedHydrated = true;
  emitDismissed();
  try {
    await SecureStore.setItemAsync(
      BELL_DISMISSED_KEY,
      JSON.stringify({ date: today, keys: Array.from(dismissedSlotKeys).slice(-24) }),
    );
  } catch {
    // non-fatal
  }
}

export function subscribeDismissedBellKeys(listener: () => void): () => void {
  dismissedListeners.add(listener);
  return () => {
    dismissedListeners.delete(listener);
  };
}

export function subscribeManualBellPrompt(listener: BellPromptTriggerListener): () => void {
  promptTriggerListeners.add(listener);
  return () => {
    promptTriggerListeners.delete(listener);
  };
}

export function consumePendingManualBellPrompt(): ActiveBellPromptMatch | null {
  const next = pendingManualBellPrompt;
  pendingManualBellPrompt = null;
  return next;
}

/**
 * Triggers the global ClassBellPromptHost immediately (used both when tapping a
 * bell-ring iOS notification and from the 3-second simulator in Bell Schedule settings).
 * Buffers into `pendingManualBellPrompt` if triggered during cold-start before mount.
 */
export function triggerManualClassBellPrompt(input?: {
  slotKey?: string;
  className?: string;
  subject?: string;
  lessonTitle?: string;
  period?: number;
  startLabel?: string;
  endLabel?: string;
}): void {
  const period = input?.period ?? 4;
  const startLabel = input?.startLabel?.trim() || '10:50';
  const endLabel = input?.endLabel?.trim() || '11:35';
  const subject = input?.subject?.trim() || '数学';
  const className = input?.className?.trim() || '七(2)班';
  const today = getTodayIso();
  const match: ActiveBellPromptMatch = {
    slotKey: input?.slotKey || `manual:${today}:${Date.now()}`,
    isoDate: today,
    period,
    startMin: 10 * 60 + 50,
    endMin: 11 * 60 + 35,
    durationMin: 45,
    startLabel,
    endLabel,
    className,
    subject,
    lessonTitle: input?.lessonTitle?.trim() || formatSlotLessonTitle(subject, className, period),
    minutesFromBell: 0,
    phase: 'bell_rung',
  };

  if (promptTriggerListeners.size === 0) {
    pendingManualBellPrompt = match;
    return;
  }

  for (const fn of promptTriggerListeners) {
    try {
      fn(match);
    } catch {
      // ignore
    }
  }
}
