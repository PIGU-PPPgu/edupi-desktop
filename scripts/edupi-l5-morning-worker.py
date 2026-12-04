#!/usr/bin/env python3
"""
EduPi L5 Morning Ready Desk & Unattended Pre-Work Production Cron Worker (M72).
Triggered by WorkClaw systemd timer (`edupi-l5-morning.timer`) every 15 minutes.

Schedule behavior (Beijing Time, UTC+8):
  - 06:00–06:45 CST: Unattended pre-production of today's real downloadable files
                     (true XeLaTeX PDF / native Word OMML / Excel) before the teacher arrives.
  - 07:15–08:30 CST: Deliver ONE crisp, zero-fluff Morning Briefing Push once ready files
                     or today's hard deadlines exist (idempotent via brief.pushed_at).
  - 08:30–21:00 CST: Daytime incremental check — if DingTalk or Desktop Folder synced a new
                     urgent deadline signal, silently pre-produce its real file so it's ready.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.request


def _load_env_file(path: str) -> dict[str, str]:
    out: dict[str, str] = {}
    if not os.path.exists(path):
        return out
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def _read_docker_edge_env() -> tuple[dict[str, str], str]:
    """Read service credentials & Kong port from local Supabase containers (matches headless-pi)."""
    env: dict[str, str] = {}
    kong_port = "55321"
    try:
        out = subprocess.check_output(
            ["docker", "port", "supabase_kong_edupi-desktop", "8000/tcp"],
            text=True,
            timeout=5,
        ).strip()
        if out:
            kong_port = out.splitlines()[0].rsplit(":", 1)[-1]
    except Exception:
        pass
    try:
        raw_env = subprocess.check_output(
            [
                "docker",
                "inspect",
                "--format",
                "{{range .Config.Env}}{{println .}}{{end}}",
                "supabase_edge_runtime_edupi-desktop",
            ],
            text=True,
            timeout=5,
        )
        for line in raw_env.splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    except Exception:
        pass
    return env, f"http://127.0.0.1:{kong_port}"


def main() -> int:
    env: dict[str, str] = {}
    for p in ("/srv/edupi-supabase/.env", "/etc/edupi-doc-studio.env"):
        env.update(_load_env_file(p))
    docker_env, detected_kong = _read_docker_edge_env()
    for k, v in docker_env.items():
        env.setdefault(k, v)
    svc_key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or env.get("SUPABASE_SERVICE_ROLE_KEY")
        or env.get("SERVICE_ROLE_KEY")
        or ""
    )
    anon_key = (
        os.environ.get("SUPABASE_ANON_KEY")
        or env.get("SUPABASE_ANON_KEY")
        or env.get("ANON_KEY")
        or svc_key
    )
    kong_url = (os.environ.get("EDUPI_SUPABASE_INTERNAL_URL") or detected_kong).rstrip("/")
    if not svc_key:
        print("[l5-worker] ERROR: missing SUPABASE_SERVICE_ROLE_KEY", file=sys.stderr)
        return 1

    force_mode = "--force" in sys.argv
    send_push = "--push" in sys.argv
    payload = {
        "action": "l5_cron_tick",
        "force": force_mode,
        "force_push": send_push,
    }
    req = urllib.request.Request(
        f"{kong_url}/functions/v1/edupi-mobile-chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "apikey": anon_key,
            "Authorization": f"Bearer {svc_key}",
            "X-EduPi-Service-Key": svc_key,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=240) as resp:
            body = resp.read().decode("utf-8", errors="ignore")
            print(f"[l5-worker] HTTP {resp.status}: {body[:600]}")
            return 0
    except urllib.error.HTTPError as herr:
        err_body = herr.read().decode("utf-8", errors="ignore")[:400]
        print(f"[l5-worker] HTTP {herr.code}: {err_body}", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"[l5-worker] ERROR: {exc}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    raise SystemExit(main())
