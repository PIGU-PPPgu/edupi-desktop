#!/usr/bin/env python3
"""
EduPi Persistent Full-Duplex Realtime Voice Relay (Zero External Dependencies · Python 3.11+)

Bridges iOS/Android clients over ONE persistent WebSocket (`wss://edupi.intelliclass.online/voice-realtime`)
directly to either:
  - OpenAI GA Realtime (`openai-mini`: gpt-realtime-mini [~0.67s TTFB], `openai-pro`: gpt-realtime-2.1)
  - Alibaba Cloud Qwen Audio Realtime (`qwen`: qwen-audio-3.0-realtime-plus)

Architecture highlights:
  - Single persistent upstream WebSocket per phone call -> ZERO per-turn TLS/DB handshake overhead
  - Instant auto-greeting ("老师好，小派在呢，您请说！") cached per (provider, voice) -> speaks in <50ms upon connect
  - Streams live 100ms 16kHz PCM16 mic audio from iOS -> upsamples 16k->24k for OpenAI or forwards 16k for Qwen
  - Streams 24kHz PCM16 reply audio back to iOS as gapless WAV chunks (first chunk ~375ms for instant playback)
  - Strict Supabase JWT + workspace membership verification before opening any upstream session
  - Asynchronous voice turn persistence into `edupi.chat_messages` (zero audio latency impact)
"""

import array
import asyncio
import base64
from collections import deque
import datetime
import hashlib
import hmac
import ipaddress
import json
import logging
import math
import os
import re
import shutil
import signal
import socket
import ssl
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [voice-relay] %(levelname)s %(message)s",
)
log = logging.getLogger("edupi-voice-relay")

HOST = os.environ.get("VOICE_RELAY_HOST", "127.0.0.1")
PORT = int(os.environ.get("VOICE_RELAY_PORT", "18765"))
SUPABASE_LOCAL = os.environ.get("SUPABASE_LOCAL_URL", "http://127.0.0.1:55321")
ENV_FILE = os.environ.get("EDUPI_ENV_FILE", "/srv/edupi-supabase/supabase/.env")

WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
GREETING_TEXT = "老师好，小派在呢，您请说！"
WSLH_BASE_URL = os.environ.get("WSLH_BASE_URL", "https://intellhelper.intelliclass.online").rstrip("/")
UNDO_TTL_SECONDS = 180.0
UNDO_STORE: dict[str, dict] = {}  # undo_token -> { user_id, workspace_id, kind, label, payload, wslh_token, expires_at }

QWEN_VOICES = {
    "longanqian": "longanqian",
    "longanlingxi": "longanlingxi",
    "longanlingxin": "longanlingxin",
    "longanlufeng": "longanlufeng",
    "longanhuan": "longanlingxi",
    "longanhuan_v3.1": "longanlingxi",
}

OPENAI_VOICES = {
    "coral": "coral",
    "marin": "marin",
    "cedar": "cedar",
    "alloy": "alloy",
    "shimmer": "shimmer",
    "verse": "verse",
    "sage": "sage",
    "ash": "ash",
}

PROVIDERS = {
    "openai-mini": {"kind": "openai", "model": "gpt-realtime-mini", "default_voice": "coral"},
    "openai-pro": {"kind": "openai", "model": "gpt-realtime-2.1", "default_voice": "coral"},
    "qwen": {"kind": "qwen", "model": "qwen-audio-3.0-realtime-plus", "default_voice": "longanqian"},
}

OPENAI_QUOTA_COOLDOWN_SEC = 900.0
OPENAI_QUOTA_DEAD_UNTIL: float = 0.0


def is_openai_quota_error(exc_or_msg) -> bool:
    s = str(exc_or_msg or "").lower()
    return any(
        tok in s
        for tok in (
            "insufficient_quota",
            "credit_balance",
            "exceeded your current quota",
            "billing_hard_limit",
            "http error 429",
            "http 429",
            "status 429",
        )
    )


def mark_openai_quota_exhausted(reason: str = "") -> None:
    global OPENAI_QUOTA_DEAD_UNTIL
    OPENAI_QUOTA_DEAD_UNTIL = time.monotonic() + OPENAI_QUOTA_COOLDOWN_SEC
    log.warning(
        "OpenAI voice quota exhausted; auto-routing server voice traffic to Qwen for %.0fs (%s)",
        OPENAI_QUOTA_COOLDOWN_SEC,
        str(reason)[:140],
    )


def is_openai_server_key_cooling_down() -> bool:
    return time.monotonic() < OPENAI_QUOTA_DEAD_UNTIL


def load_runtime_config() -> dict:
    cfg = {}
    if os.path.exists(ENV_FILE):
        with open(ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    if not cfg.get("SUPABASE_SERVICE_ROLE_KEY") or not cfg.get("SUPABASE_ANON_KEY"):
        try:
            raw = subprocess.check_output(
                ["docker", "exec", "supabase_edge_runtime_edupi-desktop", "env"],
                text=True,
                timeout=8,
            )
            for line in raw.splitlines():
                if "=" in line:
                    k, v = line.split("=", 1)
                    cfg.setdefault(k, v)
        except Exception as exc:
            log.warning("Could not read edge container env: %s", exc)
    cfg.setdefault("QWEN_AUDIO_REALTIME_WS_URL", "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/realtime")
    cfg.setdefault("QWEN_AUDIO_REALTIME_MODEL", "qwen-audio-3.0-realtime-plus")
    cfg.setdefault("QWEN_AUDIO_TTS_WS_URL", "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference")
    cfg.setdefault("QWEN_AUDIO_TTS_MODEL", "qwen-audio-3.0-tts-plus")
    return cfg


def wrap_pcm16_as_wav(pcm: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    data_len = len(pcm)
    hdr = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_len,
        b"WAVE",
        b"fmt ",
        16,
        1,
        channels,
        sample_rate,
        sample_rate * channels * 2,
        channels * 2,
        16,
        b"data",
        data_len,
    )
    return hdr + pcm


def downsample_pcm16_24k_to_16k(pcm24_bytes: bytes) -> bytes:
    """Fast exact 3:2 linear downsampler (24kHz -> 16kHz wideband HD PCM16, cuts downlink bytes 33%)."""
    usable = len(pcm24_bytes) - (len(pcm24_bytes) % 2)
    if usable < 6:
        return pcm24_bytes[:usable]
    src = array.array("h")
    src.frombytes(pcm24_bytes[:usable])
    n = len(src)
    out = array.array("h")
    i = 0
    while i + 2 < n:
        s0 = src[i]
        s1 = src[i + 1]
        s2 = src[i + 2]
        out.append(s0)
        out.append((s1 + s2) >> 1)
        i += 3
    if i < n:
        out.append(src[i])
    return out.tobytes()


def upsample_pcm16_16k_to_24k(pcm16_bytes: bytes) -> bytes:
    """Fast exact 2:3 linear upsampler (16kHz -> 24kHz signed 16-bit LE mono PCM)."""
    usable = len(pcm16_bytes) - (len(pcm16_bytes) % 2)
    if usable < 4:
        return pcm16_bytes[:usable]
    src = array.array("h")
    src.frombytes(pcm16_bytes[:usable])
    n = len(src)
    out = array.array("h")
    # Every 2 input samples -> 3 output samples: s0, (s0 + 2*s1)/3? exact linear:
    # idx 0 -> 0.0, idx 1 -> 2/3, idx 2 -> 4/3 (= 1 + 1/3)
    i = 0
    while i + 1 < n:
        s0 = src[i]
        s1 = src[i + 1]
        s2 = src[i + 2] if (i + 2 < n) else s1
        out.append(s0)
        out.append((s0 + 2 * s1) // 3)
        out.append((2 * s1 + s2) // 3)
        i += 2
    if i < n:
        out.append(src[i])
        out.append(src[i])
    return out.tobytes()


def compute_pcm16_rms(pcm_bytes: bytes) -> float:
    """Fast normalized RMS energy [0.0, 1.0] for signed 16-bit LE mono PCM."""
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    if usable < 2:
        return 0.0
    samples = array.array("h")
    samples.frombytes(pcm_bytes[:usable])
    step = 2 if len(samples) >= 320 else 1
    acc = 0.0
    cnt = 0
    for s in samples[::step]:
        acc += s * s
        cnt += 1
    if cnt <= 0:
        return 0.0
    return math.sqrt(acc / cnt) / 32768.0


def scale_pcm16(pcm_bytes: bytes, gain: float) -> bytes:
    """Linearly attenuates signed 16-bit LE mono PCM (0.0 -> digital silence)."""
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    if usable <= 0:
        return b""
    if gain <= 0.001:
        return b"\x00" * usable
    if gain >= 0.999:
        return pcm_bytes[:usable]
    src = array.array("h")
    src.frombytes(pcm_bytes[:usable])
    out = array.array("h", (max(-32768, min(32767, int(s * gain))) for s in src))
    return out.tobytes()


class VoiceAcousticGate:
    """
    Two-state per-call acoustic front-end (M63):
      1. Anti-False-Barge-In Shield while the phone speaker is audibly playing AI speech:
         Tracks estimated playback duration on the client speaker (NOT just upstream `response_active`)
         and suppresses residual speaker echo / short noise spikes with digital silence while keeping
         a 300ms raw ring buffer. Once the user speaks continuously (250-300ms, or 200ms loud),
         flushes the buffered raw speech cleanly so barge-in works with zero clipped first word.
      2. Adaptive VPIO-AGC Noise-Floor Soft Gate + Auto-Commit Watchdog while listening:
         Tracks room background noise floor (using flatness ratio p90/p20 < 1.85 so steady AC/AGC hum
         adapts without drifting during modulated speech). Passes 100% raw audio during speech plus a
         300ms hangover tail, then fades quiet room hum to digital silence so upstream `server_vad`
         fires `speech_stopped` deterministically in ~0.9s. Includes a 1.4s quiet auto-commit watchdog.
    """

    def __init__(self, ws_tag: str = ""):
        self.ws_tag = ws_tag
        self.noise_floor_rms: float = 0.008
        self.recent_rms: deque[float] = deque(maxlen=25)
        self.ai_speech_start_at: float = 0.0
        self.ai_playback_end_at: float = 0.0
        self.active_ai_turn_id: int = -1
        self.barge_unlocked: bool = False
        self.barge_streak: int = 0
        self.barge_prebuf: deque[bytes] = deque(maxlen=4)
        self.hangover_chunks: int = 0
        self.fade_out_pending: bool = False
        self.vad_speaking: bool = False
        self.vad_started_at: float = 0.0
        self.speech_chunks_in_vad: int = 0
        self.quiet_chunks_in_vad: int = 0
        self.total_chunks: int = 0

    def note_ai_audio_sent(
        self,
        duration_sec: float,
        now: float | None = None,
        turn_id: int | None = None,
    ) -> None:
        if duration_sec <= 0:
            return
        t = time.monotonic() if now is None else now
        is_new_utterance = (
            (turn_id is not None and turn_id != self.active_ai_turn_id)
            or (turn_id is None and t >= self.ai_playback_end_at)
        )
        # Never re-lock the shield or extend playback for a turn the user already barged into!
        if not is_new_utterance and self.barge_unlocked:
            return
        if is_new_utterance:
            if turn_id is not None:
                self.active_ai_turn_id = turn_id
            self.ai_speech_start_at = t
            self.ai_playback_end_at = t + duration_sec
            self.barge_unlocked = False
            self.barge_streak = 0
            self.barge_prebuf.clear()
        else:
            # Subsequent streaming chunk of the SAME turn: extend playback window ONLY,
            # NEVER wipe barge_streak / barge_prebuf while the user is actively interrupting!
            self.ai_playback_end_at = max(t, self.ai_playback_end_at) + duration_sec

    def is_ai_audible(self, now: float | None = None) -> bool:
        if self.barge_unlocked:
            return False
        t = time.monotonic() if now is None else now
        return t < (self.ai_playback_end_at + 0.35)

    def on_barge_in_or_interrupt(self) -> None:
        self.ai_playback_end_at = 0.0
        self.ai_speech_start_at = 0.0
        self.barge_unlocked = True
        self.barge_streak = 0
        self.barge_prebuf.clear()
        self.vad_speaking = False
        self.speech_chunks_in_vad = 0
        self.quiet_chunks_in_vad = 0

    def on_response_created(self) -> None:
        self.vad_speaking = False
        self.speech_chunks_in_vad = 0
        self.quiet_chunks_in_vad = 0

    def on_response_cancelled(self) -> None:
        self.ai_playback_end_at = 0.0
        self.ai_speech_start_at = 0.0
        self.barge_unlocked = True
        self.barge_streak = 0
        self.barge_prebuf.clear()

    def on_vad_start(self, now: float | None = None) -> None:
        t = time.monotonic() if now is None else now
        self.vad_speaking = True
        self.vad_started_at = t
        self.speech_chunks_in_vad = max(1, self.speech_chunks_in_vad)
        self.quiet_chunks_in_vad = 0

    def on_vad_stop(self) -> int:
        dur_ms = int((time.monotonic() - self.vad_started_at) * 1000) if self.vad_started_at > 0 else 0
        self.vad_speaking = False
        self.vad_started_at = 0.0
        self.speech_chunks_in_vad = 0
        self.quiet_chunks_in_vad = 0
        return dur_ms

    def _update_noise_floor(self, rms: float, is_quiet_candidate: bool) -> None:
        self.recent_rms.append(rms)
        if rms < self.noise_floor_rms:
            self.noise_floor_rms = max(0.003, self.noise_floor_rms * 0.88 + rms * 0.12)
            return
        if is_quiet_candidate and rms <= 0.038:
            self.noise_floor_rms = min(0.038, self.noise_floor_rms * 0.94 + rms * 0.06)
        if len(self.recent_rms) >= 6:
            recent_short = list(self.recent_rms)[-8:]
            ordered = sorted(recent_short)
            n = len(ordered)
            p20 = ordered[n // 5]
            p90 = ordered[min(n - 1, (n * 9) // 10)]
            flatness = p90 / max(p20, 0.001)
            # Only adapt upward when last ~0.8s is acoustically flat (steady AC/fan/VPIO-AGC hum, NOT speech)
            if flatness < 1.60 and p20 > self.noise_floor_rms and p20 <= 0.042:
                alpha = 0.25 if self.total_chunks <= 15 else 0.20
                self.noise_floor_rms = min(0.042, self.noise_floor_rms * (1.0 - alpha) + p20 * alpha)

    def process_chunk(
        self,
        raw16: bytes,
        response_active: bool,
        now: float | None = None,
    ) -> tuple[list[bytes], bool, bool, float]:
        """
        Processes one 100ms 16kHz PCM16 mic chunk.
        Returns: (pcm16_chunks_to_send, triggered_barge_in, should_watchdog_commit, rms)
        """
        t = time.monotonic() if now is None else now
        usable = len(raw16) - (len(raw16) % 2)
        if usable <= 0:
            return ([], False, False, 0.0)
        chunk = raw16[:usable]
        self.total_chunks += 1
        rms = compute_pcm16_rms(chunk)
        silence = b"\x00" * usable

        # State 1: Adaptive AEC-Aware Anti-False-Barge-In Shield while iPhone speaker plays AI voice
        if self.is_ai_audible(t):
            # Under iOS .voiceChat VPIO AEC, echo floor is ~0.003-0.006 while normal human
            # speech sits around 0.022-0.048. Adaptive 4x floor with 0.024 base gives 8x margin
            # over echo while unlocking true 200ms full-duplex barge-in at normal speaking volume.
            barge_thresh = max(0.024, self.noise_floor_rms * 4.0)
            loud_thresh = max(0.060, self.noise_floor_rms * 7.0)
            in_onset = (t - self.ai_speech_start_at) < 0.30
            needed_chunks = 3 if in_onset else 2
            if rms >= barge_thresh:
                self.barge_streak += 1
                self.barge_prebuf.append(chunk)
                fast_loud_trigger = (not in_onset) and rms >= loud_thresh and self.barge_streak >= 1
                if self.barge_streak >= needed_chunks or fast_loud_trigger:
                    flushed = list(self.barge_prebuf)
                    self.barge_unlocked = True
                    self.ai_playback_end_at = 0.0
                    self.barge_streak = 0
                    self.barge_prebuf.clear()
                    self.hangover_chunks = 3
                    self.fade_out_pending = True
                    self.vad_speaking = True
                    self.vad_started_at = t
                    self.speech_chunks_in_vad = len(flushed)
                    self.quiet_chunks_in_vad = 0
                    return (flushed, True, False, rms)
                return ([silence], False, False, rms)
            # Keep 1 latest soft lead-in chunk in prebuf only while idle? No, clear streak on silence
            self.barge_streak = 0
            self.barge_prebuf.clear()
            return ([silence], False, False, rms)

        # State 2: Listening — Adaptive VPIO-AGC Soft Noise Gate + Silence Auto-Commit Watchdog
        speech_thresh = max(0.012, self.noise_floor_rms * 2.0)
        quiet_thresh = max(0.009, self.noise_floor_rms * 1.45)

        if rms >= speech_thresh:
            self._update_noise_floor(rms, is_quiet_candidate=False)
            self.hangover_chunks = 3  # 300ms untouched tail preserves soft Chinese endings
            self.fade_out_pending = True
            self.speech_chunks_in_vad += 1
            self.quiet_chunks_in_vad = 0
            return ([chunk], False, False, rms)

        # Quiet or hangover region
        if rms <= quiet_thresh:
            self._update_noise_floor(rms, is_quiet_candidate=True)
        else:
            self._update_noise_floor(rms, is_quiet_candidate=False)

        if self.hangover_chunks > 0:
            self.hangover_chunks -= 1
            if self.vad_speaking:
                self.quiet_chunks_in_vad += 1
            return ([chunk], False, False, rms)

        if rms > quiet_thresh:
            # Mid-band soft murmur (between quiet_thresh and speech_thresh): pass gently while not stalling VAD
            if self.vad_speaking:
                self.quiet_chunks_in_vad += 1
            out_chunk = scale_pcm16(chunk, 0.35)
        elif self.fade_out_pending:
            self.fade_out_pending = False
            if self.vad_speaking:
                self.quiet_chunks_in_vad += 1
            out_chunk = scale_pcm16(chunk, 0.15)
        else:
            if self.vad_speaking:
                self.quiet_chunks_in_vad += 1
            out_chunk = silence

        should_commit = (
            self.vad_speaking
            and not response_active
            and self.speech_chunks_in_vad >= 1
            and self.quiet_chunks_in_vad >= 11  # 1.1s continuous quiet watchdog
        )
        if should_commit:
            self.vad_speaking = False
            self.speech_chunks_in_vad = 0
            self.quiet_chunks_in_vad = 0
        return ([out_chunk], False, should_commit, rms)


def resolve_provider_and_voice(cfg: dict, req_provider: str | None, req_voice: str | None) -> tuple[str, str, str]:
    """Returns (provider_id, kind, voice_id) with automatic fallback if a provider key is absent or OpenAI quota is cooling down."""
    pid = (req_provider or "").strip()
    if pid == "custom":
        return "custom", "custom", (req_voice or "").strip()

    has_openai = bool(cfg.get("OPENAI_REALTIME_API_KEY")) and not is_openai_server_key_cooling_down()
    has_qwen = bool(cfg.get("QWEN_AUDIO_API_KEY"))

    if pid not in PROVIDERS:
        pid = "openai-mini" if has_openai else "qwen"

    spec = PROVIDERS[pid]
    if spec["kind"] == "openai" and not has_openai and has_qwen:
        pid = "qwen"
        spec = PROVIDERS[pid]
    elif spec["kind"] == "qwen" and not has_qwen and bool(cfg.get("OPENAI_REALTIME_API_KEY")):
        pid = "openai-mini"
        spec = PROVIDERS[pid]

    clean_v = (req_voice or "").strip()
    if spec["kind"] == "openai":
        voice = OPENAI_VOICES.get(clean_v, spec["default_voice"])
    else:
        voice = QWEN_VOICES.get(clean_v, spec["default_voice"])
    return pid, spec["kind"], voice


# ============================================================================
# Minimal RFC 6455 Async WebSocket Framing (Client + Server)
# ============================================================================

async def ws_send_frame(
    writer: asyncio.StreamWriter,
    opcode: int,
    payload: bytes,
    mask_client: bool = False,
    lock: asyncio.Lock | None = None,
):
    length = len(payload)
    first = 0x80 | (opcode & 0x0F)
    mask_bit = 0x80 if mask_client else 0x00
    if length < 126:
        header = bytes([first, mask_bit | length])
    elif length < 65536:
        header = bytes([first, mask_bit | 126, (length >> 8) & 0xFF, length & 0xFF])
    else:
        header = bytes([first, mask_bit | 127]) + struct.pack(">Q", length)

    if mask_client:
        mask = os.urandom(4)
        masked = bytearray(payload)
        m0, m1, m2, m3 = mask[0], mask[1], mask[2], mask[3]
        for i in range(0, length, 4):
            masked[i] ^= m0
            if i + 1 < length:
                masked[i + 1] ^= m1
            if i + 2 < length:
                masked[i + 2] ^= m2
            if i + 3 < length:
                masked[i + 3] ^= m3
        frame = header + mask + bytes(masked)
    else:
        frame = header + payload

    if lock is not None:
        async with lock:
            writer.write(frame)
            await writer.drain()
    else:
        writer.write(frame)
        await writer.drain()


async def ws_send_json(
    writer: asyncio.StreamWriter,
    obj: dict,
    mask_client: bool = False,
    lock: asyncio.Lock | None = None,
):
    data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    await ws_send_frame(writer, 1, data, mask_client=mask_client, lock=lock)


async def ws_recv_message(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    is_client_side: bool = False,
    write_lock: asyncio.Lock | None = None,
):
    assembled_op = 0
    fragments = []
    while True:
        try:
            head = await reader.readexactly(2)
        except (asyncio.IncompleteReadError, ConnectionError):
            return None
        fin = (head[0] & 0x80) != 0
        opcode = head[0] & 0x0F
        masked = (head[1] & 0x80) != 0
        length = head[1] & 0x7F
        try:
            if length == 126:
                length = struct.unpack(">H", await reader.readexactly(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", await reader.readexactly(8))[0]
            if length > 8 * 1024 * 1024:
                return (8, b"")
            mask_key = await reader.readexactly(4) if masked else None
            payload = await reader.readexactly(length) if length > 0 else b""
        except (asyncio.IncompleteReadError, ConnectionError):
            return None

        if mask_key:
            buf = bytearray(payload)
            m0, m1, m2, m3 = mask_key[0], mask_key[1], mask_key[2], mask_key[3]
            for i in range(0, length, 4):
                buf[i] ^= m0
                if i + 1 < length:
                    buf[i + 1] ^= m1
                if i + 2 < length:
                    buf[i + 2] ^= m2
                if i + 3 < length:
                    buf[i + 3] ^= m3
            payload = bytes(buf)

        if opcode == 9:
            try:
                await ws_send_frame(writer, 10, payload, mask_client=is_client_side, lock=write_lock)
            except Exception:
                return None
            continue
        if opcode == 10:
            continue
        if opcode == 8:
            return (8, payload)

        if opcode != 0:
            assembled_op = opcode
        fragments.append(payload)
        if fin:
            return (assembled_op, fragments[0] if len(fragments) == 1 else b"".join(fragments))


CUSTOM_PROTOCOLS = ("openai-ga", "openai-beta", "qwen-omni-native", "qwen-text-tts")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")
_BENCHMARK_NET = ipaddress.ip_network("198.18.0.0/15")
_BLOCKED_HOST_SUFFIXES = (".localhost", ".local", ".internal", ".localdomain", ".home.arpa")
_SAFE_EXTRA_HEADER_NAMES = {"openai-beta"}


def normalize_custom_protocol(raw: str | None) -> str:
    s = str(raw or "").strip().lower()
    if s in CUSTOM_PROTOCOLS:
        return s
    return "openai-ga"


def _is_private_or_reserved_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str.strip().strip("[]"))
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return _is_private_or_reserved_ip(str(ip.ipv4_mapped))
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return True
    if isinstance(ip, ipaddress.IPv4Address):
        if ip in _CGNAT_NET or ip in _BENCHMARK_NET:
            return True
    return False


def validate_and_resolve_public_wss_url(raw_url: str) -> tuple[str, str, int, str]:
    """Validates a user-supplied wss:// URL and resolves public IP(s) to block SSRF & DNS rebinding."""
    clean = str(raw_url or "").strip()
    if not clean or len(clean) > 512:
        raise ValueError("自定义实时语音 WSS 地址无效")
    u = urllib.parse.urlparse(clean)
    if u.scheme.lower() != "wss":
        raise ValueError("自定义实时语音地址仅支持 wss:// 加密连接")
    if u.username or u.password:
        raise ValueError("自定义实时语音地址不允许包含内嵌认证信息")
    host = (u.hostname or "").strip().lower().rstrip(".")
    if not host:
        raise ValueError("自定义实时语音地址缺少有效域名")
    if (
        host == "localhost"
        or host == "metadata.google.internal"
        or any(host.endswith(sfx) for sfx in _BLOCKED_HOST_SUFFIXES)
        or ("." not in host and ":" not in host)
    ):
        raise ValueError("自定义实时语音地址不允许指向本机或内网域名")
    port = u.port or 443
    if port < 1 or port > 65535:
        raise ValueError("自定义实时语音地址端口无效")

    try:
        # Direct IP literal check before DNS lookup
        ipaddress.ip_address(host.strip("[]"))
        if _is_private_or_reserved_ip(host):
            raise ValueError("自定义实时语音地址不允许指向私有或保留 IP")
        return clean, host, port, host.strip("[]")
    except ValueError as ip_err:
        if "不允许指向" in str(ip_err):
            raise

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except Exception as exc:
        raise ValueError(f"无法解析语音服务域名 {host}：{exc}") from exc
    if not infos:
        raise ValueError(f"语音服务域名 {host} 未返回可用 IP")

    resolved_ips: list[str] = []
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        ip_str = str(sockaddr[0])
        if _is_private_or_reserved_ip(ip_str):
            raise ValueError(f"语音服务域名 {host} 解析到内网或保留地址，已安全拦截")
        if ip_str not in resolved_ips:
            resolved_ips.append(ip_str)
    if not resolved_ips:
        raise ValueError(f"语音服务域名 {host} 未解析到公网 IP")
    return clean, host, port, resolved_ips[0]


def build_realtime_upstream_url(base_ws_url: str, model_id: str) -> str:
    clean_base = str(base_ws_url or "").strip()
    clean_model = str(model_id or "").strip()
    if not clean_model:
        return clean_base
    u = urllib.parse.urlparse(clean_base)
    q = urllib.parse.parse_qs(u.query, keep_blank_values=True)
    if "model" in q and any(v.strip() for v in q["model"]):
        return clean_base
    sep = "&" if u.query else "?"
    return f"{clean_base}{sep}model={urllib.parse.quote(clean_model)}"


def build_upstream_session_payload(
    protocol: str,
    instructions: str,
    voice: str,
    tools: list[dict],
    minimal_fallback: bool = False,
) -> dict:
    proto = normalize_custom_protocol(protocol)
    if proto == "openai-ga":
        session_obj: dict = {
            "type": "realtime",
            "instructions": instructions,
            "output_modalities": ["audio"],
            "audio": {
                "input": {
                    "format": {"type": "audio/pcm", "rate": 24000},
                    "turn_detection": {
                        "type": "server_vad",
                        "threshold": 0.65,
                        "prefix_padding_ms": 300,
                        "silence_duration_ms": 580,
                        "create_response": True,
                        "interrupt_response": True,
                    },
                },
                "output": {
                    "format": {"type": "audio/pcm", "rate": 24000},
                    "voice": voice or "coral",
                },
            },
        }
        if not minimal_fallback:
            session_obj["tools"] = tools
            session_obj["tool_choice"] = "auto"
            session_obj["audio"]["input"]["noise_reduction"] = {"type": "far_field"}
            session_obj["audio"]["input"]["transcription"] = {
                "model": "gpt-4o-mini-transcribe",
                "language": "zh",
            }
        return {"type": "session.update", "session": session_obj}

    if proto == "openai-beta":
        session_obj = {
            "modalities": ["text", "audio"],
            "instructions": instructions,
            "voice": voice or "alloy",
            "input_audio_format": "pcm16",
            "output_audio_format": "pcm16",
            "turn_detection": {
                "type": "server_vad",
                "threshold": 0.55,
                "prefix_padding_ms": 280,
                "silence_duration_ms": 520,
                "create_response": True,
                "interrupt_response": True,
            },
        }
        if not minimal_fallback:
            session_obj["tools"] = tools
            session_obj["tool_choice"] = "auto"
            session_obj["input_audio_transcription"] = {"model": "whisper-1"}
        return {"type": "session.update", "session": session_obj}

    if proto == "qwen-omni-native":
        session_obj = {
            "modalities": ["text", "audio"],
            "instructions": instructions,
            "voice": voice or "Cherry",
            "input_audio_format": "pcm16",
            "output_audio_format": "pcm24",
            "turn_detection": {
                "type": "server_vad",
                "threshold": 0.48,
                "prefix_padding_ms": 260,
                "silence_duration_ms": 500,
            },
        }
        if not minimal_fallback and tools:
            session_obj["tools"] = tools
            session_obj["tool_choice"] = "auto"
        return {"type": "session.update", "session": session_obj}

    # qwen-text-tts (Qwen Realtime text output + CosyVoice streaming TTS)
    session_obj = {
        "modalities": ["text"],
        "instructions": instructions,
        "input_audio_format": "pcm16",
        "turn_detection": {
            "type": "server_vad",
            "threshold": 0.45,
            "prefix_padding_ms": 250,
            "silence_duration_ms": 480,
        },
    }
    if not minimal_fallback:
        session_obj["tools"] = tools
        session_obj["tool_choice"] = "auto"
        session_obj["input_audio_transcription"] = {"model": "fun-asr"}
    return {"type": "session.update", "session": session_obj}


async def open_upstream_ws(
    full_url: str,
    api_key: str,
    timeout: float = 10.0,
    extra_headers: dict[str, str] | None = None,
    validate_ssrf: bool = False,
):
    u = urllib.parse.urlparse(full_url)
    host = u.hostname or ""
    port = u.port or 443
    connect_host = host
    if validate_ssrf:
        loop = asyncio.get_running_loop()
        _, host, port, connect_host = await loop.run_in_executor(
            None, validate_and_resolve_public_wss_url, full_url
        )
    ctx = ssl.create_default_context()
    reader, writer = await asyncio.wait_for(
        asyncio.open_connection(connect_host, port, ssl=ctx, server_hostname=host),
        timeout=timeout,
    )
    try:
        sock = writer.get_extra_info("socket")
        if sock is not None:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    except Exception:
        pass
    ws_key = base64.b64encode(os.urandom(16)).decode()
    path = (u.path or "/") + ("?" + u.query if u.query else "")
    host_header = host if port == 443 else f"{host}:{port}"
    safe_key = str(api_key or "").replace("\r", "").replace("\n", "").strip()
    lines = [
        f"GET {path} HTTP/1.1",
        f"Host: {host_header}",
        "Upgrade: websocket",
        "Connection: Upgrade",
        f"Sec-WebSocket-Key: {ws_key}",
        "Sec-WebSocket-Version: 13",
        f"Authorization: Bearer {safe_key}",
    ]
    if isinstance(extra_headers, dict):
        for hk, hv in extra_headers.items():
            clean_hk = str(hk or "").replace("\r", "").replace("\n", "").strip()
            clean_hv = str(hv or "").replace("\r", "").replace("\n", "").strip()
            if clean_hk.lower() in _SAFE_EXTRA_HEADER_NAMES and clean_hv:
                lines.append(f"{clean_hk}: {clean_hv}")
    req = "\r\n".join(lines) + "\r\n\r\n"
    writer.write(req.encode("utf-8"))
    await writer.drain()
    head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=timeout)
    status_line = head.split(b"\r\n", 1)[0].decode("utf-8", "replace")
    if "101" not in status_line:
        writer.close()
        raise RuntimeError(f"Upstream WS handshake failed: {status_line}")
    return reader, writer


async def configure_upstream_session(
    u_reader: asyncio.StreamReader,
    u_writer: asyncio.StreamWriter,
    u_lock: asyncio.Lock,
    protocol: str,
    instructions: str,
    voice: str,
    tools: list[dict],
    allow_minimal_fallback: bool = False,
    timeout: float = 8.0,
) -> bool:
    """Sends session.update and waits for session.updated. Returns True if minimal fallback was needed."""
    attempts = [False, True] if allow_minimal_fallback else [False]
    last_err = "语音会话参数同步超时"
    for is_fallback in attempts:
        payload = build_upstream_session_payload(
            protocol=protocol,
            instructions=instructions,
            voice=voice,
            tools=tools,
            minimal_fallback=is_fallback,
        )
        await ws_send_json(u_writer, payload, mask_client=True, lock=u_lock)
        deadline = time.time() + timeout
        while time.time() < deadline:
            rem = max(0.5, deadline - time.time())
            upd = await asyncio.wait_for(
                ws_recv_message(u_reader, u_writer, is_client_side=True, write_lock=u_lock),
                timeout=rem,
            )
            if not upd or upd[0] == 8:
                raise RuntimeError("语音参数同步中断")
            if upd[0] != 1:
                continue
            ev = json.loads(upd[1].decode("utf-8", errors="ignore"))
            if ev.get("type") == "session.updated":
                return is_fallback
            if ev.get("type") == "error":
                err_obj = ev.get("error") or {}
                err_m = str(err_obj.get("message") or err_obj.get("code") or "语音会话配置失败")
                last_err = f"{err_obj.get('code') or ''} {err_m}".strip()
                if not is_fallback and allow_minimal_fallback:
                    log.warning(
                        "Custom session.update rejected (%s); retrying minimal session without tools/transcription",
                        last_err[:120],
                    )
                    break
                raise RuntimeError(last_err)
    raise RuntimeError(last_err)


async def test_realtime_connection_async(cfg: dict, req_body: dict) -> dict:
    """Authenticated dry-run handshake probe for built-in or custom realtime duplex voice models."""
    token = str(req_body.get("token") or "").strip()
    workspace_id = str(req_body.get("workspace_id") or "").strip()
    if not token or not workspace_id:
        raise PermissionError("缺少登录凭证或工作区 ID")

    loop = asyncio.get_running_loop()
    # Always verify Supabase JWT + workspace membership first (consumes ZERO voice quota!)
    await loop.run_in_executor(None, verify_user_and_load_briefing_sync, cfg, token, workspace_id)

    req_provider = str(req_body.get("provider") or "custom").strip().lower()
    req_voice = str(req_body.get("voice") or "").strip()

    t0 = time.monotonic()
    validate_ssrf = False
    extra_headers: dict[str, str] | None = None
    allow_minimal_fallback = False

    if req_provider == "custom":
        ws_url_in = str(req_body.get("ws_url") or "").strip()
        model_id_in = str(req_body.get("model_id") or "").strip()
        protocol_in = normalize_custom_protocol(req_body.get("protocol"))
        api_key_in = str(req_body.get("api_key") or "").strip()
        use_beta_in = bool(req_body.get("use_beta_header"))

        saved_custom: dict | None = None
        saved_key = ""
        if not api_key_in or not ws_url_in or not model_id_in:
            try:
                va = await loop.run_in_executor(
                    None,
                    authorize_voice_quota_sync,
                    cfg,
                    token,
                    workspace_id,
                    "custom",
                    "custom",
                    False,
                )
                saved_custom = va.get("custom_realtime") if isinstance(va.get("custom_realtime"), dict) else None
                saved_key = str(va.get("custom_api_key") or "").strip()
            except PermissionError:
                saved_custom = None
                saved_key = ""

        ws_url = ws_url_in or (str(saved_custom.get("ws_url") or "").strip() if saved_custom else "")
        model_id = model_id_in or (str(saved_custom.get("model_id") or "").strip() if saved_custom else "")
        protocol = (
            protocol_in
            if req_body.get("protocol")
            else normalize_custom_protocol(saved_custom.get("protocol") if saved_custom else None)
        )
        voice = (
            req_voice
            or (str(saved_custom.get("voice") or "").strip() if saved_custom else "")
            or ("Cherry" if protocol == "qwen-omni-native" else "longanqian" if protocol == "qwen-text-tts" else "coral")
        )
        use_beta = use_beta_in or (
            bool(saved_custom.get("use_beta_header")) if (saved_custom and "use_beta_header" not in req_body) else False
        )

        if not ws_url:
            raise ValueError("请先填写自定义 WSS 地址")
        if not model_id:
            raise ValueError("请先填写自定义模型 ID")

        if api_key_in:
            upstream_key = api_key_in
        elif saved_key and saved_custom and saved_custom.get("ws_url"):
            prev_netloc = (urllib.parse.urlparse(str(saved_custom["ws_url"])).netloc or "").lower()
            next_netloc = (urllib.parse.urlparse(ws_url).netloc or "").lower()
            if prev_netloc != next_netloc:
                raise ValueError("更换语音服务域名测试时，请输入新域名对应的 API Key")
            upstream_key = saved_key
        else:
            raise ValueError("请先输入该自定义实时语音模型的 API Key")

        upstream_url = build_realtime_upstream_url(ws_url, model_id)
        validate_ssrf = True
        allow_minimal_fallback = True
        if use_beta or protocol == "openai-beta":
            extra_headers = {"OpenAI-Beta": "realtime=v1"}
        provider_id = "custom"
    else:
        provider_id, kind, voice = resolve_provider_and_voice(cfg, req_provider, req_voice)
        va = await loop.run_in_executor(
            None,
            authorize_voice_quota_sync,
            cfg,
            token,
            workspace_id,
            provider_id,
            kind,
            False,
        )
        eff_kind = str(va.get("effective_kind") or kind)
        if va.get("using_custom_key") and eff_kind in ("openai", "qwen") and eff_kind != kind:
            provider_id, kind, voice = resolve_provider_and_voice(
                cfg, "qwen" if eff_kind == "qwen" else "openai-mini", req_voice
            )
        model_id = PROVIDERS[provider_id]["model"]
        protocol = "openai-ga" if kind == "openai" else "qwen-text-tts"
        if va.get("using_custom_key"):
            upstream_key = str(va.get("custom_api_key") or "").strip()
        elif va.get("allow_server_fallback") is True:
            upstream_key = (
                cfg.get("OPENAI_REALTIME_API_KEY", "").strip()
                if kind == "openai"
                else cfg.get("QWEN_AUDIO_API_KEY", "").strip()
            )
        else:
            upstream_key = ""
        if not upstream_key:
            raise ValueError("当前内置引擎未配置 API Key")
        upstream_url = (
            f"wss://api.openai.com/v1/realtime?model={urllib.parse.quote(model_id)}"
            if kind == "openai"
            else f"{cfg['QWEN_AUDIO_REALTIME_WS_URL']}?model={urllib.parse.quote(cfg['QWEN_AUDIO_REALTIME_MODEL'])}"
        )

    audio_mode = "qwen-tts" if protocol == "qwen-text-tts" else "native"
    u_reader = None
    u_writer = None
    try:
        u_reader, u_writer = await open_upstream_ws(
            upstream_url,
            upstream_key,
            timeout=8.0,
            extra_headers=extra_headers,
            validate_ssrf=validate_ssrf,
        )
        t_conn = time.monotonic()
        u_lock = asyncio.Lock()
        created_msg = await asyncio.wait_for(
            ws_recv_message(u_reader, u_writer, is_client_side=True, write_lock=u_lock),
            timeout=6.0,
        )
        if not created_msg or created_msg[0] != 1:
            raise RuntimeError("上游未返回 session.created 握手消息")
        created_ev = json.loads(created_msg[1].decode("utf-8", errors="ignore"))
        if created_ev.get("type") == "error":
            err_obj = created_ev.get("error") or {}
            raise RuntimeError(str(err_obj.get("message") or err_obj.get("code") or "上游拒绝会话"))

        fallback_used = await configure_upstream_session(
            u_reader=u_reader,
            u_writer=u_writer,
            u_lock=u_lock,
            protocol=protocol,
            instructions="你是 EduPi 实时语音助手小派，请保持简洁自然。",
            voice=voice,
            tools=REALTIME_OPENAI_TOOLS[:1],
            allow_minimal_fallback=allow_minimal_fallback,
            timeout=6.0,
        )
        t_done = time.monotonic()
        return {
            "ok": True,
            "provider": provider_id,
            "protocol": protocol,
            "audio_mode": audio_mode,
            "model": model_id,
            "voice": voice,
            "connect_ms": int((t_conn - t0) * 1000),
            "handshake_ms": int((t_done - t_conn) * 1000),
            "total_ms": int((t_done - t0) * 1000),
            "supports_tools": not fallback_used,
            "fallback_minimal_session": fallback_used,
            "note": (
                "连通成功（纯语音双工模式，当前上游模型不支持工具参数，已自动兼容）"
                if fallback_used
                else "连通成功 · 实时全双工握手正常"
            ),
        }
    finally:
        if u_writer is not None:
            try:
                u_writer.close()
            except Exception:
                pass


# ============================================================================
# Instant Connect Greeting Cache (24kHz PCM16 chunked as <=36KB WAV chunks — <40ms delivery!)
# ============================================================================

GREETING_CACHE: dict[str, list[str]] = {}  # "{kind}:{voice}" -> list of wav_b64 chunks


def split_pcm16_to_wav_b64_chunks(pcm: bytes, sample_rate: int = 24000) -> list[str]:
    if not pcm:
        return []
    # Downsample 24kHz -> 16kHz wideband HD voice so every chunk stays small & crisp on mobile links!
    pcm16 = downsample_pcm16_24k_to_16k(pcm) if sample_rate == 24000 else pcm
    out_rate = 16000 if sample_rate == 24000 else sample_rate
    # First chunk ~375ms (12,000B = 16KB b64), subsequent chunks ~700ms (22,400B = 30KB b64)
    chunks: list[str] = []
    pos = 0
    total = len(pcm16)
    while pos < total:
        size = 12_000 if not chunks else 22_400
        part = pcm16[pos : pos + size]
        pos += size
        if len(part) >= 2:
            wav = wrap_pcm16_as_wav(part, sample_rate=out_rate, channels=1)
            chunks.append(base64.b64encode(wav).decode("ascii"))
    return chunks


async def synth_qwen_greeting_chunks(cfg: dict, voice: str) -> list[str]:
    api_key = cfg.get("QWEN_AUDIO_API_KEY", "")
    if not api_key:
        return None
    task_id = f"greet-{voice}-{uuid.uuid4().hex[:8]}"
    reader, writer = await open_upstream_ws(cfg["QWEN_AUDIO_TTS_WS_URL"], api_key, timeout=10.0)
    pcm = bytearray()
    try:
        await ws_send_json(
            writer,
            {
                "header": {"action": "run-task", "task_id": task_id, "streaming": "duplex"},
                "payload": {
                    "task_group": "audio",
                    "task": "tts",
                    "function": "SpeechSynthesizer",
                    "model": cfg["QWEN_AUDIO_TTS_MODEL"],
                    "parameters": {
                        "text_type": "PlainText",
                        "voice": voice,
                        "format": "pcm",
                        "sample_rate": 24000,
                        "volume": 65,
                        "rate": 1.06,
                    },
                    "input": {},
                },
            },
            mask_client=True,
        )
        deadline = time.time() + 14.0
        while time.time() < deadline:
            msg = await asyncio.wait_for(ws_recv_message(reader, writer, is_client_side=True), timeout=8.0)
            if not msg or msg[0] == 8:
                break
            op, payload = msg
            if op == 2:
                pcm.extend(payload)
            elif op == 1:
                ev = json.loads(payload.decode("utf-8")).get("header", {}).get("event")
                if ev == "task-started":
                    await ws_send_json(
                        writer,
                        {
                            "header": {"action": "continue-task", "task_id": task_id, "streaming": "duplex"},
                            "payload": {"input": {"text": GREETING_TEXT}},
                        },
                        mask_client=True,
                    )
                    await ws_send_json(
                        writer,
                        {
                            "header": {"action": "finish-task", "task_id": task_id, "streaming": "duplex"},
                            "payload": {"input": {}},
                        },
                        mask_client=True,
                    )
                elif ev in ("task-finished", "task-failed"):
                    break
    finally:
        try:
            writer.close()
        except Exception:
            pass
    if not pcm:
        return []
    return split_pcm16_to_wav_b64_chunks(bytes(pcm), 24000)


async def synth_openai_greeting_chunks(cfg: dict, voice: str) -> list[str]:
    api_key = cfg.get("OPENAI_REALTIME_API_KEY", "")
    if not api_key:
        return None
    reader, writer = await open_upstream_ws(
        "wss://api.openai.com/v1/realtime?model=gpt-realtime-mini",
        api_key,
        timeout=10.0,
    )
    pcm = bytearray()
    try:
        first = await asyncio.wait_for(ws_recv_message(reader, writer, is_client_side=True), timeout=8.0)
        if first and first[0] == 1:
            first_ev = json.loads(first[1].decode("utf-8", errors="ignore"))
            if first_ev.get("type") == "error":
                err_txt = json.dumps(first_ev.get("error") or {}, ensure_ascii=False)
                if is_openai_quota_error(err_txt):
                    mark_openai_quota_exhausted(err_txt)
                return []
        await ws_send_json(
            writer,
            {
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "instructions": f"请直接用温暖热情的中文说出这句话，不要增减内容：{GREETING_TEXT}",
                    "output_modalities": ["audio"],
                    "audio": {
                        "output": {"format": {"type": "audio/pcm", "rate": 24000}, "voice": voice},
                    },
                },
            },
            mask_client=True,
        )
        await asyncio.wait_for(ws_recv_message(reader, writer, is_client_side=True), timeout=8.0)
        await ws_send_json(
            writer,
            {
                "type": "conversation.item.create",
                "item": {
                    "type": "message",
                    "role": "user",
                    "content": [{"type": "input_text", "text": f"请直接说出：{GREETING_TEXT}"}],
                },
            },
            mask_client=True,
        )
        await ws_send_json(writer, {"type": "response.create"}, mask_client=True)
        deadline = time.time() + 10.0
        while time.time() < deadline:
            msg = await asyncio.wait_for(ws_recv_message(reader, writer, is_client_side=True), timeout=6.0)
            if not msg or msg[0] == 8:
                break
            if msg[0] == 1:
                ev = json.loads(msg[1].decode("utf-8"))
                tp = ev.get("type", "")
                if tp in ("response.output_audio.delta", "response.audio.delta") and ev.get("delta"):
                    pcm.extend(base64.b64decode(ev["delta"]))
                elif tp in ("response.done", "error"):
                    break
    finally:
        try:
            writer.close()
        except Exception:
            pass
    if not pcm:
        return []
    return split_pcm16_to_wav_b64_chunks(bytes(pcm), 24000)


async def warm_greeting_cache(cfg: dict):
    # Warm primary voices for both providers in parallel
    tasks = []
    if cfg.get("OPENAI_REALTIME_API_KEY"):
        for v in ("coral", "marin", "cedar", "alloy"):
            tasks.append(("openai", v, synth_openai_greeting_chunks(cfg, v)))
    if cfg.get("QWEN_AUDIO_API_KEY"):
        for v in ("longanqian", "longanlingxi", "longanlingxin", "longanlufeng"):
            tasks.append(("qwen", v, synth_qwen_greeting_chunks(cfg, v)))

    async def run_one(kind, v, coro):
        try:
            chunks = await coro
            if chunks:
                GREETING_CACHE[f"{kind}:{v}"] = chunks
                log.info("Cached instant greeting WAV for %s:%s (%d chunks)", kind, v, len(chunks))
        except Exception as exc:
            log.warning("Greeting warm failed %s:%s: %s", kind, v, exc)

    await asyncio.gather(*(run_one(k, v, c) for k, v, c in tasks))


# ============================================================================
# Auth Verification & Compact Live Teacher Context (Runs Once at Connect!)
# ============================================================================

def _http_json(url: str, headers: dict, body: dict | None = None, method: str | None = None, timeout: float = 8.0):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method or ("POST" if data else "GET"))
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def authorize_voice_quota_sync(
    cfg: dict,
    token: str,
    workspace_id: str,
    provider_id: str,
    kind: str,
    consume_quota: bool = True,
) -> dict:
    """M79: Authorizes & atomically deducts voice trial quota via edupi-mobile-chat (fails closed)."""
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    anon = (cfg.get("SUPABASE_ANON_KEY", "") or svc).strip()
    if not token or not workspace_id or not svc:
        raise PermissionError("语音鉴权参数缺失")
    try:
        resp = _http_json(
            f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
            headers={
                "apikey": anon,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "x-edupi-service-key": svc,
                "Content-Type": "application/json",
            },
            body={
                "action": "internal_voice_authorize",
                "provider": provider_id,
                "kind": kind,
                "consume_quota": bool(consume_quota),
            },
            method="POST",
            timeout=8.0,
        )
    except urllib.error.HTTPError as herr:
        detail = ""
        try:
            raw = herr.read().decode("utf-8", errors="ignore")
            parsed = json.loads(raw)
            detail = str(parsed.get("error") or parsed.get("message") or "")
        except Exception:
            pass
        raise PermissionError(detail or f"语音配额校验拒绝 (HTTP {herr.code})") from herr
    except Exception as exc:
        raise PermissionError(f"语音配额校验服务暂不可用，请稍后重试") from exc

    if not isinstance(resp, dict) or resp.get("allowed") is not True:
        msg = (
            (resp.get("error") or resp.get("reason") if isinstance(resp, dict) else None)
            or "您的内测免费实时语音体验已用完，请在「模型与密钥」中填写您自己的语音 API Key"
        )
        raise PermissionError(str(msg))
    return resp


def verify_user_and_load_briefing_sync(
    cfg: dict,
    token: str,
    workspace_id: str,
    screen_context: str = "",
    wslh_linked: bool = False,
    wslh_class_name: str = "",
    client_app_state: dict | None = None,
) -> tuple[str, str]:
    anon = cfg.get("SUPABASE_ANON_KEY", "")
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not token or not workspace_id or not svc:
        raise PermissionError("认证参数缺失")

    user_info = _http_json(
        f"{SUPABASE_LOCAL}/auth/v1/user",
        headers={"apikey": anon or svc, "Authorization": f"Bearer {token}"},
        timeout=6.0,
    )
    user_id = (user_info or {}).get("id")
    if not user_id:
        raise PermissionError("登录态无效，请重新登录")

    rest_headers = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
    }
    members = _http_json(
        f"{SUPABASE_LOCAL}/rest/v1/workspace_members?select=workspace_id,role&workspace_id=eq.{urllib.parse.quote(workspace_id)}&account_id=eq.{urllib.parse.quote(user_id)}&revoked_at=is.null&limit=1",
        headers=rest_headers,
        timeout=6.0,
    )
    if not members:
        ws_rows = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/workspaces?select=id&id=eq.{urllib.parse.quote(workspace_id)}&owner_account_id=eq.{urllib.parse.quote(user_id)}&limit=1",
            headers=rest_headers,
            timeout=6.0,
        )
        if not ws_rows:
            raise PermissionError("无权访问当前工作区")

    bj_now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
    iso_date = bj_now.strftime("%Y-%m-%d")
    weekday = bj_now.isoweekday()
    hhmm = bj_now.strftime("%H:%M")

    today_slots = []
    tomorrow_slots = []
    total_tt_count = 0
    upcoming_cals = []
    open_tasks = []
    student_count = 0
    tomorrow_wd = (weekday % 7) + 1

    try:
        tt_rows = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=payload&workspace_id=eq.{urllib.parse.quote(workspace_id)}&input_kind=eq.timetable&deleted_at=is.null&limit=120",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        total_tt_count = len(tt_rows)
        today_pairs = []
        tomorrow_pairs = []

        def _safe_int_val(raw_v, fallback=0):
            if isinstance(raw_v, int):
                return raw_v
            m = re.search(r"\d+", str(raw_v or ""))
            return int(m.group(0)) if m else fallback

        for row in tt_rows:
            p = row.get("payload") or {}
            dow = _safe_int_val(p.get("day_of_week"), 0)
            raw_per = p.get("period")
            per_sort = _safe_int_val(raw_per, 99)
            cls = f"({p.get('class_name')})" if p.get("class_name") else ""
            per_lbl = f"第{raw_per}节" if isinstance(raw_per, int) or str(raw_per or "").isdigit() else str(raw_per or "?")
            label = f"{per_lbl} {p.get('subject', '')}{cls}".strip()
            if dow == weekday:
                today_pairs.append((per_sort, label))
            elif dow == tomorrow_wd:
                tomorrow_pairs.append((per_sort, label))
        today_pairs.sort(key=lambda x: x[0])
        tomorrow_pairs.sort(key=lambda x: x[0])
        today_slots = [x[1] for x in today_pairs]
        tomorrow_slots = [x[1] for x in tomorrow_pairs]
    except Exception:
        pass

    try:
        cal_rows = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=payload&workspace_id=eq.{urllib.parse.quote(workspace_id)}&input_kind=eq.calendar&deleted_at=is.null&limit=120",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        for row in cal_rows:
            p = row.get("payload") or {}
            d_str = str(p.get("date") or "")
            if d_str >= iso_date:
                upcoming_cals.append((d_str, str(p.get("name") or "")))
        upcoming_cals.sort(key=lambda x: x[0])
        upcoming_cals = [f"{d[5:]} {n}" for d, n in upcoming_cals[:6]]
    except Exception:
        pass

    try:
        tasks = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/tasks?select=title,due_date,stage&workspace_id=eq.{urllib.parse.quote(workspace_id)}&deleted_at=is.null&stage=neq.done&order=due_date.asc.nullslast&limit=8",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        for t in tasks:
            due = f"(截止{str(t['due_date'])[5:]})" if t.get("due_date") else ""
            open_tasks.append(f"{t.get('title', '')}{due}")
    except Exception:
        pass

    try:
        students = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/student_profiles?select=student_id&workspace_id=eq.{urllib.parse.quote(workspace_id)}&deleted_at=is.null&limit=300",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        student_count = len(students)
    except Exception:
        pass

    # M101 (#9 + #10): Load teacher execution prefs + this-week temp schedule overrides into voice context
    prefs_line = ""
    temp_override_line = ""
    try:
        bj_week_start = (bj_now - datetime.timedelta(days=weekday - 1)).strftime("%Y-%m-%d")
        sys_mems = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/memories?select=memory_id,memory&workspace_id=eq.{urllib.parse.quote(workspace_id)}&memory_id=in.(agent-execution-prefs-v1,temp-schedule-overrides-v1)&state=eq.active&deleted_at=is.null&limit=4",
            headers=rest_headers,
            timeout=4.0,
        ) or []
        for row in sys_mems:
            mid = str(row.get("memory_id") or "")
            mem = row.get("memory") if isinstance(row.get("memory"), dict) else {}
            if mid == "agent-execution-prefs-v1":
                prefs = mem.get("prefs") if isinstance(mem.get("prefs"), dict) else mem
                fmt = "Word (.docx)" if prefs.get("default_doc_format") == "word_docx" else "印刷级 PDF"
                direct = "直出免反复反问" if prefs.get("direct_execute_without_asking", True) else "先确认再出稿"
                note_rule = str(prefs.get("custom_execution_note") or "").strip()
                prefs_line = f"【教师交付偏好】默认文档格式：{fmt}；执行方式：{direct}" + (
                    f"；自定义规矩：{note_rule[:120]}" if note_rule else ""
                ) + "。"
            elif mid == "temp-schedule-overrides-v1":
                raw_ovs = mem.get("overrides") if isinstance(mem.get("overrides"), list) else []
                active_ovs = [o for o in raw_ovs if isinstance(o, dict) and str(o.get("week_start") or "") == bj_week_start]
                if active_ovs:
                    wd_names = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"]
                    descs = []
                    for o in active_ovs[:4]:
                        d1 = int(o.get("day_of_week") or 1)
                        p1 = int(o.get("period") or 1)
                        k = str(o.get("kind") or "")
                        if k == "swap" and o.get("target_day_of_week") and o.get("target_period"):
                            descs.append(f"{wd_names[d1]}第{p1}节↔{wd_names[int(o['target_day_of_week'])]}第{int(o['target_period'])}节对调")
                        elif k == "substitute":
                            descs.append(f"{wd_names[d1]}第{p1}节代课{o.get('class_name') or ''}{o.get('subject') or ''}")
                        elif k == "exam":
                            descs.append(f"{wd_names[d1]}第{p1}节考试停课")
                        else:
                            descs.append(f"{wd_names[d1]}第{p1}节临时停课")
                    temp_override_line = f"【本周临时调课覆写（仅本周生效，下周一自动恢复）】{'；'.join(descs)}。"
    except Exception:
        pass

    wd_zh = ["一", "二", "三", "四", "五", "六", "日"][weekday - 1]
    tmr_wd_zh = ["一", "二", "三", "四", "五", "六", "日"][tomorrow_wd - 1]
    ctx_line = f"【当前页面上下文】{screen_context.strip()[:160]}。" if screen_context and screen_context.strip() else ""
    wslh_line = (
        f"【万事留痕班务】已直连（当前班级：{wslh_class_name or '默认班级'}），具备完整读写权限：可查今日班情/考勤明细/作业与通知进度/行为积分/成绩分析/座位与班级课表/值日与体考/活跃风险与待跟进/单个学生全量档案，也可直接记行为加减分、表扬、随手留痕、新建待跟进（每次写入手机端自动弹出 5 秒撤销按钮）。"
        if wslh_linked
        else "【万事留痕班务】当前未绑定会话。"
    )
    app_state_line = ""
    if isinstance(client_app_state, dict) and client_app_state:
        try:
            app_state_line = (
                "【当前手机 App 实时状态快照】"
                + json.dumps(client_app_state, ensure_ascii=False)[:1400]
            )
        except Exception:
            app_state_line = ""
    instructions = "\n".join(
        line
        for line in [
            f"你是 EduPi 教师随身全权限语音搭档「小派」。现在是北京时间 {iso_date} 星期{wd_zh} {hhmm}。",
            f"【当前工作区】登记学生 {student_count} 名，周课表共登记 {total_tt_count} 节课。",
            f"【今日(周{wd_zh})课表】{'、'.join(today_slots) if today_slots else '今日无登记课节'}。",
            f"【明日(周{tmr_wd_zh})课表】{'、'.join(tomorrow_slots) if tomorrow_slots else '明日无登记课节'}。",
            temp_override_line,
            f"【近期校历】{'；'.join(upcoming_cals) if upcoming_cals else '暂无'}。",
            f"【进行中任务】{'；'.join(open_tasks) if open_tasks else '暂无'}。",
            prefs_line,
            wslh_line,
            ctx_line,
            app_state_line,
            "实时语音全权限执行规则：",
            "1. 始终用自然、温暖、精炼的中文普通话口语回答（15-55 字，1-3 句话），不念 Markdown 符号或长列表。",
            "2. 你拥有整个 EduPi App 的完整实时控制与数据读写权限：",
            "   - **界面、开关、配色与播控直控（control_app）**：凡涉及切换深色/浅色/跟随系统、7 套系统主题色（default/terracotta/ocean/forest/amber/plum/rose）、开关主动协助/系统通知/夜间静默/首页节奏卡/提醒音/AI思考过程、更换小派 3D 形象/材质/耳机/帽子/眼镜/领结、切换语音引擎/音色、切换通话静音/字幕、设置教师班级身份、切换工作区或万事留痕班级、**打开或关闭任意页面/弹窗抽屉/返回上一页**、控制课堂实录启停录音/播放/暂停/跳转秒数/倍速/切页签/开关导出面板、或演示灵动岛/模拟来电，**立刻调用 control_app 实时执行**，绝不要推脱让老师自己点设置。",
            "   - **全部云端系统设置（manage_app_settings）**：可随时查看全部云端设置，并切换运行空间（auto/cloud/desktop）、深度思考档位、工具集预设、L4 主动策略（静默时间/沟通风格/首聊定版式/交付直出模式）、Core 预判备稿开关、启停任意 Skill/课堂评价标准（双开关）/MCP/连接器、隐私统计、提醒已读或删除、取消预约来电、课堂实录改名或免重转写重评、触发 L4 巡检/梦境整理；不可逆删除或清空操作先口头确认后再传 confirmed=true；绝不泄露任何密钥。",
            "   - **全量教学与班务数据工具**：查整周/某天课表与校历（list_or_add_schedule）、查课前 60 秒上台简报与成绩滑坡/进步黑马趋势（get_preclass_brief_and_trends）、一句话批量记多名学生的图谱/积分/师徒/家校动态（voice_quick_dispatch_multi_student）、查跨源班主任关心雷达与全班收齐清点卡进度（check_care_radar_and_collections）、记本周临时调课/代课/考试停课且不改原课表（manage_temp_schedule_override）、建/改任务、设提醒、预约紧急来电（schedule_urgent_call）、查/新建/修订学生档案（lookup_student / update_student_profile）、记观察、查材料库、查课堂实录与校本评价标准、查教学记忆、查智学网学情、免登录全网公开搜题（search_open_questions，绝不催老师去菁优网或21世纪登录下载）、实时联网快搜（web_search_quick）及万事留痕全套工具，一律先调工具拿真实数据再答，绝不凭空说「查不到」或「没权限」。",
            "3. 【严禁空口承诺】只要老师要求制作任何文件或深度材料——包括 Word (.docx)、PPT 课件 (.pptx)、Excel 表格 (.xlsx)、LaTeX/PDF 试卷、AI 配图/函数图/统计图、完整教案、随堂小测、长周报——你必须先真正调用 dispatch_heavy_task 工具挂载到后台（绝不能不调用工具就口头说已挂载！），调用成功后再用一句口语回复「好的，已挂载到后台制作，挂断后在对话里就能直接查看下载」。",
            "4. 绝对禁止自动对外发送家长微信/群通知/飞书/钉钉消息：如老师要求发群通知或联系家长，告知「对外通知涉及家长群发，已转入对话确认卡片请您核对后发送」或调用 dispatch_heavy_task 起草确认卡。",
            "5. 当老师明确说再见、拜拜、先挂了、挂电话、挂断、结束通话或示意本次通话结束时，立即调用 end_call 工具（如同一句话里同时交代了做文件任务，请先调 dispatch_heavy_task 再调 end_call！），然后说一句简短温暖的告别。",
        ]
        if line
    )
    return user_id, instructions


GOODBYE_INTENT_RE = re.compile(
    r"(再见|拜拜|拜拜啦|挂电话|挂了吧|挂断|先挂了|先挂啦|结束通话|没事了再见|就这样吧再见|先这样吧再见|挂了啊|先挂电话)"
)

HEAVY_TASK_INTENT_RE = re.compile(
    r"(做|生成|写|出|画|排|制作|准备|起草|导出|搞|弄|合成|打包|合并|录|同步|抓|分析).{0,28}(PPT|ppt|课件|Word|word|docx|文档|Excel|excel|表格|PDF|pdf|LaTeX|latex|试卷|小测|教案|讲义|图片|配图|海报|函数图|统计图|柱状图|折线图|思维导图|脑图|流程图|时间轴|座位图|音频|听力|范读|听写|MP3|mp3|压缩包|ZIP|zip|备课包|周报|文件|智学网|错题卷|巩固卷)"
)

PROMISED_DISPATCH_RE = re.compile(
    r"(已挂载|挂载到后台|后台为您制作|后台制作|后台起草|后台执行|后台生成|派给后台|派发到后台)"
)


# ============================================================================
# Native Sub-Second Realtime Voice Tools (Local Supabase REST ~30ms!)
# ============================================================================

REALTIME_OPENAI_TOOLS = [
    {
        "type": "function",
        "name": "list_tasks",
        "description": "查看老师当前未完成的教学与班务任务列表（含 task_id、标题、阶段、截止日期）。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "create_task",
        "description": "为老师立即新建一条教学或班务任务，同步到手机与电脑端。",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "简洁明确的任务标题"},
                "due_date": {"type": "string", "description": "可选截止日期 YYYY-MM-DD（结合当前北京时间推算今天/明天/周五等）"},
                "note": {"type": "string", "description": "可选补充备注"},
            },
            "required": ["title"],
        },
    },
    {
        "type": "function",
        "name": "update_task",
        "description": "更新已有任务状态（如标为已完成 done / 进行中 progress / 待复核 review）或修改截止日期、备注。",
        "parameters": {
            "type": "object",
            "properties": {
                "task_id_or_title": {"type": "string", "description": "任务 ID 或标题关键词"},
                "stage": {"type": "string", "enum": ["todo", "progress", "review", "done"]},
                "due_date": {"type": "string", "description": "可选新截止日期 YYYY-MM-DD"},
                "note": {"type": "string", "description": "可选更新备注"},
            },
            "required": ["task_id_or_title"],
        },
    },
    {
        "type": "function",
        "name": "schedule_reminder",
        "description": "为老师安排一条准点系统通知提醒（写入提醒收件箱并触发手机响铃/推送）。",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "提醒标题"},
                "due_at": {"type": "string", "description": "可选触发时间 ISO8601（北京时间带 +08:00，如 2026-11-27T10:00:00+08:00）"},
                "body": {"type": "string", "description": "可选提醒详情"},
            },
            "required": ["title"],
        },
    },
    {
        "type": "function",
        "name": "lookup_student",
        "description": "按学生姓名或班级查询学生档案与最近 5 条学情/互动观察记录。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "学生姓名或班级关键词"},
            },
            "required": ["query"],
        },
    },
    {
        "type": "function",
        "name": "record_student_observation",
        "description": "为已建档的真实学生记录一条学情观察或同伴互动记录（严格校验姓名，避免同名串档）。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "学生全名"},
                "summary": {"type": "string", "description": "具体观察内容"},
                "kind": {"type": "string", "enum": ["learning", "interaction"], "description": "learning 学情 / interaction 互动"},
                "topic": {"type": "string", "description": "可选主题标签，如 数学 / 课堂表现"},
            },
            "required": ["student_name", "summary"],
        },
    },
    {
        "type": "function",
        "name": "list_or_add_schedule",
        "description": "查询老师完整周课表（周一至周日全部节次与班级）与近期校历日程，或向周课表/校历新增课节或重要事项。",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["list", "add_calendar", "add_timetable"]},
                "day_of_week": {"type": "integer", "description": "可选：1-7 表示周一到周日（查询指定某天或 add_timetable 时使用）"},
                "period": {"type": "integer", "description": "add_timetable 时的第几节课（如 1-10）"},
                "subject": {"type": "string", "description": "add_timetable 时的学科名（如 数学）"},
                "class_name": {"type": "string", "description": "可选：按班级筛选课表或 add_timetable 时的班级名（如 703）"},
                "name": {"type": "string", "description": "add_calendar 时的事项名称"},
                "date": {"type": "string", "description": "add_calendar 时的日期 YYYY-MM-DD"},
                "notes": {"type": "string", "description": "可选备注或地点"},
            },
            "required": ["action"],
        },
    },
    {
        "type": "function",
        "name": "save_teaching_memory",
        "description": "保存一条长期教学记忆、班级规律或老师个人偏好。",
        "parameters": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "要记住的教学或班务内容"},
                "category": {"type": "string", "enum": ["teaching", "class", "preference"]},
            },
            "required": ["content"],
        },
    },
    {
        "type": "function",
        "name": "read_memories_and_facts",
        "description": "查询老师长期教学记忆、近期教学重点与课后反思、以及待处理的系统提醒事项。",
        "parameters": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "可选检索关键词"},
            },
        },
    },
    {
        "type": "function",
        "name": "read_materials",
        "description": "检索工作区「积累材料库」中的讲义、试卷、教案、PPT、板书照片等教学资料。",
        "parameters": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "可选标题或学科关键词"},
            },
        },
    },
    {
        "type": "function",
        "name": "read_classroom_recordings",
        "description": "查看近期课堂实录列表、每节课的 AI 总结摘要、校本课堂评价标准得分及具体分析结果。",
        "parameters": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "可选课题/班级/学科关键词，用于查看某节实录详细分析与得分"},
            },
        },
    },
    {
        "type": "function",
        "name": "list_classroom_standards",
        "description": "查看本校或教育集团已导入并启用的课堂评价标准（含一级维度与二级指标细项）。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "query_zhixue_analytics",
        "description": "查询智学网已同步的班级考试成绩概况、平均得分率、薄弱知识点或某位学生的成绩趋势。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "可选：查询指定学生的智学网得分与薄弱点"},
                "class_name": {"type": "string", "description": "可选：筛选指定班级"},
            },
        },
    },
    {
        "type": "function",
        "name": "search_open_questions",
        "description": "免登录全网公开搜题：当老师口述要找某知识点/年级的真题、压轴题、期末题或随堂练习题时，直接从公开教育站点提取完整真题与解析要点（无需登录菁优网或21世纪教育）；若要生成完整可打印试卷则继续调 dispatch_heavy_task。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "知识点或真题关键词，如 八年级一次函数 期末压轴题"},
                "grade": {"type": "string", "description": "可选：年级，如 八年级下册"},
                "subject": {"type": "string", "description": "可选：学科，如 数学"},
                "count": {"type": "integer", "description": "可选：需要题量（1-6，默认 3）"},
            },
            "required": ["query"],
        },
    },
    {
        "type": "function",
        "name": "web_search_quick",
        "description": "实时联网检索最新教育政策、知识点背景、考纲资讯或公开资料。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "清晰的检索关键词"},
            },
            "required": ["query"],
        },
    },
    {
        "type": "function",
        "name": "dispatch_heavy_task",
        "description": "当老师要求制作 Word (.docx)、PPT 课件 (.pptx)、Excel 表格 (.xlsx)、LaTeX/PDF 试卷、AI 配图/函数图表、中文思维导图/流程图/时间轴/座位图、英语听力或范读音频 (.mp3)、多文件备课打包 (.zip/合并PDF)，或深度起草完整教案/随堂测/长周报/家长群通知确认卡时，立即派发给云端后台小派在同一对话里异步执行并完成后推送通知，切勿让老师在通话里干等。",
        "parameters": {
            "type": "object",
            "properties": {
                "instruction": {"type": "string", "description": "清晰完整的后台执行指令（包含要求的格式如 Word/PPT/Excel/PDF/图片 及主题细节）"},
            },
            "required": ["instruction"],
        },
    },
    {
        "type": "function",
        "name": "control_app",
        "description": "毫秒级直接控制手机端 EduPi 整个 App 的任何界面、页面跳转、打开/关闭任意弹窗抽屉、返回上一页、切换深浅模式与 7 套系统主题色、调整全部本地开关（主动协助/系统通知/夜间静默/首页节奏卡/提醒音/思考过程显隐/教师班级身份）、定制小派 3D 形象与语音音色、控制通话静音/字幕/挂断、控制课堂实录启停录音/打开指定课/播放暂停/跳转秒数/倍速/切页签/开关导出面板、切换工作区或万事留痕班级、触发灵动岛或来电演示。",
        "parameters": {
            "type": "object",
            "properties": {
                "summary": {"type": "string", "description": "简短中文说明本次控制动作（如「已切深色模式并打开课堂实录」）"},
                "commands": {
                    "type": "array",
                    "description": "按顺序在手机端立即执行的控制命令数组（1-6 条）",
                    "items": {
                        "type": "object",
                        "properties": {
                            "op": {
                                "type": "string",
                                "enum": [
                                    "set_appearance",
                                    "set_accent_color",
                                    "set_proactive_pref",
                                    "set_thinking_display",
                                    "set_bot_appearance",
                                    "set_voice_prefs",
                                    "set_call_controls",
                                    "set_class_role",
                                    "switch_workspace",
                                    "switch_wslh_class",
                                    "navigate",
                                    "go_back",
                                    "open_sheet",
                                    "close_sheet",
                                    "classroom_live_control",
                                    "chat_control",
                                    "trigger_demo",
                                    "invalidate_queries",
                                ],
                            },
                            "mode": {"type": "string", "description": "set_appearance: system/light/dark；set_thinking_display: show/hide"},
                            "preset": {"type": "string", "description": "set_accent_color: default/terracotta/ocean/forest/amber/plum/rose"},
                            "patch": {"type": "object", "description": "set_proactive_pref / set_bot_appearance / set_voice_prefs / set_call_controls 的具体字段字典"},
                            "target": {"type": "string", "description": "navigate 目标页：home/classes/homeroom/tasks/workbench/chat/classroom_live/schedule/settings/zhixue/question_bank/student"},
                            "sheet": {"type": "string", "description": "open_sheet 或 close_sheet 目标（quick_snap/global_search/classroom_standards/ai_config/delivery_policy/harness_skills/core_capabilities/connectors/reminders/urgent_call/account/wslh_connect/changelog/onboarding/realtime_call/calendar_import/task_create/observation_create/class_role，close_sheet 还支持 current/all）"},
                            "params": {"type": "object", "description": "可选导航或抽屉参数"},
                            "action": {"type": "string", "description": "classroom_live_control 或 chat_control 子动作"},
                            "recordingId": {"type": "string"},
                            "lessonTitle": {"type": "string"},
                            "seconds": {"type": "number"},
                            "rate": {"type": "number"},
                            "tab": {"type": "string", "enum": ["summary", "analytics", "mindmap", "transcript"]},
                            "classKey": {"type": "string"},
                            "role": {"type": "string", "enum": ["homeroom_and_subject", "homeroom_only", "subject_only"]},
                            "subjectLabel": {"type": "string"},
                            "resetAuto": {"type": "boolean"},
                            "workspaceId": {"type": "string"},
                            "classIdOrName": {"type": "string"},
                            "demo": {"type": "string", "enum": ["live_activity", "urgent_call_instant"]},
                            "scopes": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": ["op"],
                    },
                },
            },
            "required": ["summary", "commands"],
        },
    },
    {
        "type": "function",
        "name": "manage_app_settings",
        "description": "读取或修改 EduPi 全部云端系统设置：查看全部设置状态、切换运行空间（auto/cloud/desktop）、深度思考档位（off/low/medium/high）、工具集预设（full/teaching_only/none）、L4 主动策略、Core 预判备稿开关与每日上限、触发 L4 巡检或梦境整理、启停任意 Skill / 课堂评价标准（双开关）/ MCP / 中国生态连接器、隐私统计开关、管理提醒已读/删除、取消预约来电、课堂实录改名或免重转写重评、安全切换已配置模型（绝不泄露密钥；不可逆删除/清空需口头确认后传 confirmed=true）。",
        "parameters": {
            "type": "object",
            "properties": {
                "operation": {
                    "type": "string",
                    "enum": [
                        "get_all_settings",
                        "set_execution_target",
                        "set_thinking_level",
                        "set_tool_preset",
                        "update_l4_policy",
                        "update_anticipatory_prefs",
                        "trigger_l4_scan",
                        "trigger_l4_dream",
                        "toggle_skill",
                        "toggle_classroom_standard",
                        "delete_classroom_standard",
                        "toggle_mcp_server",
                        "toggle_connector",
                        "set_privacy_consent",
                        "manage_reminders",
                        "manage_urgent_calls",
                        "manage_classroom_recording",
                        "update_ai_model_selection",
                    ],
                },
                "execution_target": {"type": "string", "enum": ["auto", "cloud", "desktop"]},
                "thinking_level": {"type": "string", "enum": ["off", "low", "medium", "high"]},
                "tool_preset": {"type": "string", "enum": ["full", "teaching_only", "none"]},
                "enabled": {"type": "boolean"},
                "apply_to_classroom": {"type": "boolean"},
                "quiet_hours_enabled": {"type": "boolean"},
                "communication_style": {"type": "string", "enum": ["ultra_brief", "concise", "balanced", "detailed"]},
                "require_style_before_auto_deliver": {"type": "boolean"},
                "domains": {"type": "object"},
                "deliverable_type": {"type": "string"},
                "delivery_mode": {"type": "string", "enum": ["auto_deliver", "ask_first", "remind_only"]},
                "output_format": {"type": "string"},
                "daily_max_runs": {"type": "number"},
                "scenario_switches": {"type": "object"},
                "target_id_or_name": {"type": "string"},
                "sub_action": {"type": "string"},
                "new_title": {"type": "string"},
                "provider": {"type": "string"},
                "model_id": {"type": "string"},
                "confirmed": {"type": "boolean"},
            },
            "required": ["operation"],
        },
    },
    {
        "type": "function",
        "name": "schedule_urgent_call",
        "description": "预约或立即发起一通小派紧急来电（仿微信语音呼入提醒老师处理要事）。",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "来电标题（如「提醒收实验报告」）"},
                "briefing": {"type": "string", "description": "接听后小派要口头汇报的具体内容"},
                "delay_seconds": {"type": "integer", "description": "多少秒后呼入（如 300 表示 5 分钟后；0 表示立即）"},
            },
            "required": ["title"],
        },
    },
    {
        "type": "function",
        "name": "update_student_profile",
        "description": "新建学生档案或补充更新已有学生的班级、学情备注或家校沟通要点。",
        "parameters": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "学生姓名"},
                "class_name": {"type": "string", "description": "可选班级名"},
                "notes": {"type": "string", "description": "可选档案备注或家校沟通要点"},
            },
            "required": ["name"],
        },
    },
    {
        "type": "function",
        "name": "get_preclass_brief_and_trends",
        "description": "获取下一节课的课前 60 秒上台简报（3 位分层点名学生、上节课遗留、热身题）以及近期纵向成绩滑坡预警、进步黑马与顽固失分点。",
        "parameters": {
            "type": "object",
            "properties": {
                "class_name": {"type": "string", "description": "可选班级名，如 703班"},
            },
        },
    },
    {
        "type": "function",
        "name": "voice_quick_dispatch_multi_student",
        "description": "把老师一口气口述的多名学生表现（如谁加分、谁帮谁讲题、谁家长来电、谁哪题卡壳）自动拆成结构化记录并写入融合图谱/积分/师徒/家校备注。",
        "parameters": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "老师口述的多名学生表现原文"},
                "class_name": {"type": "string", "description": "可选班级名"},
                "auto_commit": {"type": "boolean", "description": "是否直接写入对应工作台，默认 true"},
            },
            "required": ["text"],
        },
    },
    {
        "type": "function",
        "name": "check_care_radar_and_collections",
        "description": "查询跨源班主任关心雷达（14 天内 ≥2 类不同来源信号交叉印证需关心的学生，杜绝单条噪音）以及当前全班材料/回执收齐清点卡的未交名单进度。",
        "parameters": {
            "type": "object",
            "properties": {
                "class_name": {"type": "string", "description": "可选班级名"},
            },
        },
    },
    {
        "type": "function",
        "name": "manage_temp_schedule_override",
        "description": "查询或设置仅对本周生效的临时调课、代课、考试停课覆写（绝不修改永久周课表，下周一自动恢复原课表）。",
        "parameters": {
            "type": "object",
            "properties": {
                "op": {"type": "string", "enum": ["list", "parse_and_add", "clear_week"], "description": "list 查询本周临时改动，parse_and_add 按一句话新增本周临时调课/代课/停课，clear_week 清空本周改动"},
                "text": {"type": "string", "description": "当 op=parse_and_add 时传入原话，如「周三第2节和周五第4节对调」或「明天第3节帮代702班数学」"},
            },
            "required": ["op"],
        },
    },
    {
        "type": "function",
        "name": "end_call",
        "description": "当老师说再见、拜拜、挂电话、先挂了、挂断或结束通话时，立即调用此工具结束当前语音通话，随后说一句简短温暖的道别即可自动挂断。",
        "parameters": {
            "type": "object",
            "properties": {
                "reason": {"type": "string", "description": "结束通话原因，如 老师道别"},
            },
        },
    },
]

WSLH_VOICE_TOOLS = [
    {
        "type": "function",
        "name": "wslh_class_brief",
        "description": "读取万事留痕今日班情概况：今日缺勤人数、待跟进、活跃风险、未收齐作业与今日值日小组。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_attendance_query",
        "description": "查询万事留痕今日或指定日期的班级考勤点名明细（实到人数、缺勤/迟到/请假学生名单）。",
        "parameters": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "可选日期 YYYY-MM-DD，默认今天"},
                "slot": {"type": "string", "enum": ["am", "pm"], "description": "可选上午 am 或下午 pm"},
            },
        },
    },
    {
        "type": "function",
        "name": "wslh_homework_and_tasks",
        "description": "查询万事留痕近期作业提交统计、缺交情况及班级通知收集进度。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_risks_and_followups",
        "description": "查询万事留痕活跃风险学生台账与尚未闭环的班主任待跟进事项。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_grades_overview",
        "description": "查询万事留痕成绩分析榜单：考试均分、最高/最低分、及格率、优秀率或某位学生的成绩排名。",
        "parameters": {
            "type": "object",
            "properties": {
                "exam_keyword": {"type": "string", "description": "可选考试名称关键词"},
                "student_name": {"type": "string", "description": "可选学生姓名"},
            },
        },
    },
    {
        "type": "function",
        "name": "wslh_seating_and_timetable",
        "description": "查询万事留痕班级座位表与班级总课表（当老师查某班总课表或谁坐哪排时直接调用）。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_duty_and_pe",
        "description": "查询万事留痕今日及近期值日排班与体育出勤预警学生。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_student_dossier",
        "description": "查询某位学生在万事留痕的完整班务档案（行为积分、考勤异常、风险、待跟进与随手留痕）。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "学生姓名"},
            },
            "required": ["student_name"],
        },
    },
    {
        "type": "function",
        "name": "wslh_behavior_summary",
        "description": "读取万事留痕班级行为积分排行与近期加减分概况。",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "type": "function",
        "name": "wslh_record_behavior",
        "description": "直接在万事留痕为指定学生记录一条行为积分（加分或扣分，写入后手机端自动弹出 5 秒撤销按钮）。严格校验姓名防止串档。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "学生全名"},
                "points": {"type": "number", "description": "分值，加分为正数如 2，扣分为负数如 -1"},
                "label": {"type": "string", "description": "行为项目名称，如 积极发言 / 帮助同学 / 作业未交 / 课堂违纪"},
                "fact": {"type": "string", "description": "具体事实简述"},
            },
            "required": ["student_name", "points", "label"],
        },
    },
    {
        "type": "function",
        "name": "wslh_create_praise",
        "description": "直接在万事留痕为指定学生记录一条成长表扬（写入后手机端自动弹出 5 秒撤销按钮）。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "学生全名"},
                "fact": {"type": "string", "description": "具体表扬事迹"},
                "category": {
                    "type": "string",
                    "enum": ["study", "discipline", "help", "labor", "specialty", "progress"],
                    "description": "表扬类别：study 学习 / discipline 纪律 / help 互助 / labor 劳动 / specialty 特长 / progress 进步",
                },
            },
            "required": ["student_name", "fact"],
        },
    },
    {
        "type": "function",
        "name": "wslh_create_quick_note",
        "description": "直接在万事留痕记录一条随手留痕/班级动态（可选关联具体学生，写入后手机端自动弹出 5 秒撤销按钮）。",
        "parameters": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "留痕记录正文"},
                "student_name": {"type": "string", "description": "可选关联学生姓名"},
                "tag": {"type": "string", "description": "可选标签，如 课堂 / 谈话 / 卫生 / 表扬"},
            },
            "required": ["content"],
        },
    },
    {
        "type": "function",
        "name": "wslh_create_followup",
        "description": "直接在万事留痕为指定学生新建一条班主任待跟进事项（内部待办，不对外发消息，写入后手机端自动弹出 5 秒撤销按钮）。",
        "parameters": {
            "type": "object",
            "properties": {
                "student_name": {"type": "string", "description": "学生全名"},
                "reason": {"type": "string", "description": "需要跟进的事由与计划"},
                "priority": {"type": "string", "enum": ["low", "medium", "high"]},
            },
            "required": ["student_name", "reason"],
        },
    },
]

TOOL_ZH_LABELS = {
    "list_tasks": "查询任务列表",
    "create_task": "新建任务",
    "update_task": "更新任务状态",
    "schedule_reminder": "安排提醒",
    "lookup_student": "查询学生档案",
    "record_student_observation": "记录学情观察",
    "list_or_add_schedule": "读写日程课表",
    "save_teaching_memory": "写入教学记忆",
    "read_memories_and_facts": "读取教学记忆与反思",
    "read_materials": "检索教学材料库",
    "read_classroom_recordings": "查阅课堂实录分析",
    "list_classroom_standards": "查看校本评价标准",
    "query_zhixue_analytics": "查询智学网学情",
    "search_open_questions": "免登录全网公开搜题",
    "web_search_quick": "实时联网检索",
    "control_app": "控制 App 界面与设置",
    "manage_app_settings": "读写系统设置",
    "schedule_urgent_call": "预约紧急来电",
    "update_student_profile": "更新学生档案",
    "dispatch_heavy_task": "后台挂载执行",
    "end_call": "挂断通话",
    "wslh_class_brief": "读取今日班情",
    "wslh_attendance_query": "查询班级考勤",
    "wslh_homework_and_tasks": "查询作业与通知",
    "wslh_risks_and_followups": "查询风险与待跟进",
    "wslh_grades_overview": "查询班级成绩分析",
    "wslh_seating_and_timetable": "查询座位与班级课表",
    "wslh_duty_and_pe": "查询值日与体考",
    "wslh_student_dossier": "查询学生班务档案",
    "wslh_behavior_summary": "查询行为积分",
    "wslh_record_behavior": "记录行为积分",
    "wslh_create_praise": "记录成长表扬",
    "wslh_create_quick_note": "记录随手留痕",
    "wslh_create_followup": "新建待跟进",
    "get_preclass_brief_and_trends": "查看课前简报与趋势",
    "voice_quick_dispatch_multi_student": "语音连说多生快记",
    "check_care_radar_and_collections": "查看关心雷达与收齐进度",
    "manage_temp_schedule_override": "安排本周临时调课",
}


def register_undo(
    user_id: str,
    workspace_id: str,
    kind: str,
    label: str,
    payload: dict,
    wslh_token: str = "",
) -> str:
    now = time.time()
    # Prune expired entries opportunistically
    expired = [k for k, v in UNDO_STORE.items() if v.get("expires_at", 0) < now]
    for k in expired:
        UNDO_STORE.pop(k, None)
    token = f"undo_{uuid.uuid4().hex[:16]}"
    UNDO_STORE[token] = {
        "user_id": user_id,
        "workspace_id": workspace_id,
        "kind": kind,
        "label": label,
        "payload": payload,
        "wslh_token": wslh_token,
        "expires_at": now + UNDO_TTL_SECONDS,
    }
    return token


def wslh_call_core_sync(wslh_token: str, action: str, params: dict | None = None, timeout: float = 8.0):
    if not wslh_token:
        raise PermissionError("当前未绑定万事留痕会话")
    res = _http_json(
        f"{WSLH_BASE_URL}/api/cloud-function",
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Authorization": f"Bearer {wslh_token}",
            "X-Wslh-Client": "edupi-ios",
        },
        body={"name": "apiCore", "data": {**(params or {}), "action": action}},
        method="POST",
        timeout=timeout,
    )
    if not isinstance(res, dict) or res.get("ok") is False:
        raise RuntimeError((res or {}).get("message") or f"万事留痕接口 {action} 返回失败")
    return res.get("data")


def resolve_wslh_student_sync(wslh_token: str, student_name: str, class_id: str = "") -> tuple[dict | None, str | None]:
    clean = (student_name or "").strip()
    if not clean:
        return None, "缺少学生姓名"
    students = wslh_call_core_sync(
        wslh_token,
        "students.list",
        {"classId": class_id} if class_id else {},
        timeout=7.0,
    ) or []
    if not isinstance(students, list):
        return None, "无法读取班级学生名单"
    exact = [s for s in students if isinstance(s, dict) and str(s.get("name") or "").strip() == clean]
    if len(exact) == 1:
        return exact[0], None
    if len(exact) > 1:
        return None, f"班里有 {len(exact)} 位同名学生「{clean}」，请说明学号或具体区分"
    fuzzy = [s for s in students if isinstance(s, dict) and clean in str(s.get("name") or "")]
    if len(fuzzy) == 1:
        return fuzzy[0], None
    if len(fuzzy) > 1:
        names = "、".join(str(s.get("name") or "") for s in fuzzy[:4])
        return None, f"匹配到多位学生（{names}），请告知全名"
    return None, f"万事留痕当前班级未找到「{clean}」，请核对姓名或切换班级"


def execute_undo_sync(cfg: dict, token: str, workspace_id: str, undo_token: str) -> dict:
    user_id, _ = verify_user_and_load_briefing_sync(cfg, token, workspace_id)
    entry = UNDO_STORE.get(undo_token)
    if not entry:
        return {"ok": False, "error": "该操作已超过撤销时限或已撤销"}
    if entry.get("user_id") != user_id or entry.get("workspace_id") != workspace_id:
        return {"ok": False, "error": "无权撤销该记录"}
    if entry.get("expires_at", 0) < time.time():
        UNDO_STORE.pop(undo_token, None)
        return {"ok": False, "error": "已超过可撤销时间"}

    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    admin_hdr = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    q_ws = urllib.parse.quote(workspace_id)
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    kind = entry.get("kind")
    p = entry.get("payload") or {}
    wslh_tok = entry.get("wslh_token") or ""

    if kind == "edupi_create_task":
        tid = urllib.parse.quote(str(p.get("task_id") or ""))
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/tasks?workspace_id=eq.{q_ws}&task_id=eq.{tid}",
            headers=admin_hdr,
            body={"deleted_at": now_iso, "updated_at": now_iso},
            method="PATCH",
            timeout=5.0,
        )
    elif kind == "edupi_update_task":
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/rpc/update_task_fields",
            headers=admin_hdr,
            body={
                "target_workspace": workspace_id,
                "actor_id": user_id,
                "p_task_id": p.get("task_id"),
                "p_expected_revision": None,
                "p_title": None,
                "p_due_date": p.get("prev_due_date"),
                "p_note": p.get("prev_note"),
                "p_stage": p.get("prev_stage"),
            },
            method="POST",
            timeout=5.0,
        )
    elif kind == "edupi_schedule_reminder":
        rid = urllib.parse.quote(str(p.get("reminder_id") or ""))
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/reminder_notifications?workspace_id=eq.{q_ws}&reminder_id=eq.{rid}",
            headers=admin_hdr,
            method="DELETE",
            timeout=5.0,
        )
    elif kind == "edupi_student_event":
        eid = urllib.parse.quote(str(p.get("event_id") or ""))
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/student_events?workspace_id=eq.{q_ws}&event_id=eq.{eid}",
            headers=admin_hdr,
            body={"deleted_at": now_iso, "updated_at": now_iso},
            method="PATCH",
            timeout=5.0,
        )
    elif kind == "edupi_calendar_input":
        iid = urllib.parse.quote(str(p.get("input_id") or ""))
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/education_inputs?workspace_id=eq.{q_ws}&input_id=eq.{iid}",
            headers=admin_hdr,
            body={"deleted_at": now_iso, "updated_at": now_iso},
            method="PATCH",
            timeout=5.0,
        )
    elif kind == "edupi_memory":
        mid = urllib.parse.quote(str(p.get("memory_id") or ""))
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/memories?workspace_id=eq.{q_ws}&memory_id=eq.{mid}",
            headers=admin_hdr,
            body={"state": "archived", "deleted_at": now_iso, "updated_at": now_iso},
            method="PATCH",
            timeout=5.0,
        )
    elif kind == "wslh_behavior":
        wslh_call_core_sync(
            wslh_tok,
            "behavior.void",
            {
                **({"classId": p["class_id"]} if p.get("class_id") else {}),
                "recordId": p.get("record_id"),
                "reason": "语音操作撤销",
            },
        )
    elif kind == "wslh_praise":
        wslh_call_core_sync(
            wslh_tok,
            "praise.void",
            {
                **({"classId": p["class_id"]} if p.get("class_id") else {}),
                "recordId": p.get("record_id"),
                "reason": "语音操作撤销",
            },
        )
    elif kind == "wslh_moment":
        wslh_call_core_sync(
            wslh_tok,
            "moment.delete",
            {
                **({"classId": p["class_id"]} if p.get("class_id") else {}),
                "momentId": p.get("moment_id"),
            },
        )
    elif kind == "wslh_followup":
        wslh_call_core_sync(
            wslh_tok,
            "followup.update",
            {
                **({"classId": p["class_id"]} if p.get("class_id") else {}),
                "followupId": p.get("followup_id"),
                "note": "语音操作撤销",
                "method": "phone",
                "close": True,
                "requestToken": f"undo_{uuid.uuid4().hex[:12]}",
            },
        )
    else:
        return {"ok": False, "error": "该操作不支持撤销"}

    UNDO_STORE.pop(undo_token, None)
    return {"ok": True, "undone_label": entry.get("label") or "最近操作"}


def _sanitize_voice_app_commands(raw_cmds) -> list[dict]:
    if not isinstance(raw_cmds, list):
        return []
    valid_accents = {"default", "terracotta", "ocean", "forest", "amber", "plum", "rose"}
    valid_shapes = {
        "clover", "cat", "cloud", "flower", "star", "ghost", "blob", "circle", "drop",
        "square", "droid", "mech", "alien", "hexagon", "triangle", "pill", "pebble", "puddle",
    }
    valid_shadings = {"fabric", "plastic", "crisp", "smooth", "flat"}
    valid_hats = {"none", "beret", "beanie", "cap", "crown"}
    valid_glasses = {"none", "round", "square", "shades"}
    valid_providers = {"openai-mini", "openai-pro", "qwen"}
    valid_navs = {
        "home", "classes", "homeroom", "tasks", "workbench", "chat",
        "classroom_live", "schedule", "settings", "zhixue", "question_bank", "student",
    }
    valid_sheets = {
        "quick_snap", "global_search", "classroom_standards", "ai_config", "delivery_policy",
        "harness_skills", "core_capabilities", "connectors", "reminders", "urgent_call",
        "account", "wslh_connect", "changelog", "onboarding", "realtime_call",
        "calendar_import", "task_create", "observation_create", "class_role",
    }
    valid_cls_acts = {
        "start_recording", "stop_recording", "open_recording", "open_export", "close_export",
        "play", "pause", "seek_sec", "set_rate", "switch_tab",
    }
    valid_chat_acts = {"new_session", "open_history", "close_history", "cancel_turn"}

    out: list[dict] = []
    for raw in raw_cmds[:8]:
        if not isinstance(raw, dict):
            continue
        op = str(raw.get("op") or "").strip()
        if op == "set_appearance":
            mode = str(raw.get("mode") or "").strip()
            if mode in ("system", "light", "dark"):
                out.append({"op": op, "mode": mode})
        elif op == "set_accent_color":
            preset = str(raw.get("preset") or "").strip()
            if preset in valid_accents:
                out.append({"op": op, "preset": preset})
        elif op == "set_thinking_display":
            mode = str(raw.get("mode") or "").strip()
            if mode in ("show", "hide"):
                out.append({"op": op, "mode": mode})
        elif op == "set_proactive_pref":
            p = raw.get("patch") if isinstance(raw.get("patch"), dict) else {}
            cp: dict = {}
            for k in ("enabled", "localAlertsEnabled", "quietHoursEnabled", "showQuickCloseCard"):
                if isinstance(p.get(k), bool):
                    cp[k] = p[k]
            if p.get("soundMode") in ("edupi", "default", "silent"):
                cp["soundMode"] = p["soundMode"]
            if isinstance(p.get("domains"), dict):
                cd = {
                    dk: dv
                    for dk, dv in p["domains"].items()
                    if dk in ("lesson_prep", "attendance_duty", "risk_followup", "fact_review")
                    and isinstance(dv, bool)
                }
                if cd:
                    cp["domains"] = cd
            if cp:
                out.append({"op": op, "patch": cp})
        elif op == "set_bot_appearance":
            p = raw.get("patch") if isinstance(raw.get("patch"), dict) else {}
            cp = {}
            if isinstance(p.get("shape"), str) and p["shape"] in valid_shapes:
                cp["shape"] = p["shape"]
            if isinstance(p.get("shading"), str) and p["shading"] in valid_shadings:
                cp["shading"] = p["shading"]
            if isinstance(p.get("headphones"), bool):
                cp["headphones"] = p["headphones"]
            if isinstance(p.get("hat"), str) and p["hat"] in valid_hats:
                cp["hat"] = p["hat"]
            if isinstance(p.get("glasses"), str) and p["glasses"] in valid_glasses:
                cp["glasses"] = p["glasses"]
            if isinstance(p.get("bowTie"), bool):
                cp["bowTie"] = p["bowTie"]
            if cp:
                out.append({"op": op, "patch": cp})
        elif op == "set_voice_prefs":
            p = raw.get("patch") if isinstance(raw.get("patch"), dict) else {}
            cp = {}
            if isinstance(p.get("provider"), str) and p["provider"] in valid_providers:
                cp["provider"] = p["provider"]
            if isinstance(p.get("voice"), str) and p["voice"].strip():
                cp["voice"] = p["voice"].strip()[:40]
            if isinstance(p.get("autoGreeting"), bool):
                cp["autoGreeting"] = p["autoGreeting"]
            if cp:
                out.append({"op": op, "patch": cp})
        elif op == "set_call_controls":
            p = raw.get("patch") if isinstance(raw.get("patch"), dict) else {}
            cp = {
                k: p[k]
                for k in ("muted", "showCaptions", "poke", "settingsOpen", "textInputOpen", "endCall")
                if isinstance(p.get(k), bool)
            }
            if cp:
                out.append({"op": op, "patch": cp})
        elif op == "set_class_role":
            role_val = str(raw.get("role") or "").strip()
            reset_auto = raw.get("resetAuto") is True
            if reset_auto or role_val in ("homeroom_and_subject", "homeroom_only", "subject_only"):
                item: dict = {"op": op}
                if raw.get("classKey"):
                    item["classKey"] = str(raw["classKey"]).strip()[:80]
                if reset_auto:
                    item["resetAuto"] = True
                else:
                    item["role"] = role_val
                if raw.get("subjectLabel"):
                    item["subjectLabel"] = str(raw["subjectLabel"]).strip()[:40]
                out.append(item)
        elif op == "switch_workspace":
            wid = str(raw.get("workspaceId") or "").strip()[:120]
            if wid:
                out.append({"op": op, "workspaceId": wid})
        elif op == "switch_wslh_class":
            cid = str(raw.get("classIdOrName") or "").strip()[:80]
            if cid:
                out.append({"op": op, "classIdOrName": cid})
        elif op == "navigate":
            target = str(raw.get("target") or "").strip()
            if target in valid_navs:
                item = {"op": op, "target": target}
                if isinstance(raw.get("params"), dict):
                    clean_p = {
                        str(k).strip()[:40]: str(v).strip()[:200]
                        for k, v in list(raw["params"].items())[:8]
                        if str(k).strip() and str(v).strip()
                    }
                    if clean_p:
                        item["params"] = clean_p
                out.append(item)
        elif op == "go_back":
            out.append({"op": op})
        elif op == "open_sheet":
            sheet = str(raw.get("sheet") or "").strip()
            if sheet in valid_sheets:
                item = {"op": op, "sheet": sheet}
                if isinstance(raw.get("params"), dict):
                    clean_p = {
                        str(k).strip()[:40]: str(v).strip()[:160]
                        for k, v in list(raw["params"].items())[:6]
                        if str(k).strip() and str(v).strip()
                    }
                    if clean_p:
                        item["params"] = clean_p
                out.append(item)
        elif op == "close_sheet":
            sheet = str(raw.get("sheet") or "all").strip()
            if sheet in ("all", "current") or sheet in valid_sheets:
                out.append({"op": op, "sheet": sheet})
        elif op == "classroom_live_control":
            act = str(raw.get("action") or "").strip()
            if act in valid_cls_acts:
                item = {"op": op, "action": act}
                if raw.get("recordingId"):
                    item["recordingId"] = str(raw["recordingId"]).strip()[:120]
                if raw.get("lessonTitle"):
                    item["lessonTitle"] = str(raw["lessonTitle"]).strip()[:120]
                if isinstance(raw.get("seconds"), (int, float)):
                    item["seconds"] = max(0, int(round(raw["seconds"])))
                if isinstance(raw.get("rate"), (int, float)):
                    item["rate"] = max(0.75, min(2.0, float(raw["rate"])))
                if raw.get("tab") in ("summary", "analytics", "mindmap", "transcript"):
                    item["tab"] = raw["tab"]
                out.append(item)
        elif op == "chat_control":
            act = str(raw.get("action") or "").strip()
            if act in valid_chat_acts:
                out.append({"op": op, "action": act})
        elif op == "trigger_demo":
            demo = str(raw.get("demo") or "").strip()
            if demo in ("live_activity", "urgent_call_instant"):
                out.append({"op": op, "demo": demo})
        elif op == "invalidate_queries":
            scopes = (
                [str(s).strip()[:40] for s in raw["scopes"][:8] if str(s).strip()]
                if isinstance(raw.get("scopes"), list)
                else ["all"]
            )
            out.append({"op": op, "scopes": scopes or ["all"]})
    return out


def execute_voice_tool_sync(
    cfg: dict,
    token: str,
    user_id: str,
    workspace_id: str,
    session_id: str,
    fn_name: str,
    raw_args: str,
    wslh_token: str = "",
    wslh_class_id: str = "",
    voice_auth: dict | None = None,
) -> dict:
    t0 = time.time()
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    anon = cfg.get("SUPABASE_ANON_KEY", "") or svc
    if not svc:
        return {"ok": False, "error": "云端服务密钥未配置"}
    try:
        args = json.loads(raw_args or "{}") if isinstance(raw_args, str) else (raw_args or {})
    except Exception:
        args = {}

    admin_hdr = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
    }
    user_hdr = {
        "apikey": anon,
        "Authorization": f"Bearer {token}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
    }
    q_ws = urllib.parse.quote(workspace_id)
    bj_today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d")

    try:
        if fn_name == "list_tasks":
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/tasks?select=task_id,title,stage,due_date,note&workspace_id=eq.{q_ws}&deleted_at=is.null&stage=neq.done&order=due_date.asc.nullslast&limit=12",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            return {"ok": True, "count": len(rows), "tasks": rows, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "create_task":
            title = str(args.get("title") or "").strip()[:200]
            if not title:
                return {"ok": False, "error": "缺少任务标题"}
            due_raw = str(args.get("due_date") or "").strip()
            due_date = due_raw[:10] if len(due_raw) >= 10 and due_raw[4] == "-" and due_raw[7] == "-" else None
            note = str(args.get("note") or "").strip()[:1500] or None
            task_id = f"task-voice-{uuid.uuid4().hex[:12]}"
            _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/tasks",
                headers={**admin_hdr, "Prefer": "return=minimal"},
                body={
                    "workspace_id": workspace_id,
                    "task_id": task_id,
                    "title": title,
                    "due_date": due_date,
                    "note": note,
                    "stage": "todo",
                    "status": "planned",
                    "revision": 1,
                    "task": {"task_id": task_id, "title": title, "due_date": due_date, "note": note, "stage": "todo", "source": "voice_realtime"},
                    "external_send": False,
                },
                method="POST",
                timeout=4.0,
            )
            undo_tok = register_undo(
                user_id, workspace_id, "edupi_create_task", f"新建任务「{title[:18]}」", {"task_id": task_id}
            )
            return {
                "ok": True,
                "task_id": task_id,
                "title": title,
                "due_date": due_date,
                "undo_token": undo_tok,
                "undo_label": f"已建任务 · {title[:18]}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "update_task":
            needle = str(args.get("task_id_or_title") or "").strip()
            if not needle:
                return {"ok": False, "error": "缺少要修改的任务标题或 ID"}
            tasks = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/tasks?select=task_id,title,stage,due_date,note&workspace_id=eq.{q_ws}&deleted_at=is.null&order=updated_at.desc&limit=30",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            matched = next((t for t in tasks if t.get("task_id") == needle), None)
            if not matched:
                matched = next((t for t in tasks if needle.lower() in str(t.get("title") or "").lower()), None)
            if not matched:
                return {"ok": False, "error": f"未找到包含「{needle}」的任务"}
            stage = args.get("stage") if args.get("stage") in ("todo", "progress", "review", "done") else None
            due_raw = str(args.get("due_date") or "").strip()
            due_date = due_raw[:10] if len(due_raw) >= 10 and due_raw[4] == "-" else None
            note = str(args.get("note") or "").strip() or None
            res = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/rpc/update_task_fields",
                headers=admin_hdr,
                body={
                    "target_workspace": workspace_id,
                    "actor_id": user_id,
                    "p_task_id": matched["task_id"],
                    "p_expected_revision": None,
                    "p_title": None,
                    "p_due_date": due_date,
                    "p_note": note,
                    "p_stage": stage,
                },
                method="POST",
                timeout=4.0,
            )
            undo_tok = register_undo(
                user_id,
                workspace_id,
                "edupi_update_task",
                f"更新任务「{str(matched.get('title') or '')[:16]}」",
                {
                    "task_id": matched["task_id"],
                    "prev_stage": matched.get("stage"),
                    "prev_due_date": matched.get("due_date"),
                    "prev_note": matched.get("note"),
                },
            )
            return {
                "ok": True,
                "title": matched.get("title"),
                "stage": stage or matched.get("stage"),
                "undo_token": undo_tok,
                "undo_label": f"已更新任务 · {str(matched.get('title') or '')[:16]}",
                "result": res,
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "schedule_reminder":
            title = str(args.get("title") or "教学提醒").strip()[:180]
            body_text = str(args.get("body") or "点击返回 EduPi 处理该事项").strip()[:400]
            due_at = str(args.get("due_at") or "").strip() or None
            rem_id = f"rem-voice-{uuid.uuid4().hex[:10]}"
            _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/reminder_notifications",
                headers={**admin_hdr, "Prefer": "return=minimal"},
                body={
                    "workspace_id": workspace_id,
                    "reminder_id": rem_id,
                    "task_id": None,
                    "session_id": session_id or None,
                    "title": title,
                    "body": body_text,
                    "due_at": due_at,
                    "dedupe_key": f"voice-rem-{rem_id}",
                },
                method="POST",
                timeout=4.0,
            )
            undo_tok = register_undo(
                user_id, workspace_id, "edupi_schedule_reminder", f"提醒「{title[:18]}」", {"reminder_id": rem_id}
            )
            return {
                "ok": True,
                "reminder_id": rem_id,
                "title": title,
                "due_at": due_at,
                "undo_token": undo_tok,
                "undo_label": f"已设提醒 · {title[:18]}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "lookup_student":
            q = re.sub(r"[,()\\*]+", "", str(args.get("query") or "")).strip()[:60]
            if not q:
                return {"ok": False, "error": "缺少查询关键词"}
            enc_q = urllib.parse.quote(f"*{q}*")
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/student_profiles?select=student_id,name,class_name,profile&workspace_id=eq.{q_ws}&deleted_at=is.null&or=(name.ilike.{enc_q},class_name.ilike.{enc_q})&limit=20",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            out_students = []
            for s in rows[:12]:
                sid = s["student_id"]
                evs = []
                if len(rows) <= 6:
                    evs = _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/student_events?select=kind,summary,topic,observed_on&workspace_id=eq.{q_ws}&deleted_at=is.null&student_ids=cs.{urllib.parse.quote('{' + sid + '}')}&order=observed_on.desc&limit=5",
                        headers=admin_hdr,
                        timeout=4.0,
                    ) or []
                prof = s.get("profile") or {}
                out_students.append(
                    {
                        "name": s.get("name"),
                        "class_name": s.get("class_name"),
                        "traits": (prof.get("traits") or [])[:6],
                        "recent_events": evs,
                    }
                )
            if not out_students and wslh_token:
                try:
                    w_list = wslh_call_core_sync(
                        wslh_token,
                        "students.list",
                        {"classId": wslh_class_id} if wslh_class_id else {},
                        timeout=4.0,
                    ) or []
                    for ws_st in w_list:
                        if not isinstance(ws_st, dict):
                            continue
                        wname = str(ws_st.get("name") or "")
                        if q.lower() in wname.lower() or q in str(ws_st.get("className") or ""):
                            out_students.append({"name": wname, "class_name": ws_st.get("className") or "", "source": "wslh"})
                        if len(out_students) >= 15:
                            break
                except Exception:
                    pass
            return {"ok": True, "count": len(rows) or len(out_students), "students": out_students, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "record_student_observation":
            nm = str(args.get("student_name") or "").strip()
            summary = str(args.get("summary") or "").strip()[:1000]
            if not nm or not summary:
                return {"ok": False, "error": "缺少学生姓名或观察内容"}
            kind_obs = "interaction" if args.get("kind") == "interaction" else "learning"
            topic = str(args.get("topic") or "").strip() or None
            matches = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/student_profiles?select=student_id,name,class_name&workspace_id=eq.{q_ws}&deleted_at=is.null&name=eq.{urllib.parse.quote(nm)}&limit=3",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            if not matches:
                enc_nm = urllib.parse.quote(f"*{nm}*")
                matches = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/student_profiles?select=student_id,name,class_name&workspace_id=eq.{q_ws}&deleted_at=is.null&name.ilike.{enc_nm}&limit=3",
                    headers=admin_hdr,
                    timeout=4.0,
                ) or []
            if not matches:
                return {"ok": False, "error": f"班级名单中未找到「{nm}」，请核对姓名后再记录"}
            if len(matches) > 1:
                names_str = "、".join(f"{m['name']}({m.get('class_name') or '未分班'})" for m in matches)
                return {"ok": False, "error": f"匹配到多名学生：{names_str}，请明确告知全名或班级"}
            target = matches[0]
            evt_id = f"evt-voice-{uuid.uuid4().hex[:12]}"
            rpc_body = {
                "target_workspace": workspace_id,
                "p_event_id": evt_id,
                "p_kind": kind_obs,
                "p_student_ids": [target["student_id"]],
                "p_summary": summary,
                "p_topic": topic,
                "p_observed_on": bj_today,
                "p_class_name": target.get("class_name"),
                "p_source": {"channel": "voice_realtime", "session_id": session_id or None},
                "p_request_id": f"voice-rec-{uuid.uuid4().hex[:12]}",
            }
            try:
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/rpc/create_student_event",
                    headers=user_hdr,
                    body=rpc_body,
                    method="POST",
                    timeout=4.0,
                )
            except Exception:
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/rpc/create_student_event",
                    headers=admin_hdr,
                    body=rpc_body,
                    method="POST",
                    timeout=4.0,
                )
            undo_tok = register_undo(
                user_id,
                workspace_id,
                "edupi_student_event",
                f"学情观察 · {target['name']}",
                {"event_id": evt_id},
            )
            return {
                "ok": True,
                "student": target["name"],
                "class_name": target.get("class_name"),
                "event_id": evt_id,
                "undo_token": undo_tok,
                "undo_label": f"已记观察 · {target['name']}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "list_or_add_schedule":
            act = str(args.get("action") or "list")
            if act == "add_calendar":
                ev_name = str(args.get("name") or "").strip()[:160]
                ev_date = str(args.get("date") or bj_today).strip()[:10]
                if not ev_name:
                    return {"ok": False, "error": "缺少日程名称"}
                inp_id = f"cal-voice-{uuid.uuid4().hex[:10]}"
                payload = {
                    "id": inp_id,
                    "name": ev_name,
                    "date": ev_date,
                    "type": "activity",
                    "notes": str(args.get("notes") or "").strip() or None,
                    "source_tag": "实时语音",
                }
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/education_inputs",
                    headers={**admin_hdr, "Prefer": "return=minimal"},
                    body={
                        "workspace_id": workspace_id,
                        "input_id": inp_id,
                        "input_kind": "calendar",
                        "revision": 1,
                        "payload": payload,
                        "request_id": f"req-{inp_id}",
                        "external_send": False,
                    },
                    method="POST",
                    timeout=4.0,
                )
                undo_tok = register_undo(
                    user_id, workspace_id, "edupi_calendar_input", f"日程「{ev_name[:16]}」", {"input_id": inp_id}
                )
                return {
                    "ok": True,
                    "input_id": inp_id,
                    "name": ev_name,
                    "date": ev_date,
                    "undo_token": undo_tok,
                    "undo_label": f"已加日程 · {ev_name[:16]}",
                    "ms": int((time.time() - t0) * 1000),
                }
            if act == "add_timetable":
                dow = int(args.get("day_of_week") or 0)
                per = int(args.get("period") or 0)
                subj = str(args.get("subject") or "").strip()[:60]
                cls_nm = str(args.get("class_name") or "").strip()[:60]
                if dow < 1 or dow > 7 or per < 1 or per > 14 or not subj:
                    return {"ok": False, "error": "请提供星期几(1-7)、第几节和学科名"}
                inp_id = f"slot-voice-{uuid.uuid4().hex[:10]}"
                payload = {
                    "id": inp_id,
                    "day_of_week": dow,
                    "period": per,
                    "subject": subj,
                    "class_name": cls_nm,
                    "notes": str(args.get("notes") or "").strip() or None,
                }
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/education_inputs",
                    headers={**admin_hdr, "Prefer": "return=minimal"},
                    body={
                        "workspace_id": workspace_id,
                        "input_id": inp_id,
                        "input_kind": "timetable",
                        "revision": 1,
                        "payload": payload,
                        "request_id": f"req-{inp_id}",
                        "external_send": False,
                    },
                    method="POST",
                    timeout=4.0,
                )
                wd_lbl = ["一", "二", "三", "四", "五", "六", "日"][dow - 1]
                undo_tok = register_undo(
                    user_id, workspace_id, "edupi_calendar_input", f"课表 周{wd_lbl}第{per}节 {subj}", {"input_id": inp_id}
                )
                return {
                    "ok": True,
                    "input_id": inp_id,
                    "slot": f"周{wd_lbl} 第{per}节 {subj} {cls_nm}".strip(),
                    "undo_token": undo_tok,
                    "undo_label": f"已加课节 · 周{wd_lbl}第{per}节",
                    "ms": int((time.time() - t0) * 1000),
                }

            # Separate queries for timetable vs calendar so old calendar rows NEVER truncate weekly timetable!
            tt_rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=input_id,payload&workspace_id=eq.{q_ws}&input_kind=eq.timetable&deleted_at=is.null&limit=120",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            cal_rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=input_id,payload&workspace_id=eq.{q_ws}&input_kind=eq.calendar&deleted_at=is.null&limit=120",
                headers=admin_hdr,
                timeout=4.0,
            ) or []

            def _safe_num(raw_v, default=0):
                if isinstance(raw_v, int):
                    return raw_v
                m = re.search(r"\d+", str(raw_v or ""))
                return int(m.group(0)) if m else default

            filter_dow = _safe_num(args.get("day_of_week"), 0)
            filter_cls = str(args.get("class_name") or "").strip().lower()
            bj_now_dt = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
            today_dow = bj_now_dt.isoweekday()
            tomorrow_dow = (today_dow % 7) + 1
            wd_names = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
            by_day: dict[str, list[dict]] = {}
            today_tt: list[dict] = []
            tomorrow_tt: list[dict] = []
            for row in tt_rows:
                p = row.get("payload") or {}
                dow = _safe_num(p.get("day_of_week"), 0)
                if dow < 1 or dow > 7:
                    continue
                if filter_dow and dow != filter_dow:
                    continue
                if filter_cls and filter_cls not in str(p.get("class_name") or "").lower() and filter_cls not in str(p.get("notes") or "").lower():
                    continue
                raw_per = p.get("period")
                per_sort = _safe_num(raw_per, 99)
                entry = {
                    "day_of_week": dow,
                    "weekday": wd_names[dow - 1],
                    "period": raw_per if str(raw_per or "").strip() else per_sort,
                    "_sort": per_sort,
                    "subject": str(p.get("subject") or ""),
                    "class_name": str(p.get("class_name") or ""),
                    "notes": str(p.get("notes") or "")[:80],
                }
                by_day.setdefault(wd_names[dow - 1], []).append(entry)
                if dow == today_dow:
                    today_tt.append(entry)
                elif dow == tomorrow_dow:
                    tomorrow_tt.append(entry)
            for k in by_day:
                by_day[k].sort(key=lambda x: x["_sort"])
                for item in by_day[k]:
                    item.pop("_sort", None)
            today_tt.sort(key=lambda x: x.get("_sort", 99))
            tomorrow_tt.sort(key=lambda x: x.get("_sort", 99))
            for item in today_tt:
                item.pop("_sort", None)
            for item in tomorrow_tt:
                item.pop("_sort", None)

            upcoming_cal = []
            for row in cal_rows:
                p = row.get("payload") or {}
                d_str = str(p.get("date") or "")
                if d_str >= bj_today:
                    upcoming_cal.append({
                        "date": d_str,
                        "end_date": p.get("end_date"),
                        "name": str(p.get("name") or ""),
                        "notes": str(p.get("notes") or "")[:80],
                    })
            upcoming_cal.sort(key=lambda x: x["date"])

            wslh_tt = None
            if not by_day and wslh_token:
                try:
                    c_param = {"classId": wslh_class_id} if wslh_class_id else {}
                    wslh_tt = wslh_call_core_sync(wslh_token, "class.timetable.get", c_param, timeout=4.0)
                except Exception:
                    wslh_tt = None

            return {
                "ok": True,
                "today": bj_today,
                "today_weekday": wd_names[today_dow - 1],
                "timetable_count": sum(len(v) for v in by_day.values()),
                "today_timetable": today_tt,
                "tomorrow_timetable": tomorrow_tt,
                "weekly_timetable": by_day,
                "upcoming_calendar": upcoming_cal[:15],
                **({"wslh_timetable": wslh_tt} if wslh_tt else {}),
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "save_teaching_memory":
            content = str(args.get("content") or "").strip()[:1000]
            if not content:
                return {"ok": False, "error": "缺少记忆内容"}
            category = args.get("category") if args.get("category") in ("teaching", "class", "preference") else "teaching"
            mem_id = f"mem-voice-{uuid.uuid4().hex[:10]}"
            _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/memories",
                headers={**admin_hdr, "Prefer": "return=minimal"},
                body={
                    "workspace_id": workspace_id,
                    "memory_id": mem_id,
                    "category": category,
                    "content": content,
                    "state": "active",
                    "revision": 1,
                    "external_send": False,
                },
                method="POST",
                timeout=4.0,
            )
            undo_tok = register_undo(
                user_id, workspace_id, "edupi_memory", f"教学记忆「{content[:14]}」", {"memory_id": mem_id}
            )
            return {
                "ok": True,
                "memory_id": mem_id,
                "category": category,
                "undo_token": undo_tok,
                "undo_label": f"已记入记忆 · {content[:14]}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "control_app":
            cmds = _sanitize_voice_app_commands(args.get("commands"))
            if not cmds:
                return {"ok": False, "error": "缺少有效的应用控制命令"}
            summary = str(args.get("summary") or "已执行应用控制").strip()[:90]
            action_id = f"vact_{uuid.uuid4().hex[:10]}"
            end_call_hit = any(
                c.get("op") == "set_call_controls"
                and isinstance(c.get("patch"), dict)
                and c["patch"].get("endCall") is True
                for c in cmds
            )
            return {
                "ok": True,
                "title": summary,
                "end_call": end_call_hit,
                "app_control": {
                    "action_id": action_id,
                    "summary": summary,
                    "commands": cmds,
                },
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "manage_app_settings":
            op = str(args.get("operation") or "").strip()
            q_lower = str(args.get("target_id_or_name") or "").strip().lower()
            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }

            if op == "get_all_settings":
                ai_rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_ai_settings?workspace_id=eq.{q_ws}&select=provider,model_id,thinking_level,execution_target,tool_preset,updated_at&limit=1",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                skills_rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_skills?workspace_id=eq.{q_ws}&select=skill_id,name,skill_kind,enabled,apply_to_classroom&order=updated_at.desc&limit=40",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                mcp_rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_mcp_servers?workspace_id=eq.{q_ws}&select=server_id,name,transport,enabled&limit=25",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                conn_rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_connectors?workspace_id=eq.{q_ws}&select=connector_id,display_name,enabled,last_status&limit=20",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                l4_res = {}
                priv_res = {}
                try:
                    l4_res = _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=l4_cockpit",
                        headers=edge_headers,
                        timeout=6.0,
                    ) or {}
                except Exception:
                    pass
                try:
                    priv_res = _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=core_usage_privacy",
                        headers=edge_headers,
                        timeout=5.0,
                    ) or {}
                except Exception:
                    pass
                return {
                    "ok": True,
                    "ai_settings": (ai_rows[0] if ai_rows else {"provider": "server_default", "thinking_level": "off", "execution_target": "auto", "tool_preset": "full"}),
                    "l4_policy": l4_res.get("policy") if isinstance(l4_res, dict) else None,
                    "privacy": priv_res.get("privacy") if isinstance(priv_res, dict) else None,
                    "skills": [s for s in skills_rows if s.get("skill_kind") != "classroom_standard"],
                    "classroom_standards": [s for s in skills_rows if s.get("skill_kind") == "classroom_standard"],
                    "mcp_servers": mcp_rows,
                    "connectors": conn_rows,
                    "ms": int((time.time() - t0) * 1000),
                }

            if op == "set_execution_target":
                target = str(args.get("execution_target") or "").strip()
                if target not in ("auto", "cloud", "desktop"):
                    return {"ok": False, "error": "execution_target 仅支持 auto/cloud/desktop"}
                _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "set_execution_target", "execution_target": target},
                    method="POST",
                    timeout=6.0,
                )
                return {"ok": True, "execution_target": target, "title": f"运行空间·{target}", "invalidate_scopes": ["harness", "ai_config"], "ms": int((time.time() - t0) * 1000)}

            if op == "set_thinking_level":
                level = str(args.get("thinking_level") or "").strip()
                if level not in ("off", "low", "medium", "high"):
                    return {"ok": False, "error": "thinking_level 仅支持 off/low/medium/high"}
                _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "set_thinking_level", "thinking_level": level},
                    method="POST",
                    timeout=6.0,
                )
                return {"ok": True, "thinking_level": level, "title": f"思考深度·{level}", "invalidate_scopes": ["harness", "ai_config"], "ms": int((time.time() - t0) * 1000)}

            if op == "set_tool_preset":
                preset = str(args.get("tool_preset") or "").strip()
                if preset not in ("full", "teaching_only", "none"):
                    return {"ok": False, "error": "tool_preset 仅支持 full/teaching_only/none"}
                if preset == "none" and args.get("confirmed") is not True:
                    return {
                        "ok": False,
                        "needs_confirmation": True,
                        "error": "将工具集切为 none 会关闭全部云端工具，请先向老师确认后再传 confirmed=true。",
                    }
                _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "set_tool_preset", "tool_preset": preset},
                    method="POST",
                    timeout=6.0,
                )
                return {"ok": True, "tool_preset": preset, "title": f"工具档位·{preset}", "invalidate_scopes": ["harness"], "ms": int((time.time() - t0) * 1000)}

            if op == "update_l4_policy":
                body_p: dict = {"action": "save_l4_policy"}
                if isinstance(args.get("enabled"), bool):
                    body_p["enabled"] = args["enabled"]
                if isinstance(args.get("quiet_hours_enabled"), bool):
                    body_p["quiet_hours_enabled"] = args["quiet_hours_enabled"]
                raw_style = str(args.get("communication_style") or "").strip()
                if raw_style in ("ultra_brief", "concise"):
                    body_p["communication_style"] = "ultra_brief"
                elif raw_style in ("balanced", "detailed"):
                    body_p["communication_style"] = raw_style
                if isinstance(args.get("require_style_before_auto_deliver"), bool):
                    body_p["require_style_before_auto_deliver"] = args["require_style_before_auto_deliver"]
                elif isinstance(args.get("require_style_interview"), bool):
                    body_p["require_style_before_auto_deliver"] = args["require_style_interview"]
                if isinstance(args.get("domains"), dict):
                    body_p["domains"] = args["domains"]
                res_p = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body=body_p,
                    method="POST",
                    timeout=8.0,
                )
                if args.get("deliverable_type"):
                    _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                        headers=edge_headers,
                        body={
                            "action": "save_deliverable_spec",
                            "deliverable_type": args.get("deliverable_type"),
                            **({"delivery_mode": args.get("delivery_mode")} if args.get("delivery_mode") else {}),
                            **({"output_format": args.get("output_format")} if args.get("output_format") else {}),
                        },
                        method="POST",
                        timeout=8.0,
                    )
                return {"ok": True, "l4_policy": res_p, "title": "更新主动策略", "invalidate_scopes": ["l4"], "ms": int((time.time() - t0) * 1000)}

            if op == "update_anticipatory_prefs":
                prefs_patch: dict = {}
                if isinstance(args.get("enabled"), bool):
                    prefs_patch["enabled"] = args["enabled"]
                if isinstance(args.get("daily_max_runs"), (int, float)):
                    prefs_patch["daily_max_runs"] = max(0, min(10, int(round(args["daily_max_runs"]))))
                if isinstance(args.get("scenario_switches"), dict):
                    prefs_patch["scenario_switches"] = args["scenario_switches"]
                res_a = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "core_v2_anticipatory_prefs", "prefs": prefs_patch},
                    method="POST",
                    timeout=8.0,
                )
                return {"ok": True, "anticipatory": res_a, "title": "更新预判备稿", "invalidate_scopes": ["l4"], "ms": int((time.time() - t0) * 1000)}

            if op == "trigger_l4_scan":
                res_s = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "run_l4_proactive_scan"},
                    method="POST",
                    timeout=15.0,
                )
                return {"ok": True, "scan": res_s, "title": "主动巡检完成", "invalidate_scopes": ["l4"], "ms": int((time.time() - t0) * 1000)}

            if op == "trigger_l4_dream":
                res_d = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "run_l4_dream"},
                    method="POST",
                    timeout=15.0,
                )
                return {"ok": True, "dream": res_d, "title": "梦境整理完成", "invalidate_scopes": ["l4"], "ms": int((time.time() - t0) * 1000)}

            if op in ("toggle_skill", "toggle_classroom_standard", "delete_classroom_standard"):
                if not q_lower:
                    return {"ok": False, "error": "缺少目标技能或标准名称"}
                if op == "delete_classroom_standard" and args.get("confirmed") is not True:
                    return {
                        "ok": False,
                        "needs_confirmation": True,
                        "error": f"删除评价标准「{args.get('target_id_or_name')}」不可逆，请先向老师口头确认后再传 confirmed=true。",
                    }
                kind_q = "&skill_kind=eq.classroom_standard" if op != "toggle_skill" else ""
                rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_skills?workspace_id=eq.{q_ws}{kind_q}&select=skill_id,name,enabled,apply_to_classroom&limit=60",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                match = next(
                    (
                        r for r in rows
                        if str(r.get("skill_id") or "").lower() == q_lower
                        or q_lower in str(r.get("name") or "").lower()
                    ),
                    None,
                )
                if not match:
                    return {"ok": False, "error": f"未找到「{args.get('target_id_or_name')}」"}
                sid_m = str(match["skill_id"])
                if op == "delete_classroom_standard":
                    if sid_m.startswith("builtin-"):
                        return {"ok": False, "error": "内置技能不可删除"}
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/workspace_skills?workspace_id=eq.{q_ws}&skill_id=eq.{urllib.parse.quote(sid_m)}",
                        headers=admin_hdr,
                        method="DELETE",
                        timeout=5.0,
                    )
                    return {"ok": True, "deleted_skill_id": sid_m, "name": match.get("name"), "invalidate_scopes": ["standards", "harness"], "ms": int((time.time() - t0) * 1000)}
                patch_s: dict = {"updated_at": now_iso}
                if isinstance(args.get("enabled"), bool):
                    patch_s["enabled"] = args["enabled"]
                if isinstance(args.get("apply_to_classroom"), bool):
                    patch_s["apply_to_classroom"] = args["apply_to_classroom"]
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_skills?workspace_id=eq.{q_ws}&skill_id=eq.{urllib.parse.quote(sid_m)}",
                    headers=admin_hdr,
                    body=patch_s,
                    method="PATCH",
                    timeout=5.0,
                )
                return {"ok": True, "skill_id": sid_m, "name": match.get("name"), **patch_s, "invalidate_scopes": ["standards", "harness"], "ms": int((time.time() - t0) * 1000)}

            if op == "toggle_mcp_server":
                if not q_lower or not isinstance(args.get("enabled"), bool):
                    return {"ok": False, "error": "缺少 MCP 名称或 enabled"}
                rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_mcp_servers?workspace_id=eq.{q_ws}&select=server_id,name&limit=30",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                match = next(
                    (r for r in rows if str(r.get("server_id") or "").lower() == q_lower or q_lower in str(r.get("name") or "").lower()),
                    None,
                )
                if not match:
                    return {"ok": False, "error": f"未找到 MCP「{args.get('target_id_or_name')}」"}
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_mcp_servers?workspace_id=eq.{q_ws}&server_id=eq.{urllib.parse.quote(str(match['server_id']))}",
                    headers=admin_hdr,
                    body={"enabled": args["enabled"], "updated_at": now_iso},
                    method="PATCH",
                    timeout=5.0,
                )
                return {"ok": True, "server_id": match["server_id"], "name": match.get("name"), "enabled": args["enabled"], "invalidate_scopes": ["harness"], "ms": int((time.time() - t0) * 1000)}

            if op == "toggle_connector":
                if not q_lower or not isinstance(args.get("enabled"), bool):
                    return {"ok": False, "error": "缺少连接器名称或 enabled"}
                rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_connectors?workspace_id=eq.{q_ws}&select=connector_id,display_name,enabled&limit=30",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                match = next(
                    (
                        r for r in rows
                        if q_lower in str(r.get("connector_id") or "").lower()
                        or q_lower in str(r.get("display_name") or "").lower()
                    ),
                    None,
                )
                if not match:
                    return {"ok": False, "error": f"未找到已配置连接器「{args.get('target_id_or_name')}」"}
                _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_connectors?workspace_id=eq.{q_ws}&connector_id=eq.{urllib.parse.quote(str(match['connector_id']))}",
                    headers=admin_hdr,
                    body={"enabled": args["enabled"], "updated_at": now_iso},
                    method="PATCH",
                    timeout=5.0,
                )
                return {"ok": True, "connector_id": match["connector_id"], "display_name": match.get("display_name"), "enabled": args["enabled"], "invalidate_scopes": ["connectors"], "ms": int((time.time() - t0) * 1000)}

            if op == "set_privacy_consent":
                if not isinstance(args.get("enabled"), bool):
                    return {"ok": False, "error": "缺少 enabled 布尔值"}
                if not args["enabled"]:
                    if args.get("confirmed") is not True:
                        return {
                            "ok": False,
                            "needs_confirmation": True,
                            "error": "关闭统计会同时清空已有本地统计记录，请先向老师确认后再传 confirmed=true。",
                        }
                    res_e = _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                        headers=edge_headers,
                        body={"action": "core_usage_erase"},
                        method="POST",
                        timeout=8.0,
                    )
                    return {"ok": True, "privacy": res_e, "title": "已关闭统计并清空", "invalidate_scopes": ["all"], "ms": int((time.time() - t0) * 1000)}
                res_c = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "core_usage_consent", "enabled": True, "scope": "local_only"},
                    method="POST",
                    timeout=8.0,
                )
                return {"ok": True, "privacy": res_c, "title": "已开启本地统计", "invalidate_scopes": ["all"], "ms": int((time.time() - t0) * 1000)}

            if op == "manage_reminders":
                sub = str(args.get("sub_action") or "list").strip()
                if sub == "list":
                    rows = _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/reminder_notifications?workspace_id=eq.{q_ws}&select=reminder_id,title,due_at,acknowledged_at&order=due_at.asc&limit=15",
                        headers=admin_hdr,
                        timeout=5.0,
                    ) or []
                    return {"ok": True, "reminders": rows, "ms": int((time.time() - t0) * 1000)}
                if sub == "ack_all":
                    _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                        headers=edge_headers,
                        body={"action": "ack_all_reminders"},
                        method="POST",
                        timeout=6.0,
                    )
                    return {"ok": True, "acknowledged_all": True, "title": "全部提醒已读", "invalidate_scopes": ["reminders"], "ms": int((time.time() - t0) * 1000)}
                if sub in ("ack", "delete"):
                    if not q_lower:
                        return {"ok": False, "error": "请明确提供要操作的提醒标题或 ID"}
                    if sub == "delete" and args.get("confirmed") is not True:
                        return {
                            "ok": False,
                            "needs_confirmation": True,
                            "error": f"删除提醒「{args.get('target_id_or_name')}」不可逆，请先向老师确认后再传 confirmed=true。",
                        }
                    rows = _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/reminder_notifications?workspace_id=eq.{q_ws}&select=reminder_id,title&limit=25",
                        headers=admin_hdr,
                        timeout=5.0,
                    ) or []
                    match = next(
                        (r for r in rows if str(r.get("reminder_id") or "").lower() == q_lower or q_lower in str(r.get("title") or "").lower()),
                        None,
                    )
                    if not match:
                        return {"ok": False, "error": f"未找到提醒「{args.get('target_id_or_name')}」"}
                    _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                        headers=edge_headers,
                        body={"action": "delete_reminder" if sub == "delete" else "ack_reminder", "reminder_id": match["reminder_id"]},
                        method="POST",
                        timeout=6.0,
                    )
                    return {"ok": True, "sub_action": sub, "title": match.get("title"), "invalidate_scopes": ["reminders"], "ms": int((time.time() - t0) * 1000)}
                return {"ok": False, "error": "sub_action 仅支持 list/ack/ack_all/delete"}

            if op == "manage_urgent_calls":
                sub = str(args.get("sub_action") or "list").strip()
                rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/urgent_calls?workspace_id=eq.{q_ws}&select=call_id,title,status,scheduled_for&order=created_at.desc&limit=15",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                if sub == "list":
                    return {"ok": True, "urgent_calls": rows, "ms": int((time.time() - t0) * 1000)}
                if sub == "cancel":
                    active = [r for r in rows if r.get("status") in ("scheduled", "snoozed", "ringing")]
                    match = next(
                        (r for r in active if not q_lower or str(r.get("call_id") or "").lower() == q_lower or q_lower in str(r.get("title") or "").lower()),
                        None,
                    )
                    if not match:
                        return {"ok": False, "error": "当前没有待呼入的紧急来电可取消"}
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/urgent_calls?workspace_id=eq.{q_ws}&call_id=eq.{urllib.parse.quote(str(match['call_id']))}",
                        headers=admin_hdr,
                        body={"status": "cancelled", "updated_at": now_iso},
                        method="PATCH",
                        timeout=5.0,
                    )
                    return {"ok": True, "cancelled_call_id": match["call_id"], "title": match.get("title"), "invalidate_scopes": ["all"], "ms": int((time.time() - t0) * 1000)}
                return {"ok": False, "error": "sub_action 仅支持 list/cancel"}

            if op == "manage_classroom_recording":
                sub = str(args.get("sub_action") or "").strip()
                if sub == "delete" and not q_lower:
                    return {"ok": False, "error": "删除课堂实录必须明确提供课题名称或 recording_id"}
                rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/classroom_recordings?workspace_id=eq.{q_ws}&deleted_at=is.null&select=recording_id,lesson_title,subject,class_name,review_status&order=recorded_at.desc&limit=20",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                match = next(
                    (
                        r for r in rows
                        if not q_lower
                        or str(r.get("recording_id") or "").lower() == q_lower
                        or q_lower in f"{r.get('lesson_title') or ''} {r.get('subject') or ''} {r.get('class_name') or ''}".lower()
                    ),
                    None,
                )
                if not match:
                    return {"ok": False, "error": "未找到对应的课堂实录"}
                rid = str(match["recording_id"])
                if sub == "rename":
                    nt = str(args.get("new_title") or "").strip()[:120]
                    if not nt:
                        return {"ok": False, "error": "请提供新课题名称"}
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/classroom_recordings?workspace_id=eq.{q_ws}&recording_id=eq.{urllib.parse.quote(rid)}",
                        headers=admin_hdr,
                        body={"lesson_title": nt, "updated_at": now_iso},
                        method="PATCH",
                        timeout=5.0,
                    )
                    return {"ok": True, "recording_id": rid, "title": nt, "invalidate_scopes": ["recordings"], "ms": int((time.time() - t0) * 1000)}
                if sub == "reanalyze":
                    res_re = _http_json(
                        f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                        headers=edge_headers,
                        body={"action": "classroom_start_background_job", "recording_id": rid, "force_asr": False},
                        method="POST",
                        timeout=15.0,
                    )
                    return {"ok": True, "recording_id": rid, "title": f"重评·{match.get('lesson_title')}", "job": res_re, "invalidate_scopes": ["recordings"], "ms": int((time.time() - t0) * 1000)}
                if sub == "delete":
                    if args.get("confirmed") is not True:
                        return {
                            "ok": False,
                            "needs_confirmation": True,
                            "error": f"删除课堂实录「{match.get('lesson_title')}」不可逆，请先向老师确认后再传 confirmed=true。",
                        }
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/classroom_recordings?workspace_id=eq.{q_ws}&recording_id=eq.{urllib.parse.quote(rid)}",
                        headers=admin_hdr,
                        body={"deleted_at": now_iso, "updated_at": now_iso},
                        method="PATCH",
                        timeout=5.0,
                    )
                    return {"ok": True, "deleted_recording_id": rid, "title": match.get("lesson_title"), "invalidate_scopes": ["recordings"], "ms": int((time.time() - t0) * 1000)}
                return {"ok": False, "error": "sub_action 仅支持 rename/reanalyze/delete"}

            if op == "update_ai_model_selection":
                mid = str(args.get("model_id") or "").strip()[:80]
                req_prov = str(args.get("provider") or "").strip()[:40]
                if not mid and not req_prov:
                    return {"ok": False, "error": "请提供 model_id 或已配置过的 provider（密钥不可通过语音读写）"}
                existing_rows = _http_json(
                    f"{SUPABASE_LOCAL}/rest/v1/workspace_ai_settings?workspace_id=eq.{q_ws}&select=provider,base_url,model_id,api_key,saved_profiles,updated_at&limit=1",
                    headers=admin_hdr,
                    timeout=5.0,
                ) or []
                ex = existing_rows[0] if existing_rows else {}
                cur_prov = str(ex.get("provider") or "").strip()
                profiles = dict(ex.get("saved_profiles")) if isinstance(ex.get("saved_profiles"), dict) else {}
                if req_prov and req_prov != cur_prov:
                    tprof = profiles.get(req_prov)
                    if not isinstance(tprof, dict) or not tprof.get("api_key") or not tprof.get("base_url"):
                        return {
                            "ok": False,
                            "error": f"尚未在设置页为「{req_prov}」保存完整密钥配置，请先在「云端 AI 模型与密钥」页配置",
                            "saved_providers": list(profiles.keys()),
                        }
                    if cur_prov and ex.get("api_key") and not (isinstance(profiles.get(cur_prov), dict) and profiles[cur_prov].get("api_key")):
                        profiles[cur_prov] = {
                            "base_url": ex.get("base_url"),
                            "model_id": ex.get("model_id"),
                            "api_key": ex.get("api_key"),
                            "updated_at": ex.get("updated_at") or now_iso,
                        }
                    next_mid = mid or str(tprof.get("model_id") or ex.get("model_id") or "").strip()
                    patch_m: dict = {
                        "workspace_id": workspace_id,
                        "provider": req_prov,
                        "base_url": str(tprof["base_url"]),
                        "api_key": str(tprof["api_key"]),
                        "saved_profiles": profiles,
                        "updated_by": user_id,
                        "updated_at": now_iso,
                    }
                    if next_mid:
                        patch_m["model_id"] = next_mid
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/workspace_ai_settings?on_conflict=workspace_id",
                        headers={**admin_hdr, "Prefer": "resolution=merge-duplicates,return=minimal"},
                        body=patch_m,
                        method="POST",
                        timeout=5.0,
                    )
                    return {"ok": True, "provider": req_prov, "model_id": next_mid or None, "title": f"切换模型·{next_mid or req_prov}", "invalidate_scopes": ["ai_config"], "ms": int((time.time() - t0) * 1000)}
                if mid:
                    _http_json(
                        f"{SUPABASE_LOCAL}/rest/v1/workspace_ai_settings?on_conflict=workspace_id",
                        headers={**admin_hdr, "Prefer": "resolution=merge-duplicates,return=minimal"},
                        body={"workspace_id": workspace_id, "model_id": mid, "updated_by": user_id, "updated_at": now_iso},
                        method="POST",
                        timeout=5.0,
                    )
                return {"ok": True, "provider": cur_prov or None, "model_id": mid or ex.get("model_id"), "title": f"切换模型·{mid or cur_prov}", "invalidate_scopes": ["ai_config"], "ms": int((time.time() - t0) * 1000)}

            return {"ok": False, "error": f"不支持的设置操作：{op}"}

        if fn_name == "schedule_urgent_call":
            title = str(args.get("title") or "").strip()[:100]
            if not title:
                return {"ok": False, "error": "缺少来电标题"}
            briefing = str(args.get("briefing") or f"老师您好，您预约的紧急来电「{title}」时间到了。").strip()[:400]
            try:
                delay_sec = max(0, min(86400, int(args.get("delay_seconds") or 0)))
            except (TypeError, ValueError):
                delay_sec = 0
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            res_u = _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                headers=edge_headers,
                body={
                    "action": "trigger_urgent_call",
                    "title": title,
                    "briefing": briefing,
                    "urgency": "urgent",
                    "category": "manual",
                    "delay_seconds": delay_sec,
                },
                method="POST",
                timeout=8.0,
            )
            return {"ok": True, "call": (res_u or {}).get("call"), "title": title, "delay_seconds": delay_sec, "invalidate_scopes": ["all"], "ms": int((time.time() - t0) * 1000)}

        if fn_name == "update_student_profile":
            st_name = str(args.get("name") or "").strip()[:60]
            if not st_name:
                return {"ok": False, "error": "缺少学生姓名"}
            cls_name = str(args.get("class_name") or "").strip()[:60]
            notes = str(args.get("notes") or "").strip()[:600]
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            safe_q = re.sub(r"[(),.*%\\\"']", "", st_name)
            existing = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/student_profiles?workspace_id=eq.{q_ws}&deleted_at=is.null&name=ilike.*{urllib.parse.quote(safe_q)}*&select=student_id,name,class_name,profile&limit=3",
                headers=admin_hdr,
                timeout=5.0,
            ) or []
            note_entry = (
                {"date": bj_today, "note": notes, "source": "voice"}
                if notes
                else None
            )
            if existing:
                st0 = existing[0]
                prof0 = st0.get("profile") if isinstance(st0.get("profile"), dict) else {}
                prev_notes = list(prof0.get("parent_notes") or []) if isinstance(prof0.get("parent_notes"), list) else []
                next_notes = prev_notes + ([note_entry] if note_entry else [])
                _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={
                        "action": "update_student_profile",
                        "student_id": st0["student_id"],
                        **({"class_name": cls_name} if cls_name else {}),
                        **({"parent_notes": next_notes} if note_entry else {}),
                    },
                    method="POST",
                    timeout=6.0,
                )
                return {"ok": True, "updated": True, "student": st0["name"], "invalidate_scopes": ["students"], "ms": int((time.time() - t0) * 1000)}
            _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                headers=edge_headers,
                body={
                    "action": "create_student_profile",
                    "name": st_name,
                    **({"class_name": cls_name} if cls_name else {}),
                    **({"parent_notes": [note_entry]} if note_entry else {}),
                },
                method="POST",
                timeout=6.0,
            )
            return {"ok": True, "created": True, "student": st_name, "invalidate_scopes": ["students"], "ms": int((time.time() - t0) * 1000)}

        if fn_name == "get_preclass_brief_and_trends":
            cls_name = str(args.get("class_name") or "").strip()[:60]
            q_cls = f"&class_name={urllib.parse.quote(cls_name)}" if cls_name else ""
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            data = _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=class_trends_and_preclass{q_cls}",
                headers=edge_headers,
                timeout=7.0,
            ) or {}
            brief = data.get("preclass_brief") or {}
            trends = data.get("trends") or {}
            raw_calls = brief.get("call_on_suggestions") or brief.get("call_on_students") or []
            headline = " · ".join(
                p for p in [brief.get("class_name"), brief.get("subject"), brief.get("slot_label")] if p
            )
            return {
                "ok": True,
                "preclass_brief": {
                    "headline": headline or brief.get("slot_label") or "下一节课前简报",
                    "class_name": brief.get("class_name"),
                    "subject": brief.get("subject"),
                    "slot_label": brief.get("slot_label"),
                    "call_on_students": [
                        {
                            "name": s.get("name"),
                            "tier": s.get("role_label") or s.get("tier_label"),
                            "tip": s.get("question_level") or s.get("question_tip"),
                            "reason": s.get("reason"),
                        }
                        for s in raw_calls[:3]
                    ],
                    "warmup_title": brief.get("warmup_title"),
                    "carryover": brief.get("last_lesson_carryover"),
                },
                "trends": {
                    "summary_line": trends.get("summary_line"),
                    "silent_slippers": [s.get("name") for s in (trends.get("silent_slippers") or [])[:4]],
                    "rising_stars": [s.get("name") for s in (trends.get("rising_stars") or [])[:4]],
                    "stubborn_topics": [t.get("topic") for t in (trends.get("stubborn_topics") or [])[:3]],
                },
                "active_temp_overrides_count": data.get("active_temp_overrides_count", 0),
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "voice_quick_dispatch_multi_student":
            raw_text = str(args.get("text") or "").strip()[:1200]
            if not raw_text:
                return {"ok": False, "error": "缺少多生口述内容"}
            cls_name = str(args.get("class_name") or "").strip()[:60]
            auto_commit = bool(args.get("auto_commit", True))
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            parsed = _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                headers=edge_headers,
                body={
                    "action": "voice_multi_student_parse",
                    "text": raw_text,
                    **({"class_name": cls_name} if cls_name else {}),
                },
                method="POST",
                timeout=8.0,
            ) or {}
            cards = parsed.get("cards") if isinstance(parsed.get("cards"), list) else []
            unmatched = parsed.get("unmatched_clauses") if isinstance(parsed.get("unmatched_clauses"), list) else []
            if not cards:
                return {
                    "ok": True,
                    "matched_count": 0,
                    "unmatched_clauses": unmatched,
                    "message": "暂未匹配到花名册中的学生姓名，请核对姓名后再说一遍",
                    "ms": int((time.time() - t0) * 1000),
                }
            committed = None
            skipped_count = 0
            failed_reasons = []
            did_write = False
            if auto_commit:
                commit_res = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                    headers=edge_headers,
                    body={"action": "voice_multi_student_commit", "cards": cards},
                    method="POST",
                    timeout=8.0,
                ) or {}
                committed = commit_res.get("committed") or {}
                skipped_count = int(commit_res.get("skipped") or 0)
                failed_reasons = commit_res.get("failed_reasons") or []
                total_written = sum(int(v or 0) for v in committed.values() if isinstance(v, (int, float)))
                did_write = total_written > 0
            return {
                "ok": True,
                "matched_count": len(cards),
                "unmatched_clauses": unmatched,
                "cards": [
                    {"kind": c.get("kind_label"), "students": c.get("student_names"), "summary": c.get("summary")}
                    for c in cards[:6]
                ],
                "committed": committed,
                "skipped": skipped_count,
                **({"failed_reasons": failed_reasons[:4]} if failed_reasons else {}),
                **({"invalidate_scopes": ["students", "dashboard"]} if did_write else {}),
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "check_care_radar_and_collections":
            cls_name = str(args.get("class_name") or "").strip()[:60]
            q_cls = f"&class_name={urllib.parse.quote(cls_name)}" if cls_name else ""
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            radar = {}
            radar_err = None
            try:
                radar_res = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=cross_source_care_radar{q_cls}",
                    headers=edge_headers,
                    timeout=7.0,
                ) or {}
                radar = radar_res.get("radar") or {}
            except Exception as exc:
                radar_err = str(exc)[:100]

            collections_raw = []
            col_err = None
            try:
                col_res = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=notice_collections",
                    headers=edge_headers,
                    timeout=6.0,
                ) or {}
                collections_raw = (
                    col_res.get("collections")
                    if isinstance(col_res.get("collections"), list)
                    else (col_res.get("checklists") if isinstance(col_res.get("checklists"), list) else [])
                )
            except Exception as exc:
                col_err = str(exc)[:100]

            raw_cards = radar.get("cards") if isinstance(radar.get("cards"), list) else (radar.get("candidates") or [])
            return {
                "ok": not (radar_err and col_err),
                "care_radar": {
                    "summary_line": radar.get("summary_line") or (f"查询失败：{radar_err}" if radar_err else "近期无跨源多维异动"),
                    "candidates": [
                        {
                            "name": c.get("name") or c.get("student_name"),
                            "urgency": c.get("care_level") or c.get("urgency"),
                            "categories": c.get("signal_labels") or c.get("signal_categories"),
                            "reason": c.get("summary_line") or c.get("reason_line"),
                        }
                        for c in raw_cards[:4]
                    ],
                },
                "collections": [
                    {
                        "title": cl.get("title"),
                        "due_date": cl.get("due_date"),
                        "submitted": cl.get("submitted_count", 0),
                        "total": len(cl.get("students") or []) if isinstance(cl.get("students"), list) else cl.get("total_count", 0),
                        "pending": cl.get("pending_count", 0),
                    }
                    for cl in collections_raw[:4]
                ],
                **({"radar_error": radar_err} if radar_err else {}),
                **({"collections_error": col_err} if col_err else {}),
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "manage_temp_schedule_override":
            op = str(args.get("op") or "list").strip()
            raw_text = str(args.get("text") or "").strip()[:400]
            edge_headers = {
                "apikey": anon or svc,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            if op == "list":
                res = _http_json(
                    f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat?mode=temp_schedule_overrides",
                    headers=edge_headers,
                    timeout=6.0,
                ) or {}
                return {
                    "ok": True,
                    "week_start": res.get("week_start"),
                    "next_reset_date": res.get("next_reset_date"),
                    "summary_line": res.get("summary_line"),
                    "active_overrides": [o.get("description") for o in (res.get("active_overrides") or [])[:6]],
                    "ms": int((time.time() - t0) * 1000),
                }
            res = _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                headers=edge_headers,
                body={
                    "action": "temp_schedule_override_mutate",
                    "op": op,
                    **({"text": raw_text} if raw_text else {}),
                },
                method="POST",
                timeout=6.0,
            ) or {}
            return {
                "ok": True,
                "op": op,
                "added_description": res.get("added_description"),
                "summary_line": res.get("summary_line"),
                "next_reset_date": res.get("next_reset_date"),
                "invalidate_scopes": ["dashboard", "schedule"],
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "end_call":
            reason = str(args.get("reason") or "老师结束通话").strip()[:80]
            return {
                "ok": True,
                "end_call": True,
                "reason": reason,
                "title": "即将挂断",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "dispatch_heavy_task":
            instruction = str(args.get("instruction") or "").strip()[:1200]
            if not instruction:
                return {"ok": False, "error": "缺少后台任务指令"}
            # Ensure a unified voice session exists BEFORE dispatching so call transcript & background task share ONE session_id!
            effective_sid = ensure_voice_session_sync(
                cfg,
                workspace_id,
                user_id,
                session_id,
                title_hint=instruction[:22],
                prefix="📞",
            )
            dispatch_headers = {
                "apikey": anon,
                "Authorization": f"Bearer {token}",
                "x-edupi-workspace-id": workspace_id,
                "Content-Type": "application/json",
            }
            if wslh_token:
                dispatch_headers["x-wslh-session-token"] = wslh_token
            res = _http_json(
                f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat",
                headers=dispatch_headers,
                body={
                    "action": "send_message",
                    "content": f"[语音后台派单] {instruction}",
                    **({"session_id": effective_sid} if effective_sid else {}),
                    "execution_target": "auto",
                    "thinking_level": "off",
                },
                method="POST",
                timeout=10.0,
            )
            resolved_sid = ((res or {}).get("session") or {}).get("session_id") or effective_sid
            assistant_msg = (res or {}).get("assistant_message") or {}
            return {
                "ok": True,
                "dispatched": True,
                "background_running": True,
                "title": instruction[:20],
                "session_id": resolved_sid,
                "assistant_message_id": assistant_msg.get("message_id"),
                "assistant_status": assistant_msg.get("status"),
                "ms": int((time.time() - t0) * 1000),
            }

        # === Direct Wslh (万事留痕) Voice Tools ===
        if fn_name == "wslh_class_brief":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号，请在首页左上角绑定"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            dash = wslh_call_core_sync(wslh_token, "dashboard.get", {**c_param, "date": bj_today}) or {}
            risks = []
            try:
                all_r = wslh_call_core_sync(wslh_token, "risk.list", c_param, timeout=5.0) or []
                risks = [
                    {"student": r.get("studentName"), "title": r.get("title"), "level": r.get("level")}
                    for r in all_r
                    if isinstance(r, dict) and r.get("status") != "closed"
                ][:5]
            except Exception:
                pass
            duty_info = None
            try:
                duty_info = wslh_call_core_sync(wslh_token, "duty.getToday", c_param, timeout=4.0)
            except Exception:
                pass
            return {
                "ok": True,
                "dashboard": {
                    "absentToday": dash.get("absentToday", 0),
                    "openFollowups": dash.get("openFollowups", 0),
                    "unconfirmedNotices": dash.get("unconfirmedNotices", 0),
                    "unsubmittedCollections": dash.get("unsubmittedCollections", 0),
                },
                "active_risks": risks,
                "duty_today": duty_info,
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_behavior_summary":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            summary = wslh_call_core_sync(wslh_token, "behavior.summary", c_param, timeout=6.0)
            return {"ok": True, "summary": summary, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "wslh_record_behavior":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            st, err = resolve_wslh_student_sync(wslh_token, str(args.get("student_name") or ""), wslh_class_id)
            if err or not st:
                return {"ok": False, "error": err or "未找到学生"}
            sid = str(st.get("_id") or st.get("id") or "")
            sname = str(st.get("name") or "")
            pts = int(round(float(args.get("points") or 0)))
            if pts == 0:
                pts = 1
            label = str(args.get("label") or ("表扬加分" if pts > 0 else "行为提醒")).strip()[:40]
            fact = str(args.get("fact") or label).strip()[:300]
            occurred_at = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()
            req_tok = f"voice_beh_{uuid.uuid4().hex[:12]}"
            rec = wslh_call_core_sync(
                wslh_token,
                "behavior.create",
                {
                    **({"classId": wslh_class_id} if wslh_class_id else {}),
                    "studentIds": [sid],
                    "behaviorKey": f"voice_{'plus' if pts > 0 else 'minus'}",
                    "behaviorLabel": label,
                    "points": pts,
                    "fact": fact,
                    "occurredAt": occurred_at,
                    "includeInGrowthReport": True,
                    "requestToken": req_tok,
                },
            ) or {}
            rec_id = str(rec.get("_id") or rec.get("recordId") or rec.get("id") or "")
            sign = f"+{pts}" if pts > 0 else str(pts)
            desc = f"{sname} {sign}分（{label[:10]}）"
            undo_tok = (
                register_undo(
                    user_id,
                    workspace_id,
                    "wslh_behavior",
                    desc,
                    {"record_id": rec_id, "class_id": wslh_class_id},
                    wslh_token=wslh_token,
                )
                if rec_id
                else None
            )
            return {
                "ok": True,
                "student": sname,
                "points": pts,
                "label": label,
                "record_id": rec_id,
                "undo_token": undo_tok,
                "undo_label": f"已记积分 · {desc}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_create_praise":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            st, err = resolve_wslh_student_sync(wslh_token, str(args.get("student_name") or ""), wslh_class_id)
            if err or not st:
                return {"ok": False, "error": err or "未找到学生"}
            sid = str(st.get("_id") or st.get("id") or "")
            sname = str(st.get("name") or "")
            fact = str(args.get("fact") or "").strip()[:300]
            if not fact:
                return {"ok": False, "error": "缺少表扬具体内容"}
            cat = str(args.get("category") or "progress")
            if cat not in ("study", "discipline", "help", "labor", "specialty", "progress"):
                cat = "progress"
            occurred_at = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()
            rec = wslh_call_core_sync(
                wslh_token,
                "praise.create",
                {
                    **({"classId": wslh_class_id} if wslh_class_id else {}),
                    "studentIds": [sid],
                    "category": cat,
                    "fact": fact,
                    "occurredAt": occurred_at,
                    "includeInGrowthReport": True,
                    "requestToken": f"voice_prs_{uuid.uuid4().hex[:12]}",
                },
            ) or {}
            rec_id = str(rec.get("_id") or rec.get("recordId") or rec.get("id") or "")
            undo_tok = (
                register_undo(
                    user_id,
                    workspace_id,
                    "wslh_praise",
                    f"表扬 {sname}",
                    {"record_id": rec_id, "class_id": wslh_class_id},
                    wslh_token=wslh_token,
                )
                if rec_id
                else None
            )
            return {
                "ok": True,
                "student": sname,
                "fact": fact,
                "record_id": rec_id,
                "undo_token": undo_tok,
                "undo_label": f"已表扬 · {sname}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_create_quick_note":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            content = str(args.get("content") or "").strip()[:600]
            if not content:
                return {"ok": False, "error": "缺少留痕内容"}
            tag = str(args.get("tag") or "语音留痕").strip()[:20]
            sname_in = str(args.get("student_name") or "").strip()
            sid = None
            sname = None
            if sname_in:
                st, _ = resolve_wslh_student_sync(wslh_token, sname_in, wslh_class_id)
                if st:
                    sid = str(st.get("_id") or st.get("id") or "")
                    sname = str(st.get("name") or "")
            res = wslh_call_core_sync(
                wslh_token,
                "moments.add",
                {
                    **({"classId": wslh_class_id} if wslh_class_id else {}),
                    "content": content,
                    "tag": tag,
                    **({"studentId": sid, "studentName": sname} if sid and sname else {}),
                    "requestToken": f"voice_mom_{uuid.uuid4().hex[:12]}",
                },
            ) or {}
            mid = str(res.get("momentId") or res.get("_id") or res.get("id") or "")
            undo_tok = (
                register_undo(
                    user_id,
                    workspace_id,
                    "wslh_moment",
                    f"随手留痕 · {content[:14]}",
                    {"moment_id": mid, "class_id": wslh_class_id},
                    wslh_token=wslh_token,
                )
                if mid
                else None
            )
            return {
                "ok": True,
                "moment_id": mid,
                "title": content[:18],
                "undo_token": undo_tok,
                "undo_label": f"已留痕 · {content[:16]}",
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_create_followup":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            st, err = resolve_wslh_student_sync(wslh_token, str(args.get("student_name") or ""), wslh_class_id)
            if err or not st:
                return {"ok": False, "error": err or "未找到学生"}
            sid = str(st.get("_id") or st.get("id") or "")
            sname = str(st.get("name") or "")
            reason = str(args.get("reason") or "").strip()[:300]
            if not reason:
                return {"ok": False, "error": "缺少跟进事由"}
            prio = args.get("priority") if args.get("priority") in ("low", "medium", "high") else "medium"
            res = wslh_call_core_sync(
                wslh_token,
                "followup.create",
                {
                    **({"classId": wslh_class_id} if wslh_class_id else {}),
                    "studentId": sid,
                    "studentName": sname,
                    "reason": reason,
                    "priority": prio,
                },
            ) or {}
            fid = str(res.get("id") or res.get("_id") or "")
            undo_tok = (
                register_undo(
                    user_id,
                    workspace_id,
                    "wslh_followup",
                    f"待跟进 · {sname}",
                    {"followup_id": fid, "class_id": wslh_class_id},
                    wslh_token=wslh_token,
                )
                if fid
                else None
            )
            return {
                "ok": True,
                "followup_id": fid,
                "student": sname,
                "undo_token": undo_tok,
                "undo_label": f"已建跟进 · {sname}",
                "ms": int((time.time() - t0) * 1000),
            }

        # === Full-Access EduPi Read / Search Voice Tools ===
        if fn_name == "read_memories_and_facts":
            kw = str(args.get("keyword") or "").strip().lower()
            mems = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/memories?select=category,content,updated_at&workspace_id=eq.{q_ws}&deleted_at=is.null&state=eq.active&order=updated_at.desc&limit=20",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            facts = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/facts?select=fact_kind,predicate,value,subject_ref,topic_ref&workspace_id=eq.{q_ws}&deleted_at=is.null&order=updated_at.desc&limit=20",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            refs = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/core_lesson_reflections?select=lesson_title,class_name,subject,lesson_date,reflection_content,next_adjustments&workspace_id=eq.{q_ws}&order=updated_at.desc&limit=8",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            rems = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/reminder_notifications?select=title,body,due_at&workspace_id=eq.{q_ws}&acknowledged_at=is.null&order=due_at.asc.nullslast&limit=8",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            if kw:
                mems = [m for m in mems if kw in str(m.get("content") or "").lower()]
                facts = [f for f in facts if kw in json.dumps(f, ensure_ascii=False).lower()]
                refs = [r for r in refs if kw in json.dumps(r, ensure_ascii=False).lower()]
            return {
                "ok": True,
                "memories": mems[:10],
                "facts": facts[:10],
                "recent_reflections": refs[:5],
                "pending_reminders": rems[:6],
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "read_materials":
            kw = str(args.get("keyword") or "").strip().lower()
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/materials?select=material_id,title,kind,subject,class_id,created_at&workspace_id=eq.{q_ws}&deleted_at=is.null&order=created_at.desc&limit=30",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            if kw:
                rows = [r for r in rows if kw in f"{r.get('title','')} {r.get('subject','')} {r.get('kind','')}".lower()]
            return {"ok": True, "count": len(rows), "materials": rows[:12], "ms": int((time.time() - t0) * 1000)}

        if fn_name == "read_classroom_recordings":
            kw = str(args.get("keyword") or "").strip().lower()
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/classroom_recordings?select=recording_id,lesson_title,subject,class_name,recorded_at,duration_sec,review_status,narrative_summary,teaching_analysis&workspace_id=eq.{q_ws}&deleted_at=is.null&order=recorded_at.desc&limit=12",
                headers=admin_hdr,
                timeout=5.0,
            ) or []
            if kw:
                rows = [r for r in rows if kw in f"{r.get('lesson_title','')} {r.get('subject','')} {r.get('class_name','')}".lower()]
            out = []
            for r in rows[:6]:
                ta = r.get("teaching_analysis") or {}
                std_scores = [
                    {
                        "standard": se.get("standard_name"),
                        "score": se.get("overall_score"),
                        "verdict": se.get("overall_verdict"),
                        "dimensions": [
                            {"name": d.get("name"), "score": d.get("score"), "status": d.get("status")}
                            for d in (se.get("dimensions") or [])[:8]
                        ],
                    }
                    for se in (ta.get("standard_evaluations") or [])
                    if isinstance(se, dict)
                ]
                out.append({
                    "title": r.get("lesson_title"),
                    "subject": r.get("subject"),
                    "class_name": r.get("class_name"),
                    "recorded_at": str(r.get("recorded_at") or "")[:16],
                    "duration_min": round(float(r.get("duration_sec") or 0) / 60.0, 1),
                    "status": r.get("review_status"),
                    "summary": str(r.get("narrative_summary") or "")[:240],
                    "standard_scores": std_scores,
                })
            return {"ok": True, "count": len(out), "recordings": out, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "list_classroom_standards":
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/workspace_skills?select=skill_id,name,description,enabled,apply_to_classroom,rubric_json&workspace_id=eq.{q_ws}&skill_kind=eq.classroom_standard&order=updated_at.desc&limit=10",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            items = []
            for r in rows:
                rj = r.get("rubric_json") or {}
                dims = rj.get("dimensions") or []
                items.append({
                    "name": r.get("name"),
                    "enabled": bool(r.get("enabled")),
                    "apply_to_classroom": bool(r.get("apply_to_classroom")),
                    "dimension_count": len(dims),
                    "dimensions": [
                        {
                            "name": d.get("name"),
                            "weight": d.get("weight"),
                            "sub_count": len(d.get("sub_indicators") or []),
                        }
                        for d in dims[:10]
                        if isinstance(d, dict)
                    ],
                })
            return {"ok": True, "count": len(items), "standards": items, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "query_zhixue_analytics":
            st_q = str(args.get("student_name") or "").strip()
            cls_q = str(args.get("class_name") or "").strip().lower()
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/zhixue_snapshots?select=class_name,subject_name,month,reports_count,students_count,avg_score_rate,weak_points_json,students_json,synced_at&workspace_id=eq.{q_ws}&order=synced_at.desc&limit=8",
                headers=admin_hdr,
                timeout=5.0,
            ) or []
            if cls_q:
                rows = [r for r in rows if cls_q in str(r.get("class_name") or "").lower()]
            if not rows:
                return {"ok": True, "count": 0, "message": "暂无已同步的智学网学情快照", "ms": int((time.time() - t0) * 1000)}
            out_snaps = []
            for r in rows[:3]:
                item = {
                    "class_name": r.get("class_name"),
                    "subject": r.get("subject_name"),
                    "month": r.get("month"),
                    "avg_score_rate": r.get("avg_score_rate"),
                    "students_count": r.get("students_count"),
                    "weak_points": (r.get("weak_points_json") or [])[:6],
                }
                if st_q:
                    sts = r.get("students_json") or []
                    matched_sts = [s for s in sts if isinstance(s, dict) and st_q in str(s.get("name") or s.get("studentName") or "")]
                    item["matched_students"] = matched_sts[:4]
                out_snaps.append(item)
            return {"ok": True, "count": len(out_snaps), "snapshots": out_snaps, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "search_open_questions":
            q_str = str(args.get("query") or "").strip()[:240]
            if not q_str:
                return {"ok": False, "error": "缺少搜题关键词"}
            va = voice_auth if isinstance(voice_auth, dict) else {}
            custom_oa = ""
            if va.get("using_custom_key") and va.get("effective_kind") == "openai" and va.get("custom_api_key"):
                custom_oa = str(va["custom_api_key"]).strip()
            allow_srv = bool(va.get("is_owner") is True)
            if not custom_oa and not allow_srv:
                return {"ok": False, "code": "byok_required", "error": "内测版实时语音全网搜题需自备 OpenAI API Key"}
            doc_port = int(os.environ.get("DOC_STUDIO_PORT", "18766"))
            svc_key = str(cfg.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
            ds_res = _http_json(
                f"http://127.0.0.1:{doc_port}/search/questions",
                headers={"Content-Type": "application/json", "X-EduPi-Service-Key": svc_key},
                body={
                    "query": q_str,
                    "grade": str(args.get("grade") or "").strip()[:32],
                    "subject": str(args.get("subject") or "").strip()[:32],
                    "count": max(1, min(6, int(args.get("count") or 3))),
                    "enrich_pages": False,
                    **({"api_key_override": custom_oa} if custom_oa else {}),
                    "allow_server_key": allow_srv,
                },
                method="POST",
                timeout=22.0,
            ) or {}
            if ds_res.get("ok") and ds_res.get("summary"):
                return {
                    "ok": True,
                    "summary": str(ds_res.get("summary"))[:1400],
                    "citations": (ds_res.get("open_citations") or ds_res.get("citations") or [])[:4],
                    "login_required": False,
                    "ms": int((time.time() - t0) * 1000),
                }
            return {"ok": False, "error": str(ds_res.get("error") or "全网公开搜题暂未返回结果")}

        if fn_name == "web_search_quick":
            q_str = str(args.get("query") or "").strip()[:200]
            if not q_str:
                return {"ok": False, "error": "缺少检索关键词"}
            va = voice_auth if isinstance(voice_auth, dict) else {}
            using_own_oa = bool(va.get("using_custom_key") and va.get("effective_kind") == "openai" and va.get("custom_api_key"))
            if using_own_oa:
                oa_key = str(va["custom_api_key"]).strip()
            elif va.get("is_owner") is True:
                oa_key = (cfg.get("OPENAI_REALTIME_API_KEY") or os.environ.get("OPENAI_REALTIME_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip()
            else:
                oa_key = ""
            if oa_key and (using_own_oa or not is_openai_server_key_cooling_down()):
                try:
                    oa_res = _http_json(
                        "https://api.openai.com/v1/responses",
                        headers={"Authorization": f"Bearer {oa_key}", "Content-Type": "application/json"},
                        body={
                            "model": "gpt-4.1-mini",
                            "tools": [{"type": "web_search_preview", "search_context_size": "low"}],
                            "input": f"请简洁联网检索以下教研/实时问题，用 2-3 句中文直接给核心结论：{q_str}",
                        },
                        method="POST",
                        timeout=12.0,
                    ) or {}
                    answer_parts = []
                    if isinstance(oa_res.get("output_text"), str) and oa_res["output_text"].strip():
                        answer_parts.append(oa_res["output_text"].strip())
                    else:
                        for item in (oa_res.get("output") or []):
                            if isinstance(item, dict) and item.get("type") == "message":
                                for c in (item.get("content") or []):
                                    if isinstance(c, dict) and isinstance(c.get("text"), str):
                                        answer_parts.append(c["text"].strip())
                    summary_txt = "\n".join(p for p in answer_parts if p)[:600]
                    if summary_txt:
                        return {"ok": True, "summary": summary_txt, "ms": int((time.time() - t0) * 1000)}
                except Exception as oa_err:
                    if not using_own_oa and is_openai_quota_error(oa_err):
                        mark_openai_quota_exhausted(str(oa_err))
            # Zero-OpenAI-credit fallback: route through local edupi-doc-studio /search/web
            studio_url = (cfg.get("EDUPI_DOC_STUDIO_URL") or "http://127.0.0.1:18766").rstrip("/")
            svc_key = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
            if svc_key:
                try:
                    ds_res = _http_json(
                        f"{studio_url}/search/web",
                        headers={"Content-Type": "application/json", "X-EduPi-Service-Key": svc_key},
                        body={"query": q_str, "mode": "general", "allow_server_key": True},
                        method="POST",
                        timeout=15.0,
                    ) or {}
                    if ds_res.get("ok") and ds_res.get("summary"):
                        return {"ok": True, "summary": str(ds_res["summary"])[:600], "ms": int((time.time() - t0) * 1000)}
                except Exception:
                    pass
            return {"ok": False, "error": "联网检索暂未返回有效摘要"}

        # === Full-Access WSLH (万事留痕) Read Tools ===
        if fn_name == "wslh_attendance_query":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            dt = str(args.get("date") or bj_today).strip()[:10]
            bj_hr = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).hour
            slot = args.get("slot") if args.get("slot") in ("am", "pm") else ("am" if bj_hr < 12 else "pm")
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            rows = wslh_call_core_sync(wslh_token, "attendance.get", {**c_param, "date": dt, "slot": slot}, timeout=6.0) or []
            abn = [
                {"name": r.get("name"), "status": r.get("status"), "remark": r.get("remark") or ""}
                for r in rows
                if isinstance(r, dict) and r.get("status") and r.get("status") != "present"
            ]
            return {
                "ok": True,
                "date": dt,
                "slot": slot,
                "total": len(rows),
                "abnormal_count": len(abn),
                "abnormal_students": abn[:15],
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_homework_and_tasks":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            hws = wslh_call_core_sync(wslh_token, "homework.list", {**c_param, "limit": 10}, timeout=6.0) or []
            cts = wslh_call_core_sync(wslh_token, "task.list", {**c_param, "filter": "all"}, timeout=6.0) or []
            return {
                "ok": True,
                "homeworks": [
                    {"title": h.get("title"), "subject": h.get("subject"), "date": h.get("date"), "summary": h.get("summary")}
                    for h in hws[:8]
                    if isinstance(h, dict)
                ],
                "class_tasks": [
                    {"title": t.get("title"), "completed": t.get("completedCount"), "total": t.get("totalCount"), "status": t.get("status")}
                    for t in cts[:8]
                    if isinstance(t, dict)
                ],
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_risks_and_followups":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            rks = wslh_call_core_sync(wslh_token, "risk.list", c_param, timeout=6.0) or []
            fus = wslh_call_core_sync(wslh_token, "followup.list", {**c_param, "status": "open"}, timeout=6.0) or []
            return {
                "ok": True,
                "risks": [
                    {"student": r.get("studentName"), "level": r.get("level"), "title": r.get("title"), "status": r.get("status")}
                    for r in rks[:10]
                    if isinstance(r, dict)
                ],
                "open_followups": [
                    {"student": f.get("studentName"), "reason": f.get("reason"), "priority": f.get("priority")}
                    for f in fus[:10]
                    if isinstance(f, dict)
                ],
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_grades_overview":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            res = wslh_call_core_sync(wslh_token, "gradeAnalysis.listImports", {**c_param, "paginated": True, "pageSize": 10}, timeout=6.0) or []
            raw_exams = res if isinstance(res, list) else ((res.get("items") or []) if isinstance(res, dict) else [])
            exams = [e for e in raw_exams if isinstance(e, dict)]
            kw = str(args.get("exam_keyword") or "").strip().lower()
            st_q = str(args.get("student_name") or "").strip()
            if kw:
                exams = [e for e in exams if kw in str(e.get("title") or e.get("examName") or "").lower()]
            out_ex = []
            for e in exams[:4]:
                if not isinstance(e, dict):
                    continue
                rows_e = e.get("rows") or e.get("students") or []
                picked = [r for r in rows_e if isinstance(r, dict) and st_q in str(r.get("studentName") or r.get("name") or "")] if st_q else rows_e[:8]
                out_ex.append({
                    "title": e.get("title") or e.get("examName"),
                    "date": e.get("examDate") or e.get("date"),
                    "averageTotal": e.get("averageTotal"),
                    "maxTotal": e.get("maxTotal"),
                    "passRate": e.get("passRate"),
                    "rows": [
                        {"name": r.get("studentName") or r.get("name"), "total": r.get("total") or r.get("totalScore"), "rank": r.get("rank") or r.get("classRank")}
                        for r in picked[:8]
                        if isinstance(r, dict)
                    ],
                })
            return {"ok": True, "exam_count": len(exams), "exams": out_ex, "ms": int((time.time() - t0) * 1000)}

        if fn_name == "wslh_seating_and_timetable":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            seat_ctx = {}
            tt_obj = None
            errs = []
            try:
                seat_ctx = wslh_call_core_sync(wslh_token, "seating.context", c_param, timeout=5.0) or {}
            except Exception as exc:
                errs.append(str(exc)[:100])
            try:
                tt_obj = wslh_call_core_sync(wslh_token, "class.timetable.get", c_param, timeout=5.0)
            except Exception as exc:
                errs.append(str(exc)[:100])
            if len(errs) == 2:
                return {"ok": False, "error": f"万事留痕查询失败（可能登录已过期）：{errs[0]}"}
            return {
                "ok": True,
                "seating_students": [
                    {"name": s.get("name"), "seatNo": s.get("seatNo")}
                    for s in (seat_ctx.get("students") or [])[:45]
                    if isinstance(s, dict)
                ],
                "class_timetable": {
                    "title": (tt_obj or {}).get("title") if isinstance(tt_obj, dict) else None,
                    "entries": ((tt_obj or {}).get("entries") or [])[:45] if isinstance(tt_obj, dict) else [],
                },
                "partial_warning": errs[0] if errs else None,
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_duty_and_pe":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            c_param = {"classId": wslh_class_id} if wslh_class_id else {}
            d_today = wslh_call_core_sync(wslh_token, "duty.getToday", c_param, timeout=5.0) or {}
            pe = {}
            try:
                pe = wslh_call_core_sync(wslh_token, "pe.semesterStat", c_param, timeout=5.0) or {}
            except Exception:
                pass
            return {
                "ok": True,
                "duty_today": d_today,
                "pe_class_rate": pe.get("classRate"),
                "pe_warning_count": pe.get("warningCount"),
                "ms": int((time.time() - t0) * 1000),
            }

        if fn_name == "wslh_student_dossier":
            if not wslh_token:
                return {"ok": False, "error": "尚未连接万事留痕账号"}
            st, err = resolve_wslh_student_sync(wslh_token, str(args.get("student_name") or ""), wslh_class_id)
            if err or not st:
                return {"ok": False, "error": err or "未找到学生"}
            sid = str(st.get("_id") or st.get("id") or "")
            prof = wslh_call_core_sync(
                wslh_token,
                "students.profile",
                {**({"classId": wslh_class_id} if wslh_class_id else {}), "studentId": sid},
                timeout=6.0,
            ) or {}
            return {
                "ok": True,
                "student": st.get("name"),
                "summary": prof.get("summary"),
                "recent_behavior": (prof.get("behaviorRecords") or [])[:6],
                "attendance_issues": (prof.get("attendanceRecords") or [])[:6],
                "risks": (prof.get("risks") or [])[:5],
                "followups": (prof.get("followups") or [])[:5],
                "ms": int((time.time() - t0) * 1000),
            }

        return {"ok": False, "error": f"未知工具：{fn_name}"}
    except Exception as exc:
        log.warning("Voice tool %s failed: %s", fn_name, exc)
        return {"ok": False, "error": str(exc)[:180]}


def ensure_voice_session_sync(
    cfg: dict,
    workspace_id: str,
    user_id: str,
    session_id: str,
    title_hint: str = "",
    prefix: str = "📞",
) -> str:
    clean_sid = (session_id or "").strip()
    if clean_sid:
        return clean_sid
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc or not workspace_id:
        return ""
    bj_now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
    clean_hint = (title_hint or "").strip().replace("\n", " ")[:22]
    title = f"{prefix} {clean_hint}" if clean_hint else f"{prefix} 实时通话 · {bj_now.strftime('%m/%d %H:%M')}"
    new_sid = f"voice-{uuid.uuid4().hex[:12]}"
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    rest_headers = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    try:
        _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/chat_sessions",
            headers=rest_headers,
            body={
                "workspace_id": workspace_id,
                "session_id": new_sid,
                "title": title,
                "status": "idle",
                "source_kind": "mobile",
                "created_by": user_id or None,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
            method="POST",
            timeout=5.0,
        )
        return new_sid
    except Exception as exc:
        log.warning("ensure_voice_session_sync failed: %s", exc)
        return ""


def persist_voice_turn_sync(
    cfg: dict,
    workspace_id: str,
    session_id: str,
    provider_id: str,
    user_text: str,
    assistant_text: str,
    user_id: str = "",
    prefix: str = "📞",
) -> str:
    if not user_text and not assistant_text:
        return session_id or ""
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc:
        return session_id or ""
    effective_sid = ensure_voice_session_sync(
        cfg,
        workspace_id,
        user_id,
        session_id,
        title_hint=user_text or assistant_text,
        prefix=prefix,
    )
    if not effective_sid:
        return ""
    rest_headers = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    rows = []
    runner_id = f"realtime-{provider_id}"
    if user_text:
        rows.append(
            {
                "workspace_id": workspace_id,
                "session_id": effective_sid,
                "message_id": f"voice-u-{uuid.uuid4().hex[:12]}",
                "role": "user",
                "content": f"{prefix} {user_text}",
                "status": "completed",
                "runner_kind": "cloud",
                "runner_id": runner_id,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
        )
    if assistant_text:
        t2 = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(milliseconds=10)).isoformat()
        rows.append(
            {
                "workspace_id": workspace_id,
                "session_id": effective_sid,
                "message_id": f"voice-a-{uuid.uuid4().hex[:12]}",
                "role": "assistant",
                "content": assistant_text,
                "status": "completed",
                "runner_kind": "cloud",
                "runner_id": runner_id,
                "created_at": t2,
                "updated_at": t2,
            }
        )
    if rows:
        try:
            _http_json(f"{SUPABASE_LOCAL}/rest/v1/chat_messages", headers=rest_headers, body=rows, method="POST", timeout=5.0)
            preview = (assistant_text or user_text)[:120]
            _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/chat_sessions?workspace_id=eq.{urllib.parse.quote(workspace_id)}&session_id=eq.{urllib.parse.quote(effective_sid)}",
                headers=rest_headers,
                body={"last_message_preview": preview, "updated_at": now_iso},
                method="PATCH",
                timeout=5.0,
            )
        except Exception as exc:
            log.warning("persist_voice_turn failed: %s", exc)
    return effective_sid


# ============================================================================
# Ultra-Fast Walkie-Talkie HTTP Command Engine (~1.5s ASR + Tool Router + DB!)
# ============================================================================

def _detect_compressed_ext(raw: bytes, hint: str = "") -> str | None:
    if len(raw) >= 12:
        if raw[4:8] == b"ftyp":
            return "m4a"
        if raw[:3] == b"ID3" or (raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0):
            return "mp3"
        if raw[:4] == b"OggS":
            return "ogg"
        if raw[:4] == b"\x1a\x45\xdf\xa3":
            return "webm"
        if raw[:4] == b"RIFF" and raw[8:12] == b"WAVE":
            return None
    h = (hint or "").lower().strip().lstrip(".")
    if h in ("m4a", "mp4", "aac", "mp3", "ogg", "webm"):
        return h
    return None


def _wav_to_pcm16_16k_pure(raw: bytes) -> bytes:
    """Pure-Python RIFF WAV -> 16kHz mono PCM16 fallback when ffmpeg is absent."""
    if len(raw) <= 44 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
        usable = len(raw) - (len(raw) % 2)
        return raw[:usable]
    channels = 1
    sample_rate = 16000
    bits_per_sample = 16
    data_bytes = raw[44:]
    off = 12
    while off + 8 <= len(raw):
        cid = raw[off : off + 4]
        csz = struct.unpack_from("<I", raw, off + 4)[0]
        cstart = off + 8
        cend = min(len(raw), cstart + csz)
        if cid == b"fmt " and cstart + 16 <= len(raw):
            channels = max(1, struct.unpack_from("<H", raw, cstart + 2)[0])
            sample_rate = max(8000, struct.unpack_from("<I", raw, cstart + 4)[0])
            bits_per_sample = max(8, struct.unpack_from("<H", raw, cstart + 14)[0])
        elif cid == b"data":
            data_bytes = raw[cstart : (len(raw) if csz in (0, 0xFFFFFFFF) else cend)]
            break
        if csz == 0 and off + 8 >= len(raw):
            break
        off = cstart + csz + (csz % 2)
    if bits_per_sample == 16 and channels == 1 and sample_rate == 16000:
        usable = len(data_bytes) - (len(data_bytes) % 2)
        return data_bytes[:usable]
    if bits_per_sample != 16:
        usable = len(data_bytes) - (len(data_bytes) % 2)
        return data_bytes[:usable]
    usable = len(data_bytes) - (len(data_bytes) % (2 * channels))
    src = array.array("h")
    src.frombytes(data_bytes[:usable])
    if channels > 1:
        mono = array.array("h", (sum(src[i : i + channels]) // channels for i in range(0, len(src), channels)))
    else:
        mono = src
    if sample_rate == 16000 or not mono:
        return mono.tobytes()
    out_len = max(1, int(round(len(mono) * 16000.0 / sample_rate)))
    out = array.array("h")
    ratio = sample_rate / 16000.0
    n_mono = len(mono)
    for i in range(out_len):
        pos = i * ratio
        idx = int(pos)
        frac = pos - idx
        s0 = mono[idx] if idx < n_mono else mono[-1]
        s1 = mono[idx + 1] if (idx + 1) < n_mono else s0
        out.append(max(-32768, min(32767, int(s0 + (s1 - s0) * frac))))
    return out.tobytes()


def decode_audio_to_pcm16_16k_sync(audio_b64: str, audio_format: str = "m4a") -> bytes:
    """Decodes m4a/mp4/mp3/ogg/webm/wav/pcm16 base64 into exact 16kHz mono signed PCM16."""
    clean_b64 = re.sub(r"^data:[^;]+;base64,", "", str(audio_b64 or "").strip())
    clean_b64 = re.sub(r"\s+", "", clean_b64)
    raw = base64.b64decode(clean_b64)
    if not raw:
        return b""
    fmt = (audio_format or "").lower().strip().lstrip(".")
    compressed_ext = _detect_compressed_ext(raw, fmt)
    if fmt == "pcm16" and not compressed_ext and not (len(raw) > 12 and raw[:4] == b"RIFF"):
        usable = len(raw) - (len(raw) % 2)
        return raw[:usable]

    ffmpeg_bin = shutil.which("ffmpeg")
    if compressed_ext or (ffmpeg_bin and len(raw) > 44 and raw[:4] == b"RIFF"):
        if not ffmpeg_bin:
            raise RuntimeError("云端音频解码组件 ffmpeg 未安装，暂无法解析压缩录音")
        ext = compressed_ext or "wav"
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(prefix="edupi_asr_", suffix=f".{ext}", delete=False) as tf:
                tf.write(raw)
                tmp_path = tf.name
            proc = subprocess.run(
                [
                    ffmpeg_bin,
                    "-nostdin",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    tmp_path,
                    "-f",
                    "s16le",
                    "-acodec",
                    "pcm_s16le",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "pipe:1",
                ],
                capture_output=True,
                timeout=12.0,
                check=False,
            )
            if proc.returncode != 0 or not proc.stdout:
                err_s = (proc.stderr or b"").decode("utf-8", errors="ignore").strip()[:160]
                raise RuntimeError(f"音频解码失败：{err_s or 'empty output'}")
            usable = len(proc.stdout) - (len(proc.stdout) % 2)
            return proc.stdout[:usable]
        finally:
            if tmp_path:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
    return _wav_to_pcm16_16k_pure(raw)


async def _transcribe_pcm16_via_qwen_realtime(cfg: dict, pcm16: bytes, api_key: str) -> str:
    url = f"{cfg['QWEN_AUDIO_REALTIME_WS_URL']}?model={urllib.parse.quote(cfg['QWEN_AUDIO_REALTIME_MODEL'])}"
    ur, uw = await open_upstream_ws(url, api_key, timeout=9.0)
    try:
        created = await asyncio.wait_for(ws_recv_message(ur, uw, is_client_side=True), timeout=7.0)
        if not created or created[0] != 1:
            raise RuntimeError("通义语音转写建连失败")
        created_ev = json.loads(created[1].decode("utf-8", errors="ignore"))
        if created_ev.get("type") == "error":
            raise RuntimeError(str((created_ev.get("error") or {}).get("message") or "通义语音服务拒绝连接"))

        await ws_send_json(
            uw,
            {
                "type": "session.update",
                "session": {
                    "modalities": ["text"],
                    "input_audio_format": "pcm16",
                    "turn_detection": None,
                    "input_audio_transcription": {"model": "fun-asr"},
                },
            },
            mask_client=True,
        )
        upd_deadline = time.time() + 7.0
        while time.time() < upd_deadline:
            m = await asyncio.wait_for(ws_recv_message(ur, uw, is_client_side=True), timeout=6.0)
            if not m or m[0] == 8:
                raise RuntimeError("通义语音转写初始化中断")
            if m[0] == 1:
                ev = json.loads(m[1].decode("utf-8", errors="ignore"))
                if ev.get("type") == "session.updated":
                    break
                if ev.get("type") == "error":
                    raise RuntimeError(str((ev.get("error") or {}).get("message") or "通义转写参数错误"))

        # Append 0.5s trailing digital silence so fun-asr deterministically flushes the last phrase
        padded = pcm16 + (b"\x00" * 16000)
        for off in range(0, len(padded), 16000):
            await ws_send_json(
                uw,
                {
                    "type": "input_audio_buffer.append",
                    "audio": base64.b64encode(padded[off : off + 16000]).decode("ascii"),
                },
                mask_client=True,
            )
        await ws_send_json(uw, {"type": "input_audio_buffer.commit"}, mask_client=True)

        final_transcript = ""
        partial_stash = ""
        deadline = time.time() + 14.0
        while time.time() < deadline:
            rem = max(0.5, min(6.0, deadline - time.time()))
            try:
                m = await asyncio.wait_for(ws_recv_message(ur, uw, is_client_side=True), timeout=rem)
            except asyncio.TimeoutError:
                break
            if not m or m[0] == 8:
                break
            if m[0] != 1:
                continue
            ev = json.loads(m[1].decode("utf-8", errors="ignore"))
            et = str(ev.get("type") or "")
            if et == "conversation.item.input_audio_transcription.completed":
                final_transcript = str(ev.get("transcript") or "").strip()
                break
            if et == "conversation.item.input_audio_transcription.delta":
                st = str(ev.get("stash") or ev.get("text") or "").strip()
                if st:
                    partial_stash = st
            elif et == "error":
                raise RuntimeError(str((ev.get("error") or {}).get("message") or "通义语音转写报错"))
        return final_transcript or partial_stash
    finally:
        try:
            uw.close()
        except Exception:
            pass


def transcribe_audio_qwen_realtime_sync(
    cfg: dict,
    audio_b64: str,
    audio_format: str = "m4a",
    api_key_override: str | None = None,
    allow_server_fallback: bool = True,
) -> str:
    api_key = (
        (api_key_override or "").strip()
        or (cfg.get("QWEN_AUDIO_API_KEY", "").strip() if allow_server_fallback else "")
    )
    if not api_key:
        raise RuntimeError("云端未配置通义语音转写密钥")
    pcm16 = decode_audio_to_pcm16_16k_sync(audio_b64, audio_format=audio_format)
    if len(pcm16) < 3200 or compute_pcm16_rms(pcm16) < 0.0018:
        return ""
    return asyncio.run(_transcribe_pcm16_via_qwen_realtime(cfg, pcm16, api_key))


def transcribe_audio_openai_sync(
    cfg: dict,
    audio_b64: str,
    audio_format: str = "m4a",
    api_key_override: str | None = None,
    allow_server_fallback: bool = False,
) -> str:
    api_key = (
        (api_key_override or "").strip()
        or (cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if allow_server_fallback else "")
    )
    if not api_key:
        raise RuntimeError("对讲机语音转写需自备 OpenAI API Key 或剩余体验次数")
    raw = base64.b64decode(audio_b64)
    fmt = (audio_format or "m4a").lower().strip()
    if fmt == "pcm16":
        raw = wrap_pcm16_as_wav(raw, sample_rate=16000, channels=1)
        filename = "walkie.wav"
        ctype = "audio/wav"
    elif fmt == "wav":
        filename = "walkie.wav"
        ctype = "audio/wav"
    else:
        filename = "walkie.m4a"
        ctype = "audio/mp4"

    boundary = f"----EduPiBoundary{uuid.uuid4().hex}"
    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\ngpt-4o-mini-transcribe\r\n".encode("utf-8"),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nzh\r\n".encode("utf-8"),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {ctype}\r\n\r\n".encode("utf-8")
        + raw
        + b"\r\n",
        f"--{boundary}--\r\n".encode("utf-8"),
    ]
    body_bytes = b"".join(parts)
    req = urllib.request.Request(
        "https://api.openai.com/v1/audio/transcriptions",
        data=body_bytes,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            parsed = json.loads(resp.read().decode("utf-8"))
            return str(parsed.get("text") or "").strip()
    except urllib.error.HTTPError as herr:
        err_body = herr.read().decode("utf-8", errors="ignore")[:240]
        raise RuntimeError(f"OpenAI ASR HTTP {herr.code}: {err_body}") from herr


def _format_chat_tools(raw_tools: list[dict]) -> list[dict]:
    out = []
    for t in raw_tools:
        out.append(
            {
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": t["parameters"],
                },
            }
        )
    return out


def _get_workspace_tool_preset_sync(cfg: dict, workspace_id: str) -> str:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc or not workspace_id:
        return "full"
    try:
        rows = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/workspace_ai_settings?workspace_id=eq.{urllib.parse.quote(workspace_id)}&select=tool_preset&limit=1",
            headers={
                "apikey": svc,
                "Authorization": f"Bearer {svc}",
                "Accept-Profile": "edupi",
            },
            timeout=3.0,
        ) or []
        if rows and isinstance(rows[0], dict):
            preset = str(rows[0].get("tool_preset") or "full").strip()
            if preset in ("full", "teaching_only", "none"):
                return preset
    except Exception:
        pass
    return "full"


def run_walkie_talkie_command_sync(cfg: dict, req_body: dict) -> dict:
    t_all = time.time()
    token = str(req_body.get("token") or "")
    workspace_id = str(req_body.get("workspace_id") or "")
    session_id = str(req_body.get("session_id") or "")
    wslh_token = str(req_body.get("wslh_session_token") or "").strip()
    wslh_class_id = str(req_body.get("wslh_class_id") or "").strip()
    wslh_class_name = str(req_body.get("wslh_class_name") or "").strip()
    screen_context = str(req_body.get("screen_context") or "").strip()
    client_app_state = req_body.get("client_app_state") if isinstance(req_body.get("client_app_state"), dict) else None
    audio_b64 = str(req_body.get("audio_b64") or "").strip()
    audio_format = str(req_body.get("audio_format") or "m4a").strip()
    direct_text = str(req_body.get("text") or "").strip()

    user_id, briefing = verify_user_and_load_briefing_sync(
        cfg,
        token,
        workspace_id,
        screen_context=screen_context,
        wslh_linked=bool(wslh_token),
        wslh_class_name=wslh_class_name,
        client_app_state=client_app_state,
    )

    voice_auth = authorize_voice_quota_sync(
        cfg,
        token,
        workspace_id,
        provider_id="qwen" if is_openai_server_key_cooling_down() else "openai",
        kind="qwen" if is_openai_server_key_cooling_down() else "openai",
        consume_quota=True,
    )
    using_custom_openai = bool(
        voice_auth.get("using_custom_key")
        and voice_auth.get("effective_kind") == "openai"
        and voice_auth.get("custom_api_key")
    )
    using_custom_qwen = bool(
        voice_auth.get("using_custom_key")
        and voice_auth.get("effective_kind") == "qwen"
        and voice_auth.get("custom_api_key")
    )
    allow_server = voice_auth.get("allow_server_fallback") is True
    openai_key = (
        str(voice_auth["custom_api_key"]).strip()
        if using_custom_openai
        else (cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if allow_server else "")
    )
    qwen_key = (
        str(voice_auth["custom_api_key"]).strip()
        if using_custom_qwen
        else (cfg.get("QWEN_AUDIO_API_KEY", "").strip() if allow_server else "")
    )
    if not openai_key and not qwen_key:
        if not allow_server:
            return {"ok": False, "code": "byok_required", "error": "对讲机极速指令需自备语音 API Key 或剩余体验次数"}
        return {"ok": False, "error": "云端未配置指令路由模型密钥"}

    ms_asr = 0
    if direct_text:
        transcript = direct_text[:600]
    elif audio_b64:
        t_asr = time.time()
        transcript = ""
        try_openai_asr = bool(openai_key) and (using_custom_openai or not is_openai_server_key_cooling_down())
        asr_err: Exception | None = None
        if try_openai_asr:
            try:
                transcript = transcribe_audio_openai_sync(
                    cfg,
                    audio_b64,
                    audio_format=audio_format,
                    api_key_override=openai_key,
                    allow_server_fallback=False,
                )
            except Exception as exc:
                asr_err = exc
                if not using_custom_openai and is_openai_quota_error(exc):
                    mark_openai_quota_exhausted(str(exc))
                if not qwen_key:
                    raise
        if (not try_openai_asr or asr_err is not None) and qwen_key:
            transcript = transcribe_audio_qwen_realtime_sync(
                cfg,
                audio_b64,
                audio_format=audio_format,
                api_key_override=qwen_key,
                allow_server_fallback=False,
            )
        ms_asr = int((time.time() - t_asr) * 1000)
    else:
        return {"ok": False, "error": "未收到语音或指令内容"}

    if not transcript:
        return {"ok": False, "error": "没听清楚，请按住重新说一句"}

    tool_preset = _get_workspace_tool_preset_sync(cfg, workspace_id)
    if tool_preset == "none":
        active_tools = []
    else:
        active_tools = list(REALTIME_OPENAI_TOOLS) + (list(WSLH_VOICE_TOOLS) if wslh_token else [])
    chat_tools = _format_chat_tools(active_tools)

    t_llm = time.time()
    base_messages = [
        {
            "role": "system",
            "content": briefing
            + "\n你当前处于「对讲机极速执行模式」：如果老师的这句话需要建任务、改任务、设提醒、查学生/记观察、查/加日程、记教学记忆、查班情、记行为分/表扬/留痕/跟进、控制 App 开关/配色/界面、或派后台起草，请直接调用对应工具（支持一次调多个）；如果只是简单问答，直接用 1 句 35 字以内中文回答。绝不自动发家长群/微信通知。",
        },
        {"role": "user", "content": transcript},
    ]

    llm_res: dict = {}
    llm_err: Exception | None = None
    try_openai_llm = bool(openai_key) and (using_custom_openai or not is_openai_server_key_cooling_down())
    if try_openai_llm:
        oai_body: dict = {
            "model": "gpt-4.1-mini",
            "temperature": 0.1,
            "max_tokens": 512,
            "messages": base_messages,
        }
        if chat_tools:
            oai_body["tools"] = chat_tools
            oai_body["tool_choice"] = "auto"
        try:
            llm_res = _http_json(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {openai_key}",
                    "Content-Type": "application/json",
                },
                body=oai_body,
                method="POST",
                timeout=12.0,
            ) or {}
        except Exception as exc:
            llm_err = exc
            if not using_custom_openai and is_openai_quota_error(exc):
                mark_openai_quota_exhausted(str(exc))

    if not llm_res and qwen_key:
        qwen_base = (cfg.get("QWEN_AUDIO_BASE_URL") or "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1").rstrip("/")
        qwen_model = (cfg.get("QWEN_AUDIO_WALKIE_LLM_MODEL") or "qwen3.8-flash").strip()
        qwen_body: dict = {
            "model": qwen_model,
            "temperature": 0.1,
            "max_tokens": 512,
            "messages": base_messages,
        }
        if chat_tools:
            qwen_body["tools"] = chat_tools
            qwen_body["tool_choice"] = "auto"
        try:
            llm_res = _http_json(
                f"{qwen_base}/chat/completions",
                headers={
                    "Authorization": f"Bearer {qwen_key}",
                    "Content-Type": "application/json",
                },
                body=qwen_body,
                method="POST",
                timeout=14.0,
            ) or {}
            llm_err = None
        except Exception as qexc:
            llm_err = qexc

    if not llm_res and allow_server and cfg.get("EDUPI_CLOUD_LLM_API_KEY") and cfg.get("EDUPI_CLOUD_LLM_BASE_URL"):
        c_base = cfg["EDUPI_CLOUD_LLM_BASE_URL"].rstrip("/")
        c_model = (cfg.get("EDUPI_CLOUD_LLM_MODEL") or "deepseek-chat").strip()
        c_body: dict = {
            "model": c_model,
            "temperature": 0.1,
            "max_tokens": 512,
            "messages": base_messages,
        }
        if chat_tools:
            c_body["tools"] = chat_tools
            c_body["tool_choice"] = "auto"
        llm_res = _http_json(
            f"{c_base}/chat/completions",
            headers={
                "Authorization": f"Bearer {cfg['EDUPI_CLOUD_LLM_API_KEY']}",
                "Content-Type": "application/json",
            },
            body=c_body,
            method="POST",
            timeout=14.0,
        ) or {}
        llm_err = None

    if not llm_res and llm_err is not None:
        raise llm_err
    ms_llm = int((time.time() - t_llm) * 1000)

    choice_msg = (((llm_res.get("choices") or [{}])[0]).get("message") or {})
    tool_calls = choice_msg.get("tool_calls") or []
    direct_reply = str(choice_msg.get("content") or "").strip()

    t_tools = time.time()
    actions = []
    read_summaries = []
    dispatched_sid = None
    for tc in tool_calls[:4]:
        fn = (tc.get("function") or {})
        fn_name = str(fn.get("name") or "")
        raw_args = str(fn.get("arguments") or "{}")
        if not fn_name or fn_name == "end_call":
            continue
        res = execute_voice_tool_sync(
            cfg,
            token,
            user_id,
            workspace_id,
            dispatched_sid or session_id,
            fn_name,
            raw_args,
            wslh_token=wslh_token,
            wslh_class_id=wslh_class_id,
            voice_auth=voice_auth,
        )
        if res.get("ok") and res.get("session_id"):
            dispatched_sid = str(res["session_id"])
        ok = bool(res.get("ok"))
        label = (
            str(res.get("undo_label") or "")
            or (
                f"已{TOOL_ZH_LABELS.get(fn_name, fn_name)}"
                + (f" · {str(res.get('title') or res.get('student') or res.get('name') or '')[:16]}" if (res.get("title") or res.get("student") or res.get("name")) else "")
            )
            if ok
            else f"{TOOL_ZH_LABELS.get(fn_name, fn_name)}失败：{str(res.get('error') or '')[:32]}"
        )
        actions.append(
            {
                "tool": fn_name,
                "label": label,
                "ok": ok,
                "undo_token": res.get("undo_token"),
                "ms": res.get("ms", 0),
                "error": None if ok else res.get("error"),
                **({"app_control": res["app_control"]} if ok and isinstance(res.get("app_control"), dict) else {}),
                **({"invalidate_scopes": res["invalidate_scopes"]} if ok and isinstance(res.get("invalidate_scopes"), list) else {}),
            }
        )
        if ok and fn_name == "wslh_class_brief":
            d = res.get("dashboard") or {}
            read_summaries.append(
                f"今日缺勤 {d.get('absentToday', 0)} 人，待跟进 {d.get('openFollowups', 0)} 项，活跃风险 {len(res.get('active_risks') or [])} 条"
            )
        elif ok and fn_name == "list_tasks":
            ts = res.get("tasks") or []
            if ts:
                read_summaries.append("待办：" + "、".join(str(x.get("title") or "")[:14] for x in ts[:3]))
            else:
                read_summaries.append("当前没有未完成任务")
        elif ok and fn_name == "lookup_student":
            st_list = res.get("students") or []
            if st_list:
                s0 = st_list[0]
                read_summaries.append(f"{s0.get('name')}（{s0.get('class_name') or '在册'}）近 {len(s0.get('recent_events') or [])} 条观察记录")
            else:
                read_summaries.append("未找到匹配学生档案")
        elif ok and fn_name == "get_preclass_brief_and_trends":
            pb = res.get("preclass_brief") or {}
            cands = [str(c.get("name") or "") for c in (pb.get("call_on_students") or []) if c.get("name")]
            read_summaries.append(
                f"{pb.get('headline') or '课前简报'}" + (f"，建议点名：{'、'.join(cands)}" if cands else "")
            )
        elif ok and fn_name == "check_care_radar_and_collections":
            cr = res.get("care_radar") or {}
            cols = res.get("collections") or []
            col_part = f"；清点卡 {len(cols)} 项（首项未交 {cols[0].get('pending', 0)} 人）" if cols else ""
            read_summaries.append(f"{cr.get('summary_line') or '近期状态平稳'}{col_part}")
        elif ok and fn_name == "manage_temp_schedule_override":
            read_summaries.append(str(res.get("added_description") or res.get("summary_line") or "已更新本周临时调课"))
        elif ok and fn_name == "voice_quick_dispatch_multi_student":
            read_summaries.append(
                f"已拆解 {res.get('matched_count', 0)} 条学生记录"
                + (f"（跳过 {res.get('skipped', 0)} 条）" if res.get("skipped") else "")
            )
        elif ok and fn_name == "manage_app_settings" and isinstance(res.get("ai_settings"), dict):
            ais = res.get("ai_settings") or {}
            t_lvl = ais.get("thinking_level", "off")
            e_tgt = ais.get("execution_target", "auto")
            t_pre = ais.get("tool_preset", "full")
            sk_n = len(res.get("skills") or [])
            std_n = len(res.get("classroom_standards") or [])
            rem_n = res.get("pending_reminders_count", 0)
            read_summaries.append(
                f"当前运行空间 {e_tgt}、思考深度 {t_lvl}、工具档位 {t_pre}，已配置 {sk_n} 项技能、{std_n} 套课堂标准，待办提醒 {rem_n} 条"
            )

    ms_tools = int((time.time() - t_tools) * 1000)

    if actions:
        ok_labels = [a["label"] for a in actions if a["ok"]]
        err_labels = [a["label"] for a in actions if not a["ok"]]
        if read_summaries:
            spoken_summary = "；".join(read_summaries)
        elif ok_labels:
            spoken_summary = "，".join(ok_labels)
        else:
            spoken_summary = "；".join(err_labels) or "未能完成指令"
    else:
        spoken_summary = direct_reply or "收到，已处理。"

    effective_sid = dispatched_sid or session_id
    if not dispatched_sid:
        try:
            effective_sid = persist_voice_turn_sync(
                cfg,
                workspace_id,
                effective_sid,
                "walkie-talkie",
                transcript,
                spoken_summary,
                user_id=user_id,
                prefix="🎙️",
            )
        except Exception:
            pass

    return {
        "ok": True,
        "session_id": effective_sid or None,
        "transcript": transcript,
        "spoken_summary": spoken_summary,
        "actions": actions,
        "ms_asr": ms_asr,
        "ms_llm": ms_llm,
        "ms_tools": ms_tools,
        "ms_total": int((time.time() - t_all) * 1000),
    }


async def _send_http_json(writer: asyncio.StreamWriter, status_code: int, obj: dict):
    reason = {200: "OK", 204: "No Content", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 500: "Internal Server Error"}.get(status_code, "OK")
    body = json.dumps(obj, ensure_ascii=False).encode("utf-8") if status_code != 204 else b""
    resp = (
        f"HTTP/1.1 {status_code} {reason}\r\n"
        "Content-Type: application/json; charset=utf-8\r\n"
        "Access-Control-Allow-Origin: *\r\n"
        "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
        "Access-Control-Allow-Headers: Authorization, Content-Type\r\n"
        f"Content-Length: {len(body)}\r\n"
        "Connection: close\r\n\r\n"
    ).encode("utf-8") + body
    writer.write(resp)
    await writer.drain()


# ============================================================================
# Per-Call Bidirectional Relay Handler (OpenAI GA Realtime + Qwen Realtime)
# ============================================================================

def _close_writer_quiet(writer: asyncio.StreamWriter | None) -> None:
    if writer is None:
        return
    try:
        writer.close()
    except Exception:
        pass


async def _open_qwen_tts_ready_slot(
    cfg: dict,
    api_key: str,
    voice_id: str,
    connect_timeout: float = 10.0,
    started_timeout: float = 10.0,
) -> tuple[asyncio.StreamReader, asyncio.StreamWriter, str, float, str]:
    """Opens a Qwen duplex TTS WebSocket and waits for `task-started` (zero token cost while idle)."""
    tts_url = cfg.get("QWEN_AUDIO_TTS_WS_URL") or "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference"
    tts_model = cfg.get("QWEN_AUDIO_TTS_MODEL") or "qwen-audio-3.0-tts-plus"
    tr, tw = await open_upstream_ws(tts_url, api_key, timeout=connect_timeout)
    tid = f"edupi-live-{uuid.uuid4().hex[:14]}"
    try:
        await ws_send_json(
            tw,
            {
                "header": {"action": "run-task", "task_id": tid, "streaming": "duplex"},
                "payload": {
                    "task_group": "audio",
                    "task": "tts",
                    "function": "SpeechSynthesizer",
                    "model": tts_model,
                    "parameters": {
                        "text_type": "PlainText",
                        "voice": voice_id,
                        "format": "pcm",
                        "sample_rate": 16000,
                        "volume": 65,
                        "rate": 1.06,
                        "pitch": 1.0,
                    },
                    "input": {},
                },
            },
            mask_client=True,
        )
        deadline = time.time() + started_timeout
        while time.time() < deadline:
            rem = max(0.5, min(6.0, deadline - time.time()))
            msg = await asyncio.wait_for(ws_recv_message(tr, tw, is_client_side=True), timeout=rem)
            if not msg or msg[0] == 8:
                raise RuntimeError("Qwen TTS 预热通道被关闭")
            if msg[0] == 1:
                ev = json.loads(msg[1].decode("utf-8", errors="ignore"))
                he = str((ev.get("header") or {}).get("event") or "")
                if he == "task-started":
                    return (tr, tw, tid, time.monotonic(), voice_id)
                if he == "task-failed":
                    err_m = str((ev.get("header") or {}).get("error_message") or "task-failed")
                    raise RuntimeError(f"Qwen TTS 预热失败: {err_m}")
        raise RuntimeError("Qwen TTS 预热等待 task-started 超时")
    except Exception:
        _close_writer_quiet(tw)
        raise


class GlobalQwenTtsPool:
    """Process-level standby pool of pre-warmed Qwen TTS (`task-started`) WebSockets.

    Eliminates 3-18s `run-task -> task-started` cold queue stalls on Turn 1 and after >28s pauses
    by keeping 2 hot slots ready for the default voice (and 1 for recently used voices) and
    proactively rotating them before expiry with zero idle token cost.
    """

    MAX_SLOT_AGE_SEC = 25.0
    REFRESH_AT_AGE_SEC = 13.0
    TARGET_STANDBY_DEFAULT = 2
    TARGET_STANDBY_ACTIVE = 1
    ACTIVE_VOICE_TTL_SEC = 180.0
    MAINTAIN_INTERVAL_SEC = 2.0

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.api_key = (cfg.get("QWEN_AUDIO_API_KEY") or "").strip()
        self.default_voice = (cfg.get("QWEN_AUDIO_TTS_VOICE") or "longanqian").strip() or "longanqian"
        self._slots: dict[str, list[tuple[asyncio.StreamReader, asyncio.StreamWriter, str, float, str]]] = {}
        self._warming: dict[str, set[asyncio.Task]] = {}
        self._voice_interest_until: dict[str, float] = {}
        self._fail_backoff_until: dict[str, float] = {}
        self._fail_streak: dict[str, int] = {}
        self._maintainer: asyncio.Task | None = None
        self._closed = False

    def is_enabled(self) -> bool:
        return bool(self.api_key) and not self._closed

    def start(self) -> None:
        if not self.is_enabled():
            return
        if self._maintainer is None or self._maintainer.done():
            self._maintainer = asyncio.create_task(self._maintain_loop())
        self._top_up_voice(self.default_voice)

    def register_voice_interest(self, voice_id: str) -> None:
        if not self.is_enabled() or not voice_id:
            return
        if voice_id != self.default_voice:
            self._voice_interest_until[voice_id] = time.monotonic() + self.ACTIVE_VOICE_TTL_SEC
        self._top_up_voice(voice_id)

    def _target_for_voice(self, voice_id: str, now: float) -> int:
        if voice_id == self.default_voice:
            return self.TARGET_STANDBY_DEFAULT
        if self._voice_interest_until.get(voice_id, 0.0) > now:
            return self.TARGET_STANDBY_ACTIVE
        return 0

    def _prune_voice(self, voice_id: str, now: float) -> list[tuple[asyncio.StreamReader, asyncio.StreamWriter, str, float, str]]:
        cur = self._slots.get(voice_id)
        if not cur:
            return []
        alive = []
        for slot in cur:
            tr, tw, _tid, ready_at, s_voice = slot
            if s_voice == voice_id and not tr.at_eof() and not tw.is_closing() and (now - ready_at) < self.MAX_SLOT_AGE_SEC:
                alive.append(slot)
            else:
                _close_writer_quiet(tw)
        if alive:
            self._slots[voice_id] = alive
        else:
            self._slots.pop(voice_id, None)
        return alive

    def _top_up_voice(self, voice_id: str) -> None:
        if not self.is_enabled():
            return
        now = time.monotonic()
        alive = self._prune_voice(voice_id, now)
        target = self._target_for_voice(voice_id, now)
        if target <= 0:
            for slot in alive:
                _close_writer_quiet(slot[1])
            self._slots.pop(voice_id, None)
            return
        # Count fresh slots (not yet nearing refresh threshold) so replacement warms before expiry!
        fresh_count = sum(1 for s in alive if (now - s[3]) < self.REFRESH_AT_AGE_SEC)
        inflight = self._warming.setdefault(voice_id, set())
        inflight.difference_update({t for t in inflight if t.done()})
        needed = target - (fresh_count + len(inflight))
        if needed <= 0:
            return
        if now < self._fail_backoff_until.get(voice_id, 0.0):
            return
        max_spawn = min(needed, max(0, target - len(inflight)))
        for _ in range(max_spawn):
            task = asyncio.create_task(self._warm_one(voice_id))
            inflight.add(task)
            task.add_done_callback(lambda t, v=voice_id: self._warming.get(v, set()).discard(t))

    async def _warm_one(self, voice_id: str) -> None:
        t0 = time.monotonic()
        try:
            slot = await _open_qwen_tts_ready_slot(self.cfg, self.api_key, voice_id, connect_timeout=10.0, started_timeout=13.0)
            now = time.monotonic()
            if self._closed or self._target_for_voice(voice_id, now) <= 0:
                _close_writer_quiet(slot[1])
                return
            alive = self._prune_voice(voice_id, now)
            max_keep = self._target_for_voice(voice_id, now) + 1
            while len(alive) >= max_keep:
                oldest = alive.pop(0)
                _close_writer_quiet(oldest[1])
            alive.append(slot)
            self._slots[voice_id] = alive
            self._fail_streak[voice_id] = 0
            self._fail_backoff_until.pop(voice_id, None)
            log.info(
                "Global Qwen TTS hot slot ready voice=%s warm=%.0fms pool=%d",
                voice_id,
                (now - t0) * 1000.0,
                len(alive),
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            streak = self._fail_streak.get(voice_id, 0) + 1
            self._fail_streak[voice_id] = streak
            backoff = min(8.0, 1.2 * (2 ** min(streak - 1, 3)))
            self._fail_backoff_until[voice_id] = time.monotonic() + backoff
            log.warning(
                "Global Qwen TTS hot slot warm failed voice=%s streak=%d retry_in=%.1fs: %s",
                voice_id,
                streak,
                backoff,
                str(exc)[:120],
            )

    async def _maintain_loop(self) -> None:
        try:
            while not self._closed:
                now = time.monotonic()
                voices = {self.default_voice} | set(self._slots.keys()) | set(self._voice_interest_until.keys())
                for v in voices:
                    if v != self.default_voice and self._voice_interest_until.get(v, 0.0) <= now:
                        self._voice_interest_until.pop(v, None)
                    self._top_up_voice(v)
                await asyncio.sleep(self.MAINTAIN_INTERVAL_SEC)
        except asyncio.CancelledError:
            pass

    def pop_ready(self, voice_id: str) -> tuple[asyncio.StreamReader, asyncio.StreamWriter, str] | None:
        if not self.is_enabled():
            return None
        now = time.monotonic()
        alive = self._prune_voice(voice_id, now)
        if not alive:
            self.register_voice_interest(voice_id)
            return None
        # Pop freshest slot (LIFO) for maximum remaining TTL margin!
        tr, tw, tid, _ready_at, _s_voice = alive.pop()
        if not alive:
            self._slots.pop(voice_id, None)
        self.register_voice_interest(voice_id)
        return (tr, tw, tid)

    async def acquire(self, voice_id: str) -> tuple[asyncio.StreamReader, asyncio.StreamWriter, str]:
        ready = self.pop_ready(voice_id)
        if ready is not None:
            return ready
        inflight = list(self._warming.get(voice_id, set()))
        if inflight:
            done, _ = await asyncio.wait(inflight, timeout=10.5, return_when=asyncio.FIRST_COMPLETED)
            for _ in done:
                pass
            ready = self.pop_ready(voice_id)
            if ready is not None:
                return ready
        tr, tw, tid, _ready_at, _s_voice = await _open_qwen_tts_ready_slot(
            self.cfg, self.api_key, voice_id, connect_timeout=10.0, started_timeout=12.0
        )
        self.register_voice_interest(voice_id)
        return (tr, tw, tid)

    def status_snapshot(self) -> dict[str, int]:
        now = time.monotonic()
        out: dict[str, int] = {}
        for v in sorted(set([self.default_voice]) | set(self._slots.keys())):
            alive = self._prune_voice(v, now)
            if alive or v == self.default_voice:
                out[v] = len(alive)
        return out

    def close(self) -> None:
        self._closed = True
        if self._maintainer is not None and not self._maintainer.done():
            self._maintainer.cancel()
        self._maintainer = None
        for tasks in self._warming.values():
            for t in tasks:
                if not t.done():
                    t.cancel()
        self._warming.clear()
        for slots in self._slots.values():
            for s in slots:
                _close_writer_quiet(s[1])
        self._slots.clear()


GLOBAL_QWEN_TTS_POOL: GlobalQwenTtsPool | None = None


class QwenTtsSlotPool:
    """Per-call pre-warmed Qwen TTS (`qwen-audio-3.0-tts-plus`) WebSocket pool.

    For server-key calls, delegates to the process-level `GLOBAL_QWEN_TTS_POOL` for 0ms Turn-1
    and post-idle slot acquisition. For BYOK custom-key calls, maintains a self-refreshing local slot.
    """

    MAX_SLOT_AGE_SEC = 25.0
    REFRESH_AT_AGE_SEC = 13.0

    def __init__(self, cfg: dict, api_key: str, voice: str, ws_tag: str = "", use_global_pool: bool = False):
        self.cfg = cfg
        self.api_key = api_key
        self.voice = voice
        self.ws_tag = ws_tag
        self.use_global_pool = bool(use_global_pool)
        self._slot: tuple[asyncio.StreamReader, asyncio.StreamWriter, str, float, str] | None = None
        self._warming_task: asyncio.Task | None = None
        self._closed = False

    def _close_writer_quiet(self, writer: asyncio.StreamWriter | None) -> None:
        _close_writer_quiet(writer)

    async def _open_ready_slot(self, voice_id: str) -> tuple[asyncio.StreamReader, asyncio.StreamWriter, str, float, str]:
        return await _open_qwen_tts_ready_slot(self.cfg, self.api_key, voice_id, connect_timeout=10.0, started_timeout=12.0)

    async def _warm_bg(self, voice_id: str) -> None:
        try:
            slot = await self._open_ready_slot(voice_id)
            if self._closed or voice_id != self.voice:
                self._close_writer_quiet(slot[1])
                return
            if self._slot is not None:
                self._close_writer_quiet(self._slot[1])
            self._slot = slot
            log.info("Qwen TTS slot pre-warmed ws=%s voice=%s", self.ws_tag, voice_id)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Qwen TTS slot pre-warm skipped ws=%s: %s", self.ws_tag, str(exc)[:120])

    def start_warm(self) -> None:
        if self._closed:
            return
        if self.use_global_pool and GLOBAL_QWEN_TTS_POOL is not None and GLOBAL_QWEN_TTS_POOL.is_enabled():
            GLOBAL_QWEN_TTS_POOL.register_voice_interest(self.voice)
            return
        now = time.monotonic()
        if self._slot is not None:
            tr, tw, _tid, ready_at, s_voice = self._slot
            age = now - ready_at
            if s_voice == self.voice and not tr.at_eof() and not tw.is_closing() and age < self.REFRESH_AT_AGE_SEC:
                return
            if s_voice != self.voice or tr.at_eof() or tw.is_closing() or age >= self.MAX_SLOT_AGE_SEC:
                self._close_writer_quiet(tw)
                self._slot = None
        if self._warming_task is not None and not self._warming_task.done():
            return
        self._warming_task = asyncio.create_task(self._warm_bg(self.voice))

    def ensure_warm(self) -> None:
        self.start_warm()

    def set_voice(self, next_voice: str) -> None:
        if next_voice == self.voice:
            return
        self.voice = next_voice
        if self._slot is not None:
            self._close_writer_quiet(self._slot[1])
            self._slot = None
        if self._warming_task is not None and not self._warming_task.done():
            self._warming_task.cancel()
        self._warming_task = None
        self.start_warm()

    async def acquire(self) -> tuple[asyncio.StreamReader, asyncio.StreamWriter, str]:
        if self.use_global_pool and GLOBAL_QWEN_TTS_POOL is not None and GLOBAL_QWEN_TTS_POOL.is_enabled():
            return await GLOBAL_QWEN_TTS_POOL.acquire(self.voice)

        now = time.monotonic()
        if self._slot is not None:
            tr, tw, tid, ready_at, s_voice = self._slot
            self._slot = None
            if s_voice == self.voice and not tr.at_eof() and not tw.is_closing() and (now - ready_at) < self.MAX_SLOT_AGE_SEC:
                self.start_warm()
                return (tr, tw, tid)
            self._close_writer_quiet(tw)

        if self._warming_task is not None and not self._warming_task.done():
            try:
                await asyncio.wait_for(asyncio.shield(self._warming_task), timeout=12.0)
            except Exception:
                pass
            if self._slot is not None:
                tr, tw, tid, ready_at, s_voice = self._slot
                self._slot = None
                if s_voice == self.voice and not tr.at_eof() and not tw.is_closing() and (time.monotonic() - ready_at) < self.MAX_SLOT_AGE_SEC:
                    self.start_warm()
                    return (tr, tw, tid)
                self._close_writer_quiet(tw)

        tr, tw, tid, _ready_at, _s_voice = await self._open_ready_slot(self.voice)
        self.start_warm()
        return (tr, tw, tid)

    def close(self) -> None:
        self._closed = True
        if self._warming_task is not None and not self._warming_task.done():
            self._warming_task.cancel()
        self._warming_task = None
        if self._slot is not None:
            self._close_writer_quiet(self._slot[1])
            self._slot = None


def _clean_tts_delta(text: str) -> str:
    return re.sub(r"[*_`#~]+", "", text or "")


class QwenStreamingTtsTurn:
    """Streams live text deltas into a hot Qwen TTS WS and flushes low-latency 16kHz WAV chunks to iOS.

    M140 tuning for native AVAudioPlayerNode:
    - First chunk flushes immediately at >=8,000B (250ms) OR after 160ms max hold (eliminates 1.1-3.1s dead wait).
    - Subsequent chunks flush at >=11,200B (350ms) OR after 250ms max hold using non-cancelling asyncio.wait.
    """

    FIRST_PCM16_BYTES = 8_000   # 250ms @ 16kHz mono PCM16 (typical DashScope first frame ~10.7KB flushes in 0ms!)
    NEXT_PCM16_BYTES = 11_200   # 350ms @ 16kHz mono PCM16
    FIRST_MAX_HOLD_SEC = 0.16   # Never sit on partial first audio >160ms
    NEXT_MAX_HOLD_SEC = 0.25    # Keep streaming chunks smooth on jittery upstream

    def __init__(
        self,
        pool: QwenTtsSlotPool,
        turn_id: int,
        c_writer: asyncio.StreamWriter,
        c_lock: asyncio.Lock,
        acoustic_gate: VoiceAcousticGate,
        ws_tag: str = "",
    ):
        self.pool = pool
        self.turn_id = turn_id
        self.c_writer = c_writer
        self.c_lock = c_lock
        self.acoustic_gate = acoustic_gate
        self.ws_tag = ws_tag
        self.text_q: asyncio.Queue[str | None] = asyncio.Queue()
        self._text_buf: list[str] = []
        self._sent_text_chunks = 0
        self._finished_text = False
        self.cancelled = False
        self.active = True
        self.chunk_seq = 0
        self._total_pcm_bytes = 0
        self._tts_writer: asyncio.StreamWriter | None = None
        self._on_done_cb = None
        self._t0 = time.monotonic()
        self.task: asyncio.Task = asyncio.create_task(self._run())

    def push_delta(self, delta: str) -> None:
        if self.cancelled or self._finished_text:
            return
        cleaned = _clean_tts_delta(delta)
        if not cleaned:
            return
        self._text_buf.append(cleaned)
        joined = "".join(self._text_buf)
        min_chars = 4 if self._sent_text_chunks == 0 else 6
        if len(joined) >= min_chars or any(ch in cleaned for ch in "，。！？；：、,.!?;\n"):
            self._text_buf.clear()
            self._sent_text_chunks += 1
            self.text_q.put_nowait(joined)

    def finish(self, on_done_cb=None) -> None:
        if self._finished_text:
            return
        self._finished_text = True
        self._on_done_cb = on_done_cb
        if self._text_buf:
            self._sent_text_chunks += 1
            self.text_q.put_nowait("".join(self._text_buf))
            self._text_buf.clear()
        self.text_q.put_nowait(None)

    def cancel(self) -> None:
        self.cancelled = True
        self.active = False
        if self._tts_writer is not None:
            _close_writer_quiet(self._tts_writer)
            self._tts_writer = None
        if not self.task.done():
            self.task.cancel()

    async def _send_pcm16_chunk(self, raw_pcm16: bytes, final: bool) -> None:
        if self.cancelled:
            return
        if raw_pcm16:
            self._total_pcm_bytes += len(raw_pcm16)
            self.acoustic_gate.note_ai_audio_sent(len(raw_pcm16) / 32000.0, turn_id=self.turn_id)
            wav_bytes = wrap_pcm16_as_wav(raw_pcm16, sample_rate=16000, channels=1)
            seq = self.chunk_seq
            self.chunk_seq = seq + 1
            await ws_send_json(
                self.c_writer,
                {
                    "type": "audio_chunk",
                    "turn_id": self.turn_id,
                    "seq": seq,
                    "final": final,
                    "mime": "audio/wav",
                    "wav_b64": base64.b64encode(wav_bytes).decode("ascii"),
                },
                lock=self.c_lock,
            )
        elif final and self.chunk_seq > 0:
            await ws_send_json(
                self.c_writer,
                {"type": "audio_chunk", "turn_id": self.turn_id, "seq": self.chunk_seq, "final": True},
                lock=self.c_lock,
            )

    async def _run(self) -> None:
        tw = None
        sent_history: list[str] = []
        sent_finish = False
        try:
            first_pcm_ms: float | None = None
            first_chunk_ms: float | None = None
            acquire_ms: float = 0.0

            for attempt in range(2):
                if self.cancelled:
                    return
                t_acq0 = time.monotonic()
                tr, tw, tid = await self.pool.acquire()
                acquire_ms += (time.monotonic() - t_acq0) * 1000.0
                self._tts_writer = tw
                if self.cancelled:
                    return

                pcm_buf = bytearray()
                buf_first_at: float | None = None
                attempt_failed_zero_audio = False

                async def flush_buf(final: bool = False) -> None:
                    nonlocal first_chunk_ms, buf_first_at
                    if not pcm_buf and not final:
                        return
                    raw_out = bytes(pcm_buf)
                    pcm_buf.clear()
                    buf_first_at = None
                    await self._send_pcm16_chunk(raw_out, final=final)
                    if raw_out and first_chunk_ms is None:
                        first_chunk_ms = (time.monotonic() - self._t0) * 1000.0
                        log.info(
                            "Qwen streaming TTS first_chunk ws=%s turn=%d acquire=%.0fms first_pcm=%.0fms first_chunk=%.0fms bytes=%d",
                            self.ws_tag,
                            self.turn_id,
                            acquire_ms,
                            first_pcm_ms if first_pcm_ms is not None else -1.0,
                            first_chunk_ms,
                            len(raw_out),
                        )

                async def sender():
                    nonlocal sent_finish
                    # Replay already-dequeued text if retrying after a stale 0-audio slot drop
                    for prev_txt in sent_history:
                        if self.cancelled:
                            return
                        await ws_send_json(
                            tw,
                            {"header": {"action": "continue-task", "task_id": tid, "streaming": "duplex"}, "payload": {"input": {"text": prev_txt}}},
                            mask_client=True,
                        )
                    if sent_finish:
                        await ws_send_json(
                            tw,
                            {"header": {"action": "finish-task", "task_id": tid, "streaming": "duplex"}, "payload": {"input": {}}},
                            mask_client=True,
                        )
                        return

                    while not self.cancelled:
                        item = await self.text_q.get()
                        if self.cancelled:
                            return
                        if item is None:
                            sent_finish = True
                            await ws_send_json(
                                tw,
                                {"header": {"action": "finish-task", "task_id": tid, "streaming": "duplex"}, "payload": {"input": {}}},
                                mask_client=True,
                            )
                            return
                        if item.strip():
                            sent_history.append(item)
                            await ws_send_json(
                                tw,
                                {"header": {"action": "continue-task", "task_id": tid, "streaming": "duplex"}, "payload": {"input": {"text": item}}},
                                mask_client=True,
                            )

                async def receiver():
                    nonlocal first_pcm_ms, buf_first_at, attempt_failed_zero_audio
                    deadline = time.monotonic() + 28.0
                    recv_task: asyncio.Task | None = None
                    got_task_finished = False
                    try:
                        while not self.cancelled:
                            now = time.monotonic()
                            rem = deadline - now
                            if rem <= 0:
                                break
                            if recv_task is None:
                                recv_task = asyncio.create_task(ws_recv_message(tr, tw, is_client_side=True))

                            wait_sec = min(14.0, rem)
                            if pcm_buf and buf_first_at is not None:
                                max_hold = self.FIRST_MAX_HOLD_SEC if self.chunk_seq == 0 else self.NEXT_MAX_HOLD_SEC
                                hold_rem = max_hold - (now - buf_first_at)
                                if hold_rem <= 0:
                                    await flush_buf(final=False)
                                    continue
                                wait_sec = min(wait_sec, hold_rem)

                            done, _ = await asyncio.wait({recv_task}, timeout=wait_sec)
                            if recv_task not in done:
                                # Non-cancelling timeout: flush buffered PCM immediately without touching active WS read!
                                if pcm_buf:
                                    await flush_buf(final=False)
                                continue

                            msg = recv_task.result()
                            recv_task = None
                            if not msg or msg[0] == 8 or self.cancelled:
                                if not self.cancelled and self._total_pcm_bytes == 0 and not pcm_buf:
                                    attempt_failed_zero_audio = True
                                break
                            if msg[0] == 2:
                                if not pcm_buf:
                                    buf_first_at = time.monotonic()
                                pcm_buf.extend(msg[1])
                                if first_pcm_ms is None:
                                    first_pcm_ms = (time.monotonic() - self._t0) * 1000.0
                                thresh = self.FIRST_PCM16_BYTES if self.chunk_seq == 0 else self.NEXT_PCM16_BYTES
                                if len(pcm_buf) >= thresh:
                                    await flush_buf(final=False)
                            elif msg[0] == 1:
                                ev = json.loads(msg[1].decode("utf-8", errors="ignore"))
                                he = str((ev.get("header") or {}).get("event") or "")
                                if he in ("task-finished", "task-failed"):
                                    if he == "task-failed":
                                        log.warning("Qwen streaming TTS failed ws=%s: %s", self.ws_tag, str(ev)[:160])
                                        if self._total_pcm_bytes == 0 and not pcm_buf:
                                            attempt_failed_zero_audio = True
                                    else:
                                        got_task_finished = True
                                    break
                        if not self.cancelled and not (attempt_failed_zero_audio and attempt == 0 and not got_task_finished):
                            await flush_buf(final=True)
                    finally:
                        if recv_task is not None and not recv_task.done():
                            recv_task.cancel()
                            await asyncio.gather(recv_task, return_exceptions=True)

                sender_task = asyncio.create_task(sender())
                receiver_task = asyncio.create_task(receiver())
                try:
                    results = await asyncio.gather(sender_task, receiver_task, return_exceptions=True)
                    for res in results:
                        if isinstance(res, asyncio.CancelledError):
                            raise res
                        if isinstance(res, Exception):
                            if self._total_pcm_bytes == 0 and attempt == 0:
                                attempt_failed_zero_audio = True
                            else:
                                raise res
                finally:
                    for t_sub in (sender_task, receiver_task):
                        if not t_sub.done():
                            t_sub.cancel()
                    await asyncio.gather(sender_task, receiver_task, return_exceptions=True)

                _close_writer_quiet(tw)
                tw = None
                self._tts_writer = None

                if attempt == 0 and attempt_failed_zero_audio and not self.cancelled and self._total_pcm_bytes == 0:
                    log.warning("Qwen streaming TTS retrying on fresh slot ws=%s turn=%d (stale 0-audio slot)", self.ws_tag, self.turn_id)
                    continue
                break

            total_ms = (time.monotonic() - self._t0) * 1000.0
            log.info(
                "Qwen streaming TTS done ws=%s turn=%d acquire=%.0fms first_pcm=%.0fms first_chunk=%.0fms total=%.0fms chunks=%d aud=%.2fs",
                self.ws_tag,
                self.turn_id,
                acquire_ms,
                first_pcm_ms if first_pcm_ms is not None else -1.0,
                first_chunk_ms if first_chunk_ms is not None else -1.0,
                total_ms,
                self.chunk_seq,
                self._total_pcm_bytes / 32000.0,
            )
            if not self.cancelled and self._on_done_cb is not None:
                await self._on_done_cb()
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            log.warning("Qwen streaming TTS turn error ws=%s turn=%d: %s", self.ws_tag, self.turn_id, str(exc)[:140])
            if not self.cancelled and self._on_done_cb is not None:
                try:
                    await self._on_done_cb()
                except Exception:
                    pass
        finally:
            self.active = False
            _close_writer_quiet(tw)
            self._tts_writer = None


async def handle_client(cfg: dict, c_reader: asyncio.StreamReader, c_writer: asyncio.StreamWriter):
    peer = c_writer.get_extra_info("peername")
    u_writer = None
    c_lock = asyncio.Lock()
    u_lock = asyncio.Lock()
    try:
        try:
            csock = c_writer.get_extra_info("socket")
            if csock is not None:
                csock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass
        try:
            req_raw = await asyncio.wait_for(c_reader.readuntil(b"\r\n\r\n"), timeout=8.0)
        except Exception:
            return
        lines = req_raw.decode("utf-8", "replace").split("\r\n")
        req_parts = (lines[0] if lines else "GET / HTTP/1.1").split(" ")
        http_method = req_parts[0].upper() if len(req_parts) >= 1 else "GET"
        http_path = (req_parts[1] if len(req_parts) >= 2 else "/").split("?", 1)[0]
        headers = {}
        for ln in lines[1:]:
            if ":" in ln:
                k, v = ln.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        if headers.get("upgrade", "").lower() != "websocket":
            if http_method == "OPTIONS":
                await _send_http_json(c_writer, 204, {})
                return

            if http_method == "POST" and http_path.endswith("/internal-asr"):
                svc_expected = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
                svc_given = headers.get("x-edupi-service-key", "").strip()
                if headers.get("x-forwarded-for") or not svc_expected or not svc_given or not hmac.compare_digest(svc_expected, svc_given):
                    await _send_http_json(c_writer, 401, {"ok": False, "error": "Unauthorized internal ASR request"})
                    return
                try:
                    content_len = int(headers.get("content-length") or "0")
                except ValueError:
                    content_len = 0
                if content_len <= 0 or content_len > 16 * 1024 * 1024:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": "音频请求体大小无效"})
                    return
                body_bytes = await asyncio.wait_for(c_reader.readexactly(content_len), timeout=15.0)
                req_body = json.loads(body_bytes.decode("utf-8"))
                audio_b64 = str(req_body.get("audio_b64") or "").strip()
                audio_format = str(req_body.get("audio_format") or "m4a").strip()
                api_key_override = str(req_body.get("api_key_override") or "").strip() or None
                allow_srv = req_body.get("allow_server_fallback", True) is not False
                if not audio_b64:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": "缺少音频数据"})
                    return
                loop = asyncio.get_running_loop()
                try:
                    transcript = await loop.run_in_executor(
                        None,
                        transcribe_audio_qwen_realtime_sync,
                        cfg,
                        audio_b64,
                        audio_format,
                        api_key_override,
                        allow_srv,
                    )
                    await _send_http_json(
                        c_writer,
                        200,
                        {
                            "ok": True,
                            "transcript": transcript,
                            "model": f"{cfg['QWEN_AUDIO_REALTIME_MODEL']}:fun-asr@relay",
                        },
                    )
                except Exception as exc:
                    log.warning("Internal ASR failed: %s", exc)
                    await _send_http_json(c_writer, 502, {"ok": False, "error": str(exc)[:180]})
                return

            if http_method == "POST" and http_path.endswith("/command"):
                try:
                    content_len = int(headers.get("content-length") or "0")
                except ValueError:
                    content_len = 0
                if content_len <= 0 or content_len > 8 * 1024 * 1024:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": "请求体大小无效"})
                    return
                body_bytes = await asyncio.wait_for(c_reader.readexactly(content_len), timeout=15.0)
                req_body = json.loads(body_bytes.decode("utf-8"))
                loop = asyncio.get_running_loop()
                try:
                    result = await loop.run_in_executor(None, run_walkie_talkie_command_sync, cfg, req_body)
                    await _send_http_json(c_writer, 200, result)
                except PermissionError as pe:
                    await _send_http_json(c_writer, 401, {"ok": False, "error": str(pe)})
                except Exception as exc:
                    log.warning("Walkie-talkie command failed: %s", exc)
                    await _send_http_json(c_writer, 500, {"ok": False, "error": str(exc)[:180]})
                return

            if http_method == "POST" and http_path.endswith("/undo"):
                try:
                    content_len = int(headers.get("content-length") or "0")
                except ValueError:
                    content_len = 0
                if content_len <= 0 or content_len > 1024 * 1024:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": "撤销请求体无效"})
                    return
                body_bytes = await asyncio.wait_for(c_reader.readexactly(content_len), timeout=10.0)
                req_body = json.loads(body_bytes.decode("utf-8"))
                loop = asyncio.get_running_loop()
                try:
                    result = await loop.run_in_executor(
                        None,
                        execute_undo_sync,
                        cfg,
                        str(req_body.get("token") or ""),
                        str(req_body.get("workspace_id") or ""),
                        str(req_body.get("undo_token") or ""),
                    )
                    await _send_http_json(c_writer, 200, result)
                except PermissionError as pe:
                    await _send_http_json(c_writer, 401, {"ok": False, "error": str(pe)})
                except Exception as exc:
                    log.warning("Undo failed: %s", exc)
                    await _send_http_json(c_writer, 500, {"ok": False, "error": str(exc)[:180]})
                return

            if http_method == "POST" and http_path.endswith("/test-realtime"):
                try:
                    content_len = int(headers.get("content-length") or "0")
                except ValueError:
                    content_len = 0
                if content_len <= 0 or content_len > 256 * 1024:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": "测速请求体无效"})
                    return
                body_bytes = await asyncio.wait_for(c_reader.readexactly(content_len), timeout=10.0)
                req_body = json.loads(body_bytes.decode("utf-8"))
                try:
                    result = await test_realtime_connection_async(cfg, req_body)
                    await _send_http_json(c_writer, 200, result)
                except PermissionError as pe:
                    await _send_http_json(c_writer, 401, {"ok": False, "error": str(pe)})
                except ValueError as ve:
                    await _send_http_json(c_writer, 400, {"ok": False, "error": str(ve)})
                except Exception as exc:
                    log.warning("Realtime probe failed: %s", exc)
                    await _send_http_json(c_writer, 502, {"ok": False, "error": str(exc)[:220]})
                return

            avail = []
            if cfg.get("OPENAI_REALTIME_API_KEY") and not is_openai_server_key_cooling_down():
                avail.extend(["openai-mini", "openai-pro"])
            if cfg.get("QWEN_AUDIO_API_KEY"):
                avail.append("qwen")
            await _send_http_json(
                c_writer,
                200,
                {
                    "ok": True,
                    "service": "edupi-voice-relay",
                    "providers": avail,
                    "openai_cooling_down": is_openai_server_key_cooling_down(),
                    "ffmpeg_available": bool(shutil.which("ffmpeg")),
                    "cached_greetings": sorted(GREETING_CACHE.keys()),
                    "qwen_tts_hot_slots": GLOBAL_QWEN_TTS_POOL.status_snapshot() if GLOBAL_QWEN_TTS_POOL else {},
                    "features": [
                        "aec_skip_greeting",
                        "voice_end_call",
                        "unified_session_background_dispatch",
                        "qwen_fast_streaming_tts",
                        "qwen_global_hot_tts_pool",
                        "wslh_voice_tools",
                        "walkie_talkie",
                        "undo_5s",
                        "openai_to_qwen_failover",
                        "internal_m4a_asr",
                        "custom_realtime_duplex",
                        "test_realtime_probe",
                    ],
                },
            )
            return

        ws_key = headers.get("sec-websocket-key", "")
        if not ws_key:
            c_writer.write(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n")
            await c_writer.drain()
            return

        accept = base64.b64encode(hashlib.sha1((ws_key + WS_MAGIC).encode("utf-8")).digest()).decode("ascii")
        c_writer.write(
            (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
            ).encode("utf-8")
        )
        await c_writer.drain()

        first_msg = await asyncio.wait_for(ws_recv_message(c_reader, c_writer, is_client_side=False), timeout=8.0)
        if not first_msg or first_msg[0] != 1:
            return
        auth_req = json.loads(first_msg[1].decode("utf-8"))
        if auth_req.get("type") != "auth":
            await ws_send_json(c_writer, {"type": "error", "message": "缺少认证握手"})
            return

        token = str(auth_req.get("token") or "")
        workspace_id = str(auth_req.get("workspace_id") or "")
        session_id = str(auth_req.get("session_id") or "")
        skip_greeting = bool(auth_req.get("skip_greeting", True))
        wslh_token = str(auth_req.get("wslh_session_token") or "").strip()
        wslh_class_id = str(auth_req.get("wslh_class_id") or "").strip()
        wslh_class_name = str(auth_req.get("wslh_class_name") or "").strip()
        screen_context = str(auth_req.get("screen_context") or "").strip()
        client_app_state = auth_req.get("client_app_state") if isinstance(auth_req.get("client_app_state"), dict) else None
        opening_briefing = str(auth_req.get("opening_briefing") or "").strip()[:1200]
        urgent_title = str(auth_req.get("urgent_title") or "").strip()[:120]
        if opening_briefing:
            skip_greeting = True
        provider_id, kind, voice = resolve_provider_and_voice(
            cfg, auth_req.get("provider"), auth_req.get("voice")
        )

        # M79: Strictly authenticate JWT + workspace membership + atomic voice quota BEFORE dialing any upstream socket!
        loop = asyncio.get_running_loop()
        try:
            user_id, instructions = await loop.run_in_executor(
                None,
                verify_user_and_load_briefing_sync,
                cfg,
                token,
                workspace_id,
                screen_context,
                bool(wslh_token),
                wslh_class_name,
                client_app_state,
            )
            voice_auth = await loop.run_in_executor(
                None,
                authorize_voice_quota_sync,
                cfg,
                token,
                workspace_id,
                provider_id,
                kind,
                True,
            )
        except PermissionError as pe:
            await ws_send_json(c_writer, {"type": "error", "code": "voice_quota_or_auth", "message": str(pe)}, lock=c_lock)
            return
        except Exception as exc:
            log.warning("Voice auth check error (%s): %s", peer, exc)
            await ws_send_json(c_writer, {"type": "error", "message": "语音鉴权失败，请重新登录"}, lock=c_lock)
            return

        eff_kind = str(voice_auth.get("effective_kind") or kind)
        custom_rt = (
            voice_auth.get("custom_realtime")
            if isinstance(voice_auth.get("custom_realtime"), dict)
            else None
        )
        if eff_kind == "custom" and custom_rt:
            provider_id = "custom"
            kind = "custom"
            active_protocol = normalize_custom_protocol(custom_rt.get("protocol"))
            model_id = str(custom_rt.get("model_id") or "").strip()
            voice = (
                str(auth_req.get("voice") or "").strip()
                or str(custom_rt.get("voice") or "").strip()
                or (
                    "Cherry"
                    if active_protocol == "qwen-omni-native"
                    else "longanqian"
                    if active_protocol == "qwen-text-tts"
                    else "coral"
                )
            )
        else:
            if voice_auth.get("using_custom_key") and eff_kind in ("openai", "qwen") and eff_kind != kind:
                provider_id, kind, voice = resolve_provider_and_voice(
                    cfg,
                    "qwen" if eff_kind == "qwen" else "openai-mini",
                    auth_req.get("voice"),
                )
            active_protocol = "openai-ga" if kind == "openai" else "qwen-text-tts"
            model_id = PROVIDERS[provider_id]["model"]

        if opening_briefing:
            instructions = (
                instructions
                + "\n\n【紧急主动来电模式】\n"
                + "这是你（小派）主动拨打给老师的紧急语音来电，老师刚刚按下「接听」。\n"
                + f"来电主题：{urgent_title or '紧急教学提醒'}\n"
                + f"紧急汇报内容：{opening_briefing}\n"
                + "要求：\n"
                + "1. 你必须第一时间主动开口，用温暖沉稳、干脆利落的中文口语（2-3 句，约 35-75 字）直接汇报核心紧急事项；不要再说「你好我是小派」，不要念 Markdown 或符号。\n"
                + "2. 汇报末尾自然询问老师希望现在怎么处理（例如帮您建任务、调整课表、起草通知或再提醒）。\n"
                + "3. 老师回应后，正常进入实时双工对话协助处理。"
            )

        ws_tool_preset = await loop.run_in_executor(None, _get_workspace_tool_preset_sync, cfg, workspace_id)
        if ws_tool_preset == "none":
            active_realtime_tools = [t for t in REALTIME_OPENAI_TOOLS if t.get("name") == "end_call"]
        else:
            active_realtime_tools = list(REALTIME_OPENAI_TOOLS) + (list(WSLH_VOICE_TOOLS) if wslh_token else [])

        can_failover_to_qwen = bool(
            kind != "custom"
            and not voice_auth.get("using_custom_key")
            and voice_auth.get("allow_server_fallback") is True
            and cfg.get("QWEN_AUDIO_API_KEY", "").strip()
        )
        if kind == "openai" and can_failover_to_qwen and is_openai_server_key_cooling_down():
            provider_id, kind, voice = resolve_provider_and_voice(cfg, "qwen", auth_req.get("voice"))
            active_protocol = "qwen-text-tts"
            model_id = PROVIDERS[provider_id]["model"]

        u_reader = None
        last_connect_err = "实时语音通道连接失败"
        for attempt in range(2):
            if kind == "custom" and custom_rt:
                active_protocol = normalize_custom_protocol(custom_rt.get("protocol"))
                model_id = str(custom_rt.get("model_id") or "").strip()
                upstream_key = str(voice_auth.get("custom_api_key") or "").strip()
                upstream_url = build_realtime_upstream_url(str(custom_rt.get("ws_url") or ""), model_id)
                use_beta_hdr = bool(custom_rt.get("use_beta_header")) or active_protocol == "openai-beta"
                extra_hdrs = {"OpenAI-Beta": "realtime=v1"} if use_beta_hdr else None
                validate_ssrf = True
                allow_min_fallback = True
            else:
                active_protocol = "openai-ga" if kind == "openai" else "qwen-text-tts"
                model_id = PROVIDERS[provider_id]["model"]
                extra_hdrs = None
                validate_ssrf = False
                allow_min_fallback = False
                if voice_auth.get("using_custom_key"):
                    upstream_key = str(voice_auth.get("custom_api_key") or "").strip()
                elif voice_auth.get("allow_server_fallback") is True:
                    upstream_key = cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if kind == "openai" else cfg.get("QWEN_AUDIO_API_KEY", "").strip()
                else:
                    upstream_key = ""
                if kind == "openai":
                    upstream_url = f"wss://api.openai.com/v1/realtime?model={urllib.parse.quote(model_id)}"
                else:
                    upstream_url = f"{cfg['QWEN_AUDIO_REALTIME_WS_URL']}?model={urllib.parse.quote(cfg['QWEN_AUDIO_REALTIME_MODEL'])}"

            if not upstream_key:
                await ws_send_json(c_writer, {"type": "error", "code": "byok_required", "message": "请先在「实时语音双工模型」中配置对应的语音 API Key"}, lock=c_lock)
                return

            try:
                u_reader, u_writer = await open_upstream_ws(
                    upstream_url,
                    upstream_key,
                    timeout=10.0,
                    extra_headers=extra_hdrs,
                    validate_ssrf=validate_ssrf,
                )
                created_msg = await asyncio.wait_for(ws_recv_message(u_reader, u_writer, is_client_side=True, write_lock=u_lock), timeout=8.0)
                if not created_msg or created_msg[0] != 1:
                    raise RuntimeError("语音会话初始化失败")
                created_ev = json.loads(created_msg[1].decode("utf-8", errors="ignore"))
                if created_ev.get("type") == "error":
                    err_obj = created_ev.get("error") or {}
                    err_txt = str(err_obj.get("message") or err_obj.get("code") or "语音上游拒绝连接")
                    raise RuntimeError(f"{err_obj.get('code') or ''} {err_txt}".strip())

                await configure_upstream_session(
                    u_reader=u_reader,
                    u_writer=u_writer,
                    u_lock=u_lock,
                    protocol=active_protocol,
                    instructions=instructions,
                    voice=voice,
                    tools=active_realtime_tools,
                    allow_minimal_fallback=allow_min_fallback,
                    timeout=8.0,
                )
                break
            except Exception as exc:
                last_connect_err = str(exc)
                if u_writer:
                    try:
                        u_writer.close()
                    except Exception:
                        pass
                    u_writer = None
                    u_reader = None
                if kind == "openai" and can_failover_to_qwen and attempt == 0:
                    if is_openai_quota_error(exc):
                        mark_openai_quota_exhausted(last_connect_err)
                    log.warning("OpenAI Realtime failed (%s); auto-failing over call to Qwen Realtime ws=%s", last_connect_err[:120], workspace_id[:8])
                    provider_id, kind, voice = resolve_provider_and_voice(cfg, "qwen", auth_req.get("voice"))
                    active_protocol = "qwen-text-tts"
                    continue
                log.error("Upstream connect error (%s %s): %s", provider_id, peer, last_connect_err)
                await ws_send_json(c_writer, {"type": "error", "message": f"实时语音通道连接失败：{last_connect_err[:140]}"}, lock=c_lock)
                return

        if not u_reader or not u_writer:
            await ws_send_json(c_writer, {"type": "error", "message": last_connect_err[:140]}, lock=c_lock)
            return

        audio_mode = "qwen-tts" if active_protocol == "qwen-text-tts" else "native"
        input_sample_rate = 24000 if active_protocol in ("openai-ga", "openai-beta") else 16000

        # Bind Qwen TTS slot pool ONLY when protocol uses text-out + CosyVoice streaming TTS!
        qwen_tts_pool: QwenTtsSlotPool | None = None
        if audio_mode == "qwen-tts":
            using_custom_qwen_key = bool(
                voice_auth.get("using_custom_key") and voice_auth.get("effective_kind") in ("qwen", "custom")
            )
            qwen_tts_key = (
                str(voice_auth.get("custom_api_key") or "").strip()
                if using_custom_qwen_key
                else cfg.get("QWEN_AUDIO_API_KEY", "").strip()
            )
            if qwen_tts_key:
                qwen_tts_pool = QwenTtsSlotPool(
                    cfg,
                    qwen_tts_key,
                    voice,
                    ws_tag=workspace_id[:8],
                    use_global_pool=not using_custom_qwen_key,
                )
                qwen_tts_pool.start_warm()

        # Deliver compact ready (~200B); skip forced 2.5s greeting when client uses instant AEC chime!
        default_provider_voice = (PROVIDERS.get(provider_id) or {}).get("default_voice", "coral")
        greeting_chunks = (
            []
            if skip_greeting
            else (
                GREETING_CACHE.get(f"{kind}:{voice}")
                or GREETING_CACHE.get(f"{kind}:{default_provider_voice}")
                or next(iter(GREETING_CACHE.values()), [])
            )
        )
        await ws_send_json(
            c_writer,
            {
                "type": "ready",
                "provider": provider_id,
                "protocol": active_protocol,
                "audio_mode": audio_mode,
                "model": model_id,
                "voice": voice,
                "custom_label": (custom_rt.get("label") if custom_rt else None),
                "wslh_linked": bool(wslh_token),
                "qwen_buffered": False,
                "opening_briefing_active": bool(opening_briefing),
                "greeting_text": (
                    f"紧急来电已接通：{urgent_title or '正在汇报…'}"
                    if opening_briefing
                    else ("小派已接通，您请说！" if skip_greeting else GREETING_TEXT)
                ),
                "greeting_streamed": bool(greeting_chunks),
                "greeting_chunks": len(greeting_chunks),
            },
            lock=c_lock,
        )
        stop_event = asyncio.Event()
        acoustic_gate = VoiceAcousticGate(ws_tag=workspace_id[:8])
        for idx, chunk_b64 in enumerate(greeting_chunks):
            try:
                wav_len = len(base64.b64decode(chunk_b64))
                if wav_len > 44:
                    acoustic_gate.note_ai_audio_sent((wav_len - 44) / 32000.0)
            except Exception:
                pass
            await ws_send_json(
                c_writer,
                {
                    "type": "audio_chunk",
                    "turn_id": 0,
                    "seq": idx,
                    "final": idx == len(greeting_chunks) - 1,
                    "mime": "audio/wav",
                    "wav_b64": chunk_b64,
                },
                lock=c_lock,
            )
            if idx + 1 < len(greeting_chunks):
                await asyncio.sleep(0.05)
        log.info(
            "Call ready provider=%s model=%s voice=%s ws=%s wslh=%s skip_greeting=%s",
            provider_id,
            model_id,
            voice,
            workspace_id[:8],
            bool(wslh_token),
            skip_greeting,
        )

        turn_state = {
            "turn_id": 0,
            "session_id": session_id,
            "pcm_buf": bytearray(),
            "chunk_seq": 0,
            "user_transcript": (
                f"[接听紧急来电] {urgent_title or opening_briefing[:48]}"
                if opening_briefing
                else ""
            ),
            "assistant_text": [],
            "response_active": False,
            "pending_tool_calls": 0,
            "end_call_requested": False,
            "dispatched_in_turn": False,
            "is_opening_briefing_turn": bool(opening_briefing),
            "tts_turn": None,
            "barge_suppressed_turn_id": -1,
            "recent_tool_sig": "",
            "tool_rounds_in_turn": 0,
        }

        def cancel_active_qwen_tts() -> None:
            cur_tts: QwenStreamingTtsTurn | None = turn_state.get("tts_turn")
            if cur_tts is not None:
                cur_tts.cancel()
                turn_state["tts_turn"] = None

        async def send_upstream_response_create() -> None:
            if audio_mode == "qwen-tts":
                await ws_send_json(
                    u_writer,
                    {"type": "response.create", "response": {"modalities": ["text"]}},
                    mask_client=True,
                    lock=u_lock,
                )
            else:
                await ws_send_json(u_writer, {"type": "response.create"}, mask_client=True, lock=u_lock)

        if opening_briefing:
            cue = (
                f"[系统指令：老师刚接听你的紧急来电「{urgent_title or '紧急事项'}」，"
                f"请立刻直接用自然口语向老师汇报以下内容，并询问如何处理]\n{opening_briefing}"
            )
            await ws_send_json(
                u_writer,
                {
                    "type": "conversation.item.create",
                    "item": {
                        "type": "message",
                        "role": "user",
                        "content": [{"type": "input_text", "text": cue}],
                    },
                },
                mask_client=True,
                lock=u_lock,
            )
            await send_upstream_response_create()
            log.info("Triggered urgent call opening briefing ws=%s title=%s", workspace_id[:8], (urgent_title or "")[:36])

        # OpenAI streams ultra-fast; 600ms smooth chunk cushion (28,800B @ 24kHz PCM16 -> 19.2KB 16kHz WAV)
        # eliminates China<->US cross-border audio underrun/stutter while keeping <0.7s latency!
        # Qwen token-plan generates slower than 1x realtime (RTF 4x-10x), so buffer the entire sentence
        # and flush continuously in smooth 16kHz WAV chunks on response.done (ZERO mid-sentence stutter!).
        FIRST_CHUNK_BYTES = 16_000 if active_protocol == "qwen-omni-native" else 28_800
        NEXT_CHUNK_BYTES = 28_800

        async def flush_audio_chunk(final: bool = False):
            buf = turn_state["pcm_buf"]
            if not buf:
                return
            raw_pcm = bytes(buf)
            buf.clear()
            acoustic_gate.note_ai_audio_sent(len(raw_pcm) / 48000.0, turn_id=turn_state["turn_id"])
            if final and len(raw_pcm) > 48_000:
                # Split smoothly into <=36KB 16kHz WAV chunks (ideal for Qwen sentence-buffered flush!)
                chunks = split_pcm16_to_wav_b64_chunks(raw_pcm, sample_rate=24000)
                for idx, chunk_b64 in enumerate(chunks):
                    seq = turn_state["chunk_seq"]
                    turn_state["chunk_seq"] = seq + 1
                    await ws_send_json(
                        c_writer,
                        {
                            "type": "audio_chunk",
                            "turn_id": turn_state["turn_id"],
                            "seq": seq,
                            "final": idx == len(chunks) - 1,
                            "mime": "audio/wav",
                            "wav_b64": chunk_b64,
                        },
                        lock=c_lock,
                    )
                    if idx + 1 < len(chunks):
                        await asyncio.sleep(0.02)
                return

            pcm16 = downsample_pcm16_24k_to_16k(raw_pcm)
            wav_bytes = wrap_pcm16_as_wav(pcm16, sample_rate=16000, channels=1)
            seq = turn_state["chunk_seq"]
            turn_state["chunk_seq"] = seq + 1
            await ws_send_json(
                c_writer,
                {
                    "type": "audio_chunk",
                    "turn_id": turn_state["turn_id"],
                    "seq": seq,
                    "final": final,
                    "mime": "audio/wav",
                    "wav_b64": base64.b64encode(wav_bytes).decode("ascii"),
                },
                lock=c_lock,
            )

        async def client_to_upstream():
            nonlocal voice
            while not stop_event.is_set():
                msg = await ws_recv_message(c_reader, c_writer, is_client_side=False, write_lock=c_lock)
                if not msg or msg[0] == 8:
                    stop_event.set()
                    break
                if msg[0] != 1:
                    continue
                try:
                    data = json.loads(msg[1].decode("utf-8"))
                except Exception:
                    continue
                t = data.get("type")
                if t == "audio":
                    b64 = data.get("pcm16_b64")
                    if b64:
                        try:
                            raw16 = base64.b64decode(b64)
                        except Exception:
                            continue
                        tts_live = bool(turn_state.get("tts_turn") and turn_state["tts_turn"].active)
                        chunks_to_send, triggered_barge, should_commit, rms = acoustic_gate.process_chunk(
                            raw16,
                            response_active=bool(turn_state["response_active"] or tts_live),
                        )
                        if triggered_barge:
                            cancel_active_qwen_tts()
                            turn_state["pcm_buf"].clear()
                            turn_state["assistant_text"].clear()
                            turn_state["turn_id"] += 1
                            turn_state["barge_suppressed_turn_id"] = turn_state["turn_id"]
                            turn_state["chunk_seq"] = 0
                            if turn_state["response_active"]:
                                turn_state["response_active"] = False
                                try:
                                    await ws_send_json(
                                        u_writer,
                                        {"type": "response.cancel"},
                                        mask_client=True,
                                        lock=u_lock,
                                    )
                                except Exception:
                                    pass
                            log.info(
                                "Barge-in unlocked ws=%s rms=%.3f floor=%.3f prebuf=%d next_turn=%d",
                                workspace_id[:8],
                                rms,
                                acoustic_gate.noise_floor_rms,
                                len(chunks_to_send),
                                turn_state["turn_id"],
                            )
                            # Immediately mute phone speaker so remaining barge-in speech is echo-free
                            await ws_send_json(c_writer, {"type": "vad_start", "barge_in": True}, lock=c_lock)
                        for pcm16_out in chunks_to_send:
                            if input_sample_rate == 24000:
                                if pcm16_out and any(pcm16_out):
                                    raw24 = upsample_pcm16_16k_to_24k(pcm16_out)
                                else:
                                    raw24 = b"\x00" * ((len(pcm16_out) // 2) * 3)
                                b64_out = base64.b64encode(raw24).decode("ascii")
                            else:
                                b64_out = base64.b64encode(pcm16_out).decode("ascii")
                            await ws_send_json(
                                u_writer,
                                {"type": "input_audio_buffer.append", "audio": b64_out},
                                mask_client=True,
                                lock=u_lock,
                            )
                        if should_commit:
                            log.info(
                                "VAD quiet watchdog auto-commit ws=%s floor=%.3f",
                                workspace_id[:8],
                                acoustic_gate.noise_floor_rms,
                            )
                            await ws_send_json(c_writer, {"type": "vad_stop"}, lock=c_lock)
                            await ws_send_json(
                                u_writer,
                                {"type": "input_audio_buffer.commit"},
                                mask_client=True,
                                lock=u_lock,
                            )
                            await send_upstream_response_create()
                elif t == "commit":
                    acoustic_gate.on_vad_stop()
                    await ws_send_json(u_writer, {"type": "input_audio_buffer.commit"}, mask_client=True, lock=u_lock)
                    await send_upstream_response_create()
                elif t == "interrupt":
                    cancel_active_qwen_tts()
                    acoustic_gate.on_barge_in_or_interrupt()
                    turn_state["pcm_buf"].clear()
                    turn_state["turn_id"] += 1
                    turn_state["chunk_seq"] = 0
                    turn_state["assistant_text"].clear()
                    if turn_state["response_active"]:
                        await ws_send_json(u_writer, {"type": "response.cancel"}, mask_client=True, lock=u_lock)
                        turn_state["response_active"] = False
                    await ws_send_json(u_writer, {"type": "input_audio_buffer.clear"}, mask_client=True, lock=u_lock)
                elif t == "text":
                    txt = str(data.get("text") or "").strip()[:800]
                    if txt:
                        cancel_active_qwen_tts()
                        turn_state["user_transcript"] = txt
                        await ws_send_json(
                            u_writer,
                            {
                                "type": "conversation.item.create",
                                "item": {
                                    "type": "message",
                                    "role": "user",
                                    "content": [{"type": "input_text", "text": txt}],
                                },
                            },
                            mask_client=True,
                            lock=u_lock,
                        )
                        await send_upstream_response_create()
                elif t == "set_voice":
                    if provider_id == "custom":
                        next_v = str(data.get("voice") or "").strip()[:80]
                    else:
                        _, _, next_v = resolve_provider_and_voice(cfg, provider_id, data.get("voice"))
                    if next_v and next_v != voice:
                        voice = next_v
                        if active_protocol == "openai-ga":
                            await ws_send_json(
                                u_writer,
                                {"type": "session.update", "session": {"type": "realtime", "audio": {"output": {"voice": voice}}}},
                                mask_client=True,
                                lock=u_lock,
                            )
                        elif active_protocol in ("openai-beta", "qwen-omni-native"):
                            await ws_send_json(
                                u_writer,
                                {"type": "session.update", "session": {"voice": voice}},
                                mask_client=True,
                                lock=u_lock,
                            )
                        elif qwen_tts_pool is not None:
                            qwen_tts_pool.set_voice(voice)
                elif t == "ping":
                    await ws_send_json(c_writer, {"type": "pong"}, lock=c_lock)

        async def upstream_to_client():
            while not stop_event.is_set():
                msg = await ws_recv_message(u_reader, u_writer, is_client_side=True, write_lock=u_lock)
                if not msg or msg[0] == 8:
                    stop_event.set()
                    break
                if msg[0] != 1:
                    continue
                try:
                    ev = json.loads(msg[1].decode("utf-8"))
                except Exception:
                    continue
                t = ev.get("type", "")
                if t == "input_audio_buffer.speech_started":
                    cancel_active_qwen_tts()
                    if qwen_tts_pool is not None:
                        qwen_tts_pool.start_warm()
                    acoustic_gate.on_vad_start()
                    log.info(
                        "VAD speech_started ws=%s floor=%.3f ai_audible=%s",
                        workspace_id[:8],
                        acoustic_gate.noise_floor_rms,
                        acoustic_gate.is_ai_audible(),
                    )
                    await ws_send_json(c_writer, {"type": "vad_start"}, lock=c_lock)
                elif t == "input_audio_buffer.speech_stopped":
                    dur_ms = acoustic_gate.on_vad_stop()
                    log.info(
                        "VAD speech_stopped ws=%s dur_ms=%d floor=%.3f",
                        workspace_id[:8],
                        dur_ms,
                        acoustic_gate.noise_floor_rms,
                    )
                    if audio_mode == "qwen-tts" and qwen_tts_pool is not None:
                        qwen_tts_pool.ensure_warm()
                    await ws_send_json(c_writer, {"type": "vad_stop"}, lock=c_lock)
                elif t == "conversation.item.input_audio_transcription.completed":
                    tr = str(ev.get("transcript") or "").strip()
                    if tr:
                        turn_state["user_transcript"] = tr
                        await ws_send_json(c_writer, {"type": "user_transcript", "text": tr}, lock=c_lock)
                elif t == "response.created":
                    cancel_active_qwen_tts()
                    if audio_mode == "qwen-tts" and qwen_tts_pool is not None:
                        qwen_tts_pool.ensure_warm()
                    acoustic_gate.on_response_created()
                    turn_state["barge_suppressed_turn_id"] = -1
                    turn_state["turn_id"] += 1
                    turn_state["chunk_seq"] = 0
                    turn_state["pcm_buf"].clear()
                    turn_state["assistant_text"].clear()
                    turn_state["response_active"] = True
                    turn_state["pending_tool_calls"] = 0
                    await ws_send_json(c_writer, {"type": "response_start", "turn_id": turn_state["turn_id"]}, lock=c_lock)
                elif t == "response.function_call_arguments.done":
                    call_id = str(ev.get("call_id") or "")
                    fn_name = str(ev.get("name") or "")
                    raw_args = str(ev.get("arguments") or "{}")
                    if call_id and fn_name:
                        turn_state["pending_tool_calls"] += 1
                        tool_zh = TOOL_ZH_LABELS.get(fn_name, fn_name)
                        await ws_send_json(
                            c_writer,
                            {"type": "tool_event", "status": "running", "tool": fn_name, "label": f"正在{tool_zh}…"},
                            lock=c_lock,
                        )
                        log.info("Voice tool call ws=%s fn=%s args=%s", workspace_id[:8], fn_name, raw_args[:120])
                        tool_res = await loop.run_in_executor(
                            None,
                            execute_voice_tool_sync,
                            cfg,
                            token,
                            user_id,
                            workspace_id,
                            turn_state["session_id"],
                            fn_name,
                            raw_args,
                            wslh_token,
                            wslh_class_id,
                            voice_auth,
                        )
                        log.info(
                            "Voice tool done ws=%s fn=%s ok=%s ms=%s sid=%s",
                            workspace_id[:8],
                            fn_name,
                            tool_res.get("ok"),
                            tool_res.get("ms"),
                            str(tool_res.get("session_id") or turn_state["session_id"])[:16],
                        )
                        if tool_res.get("ok") and tool_res.get("session_id"):
                            bound_sid = str(tool_res["session_id"])
                            turn_state["session_id"] = bound_sid
                            if fn_name == "dispatch_heavy_task":
                                turn_state["dispatched_in_turn"] = True
                            await ws_send_json(
                                c_writer,
                                {
                                    "type": "session_bound",
                                    "session_id": bound_sid,
                                    "background_running": fn_name == "dispatch_heavy_task",
                                    "title": tool_res.get("title"),
                                },
                                lock=c_lock,
                            )
                        if tool_res.get("ok") and isinstance(tool_res.get("app_control"), dict):
                            ac_obj = tool_res["app_control"]
                            await ws_send_json(
                                c_writer,
                                {
                                    "type": "app_control",
                                    "action_id": ac_obj.get("action_id"),
                                    "summary": ac_obj.get("summary") or "已执行应用控制",
                                    "commands": ac_obj.get("commands") or [],
                                },
                                lock=c_lock,
                            )
                        elif tool_res.get("ok") and isinstance(tool_res.get("invalidate_scopes"), list):
                            await ws_send_json(
                                c_writer,
                                {
                                    "type": "app_control",
                                    "action_id": f"vinv_{uuid.uuid4().hex[:8]}",
                                    "summary": "",
                                    "commands": [{"op": "invalidate_queries", "scopes": tool_res["invalidate_scopes"]}],
                                },
                                lock=c_lock,
                            )
                        if fn_name == "end_call" or tool_res.get("end_call"):
                            turn_state["end_call_requested"] = True
                            await ws_send_json(
                                c_writer,
                                {"type": "call_end_requested", "reason": tool_res.get("reason") or "老师道别"},
                                lock=c_lock,
                            )
                        detail = str(
                            tool_res.get("title")
                            or tool_res.get("student")
                            or tool_res.get("name")
                            or ""
                        ).strip()
                        done_label = (
                            str(tool_res.get("undo_label") or "")
                            or f"已{tool_zh}{f' · {detail[:18]}' if detail else ''}"
                            if tool_res.get("ok")
                            else f"{tool_zh}未完成"
                        )
                        await ws_send_json(
                            c_writer,
                            {
                                "type": "tool_event",
                                "status": "done",
                                "tool": fn_name,
                                "ok": bool(tool_res.get("ok")),
                                "label": done_label,
                                "undo_token": tool_res.get("undo_token"),
                                "ms": tool_res.get("ms"),
                            },
                            lock=c_lock,
                        )
                        await ws_send_json(
                            u_writer,
                            {
                                "type": "conversation.item.create",
                                "item": {
                                    "type": "function_call_output",
                                    "call_id": call_id,
                                    "output": json.dumps(tool_res, ensure_ascii=False),
                                },
                            },
                            mask_client=True,
                            lock=u_lock,
                        )
                elif t in ("response.output_audio.delta", "response.audio.delta") and isinstance(ev.get("delta"), str):
                    if turn_state.get("barge_suppressed_turn_id") == turn_state["turn_id"] or acoustic_gate.barge_unlocked:
                        continue
                    turn_state["pcm_buf"].extend(base64.b64decode(ev["delta"]))
                    if audio_mode == "native":
                        threshold = FIRST_CHUNK_BYTES if turn_state["chunk_seq"] == 0 else NEXT_CHUNK_BYTES
                        if len(turn_state["pcm_buf"]) >= threshold:
                            await flush_audio_chunk(final=False)
                elif t in (
                    "response.output_audio_transcript.delta",
                    "response.audio_transcript.delta",
                    "response.output_text.delta",
                    "response.text.delta",
                ) and isinstance(ev.get("delta"), str):
                    if turn_state.get("barge_suppressed_turn_id") == turn_state["turn_id"]:
                        continue
                    delta = ev["delta"]
                    turn_state["assistant_text"].append(delta)
                    await ws_send_json(
                        c_writer,
                        {"type": "assistant_text_delta", "turn_id": turn_state["turn_id"], "delta": delta},
                        lock=c_lock,
                    )
                    if audio_mode == "qwen-tts" and qwen_tts_pool is not None and delta:
                        cur_tts: QwenStreamingTtsTurn | None = turn_state.get("tts_turn")
                        if cur_tts is None:
                            cur_tts = QwenStreamingTtsTurn(
                                qwen_tts_pool,
                                turn_state["turn_id"],
                                c_writer,
                                c_lock,
                                acoustic_gate,
                                ws_tag=workspace_id[:8],
                            )
                            turn_state["tts_turn"] = cur_tts
                        cur_tts.push_delta(delta)
                elif t == "response.done":
                    turn_state["response_active"] = False
                    resp_obj = ev.get("response") or {}
                    resp_status = str(resp_obj.get("status") or "completed")
                    if resp_status != "completed":
                        log.info(
                            "Response done non-completed ws=%s turn=%d status=%s detail=%s",
                            workspace_id[:8],
                            turn_state["turn_id"],
                            resp_status,
                            str(resp_obj.get("status_details") or "")[:140],
                        )
                    if resp_status == "cancelled" or turn_state.get("barge_suppressed_turn_id") == turn_state["turn_id"]:
                        cancel_active_qwen_tts()
                        acoustic_gate.on_response_cancelled()
                        turn_state["pcm_buf"].clear()
                        turn_state["assistant_text"].clear()
                        turn_state["pending_tool_calls"] = 0
                        log.info("Turn %d cancelled upstream (barge-in)", turn_state["turn_id"])
                        continue
                    outputs = resp_obj.get("output") or []
                    has_fn_call = any(isinstance(o, dict) and o.get("type") == "function_call" for o in outputs)
                    if turn_state["pending_tool_calls"] > 0 or (has_fn_call and not turn_state["assistant_text"] and turn_state["chunk_seq"] == 0 and not turn_state["pcm_buf"]):
                        # All tool calls for this response are done; now request the spoken confirmation cleanly!
                        cancel_active_qwen_tts()
                        turn_state["pending_tool_calls"] = 0
                        await send_upstream_response_create()
                        continue
                    turn_state["pending_tool_calls"] = 0
                    captured_turn_id = turn_state["turn_id"]
                    u_txt = turn_state["user_transcript"]
                    a_txt = "".join(turn_state["assistant_text"]).strip()
                    dispatched_in_turn = bool(turn_state.get("dispatched_in_turn"))
                    end_call_flag = bool(turn_state.get("end_call_requested"))
                    is_opening_turn = bool(turn_state.get("is_opening_briefing_turn"))
                    turn_state["user_transcript"] = ""
                    turn_state["assistant_text"].clear()
                    turn_state["end_call_requested"] = False
                    turn_state["dispatched_in_turn"] = False
                    turn_state["is_opening_briefing_turn"] = False

                    async def _finalize_turn(
                        cap_tid=captured_turn_id,
                        cap_u=u_txt,
                        cap_a=a_txt,
                        cap_dispatched=dispatched_in_turn,
                        cap_end=end_call_flag,
                        cap_opening=is_opening_turn,
                    ):
                        if not cap_opening and not cap_end and cap_u and GOODBYE_INTENT_RE.search(cap_u):
                            cap_end = True
                            await ws_send_json(
                                c_writer,
                                {"type": "call_end_requested", "reason": "语音道别挂断"},
                                lock=c_lock,
                            )
                        if not cap_opening and not cap_dispatched and cap_u and (
                            HEAVY_TASK_INTENT_RE.search(cap_u)
                            or (cap_a and PROMISED_DISPATCH_RE.search(cap_a))
                        ):
                            clean_instr = GOODBYE_INTENT_RE.sub("", cap_u).strip(" ，。！？,!?")
                            if clean_instr:
                                log.info("Safety-net background dispatch ws=%s instr=%s", workspace_id[:8], clean_instr[:80])
                                auto_res = await loop.run_in_executor(
                                    None,
                                    execute_voice_tool_sync,
                                    cfg,
                                    token,
                                    user_id,
                                    workspace_id,
                                    turn_state["session_id"],
                                    "dispatch_heavy_task",
                                    json.dumps({"instruction": clean_instr}, ensure_ascii=False),
                                    wslh_token,
                                    wslh_class_id,
                                )
                                if auto_res.get("ok") and auto_res.get("session_id"):
                                    bound_sid = str(auto_res["session_id"])
                                    turn_state["session_id"] = bound_sid
                                    cap_dispatched = True
                                    await ws_send_json(
                                        c_writer,
                                        {
                                            "type": "tool_event",
                                            "status": "done",
                                            "tool": "dispatch_heavy_task",
                                            "ok": True,
                                            "label": f"已后台挂载执行 · {clean_instr[:16]}",
                                            "ms": auto_res.get("ms"),
                                        },
                                        lock=c_lock,
                                    )
                                    await ws_send_json(
                                        c_writer,
                                        {
                                            "type": "session_bound",
                                            "session_id": bound_sid,
                                            "background_running": True,
                                            "title": auto_res.get("title") or clean_instr[:20],
                                        },
                                        lock=c_lock,
                                    )
                        if (cap_u or cap_a) and not cap_dispatched:
                            try:
                                eff_sid = await loop.run_in_executor(
                                    None,
                                    persist_voice_turn_sync,
                                    cfg,
                                    workspace_id,
                                    turn_state["session_id"],
                                    provider_id,
                                    cap_u,
                                    cap_a,
                                    user_id,
                                    "📞",
                                )
                                if eff_sid:
                                    turn_state["session_id"] = eff_sid
                            except Exception as exc:
                                log.warning("turn_done persist failed: %s", exc)
                        await ws_send_json(
                            c_writer,
                            {
                                "type": "turn_done",
                                "turn_id": cap_tid,
                                "session_id": turn_state["session_id"] or None,
                                "user_transcript": cap_u,
                                "assistant_text": cap_a,
                                "end_call": cap_end,
                                "background_running": cap_dispatched,
                            },
                            lock=c_lock,
                        )

                    cur_tts: QwenStreamingTtsTurn | None = turn_state.get("tts_turn")
                    if audio_mode == "qwen-tts" and cur_tts is not None:
                        # Non-blocking finish: upstream_to_client immediately returns to listening for barge-in!
                        cur_tts.finish(on_done_cb=_finalize_turn)
                    else:
                        await flush_audio_chunk(final=True)
                        await _finalize_turn()
                elif t == "error":
                    err_obj = ev.get("error") or {}
                    code = str(err_obj.get("code") or "")
                    emsg = str(err_obj.get("message") or "")
                    if "no active response" in emsg.lower() or code in ("response_cancel_not_active", "input_audio_buffer_commit_empty"):
                        continue
                    await ws_send_json(
                        c_writer,
                        {"type": "error", "message": emsg or "实时语音引擎返回错误"},
                        lock=c_lock,
                    )

        async def _safe_upstream():
            try:
                await upstream_to_client()
            except (ConnectionError, BrokenPipeError, asyncio.IncompleteReadError):
                stop_event.set()

        t1 = asyncio.create_task(client_to_upstream())
        t2 = asyncio.create_task(_safe_upstream())
        done, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
        for d in done:
            try:
                d.result()
            except (ConnectionError, BrokenPipeError, asyncio.CancelledError):
                pass
            except Exception as exc:
                log.warning("Relay worker ended ws=%s: %s", workspace_id[:8], str(exc)[:140])
        stop_event.set()
        cancel_active_qwen_tts()
        if qwen_tts_pool is not None:
            qwen_tts_pool.close()
        for p in pending:
            p.cancel()
        await asyncio.gather(*pending, return_exceptions=True)

    except Exception as exc:
        log.warning("Session %s ended: %s", peer, exc)
        try:
            await ws_send_json(c_writer, {"type": "error", "message": str(exc)[:160]})
        except Exception:
            pass
    finally:
        if "qwen_tts_pool" in locals() and qwen_tts_pool is not None:
            qwen_tts_pool.close()
        if u_writer:
            try:
                u_writer.close()
            except Exception:
                pass
        try:
            c_writer.close()
        except Exception:
            pass


async def main():
    global GLOBAL_QWEN_TTS_POOL
    cfg = load_runtime_config()
    servers = [await asyncio.start_server(lambda r, w: handle_client(cfg, r, w), HOST, PORT)]
    extra_bridge = os.environ.get("VOICE_RELAY_BRIDGE_HOST", "172.18.0.1").strip()
    bound_hosts = [HOST]
    if extra_bridge and extra_bridge not in bound_hosts:
        try:
            servers.append(await asyncio.start_server(lambda r, w: handle_client(cfg, r, w), extra_bridge, PORT))
            bound_hosts.append(extra_bridge)
        except OSError as exc:
            log.info("Bridge bind %s:%d skipped (%s)", extra_bridge, PORT, exc)
    log.info(
        "EduPi Realtime Voice Relay listening on %s:%d (openai=%s, qwen=%s, ffmpeg=%s)",
        ",".join(bound_hosts),
        PORT,
        bool(cfg.get("OPENAI_REALTIME_API_KEY")),
        bool(cfg.get("QWEN_AUDIO_API_KEY")),
        bool(shutil.which("ffmpeg")),
    )
    if cfg.get("QWEN_AUDIO_API_KEY"):
        GLOBAL_QWEN_TTS_POOL = GlobalQwenTtsPool(cfg)
        GLOBAL_QWEN_TTS_POOL.start()
    asyncio.create_task(warm_greeting_cache(cfg))

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:
            pass

    try:
        await stop.wait()
    finally:
        if GLOBAL_QWEN_TTS_POOL is not None:
            GLOBAL_QWEN_TTS_POOL.close()
            GLOBAL_QWEN_TTS_POOL = None
        for srv in servers:
            srv.close()
        await asyncio.gather(*(srv.wait_closed() for srv in servers), return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
