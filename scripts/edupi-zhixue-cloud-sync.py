#!/usr/bin/env python3
"""M84-A: Pull refreshed Zhixue cloud session to local disk (chmod 600, zero secret printing).

When a teacher scans the Zhixue QR code once on iPhone (`/zhixue`), WorkClaw stores the
refreshed session encrypted (AES-256-GCM) in `edupi.workspace_connectors`. This helper lets
the teacher's Mac pull that fresher cloud session locally without scanning a second time.

Security guarantees:
- Never prints token, cookieHeader, encryption secret, or service role key to stdout/stderr.
- Writes session file atomically via temp file with mode 0600 (owner read/write only).
- Refuses to write through symlinks.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"
DEFAULT_TARGET = "~/.edupi/zhixue-cloud-session.json"

REMOTE_PULL_SCRIPT = r"""
import base64, hashlib, json, re, subprocess, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ws_id = sys.argv[1]
check_only = sys.argv[2] == "1"

def sh(cmd, stdin_text=None):
    return subprocess.run(cmd, input=stdin_text, capture_output=True, text=True, check=True).stdout

raw_env = json.loads(sh(["sudo", "docker", "inspect", "--format", "{{json .Config.Env}}", "supabase_edge_runtime_edupi-desktop"]))
env = {}
for item in raw_env:
    if isinstance(item, str):
        m = re.match(r"^([A-Z][A-Z0-9_]*)=(.*)$", item, re.S)
        if m:
            env[m.group(1)] = m.group(2)

explicit = env.get("EDUPI_KEY_ENCRYPTION_SECRET", "").strip()
srk = env.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
key_mat = explicit if explicit else f"{srk}::edupi-aes256gcm-v1"
aes_key = hashlib.sha256(key_mat.encode("utf-8")).digest()

def dec(val):
    if not isinstance(val, str):
        return ""
    s = val.strip()
    if not s.startswith("enc:v1:"):
        return s
    iv_b64, ct_b64 = s[len("enc:v1:"):].split(":", 1)
    return AESGCM(aes_key).decrypt(base64.b64decode(iv_b64), base64.b64decode(ct_b64), None).decode("utf-8").strip()

sql = (
    "SELECT json_build_object("
    "'last_status', last_status, "
    "'last_tested_at', last_tested_at, "
    "'updated_at', updated_at, "
    "'credentials_json', credentials_json"
    ")::text FROM edupi.workspace_connectors "
    f"WHERE workspace_id = '{ws_id}'::uuid AND connector_id = 'zhixue' LIMIT 1;"
)
raw_row = sh(["sudo", "docker", "exec", "-i", "supabase_db_edupi-desktop", "psql", "-U", "postgres", "-d", "postgres", "-At"], sql).strip()
if not raw_row:
    print(json.dumps({"ok": False, "status": "missing_cloud"}))
    sys.exit(0)

row = json.loads(raw_row)
creds = row.get("credentials_json") or {}
tok = dec(creds.get("token"))
ck = dec(creds.get("cookieHeader"))
meta = {
    "ok": True,
    "status": row.get("last_status") or "unknown",
    "last_tested_at": row.get("last_tested_at"),
    "updated_at": row.get("updated_at"),
    "has_token": bool(tok),
    "has_cookie": bool(ck),
    "className": creds.get("className") or "",
    "classId": creds.get("classId") or "",
    "schoolId": creds.get("schoolId") or "",
    "gradeCode": creds.get("gradeCode") or "",
    "subjectCode": creds.get("subjectCode") or "",
    "phaseCode": creds.get("phaseCode") or "",
}
if check_only:
    print(json.dumps(meta, ensure_ascii=False))
else:
    meta["token"] = tok
    meta["cookieHeader"] = ck
    print(json.dumps(meta, ensure_ascii=False))
"""


def write_secret_json_0600(target: Path, payload: dict) -> None:
    if target.is_symlink():
        raise RuntimeError("Refusing to write through symlink")
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".zhixue-sync-", suffix=".tmp", dir=str(target.parent))
    try:
        os.chmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
        os.replace(tmp_name, target)
        os.chmod(target, 0o600)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description="Pull refreshed Zhixue cloud session locally (chmod 600).")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--target", default=DEFAULT_TARGET)
    parser.add_argument("--check-only", action="store_true")
    args = parser.parse_args()

    proc = subprocess.run(
        [
            "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", args.ssh,
            "python3", "-B", "-", args.workspace, "1" if args.check_only else "0",
        ],
        input=REMOTE_PULL_SCRIPT,
        capture_output=True,
        text=True,
        timeout=25,
        check=True,
    )
    data = json.loads(proc.stdout.strip())
    if not data.get("ok"):
        print(json.dumps({"ok": False, "status": data.get("status", "missing_cloud")}))
        return 1

    safe_report = {
        "ok": True,
        "status": data.get("status"),
        "last_tested_at": data.get("last_tested_at"),
        "has_token": bool(data.get("has_token")),
        "has_cookie": bool(data.get("has_cookie")),
        "className": data.get("className", ""),
    }
    if args.check_only:
        safe_report["mode"] = "check_only"
        print(json.dumps(safe_report, ensure_ascii=False))
        return 0

    target = Path(args.target).expanduser()
    write_secret_json_0600(target, data)
    safe_report["mode"] = "synced"
    safe_report["target"] = str(target)
    print(json.dumps(safe_report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
