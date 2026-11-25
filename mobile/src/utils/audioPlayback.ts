// Native base64 audio playback helper for Qwen TTS (MP3) and Qwen Realtime (WAV)
// Uses Expo SDK 58 File/Paths cache + expo-audio createAudioPlayer with instant barge-in stop.

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

let activePlayer: AudioPlayer | null = null;
let activeTimer: ReturnType<typeof setInterval> | null = null;
let activeTempFile: File | null = null;
let activeResolve: (() => void) | null = null;

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  const bin = globalThis.atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function stopActiveAudioPlayback(): void {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  if (activePlayer) {
    try {
      activePlayer.pause();
      activePlayer.remove();
    } catch {
      // ignore cleanup errors
    }
    activePlayer = null;
  }
  if (activeTempFile) {
    try {
      activeTempFile.delete();
    } catch {
      // ignore
    }
    activeTempFile = null;
  }
  if (activeResolve) {
    const fn = activeResolve;
    activeResolve = null;
    fn();
  }
}

export async function playBase64Audio(
  audioBase64: string,
  mime: string,
): Promise<void> {
  stopActiveAudioPlayback();

  const ext = mime.includes('wav') ? 'wav' : 'mp3';
  const fileName = `edupi-voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const file = new File(Paths.cache, fileName);
  const bytes = decodeBase64ToBytes(audioBase64);
  file.writeSync(bytes);
  activeTempFile = file;

  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: true,
    interruptionMode: 'doNotMix',
  });

  return await new Promise<void>((resolve) => {
    const player = createAudioPlayer({ uri: file.uri }, { updateInterval: 120 });
    activePlayer = player;
    activeResolve = resolve;
    let startedPlaying = false;
    const startedAt = Date.now();

    const finish = () => {
      if (activePlayer !== player) return;
      stopActiveAudioPlayback();
    };

    activeTimer = setInterval(() => {
      if (activePlayer !== player) {
        finish();
        return;
      }
      const st = player.currentStatus;
      if (st?.playing) {
        startedPlaying = true;
      }
      if (st?.didJustFinish) {
        finish();
        return;
      }
      if (startedPlaying && !st?.playing && st?.duration > 0 && st.currentTime >= st.duration - 0.15) {
        finish();
        return;
      }
      // Safety cap so a stuck stream never locks the call UI
      if (Date.now() - startedAt > 90_000) {
        finish();
      }
    }, 150);

    player.play();
  });
}

export async function readRecordingUriAsBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取录音数据失败'));
    reader.onloadend = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}
