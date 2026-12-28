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
  activityKind?:
    | 'ai_task'
    | 'zhixue_sync'
    | 'voice_dispatch'
    | 'urgent_call'
    | 'classroom_live'
    | 'podium_demo'
    | 'class_bell';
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

export interface ClassroomAcousticMetricsEvent {
  elapsedSec: number;
  energyDb: number;
  spectralCentroidHz: number;
  lowBandRatio: number;
  midBandRatio: number;
  highBandRatio: number;
  mode: 'teacher' | 'student' | 'discuss' | 'silence';
  participationScore: number;
  isWaitTime: boolean;
  sliceCount: number;
}

export interface ClassroomTranscriptEvent {
  text: string;
  delta: string;
  isFinal: boolean;
  onDevice: boolean;
}

export interface ClassroomStartResult {
  ok: boolean;
  sessionId?: string;
  sliceDir?: string;
  onDeviceSpeechSupported?: boolean;
  speechAuthorized?: boolean;
  sampleRate?: number;
  error?: string;
}

export interface ClassroomNativeAcoustics {
  durationSec: number;
  teacherSpeakPct: number;
  studentTurnPct: number;
  choralOrDiscussPct: number;
  silenceThinkPct: number;
  waitTimeCount: number;
  longestTeacherMonologueSec: number;
  timelineBins: {
    minute: number;
    energyDb: number;
    participationScore: number;
    mode: 'teacher' | 'student' | 'discuss' | 'silence';
  }[];
}

export interface ClassroomStateChangeEvent {
  event: 'interrupted' | 'recovered' | 'recovery_failed' | 'slice_error';
  reason?: string;
  interrupted: boolean;
  recoveryCount: number;
  sliceCount?: number;
  message?: string;
}

export interface ClassroomMonitorStateSnapshot {
  running: boolean;
  sessionId: string;
  lessonTitle: string;
  subject: string;
  className: string;
  elapsedSec: number;
  sliceCount: number;
  sliceUris: string[];
  transcript: string;
  acoustics: ClassroomNativeAcoustics;
  interrupted: boolean;
  recoveryCount: number;
  onDeviceSpeechSupported: boolean;
  lastError: string;
}

export interface RecoverableClassroomSession {
  sessionId: string;
  status?: 'recording' | 'completed' | string;
  lessonTitle: string;
  subject: string;
  className: string;
  startedAt: number;
  updatedAt: number;
  elapsedSec: number;
  sliceCount: number;
  sliceUris: string[];
  totalBytes?: number;
  transcript: string;
  acoustics: ClassroomNativeAcoustics;
  recoveryCount?: number;
}

export type LocalClassroomSessionRecord = RecoverableClassroomSession;

export interface ClassroomStopResult {
  ok: boolean;
  sessionId?: string;
  elapsedSec: number;
  sliceUris: string[];
  finalTranscript: string;
  acoustics?: ClassroomNativeAcoustics;
  recoveryCount?: number;
  lastError?: string;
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
  previewLocalFile(uri: string, title?: string): Promise<boolean>;
  downloadFileWithWebViewCookies(
    url: string,
    referer: string,
    suggestedName: string,
  ): Promise<NativeBrowserDownloadResult>;
  saveBase64FileToCache(
    base64: string,
    fileName: string,
    mimeType: string,
  ): Promise<NativeBrowserDownloadResult>;
  zhixueCreateNativeQr(): Promise<ZhixueNativeQrCreateResult>;
  zhixuePollNativeQr(deviceId: string, codeId: string): Promise<ZhixueNativeQrPollResult>;
  startClassroomMonitor(sessionId: string, enableOnDeviceSpeech: boolean): Promise<ClassroomStartResult>;
  setClassroomMetadata(lessonTitle: string, subject: string, className: string): void;
  getClassroomMonitorState(): ClassroomMonitorStateSnapshot;
  listRecoverableClassroomSessions(): RecoverableClassroomSession[];
  listAllLocalClassroomSessions(): LocalClassroomSessionRecord[];
  discardClassroomSession(sessionId: string): boolean;
  rotateClassroomSlice(): Promise<{ ok: boolean; sliceCount: number }>;
  stopClassroomMonitor(): Promise<ClassroomStopResult>;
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
  addListener(
    eventName: 'onClassroomMetrics',
    listener: (event: ClassroomAcousticMetricsEvent) => void,
  ): { remove(): void };
  addListener(
    eventName: 'onClassroomTranscript',
    listener: (event: ClassroomTranscriptEvent) => void,
  ): { remove(): void };
  addListener(
    eventName: 'onClassroomStateChange',
    listener: (event: ClassroomStateChangeEvent) => void,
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

export async function startClassroomLiveMonitor(
  sessionId: string,
  enableOnDeviceSpeech = true,
): Promise<ClassroomStartResult> {
  if (!nativeModule || typeof nativeModule.startClassroomMonitor !== 'function') {
    return { ok: false, error: '当前环境不支持原生课堂声学引擎' };
  }
  try {
    return await nativeModule.startClassroomMonitor(sessionId, enableOnDeviceSpeech);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '启动课堂监听失败' };
  }
}

export async function rotateClassroomLiveSlice(): Promise<{ ok: boolean; sliceCount: number }> {
  if (!nativeModule || typeof nativeModule.rotateClassroomSlice !== 'function') {
    return { ok: false, sliceCount: 0 };
  }
  try {
    return await nativeModule.rotateClassroomSlice();
  } catch {
    return { ok: false, sliceCount: 0 };
  }
}

export async function stopClassroomLiveMonitor(): Promise<ClassroomStopResult> {
  if (!nativeModule || typeof nativeModule.stopClassroomMonitor !== 'function') {
    return { ok: false, elapsedSec: 0, sliceUris: [], finalTranscript: '' };
  }
  try {
    return await nativeModule.stopClassroomMonitor();
  } catch {
    return { ok: false, elapsedSec: 0, sliceUris: [], finalTranscript: '' };
  }
}

export function subscribeClassroomMetrics(
  listener: (event: ClassroomAcousticMetricsEvent) => void,
): { remove(): void } {
  if (!nativeModule) return { remove() {} };
  return nativeModule.addListener('onClassroomMetrics', listener);
}

export function subscribeClassroomTranscript(
  listener: (event: ClassroomTranscriptEvent) => void,
): { remove(): void } {
  if (!nativeModule) return { remove() {} };
  return nativeModule.addListener('onClassroomTranscript', listener);
}

export function subscribeClassroomStateChange(
  listener: (event: ClassroomStateChangeEvent) => void,
): { remove(): void } {
  if (!nativeModule) return { remove() {} };
  return nativeModule.addListener('onClassroomStateChange', listener);
}

export function setClassroomLiveMetadata(
  lessonTitle: string,
  subject: string,
  className: string,
): void {
  if (!nativeModule || typeof nativeModule.setClassroomMetadata !== 'function') return;
  try {
    nativeModule.setClassroomMetadata(lessonTitle, subject, className);
  } catch {
    // non-fatal
  }
}

export function getClassroomLiveMonitorState(): ClassroomMonitorStateSnapshot | null {
  if (!nativeModule || typeof nativeModule.getClassroomMonitorState !== 'function') {
    return null;
  }
  try {
    return nativeModule.getClassroomMonitorState();
  } catch {
    return null;
  }
}

export function listRecoverableClassroomSessions(): RecoverableClassroomSession[] {
  if (!nativeModule || typeof nativeModule.listRecoverableClassroomSessions !== 'function') {
    return [];
  }
  try {
    const rows = nativeModule.listRecoverableClassroomSessions();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export function listAllLocalClassroomSessions(): LocalClassroomSessionRecord[] {
  if (!nativeModule || typeof nativeModule.listAllLocalClassroomSessions !== 'function') {
    return listRecoverableClassroomSessions();
  }
  try {
    const rows = nativeModule.listAllLocalClassroomSessions();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return listRecoverableClassroomSessions();
  }
}

export interface NativeBrowserDownloadResult {
  ok: boolean;
  uri?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  error?: string;
}

export async function downloadFileWithWebViewCookies(
  url: string,
  referer = '',
  suggestedName = '',
): Promise<NativeBrowserDownloadResult> {
  if (!nativeModule || typeof nativeModule.downloadFileWithWebViewCookies !== 'function') {
    return { ok: false, error: '当前版本暂不支持原生 Cookie 下载，请先更新测试包' };
  }
  try {
    return await nativeModule.downloadFileWithWebViewCookies(url, referer, suggestedName);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '原生下载失败' };
  }
}

export async function saveBase64FileToCache(
  base64: string,
  fileName: string,
  mimeType = 'application/octet-stream',
): Promise<NativeBrowserDownloadResult> {
  if (!nativeModule || typeof nativeModule.saveBase64FileToCache !== 'function') {
    return { ok: false, error: '当前版本暂不支持缓存写入' };
  }
  try {
    return await nativeModule.saveBase64FileToCache(base64, fileName, mimeType);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '保存文件失败' };
  }
}

export async function previewLocalFile(uri: string, title?: string): Promise<boolean> {
  if (
    Platform.OS !== 'ios' ||
    !nativeModule ||
    typeof nativeModule.previewLocalFile !== 'function'
  ) {
    return false;
  }
  try {
    return Boolean(await nativeModule.previewLocalFile(uri, title));
  } catch {
    return false;
  }
}

export function discardRecoverableClassroomSession(sessionId: string): boolean {
  if (!nativeModule || typeof nativeModule.discardClassroomSession !== 'function') {
    return false;
  }
  try {
    return Boolean(nativeModule.discardClassroomSession(sessionId));
  } catch {
    return false;
  }
}
