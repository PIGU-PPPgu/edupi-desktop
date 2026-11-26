// Gapless Streaming WAV Queue Player for Real-Time Full-Duplex Voice Calls on iOS/Android
// Built on Expo SDK 58 `AudioPlaylist` (`AVQueuePlayer`) + native Swift base64 `File.write`.
// Starts playing the VERY FIRST ~400ms audio chunk immediately while subsequent chunks chain gaplessly.

import {
  createAudioPlaylist,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlaylist,
  type AudioPlaylistStatus,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Fast pure-JS ArrayBuffer -> Base64 encoder safe in Hermes (handles 3200B 100ms PCM frames in <0.1ms). */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < len ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < len ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

/** Computes normalized 0..1 visual mic energy from a raw signed Int16 PCM buffer. */
export function computeInt16Energy(buffer: ArrayBuffer): number {
  const view = new Int16Array(buffer);
  const n = view.length;
  if (n === 0) return 0;
  let sumSq = 0;
  const step = Math.max(1, Math.floor(n / 200));
  let count = 0;
  for (let i = 0; i < n; i += step) {
    const s = view[i] / 32768;
    sumSq += s * s;
    count += 1;
  }
  const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
  // Speech RMS typically 0.015 .. 0.25 -> curve nicely to 0..1 for responsive animation
  return Math.max(0, Math.min(1, Math.pow(rms * 4.5, 0.72)));
}

export interface StreamingWavPlayerCallbacks {
  onPlaybackStart?: () => void;
  onAllFinished?: () => void;
  onError?: (err: Error) => void;
}

export class StreamingWavQueuePlayer {
  private playlist: AudioPlaylist | null = null;
  private statusSub: { remove: () => void } | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private tempFiles: File[] = [];
  private gen = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private inFlightWrites = 0;
  private enqueuedCount = 0;
  private startedPlayback = false;
  private hasActuallyPlayed = false;
  private reachedEndTrack = false;
  private streamEnded = false;
  private finishedEmitted = false;
  private lastActiveAt = 0;
  private audioModeReady = false;
  private callbacks: StreamingWavPlayerCallbacks;

  constructor(callbacks: StreamingWavPlayerCallbacks) {
    this.callbacks = callbacks;
  }

  private ensurePlaylist(): AudioPlaylist {
    if (this.playlist) return this.playlist;
    const pl = createAudioPlaylist({ sources: [], updateInterval: 80, loop: 'none' });
    pl.volume = 1.0;
    pl.muted = false;
    this.playlist = pl;

    this.statusSub = pl.addListener('playlistStatusUpdate', (st: AudioPlaylistStatus) => {
      if (st.playing) {
        this.hasActuallyPlayed = true;
        this.reachedEndTrack = false;
        this.lastActiveAt = Date.now();
      }
      if (st.didJustFinish) {
        this.reachedEndTrack = true;
        this.checkDone();
      }
    });

    this.watchdog = setInterval(() => {
      if (!this.startedPlayback || this.finishedEmitted) return;
      const plNow = this.playlist;
      if (!plNow) return;
      const st = plNow.currentStatus;
      if (st?.playing) {
        this.hasActuallyPlayed = true;
        this.reachedEndTrack = false;
        this.lastActiveAt = Date.now();
        return;
      }
      const idleMs = Date.now() - this.lastActiveAt;
      if (this.streamEnded && this.inFlightWrites === 0) {
        if (this.hasActuallyPlayed && idleMs > 900) {
          this.emitFinished();
        } else if (!this.hasActuallyPlayed && idleMs > 6_000) {
          this.emitFinished();
        }
      }
    }, 150);

    return pl;
  }

  /** Pre-arms iOS loudspeaker `.playback` audio mode while Qwen/OpenAI is thinking (zero race!). */
  async prepareSpeakerPlayback(force = false): Promise<void> {
    if (this.audioModeReady && !force) return;
    try {
      await setIsAudioActiveAsync(true);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
        interruptionMode: 'doNotMix',
      });
      this.audioModeReady = true;
    } catch {
      // will retry on first chunk
    }
  }

  resetSpeakerFlag(): void {
    this.audioModeReady = false;
  }

  /** Begins a fresh assistant utterance turn (cancels any stale audio immediately). */
  beginTurn(): void {
    this.stopNow();
    this.streamEnded = false;
    this.finishedEmitted = false;
    this.startedPlayback = false;
    this.hasActuallyPlayed = false;
    this.reachedEndTrack = false;
    this.enqueuedCount = 0;
    this.lastActiveAt = Date.now();
  }

  /** Enqueues a WAV base64 chunk for immediate gapless playback. */
  enqueueWavBase64(wavB64: string, opts?: { isFinal?: boolean }): void {
    const clean = wavB64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!clean || clean.length < 32) {
      if (opts?.isFinal) this.markStreamEnded();
      return;
    }
    const myGen = this.gen;
    this.inFlightWrites += 1;

    this.writeChain = this.writeChain
      .then(async () => {
        if (this.gen !== myGen) return;
        const fileName = `edupi-rt-${myGen}-${this.enqueuedCount}-${Date.now()}.wav`;
        const file = new File(Paths.cache, fileName);
        await file.write(clean, { encoding: 'base64' });
        if (this.gen !== myGen) {
          try {
            file.delete();
          } catch {
            // ignore
          }
          return;
        }
        this.tempFiles.push(file);

        if (!this.audioModeReady) {
          await this.prepareSpeakerPlayback();
        }
        if (this.gen !== myGen) return;

        const pl = this.ensurePlaylist();
        this.reachedEndTrack = false;
        pl.add({ uri: file.uri });
        this.enqueuedCount += 1;
        this.lastActiveAt = Date.now();

        if (!this.startedPlayback) {
          this.startedPlayback = true;
          pl.volume = 1.0;
          pl.play();
          this.callbacks.onPlaybackStart?.();
        } else if (!pl.playing) {
          pl.play();
        }
      })
      .catch((err) => {
        if (this.gen === myGen) {
          this.callbacks.onError?.(err instanceof Error ? err : new Error('流式语音播放失败'));
        }
      })
      .finally(() => {
        this.inFlightWrites = Math.max(0, this.inFlightWrites - 1);
        if (this.gen === myGen && opts?.isFinal) {
          this.streamEnded = true;
          this.checkDone();
        }
      });
  }

  markStreamEnded(): void {
    this.streamEnded = true;
    this.checkDone();
  }

  private checkDone(): void {
    if (this.finishedEmitted || !this.streamEnded || this.inFlightWrites > 0) return;
    if (this.enqueuedCount === 0) {
      this.emitFinished();
      return;
    }
    if (this.reachedEndTrack) {
      this.emitFinished();
    }
  }

  private emitFinished(): void {
    if (this.finishedEmitted) return;
    this.finishedEmitted = true;
    this.cleanupTempFiles();
    this.callbacks.onAllFinished?.();
  }

  private cleanupTempFiles(): void {
    const files = this.tempFiles;
    this.tempFiles = [];
    for (const f of files) {
      try {
        f.delete();
      } catch {
        // ignore
      }
    }
  }

  /** Instant <15ms barge-in stop & queue clear. */
  stopNow(): void {
    this.gen += 1;
    this.inFlightWrites = 0;
    this.enqueuedCount = 0;
    this.startedPlayback = false;
    this.hasActuallyPlayed = false;
    this.reachedEndTrack = false;
    this.streamEnded = true;
    this.finishedEmitted = true;
    if (this.playlist) {
      try {
        this.playlist.pause();
        this.playlist.clear();
      } catch {
        // ignore
      }
    }
    this.cleanupTempFiles();
  }

  destroy(): void {
    this.stopNow();
    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }
    if (this.statusSub) {
      try {
        this.statusSub.remove();
      } catch {
        // ignore
      }
      this.statusSub = null;
    }
    if (this.playlist) {
      try {
        this.playlist.destroy();
      } catch {
        // ignore
      }
      this.playlist = null;
    }
  }
}
