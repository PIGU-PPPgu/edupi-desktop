// EduPi Voice Engine — Alibaba Cloud Qwen Audio (TTS v2 + Realtime Speech-to-Speech + Fun-ASR)
// Borrowed from OpenMausBot's spoken-register rewriter & tool narration architecture.
// Uses raw RFC 6455 TLS WebSocket over Deno.connectTls so Authorization headers work 100% reliably in Deno Edge Runtime.

export interface QwenVoiceConfig {
  apiKey: string;
  ttsWsUrl: string;
  realtimeWsUrl: string;
  ttsModel: string;
  ttsVoice: string;
  realtimeModel: string;
}

export const QWEN_VOICES = [
  { id: "longanqian", label: "龙安倩", desc: "温暖自然女声（推荐）" },
  { id: "longanhuan", label: "龙安欢", desc: "轻快亲和女声" },
  { id: "longanlingxin", label: "龙安灵心", desc: "知性沉稳女声" },
] as const;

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
  // Strip EduPi structured fenced blocks (thinking / confirmation action proposals)
  s = s.replace(/```(?:edupi-thinking|edupi-wslh-action|edupi-connector-action)[\s\S]*?```/gu, " ");
  // Summarize generic fenced code blocks instead of reading syntax aloud
  s = s.replace(/```[\w-]*\n?[\s\S]*?```/gu, "，具体代码内容已整理在文字回复里，");
  // Collapse markdown pipe tables into a short spoken hint
  s = s.replace(/(?:^|\n)\|[^\n]+\|\n\|[\s:|-]+\|(?:\n\|[^\n]+\|)*/gu, "，详细数据表格已展示在屏幕上，");
  // Convert markdown links [label](url) -> label
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1");
  // Drop raw URLs
  s = s.replace(/https?:\/\/\S+/gu, "");
  // Strip heading markers, bold/italic/strike/inline code/blockquotes
  s = s.replace(/^#{1,6}\s+/gmu, "");
  s = s.replace(/^\s*[-*+]\s+/gmu, "");
  s = s.replace(/^\s*>\s*/gmu, "");
  s = s.replace(/[*_`~]/gu, "");
  // Normalize whitespace and punctuation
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

/**
 * Strips RIFF WAV header if present to recover raw PCM16 payload for Qwen Realtime API.
 */
export function extractPcm16FromWavOrRaw(input: Uint8Array): Uint8Array {
  if (
    input.length > 44 &&
    input[0] === 0x52 && input[1] === 0x49 && input[2] === 0x46 && input[3] === 0x46 && // RIFF
    input[8] === 0x57 && input[9] === 0x41 && input[10] === 0x56 && input[11] === 0x45 // WAVE
  ) {
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    let offset = 12;
    while (offset + 8 <= input.length) {
      const id = String.fromCharCode(input[offset], input[offset + 1], input[offset + 2], input[offset + 3]);
      const size = view.getUint32(offset + 4, true);
      if (id === "data") {
        return input.subarray(offset + 8, Math.min(input.length, offset + 8 + size));
      }
      offset += 8 + size + (size % 2);
    }
    return input.subarray(44);
  }
  return input;
}

interface RawWsConn {
  sendJson: (obj: unknown) => Promise<void>;
  recvFrame: () => Promise<{ opcode: number; payload: Uint8Array } | null>;
  close: () => void;
}

async function openAuthedTlsWebSocket(urlStr: string, apiKey: string): Promise<RawWsConn> {
  const url = new URL(urlStr);
  const port = url.port ? Number(url.port) : 443;
  const conn = await Deno.connectTls({ hostname: url.hostname, port });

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
  await writeAll(conn, enc.encode(handshake));

  let buf = new Uint8Array(0);
  const readMore = async (): Promise<boolean> => {
    const tmp = new Uint8Array(16_384);
    const n = await conn.read(tmp);
    if (n === null || n === 0) return false;
    const merged = new Uint8Array(buf.length + n);
    merged.set(buf, 0);
    merged.set(tmp.subarray(0, n), buf.length);
    buf = merged;
    return true;
  };

  // Read HTTP 101 headers
  let headerEnd = -1;
  while (headerEnd < 0) {
    const ok = await readMore();
    if (!ok) {
      conn.close();
      throw new Error("WebSocket handshake closed prematurely");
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
    conn.close();
    throw new Error(`WebSocket handshake failed: ${statusLine}`);
  }
  buf = buf.subarray(headerEnd + 4);

  const readExact = async (n: number): Promise<Uint8Array | null> => {
    while (buf.length < n) {
      const ok = await readMore();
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
    await writeAll(conn, frame);
  };

  const recvFrame = async (): Promise<{ opcode: number; payload: Uint8Array } | null> => {
    let assembledOp = 0;
    const fragments: Uint8Array[] = [];
    while (true) {
      const head = await readExact(2);
      if (!head) return null;
      const fin = (head[0] & 0x80) !== 0;
      const opcode = head[0] & 0x0f;
      const masked = (head[1] & 0x80) !== 0;
      let len = head[1] & 0x7f;
      if (len === 126) {
        const ext = await readExact(2);
        if (!ext) return null;
        len = (ext[0] << 8) | ext[1];
      } else if (len === 127) {
        const ext = await readExact(8);
        if (!ext) return null;
        const dv = new DataView(ext.buffer, ext.byteOffset, 8);
        len = Number(dv.getBigUint64(0, false));
      }
      let maskKey: Uint8Array | null = null;
      if (masked) {
        maskKey = await readExact(4);
        if (!maskKey) return null;
      }
      const rawPayload = len > 0 ? await readExact(len) : new Uint8Array(0);
      if (!rawPayload) return null;
      const payload = new Uint8Array(rawPayload);
      if (maskKey) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= maskKey[i % 4];
      }
      if (opcode === 9) {
        // Ping -> reply Pong
        await sendFrame(10, payload);
        continue;
      }
      if (opcode === 10) continue; // Pong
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
    close: () => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    },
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
  const allowedVoices = new Set<string>(QWEN_VOICES.map((v) => v.id));
  const voice = opts?.voice && allowedVoices.has(opts.voice) ? opts.voice : cfg.ttsVoice;
  const ws = await openAuthedTlsWebSocket(cfg.ttsWsUrl, cfg.apiKey);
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
          voice,
          format: "mp3",
          sample_rate: 22050,
          volume: 55,
          rate: opts?.rate && opts.rate >= 0.7 && opts.rate <= 1.5 ? opts.rate : 1.04,
          pitch: 1.0,
        },
        input: {},
      },
    });

    const deadline = Date.now() + 24_000;
    while (Date.now() < deadline) {
      const frame = await ws.recvFrame();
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
  if (total === 0) throw new Error("Qwen TTS 未返回音频数据");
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
    voice,
    bytes: total,
  };
}

/**
 * Runs a turn on Alibaba Cloud Qwen Audio Realtime (`qwen-audio-3.0-realtime-plus`):
 * - Supports `mode: "asr_only"` (transcribes teacher's WAV/PCM16 voice via `fun-asr` cleanly in ~1s)
 * - Supports `mode: "speech_to_speech"` (Full-duplex ultra-low-latency spoken turn returning transcript + reply text + WAV audio!)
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
}> {
  const allowedVoices = new Set<string>(QWEN_VOICES.map((v) => v.id));
  const voice = params.voice && allowedVoices.has(params.voice) ? params.voice : cfg.ttsVoice;
  const wsUrl = `${cfg.realtimeWsUrl}?model=${encodeURIComponent(cfg.realtimeModel)}`;
  const ws = await openAuthedTlsWebSocket(wsUrl, cfg.apiKey);
  const dec = new TextDecoder();

  let userTranscript = "";
  const replyTextParts: string[] = [];
  const audioPcmChunks: Uint8Array[] = [];

  try {
    // Wait for session.created
    const first = await ws.recvFrame();
    if (!first) throw new Error("Qwen Realtime 连接已关闭");

    await ws.sendJson({
      type: "session.update",
      session: {
        modalities: params.mode === "asr_only" ? ["text"] : ["text", "audio"],
        instructions:
          params.mode === "asr_only"
            ? "只做语音识别，回复单个字：好。"
            : params.instructions ||
              "你是 EduPi 教师随身语音助手小派。请用自然、温暖、简洁的中文口语回复老师，单轮控制在 35-90 字以内，不要输出 Markdown 符号或表格，像贴心搭档打电话一样自然沟通。",
        voice,
        input_audio_format: "pcm16",
        output_audio_format: "pcm16",
        turn_detection: null,
        input_audio_transcription: { model: "fun-asr" },
      },
    });

    // Inject compact recent history for multi-turn continuity in Realtime mode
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
                text: h.text.trim().slice(0, 600),
              },
            ],
          },
        });
      }
    }

    if (params.audioBase64) {
      const rawBytes = base64ToBytes(params.audioBase64);
      const pcm = extractPcm16FromWavOrRaw(rawBytes);
      // Stream PCM16 in 32KB chunks
      const CHUNK = 32_000;
      for (let off = 0; off < pcm.length; off += CHUNK) {
        await ws.sendJson({
          type: "input_audio_buffer.append",
          audio: bytesToBase64(pcm.subarray(off, Math.min(off + CHUNK, pcm.length))),
        });
      }
      await ws.sendJson({ type: "input_audio_buffer.commit" });
      if (params.mode === "speech_to_speech") {
        await ws.sendJson({ type: "response.create", response: { modalities: ["text", "audio"] } });
      } else {
        // Trigger minimal response so server flushes input_audio_transcription.completed cleanly
        await ws.sendJson({ type: "response.create", response: { modalities: ["text"] } });
      }
    } else if (params.textInput?.trim()) {
      userTranscript = params.textInput.trim();
      await ws.sendJson({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: userTranscript.slice(0, 1000) }],
        },
      });
      await ws.sendJson({ type: "response.create", response: { modalities: ["text", "audio"] } });
    } else {
      throw new Error("缺少语音或文字输入");
    }

    const deadline = Date.now() + 26_000;
    while (Date.now() < deadline) {
      const frame = await ws.recvFrame();
      if (!frame || frame.opcode === 8) break;
      if (frame.opcode !== 1) continue;
      const msg = JSON.parse(dec.decode(frame.payload)) as {
        type?: string;
        transcript?: string;
        delta?: string;
        error?: { message?: string };
      };
      const t = msg.type || "";
      if (t === "conversation.item.input_audio_transcription.completed") {
        userTranscript = String(msg.transcript || "").trim();
        if (params.mode === "asr_only" && userTranscript) break;
      } else if (t === "response.audio.delta" && typeof msg.delta === "string") {
        audioPcmChunks.push(base64ToBytes(msg.delta));
      } else if ((t === "response.audio_transcript.delta" || t === "response.text.delta") && typeof msg.delta === "string") {
        replyTextParts.push(msg.delta);
      } else if (t === "response.done") {
        break;
      } else if (t === "error") {
        throw new Error(msg.error?.message || "Qwen Realtime 语音处理失败");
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

  return {
    user_transcript: userTranscript,
    assistant_text: replyTextParts.join("").trim(),
    audio_base64: audioBase64,
    mime,
    model: cfg.realtimeModel,
    voice,
  };
}
