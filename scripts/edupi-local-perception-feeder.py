#!/usr/bin/env python3
"""Local Mac Multi-Source Perception Feeder for EduPi L4 (M73).

Scans watched desktop folders for recently modified teaching files (.docx/.pdf/.xlsx/.pptx/.md)
and optionally reads recent DingTalk todo/calendar items via `dws` CLI when authenticated,
then pushes deduplicated actionable signals into WorkClaw `edupi.l5_signal_inbox` and stamps
`last_desktop_sync_at` / `last_dingtalk_sync_at` so continuous perception stays alive.

Privacy: NEVER prints real student names or raw secrets.

Usage:
  python3 scripts/edupi-local-perception-feeder.py [--dirs ~/Desktop ~/Documents] [--days 7] [--dry-run] [--with-dingtalk]
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"
ALLOWED_EXTS = {".docx", ".pdf", ".xlsx", ".pptx", ".md", ".txt"}
IGNORE_PATTERNS = re.compile(r"(^\.|^~\$|screenshot|截屏|屏幕快照|tmp|temp|cache|node_modules)", re.I)
ACTION_HINTS = [
    ("试卷", "exam_review", 78),
    ("小测", "class_prep", 80),
    ("小练", "class_prep", 80),
    ("学案", "class_prep", 75),
    ("教案", "class_prep", 75),
    ("作业", "class_prep", 76),
    ("通知", "submit_file", 82),
    ("家长会", "followup", 82),
    ("汇总", "submit_file", 74),
    ("成绩", "exam_review", 78),
    ("计划", "submit_file", 72),
    ("总结", "submit_file", 72),
]


def classify_file(name: str) -> tuple[str, int, str] | None:
    for kw, kind, prio in ACTION_HINTS:
        if kw in name:
            fmt = "xlsx" if name.lower().endswith(".xlsx") else ("pptx" if name.lower().endswith(".pptx") else "latex_pdf")
            return kind, prio, fmt
    return None


def scan_desktop_dirs(dirs: list[str], days: int) -> list[dict[str, Any]]:
    cutoff = time.time() - days * 86400
    signals: list[dict[str, Any]] = []
    for raw_dir in dirs:
        root = Path(raw_dir).expanduser()
        if not root.is_dir():
            continue
        for entry in sorted(root.iterdir(), key=lambda p: p.stat().st_mtime if p.exists() else 0, reverse=True):
            if not entry.is_file():
                continue
            if entry.suffix.lower() not in ALLOWED_EXTS:
                continue
            if IGNORE_PATTERNS.search(entry.name):
                continue
            try:
                st = entry.stat()
            except OSError:
                continue
            if st.st_mtime < cutoff or st.st_size == 0 or st.st_size > 50 * 1024 * 1024:
                continue
            cls = classify_file(entry.name)
            if not cls:
                continue
            action_kind, prio, fmt = cls
            mtime_str = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d")
            ref_hash = hashlib.sha1(f"{entry.name}:{int(st.st_mtime)}:{st.st_size}".encode()).hexdigest()[:14]
            signals.append({
                "source_kind": "desktop_folder",
                "source_ref": f"desk:{ref_hash}",
                "title": f"桌面新文件：{entry.stem[:60]}",
                "summary": f"{entry.suffix.lstrip('.').upper()} · {round(st.st_size / 1024, 1)} KB · 更新于 {mtime_str}",
                "due_date": mtime_str,
                "priority": prio,
                "action_kind": action_kind,
                "deliverable_format": fmt,
                "raw_context": {"ext": entry.suffix.lower(), "size_bytes": st.st_size, "mtime": mtime_str},
            })
            if len(signals) >= 12:
                break
    return signals


def scan_dingtalk_todos() -> tuple[bool, list[dict[str, Any]]]:
    dws = shutil.which("dws")
    if not dws:
        return False, []
    try:
        proc = subprocess.run(
            [dws, "todo", "list", "--status", "uncompleted", "--json"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return False, []
        data = json.loads(proc.stdout)
        items = data if isinstance(data, list) else (data.get("items") or data.get("data") or [])
        out: list[dict[str, Any]] = []
        for it in items[:10]:
            if not isinstance(it, dict):
                continue
            tid = str(it.get("id") or it.get("taskId") or "").strip()
            subj = str(it.get("subject") or it.get("title") or "").strip()
            if not tid or not subj:
                continue
            due_raw = str(it.get("dueTime") or it.get("due_date") or "")[:10]
            out.append({
                "source_kind": "dingtalk",
                "source_ref": f"dws_todo:{tid[:40]}",
                "title": f"钉钉待办：{subj[:64]}",
                "summary": f"来源：钉钉未完成待办{f' · 截止 {due_raw}' if due_raw else ''}",
                "due_date": due_raw or None,
                "priority": 84,
                "action_kind": "submit_file",
                "deliverable_format": "latex_pdf",
                "raw_context": {"provider": "dingtalk_todo"},
            })
        return True, out
    except Exception:
        return False, []


def sql_s(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def sql_dollar_text(v: str) -> str:
    while True:
        tag = f"$s_{secrets.token_hex(5)}$"
        if tag not in v:
            return f"{tag}{v}{tag}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Push local desktop/DingTalk perception signals to EduPi cloud.")
    parser.add_argument("--dirs", nargs="+", default=["~/Desktop"])
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--with-dingtalk", action="store_true")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    desk_signals = scan_desktop_dirs(args.dirs, args.days)
    dt_ok, dt_signals = scan_dingtalk_todos() if args.with_dingtalk else (False, [])
    all_signals = desk_signals + dt_signals
    print(f"[PERCEPTION] desktop_signals={len(desk_signals)} dingtalk_checked={dt_ok} dingtalk_signals={len(dt_signals)}")

    if args.dry_run:
        print(f"DRY_RUN_OK total={len(all_signals)}")
        return 0

    stmts = ["BEGIN;"]
    for sig in all_signals:
        sid = "sig_" + hashlib.sha1(f"{args.workspace}:{sig['source_kind']}:{sig['source_ref']}".encode()).hexdigest()[:16]
        due_sql = sql_s(sig["due_date"]) if sig.get("due_date") else "NULL"
        raw_j = json.dumps(sig.get("raw_context") or {}, ensure_ascii=False)
        stmts.append(
            f"""
INSERT INTO edupi.l5_signal_inbox (
  signal_id, workspace_id, source_kind, source_ref, title, summary, due_date,
  priority, action_kind, deliverable_format, raw_context_json, status, updated_at
) VALUES (
  {sql_s(sid)}, {sql_s(args.workspace)}::uuid, {sql_s(sig['source_kind'])}, {sql_s(sig['source_ref'])},
  {sql_dollar_text(sig['title'])}, {sql_dollar_text(sig['summary'])}, {due_sql},
  {int(sig['priority'])}, {sql_s(sig['action_kind'])}, {sql_s(sig['deliverable_format'])},
  {sql_dollar_text(raw_j)}::jsonb, 'pending', now()
)
ON CONFLICT (workspace_id, source_kind, source_ref) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  updated_at = now();
""".strip()
        )

    dt_stamp = ", last_dingtalk_sync_at = now()" if dt_ok else ""
    stmts.append(
        f"""
INSERT INTO edupi.l5_desk_settings (workspace_id, last_desktop_sync_at{', last_dingtalk_sync_at' if dt_ok else ''}, updated_at)
VALUES ({sql_s(args.workspace)}::uuid, now(){', now()' if dt_ok else ''}, now())
ON CONFLICT (workspace_id) DO UPDATE SET
  last_desktop_sync_at = now(){dt_stamp},
  updated_at = now();
""".strip()
    )
    stmts.append("COMMIT;")
    stmts.append(
        f"SELECT count(*) || '|' || coalesce((SELECT last_desktop_sync_at::timestamp(0)::text FROM edupi.l5_desk_settings WHERE workspace_id={sql_s(args.workspace)}::uuid), 'never') "
        f"FROM edupi.l5_signal_inbox WHERE workspace_id={sql_s(args.workspace)}::uuid;"
    )

    proc = subprocess.run(
        [
            "ssh", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=10", args.ssh,
            "docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At",
        ],
        input="\n".join(stmts) + "\n",
        text=True,
        capture_output=True,
        check=True,
    )
    print(f"PERCEPTION_FEED_OK | inbox_total|last_desktop={proc.stdout.strip().splitlines()[-1]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
