// Unified Living Pi Floating Assistant (M44)
// Uses the same expressive 3D BotAvatarCanvas as voice/incoming calls (auto-synced with user's
// customized appearance in `edupi_bot_avatar_pref_v2`), capped at 20fps and auto-paused in background
// for silky 120Hz scrolling + zero thermal overhead, wrapped in 5-state ambient breathing halos.

import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { BotAvatarCanvas } from '@/components/BotAvatarCanvas';
import { hydrateBotPrefs, useBotPrefs } from '@/state/botPrefs';
import { FloatingAiBot, type FloatingBotStatusMode } from '@/ui/FloatingAiBot';
import { type BotCallState } from '@/utils/botCallState';

export interface LivingPiFabProps {
  onPress: () => void;
  onLongPressStart?: () => void;
  onLongPressMove?: (deltaY: number) => void;
  onLongPressEnd?: (cancelled: boolean) => void;
  statusMode: FloatingBotStatusMode;
  badgeCount?: number;
  micLevel?: number;
  pokeToken?: number;
  bottomOffset?: number;
  topOffset?: number;
}

function mapFabStatusToCallState(mode: FloatingBotStatusMode): BotCallState {
  switch (mode) {
    case 'listening':
      return 'listening';
    case 'working':
      return 'thinking';
    case 'completed':
      return 'speaking';
    case 'reminder':
      return 'connecting';
    case 'idle':
    default:
      return 'waiting';
  }
}

export function LivingPiFab({
  onPress,
  onLongPressStart,
  onLongPressMove,
  onLongPressEnd,
  statusMode,
  badgeCount = 0,
  micLevel = 0,
  pokeToken = 0,
  bottomOffset,
  topOffset,
}: LivingPiFabProps) {
  const appearance = useBotPrefs();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const isAct = next === 'active';
      setAppActive(isAct);
      if (isAct) void hydrateBotPrefs();
    });
    return () => {
      sub.remove();
    };
  }, []);

  const callState = mapFabStatusToCallState(statusMode);

  return (
    <FloatingAiBot
      onPress={onPress}
      onLongPressStart={onLongPressStart}
      onLongPressMove={onLongPressMove}
      onLongPressEnd={onLongPressEnd}
      isListening={statusMode === 'listening'}
      isWorking={statusMode === 'working'}
      statusMode={statusMode}
      badgeCount={badgeCount}
      bottomOffset={bottomOffset}
      topOffset={topOffset}
      avatarSlot={
        <BotAvatarCanvas
          callState={callState}
          appearance={appearance}
          micLevel={statusMode === 'listening' ? micLevel : 0}
          size={62}
          fps={statusMode === 'idle' ? 18 : 24}
          paused={!appActive}
          interactive={false}
          hideHalo
          pokeToken={pokeToken}
        />
      }
    />
  );
}
