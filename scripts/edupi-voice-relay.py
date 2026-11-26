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


def verify_user_and_load_briefing_sync(cfg: dict, token: str, workspace_id: str) -> tuple[str, str]:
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
    instructions = "\n".join(
        [
            f"你是 EduPi 教师随身语音搭档「小派」。现在是北京时间 {iso_date} 星期{wd_zh} {hhmm}。",
            f"【当前工作区】登记学生 {student_count} 名。",
            f"【今日课表】{'、'.join(today_slots) if today_slots else '今日暂无登记课节'}。",
            f"【近期校历】{'；'.join(upcoming_cals) if upcoming_cals else '暂无'}。",
            f"【进行中任务】{'；'.join(open_tasks) if open_tasks else '暂无'}。",
            "实时电话沟通规则：请始终用自然、温暖、极简的中文普通话口语回答，像真人教研搭档通电话一样流畅！每次控制在 15-45 字（1-2 句话说清），不要念 Markdown 符号或长列表；如果老师问“在吗/喂/能听到吗”，立刻干脆温暖回应。若老师要求写入考勤/成绩或发外部通知，可提醒在右上角设置里切换「深度工具模式」执行。",
        ]
    )
    return user_id, instructions


def persist_voice_turn_sync(cfg: dict, workspace_id: str, session_id: str, provider_id: str, user_text: str, assistant_text: str):
    if not session_id or (not user_text and not assistant_text):
        return
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc:
        return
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
                "session_id": session_id,
                "message_id": f"voice-u-{uuid.uuid4().hex[:12]}",
                "role": "user",
                "content": f"📞 {user_text}",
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
                "session_id": session_id,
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
                f"{SUPABASE_LOCAL}/rest/v1/chat_sessions?workspace_id=eq.{urllib.parse.quote(workspace_id)}&session_id=eq.{urllib.parse.quote(session_id)}",
                headers=rest_headers,
                body={"last_message_preview": preview, "updated_at": now_iso},
                method="PATCH",
                timeout=5.0,
            )
        except Exception as exc:
            log.warning("persist_voice_turn failed: %s", exc)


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
        headers = {}
        for ln in lines[1:]:
            if ":" in ln:
                k, v = ln.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        if headers.get("upgrade", "").lower() != "websocket":
            avail = []
            if cfg.get("OPENAI_REALTIME_API_KEY"):
                avail.extend(["openai-mini", "openai-pro"])
            if cfg.get("QWEN_AUDIO_API_KEY"):
                avail.append("qwen")
            body = json.dumps(
                {
                    "ok": True,
                    "service": "edupi-voice-relay",
                    "providers": avail,
                    "cached_greetings": sorted(GREETING_CACHE.keys()),
                }
            ).encode("utf-8")
            resp = (
                "HTTP/1.1 200 OK\r\n"
                "Content-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\n"
                "Connection: close\r\n\r\n"
            ).encode("utf-8") + body
            c_writer.write(resp)
            await c_writer.drain()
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
            (_, instructions), (u_reader, u_writer) = await asyncio.gather(
                loop.run_in_executor(None, verify_user_and_load_briefing_sync, cfg, token, workspace_id),
                open_upstream_ws(upstream_url, upstream_key, timeout=10.0),
            )
        except PermissionError as pe:
            await ws_send_json(c_writer, {"type": "error", "message": str(pe)})
            return
        except Exception as exc:
            log.error("Upstream connect error (%s %s): %s", provider_id, peer, exc)
            await ws_send_json(c_writer, {"type": "error", "message": f"实时语音通道连接失败：{exc}"})
            return

        # Wait for session.created
        created_msg = await asyncio.wait_for(ws_recv_message(u_reader, u_writer, is_client_side=True), timeout=8.0)
        if not created_msg or created_msg[0] != 1:
            await ws_send_json(c_writer, {"type": "error", "message": "语音会话初始化失败"})
            return

        # Send provider-specific session.update with fast server_vad!
        if kind == "openai":
            session_payload = {
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "instructions": instructions,
                    "output_modalities": ["audio"],
                    "audio": {
                        "input": {
                            "format": {"type": "audio/pcm", "rate": 24000},
                            "transcription": {"model": "gpt-4o-mini-transcribe", "language": "zh"},
                            "turn_detection": {
                                "type": "server_vad",
                                "threshold": 0.5,
                                "prefix_padding_ms": 280,
                                "silence_duration_ms": 520,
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

        # Deliver compact ready (~200B) + chunked instant greeting WAVs (every frame <45KB!)
        greeting_chunks = (
            GREETING_CACHE.get(f"{kind}:{voice}")
            or GREETING_CACHE.get(f"{kind}:{PROVIDERS[provider_id]['default_voice']}")
            or next(iter(GREETING_CACHE.values()), [])
        )
        await ws_send_json(
            c_writer,
            {
                "type": "ready",
                "provider": provider_id,
                "model": model_id,
                "voice": voice,
                "greeting_text": GREETING_TEXT,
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
            "Call ready provider=%s model=%s voice=%s ws=%s greeting_chunks=%d",
            provider_id,
            model_id,
            voice,
            workspace_id[:8],
            len(greeting_chunks),
        )

        stop_event = asyncio.Event()
        turn_state = {
            "turn_id": 0,
            "pcm_buf": bytearray(),
            "chunk_seq": 0,
            "user_transcript": "",
            "assistant_text": [],
            "response_active": False,
        }

        # Ultra-fast first chunk (~375ms = 18,000B @ 24kHz -> 12,000B @ 16kHz = 16KB b64!), subsequent ~700ms (33,600B -> 22,400B = 30KB b64!)
        FIRST_CHUNK_BYTES = 18_000
        NEXT_CHUNK_BYTES = 33_600

        async def flush_audio_chunk(final: bool = False):
            buf = turn_state["pcm_buf"]
            if not buf:
                return
            pcm16 = downsample_pcm16_24k_to_16k(bytes(buf))
            wav_bytes = wrap_pcm16_as_wav(pcm16, sample_rate=16000, channels=1)
            buf.clear()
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
                    await ws_send_json(c_writer, {"type": "response_start", "turn_id": turn_state["turn_id"]}, lock=c_lock)
                elif t in ("response.output_audio.delta", "response.audio.delta") and isinstance(ev.get("delta"), str):
                    turn_state["pcm_buf"].extend(base64.b64decode(ev["delta"]))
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
                        log.info("Turn %d cancelled upstream (barge-in)", turn_state["turn_id"])
                        continue
                    await flush_audio_chunk(final=True)
                    u_txt = turn_state["user_transcript"]
                    a_txt = "".join(turn_state["assistant_text"]).strip()
                    await ws_send_json(
                        c_writer,
                        {
                            "type": "turn_done",
                            "turn_id": turn_state["turn_id"],
                            "user_transcript": u_txt,
                            "assistant_text": a_txt,
                        },
                        lock=c_lock,
                    )
                    if session_id and (u_txt or a_txt):
                        loop.run_in_executor(
                            None,
                            persist_voice_turn_sync,
                            cfg,
                            workspace_id,
                            session_id,
                            provider_id,
                            u_txt,
                            a_txt,
                        )
                    turn_state["user_transcript"] = ""
                    turn_state["assistant_text"].clear()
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
