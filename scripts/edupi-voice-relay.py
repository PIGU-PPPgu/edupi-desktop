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
import datetime
import hashlib
import json
import logging
import os
import re
import signal
import socket
import ssl
import struct
import subprocess
import time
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


def resolve_provider_and_voice(cfg: dict, req_provider: str | None, req_voice: str | None) -> tuple[str, str, str]:
    """Returns (provider_id, kind, voice_id) with automatic fallback if a provider key is absent."""
    has_openai = bool(cfg.get("OPENAI_REALTIME_API_KEY"))
    has_qwen = bool(cfg.get("QWEN_AUDIO_API_KEY"))

    pid = (req_provider or "").strip()
    if pid not in PROVIDERS:
        pid = "openai-mini" if has_openai else "qwen"

    spec = PROVIDERS[pid]
    if spec["kind"] == "openai" and not has_openai and has_qwen:
        pid = "qwen"
        spec = PROVIDERS[pid]
    elif spec["kind"] == "qwen" and not has_qwen and has_openai:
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


async def open_upstream_ws(full_url: str, api_key: str, timeout: float = 10.0):
    u = urllib.parse.urlparse(full_url)
    ctx = ssl.create_default_context()
    reader, writer = await asyncio.wait_for(
        asyncio.open_connection(u.hostname, u.port or 443, ssl=ctx),
        timeout=timeout,
    )
    try:
        sock = writer.get_extra_info("socket")
        if sock is not None:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    except Exception:
        pass
    ws_key = base64.b64encode(os.urandom(16)).decode()
    path = u.path + ("?" + u.query if u.query else "")
    req = (
        f"GET {path} HTTP/1.1\r\n"
        f"Host: {u.hostname}\r\n"
        f"Upgrade: websocket\r\n"
        f"Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {ws_key}\r\n"
        f"Sec-WebSocket-Version: 13\r\n"
        f"Authorization: Bearer {api_key}\r\n\r\n"
    )
    writer.write(req.encode("utf-8"))
    await writer.drain()
    head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=timeout)
    status_line = head.split(b"\r\n", 1)[0].decode("utf-8", "replace")
    if "101" not in status_line:
        writer.close()
        raise RuntimeError(f"Upstream WS handshake failed: {status_line}")
    return reader, writer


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
        await asyncio.wait_for(ws_recv_message(reader, writer, is_client_side=True), timeout=8.0)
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


def verify_user_and_load_briefing_sync(
    cfg: dict,
    token: str,
    workspace_id: str,
    screen_context: str = "",
    wslh_linked: bool = False,
    wslh_class_name: str = "",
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
        f"{SUPABASE_LOCAL}/rest/v1/workspace_members?select=workspace_id,role&workspace_id=eq.{urllib.parse.quote(workspace_id)}&account_id=eq.{urllib.parse.quote(user_id)}&limit=1",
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
    upcoming_cals = []
    open_tasks = []
    student_count = 0

    try:
        inputs = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=input_kind,payload&workspace_id=eq.{urllib.parse.quote(workspace_id)}&input_kind=in.(timetable,calendar)&deleted_at=is.null&limit=60",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        for row in inputs:
            p = row.get("payload") or {}
            if row.get("input_kind") == "timetable" and int(p.get("day_of_week") or 0) == weekday:
                cls = f"({p.get('class_name')})" if p.get("class_name") else ""
                today_slots.append(f"第{p.get('period', '?')}节 {p.get('subject', '')}{cls}")
            elif row.get("input_kind") == "calendar" and str(p.get("date") or "") >= iso_date:
                upcoming_cals.append((str(p.get("date") or ""), str(p.get("name") or "")))
        upcoming_cals.sort(key=lambda x: x[0])
        upcoming_cals = [f"{d[5:]} {n}" for d, n in upcoming_cals[:4]]
    except Exception:
        pass

    try:
        tasks = _http_json(
            f"{SUPABASE_LOCAL}/rest/v1/tasks?select=title,due_date,stage&workspace_id=eq.{urllib.parse.quote(workspace_id)}&deleted_at=is.null&stage=neq.done&order=due_date.asc.nullslast&limit=6",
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
            f"{SUPABASE_LOCAL}/rest/v1/students?select=student_id&workspace_id=eq.{urllib.parse.quote(workspace_id)}&deleted_at=is.null&limit=200",
            headers=rest_headers,
            timeout=5.0,
        ) or []
        student_count = len(students)
    except Exception:
        pass

    wd_zh = ["一", "二", "三", "四", "五", "六", "日"][weekday - 1]
    ctx_line = f"【当前页面上下文】{screen_context.strip()[:160]}。" if screen_context and screen_context.strip() else ""
    wslh_line = (
        f"【万事留痕班务】已直连（当前班级：{wslh_class_name or '默认班级'}），可直接语音查班情/积分，以及直接写入行为加减分、表扬、随手留痕、待跟进（每次写入手机端自动弹出 5 秒撤销按钮）。"
        if wslh_linked
        else "【万事留痕班务】当前未绑定会话。"
    )
    instructions = "\n".join(
        line
        for line in [
            f"你是 EduPi 教师随身语音搭档「小派」。现在是北京时间 {iso_date} 星期{wd_zh} {hhmm}。",
            f"【当前工作区】登记学生 {student_count} 名。",
            f"【今日课表】{'、'.join(today_slots) if today_slots else '今日暂无登记课节'}。",
            f"【近期校历】{'；'.join(upcoming_cals) if upcoming_cals else '暂无'}。",
            f"【进行中任务】{'；'.join(open_tasks) if open_tasks else '暂无'}。",
            wslh_line,
            ctx_line,
            "实时语音沟通规则：",
            "1. 始终用自然、温暖、极简的中文普通话口语回答（15-40 字，1-2 句话），不念 Markdown 符号或长列表。",
            "2. 老师口述建任务、改/完成任务、设提醒、查学生/记观察、查/加日程、记教学记忆，以及（已连班务时）查班情/行为积分、给学生加减行为分、发成长表扬、记随手留痕、建待跟进时，立即直接调用对应工具执行，执行完用一句自然口语汇报。",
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
        "description": "查询老师周课表与近期校历，或向校历新增一条重要日程/考试/活动。",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["list", "add_calendar"]},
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
    "dispatch_heavy_task": "后台挂载执行",
    "end_call": "挂断通话",
    "wslh_class_brief": "读取今日班情",
    "wslh_behavior_summary": "查询行为积分",
    "wslh_record_behavior": "记录行为积分",
    "wslh_create_praise": "记录成长表扬",
    "wslh_create_quick_note": "记录随手留痕",
    "wslh_create_followup": "新建待跟进",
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
            q = str(args.get("query") or "").strip()
            if not q:
                return {"ok": False, "error": "缺少查询关键词"}
            enc_q = urllib.parse.quote(f"*{q}*")
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/student_profiles?select=student_id,name,class_name,profile&workspace_id=eq.{q_ws}&deleted_at=is.null&or=(name.ilike.{enc_q},class_name.ilike.{enc_q})&limit=5",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            out_students = []
            for s in rows:
                sid = s["student_id"]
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
            return {"ok": True, "count": len(out_students), "students": out_students, "ms": int((time.time() - t0) * 1000)}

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
            rows = _http_json(
                f"{SUPABASE_LOCAL}/rest/v1/education_inputs?select=input_kind,payload&workspace_id=eq.{q_ws}&input_kind=in.(timetable,calendar)&deleted_at=is.null&limit=50",
                headers=admin_hdr,
                timeout=4.0,
            ) or []
            return {"ok": True, "count": len(rows), "items": rows[:25], "ms": int((time.time() - t0) * 1000)}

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

def transcribe_audio_openai_sync(cfg: dict, audio_b64: str, audio_format: str = "m4a") -> str:
    api_key = cfg.get("OPENAI_REALTIME_API_KEY", "")
    if not api_key:
        raise RuntimeError("云端未配置快速语音转写密钥")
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
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        parsed = json.loads(resp.read().decode("utf-8"))
        return str(parsed.get("text") or "").strip()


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


def run_walkie_talkie_command_sync(cfg: dict, req_body: dict) -> dict:
    t_all = time.time()
    token = str(req_body.get("token") or "")
    workspace_id = str(req_body.get("workspace_id") or "")
    session_id = str(req_body.get("session_id") or "")
    wslh_token = str(req_body.get("wslh_session_token") or "").strip()
    wslh_class_id = str(req_body.get("wslh_class_id") or "").strip()
    wslh_class_name = str(req_body.get("wslh_class_name") or "").strip()
    screen_context = str(req_body.get("screen_context") or "").strip()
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
    )

    ms_asr = 0
    if direct_text:
        transcript = direct_text[:600]
    elif audio_b64:
        t_asr = time.time()
        transcript = transcribe_audio_openai_sync(cfg, audio_b64, audio_format=audio_format)
        ms_asr = int((time.time() - t_asr) * 1000)
    else:
        return {"ok": False, "error": "未收到语音或指令内容"}

    if not transcript:
        return {"ok": False, "error": "没听清楚，请按住重新说一句"}

    api_key = cfg.get("OPENAI_REALTIME_API_KEY", "")
    if not api_key:
        return {"ok": False, "error": "云端未配置指令路由模型密钥"}

    active_tools = list(REALTIME_OPENAI_TOOLS) + (list(WSLH_VOICE_TOOLS) if wslh_token else [])
    chat_tools = _format_chat_tools(active_tools)

    t_llm = time.time()
    llm_res = _http_json(
        "https://api.openai.com/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        body={
            "model": "gpt-4.1-mini",
            "temperature": 0.1,
            "max_tokens": 220,
            "messages": [
                {
                    "role": "system",
                    "content": briefing
                    + "\n你当前处于「对讲机极速执行模式」：如果老师的这句话需要建任务、改任务、设提醒、查学生/记观察、查/加日程、记教学记忆、查班情、记行为分/表扬/留痕/跟进、或派后台起草，请直接调用对应工具（支持一次调多个）；如果只是简单问答，直接用 1 句 35 字以内中文回答。绝不自动发家长群/微信通知。",
                },
                {"role": "user", "content": transcript},
            ],
            "tools": chat_tools,
            "tool_choice": "auto",
        },
        method="POST",
        timeout=12.0,
    ) or {}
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

            avail = []
            if cfg.get("OPENAI_REALTIME_API_KEY"):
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
                    "cached_greetings": sorted(GREETING_CACHE.keys()),
                    "features": [
                        "aec_skip_greeting",
                        "voice_end_call",
                        "unified_session_background_dispatch",
                        "qwen_sentence_buffer",
                        "wslh_voice_tools",
                        "walkie_talkie",
                        "undo_5s",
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
        opening_briefing = str(auth_req.get("opening_briefing") or "").strip()[:1200]
        urgent_title = str(auth_req.get("urgent_title") or "").strip()[:120]
        if opening_briefing:
            skip_greeting = True
        provider_id, kind, voice = resolve_provider_and_voice(
            cfg, auth_req.get("provider"), auth_req.get("voice")
        )
        model_id = PROVIDERS[provider_id]["model"]

        if kind == "openai":
            upstream_key = cfg.get("OPENAI_REALTIME_API_KEY", "")
            upstream_url = f"wss://api.openai.com/v1/realtime?model={urllib.parse.quote(model_id)}"
        else:
            upstream_key = cfg.get("QWEN_AUDIO_API_KEY", "")
            upstream_url = f"{cfg['QWEN_AUDIO_REALTIME_WS_URL']}?model={urllib.parse.quote(cfg['QWEN_AUDIO_REALTIME_MODEL'])}"

        if not upstream_key:
            await ws_send_json(c_writer, {"type": "error", "message": "云端尚未配置所选语音模型密钥"})
            return

        loop = asyncio.get_running_loop()
        try:
            (user_id, instructions), (u_reader, u_writer) = await asyncio.gather(
                loop.run_in_executor(
                    None,
                    verify_user_and_load_briefing_sync,
                    cfg,
                    token,
                    workspace_id,
                    screen_context,
                    bool(wslh_token),
                    wslh_class_name,
                ),
                open_upstream_ws(upstream_url, upstream_key, timeout=10.0),
            )
        except PermissionError as pe:
            await ws_send_json(c_writer, {"type": "error", "message": str(pe)}, lock=c_lock)
            return
        except Exception as exc:
            log.error("Upstream connect error (%s %s): %s", provider_id, peer, exc)
            await ws_send_json(c_writer, {"type": "error", "message": f"实时语音通道连接失败：{exc}"}, lock=c_lock)
            return

        # Wait for session.created
        created_msg = await asyncio.wait_for(ws_recv_message(u_reader, u_writer, is_client_side=True, write_lock=u_lock), timeout=8.0)
        if not created_msg or created_msg[0] != 1:
            await ws_send_json(c_writer, {"type": "error", "message": "语音会话初始化失败"}, lock=c_lock)
            return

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

        # Send provider-specific session.update with fast server_vad + native EduPi & Wslh Realtime Tools!
        active_realtime_tools = list(REALTIME_OPENAI_TOOLS) + (list(WSLH_VOICE_TOOLS) if wslh_token else [])
        if kind == "openai":
            session_payload = {
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "instructions": instructions,
                    "output_modalities": ["audio"],
                    "tools": active_realtime_tools,
                    "tool_choice": "auto",
                    "audio": {
                        "input": {
                            "format": {"type": "audio/pcm", "rate": 24000},
                            "transcription": {"model": "gpt-4o-mini-transcribe", "language": "zh"},
                            "turn_detection": {
                                "type": "server_vad",
                                "threshold": 0.52,
                                "prefix_padding_ms": 260,
                                "silence_duration_ms": 480,
                                "create_response": True,
                                "interrupt_response": True,
                            },
                        },
                        "output": {
                            "format": {"type": "audio/pcm", "rate": 24000},
                            "voice": voice,
                        },
                    },
                },
            }
        else:
            session_payload = {
                "type": "session.update",
                "session": {
                    "modalities": ["text", "audio"],
                    "instructions": instructions,
                    "voice": voice,
                    "input_audio_format": "pcm16",
                    "output_audio_format": "pcm16",
                    "turn_detection": {
                        "type": "server_vad",
                        "threshold": 0.48,
                        "prefix_padding_ms": 280,
                        "silence_duration_ms": 520,
                    },
                    "input_audio_transcription": {"model": "fun-asr"},
                },
            }

        await ws_send_json(u_writer, session_payload, mask_client=True)

        deadline = time.time() + 8.0
        while time.time() < deadline:
            upd = await asyncio.wait_for(ws_recv_message(u_reader, u_writer, is_client_side=True), timeout=8.0)
            if not upd or upd[0] == 8:
                await ws_send_json(c_writer, {"type": "error", "message": "语音参数同步中断"})
                return
            if upd[0] == 1:
                ev = json.loads(upd[1].decode("utf-8"))
                if ev.get("type") == "session.updated":
                    break
                if ev.get("type") == "error":
                    err_m = (ev.get("error") or {}).get("message") or "语音会话配置失败"
                    await ws_send_json(c_writer, {"type": "error", "message": err_m})
                    return

        # Deliver compact ready (~200B); skip forced 2.5s greeting when client uses instant AEC chime!
        greeting_chunks = (
            []
            if skip_greeting
            else (
                GREETING_CACHE.get(f"{kind}:{voice}")
                or GREETING_CACHE.get(f"{kind}:{PROVIDERS[provider_id]['default_voice']}")
                or next(iter(GREETING_CACHE.values()), [])
            )
        )
        await ws_send_json(
            c_writer,
            {
                "type": "ready",
                "provider": provider_id,
                "model": model_id,
                "voice": voice,
                "wslh_linked": bool(wslh_token),
                "qwen_buffered": kind == "qwen",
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
        for idx, chunk_b64 in enumerate(greeting_chunks):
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

        stop_event = asyncio.Event()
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
        }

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
            if kind == "openai":
                await ws_send_json(u_writer, {"type": "response.create"}, mask_client=True, lock=u_lock)
            else:
                await ws_send_json(
                    u_writer,
                    {"type": "response.create", "response": {"modalities": ["text", "audio"]}},
                    mask_client=True,
                    lock=u_lock,
                )
            log.info("Triggered urgent call opening briefing ws=%s title=%s", workspace_id[:8], (urgent_title or "")[:36])

        # OpenAI streams ultra-fast; 600ms smooth chunk cushion (28,800B @ 24kHz PCM16 -> 19.2KB 16kHz WAV)
        # eliminates China<->US cross-border audio underrun/stutter while keeping <0.7s latency!
        # Qwen token-plan generates slower than 1x realtime (RTF 4x-10x), so buffer the entire sentence
        # and flush continuously in smooth 16kHz WAV chunks on response.done (ZERO mid-sentence stutter!).
        FIRST_CHUNK_BYTES = 28_800
        NEXT_CHUNK_BYTES = 28_800

        async def flush_audio_chunk(final: bool = False):
            buf = turn_state["pcm_buf"]
            if not buf:
                return
            raw_pcm = bytes(buf)
            buf.clear()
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
                        if kind == "openai":
                            raw16 = base64.b64decode(b64)
                            raw24 = upsample_pcm16_16k_to_24k(raw16)
                            b64_out = base64.b64encode(raw24).decode("ascii")
                        else:
                            b64_out = b64
                        await ws_send_json(
                            u_writer,
                            {"type": "input_audio_buffer.append", "audio": b64_out},
                            mask_client=True,
                            lock=u_lock,
                        )
                elif t == "commit":
                    await ws_send_json(u_writer, {"type": "input_audio_buffer.commit"}, mask_client=True, lock=u_lock)
                    if kind == "openai":
                        await ws_send_json(u_writer, {"type": "response.create"}, mask_client=True, lock=u_lock)
                    else:
                        await ws_send_json(
                            u_writer,
                            {"type": "response.create", "response": {"modalities": ["text", "audio"]}},
                            mask_client=True,
                            lock=u_lock,
                        )
                elif t == "interrupt":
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
                        if kind == "openai":
                            await ws_send_json(u_writer, {"type": "response.create"}, mask_client=True, lock=u_lock)
                        else:
                            await ws_send_json(
                                u_writer,
                                {"type": "response.create", "response": {"modalities": ["text", "audio"]}},
                                mask_client=True,
                                lock=u_lock,
                            )
                elif t == "set_voice":
                    _, _, next_v = resolve_provider_and_voice(cfg, provider_id, data.get("voice"))
                    if next_v != voice:
                        voice = next_v
                        if kind == "openai":
                            await ws_send_json(
                                u_writer,
                                {"type": "session.update", "session": {"type": "realtime", "audio": {"output": {"voice": voice}}}},
                                mask_client=True,
                                lock=u_lock,
                            )
                        else:
                            await ws_send_json(
                                u_writer,
                                {"type": "session.update", "session": {"voice": voice}},
                                mask_client=True,
                                lock=u_lock,
                            )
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
                    await ws_send_json(c_writer, {"type": "vad_start"}, lock=c_lock)
                elif t == "input_audio_buffer.speech_stopped":
                    await ws_send_json(c_writer, {"type": "vad_stop"}, lock=c_lock)
                elif t == "conversation.item.input_audio_transcription.completed":
                    tr = str(ev.get("transcript") or "").strip()
                    if tr:
                        turn_state["user_transcript"] = tr
                        await ws_send_json(c_writer, {"type": "user_transcript", "text": tr}, lock=c_lock)
                elif t == "response.created":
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
                    turn_state["pcm_buf"].extend(base64.b64decode(ev["delta"]))
                    if kind != "qwen":
                        threshold = FIRST_CHUNK_BYTES if turn_state["chunk_seq"] == 0 else NEXT_CHUNK_BYTES
                        if len(turn_state["pcm_buf"]) >= threshold:
                            await flush_audio_chunk(final=False)
                elif t in (
                    "response.output_audio_transcript.delta",
                    "response.audio_transcript.delta",
                    "response.output_text.delta",
                    "response.text.delta",
                ) and isinstance(ev.get("delta"), str):
                    delta = ev["delta"]
                    turn_state["assistant_text"].append(delta)
                    await ws_send_json(
                        c_writer,
                        {"type": "assistant_text_delta", "turn_id": turn_state["turn_id"], "delta": delta},
                        lock=c_lock,
                    )
                elif t == "response.done":
                    turn_state["response_active"] = False
                    resp_obj = ev.get("response") or {}
                    resp_status = str(resp_obj.get("status") or "completed")
                    if resp_status == "cancelled":
                        turn_state["pcm_buf"].clear()
                        turn_state["assistant_text"].clear()
                        turn_state["pending_tool_calls"] = 0
                        log.info("Turn %d cancelled upstream (barge-in)", turn_state["turn_id"])
                        continue
                    outputs = resp_obj.get("output") or []
                    has_fn_call = any(isinstance(o, dict) and o.get("type") == "function_call" for o in outputs)
                    if turn_state["pending_tool_calls"] > 0 or (has_fn_call and turn_state["chunk_seq"] == 0 and not turn_state["pcm_buf"]):
                        # All tool calls for this response are done; now request the spoken confirmation cleanly!
                        turn_state["pending_tool_calls"] = 0
                        await ws_send_json(u_writer, {"type": "response.create"}, mask_client=True, lock=u_lock)
                        continue
                    turn_state["pending_tool_calls"] = 0
                    await flush_audio_chunk(final=True)
                    u_txt = turn_state["user_transcript"]
                    a_txt = "".join(turn_state["assistant_text"]).strip()
                    dispatched_in_turn = bool(turn_state.get("dispatched_in_turn"))
                    end_call_flag = bool(turn_state.get("end_call_requested"))
                    is_opening_turn = bool(turn_state.get("is_opening_briefing_turn"))
                    if not is_opening_turn and not end_call_flag and u_txt and GOODBYE_INTENT_RE.search(u_txt):
                        end_call_flag = True
                        await ws_send_json(
                            c_writer,
                            {"type": "call_end_requested", "reason": "语音道别挂断"},
                            lock=c_lock,
                        )
                    # Deterministic Server Safety Net (protects BOTH OpenAI Realtime & Qwen Realtime!):
                    # If the teacher asked for a file/document/image OR the voice model promised background dispatch
                    # without invoking dispatch_heavy_task, dispatch it immediately into the SAME session!
                    if not is_opening_turn and not dispatched_in_turn and u_txt and (
                        HEAVY_TASK_INTENT_RE.search(u_txt)
                        or (a_txt and PROMISED_DISPATCH_RE.search(a_txt))
                    ):
                        clean_instr = GOODBYE_INTENT_RE.sub("", u_txt).strip(" ，。！？,!?")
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
                                dispatched_in_turn = True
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
                    # Only append voice transcript turn if dispatch_heavy_task did NOT already enqueue the live turn in this session
                    if (u_txt or a_txt) and not dispatched_in_turn:
                        try:
                            eff_sid = await loop.run_in_executor(
                                None,
                                persist_voice_turn_sync,
                                cfg,
                                workspace_id,
                                turn_state["session_id"],
                                provider_id,
                                u_txt,
                                a_txt,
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
                            "turn_id": turn_state["turn_id"],
                            "session_id": turn_state["session_id"] or None,
                            "user_transcript": u_txt,
                            "assistant_text": a_txt,
                            "end_call": end_call_flag,
                            "background_running": dispatched_in_turn,
                        },
                        lock=c_lock,
                    )
                    turn_state["user_transcript"] = ""
                    turn_state["assistant_text"].clear()
                    turn_state["end_call_requested"] = False
                    turn_state["dispatched_in_turn"] = False
                    turn_state["is_opening_briefing_turn"] = False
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

        t1 = asyncio.create_task(client_to_upstream())
        t2 = asyncio.create_task(upstream_to_client())
        _, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
        stop_event.set()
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
    cfg = load_runtime_config()
    server = await asyncio.start_server(lambda r, w: handle_client(cfg, r, w), HOST, PORT)
    log.info(
        "EduPi Realtime Voice Relay listening on %s:%d (openai=%s, qwen=%s)",
        HOST,
        PORT,
        bool(cfg.get("OPENAI_REALTIME_API_KEY")),
        bool(cfg.get("QWEN_AUDIO_API_KEY")),
    )
    asyncio.create_task(warm_greeting_cache(cfg))

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:
            pass

    async with server:
        await stop.wait()


if __name__ == "__main__":
    asyncio.run(main())
