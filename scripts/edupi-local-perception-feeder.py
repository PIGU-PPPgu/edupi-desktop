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
import datetime
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"
DEFAULT_L5_DB = "~/.edupi/l5-engine/state/edupi-l5-engine.db"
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
        ref_hash = hashlib.sha1(f"{entry.name}:{int(mtime)}:{st.st_size}".encode()).hexdigest()[:14]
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


def scan_desktop_l5_db(db_path: str = DEFAULT_L5_DB, days: int = 7, max_items: int = 6) -> tuple[bool, list[dict[str, Any]]]:
    """Read-only bridge inspecting local Desktop Core L5 Wave C SQLite state."""
    p = Path(db_path).expanduser()
    if not p.is_file():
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
    parser = argparse.ArgumentParser(description="Push local desktop/DingTalk/L5 perception signals to EduPi cloud.")
    parser.add_argument("--dirs", nargs="+", default=["~/Desktop", "~/Documents", "~/Downloads"])
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--max-depth", type=int, default=3)
    parser.add_argument("--overdue-days", type=int, default=14)
    parser.add_argument("--with-dingtalk", action="store_true")
    parser.add_argument("--with-desktop-l5", action="store_true")
    parser.add_argument("--l5-db", default=DEFAULT_L5_DB)
    parser.add_argument("--emit-l4-chains", action="store_true")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    ts_now = datetime.datetime.now(tz=CST_TZ).strftime("%Y-%m-%d %H:%M:%S")
    desk_signals = scan_desktop_dirs(args.dirs, args.days, max_depth=args.max_depth)
    dt_ok, dt_signals, dt_stats = (
        scan_dingtalk(overdue_window_days=args.overdue_days)
        if args.with_dingtalk
        else (False, [], {})
    )
    l5_ok, l5_signals = (
        scan_desktop_l5_db(args.l5_db, days=args.days)
        if args.with_desktop_l5
        else (False, [])
    )
    all_signals = desk_signals + dt_signals + l5_signals
    print(
        f"[{ts_now}] [PERCEPTION] desktop={len(desk_signals)} "
        f"dingtalk_ok={dt_ok} dingtalk={len(dt_signals)} dt_stats={json.dumps(dt_stats, ensure_ascii=False)} "
        f"l5_ok={l5_ok} l5={len(l5_signals)}"
    )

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
  due_date = EXCLUDED.due_date,
  priority = EXCLUDED.priority,
  updated_at = now();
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
    stmts.append("COMMIT;")
    stmts.append(
        f"SELECT count(*) || '|' || "
        f"coalesce((SELECT last_desktop_sync_at::timestamp(0)::text FROM edupi.l5_desk_settings WHERE workspace_id={sql_s(args.workspace)}::uuid), 'never') || '|' || "
        f"coalesce((SELECT last_dingtalk_sync_at::timestamp(0)::text FROM edupi.l5_desk_settings WHERE workspace_id={sql_s(args.workspace)}::uuid), 'never') "
        f"FROM edupi.l5_signal_inbox WHERE workspace_id={sql_s(args.workspace)}::uuid;"
    )

    proc = subprocess.run(
        [
            "ssh", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=10", "-o", "BatchMode=yes", args.ssh,
            "docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At",
        ],
        input="\n".join(stmts) + "\n",
        text=True,
        capture_output=True,
        timeout=30,
        check=True,
    )
    tail = proc.stdout.strip().splitlines()[-1]
    print(f"PERCEPTION_FEED_OK | chains_upserted={emitted_chains} | inbox|last_desktop|last_dingtalk={tail}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
