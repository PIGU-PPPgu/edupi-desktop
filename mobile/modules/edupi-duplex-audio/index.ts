import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface DuplexStartResult {
  started: boolean;
  aecEnabled: boolean;
  sampleRate: number;
}

export interface DuplexMicChunkEvent {
  pcm16_b64: string;
  energy: number;
}

export interface SharedInboxItem {
  id?: string;
  kind: 'text' | 'url' | 'image' | 'file';
  title?: string;
  text?: string;
  url?: string;
  mimeType?: string;
  fileName?: string;
  localUri?: string;
  createdAt?: string;
}

interface NativeEduPiDuplexAudio {
  isAvailable(): boolean;
  startDuplex(enableAec: boolean): Promise<DuplexStartResult>;
  stopDuplex(): Promise<void>;
  setMicMuted(muted: boolean): void;
  beginTurn(): void;
  enqueueAudioBase64(base64: string, fallbackSampleRate: number): boolean;
  markStreamEnded(): void;
  flushPlayback(): void;
  playConnectChime(): boolean;
  playDisconnectChime(): boolean;
  writeWidgetSnapshot(jsonString: string): boolean;
  consumeSharedInbox(): SharedInboxItem[];
  addListener(
    eventName: 'onMicChunk',
    listener: (event: DuplexMicChunkEvent) => void,
  ): { remove(): void };
  addListener(
    eventName: 'onPlaybackFinished',
    listener: (event: { generation: number }) => void,
  ): { remove(): void };
  addListener(
    eventName: 'onDuplexError',
    listener: (event: { message: string }) => void,
  ): { remove(): void };
}

const nativeModule: NativeEduPiDuplexAudio | null =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<NativeEduPiDuplexAudio>('EduPiDuplexAudio')
    : null;

export function isNativeDuplexAudioAvailable(): boolean {
  try {
    return Boolean(nativeModule && nativeModule.isAvailable());
  } catch {
    return false;
  }
}

export async function startNativeDuplexAudio(enableAec = true): Promise<DuplexStartResult> {
  if (!nativeModule) {
    return { started: false, aecEnabled: false, sampleRate: 16000 };
  }
  return nativeModule.startDuplex(enableAec);
}

export async function stopNativeDuplexAudio(): Promise<void> {
  if (!nativeModule) return;
  try {
    await nativeModule.stopDuplex();
  } catch {
    // ignore
  }
}

export function setNativeDuplexMicMuted(muted: boolean): void {
  try {
    nativeModule?.setMicMuted(muted);
  } catch {
    // ignore
  }
}

export function beginNativeDuplexTurn(): void {
  try {
    nativeModule?.beginTurn();
  } catch {
    // ignore
  }
}

export function enqueueNativeDuplexAudio(base64: string, fallbackSampleRate = 16000): boolean {
  if (!nativeModule) return false;
  try {
    return nativeModule.enqueueAudioBase64(base64, fallbackSampleRate);
  } catch {
    return false;
  }
}

export function markNativeDuplexStreamEnded(): void {
  try {
    nativeModule?.markStreamEnded();
  } catch {
    // ignore
  }
}

export function flushNativeDuplexPlayback(): void {
  try {
    nativeModule?.flushPlayback();
  } catch {
    // ignore
  }
}

export function playNativeConnectChime(): boolean {
  try {
    return Boolean(nativeModule?.playConnectChime());
  } catch {
    return false;
  }
}

export function playNativeDisconnectChime(): boolean {
  try {
    return Boolean(nativeModule?.playDisconnectChime());
  } catch {
    return false;
  }
}

export function subscribeNativeMicChunk(
  listener: (event: DuplexMicChunkEvent) => void,
): { remove(): void } {
  if (!nativeModule) return { remove() {} };
  return nativeModule.addListener('onMicChunk', listener);
}

export function subscribeNativePlaybackFinished(
  listener: (event: { generation: number }) => void,
): { remove(): void } {
  if (!nativeModule) return { remove() {} };
  return nativeModule.addListener('onPlaybackFinished', listener);
}

export function writeEduPiWidgetSnapshot(payload: Record<string, unknown>): boolean {
  if (!nativeModule) return false;
  try {
    return nativeModule.writeWidgetSnapshot(JSON.stringify(payload));
  } catch {
    return false;
  }
}

export function consumeEduPiSharedInbox(): SharedInboxItem[] {
  if (!nativeModule) return [];
  try {
    const rows = nativeModule.consumeSharedInbox();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
