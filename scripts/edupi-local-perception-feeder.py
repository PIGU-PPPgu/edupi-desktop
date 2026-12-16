#!/usr/bin/env python3
"""Local Mac Multi-Source Perception Feeder for EduPi L4/L5 (M73 -> M75).

Scans:
  1. Watched desktop/document/download folders (bounded recursion up to depth 3)
     for recently modified teaching files (.docx/.pdf/.xlsx/.pptx/.md/.txt/.tex).
  2. DingTalk uncompleted & recent-overdue todos via `dws todo +get-my-tasks` / `+overdue`
     plus upcoming calendar events via `dws calendar event list` (when authenticated).
  3. Optional read-only Desktop Core L5 SQLite state (`~/.edupi/l5-engine/state/edupi-l5-engine.db`).

Pushes deduplicated, noise-filtered actionable signals into WorkClaw
`edupi.l5_signal_inbox`, optionally emits high-priority chains into
`edupi.l4_action_chains` (never overwriting resolved/dismissed chains), and
stamps `last_desktop_sync_at` / `last_dingtalk_sync_at` in `edupi.l5_desk_settings`.

Privacy: NEVER prints real student names, task titles, filenames, or raw tokens to logs.

Usage:
  python3 -B scripts/edupi-local-perception-feeder.py \\
    [--dirs ~/Desktop ~/Documents ~/Downloads] [--days 7] [--max-depth 3] \\
    [--with-dingtalk] [--with-desktop-l5] [--emit-l4-chains] [--dry-run]
"""

from __future__ import annotations

import argparse
import contextlib
import datetime
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import stat
import subprocess
try:
    import fcntl
except ImportError:  # pragma: no cover - non-POSIX fallback
    fcntl = None  # type: ignore[assignment]
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"
DEFAULT_PACKAGED_L5_DB = "~/Library/Application Support/com.abcwyc.pi-agent/l5-engine/edupi-l5-engine.db"
DEFAULT_PACKAGED_L5_ENDPOINT = "~/Library/Application Support/com.abcwyc.pi-agent/l5-engine/daemon-endpoint.json"
DEFAULT_LEGACY_L5_DB = "~/.edupi/l5-engine/state/edupi-l5-engine.db"
DEFAULT_LEGACY_L5_ENDPOINT = "~/.edupi/l5-engine/state/daemon-endpoint.json"
DEFAULT_L5_DB = DEFAULT_PACKAGED_L5_DB
CLOUD_ALLOWED_SOURCE_KINDS = {"dingtalk", "timetable", "zhixue", "desktop_folder", "manual_clip"}
MAX_JSON_READ_BYTES = 4 * 1024 * 1024
MAX_LOCAL_L5_BATCH = 50
CST_TZ = datetime.timezone(datetime.timedelta(hours=8))

ALLOWED_EXTS = {".docx", ".pdf", ".xlsx", ".pptx", ".md", ".txt", ".tex"}
PRUNE_DIRS = {
    ".git", ".svn", ".hg", "node_modules", ".Trash", "Library", "__pycache__",
    "build", "dist", ".next", ".next-desktop", "Pods", "DerivedData", "venv",
    ".venv", "target", ".cache", ".expo", "ios", "android",
}
IGNORE_PATTERNS = re.compile(
    r"(^\.|^~\$|screenshot|截屏|屏幕快照|tmp|temp|cache|node_modules|\.synctex|untitled)",
    re.I,
)
ACTION_HINTS = [
    ("试卷", "exam_review", 80),
    ("期中", "exam_review", 82),
    ("期末", "exam_review", 82),
    ("月考", "exam_review", 80),
    ("周测", "exam_review", 80),
    ("小测", "class_prep", 80),
    ("小练", "class_prep", 80),
    ("学案", "class_prep", 78),
    ("导学案", "class_prep", 78),
    ("教案", "class_prep", 78),
    ("教学设计", "class_prep", 78),
    ("作业", "class_prep", 76),
    ("练习", "class_prep", 75),
    ("通知", "submit_file", 82),
    ("家长会", "followup", 84),
    ("汇总", "submit_file", 74),
    ("成绩", "exam_review", 80),
    ("计划", "submit_file", 72),
    ("总结", "submit_file", 72),
]


def resolve_dws_binary() -> str | None:
    found = shutil.which("dws")
    if found:
        return found
    for cand in (
        os.path.expanduser("~/.local/bin/dws"),
        "/opt/homebrew/bin/dws",
        "/usr/local/bin/dws",
    ):
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def parse_epoch_or_iso_date(raw: Any) -> tuple[str | None, float | None]:
    """Parse Unix ms epoch, Unix s epoch, or ISO-8601 string into (YYYY-MM-DD in CST, epoch_sec)."""
    if raw is None or raw == "" or raw == 0:
        return None, None
    if isinstance(raw, (int, float)):
        val = float(raw)
        if val <= 0:
            return None, None
        sec = val / 1000.0 if val > 1e11 else val
        if sec < 946684800 or sec > 4102444800:  # 2000-01-01 .. 2100-01-01
            return None, None
        dt = datetime.datetime.fromtimestamp(sec, tz=CST_TZ)
        return dt.strftime("%Y-%m-%d"), sec
    if isinstance(raw, dict):
        return parse_epoch_or_iso_date(raw.get("dateTime") or raw.get("date") or raw.get("timestamp"))
    s = str(raw).strip()
    if not s:
        return None, None
    if s.isdigit():
        return parse_epoch_or_iso_date(int(s))
    m_date = re.match(r"^(\d{4}-\d{2}-\d{2})", s)
    if m_date:
        try:
            iso = s.replace("Z", "+00:00")
            dt = datetime.datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=CST_TZ)
            return dt.astimezone(CST_TZ).strftime("%Y-%m-%d"), dt.timestamp()
        except ValueError:
            ds = m_date.group(1)
            dt = datetime.datetime.strptime(ds, "%Y-%m-%d").replace(tzinfo=CST_TZ)
            return ds, dt.timestamp()
    return None, None


def map_dingtalk_priority(raw_prio: Any, is_overdue: bool = False) -> int:
    try:
        pv = int(raw_prio)
    except (TypeError, ValueError):
        pv = 20
    # DingTalk todo priorities: 10=low, 20=normal, 30=high, 40=urgent
    base = 92 if pv >= 40 else (86 if pv >= 30 else (78 if pv >= 20 else 70))
    return min(95, base + (6 if is_overdue else 0))


def classify_file(name: str) -> tuple[str, int, str] | None:
    for kw, kind, prio in ACTION_HINTS:
        if kw in name:
            nl = name.lower()
            fmt = "xlsx" if nl.endswith(".xlsx") else ("pptx" if nl.endswith(".pptx") else "latex_pdf")
            return kind, prio, fmt
    return None


def scan_desktop_dirs(
    dirs: list[str],
    days: int,
    max_depth: int = 3,
    max_items: int = 12,
) -> list[dict[str, Any]]:
    cutoff = time.time() - days * 86400
    candidates: list[tuple[float, Path, os.stat_result, tuple[str, int, str], str]] = []
    seen_real: set[str] = set()

    for raw_dir in dirs:
        root = Path(raw_dir).expanduser()
        if not root.is_dir():
            continue
        root_label = root.name or "桌面"
        root_str = str(root)
        root_depth = root_str.rstrip(os.sep).count(os.sep)

        for cur_dir, subdirs, filenames in os.walk(root_str, followlinks=False):
            cur_depth = cur_dir.rstrip(os.sep).count(os.sep) - root_depth
            if cur_depth >= max_depth:
                subdirs[:] = []
            else:
                subdirs[:] = [
                    d for d in subdirs
                    if not d.startswith(".") and d not in PRUNE_DIRS and not d.endswith((".app", ".framework", ".xcarchive", ".xcodeproj"))
                ]
            for fn in filenames:
                if IGNORE_PATTERNS.search(fn):
                    continue
                ext = os.path.splitext(fn)[1].lower()
                if ext not in ALLOWED_EXTS:
                    continue
                cls = classify_file(fn)
                if not cls:
                    continue
                fpath = Path(cur_dir) / fn
                try:
                    st = fpath.stat()
                except OSError:
                    continue
                if st.st_mtime < cutoff or st.st_size == 0 or st.st_size > 50 * 1024 * 1024:
                    continue
                rkey = f"{st.st_dev}:{st.st_ino}"
                if rkey in seen_real:
                    continue
                seen_real.add(rkey)
                candidates.append((st.st_mtime, fpath, st, cls, root_label))

    candidates.sort(key=lambda x: x[0], reverse=True)
    signals: list[dict[str, Any]] = []
    for mtime, entry, st, (action_kind, prio, fmt), root_label in candidates[:max_items]:
        mtime_str = datetime.datetime.fromtimestamp(mtime, tz=CST_TZ).strftime("%Y-%m-%d")
        rel_hint = root_label
        ref_hash = hashlib.sha1(f"{root_label}:{entry.name}".encode()).hexdigest()[:14]
        signals.append({
            "source_kind": "desktop_folder",
            "source_ref": f"desk:{ref_hash}",
            "title": f"本机新文件：{entry.stem[:58]}",
            "summary": f"{rel_hint} · {entry.suffix.lstrip('.').upper()} · {round(st.st_size / 1024, 1)} KB · 更新于 {mtime_str}",
            "due_date": mtime_str,
            "priority": prio,
            "action_kind": action_kind,
            "deliverable_format": fmt,
            "raw_context": {
                "ext": entry.suffix.lower(),
                "size_bytes": st.st_size,
                "mtime": mtime_str,
                "root": rel_hint,
            },
        })
    return signals


def _run_dws_json(dws_bin: str, args: list[str], timeout_sec: int = 20) -> dict[str, Any] | None:
    try:
        proc = subprocess.run(
            [dws_bin, *args, "--format", "json"],
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        parsed = json.loads(proc.stdout)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def parse_dingtalk_todo_payload(
    my_tasks_payload: dict[str, Any] | None,
    overdue_payload: dict[str, Any] | None,
    *,
    now_ts: float | None = None,
    overdue_window_days: int = 14,
    max_items: int = 10,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Pure parser for `dws todo +get-my-tasks` and `dws todo +overdue` JSON outputs."""
    now_s = now_ts if now_ts is not None else time.time()
    min_overdue_ts = now_s - overdue_window_days * 86400
    seen_ids: set[str] = set()
    out: list[dict[str, Any]] = []
    stats = {"active_uncompleted": 0, "overdue_total": 0, "overdue_recent": 0, "overdue_stale_skipped": 0}

    if isinstance(my_tasks_payload, dict):
        data = my_tasks_payload.get("data")
        todos = data.get("todos") if isinstance(data, dict) else (data if isinstance(data, list) else [])
        for it in (todos or []):
            if not isinstance(it, dict):
                continue
            tid = str(it.get("taskId") or it.get("id") or "").strip()
            subj = str(it.get("subject") or it.get("title") or "").strip()
            if not tid or not subj or tid in seen_ids:
                continue
            seen_ids.add(tid)
            due_str, _due_sec = parse_epoch_or_iso_date(it.get("dueTime") or it.get("planFinishDate"))
            stats["active_uncompleted"] += 1
            out.append({
                "source_kind": "dingtalk",
                "source_ref": f"dws_todo:{tid[:40]}",
                "title": f"钉钉待办：{subj[:62]}",
                "summary": f"来源：钉钉未完成待办{f' · 截止 {due_str}' if due_str else ''}",
                "due_date": due_str,
                "priority": map_dingtalk_priority(it.get("priority"), is_overdue=False),
                "action_kind": "submit_file",
                "deliverable_format": "latex_pdf",
                "raw_context": {"provider": "dingtalk_todo", "overdue": False},
            })

    if isinstance(overdue_payload, dict):
        data2 = overdue_payload.get("data")
        raw_ov = data2.get("overdue") if isinstance(data2, dict) else []
        ov_list = raw_ov if isinstance(raw_ov, list) else (raw_ov.get("tasks") if isinstance(raw_ov, dict) else [])
        # Sort newest-due first so recent overdue items take priority
        parsed_ov: list[tuple[float, dict[str, Any], str | None]] = []
        for it in (ov_list or []):
            if not isinstance(it, dict):
                continue
            stats["overdue_total"] += 1
            due_str, due_sec = parse_epoch_or_iso_date(it.get("dueTime") or it.get("planFinishDate"))
            if due_sec is not None and due_sec < min_overdue_ts:
                stats["overdue_stale_skipped"] += 1
                continue
            parsed_ov.append((due_sec or now_s, it, due_str))
        parsed_ov.sort(key=lambda x: x[0], reverse=True)
        for _ds, it, due_str in parsed_ov:
            tid = str(it.get("taskId") or it.get("id") or "").strip()
            subj = str(it.get("subject") or it.get("title") or "").strip()
            if not tid or not subj or tid in seen_ids:
                continue
            seen_ids.add(tid)
            stats["overdue_recent"] += 1
            out.append({
                "source_kind": "dingtalk",
                "source_ref": f"dws_todo:{tid[:40]}",
                "title": f"钉钉逾期：{subj[:62]}",
                "summary": f"来源：钉钉近 {overdue_window_days} 天逾期待办{f' · 原截止 {due_str}' if due_str else ''}",
                "due_date": due_str,
                "priority": map_dingtalk_priority(it.get("priority"), is_overdue=True),
                "action_kind": "followup",
                "deliverable_format": "latex_pdf",
                "raw_context": {"provider": "dingtalk_overdue", "overdue": True},
            })

    out.sort(key=lambda x: (int(x["priority"]), x.get("due_date") or ""), reverse=True)
    return out[:max_items], stats


def parse_dingtalk_calendar_payload(
    cal_payload: dict[str, Any] | None,
    *,
    max_items: int = 8,
) -> list[dict[str, Any]]:
    """Pure parser for `dws calendar event list --format json` output."""
    if not isinstance(cal_payload, dict):
        return []
    res = cal_payload.get("result") or cal_payload.get("data") or {}
    events = res.get("events") if isinstance(res, dict) else (res if isinstance(res, list) else [])
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for ev in (events or []):
        if not isinstance(ev, dict):
            continue
        status = str(ev.get("status") or "").lower()
        if status == "cancelled":
            continue
        eid = str(ev.get("id") or ev.get("eventId") or "").strip()
        summary = str(ev.get("summary") or ev.get("title") or "").strip()
        if not eid or not summary or eid in seen:
            continue
        seen.add(eid)
        due_str, _sec = parse_epoch_or_iso_date(ev.get("start") or ev.get("startTime"))
        out.append({
            "source_kind": "dingtalk",
            "source_ref": f"dws_cal:{eid[:40]}",
            "title": f"钉钉日程：{summary[:62]}",
            "summary": f"来源：未来 7 天钉钉日程{f' · {due_str}' if due_str else ''}",
            "due_date": due_str,
            "priority": 80,
            "action_kind": "followup",
            "deliverable_format": "latex_pdf",
            "raw_context": {"provider": "dingtalk_calendar"},
        })
        if len(out) >= max_items:
            break
    return out


def scan_dingtalk(
    overdue_window_days: int = 14,
    calendar_days_ahead: int = 7,
) -> tuple[bool, list[dict[str, Any]], dict[str, int]]:
    dws_bin = resolve_dws_binary()
    if not dws_bin:
        return False, [], {"dws_missing": 1}

    my_tasks = _run_dws_json(
        dws_bin,
        ["todo", "+get-my-tasks", "--status", "false", "--role-types", "executor,creator,participant", "--size", "20"],
    )
    overdue = _run_dws_json(dws_bin, ["todo", "+overdue"])

    now_dt = datetime.datetime.now(tz=CST_TZ)
    start_iso = now_dt.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
    end_iso = (now_dt + datetime.timedelta(days=calendar_days_ahead)).replace(
        hour=23, minute=59, second=59, microsecond=0
    ).isoformat()
    cal = _run_dws_json(
        dws_bin,
        ["calendar", "event", "list", "--start", start_iso, "--end", end_iso, "--limit", "50"],
    )

    dt_ok = (my_tasks is not None) or (overdue is not None) or (cal is not None)
    todo_sigs, todo_stats = parse_dingtalk_todo_payload(
        my_tasks, overdue, overdue_window_days=overdue_window_days, max_items=10
    )
    cal_sigs = parse_dingtalk_calendar_payload(cal, max_items=8)
    todo_stats["calendar_upcoming"] = len(cal_sigs)
    return dt_ok, todo_sigs + cal_sigs, todo_stats


def resolve_l5_db_path(explicit: str | None = None) -> Path | None:
    explicit_candidates: list[str] = []
    if explicit and explicit.strip():
        explicit_candidates.append(explicit.strip())
    env_state = os.environ.get("PI_DESKTOP_STATE_DIR", "").strip()
    if env_state:
        explicit_candidates.append(str(Path(env_state) / "l5-engine" / "edupi-l5-engine.db"))
    # Authoritative explicit selection: never silently fall back to another installed instance.
    candidates = explicit_candidates if explicit_candidates else [DEFAULT_PACKAGED_L5_DB, DEFAULT_LEGACY_L5_DB]
    seen: set[str] = set()
    for raw in candidates:
        p = Path(raw).expanduser()
        key = str(p)
        if key in seen:
            continue
        seen.add(key)
        if p.is_file() and not p.is_symlink():
            return p
    return None


def resolve_l5_endpoint_path(explicit: str | None = None) -> Path | None:
    explicit_candidates: list[str] = []
    if explicit and explicit.strip():
        explicit_candidates.append(explicit.strip())
    env_ep = os.environ.get("EDUPI_L5_ENDPOINT_FILE", "").strip()
    if env_ep:
        explicit_candidates.append(env_ep)
    env_state = os.environ.get("PI_DESKTOP_STATE_DIR", "").strip()
    if env_state:
        explicit_candidates.append(str(Path(env_state) / "l5-engine" / "daemon-endpoint.json"))
    # Authoritative explicit selection: never silently fall back to the normal app's live endpoint.
    candidates = explicit_candidates if explicit_candidates else [DEFAULT_PACKAGED_L5_ENDPOINT, DEFAULT_LEGACY_L5_ENDPOINT]
    seen: set[str] = set()
    for raw in candidates:
        p = Path(raw).expanduser()
        key = str(p)
        if key in seen:
            continue
        seen.add(key)
        if p.is_file() and not p.is_symlink():
            return p
    return None


def _read_json_nofollow(path: Path, max_bytes: int = MAX_JSON_READ_BYTES) -> Any | None:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(path), flags)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if st.st_size <= 0 or st.st_size > max_bytes:
            return None
        raw = os.read(fd, max_bytes + 1)
        if len(raw) > max_bytes:
            return None
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return None
    finally:
        os.close(fd)


def resolve_lark_binary() -> str | None:
    found = shutil.which("lark-cli")
    if found:
        return found
    for cand in (Path.home() / ".local/bin/lark-cli", Path("/opt/homebrew/bin/lark-cli"), Path("/usr/local/bin/lark-cli")):
        if cand.is_file() and os.access(str(cand), os.X_OK):
            return str(cand)
    return None


def _run_cli_json(binary: str, args: list[str], timeout_s: int = 18) -> Any | None:
    try:
        proc = subprocess.run(
            [binary, *args],
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        raw = (proc.stdout or "").strip()
        if not raw:
            return None
        start = raw.find("{")
        if start < 0:
            return None
        return json.loads(raw[start:])
    except Exception:
        return None


def parse_feishu_task_payload(payload: Any, max_items: int = 10) -> list[dict[str, Any]]:
    if not isinstance(payload, dict) or payload.get("ok") is False:
        return []
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    items = data.get("items") or data.get("tasks") or []
    if not isinstance(items, list):
        return []
    out: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        if item.get("completed_at") not in (None, "", "0", 0):
            continue
        tid = str(item.get("guid") or item.get("id") or item.get("task_id") or "").strip()
        title = str(item.get("summary") or item.get("title") or "").strip()
        if not tid or not title or len(title) < 2:
            continue
        due_raw = item.get("due", {}).get("timestamp") if isinstance(item.get("due"), dict) else item.get("due_time")
        due_str, _ = parse_epoch_or_iso_date(due_raw)
        action_kind, prio = "followup", 78
        for kw, ak, pr in ACTION_HINTS:
            if kw in title:
                action_kind, prio = ak, max(prio, pr)
                break
        out.append({
            "source_kind": "manual_clip",
            "source_ref": f"lark_task:{tid[:40]}",
            "title": f"飞书待办：{title[:64]}",
            "summary": f"来源：飞书任务{f' · 截止 {due_str}' if due_str else ''}",
            "due_date": due_str,
            "priority": prio,
            "action_kind": action_kind,
            "deliverable_format": "word_docx" if action_kind == "submit_file" else "latex_pdf",
            "raw_context": {"provider": "feishu", "kind": "feishu_task", "task_id": tid[:40]},
        })
        if len(out) >= max_items:
            break
    return out


def parse_feishu_calendar_payload(payload: Any, max_items: int = 8) -> list[dict[str, Any]]:
    if not isinstance(payload, dict) or payload.get("ok") is False:
        return []
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    items = data.get("items") or data.get("events") or []
    if not isinstance(items, list):
        return []
    out: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        eid = str(item.get("event_id") or item.get("id") or "").strip()
        title = str(item.get("summary") or item.get("title") or "").strip()
        if not eid or not title:
            continue
        st = item.get("start_time")
        st_val = st.get("timestamp") or st.get("date") if isinstance(st, dict) else st
        due_str, _ = parse_epoch_or_iso_date(st_val)
        out.append({
            "source_kind": "manual_clip",
            "source_ref": f"lark_cal:{eid[:40]}",
            "title": f"飞书日程：{title[:64]}",
            "summary": f"来源：飞书日历{f' · {due_str}' if due_str else ''}",
            "due_date": due_str,
            "priority": 76,
            "action_kind": "followup",
            "deliverable_format": "latex_pdf",
            "raw_context": {"provider": "feishu", "kind": "feishu_calendar", "event_id": eid[:40]},
        })
        if len(out) >= max_items:
            break
    return out


def parse_feishu_chat_messages(
    chat_id: str,
    chat_name: str,
    payload: Any,
    max_items: int = 4,
) -> list[dict[str, Any]]:
    if not isinstance(payload, dict) or payload.get("ok") is False:
        return []
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    items = data.get("items") or data.get("messages") or []
    if not isinstance(items, list):
        return []
    out: list[dict[str, Any]] = []
    for msg in items:
        if not isinstance(msg, dict):
            continue
        sender = msg.get("sender") if isinstance(msg.get("sender"), dict) else {}
        if sender.get("sender_type") == "app":
            continue
        mid = str(msg.get("message_id") or msg.get("id") or "").strip()
        if not mid:
            continue
        body_text = ""
        body = msg.get("body")
        if isinstance(body, dict) and isinstance(body.get("content"), str):
            raw_c = body["content"].strip()
            try:
                parsed = json.loads(raw_c)
                if isinstance(parsed, dict) and isinstance(parsed.get("text"), str):
                    body_text = parsed["text"].strip()
            except Exception:
                body_text = raw_c
        elif isinstance(msg.get("content"), str):
            body_text = msg["content"].strip()
        body_text = re.sub(r"@_user_\d+\s*", "", body_text).strip()
        if len(body_text) < 4:
            continue
        created_str, _ = parse_epoch_or_iso_date(msg.get("create_time"))
        m_due = re.search(r"\b(20\d{2})[-/](\d{2})[-/](\d{2})\b", body_text)
        due_str = f"{m_due.group(1)}-{m_due.group(2)}-{m_due.group(3)}" if m_due else None
        action_kind, prio = "followup", 74
        for kw, ak, pr in ACTION_HINTS:
            if kw in body_text:
                action_kind, prio = ak, max(prio, pr)
                break
        label = (chat_name or "飞书群")[:24]
        out.append({
            "source_kind": "manual_clip",
            "source_ref": f"lark_msg:{mid[:40]}",
            "title": f"飞书群消息（{label}）：{body_text[:44]}",
            "summary": body_text[:280],
            "due_date": due_str,
            "priority": prio,
            "action_kind": action_kind,
            "deliverable_format": "word_docx" if action_kind == "submit_file" else "latex_pdf",
            "raw_context": {"provider": "feishu", "kind": "feishu_im", "chat_id": chat_id[:40], "message_id": mid[:40], "created_date": created_str},
        })
        if len(out) >= max_items:
            break
    return out


def scan_feishu(days: int = 3, max_chats: int = 6) -> tuple[bool, list[dict[str, Any]], dict[str, Any]]:
    lark_bin = resolve_lark_binary()
    if not lark_bin:
        return False, [], {"lark_missing": 1}
    auth = _run_cli_json(lark_bin, ["auth", "status"], timeout_s=10)
    if not isinstance(auth, dict):
        return False, [], {"auth_probe_failed": 1}
    identities = auth.get("identities") if isinstance(auth.get("identities"), dict) else {}
    bot_ready = bool((identities.get("bot") or {}).get("available"))
    user_ready = bool((identities.get("user") or {}).get("available"))
    stats: dict[str, Any] = {"bot_ready": bot_ready, "user_ready": user_ready, "chats": 0, "messages": 0, "tasks": 0, "events": 0}
    if not bot_ready and not user_ready:
        return False, [], stats

    signals: list[dict[str, Any]] = []
    if bot_ready:
        chats_res = _run_cli_json(lark_bin, ["im", "+chat-list", "--as", "bot", "--format", "json"], timeout_s=15)
        if isinstance(chats_res, dict) and chats_res.get("ok") is not False:
            cdata = chats_res.get("data") if isinstance(chats_res.get("data"), dict) else chats_res
            chat_items = cdata.get("items") or cdata.get("chats") or []
            if isinstance(chat_items, list):
                stats["chats"] = len(chat_items)
                cutoff_ms = int((time.time() - max(1, days) * 86400) * 1000)
                for ch in chat_items[:max_chats]:
                    if not isinstance(ch, dict):
                        continue
                    cid = str(ch.get("chat_id") or "").strip()
                    cname = str(ch.get("name") or "").strip()
                    if not cid:
                        continue
                    msgs_res = _run_cli_json(
                        lark_bin,
                        ["im", "+chat-messages-list", "--as", "bot", "--chat-id", cid, "--start-time", str(cutoff_ms // 1000), "--order", "desc", "--page-size", "10", "--format", "json"],
                        timeout_s=15,
                    )
                    parsed = parse_feishu_chat_messages(cid, cname, msgs_res, max_items=4)
                    stats["messages"] += len(parsed)
                    signals.extend(parsed)
    if user_ready:
        tasks_res = _run_cli_json(lark_bin, ["task", "+get-my-tasks", "--format", "json"], timeout_s=15)
        task_sigs = parse_feishu_task_payload(tasks_res, max_items=10)
        stats["tasks"] = len(task_sigs)
        signals.extend(task_sigs)
        cal_res = _run_cli_json(lark_bin, ["calendar", "+agenda", "--format", "json"], timeout_s=15)
        cal_sigs = parse_feishu_calendar_payload(cal_res, max_items=8)
        stats["events"] = len(cal_sigs)
        signals.extend(cal_sigs)
    return True, signals, stats


def scan_zhixue_cache(data_root: str | None = None, max_items: int = 6) -> tuple[bool, list[dict[str, Any]], dict[str, Any]]:
    """Read-only offline Zhixue cache scanner (no QR login required, class-level aggregates only)."""
    root_str = (data_root or os.environ.get("EDUPI_PROJECT_ROOT") or "").strip()
    if not root_str:
        return False, [], {"root_unset": 1}
    root = Path(root_str).expanduser()
    if not root.is_dir():
        return False, [], {"root_missing": 1}

    out: list[dict[str, Any]] = []
    stats: dict[str, Any] = {
        "store_loaded": False,
        "insights_count": 0,
        "snapshot_loaded": False,
        "local_sync_status": None,
        "local_sync_at": None,
    }

    # M84-A: Check local zhixue_sync_state.json for expired session (weekly-deduplicated alert)
    sync_state_p = root / ".edupi" / "memory" / "zhixue_sync_state.json"
    sync_state = _read_json_nofollow(sync_state_p) if sync_state_p.is_file() else None
    if isinstance(sync_state, dict):
        st_val = str(sync_state.get("status") or "").strip().lower()
        st_at = str(sync_state.get("at") or "").strip()
        stats["local_sync_status"] = st_val or None
        stats["local_sync_at"] = st_at or None
        if st_val == "needs_login":
            now_cst = datetime.datetime.now(tz=CST_TZ)
            iso_year, iso_week, _ = now_cst.isocalendar()
            week_key = f"{iso_year}-W{iso_week:02d}"
            msg = str(sync_state.get("message") or "智学网登录态已过期，请扫码续期").strip()[:160]
            out.append({
                "source_kind": "zhixue",
                "source_ref": f"zx_auth_expired:{week_key}",
                "title": "智学网登录已过期，请扫码续期",
                "summary": f"{msg}（手机端一键扫码后即可恢复最新作业与学情同步；关闭后本周不再重复提醒）",
                "due_date": None,
                "priority": 88,
                "action_kind": "followup",
                "deliverable_format": "latex_pdf",
                "raw_context": {
                    "provider": "zhixue_sync_state",
                    "reauth_kind": "zhixue",
                    "action_route": "/zhixue",
                    "local_sync_status": "needs_login",
                    "local_sync_at": st_at,
                    "weekly_dedupe": week_key,
                },
            })

    store_p = root / ".edupi" / "memory" / "zhixue_store.json"
    store = _read_json_nofollow(store_p) if store_p.is_file() else None
    if isinstance(store, dict):
        stats["store_loaded"] = True
        built_at = str(store.get("built_at") or "")
        as_of, _ = parse_epoch_or_iso_date(built_at)
        src = store.get("source") if isinstance(store.get("source"), dict) else {}
        cls = store.get("class") if isinstance(store.get("class"), dict) else {}
        hwr = store.get("hw_review") if isinstance(store.get("hw_review"), dict) else {}
        cls_name = str(cls.get("name") or "当前班级")[:24]
        month = str(src.get("month") or "")[:16]
        parts: list[str] = [f"离线缓存（免扫码）· 月份 {month or '近期'}"]
        if isinstance(cls.get("avg_score"), (int, float)):
            parts.append(f"均分 {cls['avg_score']}")
        if isinstance(cls.get("submit_rate"), (int, float)):
            rate = cls["submit_rate"]
            prev = cls.get("submit_rate_prev")
            pct = f"{round(rate * 100, 1)}%" if rate <= 1 else f"{round(rate, 1)}%"
            delta = ""
            if isinstance(prev, (int, float)):
                diff = (rate - prev) * (100 if rate <= 1 and prev <= 1 else 1)
                delta = f"（较上月 {diff:+.1f}pp）"
            parts.append(f"提交率 {pct}{delta}")
        if isinstance(cls.get("fail_count"), int):
            parts.append(f"不及格 {cls['fail_count']} 人")
        if isinstance(hwr.get("gap_count"), int) and hwr["gap_count"] > 0:
            parts.append(f"共性薄弱题 {hwr['gap_count']} 项")
        ref_key = hashlib.sha256(f"{month}:{built_at}:{cls_name}".encode()).hexdigest()[:16]
        out.append({
            "source_kind": "zhixue",
            "source_ref": f"zx_store:{ref_key}",
            "title": f"智学网学情缓存：{cls_name}（{month or '最近同步'}）",
            "summary": " · ".join(parts)[:300],
            "due_date": None,
            "priority": 77,
            "action_kind": "exam_review",
            "deliverable_format": "latex_pdf",
            "raw_context": {"provider": "zhixue_cache", "kind": "zhixue_store", "month": month, "built_at": built_at, "as_of_date": as_of, "offline_cache": True},
        })

    ins_p = root / ".edupi" / "memory" / "zhixue_insights.json"
    ins = _read_json_nofollow(ins_p) if ins_p.is_file() else None
    if isinstance(ins, dict) and isinstance(ins.get("insights"), list):
        items = ins["insights"]
        stats["insights_count"] = len(items)
        if items and len(out) < max_items:
            built_at = str(ins.get("built_at") or "")
            as_of, _ = parse_epoch_or_iso_date(built_at)
            month = str(ins.get("month") or "")[:16]
            ref_key = hashlib.sha256(f"ins:{month}:{built_at}:{len(items)}".encode()).hexdigest()[:16]
            out.append({
                "source_kind": "zhixue",
                "source_ref": f"zx_insights:{ref_key}",
                "title": f"智学网缓存洞察：{len(items)} 条学情观察（{month or '最近同步'}）",
                "summary": f"来源：本地 zhixue_insights.json（免扫码离线聚合，不含明细姓名）· 共 {len(items)} 条待 L5 巡航结合教情处理",
                "due_date": None,
                "priority": 75,
                "action_kind": "exam_review",
                "deliverable_format": "latex_pdf",
                "raw_context": {"provider": "zhixue_cache", "kind": "zhixue_insights", "count": len(items), "month": month, "built_at": built_at, "as_of_date": as_of, "offline_cache": True},
            })

    snap_p = root / ".edupi" / "zhixue" / "sync-snapshot.json"
    snap = _read_json_nofollow(snap_p) if snap_p.is_file() else None
    if isinstance(snap, dict) and len(out) < max_items:
        stats["snapshot_loaded"] = True
        snap_cfg = snap.get("config") if isinstance(snap.get("config"), dict) else {}
        synced_at = str(snap.get("synced_at") or snap.get("syncedAt") or "")
        as_of, _ = parse_epoch_or_iso_date(synced_at)
        cls_name = str(snap_cfg.get("className") or snap_cfg.get("class_name") or snap.get("className") or snap.get("class_name") or "")[:24]
        reports = snap.get("reports") if isinstance(snap.get("reports"), list) else []
        students = snap.get("students") if isinstance(snap.get("students"), list) else []
        ref_key = hashlib.sha256(f"snap:{cls_name}:{synced_at}:{len(reports)}:{len(students)}".encode()).hexdigest()[:16]
        cls_prefix = f"{cls_name} · " if cls_name else ""
        out.append({
            "source_kind": "zhixue",
            "source_ref": f"zx_snap:{ref_key}",
            "title": f"智学网作业快照：{cls_prefix}{len(reports)} 份报告 / {len(students)} 人",
            "summary": f"来源：本地 sync-snapshot.json · 同步时间 {as_of or '未知'}",
            "due_date": None,
            "priority": 78,
            "action_kind": "class_prep",
            "deliverable_format": "latex_pdf",
            "raw_context": {"provider": "zhixue_cache", "kind": "sync_snapshot", "class_name": cls_name or None, "reports": len(reports), "students": len(students), "synced_at": synced_at, "as_of_date": as_of, "offline_cache": True},
        })

    return (
        stats["store_loaded"]
        or stats["insights_count"] > 0
        or stats["snapshot_loaded"]
        or bool(stats.get("local_sync_status"))
    ), out[:max_items], stats


def _parse_iso_ts(raw: Any) -> float | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    s = raw.strip().replace("Z", "+00:00")
    try:
        return datetime.datetime.fromisoformat(s).timestamp()
    except Exception:
        return None


def should_pull_cloud_zhixue_session(
    local_status: str | None,
    local_at: str | None,
    cloud_meta: dict[str, Any] | None,
) -> tuple[bool, str]:
    """Pure decision guard: pull cloud Zhixue session only when local needs login and cloud is fresher & healthy."""
    if str(local_status or "").strip().lower() != "needs_login":
        return False, "local_not_needs_login"
    if not isinstance(cloud_meta, dict) or not cloud_meta.get("ok"):
        return False, "cloud_unavailable"
    if str(cloud_meta.get("status") or "").strip().lower() != "ok":
        return False, "cloud_not_ok"
    if not cloud_meta.get("has_token"):
        return False, "cloud_missing_token"
    cloud_ts = _parse_iso_ts(cloud_meta.get("last_tested_at")) or _parse_iso_ts(cloud_meta.get("updated_at"))
    if cloud_ts is None:
        return False, "cloud_missing_timestamp"
    local_ts = _parse_iso_ts(local_at)
    if local_ts is not None and cloud_ts <= local_ts:
        return False, "cloud_not_newer"
    return True, "cloud_newer"


def maybe_auto_heal_zhixue_from_cloud(
    zx_stats: dict[str, Any],
    workspace_id: str,
    ssh_host: str,
    timeout_sec: int = 45,
) -> dict[str, Any]:
    """When local Zhixue sync state is needs_login, safely pull a fresher cloud session (0600, zero secrets logged)."""
    local_status = zx_stats.get("local_sync_status") if isinstance(zx_stats, dict) else None
    local_at = zx_stats.get("local_sync_at") if isinstance(zx_stats, dict) else None
    if str(local_status or "").strip().lower() != "needs_login":
        return {"attempted": False, "healed": False, "reason": "local_not_needs_login"}
    sync_script = Path(__file__).resolve().parent / "edupi-zhixue-cloud-sync.py"
    if not sync_script.is_file():
        return {"attempted": False, "healed": False, "reason": "sync_script_missing"}
    try:
        chk = subprocess.run(
            [sys.executable, "-B", str(sync_script), "--workspace", workspace_id, "--ssh", ssh_host, "--check-only"],
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
        if chk.returncode != 0 or not chk.stdout.strip():
            return {"attempted": True, "healed": False, "reason": "cloud_check_failed"}
        cloud_meta = json.loads(chk.stdout.strip().splitlines()[-1])
        should_pull, reason = should_pull_cloud_zhixue_session(local_status, local_at, cloud_meta)
        if not should_pull:
            return {"attempted": True, "healed": False, "reason": reason}
        pull = subprocess.run(
            [sys.executable, "-B", str(sync_script), "--workspace", workspace_id, "--ssh", ssh_host],
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
        if pull.returncode != 0:
            return {"attempted": True, "healed": False, "reason": "cloud_pull_failed"}
        return {"attempted": True, "healed": True, "reason": "pulled_0600"}
    except subprocess.TimeoutExpired:
        return {"attempted": True, "healed": False, "reason": "ssh_timeout"}
    except Exception as exc:
        return {"attempted": True, "healed": False, "reason": f"exception:{type(exc).__name__}"}


def signal_to_local_l5_event(sig: dict[str, Any]) -> dict[str, Any] | None:
    title = str(sig.get("title") or "").strip()
    summary = str(sig.get("summary") or "").strip()
    content = f"{title}\n{summary}".strip() if summary and summary != title else (title or summary)
    if not content:
        return None
    raw_ctx = sig.get("raw_context") if isinstance(sig.get("raw_context"), dict) else {}
    provider = str(raw_ctx.get("provider") or sig.get("source_kind") or "desktop")
    sk = str(sig.get("source_kind") or "")
    ref = str(sig.get("source_ref") or hashlib.sha256(content.encode()).hexdigest()[:16])
    ev_hash = hashlib.sha256(f"{provider}:{ref}".encode()).hexdigest()[:24]
    if sk == "zhixue" or provider == "zhixue_cache":
        source = "zhixue_score_alert"
        sender = "feeder:zhixue-cache"
    elif provider == "feishu":
        source = "im_message"
        sender = "feeder:feishu"
    elif sk == "dingtalk":
        source = "im_message" if raw_ctx.get("kind") == "dingtalk_im" else "academic_portal_notice"
        sender = "feeder:dingtalk-dws"
    else:
        source = "academic_portal_notice"
        sender = f"feeder:{provider[:32]}"
    event: dict[str, Any] = {
        "eventId": f"feeder-{ev_hash}",
        "source": source,
        "sender": sender[:120],
        "channel": "admin_group",
        "title": title[:240] if title else content[:80],
        "content": content[:2000],
    }
    due = sig.get("due_date")
    if isinstance(due, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", due):
        event["dueDate"] = due
    return event


def _is_loopback_url(raw_url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(raw_url)
        return parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost", "::1") and bool(parsed.port)
    except Exception:
        return False


OFFLINE_QUEUE_FILENAME = "perception-offline-queue.jsonl"
OFFLINE_SPOOL_DIRNAME = "perception-offline-spool"
MAX_OFFLINE_QUEUE_EVENTS = 200
MAX_SPOOL_FILES_PER_PASS = 64
MAX_SPOOL_FILE_BYTES = 1_200_000


def resolve_l5_state_dir(explicit_endpoint: str | None = None) -> Path | None:
    if explicit_endpoint and explicit_endpoint.strip():
        p = Path(explicit_endpoint.strip()).expanduser()
        return p.parent
    env_ep = os.environ.get("EDUPI_L5_ENDPOINT_FILE", "").strip()
    if env_ep:
        return Path(env_ep).expanduser().parent
    env_state = os.environ.get("PI_DESKTOP_STATE_DIR", "").strip()
    if env_state:
        return Path(env_state).expanduser() / "l5-engine"
    for candidate in (DEFAULT_PACKAGED_L5_ENDPOINT, DEFAULT_LEGACY_L5_ENDPOINT):
        parent = Path(candidate).expanduser().parent
        if parent.is_dir() and not parent.is_symlink():
            return parent
    return None


def _write_all_fd(fd: int, data: bytes) -> None:
    view = memoryview(data)
    while view:
        written = os.write(fd, view)
        if written <= 0:
            raise OSError("short_write")
        view = view[written:]


def _atomic_write_queue(
    state_dir: Path,
    queue_path: Path,
    prefix_payload: bytes,
    tail_source: tuple[Path, int] | None = None,
) -> None:
    if state_dir.is_symlink() or not state_dir.is_dir() or queue_path.is_symlink():
        raise OSError("unsafe_queue_target")
    tmp_path = state_dir / f".{OFFLINE_QUEUE_FILENAME}.tmp.{os.getpid()}.{secrets.token_hex(6)}"
    wflags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    wfd = os.open(str(tmp_path), wflags, 0o600)
    try:
        try:
            if prefix_payload:
                _write_all_fd(wfd, prefix_payload)
            if tail_source is not None:
                src_path, offset = tail_source
                rflags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
                rfd = os.open(str(src_path), rflags)
                try:
                    os.lseek(rfd, offset, os.SEEK_SET)
                    while True:
                        chunk = os.read(rfd, 512 * 1024)
                        if not chunk:
                            break
                        _write_all_fd(wfd, chunk)
                finally:
                    os.close(rfd)
        finally:
            os.close(wfd)
        os.replace(str(tmp_path), str(queue_path))
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def _event_id_key(ev: dict[str, Any]) -> str:
    return str(ev.get("eventId") or "").strip() or hashlib.sha256(
        json.dumps(ev, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()[:16]


@contextlib.contextmanager
def _offline_queue_lock(state_dir: Path):
    """Serialize read/modify/write on perception-offline-queue.jsonl across feeder processes."""
    if fcntl is None or state_dir.is_symlink() or not state_dir.is_dir():
        yield
        return
    lock_path = state_dir / f".{OFFLINE_QUEUE_FILENAME}.lock"
    if lock_path.is_symlink():
        raise OSError("unsafe_queue_lock")
    lflags = os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0)
    lfd = os.open(str(lock_path), lflags, 0o600)
    try:
        lst = os.fstat(lfd)
        if not stat.S_ISREG(lst.st_mode):
            raise OSError("unsafe_queue_lock")
        fcntl.flock(lfd, fcntl.LOCK_EX)
        try:
            yield
        finally:
            try:
                fcntl.flock(lfd, fcntl.LOCK_UN)
            except OSError:
                pass
    finally:
        os.close(lfd)


def _read_bounded_prefix_and_tail(
    queue_path: Path,
    max_events: int = MAX_OFFLINE_QUEUE_EVENTS,
    max_batch_bytes: int = 1_200_000,
) -> tuple[list[dict[str, Any]], int, int, tuple[int, int, int] | None]:
    """Read a bounded FIFO prefix of offline queue events without loading huge queues into RAM."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(str(queue_path), flags)
    try:
        st = os.fstat(fd)
        file_size = st.st_size
        stat_sig = (st.st_ino, st.st_size, st.st_mtime_ns)
        read_limit = min(file_size, 2 * 1024 * 1024)
        chunks: list[bytes] = []
        total = 0
        while total < read_limit:
            chunk = os.read(fd, min(512 * 1024, read_limit - total))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
        prefix_bytes = b"".join(chunks)
    finally:
        os.close(fd)

    reached_eof = len(prefix_bytes) == file_size
    items: list[dict[str, Any]] = []
    pos = 0
    consume_end = 0
    batch_bytes = 0
    n = len(prefix_bytes)
    while pos < n and len(items) < max_events:
        nl = prefix_bytes.find(b"\n", pos)
        if nl == -1 and not reached_eof:
            break
        line_end = n if nl == -1 else nl
        raw_line = prefix_bytes[pos:line_end]
        est_bytes = len(raw_line) + 160
        if items and batch_bytes + est_bytes > max_batch_bytes:
            break
        line_str = raw_line.decode("utf-8", errors="replace").strip()
        if line_str:
            try:
                obj = json.loads(line_str)
                if isinstance(obj, dict) and obj.get("content"):
                    items.append(obj)
                    batch_bytes += est_bytes
            except Exception:
                pass
        pos = n if nl == -1 else nl + 1
        consume_end = pos

    return items, consume_end, file_size, stat_sig


def _buffer_events_offline(state_dir: Path | None, events: list[dict[str, Any]], reason: str) -> dict[str, Any]:
    if not events or state_dir is None:
        return {"ok": False, "skipped": True, "reason": reason, "accepted": 0, "deduplicated": 0, "queuedOffline": 0}
    try:
        if state_dir.is_symlink() or not state_dir.is_dir():
            return {"ok": False, "skipped": True, "reason": f"{reason}_unsafe_dir", "accepted": 0, "deduplicated": 0, "queuedOffline": 0}
        queue_path = state_dir / OFFLINE_QUEUE_FILENAME
        with _offline_queue_lock(state_dir):
            if queue_path.is_symlink():
                return {"ok": False, "skipped": True, "reason": f"{reason}_unsafe_queue", "accepted": 0, "deduplicated": 0, "queuedOffline": 0}
            existing: dict[str, dict[str, Any]] = {}
            consume_end = 0
            file_size = 0
            if queue_path.is_file():
                prev_items, consume_end, file_size, _ = _read_bounded_prefix_and_tail(queue_path)
                for obj in prev_items:
                    existing[_event_id_key(obj)] = obj
            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
            added = 0
            deduped = 0
            new_recs: list[dict[str, Any]] = []
            for ev in events:
                eid = _event_id_key(ev)
                if eid in existing:
                    deduped += 1
                else:
                    rec = dict(ev)
                    rec.setdefault("eventId", eid)
                    rec.setdefault("receivedAt", now_iso)
                    existing[eid] = rec
                    new_recs.append(rec)
                    added += 1
            if consume_end < file_size and queue_path.is_file():
                # Preserve existing oversized queue untouched and append new events safely
                if new_recs:
                    append_bytes = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in new_recs).encode("utf-8")
                    aflags = os.O_WRONLY | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0)
                    afd = os.open(str(queue_path), aflags, 0o600)
                    try:
                        _write_all_fd(afd, append_bytes)
                    finally:
                        os.close(afd)
                queue_size = len(existing)
            else:
                merged = list(existing.values())
                payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in merged).encode("utf-8")
                _atomic_write_queue(state_dir, queue_path, payload)
                queue_size = len(merged)
        return {
            "ok": True,
            "skipped": False,
            "bufferedOffline": True,
            "reason": f"buffered_offline:{reason}",
            "accepted": 0,
            "deduplicated": deduped,
            "queuedOffline": added,
            "queueSize": queue_size,
        }
    except Exception as exc:
        return {
            "ok": False,
            "skipped": True,
            "reason": f"{reason}_buffer_err:{type(exc).__name__}",
            "accepted": 0,
            "deduplicated": 0,
            "queuedOffline": 0,
        }


def _fold_offline_spool_into_queue(state_dir: Path, queue_path: Path) -> None:
    """Fold immutable Desktop spool files into perception-offline-queue.jsonl under _offline_queue_lock."""
    spool_dir = state_dir / OFFLINE_SPOOL_DIRNAME
    if spool_dir.is_symlink() or not spool_dir.is_dir() or queue_path.is_symlink():
        return
    cur_items: list[dict[str, Any]] = []
    if queue_path.is_file():
        cur_items, consume_end, file_size, _ = _read_bounded_prefix_and_tail(queue_path)
        if consume_end < file_size or len(cur_items) >= MAX_OFFLINE_QUEUE_EVENTS:
            # Existing queue already holds a full bounded batch; drain it first before folding more spool files.
            return
    remaining_slots = max(0, MAX_OFFLINE_QUEUE_EVENTS - len(cur_items))
    try:
        candidates = sorted(
            (p for p in spool_dir.iterdir() if p.name.endswith(".jsonl") and not p.name.startswith(".")),
            key=lambda p: p.name,
        )
    except OSError:
        return

    folded_files: list[Path] = []
    new_items: list[dict[str, Any]] = []
    total_bytes = 0
    for sp in candidates:
        if len(folded_files) >= MAX_SPOOL_FILES_PER_PASS:
            break
        if sp.is_symlink():
            continue
        try:
            rflags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            rfd = os.open(str(sp), rflags)
            try:
                st = os.fstat(rfd)
                if not stat.S_ISREG(st.st_mode):
                    continue
                if st.st_size > MAX_SPOOL_FILE_BYTES:
                    continue
                if folded_files and total_bytes + st.st_size > MAX_SPOOL_FILE_BYTES:
                    break
                chunks: list[bytes] = []
                while True:
                    chunk = os.read(rfd, 256 * 1024)
                    if not chunk:
                        break
                    chunks.append(chunk)
                raw = b"".join(chunks)
            finally:
                os.close(rfd)
        except OSError:
            continue

        file_items: list[dict[str, Any]] = []
        for raw_line in raw.splitlines():
            line_str = raw_line.decode("utf-8", errors="replace").strip()
            if not line_str:
                continue
            try:
                obj = json.loads(line_str)
                if isinstance(obj, dict) and obj.get("content"):
                    file_items.append(obj)
            except Exception:
                continue
        if folded_files and len(new_items) + len(file_items) > remaining_slots:
            break
        folded_files.append(sp)
        new_items.extend(file_items)
        total_bytes += len(raw)

    if not folded_files:
        return
    if new_items:
        merged_map: dict[str, dict[str, Any]] = {}
        for item in [*cur_items, *new_items]:
            merged_map[_event_id_key(item)] = item
        merged = list(merged_map.values())
        payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in merged).encode("utf-8")
        _atomic_write_queue(state_dir, queue_path, payload)
    for sp in folded_files:
        try:
            sp.unlink(missing_ok=True)
        except OSError:
            pass


def _read_offline_queue_events(
    state_dir: Path | None,
) -> tuple[list[dict[str, Any]], int, int, Path | None, tuple[int, int, int] | None]:
    if state_dir is None or state_dir.is_symlink() or not state_dir.is_dir():
        return [], 0, 0, None, None
    queue_path = state_dir / OFFLINE_QUEUE_FILENAME
    try:
        with _offline_queue_lock(state_dir):
            _fold_offline_spool_into_queue(state_dir, queue_path)
            if not queue_path.is_file() or queue_path.is_symlink():
                return [], 0, 0, None, None
            items, consume_end, file_size, stat_sig = _read_bounded_prefix_and_tail(queue_path)
            return items, consume_end, file_size, queue_path, stat_sig
    except Exception:
        return [], 0, 0, None, None


def push_signals_to_local_l5(
    signals: list[dict[str, Any]],
    endpoint_path: str | None = None,
    trigger_cruise: bool = True,
    timeout_s: float = 5.0,
) -> dict[str, Any]:
    events = [ev for ev in (signal_to_local_l5_event(s) for s in signals) if ev is not None]
    state_dir = resolve_l5_state_dir(endpoint_path)
    ep_file = resolve_l5_endpoint_path(endpoint_path)
    if not ep_file:
        if events:
            return _buffer_events_offline(state_dir, events, "endpoint_missing")
        return {"ok": False, "skipped": True, "reason": "endpoint_missing", "accepted": 0, "deduplicated": 0}
    ep = _read_json_nofollow(ep_file, max_bytes=16 * 1024)
    if not isinstance(ep, dict):
        if events:
            return _buffer_events_offline(ep_file.parent, events, "endpoint_invalid")
        return {"ok": False, "skipped": True, "reason": "endpoint_invalid", "accepted": 0, "deduplicated": 0}
    url = str(ep.get("url") or "").rstrip("/")
    pid = ep.get("pid")
    token = str(ep.get("token") or "")
    if not _is_loopback_url(url):
        return {"ok": False, "skipped": True, "reason": "non_loopback_url", "accepted": 0, "deduplicated": 0}
    if isinstance(pid, int) and pid > 0:
        try:
            os.kill(pid, 0)
        except OSError:
            if events:
                return _buffer_events_offline(ep_file.parent, events, "daemon_not_alive")
            return {"ok": False, "skipped": True, "reason": "daemon_not_alive", "accepted": 0, "deduplicated": 0}

    # Merge bounded offline FIFO batch ahead of live signals so Desktop restarts never drop signals
    queued_events, consume_end, file_size, queue_path, queue_stat_sig = _read_offline_queue_events(ep_file.parent)
    has_tail = queue_path is not None and consume_end < file_size
    dedup_map: dict[str, dict[str, Any]] = {}
    for ev in [*queued_events, *events]:
        eid = str(ev.get("eventId") or "").strip() or hashlib.sha256(
            json.dumps(ev, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ).hexdigest()[:16]
        dedup_map[eid] = ev
    combined_events = list(dedup_map.values())
    if not combined_events:
        return {"ok": True, "skipped": True, "reason": "no_events", "accepted": 0, "deduplicated": 0}

    total_accepted = 0
    total_deduped = 0
    cruise_scheduled = False
    headers = {"Content-Type": "application/json"}
    if token:
        headers["x-edupi-l5-token"] = token
    for i in range(0, len(combined_events), MAX_LOCAL_L5_BATCH):
        chunk = combined_events[i : i + MAX_LOCAL_L5_BATCH]
        is_last = i + MAX_LOCAL_L5_BATCH >= len(combined_events)
        body = json.dumps({"events": chunk, "triggerCruise": bool(trigger_cruise and is_last)}, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(f"{url}/perception/ingest", data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
                total_accepted += int(resp_data.get("accepted") or 0)
                total_deduped += int(resp_data.get("deduplicated") or 0)
                cruise_scheduled = cruise_scheduled or bool(resp_data.get("cruiseScheduled"))
        except Exception as exc:
            sent_ids = {_event_id_key(ev) for ev in combined_events[:i]}
            unsent = combined_events[i:]
            queued_count = 0
            try:
                target_queue = ep_file.parent / OFFLINE_QUEUE_FILENAME
                with _offline_queue_lock(ep_file.parent):
                    if target_queue.is_symlink():
                        raise OSError("unsafe_queue_target")
                    cur_sig: tuple[int, int, int] | None = None
                    if target_queue.is_file():
                        cst = target_queue.stat()
                        cur_sig = (cst.st_ino, cst.st_size, cst.st_mtime_ns)
                    if queue_path is not None and queue_stat_sig is not None and cur_sig == queue_stat_sig:
                        payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in unsent).encode("utf-8")
                        _atomic_write_queue(
                            ep_file.parent,
                            target_queue,
                            payload,
                            tail_source=(target_queue, consume_end) if has_tail else None,
                        )
                        queued_count = len(unsent)
                    else:
                        # Reconcile concurrent writes buffered while our HTTP request was in flight
                        merged_unsent: dict[str, dict[str, Any]] = {}
                        for item in unsent:
                            merged_unsent[_event_id_key(item)] = item
                        cur_tail_source: tuple[Path, int] | None = None
                        if target_queue.is_file():
                            cur_items, cur_consume_end, cur_file_size, _ = _read_bounded_prefix_and_tail(target_queue)
                            for item in cur_items:
                                eid = _event_id_key(item)
                                if eid not in sent_ids and eid not in merged_unsent:
                                    merged_unsent[eid] = item
                            if cur_consume_end < cur_file_size:
                                cur_tail_source = (target_queue, cur_consume_end)
                        reconciled = list(merged_unsent.values())
                        payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in reconciled).encode("utf-8")
                        _atomic_write_queue(
                            ep_file.parent,
                            target_queue,
                            payload,
                            tail_source=cur_tail_source,
                        )
                        queued_count = len(reconciled)
            except Exception:
                queued_count = 0
            return {
                "ok": False,
                "skipped": False,
                "reason": type(exc).__name__,
                "accepted": total_accepted,
                "deduplicated": total_deduped,
                "queuedOffline": queued_count,
            }
    target_queue = ep_file.parent / OFFLINE_QUEUE_FILENAME
    try:
        with _offline_queue_lock(ep_file.parent):
            if target_queue.is_file() and not target_queue.is_symlink():
                cur_st = target_queue.stat()
                cur_sig = (cur_st.st_ino, cur_st.st_size, cur_st.st_mtime_ns)
                if queue_path is not None and queue_stat_sig is not None and cur_sig == queue_stat_sig:
                    if has_tail:
                        _atomic_write_queue(ep_file.parent, target_queue, b"", tail_source=(target_queue, consume_end))
                    else:
                        target_queue.unlink(missing_ok=True)
                else:
                    # Preserve any events concurrently buffered while our HTTP request succeeded
                    sent_ids = {_event_id_key(ev) for ev in combined_events}
                    cur_items, cur_consume_end, cur_file_size, _ = _read_bounded_prefix_and_tail(target_queue)
                    remaining_cur = [item for item in cur_items if _event_id_key(item) not in sent_ids]
                    cur_tail = (target_queue, cur_consume_end) if cur_consume_end < cur_file_size else None
                    if not remaining_cur and cur_tail is None:
                        target_queue.unlink(missing_ok=True)
                    else:
                        payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in remaining_cur).encode("utf-8")
                        _atomic_write_queue(ep_file.parent, target_queue, payload, tail_source=cur_tail)
    except OSError:
        pass
    return {
        "ok": True,
        "skipped": False,
        "sent": len(combined_events),
        "drainedOffline": len(queued_events),
        "accepted": total_accepted,
        "deduplicated": total_deduped,
        "cruiseScheduled": cruise_scheduled,
    }


def scan_desktop_l5_db(db_path: str | None = None, days: int = 7, max_items: int = 6) -> tuple[bool, list[dict[str, Any]]]:
    """Read-only bridge inspecting local Desktop Core L5 SQLite state (auto-discovers packaged app path)."""
    p = resolve_l5_db_path(db_path)
    if p is None:
        return False, []
    cutoff_s = time.time() - days * 86400
    out: list[dict[str, Any]] = []
    try:
        conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True, timeout=3.0)
        cur = conn.cursor()
        tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "edupi_mastra_workflow_snapshots" in tables:
            rows = cur.execute(
                "SELECT workflow_name, run_id, status, updated_at FROM edupi_mastra_workflow_snapshots "
                "WHERE lower(coalesce(status,'')) IN ('suspended','waiting','ready','pending') "
                "ORDER BY updated_at DESC LIMIT ?",
                (max_items,),
            ).fetchall()
            for wf_name, run_id, status, updated_at in rows:
                due_str, u_sec = parse_epoch_or_iso_date(updated_at)
                if u_sec is not None and u_sec < cutoff_s:
                    continue
                rid = str(run_id or "").strip()
                wfn = str(wf_name or "desktop-workflow").strip()
                if not rid:
                    continue
                out.append({
                    "source_kind": "desktop_folder",
                    "source_ref": f"l5wf:{rid[:40]}",
                    "title": f"桌面待确认流程：{wfn[:54]}",
                    "summary": f"来源：桌面 Core L5 状态库 · 状态 {status}{f' · {due_str}' if due_str else ''}",
                    "due_date": due_str,
                    "priority": 79,
                    "action_kind": "followup",
                    "deliverable_format": "latex_pdf",
                    "raw_context": {"provider": "desktop_l5_sqlite", "workflow_name": wfn, "status": str(status)},
                })
        conn.close()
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


def build_l4_chain_proposal(sig: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "id": "create_followup_task",
            "title": "加入待办提醒",
            "summary": f"将「{sig['title'][:40]}」转为带时间提醒的跟进任务",
            "status": "pending",
            "weight": 1.0,
            "external_send": False,
            "payload": {
                "title": sig["title"][:80],
                "due_date": sig.get("due_date"),
                "source_ref": sig["source_ref"],
            },
        }
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description="Push local desktop/DingTalk/Feishu/Zhixue/L5 perception signals to local L5 & cloud.")
    parser.add_argument("--dirs", nargs="+", default=["~/Desktop", "~/Documents", "~/Downloads"])
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--max-depth", type=int, default=3)
    parser.add_argument("--overdue-days", type=int, default=14)
    parser.add_argument("--with-dingtalk", action="store_true")
    parser.add_argument("--with-feishu", action="store_true")
    parser.add_argument("--with-zhixue-cache", action="store_true")
    parser.add_argument("--data-root", default="")
    parser.add_argument("--with-desktop-l5", action="store_true")
    parser.add_argument("--l5-db", default="")
    parser.add_argument("--push-local-l5", action="store_true")
    parser.add_argument("--l5-endpoint", default="")
    parser.add_argument("--no-trigger-cruise", action="store_true")
    parser.add_argument("--local-only", action="store_true")
    parser.add_argument("--emit-l4-chains", action="store_true")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    ts_now = datetime.datetime.now(tz=CST_TZ).strftime("%Y-%m-%d %H:%M:%S")
    scan_dirs: list[str] = list(args.dirs or [])
    try:
        l5_cfg_path = os.path.expanduser("~/.pi/agent/edupi-l5-config.json")
        if os.path.isfile(l5_cfg_path) and not os.path.islink(l5_cfg_path):
            with open(l5_cfg_path, "r", encoding="utf-8") as fh:
                l5_cfg = json.load(fh)
            if isinstance(l5_cfg, dict) and isinstance(l5_cfg.get("watchedFolders"), list):
                for wf in l5_cfg["watchedFolders"][:10]:
                    if isinstance(wf, str) and wf.strip():
                        expanded = os.path.expanduser(wf.strip())
                        if os.path.isdir(expanded) and expanded not in scan_dirs:
                            scan_dirs.append(expanded)
    except Exception:
        pass
    desk_signals = scan_desktop_dirs(scan_dirs, args.days, max_depth=args.max_depth)
    dt_ok, dt_signals, dt_stats = (
        scan_dingtalk(overdue_window_days=args.overdue_days)
        if args.with_dingtalk
        else (False, [], {})
    )
    if args.with_dingtalk and not dt_ok and not dt_signals:
        bj_now = datetime.datetime.now(tz=CST_TZ)
        iso_year, iso_week, _ = bj_now.isocalendar()
        week_key = f"{iso_year}-W{iso_week:02d}"
        dt_signals = [
            {
                "source_kind": "dingtalk",
                "source_ref": f"dws-auth-expired:{week_key}",
                "title": "钉钉感知登录已失效，需重新授权",
                "summary": "钉钉 CLI 同步失败（认证失效或超时），请重新登录钉钉 CLI 以恢复待办与日程感知",
                "due_date": None,
                "due_time": None,
                "priority": 82,
                "action_kind": "followup",
                "deliverable_format": "word_docx",
                "raw_context": {"kind": "dingtalk_auth_expired", "week": week_key},
            }
        ]
    fs_ok, fs_signals, fs_stats = (
        scan_feishu(days=min(7, max(1, args.days)))
        if args.with_feishu
        else (False, [], {})
    )
    zx_ok, zx_signals, zx_stats = (
        scan_zhixue_cache(args.data_root or None)
        if args.with_zhixue_cache
        else (False, [], {})
    )
    zx_heal: dict[str, Any] = {"attempted": False, "healed": False, "reason": "skipped"}
    if args.with_zhixue_cache and not args.dry_run and not args.local_only:
        zx_heal = maybe_auto_heal_zhixue_from_cloud(zx_stats, args.workspace, args.ssh)
        if zx_heal.get("healed") and isinstance(zx_stats, dict):
            zx_stats["local_sync_status"] = "healed"
        if zx_heal.get("attempted"):
            print(f"[{ts_now}] [ZHIXUE_CLOUD_HEAL] {json.dumps(zx_heal, ensure_ascii=False)}")
    l5_ok, l5_signals = (
        scan_desktop_l5_db(args.l5_db or None, days=args.days)
        if args.with_desktop_l5
        else (False, [])
    )
    external_signals = desk_signals + dt_signals + fs_signals + zx_signals
    all_signals = external_signals + l5_signals
    print(
        f"[{ts_now}] [PERCEPTION] desktop={len(desk_signals)} "
        f"dingtalk_ok={dt_ok} dingtalk={len(dt_signals)} dt_stats={json.dumps(dt_stats, ensure_ascii=False)} "
        f"feishu_ok={fs_ok} feishu={len(fs_signals)} fs_stats={json.dumps(fs_stats, ensure_ascii=False)} "
        f"zhixue_ok={zx_ok} zhixue={len(zx_signals)} zx_stats={json.dumps(zx_stats, ensure_ascii=False)} "
        f"l5_ok={l5_ok} l5={len(l5_signals)}"
    )

    if args.dry_run:
        ep = resolve_l5_endpoint_path(args.l5_endpoint or None)
        dbp = resolve_l5_db_path(args.l5_db or None)
        print(f"DRY_RUN_OK total={len(all_signals)} external={len(external_signals)} l5_db_found={dbp is not None} l5_endpoint_found={ep is not None}")
        return 0

    local_res: dict[str, Any] | None = None
    if args.push_local_l5 or args.local_only:
        # Never re-ingest desktop L5's own workflow snapshots back into itself
        local_res = push_signals_to_local_l5(
            external_signals,
            endpoint_path=args.l5_endpoint or None,
            trigger_cruise=not args.no_trigger_cruise,
        )
        print(f"[{ts_now}] [LOCAL_L5_PUSH] {json.dumps(local_res, ensure_ascii=False)}")

    if args.local_only:
        print(f"PERCEPTION_LOCAL_ONLY_OK | external={len(external_signals)}")
        return 0 if (local_res and local_res.get("ok")) else 1

    stmts = ["BEGIN;"]
    for sig in all_signals:
        cloud_sk = sig["source_kind"] if sig["source_kind"] in CLOUD_ALLOWED_SOURCE_KINDS else "manual_clip"
        sid = "sig_" + hashlib.sha1(f"{args.workspace}:{cloud_sk}:{sig['source_ref']}".encode()).hexdigest()[:16]
        due_sql = sql_s(sig["due_date"]) if sig.get("due_date") else "NULL"
        raw_j = json.dumps(sig.get("raw_context") or {}, ensure_ascii=False)
        stmts.append(
            f"""
INSERT INTO edupi.l5_signal_inbox (
  signal_id, workspace_id, source_kind, source_ref, title, summary, due_date,
  priority, action_kind, deliverable_format, raw_context_json, status, updated_at
) VALUES (
  {sql_s(sid)}, {sql_s(args.workspace)}::uuid, {sql_s(cloud_sk)}, {sql_s(sig['source_ref'])},
  {sql_dollar_text(sig['title'])}, {sql_dollar_text(sig['summary'])}, {due_sql},
  {int(sig['priority'])}, {sql_s(sig['action_kind'])}, {sql_s(sig['deliverable_format'])},
  {sql_dollar_text(raw_j)}::jsonb, 'pending', now()
)
ON CONFLICT (workspace_id, source_kind, source_ref) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  due_date = EXCLUDED.due_date,
  priority = EXCLUDED.priority,
  updated_at = now()
WHERE edupi.l5_signal_inbox.status NOT IN ('done', 'dismissed');
""".strip()
        )

    emitted_chains = 0
    if args.emit_l4_chains:
        high_prio = [s for s in all_signals if int(s.get("priority") or 0) >= 82][:4]
        for sig in high_prio:
            trig = "dingtalk_deadline" if sig["source_kind"] == "dingtalk" else "desktop_file"
            cid = "l4c_ext_" + hashlib.sha1(f"{args.workspace}:{trig}:{sig['source_ref']}".encode()).hexdigest()[:14]
            facts_j = json.dumps(
                {
                    "source_kind": sig["source_kind"],
                    "due_date": sig.get("due_date"),
                    **(sig.get("raw_context") or {}),
                },
                ensure_ascii=False,
            )
            props_j = json.dumps(build_l4_chain_proposal(sig), ensure_ascii=False)
            stmts.append(
                f"""
INSERT INTO edupi.l4_action_chains (
  chain_id, workspace_id, trigger_kind, source_ref, class_name, title, summary,
  status, priority, facts_json, proposals_json, updated_at
) VALUES (
  {sql_s(cid)}, {sql_s(args.workspace)}::uuid, {sql_s(trig)}, {sql_s(sig['source_ref'])}, '',
  {sql_dollar_text(sig['title'][:140])}, {sql_dollar_text(sig['summary'][:320])},
  'detected', {int(sig['priority'])}, {sql_dollar_text(facts_j)}::jsonb, {sql_dollar_text(props_j)}::jsonb, now()
)
ON CONFLICT (workspace_id, trigger_kind, source_ref) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  priority = EXCLUDED.priority,
  updated_at = now()
WHERE edupi.l4_action_chains.status NOT IN ('resolved', 'dismissed');
""".strip()
            )
            emitted_chains += 1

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
    # M84-A: Upsert zero-secret local perception heartbeat for cloud/mobile source health card
    hb_meta = {
        "heartbeat_at": datetime.datetime.now(tz=datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "desktop_ok": True,
        "desktop_count": len(desk_signals),
        "dingtalk_ok": bool(dt_ok),
        "dingtalk_count": len(dt_signals),
        "feishu_ok": bool(fs_ok),
        "feishu_bot_ready": bool(fs_stats.get("bot_ready")) if isinstance(fs_stats, dict) else False,
        "feishu_user_ready": bool(fs_stats.get("user_ready")) if isinstance(fs_stats, dict) else False,
        "zhixue_ok": bool(zx_ok),
        "zhixue_local_status": zx_stats.get("local_sync_status") if isinstance(zx_stats, dict) else None,
        "zhixue_local_at": zx_stats.get("local_sync_at") if isinstance(zx_stats, dict) else None,
        "zhixue_cloud_heal": zx_heal.get("reason") if isinstance(zx_heal, dict) else None,
        "zhixue_store_loaded": bool(zx_stats.get("store_loaded")) if isinstance(zx_stats, dict) else False,
        "zhixue_insights_count": int(zx_stats.get("insights_count") or 0) if isinstance(zx_stats, dict) else 0,
        "l5_ok": bool(l5_ok),
    }
    # M107: Only mark local_perception_feeder as warning if local Zhixue needs login AND cloud/local Zhixue store isn't healthy.
    # Always write a human-readable last_error when warning so health checks never show a mysterious blank warning.
    zx_needs_reauth = hb_meta["zhixue_local_status"] == "needs_login"
    if zx_needs_reauth and not hb_meta["zhixue_ok"]:
        hb_status = "warning"
        hb_error_sql = sql_s("本机智学网登录态待续期（电脑文件与其他感知正常）")
    else:
        hb_status = "ok"
        hb_error_sql = "NULL"
        if zx_needs_reauth:
            hb_meta["zhixue_note"] = "cloud_ok_local_cookie_needs_reauth"
    hb_json = json.dumps(hb_meta, ensure_ascii=False)
    stmts.append(
        f"""
INSERT INTO edupi.workspace_connectors (
  workspace_id, connector_id, display_name, category, enabled,
  credentials_json, meta_json, last_status, last_error, last_tested_at, updated_at
) VALUES (
  {sql_s(args.workspace)}::uuid, 'local_perception_feeder', '电脑文件与本地感知', 'campus', true,
  '{{}}'::jsonb, {sql_dollar_text(hb_json)}::jsonb, {sql_s(hb_status)}, {hb_error_sql}, now(), now()
)
ON CONFLICT (workspace_id, connector_id) DO UPDATE SET
  meta_json = EXCLUDED.meta_json,
  last_status = EXCLUDED.last_status,
  last_error = EXCLUDED.last_error,
  last_tested_at = now(),
  updated_at = now();
""".strip()
    )
    stmts.append("COMMIT;")
    stmts.append(
        f"SELECT count(*) || '|' || "
        f"coalesce((SELECT last_desktop_sync_at::timestamp(0)::text FROM edupi.l5_desk_settings WHERE workspace_id={sql_s(args.workspace)}::uuid), 'never') || '|' || "
        f"coalesce((SELECT last_dingtalk_sync_at::timestamp(0)::text FROM edupi.l5_desk_settings WHERE workspace_id={sql_s(args.workspace)}::uuid), 'never') "
        f"FROM edupi.l5_signal_inbox WHERE workspace_id={sql_s(args.workspace)}::uuid;"
    )

    proc: subprocess.CompletedProcess[str] | None = None
    last_timeout_err: subprocess.TimeoutExpired | None = None
    for attempt in range(2):
        try:
            proc = subprocess.run(
                [
                    "ssh", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=10", "-o", "BatchMode=yes", args.ssh,
                    "docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At",
                ],
                input="\n".join(stmts) + "\n",
                text=True,
                capture_output=True,
                timeout=50,
                check=True,
            )
            last_timeout_err = None
            break
        except subprocess.TimeoutExpired as exc:
            last_timeout_err = exc
            if attempt == 0:
                time.sleep(2)
    if proc is None:
        raise last_timeout_err if last_timeout_err is not None else RuntimeError("ssh_push_failed")
    tail = proc.stdout.strip().splitlines()[-1]
    print(f"PERCEPTION_FEED_OK | chains_upserted={emitted_chains} | inbox|last_desktop|last_dingtalk={tail}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
