// Shared reactive store for EduPi's 3D Bot Avatar appearance & Realtime Voice preferences
// Persisted under `edupi_bot_avatar_pref_v2` so LivingPiFab, RealtimeCallModal, UrgentIncomingCallHost,
// and AppControl (voice/text agent) stay instantaneously synchronized.

import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

import {
  BOT_AVATAR_MATERIALS_ZH,
  BOT_AVATAR_SHAPES_ZH,
  DEFAULT_BOT_APPEARANCE,
  resolveVoiceForProvider,
  type BotAvatarAppearance,
  type BotAvatarGlasses,
  type BotAvatarHat,
  type BotAvatarShading,
  type BotAvatarShapeId,
  type RealtimeProviderId,
  type VoiceRealtimeProtocol,
} from '@/utils/botCallState';

export const BOT_PREF_KEY = 'edupi_bot_avatar_pref_v2';

export interface BotVoicePreferences extends BotAvatarAppearance {
  provider: RealtimeProviderId;
  voice: string;
  autoGreeting: boolean;
  /** Non-secret cached metadata for displaying active custom realtime model instantaneously. */
  customLabel?: string | null;
  customModelId?: string | null;
  customProtocol?: VoiceRealtimeProtocol | null;
}

export const DEFAULT_BOT_VOICE_PREFS: BotVoicePreferences = {
  ...DEFAULT_BOT_APPEARANCE,
  provider: 'qwen',
  voice: 'longanqian',
  autoGreeting: false,
};

const VALID_SHAPES = new Set<string>(BOT_AVATAR_SHAPES_ZH.map((s) => s.id));
const VALID_SHADINGS = new Set<string>(BOT_AVATAR_MATERIALS_ZH.map((m) => m.id));
const VALID_HATS = new Set<string>(['none', 'beret', 'beanie', 'cap', 'crown']);
const VALID_GLASSES = new Set<string>(['none', 'round', 'square', 'shades']);

let cachedBotPrefs: BotVoicePreferences = DEFAULT_BOT_VOICE_PREFS;
let hydrated = false;
let botMutationEpoch = 0;
let botHydratePromise: Promise<BotVoicePreferences> | null = null;
const listeners = new Set<(next: BotVoicePreferences) => void>();

function emitBotPrefs() {
  for (const fn of listeners) {
    try {
      fn(cachedBotPrefs);
    } catch {
      // ignore
    }
  }
}

export function getBotPrefsSync(): BotVoicePreferences {
  return cachedBotPrefs;
}

export function subscribeBotPrefs(listener: (next: BotVoicePreferences) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function hydrateBotPrefs(): Promise<BotVoicePreferences> {
  if (hydrated) return cachedBotPrefs;
  if (botHydratePromise) return botHydratePromise;
  const startEpoch = botMutationEpoch;
  botHydratePromise = (async () => {
    try {
      const raw = await SecureStore.getItemAsync(BOT_PREF_KEY);
      if (!raw || botMutationEpoch !== startEpoch) {
        hydrated = true;
        return cachedBotPrefs;
      }
      const parsed = JSON.parse(raw) as Partial<
        BotAvatarAppearance & {
          provider?: RealtimeProviderId;
          voice?: string;
          autoGreeting?: boolean;
          chimeDefaultV2?: boolean;
          customLabel?: string | null;
          customModelId?: string | null;
          customProtocol?: VoiceRealtimeProtocol | null;
        }
      >;
      const provider: RealtimeProviderId =
        parsed.provider === 'openai-mini' ||
        parsed.provider === 'openai-pro' ||
        parsed.provider === 'qwen' ||
        parsed.provider === 'custom'
          ? parsed.provider
          : 'qwen';
      const voice = resolveVoiceForProvider(provider, parsed.voice);
      const autoGreeting =
        parsed.chimeDefaultV2 && typeof parsed.autoGreeting === 'boolean'
          ? parsed.autoGreeting
          : false;
      const customProtocol: VoiceRealtimeProtocol | null =
        parsed.customProtocol === 'openai-ga' ||
        parsed.customProtocol === 'openai-beta' ||
        parsed.customProtocol === 'qwen-omni-native' ||
        parsed.customProtocol === 'qwen-text-tts'
          ? parsed.customProtocol
          : null;
      cachedBotPrefs = {
        shape:
          typeof parsed.shape === 'string' && VALID_SHAPES.has(parsed.shape)
            ? (parsed.shape as BotAvatarShapeId)
            : DEFAULT_BOT_APPEARANCE.shape,
        shading:
          typeof parsed.shading === 'string' && VALID_SHADINGS.has(parsed.shading)
            ? (parsed.shading as BotAvatarShading)
            : DEFAULT_BOT_APPEARANCE.shading,
        headphones:
          typeof parsed.headphones === 'boolean'
            ? parsed.headphones
            : DEFAULT_BOT_APPEARANCE.headphones,
        hat:
          typeof parsed.hat === 'string' && VALID_HATS.has(parsed.hat)
            ? (parsed.hat as BotAvatarHat)
            : DEFAULT_BOT_APPEARANCE.hat,
        glasses:
          typeof parsed.glasses === 'string' && VALID_GLASSES.has(parsed.glasses)
            ? (parsed.glasses as BotAvatarGlasses)
            : DEFAULT_BOT_APPEARANCE.glasses,
        bowTie:
          typeof parsed.bowTie === 'boolean' ? parsed.bowTie : DEFAULT_BOT_APPEARANCE.bowTie,
        provider,
        voice,
        autoGreeting,
        customLabel: typeof parsed.customLabel === 'string' ? parsed.customLabel : null,
        customModelId: typeof parsed.customModelId === 'string' ? parsed.customModelId : null,
        customProtocol,
      };
      hydrated = true;
      emitBotPrefs();
      return cachedBotPrefs;
    } catch {
      hydrated = true;
      return cachedBotPrefs;
    } finally {
      botHydratePromise = null;
    }
  })();
  return botHydratePromise;
}

export async function updateBotPrefsGlobal(
  patch: Partial<BotVoicePreferences>,
): Promise<BotVoicePreferences> {
  if (!hydrated) {
    await hydrateBotPrefs();
  }
  const base = cachedBotPrefs;
  botMutationEpoch += 1;
  const nextProvider: RealtimeProviderId =
    patch.provider === 'openai-mini' ||
    patch.provider === 'openai-pro' ||
    patch.provider === 'qwen' ||
    patch.provider === 'custom'
      ? patch.provider
      : base.provider;
  const nextVoice =
    patch.voice !== undefined || patch.provider !== undefined
      ? resolveVoiceForProvider(nextProvider, patch.voice ?? base.voice)
      : base.voice;

  const next: BotVoicePreferences = {
    shape:
      typeof patch.shape === 'string' && VALID_SHAPES.has(patch.shape)
        ? (patch.shape as BotAvatarShapeId)
        : base.shape,
    shading:
      typeof patch.shading === 'string' && VALID_SHADINGS.has(patch.shading)
        ? (patch.shading as BotAvatarShading)
        : base.shading,
    headphones: typeof patch.headphones === 'boolean' ? patch.headphones : base.headphones,
    hat:
      typeof patch.hat === 'string' && VALID_HATS.has(patch.hat)
        ? (patch.hat as BotAvatarHat)
        : base.hat,
    glasses:
      typeof patch.glasses === 'string' && VALID_GLASSES.has(patch.glasses)
        ? (patch.glasses as BotAvatarGlasses)
        : base.glasses,
    bowTie: typeof patch.bowTie === 'boolean' ? patch.bowTie : base.bowTie,
    provider: nextProvider,
    voice: nextVoice,
    autoGreeting:
      typeof patch.autoGreeting === 'boolean' ? patch.autoGreeting : base.autoGreeting,
    customLabel: patch.customLabel !== undefined ? patch.customLabel : base.customLabel ?? null,
    customModelId:
      patch.customModelId !== undefined ? patch.customModelId : base.customModelId ?? null,
    customProtocol:
      patch.customProtocol !== undefined ? patch.customProtocol : base.customProtocol ?? null,
  };
  cachedBotPrefs = next;
  hydrated = true;
  emitBotPrefs();
  try {
    await SecureStore.setItemAsync(
      BOT_PREF_KEY,
      JSON.stringify({
        ...next,
        chimeDefaultV2: true,
      }),
    );
  } catch {
    // non-fatal
  }
  return next;
}

export function useBotPrefs(): BotVoicePreferences {
  const [prefs, setPrefs] = useState<BotVoicePreferences>(() => cachedBotPrefs);
  useEffect(() => {
    let active = true;
    const unsub = subscribeBotPrefs((next) => {
      if (active) setPrefs(next);
    });
    if (!hydrated) {
      void hydrateBotPrefs().then((loaded) => {
        if (active) setPrefs(loaded);
      });
    }
    return () => {
      active = false;
      unsub();
    };
  }, []);
  return prefs;
}
