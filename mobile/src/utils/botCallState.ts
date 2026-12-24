// Shared state-machine & catalog helpers for EduPi's living Bot Avatar voice calls
// Powered by bot-avatars@0.2.2 (MIT License · Copyright (c) 2026 Jakub Antalik · https://libraries.dev/bots)

export type BotCallState =
  | 'connecting'
  | 'waiting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'sleeping';

export type BotAvatarShapeId =
  | 'clover'
  | 'cat'
  | 'cloud'
  | 'flower'
  | 'star'
  | 'ghost'
  | 'blob'
  | 'circle'
  | 'drop'
  | 'square'
  | 'droid'
  | 'mech'
  | 'alien'
  | 'hexagon'
  | 'triangle'
  | 'pill'
  | 'pebble'
  | 'puddle';

export type BotAvatarShading = 'fabric' | 'plastic' | 'crisp' | 'smooth' | 'flat';
export type BotAvatarHat = 'none' | 'beret' | 'beanie' | 'cap' | 'crown';
export type BotAvatarGlasses = 'none' | 'round' | 'square' | 'shades';

export interface BotAvatarAppearance {
  shape: BotAvatarShapeId;
  shading: BotAvatarShading;
  headphones: boolean;
  hat: BotAvatarHat;
  glasses: BotAvatarGlasses;
  bowTie: boolean;
}

export const DEFAULT_BOT_APPEARANCE: BotAvatarAppearance = {
  shape: 'clover',
  shading: 'fabric',
  headphones: true,
  hat: 'none',
  glasses: 'none',
  bowTie: false,
};

export const BOT_AVATAR_SHAPES_ZH: readonly {
  id: BotAvatarShapeId;
  label: string;
  color: string;
}[] = [
  { id: 'clover', label: '四叶草', color: '#41C4FF' },
  { id: 'cat', label: '小橘猫', color: '#EAA06F' },
  { id: 'cloud', label: '云朵', color: '#CFD5E4' },
  { id: 'flower', label: '小花', color: '#2FCB7A' },
  { id: 'star', label: '星星', color: '#EFDB8E' },
  { id: 'ghost', label: '小精灵', color: '#F4F2FA' },
  { id: 'blob', label: '果冻', color: '#2FCB7A' },
  { id: 'circle', label: '紫圆球', color: '#9A62FF' },
  { id: 'drop', label: '水滴', color: '#1ED3C6' },
  { id: 'square', label: '方糖', color: '#35B8FF' },
  { id: 'droid', label: '小机器', color: '#D5DBEA' },
  { id: 'mech', label: '机甲', color: '#95A6C4' },
  { id: 'alien', label: '外星客', color: '#9CD66A' },
  { id: 'hexagon', label: '六边形', color: '#EB7575' },
  { id: 'triangle', label: '饭团', color: '#DC48FF' },
  { id: 'pill', label: '胶囊', color: '#ACAAF3' },
  { id: 'pebble', label: '鹅卵石', color: '#ABC793' },
  { id: 'puddle', label: '糖霜', color: '#EE8BDB' },
];

export const BOT_AVATAR_MATERIALS_ZH: readonly {
  id: BotAvatarShading;
  label: string;
}[] = [
  { id: 'fabric', label: '毛绒' },
  { id: 'plastic', label: '光泽' },
  { id: 'crisp', label: '立体' },
  { id: 'smooth', label: '柔光' },
  { id: 'flat', label: '扁平' },
];

export interface BotCallVisualSpec {
  simState: 'default' | 'working' | 'sleeping';
  face: 'eyes' | 'mouth';
  labelZh: string;
  hintZh: string;
  speed: number;
  whirl: number;
  ringTone: 'neutral' | 'accent' | 'listening' | 'speaking' | 'muted';
}

export function mapCallStateToBotVisual(callState: BotCallState): BotCallVisualSpec {
  switch (callState) {
    case 'connecting':
      return {
        simState: 'working',
        face: 'eyes',
        labelZh: '接通中',
        hintZh: '正在接通小派实时语音…',
        speed: 1.05,
        whirl: 0.35,
        ringTone: 'accent',
      };
    case 'listening':
      return {
        simState: 'default',
        face: 'eyes',
        labelZh: '倾听中',
        hintZh: '直接开口说，停顿片刻自动回应',
        speed: 1.12,
        whirl: 0,
        ringTone: 'listening',
      };
    case 'thinking':
      return {
        simState: 'working',
        face: 'eyes',
        labelZh: '思考中',
        hintZh: '小派正在认真组织回复…',
        speed: 1.32,
        whirl: 0.55,
        ringTone: 'accent',
      };
    case 'speaking':
      return {
        simState: 'default',
        face: 'mouth',
        labelZh: '说话中',
        hintZh: '轻点小派可随时插话打断',
        speed: 1.22,
        whirl: 0,
        ringTone: 'speaking',
      };
    case 'sleeping':
      return {
        simState: 'sleeping',
        face: 'eyes',
        labelZh: '已静音',
        hintZh: '小派休息中 · 点击麦克风恢复倾听',
        speed: 0.85,
        whirl: 0,
        ringTone: 'muted',
      };
    case 'waiting':
    default:
      return {
        simState: 'default',
        face: 'eyes',
        labelZh: '等待中',
        hintZh: '随时开口说话，或轻点小派开始',
        speed: 0.96,
        whirl: 0,
        ringTone: 'neutral',
      };
  }
}

/** Normalizes iOS AVAudioRecorder metering dB (-160..0) into a smooth 0..1 visual energy level. */
export function normalizeMicLevelDb(meteringDb: number | undefined | null): number {
  if (typeof meteringDb !== 'number' || !Number.isFinite(meteringDb)) return 0;
  // Normal room silence ~ -55 dB; clear speech ~ -38 to -10 dB
  const clamped = Math.max(-56, Math.min(-8, meteringDb));
  return Number(((clamped + 56) / 48).toFixed(3));
}

/** Adaptive VAD speech-onset check tolerant of normal arm's-length iPhone voice levels. */
export function isSpeechActiveDb(meteringDb: number, noiseFloorDb: number): boolean {
  const adaptiveThreshold = Math.max(-42, Math.min(-28, noiseFloorDb + 9));
  return meteringDb > adaptiveThreshold;
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export type RealtimeProviderId = 'openai-mini' | 'openai-pro' | 'qwen' | 'custom';

export type VoiceRealtimeProtocol =
  | 'openai-ga'
  | 'openai-beta'
  | 'qwen-omni-native'
  | 'qwen-text-tts';

export interface RealtimeProviderSpec {
  id: RealtimeProviderId;
  shortLabel: string;
  label: string;
  desc: string;
  defaultVoice: string;
}

export interface VoiceRealtimeProtocolSpec {
  id: VoiceRealtimeProtocol;
  label: string;
  badge: string;
  desc: string;
  defaultVoice: string;
  suggestedVoices: readonly { id: string; label: string; desc: string }[];
}

export interface CustomRealtimeTemplate {
  id: string;
  label: string;
  shortLabel: string;
  desc: string;
  protocol: VoiceRealtimeProtocol;
  wsUrl: string;
  modelId: string;
  voice: string;
  useBetaHeader: boolean;
}

export const VOICE_REALTIME_PROTOCOLS_ZH: readonly VoiceRealtimeProtocolSpec[] = [
  {
    id: 'openai-ga',
    label: 'OpenAI GA 实时协议',
    badge: '原生双工',
    desc: '24kHz PCM 原生音频直出 · 适配 OpenAI 官方及兼容代理',
    defaultVoice: 'coral',
    suggestedVoices: [
      { id: 'coral', label: 'Coral', desc: '温暖自然' },
      { id: 'marin', label: 'Marin', desc: '清脆亲和' },
      { id: 'cedar', label: 'Cedar', desc: '沉稳男声' },
      { id: 'alloy', label: 'Alloy', desc: '均衡清晰' },
    ],
  },
  {
    id: 'qwen-omni-native',
    label: '阿里云百炼 Omni 原生直出',
    badge: '原生双工',
    desc: '16kHz 收音 / 24kHz 原生音频直出 · 无需二次 TTS 跳数',
    defaultVoice: 'Cherry',
    suggestedVoices: [
      { id: 'Cherry', label: 'Cherry', desc: '亲切女声' },
      { id: 'Chelsie', label: 'Chelsie', desc: '柔和自然' },
      { id: 'Serena', label: 'Serena', desc: '知性沉稳' },
      { id: 'Ethan', label: 'Ethan', desc: '清朗男声' },
    ],
  },
  {
    id: 'openai-beta',
    label: 'OpenAI Beta / 第三方兼容网关',
    badge: '原生双工',
    desc: '附带 OpenAI-Beta: realtime=v1 请求头 · 适配中转与旧版网关',
    defaultVoice: 'alloy',
    suggestedVoices: [
      { id: 'alloy', label: 'Alloy', desc: '均衡清晰' },
      { id: 'shimmer', label: 'Shimmer', desc: '明亮轻快' },
      { id: 'verse', label: 'Verse', desc: '自然生动' },
      { id: 'coral', label: 'Coral', desc: '温暖自然' },
    ],
  },
  {
    id: 'qwen-text-tts',
    label: '通义文字实时 + 流式 TTS',
    badge: '热池 TTS',
    desc: '上游出文字 + CosyVoice 流式合成 · 适合音频慢或仅出文字网关',
    defaultVoice: 'longanqian',
    suggestedVoices: [
      { id: 'longanqian', label: '龙安倩', desc: '温暖自然' },
      { id: 'longanlingxi', label: '龙安灵汐', desc: '轻快亲和' },
      { id: 'longanlingxin', label: '龙安灵心', desc: '知性沉稳' },
      { id: 'longanlufeng', label: '龙安路风', desc: '清朗男声' },
    ],
  },
];

export const CUSTOM_REALTIME_TEMPLATES_ZH: readonly CustomRealtimeTemplate[] = [
  {
    id: 'dashscope-omni',
    label: '阿里云百炼 Omni（原生直出）',
    shortLabel: '百炼 Omni 原生',
    desc: 'qwen-omni-turbo-realtime · 原生音频全双工，延迟极低',
    protocol: 'qwen-omni-native',
    wsUrl: 'wss://dashscope.aliyuncs.com/api-ws/v1/realtime',
    modelId: 'qwen-omni-turbo-realtime',
    voice: 'Cherry',
    useBetaHeader: false,
  },
  {
    id: 'openai-ga-official',
    label: 'OpenAI 官方 / 兼容代理（GA）',
    shortLabel: 'OpenAI GA',
    desc: 'gpt-realtime-mini · 支持官方或替换自定义代理域名',
    protocol: 'openai-ga',
    wsUrl: 'wss://api.openai.com/v1/realtime',
    modelId: 'gpt-realtime-mini',
    voice: 'coral',
    useBetaHeader: false,
  },
  {
    id: 'openai-beta-proxy',
    label: 'OpenAI Beta / 第三方中转站',
    shortLabel: 'Beta 兼容网关',
    desc: 'gpt-4o-realtime-preview · 自动附带 OpenAI-Beta 握手头',
    protocol: 'openai-beta',
    wsUrl: 'wss://api.openai.com/v1/realtime',
    modelId: 'gpt-4o-realtime-preview',
    voice: 'alloy',
    useBetaHeader: true,
  },
  {
    id: 'qwen-token-plan',
    label: '通义文字实时 + 流式 TTS',
    shortLabel: '通义文字+TTS',
    desc: 'qwen-audio-3.0-realtime-plus · 配合 CosyVoice 热池流式出声',
    protocol: 'qwen-text-tts',
    wsUrl: 'wss://dashscope.aliyuncs.com/api-ws/v1/realtime',
    modelId: 'qwen-audio-3.0-realtime-plus',
    voice: 'longanqian',
    useBetaHeader: false,
  },
];

export const REALTIME_PROVIDERS_ZH: readonly RealtimeProviderSpec[] = [
  {
    id: 'openai-mini',
    shortLabel: 'OpenAI 极速',
    label: 'OpenAI 极速实时（硬件全双工）',
    desc: 'gpt-realtime-mini · 支持随时插话 · ~0.7s 首音',
    defaultVoice: 'coral',
  },
  {
    id: 'openai-pro',
    shortLabel: 'OpenAI 旗舰',
    label: 'OpenAI 旗舰实时（硬件全双工）',
    desc: 'gpt-realtime-2.1 · 极致自然情感与随时插话',
    defaultVoice: 'coral',
  },
  {
    id: 'qwen',
    shortLabel: '通义实时',
    label: '阿里云通义实时 · 热池流式',
    desc: 'qwen-audio-3.0 + CosyVoice 流式热池 · 中文音色自然、免配即用',
    defaultVoice: 'longanqian',
  },
  {
    id: 'custom',
    shortLabel: '自定义双工',
    label: '自定义实时语音双工模型',
    desc: '自填 WSS 地址、协议类型、模型 ID、音色与自带加密密钥',
    defaultVoice: 'Cherry',
  },
];

export const REALTIME_VOICES_BY_PROVIDER: Record<
  RealtimeProviderId,
  readonly { id: string; label: string; desc: string }[]
> = {
  'openai-mini': [
    { id: 'coral', label: 'Coral', desc: '温暖自然' },
    { id: 'marin', label: 'Marin', desc: '清脆亲和' },
    { id: 'cedar', label: 'Cedar', desc: '沉稳男声' },
    { id: 'alloy', label: 'Alloy', desc: '均衡清晰' },
  ],
  'openai-pro': [
    { id: 'coral', label: 'Coral', desc: '温暖自然' },
    { id: 'marin', label: 'Marin', desc: '清脆亲和' },
    { id: 'cedar', label: 'Cedar', desc: '沉稳男声' },
    { id: 'alloy', label: 'Alloy', desc: '均衡清晰' },
  ],
  qwen: [
    { id: 'longanqian', label: '龙安倩', desc: '温暖自然' },
    { id: 'longanlingxi', label: '龙安灵汐', desc: '轻快亲和' },
    { id: 'longanlingxin', label: '龙安灵心', desc: '知性沉稳' },
    { id: 'longanlufeng', label: '龙安路风', desc: '清朗男声' },
  ],
  custom: [
    { id: 'Cherry', label: 'Cherry', desc: '百炼亲切女声' },
    { id: 'Chelsie', label: 'Chelsie', desc: '百炼柔和自然' },
    { id: 'Serena', label: 'Serena', desc: '百炼知性沉稳' },
    { id: 'Ethan', label: 'Ethan', desc: '百炼清朗男声' },
    { id: 'coral', label: 'Coral', desc: 'OpenAI 温暖' },
    { id: 'alloy', label: 'Alloy', desc: 'OpenAI 均衡' },
    { id: 'longanqian', label: '龙安倩', desc: 'CosyVoice 女声' },
  ],
};

export function resolveVoiceForProvider(provider: RealtimeProviderId, voice?: string): string {
  const clean = typeof voice === 'string' ? voice.trim() : '';
  if (provider === 'custom') {
    return clean || 'Cherry';
  }
  const list = REALTIME_VOICES_BY_PROVIDER[provider] || REALTIME_VOICES_BY_PROVIDER['openai-mini'];
  if (clean && list.some((v) => v.id === clean)) return clean;
  return list[0].id;
}

export function getVoiceProtocolSpec(protocol?: VoiceRealtimeProtocol | null): VoiceRealtimeProtocolSpec {
  return (
    VOICE_REALTIME_PROTOCOLS_ZH.find((p) => p.id === protocol) || VOICE_REALTIME_PROTOCOLS_ZH[0]
  );
}

export function formatRealtimeProviderBadge(
  provider: RealtimeProviderId,
  customMeta?: { label?: string | null; modelId?: string | null } | null,
): string {
  if (provider === 'custom') {
    const tag = (customMeta?.label || customMeta?.modelId || '').trim();
    if (!tag) return '自定义双工';
    return tag.length > 16 ? `自定义 · ${tag.slice(0, 14)}…` : `自定义 · ${tag}`;
  }
  return REALTIME_PROVIDERS_ZH.find((p) => p.id === provider)?.shortLabel || '通义实时';
}

export function buildVoiceRelayWsUrl(supabaseBaseUrl: string): string {
  const clean = supabaseBaseUrl.trim().replace(/\/+$/, '');
  const wsBase = clean.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/voice-realtime`;
}
