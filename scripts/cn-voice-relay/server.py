#!/usr/bin/env python3
"""
EduPi Mainland China Voice Relay (Zero External Dependencies · Python 3.10+)

Deployable in 3 minutes onto:
  - Alibaba Cloud Function Compute (FC 3.0 · Guangzhou / Shanghai / Hangzhou · generous free tier)
  - Tencent Cloud SCF / Domestic 1C1G VPS (Ubuntu / Debian)

Why:
  WorkClaw runs in Singapore, where cross-border WebSocket/HTTP calls to Alibaba Cloud DashScope
  Mainland endpoints (`token-plan.maas.qianwenaiapi.com` / `dashscope.aliyuncs.com`) suffer high RTT.
  Running this lightweight stateless relay inside Mainland China gives <15ms hop to Alibaba TTS/ASR
  and streams crisp MP3 bytes back to WorkClaw in ~1-2 seconds.

Security:
  - Constant-time shared-secret check on `X-EduPi-Relay-Token` (env `CN_VOICE_PROXY_TOKEN`).
  - Strict upstream host allow-list (Alibaba DashScope / Qwen / Volcengine / iFlytek domains only).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import socket
import ssl
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("CN_RELAY_HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", os.environ.get("CN_RELAY_PORT", "9000")))
RELAY_TOKEN = os.environ.get("CN_VOICE_PROXY_TOKEN", "").strip()
DEFAULT_TTS_WS = os.environ.get(
    "QWEN_AUDIO_TTS_WS_URL",
    "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
).strip()
DEFAULT_API_KEY = os.environ.get("QWEN_AUDIO_API_KEY", "").strip()

ALLOWED_UPSTREAM_SUFFIXES = (
    "qianwenaiapi.com",
    "dashscope.aliyuncs.com",
    "aliyuncs.com",
    "volces.com",
    "xf-yun.com",
)


def _is_allowed_host(url: str) -> bool:
    try:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
    except Exception:
        return False
    return any(host == suf or host.endswith("." + suf) for suf in ALLOWED_UPSTREAM_SUFFIXES)


def _ws_send_frame(sock: ssl.SSLSocket, opcode: int, payload: bytes) -> None:
    mask_key = os.urandom(4)
    length = len(payload)
    header = bytearray([0x80 | (opcode & 0x0F)])
    if length < 126:
        header.append(0x80 | length)
    elif length < 65536:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(0x80 | 127)
        header.extend(struct.pack("!Q", length))
    header.extend(mask_key)
    masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
    sock.sendall(bytes(header) + masked)


def _recv_exact(sock: ssl.SSLSocket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise EOFError("WebSocket closed")
        buf.extend(chunk)
    return bytes(buf)


def _ws_recv_frame(sock: ssl.SSLSocket) -> tuple[int, bytes]:
    b1, b2 = _recv_exact(sock, 2)
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", _recv_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack("!Q", _recv_exact(sock, 8))[0]
    mask = _recv_exact(sock, 4) if masked else b""
    payload = _recv_exact(sock, length)
    if masked:
        payload = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
    return opcode, payload


def synthesize_qwen_tts_mp3(
    *,
    text: str,
    voice: str,
    model: str,
    rate: float,
    ws_url: str,
    api_key: str,
) -> bytes:
    if not _is_allowed_host(ws_url):
        raise ValueError("Upstream WebSocket host is not in allow-list")
    parsed = urllib.parse.urlparse(ws_url)
    host = parsed.hostname or ""
    port = parsed.port or (443 if parsed.scheme == "wss" else 80)
    path = parsed.path + (f"?{parsed.query}" if parsed.query else "")

    raw_sock = socket.create_connection((host, port), timeout=10.0)
    ctx = ssl.create_default_context()
    sock = ctx.wrap_socket(raw_sock, server_hostname=host)
    sock.settimeout(12.0)

    try:
        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            f"Authorization: Bearer {api_key}\r\n"
            "\r\n"
        )
        sock.sendall(req.encode("utf-8"))
        resp_buf = bytearray()
        while b"\r\n\r\n" not in resp_buf:
            chunk = sock.recv(4096)
            if not chunk:
                raise RuntimeError("Upstream WS handshake EOF")
            resp_buf.extend(chunk)
        status_line = resp_buf.split(b"\r\n", 1)[0].decode("utf-8", "replace")
        if "101" not in status_line:
            raise RuntimeError(f"Upstream WS handshake rejected: {status_line}")

        task_id = f"cn-tts-{uuid.uuid4().hex[:16]}"
        run_task = {
            "header": {"action": "run-task", "task_id": task_id, "streaming": "duplex"},
            "payload": {
                "task_group": "audio",
                "task": "tts",
                "function": "SpeechSynthesizer",
                "model": model,
                "parameters": {
                    "text_type": "PlainText",
                    "voice": voice,
                    "format": "mp3",
                    "sample_rate": 22050,
                    "volume": 60,
                    "rate": max(0.7, min(1.5, float(rate))),
                    "pitch": 1.0,
                },
                "input": {},
            },
        }
        _ws_send_frame(sock, 1, json.dumps(run_task, ensure_ascii=False).encode("utf-8"))

        audio_chunks: list[bytes] = []
        deadline = time.time() + 18.0
        while time.time() < deadline:
            opcode, payload = _ws_recv_frame(sock)
            if opcode == 8:
                break
            if opcode == 9:
                _ws_send_frame(sock, 10, payload)
                continue
            if opcode == 2:
                audio_chunks.append(payload)
            elif opcode == 1:
                msg = json.loads(payload.decode("utf-8", "replace"))
                ev = (msg.get("header") or {}).get("event")
                if ev == "task-started":
                    _ws_send_frame(
                        sock,
                        1,
                        json.dumps(
                            {
                                "header": {"action": "continue-task", "task_id": task_id, "streaming": "duplex"},
                                "payload": {"input": {"text": text}},
                            },
                            ensure_ascii=False,
                        ).encode("utf-8"),
                    )
                    _ws_send_frame(
                        sock,
                        1,
                        json.dumps(
                            {
                                "header": {"action": "finish-task", "task_id": task_id, "streaming": "duplex"},
                                "payload": {"input": {}},
                            },
                            ensure_ascii=False,
                        ).encode("utf-8"),
                    )
                elif ev == "task-finished":
                    break
                elif ev == "task-failed":
                    raise RuntimeError((msg.get("header") or {}).get("error_message") or "Qwen TTS failed")

        out = b"".join(audio_chunks)
        if not out:
            raise RuntimeError("Empty audio returned from upstream TTS")
        return out
    finally:
        try:
            sock.close()
        except Exception:
            pass


class RelayHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _authorized(self) -> bool:
        if not RELAY_TOKEN:
            return True
        got = (self.headers.get("X-EduPi-Relay-Token") or "").strip()
        return hmac.compare_digest(got, RELAY_TOKEN)

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] == "/health":
            self._send_json(200, {"ok": True, "service": "edupi-cn-voice-relay"})
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if not self._authorized():
            self._send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        path = self.path.split("?", 1)[0]
        try:
            n = int(self.headers.get("Content-Length") or "0")
            body = json.loads(self.rfile.read(min(n, 8 * 1024 * 1024)).decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"Invalid JSON: {exc}"})
            return

        if path == "/v1/tts":
            try:
                text = str(body.get("text") or "").strip()[:2000]
                if not text:
                    self._send_json(400, {"ok": False, "error": "Missing text"})
                    return
                mp3 = synthesize_qwen_tts_mp3(
                    text=text,
                    voice=str(body.get("voice") or "longanqian").strip(),
                    model=str(body.get("model") or "qwen-audio-3.0-tts-plus").strip(),
                    rate=float(body.get("rate") or 1.04),
                    ws_url=str(body.get("ws_url") or DEFAULT_TTS_WS).strip(),
                    api_key=str(body.get("api_key") or DEFAULT_API_KEY).strip(),
                )
                self.send_response(200)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Content-Length", str(len(mp3)))
                self.end_headers()
                self.wfile.write(mp3)
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        if path == "/v1/asr":
            try:
                upstream_url = str(body.get("upstream_url") or "").strip()
                api_key = str(body.get("api_key") or DEFAULT_API_KEY).strip()
                payload = body.get("payload")
                if not upstream_url or not _is_allowed_host(upstream_url):
                    self._send_json(400, {"ok": False, "error": "Invalid or disallowed upstream_url"})
                    return
                req = urllib.request.Request(
                    upstream_url,
                    data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=22.0) as resp:
                    raw = resp.read()
                    self.send_response(resp.status)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(raw)))
                    self.end_headers()
                    self.wfile.write(raw)
            except urllib.error.HTTPError as he:
                self._send_json(he.code, {"ok": False, "error": he.read().decode("utf-8", "replace")[:400]})
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": f"Unknown path: {path}"})


if __name__ == "__main__":
    srv = ThreadingHTTPServer((HOST, PORT), RelayHandler)
    print(f"[edupi-cn-voice-relay] listening on http://{HOST}:{PORT}", flush=True)
    srv.serve_forever()
