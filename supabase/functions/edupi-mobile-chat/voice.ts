// EduPi Voice Engine — Alibaba Cloud Qwen Audio (TTS v2 + Realtime Speech-to-Speech + Fun-ASR)
// Borrowed from OpenMausBot's spoken-register rewriter & tool narration architecture.
// Uses raw RFC 6455 TLS WebSocket over Deno.connectTls with strict per-read timeouts
// and automatic RIFF WAV -> 16kHz mono PCM16 normalization for 100% iOS/Android reliability.

export interface QwenVoiceConfig {
  apiKey: string;
  ttsWsUrl: string;
  realtimeWsUrl: string;
  ttsModel: string;
  ttsVoice: string;
  realtimeModel: string;
}

export const QWEN_VOICES = [
  { id: "longanqian", realtimeId: "longanqian", ttsId: "longanqian", label: "龙安倩", desc: "温暖自然女声（推荐）" },
  { id: "longanlingxi", realtimeId: "longanlingxi", ttsId: "longanlingxi", label: "龙安灵汐", desc: "轻快亲和女声" },
  { id: "longanlingxin", realtimeId: "longanlingxin", ttsId: "longanlingxin", label: "龙安灵心", desc: "知性沉稳女声" },
  { id: "longanlufeng", realtimeId: "longanlufeng", ttsId: "longanlufeng", label: "龙安路风", desc: "清朗沉稳男声" },
] as const;

export function resolveVoicePair(requested?: string, fallbackId = "longanqian"): {
  id: string;
  realtimeId: string;
  ttsId: string;
} {
  const clean = (requested || "").trim();
  // Legacy alias support for older saved preferences (`longanhuan` / `longanhuan_v3.1` fails CosyVoice 411)
  if (clean === "longanhuan" || clean === "longanhuan_v3.1") {
    return { id: "longanlingxi", realtimeId: "longanlingxi", ttsId: "longanlingxi" };
  }
  const hit = QWEN_VOICES.find(
    (v) => v.id === clean || v.realtimeId === clean || v.ttsId === clean,
  );
  if (hit) return { id: hit.id, realtimeId: hit.realtimeId, ttsId: hit.ttsId };
  const def = QWEN_VOICES.find((v) => v.id === fallbackId) || QWEN_VOICES[0];
  return { id: def.id, realtimeId: def.realtimeId, ttsId: def.ttsId };
}

let openAiVoiceQuotaDeadUntilMs = 0;
const OPENAI_VOICE_QUOTA_COOLDOWN_MS = 15 * 60_000;

export function isOpenAiVoiceQuotaError(raw: string): boolean {
  const s = String(raw || "").toLowerCase();
  return (
    s.includes("insufficient_quota") ||
    s.includes("credit_balance") ||
    s.includes("exceeded your current quota") ||
    s.includes("billing_hard_limit")
  );
}

export function isOpenAiServerVoiceCoolingDown(): boolean {
  return Date.now() < openAiVoiceQuotaDeadUntilMs;
}

export function markOpenAiServerVoiceQuotaExhausted(): void {
  openAiVoiceQuotaDeadUntilMs = Date.now() + OPENAI_VOICE_QUOTA_COOLDOWN_MS;
}

export function resolveOpenAiVoiceKey(): string | null {
  const k = Deno.env.get("OPENAI_REALTIME_API_KEY")?.trim() || "";
  return k || null;
}

function detectCompressedAudioContainer(raw: Uint8Array): { mime: string; ext: string } | null {
  if (raw.length < 12) return null;
  // ISO-BMFF / MP4 / M4A (`....ftyp`)
  if (raw[4] === 0x66 && raw[5] === 0x74 && raw[6] === 0x79 && raw[7] === 0x70) {
    return { mime: "audio/mp4", ext: "m4a" };
  }
  // MP3 (`ID3` or MPEG frame sync `0xFF 0xE0`)
  if (
    (raw[0] === 0x49 && raw[1] === 0x44 && raw[2] === 0x33) ||
    (raw[0] === 0xff && (raw[1] & 0xe0) === 0xe0)
  ) {
    return { mime: "audio/mpeg", ext: "mp3" };
  }
  // Ogg (`OggS`)
  if (raw[0] === 0x4f && raw[1] === 0x67 && raw[2] === 0x67 && raw[3] === 0x53) {
    return { mime: "audio/ogg", ext: "ogg" };
  }
  // WebM / Matroska (`0x1A 0x45 0xDF 0xA3`)
  if (raw[0] === 0x1a && raw[1] === 0x45 && raw[2] === 0xdf && raw[3] === 0xa3) {
    return { mime: "audio/webm", ext: "webm" };
  }
  return null;
}

/**
 * Fast OpenAI transcription (`gpt-4o-mini-transcribe` with `whisper-1` fallback).
 * - Compressed containers (`.m4a`/MP4, `.mp3`, `.ogg`, `.webm`) are uploaded NATIVELY without bogus PCM decoding!
 * - Raw WAV/PCM16 input is normalized to 16kHz mono WAV with fast silence short-circuit.
 */
export async function transcribeWithOpenAiFast(
  audioBase64: string,
  apiKeyOverride?: string | null,
  options?: { timeoutMs?: number; allowServerFallback?: boolean },
): Promise<{
  transcript: string;
  model: string;
  audio_stats: { source_sample_rate: number; source_channels: number; duration_ms: number; rms: number };
} | null> {
  const allowFallback = options?.allowServerFallback !== false;
  const usingCustomKey = Boolean((apiKeyOverride || "").trim());
  if (!usingCustomKey && isOpenAiServerVoiceCoolingDown()) return null;
  const apiKey = (apiKeyOverride || "").trim() || (allowFallback ? resolveOpenAiVoiceKey() : "");
  if (!apiKey) return null;
  const rawBytes = base64ToBytes(audioBase64);
  if (rawBytes.length < 128) return { transcript: "", model: "gpt-4o-mini-transcribe", audio_stats: { source_sample_rate: 16000, source_channels: 1, duration_ms: 0, rms: 0 } };

  const compressed = detectCompressedAudioContainer(rawBytes);
  let uploadBlob: Blob;
  let uploadName: string;
  let stats = {
    source_sample_rate: 16000,
    source_channels: 1,
    duration_ms: Math.round((rawBytes.length / 3000) * 1000), // approx @24kbps
    rms: 0.05,
  };

  if (compressed) {
    uploadBlob = new Blob([rawBytes], { type: compressed.mime });
    uploadName = `speech.${compressed.ext}`;
  } else {
    const norm = normalizeWavOrPcmTo16kMono(rawBytes);
    stats = {
      source_sample_rate: norm.sourceSampleRate,
      source_channels: norm.sourceChannels,
      duration_ms: norm.durationMs,
      rms: Number(norm.rms.toFixed(4)),
    };
    if (norm.durationMs < 150 || norm.rms < 0.0025) {
      return { transcript: "", model: "gpt-4o-mini-transcribe", audio_stats: stats };
    }
    const wavBytes = wrapPcm16AsWav(norm.pcm16, 16000, 1);
    uploadBlob = new Blob([wavBytes], { type: "audio/wav" });
    uploadName = "speech.wav";
  }

  const timeoutMs = options?.timeoutMs ?? (compressed ? 28_000 : 12_000);
  const models = ["gpt-4o-mini-transcribe", "whisper-1"];
  let lastErr: Error | null = null;
  for (const model of models) {
    const form = new FormData();
    form.append("model", model);
    form.append("language", "zh");
    form.append("file", uploadBlob, uploadName);
    const resp = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      return {
        transcript: String(data.text || "").trim(),
        model,
        audio_stats: stats,
      };
    }
    const errText = await resp.text().catch(() => "");
    if (!usingCustomKey && (resp.status === 429 || isOpenAiVoiceQuotaError(errText))) {
      markOpenAiServerVoiceQuotaExhausted();
    }
    lastErr = new Error(`OpenAI ASR (${model}) HTTP ${resp.status}: ${errText.slice(0, 120)}`);
    if (resp.status === 401 || resp.status === 429) break;
  }
  throw lastErr ?? new Error("OpenAI ASR failed");
}

export function resolveCnVoiceProxyConfig(): { url: string; token: string } | null {
  const url = (Deno.env.get("CN_VOICE_PROXY_URL")?.trim() || "").replace(/\/+$/, "");
  if (!url || !/^https?:\/\//iu.test(url)) return null;
  const token = Deno.env.get("CN_VOICE_PROXY_TOKEN")?.trim() || "";
  return { url, token };
}

/**
 * Fallback compressed-audio transcription via Qwen / DashScope OpenAI-compatible chat endpoint
 * (`input_audio` with native `mp4`/`m4a` base64 — works even when OpenAI is unreachable).
 * Automatically routes through Mainland China relay (`CN_VOICE_PROXY_URL`) when configured.
 */
export async function transcribeCompressedWithQwenHttp(
  audioBase64: string,
  apiKeyOverride?: string | null,
  options?: { allowServerFallback?: boolean },
): Promise<{ transcript: string; model: string } | null> {
  const allowFallback = options?.allowServerFallback !== false;
  const customKey = (apiKeyOverride || "").trim();
  const apiKey = customKey || (allowFallback ? (Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "") : "");
  const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  const rawBytes = base64ToBytes(cleanB64);
  const compressed = detectCompressedAudioContainer(rawBytes);
  const fmt = compressed?.ext === "mp3" ? "mp3" : compressed?.ext === "m4a" ? "mp4" : "wav";
  const mime = compressed?.mime || "audio/wav";
  const model = (Deno.env.get("QWEN_AUDIO_ASR_MODEL")?.trim() || "qwen-audio-3.0-asr-flash");

  // Preferred internal WorkClaw Voice Relay ASR (ffmpeg decode + Qwen Realtime fun-asr):
  // Handles compressed iOS .m4a / .mp3 / .ogg / .webm & .wav reliably with <1ms local hop!
  const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  const relayBase = (Deno.env.get("EDUPI_VOICE_RELAY_INTERNAL_URL")?.trim() || "http://172.18.0.1:18765").replace(/\/+$/, "");
  if (svcKey && (apiKey || allowFallback)) {
    try {
      const relayResp = await fetch(`${relayBase}/voice-realtime/internal-asr`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EduPi-Service-Key": svcKey,
        },
        body: JSON.stringify({
          audio_b64: cleanB64,
          audio_format: compressed?.ext || "wav",
          ...(customKey ? { api_key_override: customKey } : {}),
          allow_server_fallback: allowFallback,
        }),
        signal: AbortSignal.timeout(22_000),
      });
      if (relayResp.ok) {
        const data = (await relayResp.json()) as { ok?: boolean; transcript?: string; model?: string };
        if (data && data.ok === true && typeof data.transcript === "string") {
          return {
            transcript: data.transcript.trim(),
            model: String(data.model || "qwen-fun-asr@relay"),
          };
        }
      }
    } catch {
      // Fall through cleanly to CN proxy / direct endpoint
    }
  }

  const baseUrl = (Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "").replace(/\/+$/, "");
  if (!apiKey || !baseUrl) return null;

  const reqPayload = {
    model,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "input_audio",
            input_audio: {
              data: `data:${mime};base64,${cleanB64}`,
              format: fmt,
            },
          },
          {
            type: "text",
            text: "请逐字准确转写这段中国中小学课堂录音的中文原话，不要总结、不要润色、不要添加多余说明；如果没有清晰语音则直接返回空字符串。",
          },
        ],
      },
    ],
    temperature: 0,
  };

  // Prefer Mainland China voice relay when configured (cuts cross-border RTT from Singapore)
  const cnProxy = resolveCnVoiceProxyConfig();
  if (cnProxy) {
    try {
      const proxyResp = await fetch(`${cnProxy.url}/v1/asr`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cnProxy.token ? { "X-EduPi-Relay-Token": cnProxy.token } : {}),
        },
        body: JSON.stringify({
          upstream_url: `${baseUrl}/chat/completions`,
          api_key: apiKey,
          payload: reqPayload,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (proxyResp.ok) {
        const data = (await proxyResp.json()) as { choices?: Array<{ message?: { content?: string } }>; transcript?: string };
        const t = String(data.transcript ?? data.choices?.[0]?.message?.content ?? "").trim();
        return { transcript: t, model: `${model}@cn-relay` };
      }
    } catch {
      // Fall through cleanly to direct Qwen endpoint
    }
  }

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(reqPayload),
    signal: AbortSignal.timeout(26_000),
  });
  if (!resp.ok) {
    throw new Error(`Qwen HTTP ASR HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return {
    transcript: String(data.choices?.[0]?.message?.content || "").trim(),
    model,
  };
}

/**
 * Fast OpenAI MP3 speech synthesis (`tts-1` ~2.0s vs Qwen token-plan ~10.9s) for Deep Tool Voice Mode.
 */
export async function synthesizeWithOpenAiFast(
  rawText: string,
  opts?: { voice?: string; skipRewrite?: boolean; apiKeyOverride?: string | null; allowServerFallback?: boolean },
): Promise<{
  audio_base64: string;
  mime: string;
  spoken_text: string;
  model: string;
  voice: string;
  bytes: number;
} | null> {
  const allowFallback = opts?.allowServerFallback !== false;
  const usingCustomKey = Boolean((opts?.apiKeyOverride || "").trim());
  if (!usingCustomKey && isOpenAiServerVoiceCoolingDown()) return null;
  const apiKey = (opts?.apiKeyOverride || "").trim() || (allowFallback ? resolveOpenAiVoiceKey() : "");
  if (!apiKey) return null;
  const spokenText = opts?.skipRewrite ? rawText.trim().slice(0, 900) : rewriteMarkdownForSpeech(rawText, 900);
  if (!spokenText) throw new Error("朗读文本为空");
  const vIn = (opts?.voice || "").trim();
  const oaiVoice =
    vIn === "longanlufeng" || vIn === "cedar"
      ? "onyx"
      : vIn === "longanlingxin" || vIn === "alloy"
        ? "alloy"
        : vIn === "marin"
          ? "nova"
          : "coral";
  const resp = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "tts-1",
      voice: oaiVoice,
      input: spokenText,
      response_format: "mp3",
      speed: 1.08,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    if (!usingCustomKey && (resp.status === 429 || isOpenAiVoiceQuotaError(errBody))) {
      markOpenAiServerVoiceQuotaExhausted();
    }
    throw new Error(`OpenAI TTS HTTP ${resp.status}`);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  if (buf.byteLength === 0) throw new Error("OpenAI TTS 返回空音频");
  return {
    audio_base64: bytesToBase64(buf),
    mime: "audio/mpeg",
    spoken_text: spokenText,
    model: "tts-1",
    voice: oaiVoice,
    bytes: buf.byteLength,
  };
}

export function resolveQwenVoiceConfig(): QwenVoiceConfig | null {
  const apiKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
  if (!apiKey) return null;
  return {
    apiKey,
    ttsWsUrl:
      Deno.env.get("QWEN_AUDIO_TTS_WS_URL")?.trim() ||
      "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
    realtimeWsUrl:
      Deno.env.get("QWEN_AUDIO_REALTIME_WS_URL")?.trim() ||
      "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/realtime",
    ttsModel: Deno.env.get("QWEN_AUDIO_TTS_MODEL")?.trim() || "qwen-audio-3.0-tts-plus",
    ttsVoice: Deno.env.get("QWEN_AUDIO_TTS_VOICE")?.trim() || "longanqian",
    realtimeModel: Deno.env.get("QWEN_AUDIO_REALTIME_MODEL")?.trim() || "qwen-audio-3.0-realtime-plus",
  };
}

/**
 * OpenMausBot-inspired spoken register rewriter:
 * Converts Markdown (thinking blocks, confirmation blocks, pipe tables, code fences, links, bullets)
 * into clean, warm spoken Chinese suitable for TTS playback.
 */
export function rewriteMarkdownForSpeech(raw: string, maxChars = 900): string {
  let s = String(raw || "");
  s = s.replace(/```(?:edupi-thinking|edupi-wslh-action|edupi-connector-action)[\s\S]*?```/gu, " ");
  s = s.replace(/```[\w-]*\n?[\s\S]*?```/gu, "，具体代码内容已整理在文字回复里，");
  s = s.replace(/(?:^|\n)\|[^\n]+\|\n\|[\s:|-]+\|(?:\n\|[^\n]+\|)*/gu, "，详细数据表格已展示在屏幕上，");
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1");
  s = s.replace(/https?:\/\/\S+/gu, "");
  s = s.replace(/^#{1,6}\s+/gmu, "");
  s = s.replace(/^\s*[-*+]\s+/gmu, "");
  s = s.replace(/^\s*>\s*/gmu, "");
  s = s.replace(/[*_`~]/gu, "");
  s = s.replace(/\n{2,}/g, "。").replace(/\n/g, "，");
  s = s.replace(/[，,]{2,}/g, "，").replace(/[。]{2,}/g, "。").replace(/\s+/g, " ").trim();
  if (s.length > maxChars) {
    const cut = s.slice(0, maxChars);
    const lastStop = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("！"), cut.lastIndexOf("？"));
    s = (lastStop > maxChars * 0.5 ? cut.slice(0, lastStop + 1) : `${cut}。`) + "完整内容已发到对话界面。";
  }
  return s || "内容已经整理好了，请在屏幕上查看。";
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    bin += String.fromCharCode(...sub);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Wraps raw signed 16-bit mono PCM bytes into a standard RIFF WAV container for native iOS playback.
 */
export function wrapPcm16AsWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) wav[off + i] = str.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return wav;
}

export interface NormalizedPcm16Result {
  pcm16: Uint8Array;
  sourceSampleRate: number;
  sourceChannels: number;
  sourceBitsPerSample: number;
  durationMs: number;
  rms: number;
}

/**
 * Parses a RIFF WAV buffer (any sample rate: 8k/16k/22.05k/24k/44.1k/48k, mono/stereo,
 * PCM16/PCM24/Float32) or raw 16kHz PCM16 bytes, and resamples/downmixes into exact
 * 16kHz mono signed 16-bit little-endian PCM for Qwen Audio Realtime & Fun-ASR.
 */
export function normalizeWavOrPcmTo16kMono(input: Uint8Array): NormalizedPcm16Result {
  const TARGET_RATE = 16000;
  let audioFormat = 1; // 1 = PCM, 3 = IEEE float
  let channels = 1;
  let sampleRate = TARGET_RATE;
  let bitsPerSample = 16;
  let dataSlice = input;

  const isRiffWave =
    input.length > 44 &&
    input[0] === 0x52 && input[1] === 0x49 && input[2] === 0x46 && input[3] === 0x46 &&
    input[8] === 0x57 && input[9] === 0x41 && input[10] === 0x56 && input[11] === 0x45;

  if (isRiffWave) {
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    let offset = 12;
    let foundData = false;
    while (offset + 8 <= input.length) {
      const id = String.fromCharCode(
        input[offset],
        input[offset + 1],
        input[offset + 2],
        input[offset + 3],
      );
      const size = view.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      const chunkEnd = Math.min(input.length, chunkStart + size);
      if (id === "fmt " && chunkStart + 16 <= input.length) {
        audioFormat = view.getUint16(chunkStart, true);
        channels = Math.max(1, view.getUint16(chunkStart + 2, true));
        sampleRate = Math.max(8000, view.getUint32(chunkStart + 4, true));
        bitsPerSample = Math.max(8, view.getUint16(chunkStart + 14, true));
      } else if (id === "data") {
        // Some iOS AVAudioRecorder streams leave size=0xffffffff until finalized; clamp safely.
        const effectiveEnd = size === 0xffffffff || size === 0 ? input.length : chunkEnd;
        dataSlice = input.subarray(chunkStart, effectiveEnd);
        foundData = true;
        break;
      }
      if (size === 0 && offset + 8 >= input.length) break;
      offset = chunkStart + size + (size % 2);
    }
    if (!foundData) {
      dataSlice = input.subarray(44);
    }
  }

  // Fast path: already 16kHz mono PCM16!
  if (audioFormat === 1 && channels === 1 && sampleRate === TARGET_RATE && bitsPerSample === 16) {
    const alignedLen = dataSlice.length - (dataSlice.length % 2);
    const pcm16 = alignedLen === dataSlice.length ? dataSlice : dataSlice.subarray(0, alignedLen);
    const dv = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    const totalSamples = Math.floor(pcm16.byteLength / 2);
    let sumSq = 0;
    const step = Math.max(1, Math.floor(totalSamples / 4000));
    let count = 0;
    for (let i = 0; i < totalSamples; i += step) {
      const v = dv.getInt16(i * 2, true) / 32768;
      sumSq += v * v;
      count += 1;
    }
    return {
      pcm16,
      sourceSampleRate: sampleRate,
      sourceChannels: channels,
      sourceBitsPerSample: bitsPerSample,
      durationMs: Math.round((totalSamples / TARGET_RATE) * 1000),
      rms: count > 0 ? Math.sqrt(sumSq / count) : 0,
    };
  }

  // General path: decode to mono float32 [-1, 1] and linearly resample to 16kHz PCM16
  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const frameSize = bytesPerSample * channels;
  const frameCount = Math.floor(dataSlice.length / frameSize);
  const dv = new DataView(dataSlice.buffer, dataSlice.byteOffset, dataSlice.byteLength);
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i += 1) {
    let acc = 0;
    const frameBase = i * frameSize;
    for (let ch = 0; ch < channels; ch += 1) {
      const pos = frameBase + ch * bytesPerSample;
      if (audioFormat === 3 && bitsPerSample === 32) {
        acc += dv.getFloat32(pos, true);
      } else if (bitsPerSample === 16) {
        acc += dv.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 24) {
        let val = dataSlice[pos] | (dataSlice[pos + 1] << 8) | (dataSlice[pos + 2] << 16);
        if (val & 0x800000) val |= 0xff000000;
        acc += val / 8388608;
      } else if (bitsPerSample === 32) {
        acc += dv.getInt32(pos, true) / 2147483648;
      } else {
        acc += (dataSlice[pos] - 128) / 128;
      }
    }
    mono[i] = acc / channels;
  }

  const outLen = Math.max(0, Math.round((frameCount * TARGET_RATE) / sampleRate));
  const outBytes = new Uint8Array(outLen * 2);
  const outDv = new DataView(outBytes.buffer);
  const ratio = sampleRate / TARGET_RATE;
  let sumSq = 0;

  for (let i = 0; i < outLen; i += 1) {
    const srcIdx = i * ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(frameCount - 1, i0 + 1);
    const frac = srcIdx - i0;
    const s = frameCount > 0 ? mono[i0] * (1 - frac) + mono[i1] * frac : 0;
    const clamped = Math.max(-1, Math.min(1, s));
    sumSq += clamped * clamped;
    outDv.setInt16(i * 2, Math.round(clamped * 32767), true);
  }

  return {
    pcm16: outBytes,
    sourceSampleRate: sampleRate,
    sourceChannels: channels,
    sourceBitsPerSample: bitsPerSample,
    durationMs: Math.round((outLen / TARGET_RATE) * 1000),
    rms: outLen > 0 ? Math.sqrt(sumSq / outLen) : 0,
  };
}

/** Backwards-compatible alias returning normalized 16kHz mono PCM16 bytes. */
export function extractPcm16FromWavOrRaw(input: Uint8Array): Uint8Array {
  return normalizeWavOrPcmTo16kMono(input).pcm16;
}

class WsReadTimeoutError extends Error {
  constructor(ms: number) {
    super(`WebSocket read timeout (${ms}ms)`);
    this.name = "WsReadTimeoutError";
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  const safeMs = Math.max(50, ms);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          try {
            onTimeout?.();
          } catch {
            // ignore
          }
          reject(new WsReadTimeoutError(safeMs));
        }, safeMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

interface RawWsConn {
  sendJson: (obj: unknown) => Promise<void>;
  recvFrame: (timeoutMs?: number) => Promise<{ opcode: number; payload: Uint8Array } | null>;
  close: () => void;
}

async function openAuthedTlsWebSocket(
  urlStr: string,
  apiKey: string,
  connectTimeoutMs = 10_000,
): Promise<RawWsConn> {
  const url = new URL(urlStr);
  const port = url.port ? Number(url.port) : 443;
  const conn = await withTimeout(
    Deno.connectTls({ hostname: url.hostname, port }),
    connectTimeoutMs,
  );
  let closed = false;
  const safeClose = () => {
    if (closed) return;
    closed = true;
    try {
      conn.close();
    } catch {
      // ignore
    }
  };

  const keyBytes = new Uint8Array(16);
  crypto.getRandomValues(keyBytes);
  const wsKey = bytesToBase64(keyBytes);
  const pathWithQuery = `${url.pathname}${url.search}`;

  const handshake = [
    `GET ${pathWithQuery} HTTP/1.1`,
    `Host: ${url.hostname}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Key: ${wsKey}`,
    "Sec-WebSocket-Version: 13",
    `Authorization: Bearer ${apiKey}`,
    "",
    "",
  ].join("\r\n");

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  let buf = new Uint8Array(0);
  const readMore = async (deadlineMs: number): Promise<boolean> => {
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) throw new WsReadTimeoutError(0);
    const tmp = new Uint8Array(16_384);
    const n = await withTimeout(conn.read(tmp), remaining);
    if (n === null || n === 0) return false;
    const merged = new Uint8Array(buf.length + n);
    merged.set(buf, 0);
    merged.set(tmp.subarray(0, n), buf.length);
    buf = merged;
    return true;
  };

  try {
    await withTimeout(writeAll(conn, enc.encode(handshake)), connectTimeoutMs, safeClose);

    // Read HTTP 101 headers with hard deadline
    const hsDeadline = Date.now() + connectTimeoutMs;
    let headerEnd = -1;
    while (headerEnd < 0) {
      const ok = await readMore(hsDeadline);
      if (!ok) {
        safeClose();
        throw new Error("语音通道握手被服务器中断");
      }
      for (let i = 0; i <= buf.length - 4; i += 1) {
        if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) {
          headerEnd = i;
          break;
        }
      }
    }

    const headerText = dec.decode(buf.subarray(0, headerEnd));
    const statusLine = headerText.split("\r\n")[0] || "";
    if (!statusLine.includes("101")) {
      safeClose();
      throw new Error(`语音通道握手失败: ${statusLine}`);
    }
    buf = buf.subarray(headerEnd + 4);
  } catch (err) {
    safeClose();
    throw err;
  }

  const readExact = async (n: number, deadlineMs: number): Promise<Uint8Array | null> => {
    while (buf.length < n) {
      const ok = await readMore(deadlineMs);
      if (!ok) return null;
    }
    const out = buf.subarray(0, n);
    buf = buf.subarray(n);
    return out;
  };

  const sendFrame = async (opcode: number, data: Uint8Array) => {
    const mask = new Uint8Array(4);
    crypto.getRandomValues(mask);
    const len = data.length;
    let headerLen = 2 + 4;
    if (len >= 126 && len < 65536) headerLen += 2;
    else if (len >= 65536) headerLen += 8;

    const frame = new Uint8Array(headerLen + len);
    frame[0] = 0x80 | (opcode & 0x0f);
    let offset = 2;
    if (len < 126) {
      frame[1] = 0x80 | len;
    } else if (len < 65536) {
      frame[1] = 0x80 | 126;
      frame[2] = (len >> 8) & 0xff;
      frame[3] = len & 0xff;
      offset = 4;
    } else {
      frame[1] = 0x80 | 127;
      const dv = new DataView(frame.buffer, 2, 8);
      dv.setBigUint64(0, BigInt(len), false);
      offset = 10;
    }
    frame.set(mask, offset);
    offset += 4;
    for (let i = 0; i < len; i += 1) {
      frame[offset + i] = data[i] ^ mask[i % 4];
    }
    await withTimeout(writeAll(conn, frame), 8_000, safeClose);
  };

  const recvFrame = async (timeoutMs = 12_000): Promise<{ opcode: number; payload: Uint8Array } | null> => {
    const deadlineMs = Date.now() + timeoutMs;
    let assembledOp = 0;
    const fragments: Uint8Array[] = [];
    while (true) {
      const head = await readExact(2, deadlineMs);
      if (!head) return null;
      const fin = (head[0] & 0x80) !== 0;
      const opcode = head[0] & 0x0f;
      const masked = (head[1] & 0x80) !== 0;
      let len = head[1] & 0x7f;
      if (len === 126) {
        const ext = await readExact(2, deadlineMs);
        if (!ext) return null;
        len = (ext[0] << 8) | ext[1];
      } else if (len === 127) {
        const ext = await readExact(8, deadlineMs);
        if (!ext) return null;
        const dv = new DataView(ext.buffer, ext.byteOffset, 8);
        len = Number(dv.getBigUint64(0, false));
      }
      let maskKey: Uint8Array | null = null;
      if (masked) {
        maskKey = await readExact(4, deadlineMs);
        if (!maskKey) return null;
      }
      const rawPayload = len > 0 ? await readExact(len, deadlineMs) : new Uint8Array(0);
      if (!rawPayload) return null;
      const payload = new Uint8Array(rawPayload);
      if (maskKey) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= maskKey[i % 4];
      }
      if (opcode === 9) {
        await sendFrame(10, payload);
        continue;
      }
      if (opcode === 10) continue;
      if (opcode === 8) return { opcode: 8, payload };

      if (opcode !== 0) assembledOp = opcode;
      fragments.push(payload);
      if (fin) {
        if (fragments.length === 1) return { opcode: assembledOp, payload: fragments[0] };
        const total = fragments.reduce((s, f) => s + f.length, 0);
        const out = new Uint8Array(total);
        let p = 0;
        for (const f of fragments) {
          out.set(f, p);
          p += f.length;
        }
        return { opcode: assembledOp, payload: out };
      }
    }
  };

  return {
    sendJson: async (obj: unknown) => {
      await sendFrame(1, enc.encode(JSON.stringify(obj)));
    },
    recvFrame,
    close: safeClose,
  };
}

async function writeAll(conn: Deno.Conn, data: Uint8Array): Promise<void> {
  let written = 0;
  while (written < data.length) {
    const n = await conn.write(data.subarray(written));
    if (n <= 0) throw new Error("Socket write interrupted");
    written += n;
  }
}

/**
 * Synthesizes natural Chinese MP3 audio via Alibaba Cloud Qwen TTS v2 WebSocket (`qwen-audio-3.0-tts-plus`).
 */
export async function synthesizeQwenTtsMp3(
  cfg: QwenVoiceConfig,
  rawText: string,
  opts?: { voice?: string; skipRewrite?: boolean; rate?: number },
): Promise<{ audio_base64: string; mime: string; spoken_text: string; model: string; voice: string; bytes: number }> {
  const spoken = opts?.skipRewrite ? rawText.trim().slice(0, 900) : rewriteMarkdownForSpeech(rawText);
  const voicePair = resolveVoicePair(opts?.voice, cfg.ttsVoice);
  const effectiveRate = opts?.rate && opts.rate >= 0.7 && opts.rate <= 1.5 ? opts.rate : 1.04;

  // Fast Mainland China node relay (e.g. Alibaba FC in Guangzhou/Shanghai/Hangzhou) — drops RTT from ~10s to ~1.5s!
  const cnProxy = resolveCnVoiceProxyConfig();
  if (cnProxy) {
    try {
      const resp = await fetch(`${cnProxy.url}/v1/tts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cnProxy.token ? { "X-EduPi-Relay-Token": cnProxy.token } : {}),
        },
        body: JSON.stringify({
          text: spoken,
          voice: voicePair.ttsId,
          model: cfg.ttsModel,
          rate: effectiveRate,
          ws_url: cfg.ttsWsUrl,
          api_key: cfg.apiKey,
        }),
        signal: AbortSignal.timeout(14_000),
      });
      if (resp.ok) {
        const buf = new Uint8Array(await resp.arrayBuffer());
        if (buf.byteLength > 256) {
          return {
            audio_base64: bytesToBase64(buf),
            mime: "audio/mpeg",
            spoken_text: spoken,
            model: `${cfg.ttsModel}@cn-relay`,
            voice: voicePair.ttsId,
            bytes: buf.byteLength,
          };
        }
      }
    } catch {
      // Automatically fall back to direct Alibaba Cloud WS if Mainland relay is momentarily unavailable
    }
  }

  const ws = await openAuthedTlsWebSocket(cfg.ttsWsUrl, cfg.apiKey, 10_000);
  const dec = new TextDecoder();
  const taskId = `edupi-tts-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const chunks: Uint8Array[] = [];

  try {
    await ws.sendJson({
      header: { action: "run-task", task_id: taskId, streaming: "duplex" },
      payload: {
        task_group: "audio",
        task: "tts",
        function: "SpeechSynthesizer",
        model: cfg.ttsModel,
        parameters: {
          text_type: "PlainText",
          voice: voicePair.ttsId,
          format: "mp3",
          sample_rate: 22050,
          volume: 60,
          rate: opts?.rate && opts.rate >= 0.7 && opts.rate <= 1.5 ? opts.rate : 1.04,
          pitch: 1.0,
        },
        input: {},
      },
    });

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      let frame: { opcode: number; payload: Uint8Array } | null = null;
      try {
        frame = await ws.recvFrame(Math.min(10_000, remaining));
      } catch (err) {
        if (err instanceof WsReadTimeoutError) break;
        throw err;
      }
      if (!frame || frame.opcode === 8) break;
      if (frame.opcode === 2) {
        chunks.push(frame.payload);
      } else if (frame.opcode === 1) {
        const msg = JSON.parse(dec.decode(frame.payload)) as {
          header?: { event?: string; error_message?: string };
        };
        const ev = msg.header?.event;
        if (ev === "task-started") {
          await ws.sendJson({
            header: { action: "continue-task", task_id: taskId, streaming: "duplex" },
            payload: { input: { text: spoken } },
          });
          await ws.sendJson({
            header: { action: "finish-task", task_id: taskId, streaming: "duplex" },
            payload: { input: {} },
          });
        } else if (ev === "task-finished") {
          break;
        } else if (ev === "task-failed") {
          throw new Error(msg.header?.error_message || "Qwen TTS 合成失败");
        }
      }
    }
  } finally {
    ws.close();
  }

  const total = chunks.reduce((s, c) => s + c.length, 0);
  if (total === 0) throw new Error("Qwen TTS 暂未返回音频，请稍后重试");
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return {
    audio_base64: bytesToBase64(merged),
    mime: "audio/mpeg",
    spoken_text: spoken,
    model: cfg.ttsModel,
    voice: voicePair.id,
    bytes: total,
  };
}

/**
 * Runs a turn on Alibaba Cloud Qwen Audio Realtime (`qwen-audio-3.0-realtime-plus`):
 * - Properly waits for `session.updated` and `input_audio_buffer.committed` to prevent protocol races.
 * - Normalizes any iOS/Android WAV (44.1k/48k/stereo/PCM) to exact 16kHz mono PCM16.
 * - `mode: "asr_only"`: captures BOTH `fun-asr` AND model transcription so transcript is never lost if `response.done` arrives early!
 * - `mode: "speech_to_speech"`: ultra-natural full-duplex spoken turn returning transcript + reply text + 24kHz WAV audio!
 */
export async function runQwenRealtimeAudio(
  cfg: QwenVoiceConfig,
  params: {
    mode: "asr_only" | "speech_to_speech";
    audioBase64?: string | null;
    textInput?: string | null;
    voice?: string;
    instructions?: string;
    history?: Array<{ role: "user" | "assistant"; text: string }>;
  },
): Promise<{
  user_transcript: string;
  assistant_text: string;
  audio_base64: string | null;
  mime: string | null;
  model: string;
  voice: string;
  audio_stats?: {
    source_sample_rate: number;
    source_channels: number;
    duration_ms: number;
    rms: number;
  };
}> {
  const voicePair = resolveVoicePair(params.voice, cfg.ttsVoice);
  let normalizedAudio: NormalizedPcm16Result | null = null;

  if (params.audioBase64) {
    const rawBytes = base64ToBytes(params.audioBase64);
    if (detectCompressedAudioContainer(rawBytes)) {
      throw new Error("压缩音频未能完成转码，请稍后重试");
    }
    normalizedAudio = normalizeWavOrPcmTo16kMono(rawBytes);
    // Short-circuit dead silence or tiny <150ms clips in <50ms instead of stalling upstream ASR/Realtime
    if (normalizedAudio.durationMs < 150 || normalizedAudio.rms < 0.0025) {
      return {
        user_transcript: "",
        assistant_text: "",
        audio_base64: null,
        mime: null,
        model: cfg.realtimeModel,
        voice: voicePair.id,
        audio_stats: {
          source_sample_rate: normalizedAudio.sourceSampleRate,
          source_channels: normalizedAudio.sourceChannels,
          duration_ms: normalizedAudio.durationMs,
          rms: Number(normalizedAudio.rms.toFixed(4)),
        },
      };
    }
  } else if (!params.textInput?.trim()) {
    throw new Error("缺少语音或文字输入");
  }

  const wsUrl = `${cfg.realtimeWsUrl}?model=${encodeURIComponent(cfg.realtimeModel)}`;
  const ws = await openAuthedTlsWebSocket(wsUrl, cfg.apiKey, 9_000);
  const dec = new TextDecoder();

  let funAsrTranscript = "";
  const replyTextParts: string[] = [];
  const audioPcmChunks: Uint8Array[] = [];

  try {
    const deadline = Date.now() + 24_000;
    const nextEvent = async (capMs = 8_000): Promise<Record<string, unknown> | null> => {
      const rem = Math.min(capMs, deadline - Date.now());
      if (rem <= 50) return null;
      try {
        const frame = await ws.recvFrame(rem);
        if (!frame || frame.opcode === 8) return null;
        if (frame.opcode !== 1) return { type: "__non_text__" };
        return JSON.parse(dec.decode(frame.payload)) as Record<string, unknown>;
      } catch (err) {
        if (err instanceof WsReadTimeoutError) return null;
        throw err;
      }
    };

    // 1. Wait for session.created
    const created = await nextEvent(7_000);
    if (!created) throw new Error("Qwen 实时语音连接初始化超时，请重试");

    // 2. Send session.update and WAIT for session.updated before streaming audio!
    await ws.sendJson({
      type: "session.update",
      session: {
        modalities: params.mode === "asr_only" ? ["text"] : ["text", "audio"],
        instructions:
          params.mode === "asr_only"
            ? "你是精准语音转写器。请逐字转写老师刚才说的话，只输出用户原话本身，不要回答、不要解释、不要加前缀。如果音频里没有人声，只输出空内容。"
            : params.instructions ||
              "你是老师身边的随身语音搭档小派。像熟同事打电话一样直接说人话，先给结论，单轮严格控制在 15–45 字内，不寒暄、不念符号、不说系统术语。",
        voice: voicePair.realtimeId,
        input_audio_format: "pcm16",
        output_audio_format: "pcm16",
        turn_detection: null,
        input_audio_transcription: { model: "fun-asr" },
      },
    });

    while (Date.now() < deadline) {
      const ev = await nextEvent(7_000);
      if (!ev) throw new Error("Qwen 语音会话配置超时");
      const t = String(ev.type || "");
      if (t === "session.updated") break;
      if (t === "error") {
        const errObj = ev.error as { message?: string } | undefined;
        throw new Error(errObj?.message || "Qwen 语音参数配置失败");
      }
    }

    // 3. Inject compact recent history for multi-turn continuity in Realtime mode
    if (params.mode === "speech_to_speech" && Array.isArray(params.history)) {
      for (const h of params.history.slice(-6)) {
        if (!h.text?.trim()) continue;
        await ws.sendJson({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: h.role === "assistant" ? "assistant" : "user",
            content: [
              {
                type: h.role === "assistant" ? "text" : "input_text",
                text: h.text.trim().slice(0, 500),
              },
            ],
          },
        });
      }
    }

    // 4. Stream normalized 16kHz PCM16 or send text input
    if (normalizedAudio) {
      const pcm = normalizedAudio.pcm16;
      const CHUNK = 16_000; // 0.5s chunks for smooth upstream ingestion
      for (let off = 0; off < pcm.length; off += CHUNK) {
        await ws.sendJson({
          type: "input_audio_buffer.append",
          audio: bytesToBase64(pcm.subarray(off, Math.min(off + CHUNK, pcm.length))),
        });
      }
      await ws.sendJson({ type: "input_audio_buffer.commit" });

      // Wait for input_audio_buffer.committed before response.create!
      while (Date.now() < deadline) {
        const ev = await nextEvent(8_000);
        if (!ev) throw new Error("Qwen 语音上传确认超时");
        const t = String(ev.type || "");
        if (t === "conversation.item.input_audio_transcription.completed") {
          funAsrTranscript = String(ev.transcript || "").trim();
        } else if (t === "input_audio_buffer.committed") {
          break;
        } else if (t === "error") {
          const errObj = ev.error as { message?: string } | undefined;
          throw new Error(errObj?.message || "语音缓冲提交失败");
        }
      }

      await ws.sendJson({
        type: "response.create",
        response: { modalities: params.mode === "asr_only" ? ["text"] : ["text", "audio"] },
      });
    } else if (params.textInput?.trim()) {
      funAsrTranscript = params.textInput.trim();
      await ws.sendJson({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: funAsrTranscript.slice(0, 1000) }],
        },
      });
      await ws.sendJson({ type: "response.create", response: { modalities: ["text", "audio"] } });
    }

    // 5. Collect ASR transcript + reply text + 24kHz PCM16 audio
    let responseDone = false;
    while (Date.now() < deadline) {
      const waitCap = responseDone ? 900 : Math.min(12_000, deadline - Date.now());
      const ev = await nextEvent(waitCap);
      if (!ev) break;
      const t = String(ev.type || "");
      if (t === "conversation.item.input_audio_transcription.completed") {
        funAsrTranscript = String(ev.transcript || "").trim();
        if (params.mode === "asr_only" && funAsrTranscript) break;
        if (responseDone) break;
      } else if (t === "response.audio.delta" && typeof ev.delta === "string") {
        audioPcmChunks.push(base64ToBytes(ev.delta));
      } else if (
        (t === "response.audio_transcript.delta" || t === "response.text.delta") &&
        typeof ev.delta === "string"
      ) {
        replyTextParts.push(ev.delta);
      } else if (t === "response.done") {
        responseDone = true;
        // If we already got ASR (or it was a text-input turn), finish immediately!
        // Otherwise wait up to 900ms briefly for async fun-asr completion event.
        if (funAsrTranscript || !normalizedAudio) break;
      } else if (t === "error") {
        const errObj = ev.error as { message?: string } | undefined;
        throw new Error(errObj?.message || "Qwen 实时语音响应失败");
      }
    }
  } finally {
    ws.close();
  }

  let audioBase64: string | null = null;
  let mime: string | null = null;
  if (audioPcmChunks.length > 0) {
    const total = audioPcmChunks.reduce((s, c) => s + c.length, 0);
    const pcm = new Uint8Array(total);
    let pos = 0;
    for (const c of audioPcmChunks) {
      pcm.set(c, pos);
      pos += c.length;
    }
    const wav = wrapPcm16AsWav(pcm, 24000, 1);
    audioBase64 = bytesToBase64(wav);
    mime = "audio/wav";
  }

  const rawModelText = replyTextParts.join("").trim();
  const resolvedTranscript =
    params.mode === "asr_only"
      ? (funAsrTranscript || rawModelText.replace(/^[「“"']|[」”"']$/g, "").trim())
      : funAsrTranscript;

  // Safety-net: if Realtime emitted spoken text without audio (e.g. transient upstream voice glitch),
  // synthesize via Qwen TTS so the teacher ALWAYS hears a crisp spoken reply.
  if (params.mode === "speech_to_speech" && !audioBase64 && rawModelText.length > 0) {
    try {
      const ttsFallback = await synthesizeQwenTtsMp3(cfg, rawModelText, {
        voice: voicePair.ttsId,
        skipRewrite: true,
      });
      audioBase64 = ttsFallback.audio_base64;
      mime = ttsFallback.mime;
    } catch {
      // keep text-only reply if fallback also fails
    }
  }

  return {
    user_transcript: resolvedTranscript,
    assistant_text: params.mode === "asr_only" ? "" : rawModelText,
    audio_base64: audioBase64,
    mime,
    model: cfg.realtimeModel,
    voice: voicePair.id,
    ...(normalizedAudio
      ? {
          audio_stats: {
            source_sample_rate: normalizedAudio.sourceSampleRate,
            source_channels: normalizedAudio.sourceChannels,
            duration_ms: normalizedAudio.durationMs,
            rms: Number(normalizedAudio.rms.toFixed(4)),
          },
        }
      : {}),
  };
}
