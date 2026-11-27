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

export interface NativeWebCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  isHTTPOnly?: boolean;
  isSecure?: boolean;
}

export interface LiveActivityUpdateParams {
  sessionId: string;
  activityKind?: 'ai_task' | 'zhixue_sync' | 'voice_dispatch' | 'urgent_call';
  status: 'queued' | 'running' | 'completed' | 'error';
  taskTitle: string;
  stepText: string;
  runnerLabel?: string;
  progress?: number;
  fileName?: string | null;
  startedAtEpoch?: number;
}

export interface LiveActivityResult {
  ok: boolean;
  enabled?: boolean;
  activeCount?: number;
  activityId?: string;
  mode?: string;
  ended?: number;
  error?: string;
}

export interface ZhixueNativeQrCreateResult {
  ok: boolean;
  deviceId?: string;
  codeId?: string;
  qrDataUrl?: string;
  error?: string;
}

export interface ZhixueNativeQrPollResult {
  ok: boolean;
  status?: 'waiting' | 'scanned' | 'expired' | 'authenticated' | 'error';
  token?: string;
  cookieHeader?: string;
  userId?: string;
  error?: string;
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
  callLiveActivity(payload: Record<string, unknown>): LiveActivityResult;
  readWebCookies(domainFilter: string): Promise<NativeWebCookie[]>;
  saveBase64ImageToPhotos(base64OrDataUrl: string): Promise<{ ok: boolean; error?: string }>;
  zhixueCreateNativeQr(): Promise<ZhixueNativeQrCreateResult>;
  zhixuePollNativeQr(deviceId: string, codeId: string): Promise<ZhixueNativeQrPollResult>;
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

export function getLiveActivityStatus(): LiveActivityResult {
  if (!nativeModule || typeof nativeModule.callLiveActivity !== 'function') {
    return { ok: false, enabled: false, error: 'native_unavailable' };
  }
  try {
    return nativeModule.callLiveActivity({ command: 'isEnabled' });
  } catch {
    return { ok: false, enabled: false, error: 'call_failed' };
  }
}

export function startOrUpdateAiLiveActivity(params: LiveActivityUpdateParams): LiveActivityResult {
  if (!nativeModule || typeof nativeModule.callLiveActivity !== 'function') {
    return { ok: false, error: 'native_unavailable' };
  }
  try {
    return nativeModule.callLiveActivity({
      command: 'startOrUpdate',
      sessionId: params.sessionId,
      activityKind: params.activityKind ?? 'ai_task',
      status: params.status,
      taskTitle: params.taskTitle,
      stepText: params.stepText,
      runnerLabel: params.runnerLabel ?? '云端',
      progress: typeof params.progress === 'number' ? params.progress : 0.35,
      ...(params.fileName ? { fileName: params.fileName } : {}),
      startedAtEpoch: params.startedAtEpoch ?? Date.now() / 1000,
    });
  } catch {
    return { ok: false, error: 'call_failed' };
  }
}

export function endAiLiveActivity(params: {
  sessionId?: string;
  status?: 'completed' | 'error';
  taskTitle?: string;
  stepText?: string;
  runnerLabel?: string;
  fileName?: string | null;
  dismissAfterSeconds?: number;
}): LiveActivityResult {
  if (!nativeModule || typeof nativeModule.callLiveActivity !== 'function') {
    return { ok: false, error: 'native_unavailable' };
  }
  try {
    return nativeModule.callLiveActivity({
      command: 'end',
      sessionId: params.sessionId ?? '',
      status: params.status ?? 'completed',
      taskTitle: params.taskTitle ?? '后台任务已完成',
      stepText: params.stepText ?? '点此预览、下载或发微信',
      runnerLabel: params.runnerLabel ?? '云端',
      ...(params.fileName ? { fileName: params.fileName } : {}),
      dismissAfterSeconds: params.dismissAfterSeconds ?? 25,
    });
  } catch {
    return { ok: false, error: 'call_failed' };
  }
}

export function endAllAiLiveActivities(): LiveActivityResult {
  if (!nativeModule || typeof nativeModule.callLiveActivity !== 'function') {
    return { ok: false, error: 'native_unavailable' };
  }
  try {
    return nativeModule.callLiveActivity({ command: 'endAll' });
  } catch {
    return { ok: false, error: 'call_failed' };
  }
}

export async function readNativeWebCookies(domainFilter = 'zhixue.com'): Promise<NativeWebCookie[]> {
  if (!nativeModule || typeof nativeModule.readWebCookies !== 'function') {
    return [];
  }
  try {
    const rows = await nativeModule.readWebCookies(domainFilter);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function saveBase64ImageToPhotos(
  base64OrDataUrl: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!nativeModule || typeof nativeModule.saveBase64ImageToPhotos !== 'function') {
    return { ok: false, error: '当前环境不支持直接写入相册' };
  }
  try {
    return await nativeModule.saveBase64ImageToPhotos(base64OrDataUrl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '保存失败' };
  }
}

export async function zhixueCreateNativeQr(): Promise<ZhixueNativeQrCreateResult> {
  if (!nativeModule || typeof nativeModule.zhixueCreateNativeQr !== 'function') {
    return { ok: false, error: '当前环境不支持原生二维码直连，请改用网页登录' };
  }
  try {
    return await nativeModule.zhixueCreateNativeQr();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '创建智学网二维码失败' };
  }
}

export async function zhixuePollNativeQr(
  deviceId: string,
  codeId: string,
): Promise<ZhixueNativeQrPollResult> {
  if (!nativeModule || typeof nativeModule.zhixuePollNativeQr !== 'function') {
    return { ok: false, status: 'error', error: '原生扫码轮询不可用' };
  }
  try {
    return await nativeModule.zhixuePollNativeQr(deviceId, codeId);
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      error: err instanceof Error ? err.message : '查询扫码状态失败',
    };
  }
}
