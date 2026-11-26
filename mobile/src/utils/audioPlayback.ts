// Native iOS/Android voice call audio engine for Qwen TTS (MP3) & Qwen Realtime (WAV).
// Key iOS reliability invariants:
// 1. Keeps AVAudioSession in `.playAndRecord` + `.defaultToSpeaker` + `.allowBluetoothHFP`
//    (`allowsRecording: true, playsInSilentMode: true, shouldRouteThroughEarpiece: false`)
//    throughout an active voice call to eliminate CoreAudio category-switch silence bugs.
// 2. Writes audio natively via Expo SDK 58 Swift `File.write(base64, { encoding: 'base64' })`
//    (zero JS `atob` / TypedArray bridging failures).
// 3. Subscribes to `playbackStatusUpdate` for real `didJustFinish` & `error` events
//    (note: `player.currentStatus.didJustFinish` is always false in expo-audio iOS!).

import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';

let activePlayer: AudioPlayer | null = null;
let activeSub: { remove: () => void } | null = null;
let activeTimer: ReturnType<typeof setInterval> | null = null;
let activeTempFile: File | null = null;
let activeResolve: (() => void) | null = null;

/**
 * Configures the iOS/Android audio session for hands-free voice calling
 * (loudspeaker by default, automatic AirPods/Bluetooth HFP routing, plays in silent mode).
 */
export async function prepareCallAudioSession(): Promise<void> {
  try {
    await setIsAudioActiveAsync(true);
  } catch {
    // non-fatal
  }
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    shouldRouteThroughEarpiece: false,
    interruptionMode: 'doNotMix',
  });
}

/**
 * Restores normal non-recording playback mode when a call hangs up.
 */
export async function releaseCallAudioSession(): Promise<void> {
  stopActiveAudioPlayback();
  try {
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: false,
      interruptionMode: 'mixWithOthers',
    });
  } catch {
    // ignore
  }
}

export function stopActiveAudioPlayback(): void {
  if (activeSub) {
    try {
      activeSub.remove();
    } catch {
      // ignore
    }
    activeSub = null;
  }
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
  options?: { keepCallSession?: boolean },
): Promise<void> {
  stopActiveAudioPlayback();

  const clean = audioBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!clean || clean.length < 32) {
    throw new Error('返回的语音数据为空');
  }

  const ext = mime.includes('wav') ? 'wav' : 'mp3';
  const fileName = `edupi-voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const file = new File(Paths.cache, fileName);

  // Native Swift/Kotlin base64 decode & write — avoids Hermes atob/TypedArray pitfalls
  await file.write(clean, { encoding: 'base64' });
  activeTempFile = file;

  await setIsAudioActiveAsync(true).catch(() => {});
  await setAudioModeAsync({
    // Keeping allowsRecording:true with shouldRouteThroughEarpiece:false routes cleanly to
    // loudspeaker/Bluetooth HFP during an active call without tearing down AVAudioSession.
    allowsRecording: options?.keepCallSession !== false,
    playsInSilentMode: true,
    shouldRouteThroughEarpiece: false,
    interruptionMode: 'doNotMix',
  });

  return await new Promise<void>((resolve, reject) => {
    let settled = false;
    let startedPlaying = false;
    const startedAt = Date.now();

    const player = createAudioPlayer(
      { uri: file.uri },
      { updateInterval: 100, keepAudioSessionActive: true },
    );
    player.volume = 1.0;
    player.muted = false;
    activePlayer = player;

    const cleanupAndResolve = () => {
      if (settled) return;
      settled = true;
      activeResolve = null;
      stopActiveAudioPlayback();
      resolve();
    };

    const cleanupAndReject = (err: Error) => {
      if (settled) return;
      settled = true;
      activeResolve = null;
      stopActiveAudioPlayback();
      reject(err);
    };

    // Allow external stopActiveAudioPlayback() (barge-in / hangup) to resolve cleanly
    activeResolve = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const handleStatus = (st: AudioStatus) => {
      if (settled || activePlayer !== player) return;
      const errMsg = (st as AudioStatus & { error?: string | null }).error;
      if (errMsg) {
        cleanupAndReject(new Error(`语音播放失败：${errMsg}`));
        return;
      }
      if (st.playing) {
        startedPlaying = true;
      }
      if (st.didJustFinish) {
        cleanupAndResolve();
        return;
      }
      if (
        startedPlaying &&
        !st.playing &&
        st.duration > 0 &&
        st.currentTime >= st.duration - 0.12
      ) {
        cleanupAndResolve();
      }
    };

    activeSub = player.addListener('playbackStatusUpdate', handleStatus);

    activeTimer = setInterval(() => {
      if (settled || activePlayer !== player) return;
      const st = player.currentStatus;
      if (st?.playing) {
        startedPlaying = true;
      }
      const elapsed = Date.now() - startedAt;
      if (startedPlaying && !st?.playing && st?.duration > 0 && st.currentTime >= st.duration - 0.15) {
        cleanupAndResolve();
        return;
      }
      // If AVPlayer never started within 6s (e.g. simulator muted or corrupt asset), stop cleanly
      if (!startedPlaying && elapsed > 6_000 && !st?.isLoaded) {
        cleanupAndResolve();
        return;
      }
      // Hard safety cap so no utterance can lock the call state machine
      if (elapsed > 90_000) {
        cleanupAndResolve();
      }
    }, 180);

    player.play();
  });
}

/**
 * Reads a recorded local audio file URI as raw base64 using Expo SDK 58 native Swift `File.base64()`.
 */
export async function readRecordingUriAsBase64(uri: string): Promise<string> {
  try {
    const file = new File(uri);
    const b64 = await file.base64();
    if (b64 && b64.length > 0) return b64;
  } catch {
    // Fallback to fetch+FileReader below
  }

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
