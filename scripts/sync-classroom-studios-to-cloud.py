#!/usr/bin/env python3
"""Sync local EduPi classroom studio JSON outputs (seating / duty / points / comments / parent_meeting)
into self-hosted WorkClaw Supabase `edupi.classroom_studios`.

Privacy & Safety:
  - NEVER prints real student names or comment contents to stdout/stderr.
  - Enforces a hard zero-name privacy gate on `meeting_summary_data.json` (exit 3 on any match).
  - By default skips overwriting a cloud row whose `revision > 1` so live mobile edits are preserved
    (pass `--force` to explicitly replace).

Usage:
  python3 scripts/sync-classroom-studios-to-cloud.py \
    [--dir /path/to/703-studio-2026-12-04] \
    [--workspace <uuid>] [--ssh <host>] [--dry-run] [--force]
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path
from typing import Any

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"
DEFAULT_STUDIO_DIR = os.environ.get(
    "EDUPI_STUDIO_DIR",
    str(Path.home() / "edupi-output" / "703-studio-2026-12-04"),
)

FILE_SPECS: list[tuple[str, str, int]] = [
    ("points_state.json", "points", 1),
    ("duty_schedule.json", "duty", 1),
    ("seating_plan.json", "seating", 2),
    ("evidence_cards.json", "comments", 1),
    ("meeting_summary_data.json", "parent_meeting", 1),
]


def find_single(root: Path, filename: str) -> Path | None:
    matches = sorted(root.rglob(filename))
    return matches[0] if matches else None


def collect_roster_names(payloads: dict[str, dict[str, Any]]) -> set[str]:
    names: set[str] = set()
    for kind in ("seating", "points", "comments"):
        data = payloads.get(kind)
        if not isinstance(data, dict):
            continue
        for st in data.get("students") or []:
            if isinstance(st, dict):
                n = str(st.get("name") or "").strip()
                if len(n) >= 2:
                    names.add(n)
    duty = payloads.get("duty")
    if isinstance(duty, dict):
        for sl in duty.get("slots") or []:
            if isinstance(sl, dict):
                for a in sl.get("assignments") or []:
                    if isinstance(a, dict):
                        n = str(a.get("name") or "").strip()
                        if len(n) >= 2:
                            names.add(n)
    return names


def sql_str(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def sql_dollar_json(data: dict[str, Any]) -> str:
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    while True:
        tag = f"$j_{secrets.token_hex(6)}$"
        if tag not in raw:
            return f"{tag}{raw}{tag}::jsonb"


def make_studio_id(class_name: str, kind: str) -> str:
    clean = "_".join(class_name.strip().split())[:48] or "default"
    return f"studio:{clean}:{kind}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync local classroom studio JSONs to WorkClaw cloud.")
    parser.add_argument("--dir", default=DEFAULT_STUDIO_DIR)
    parser.add_argument("--class-name", default="")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--force", action="store_true", help="Overwrite even when cloud revision > 1")
    args = parser.parse_args()

    root = Path(args.dir).expanduser().resolve()
    if not root.is_dir():
        print(f"ERROR: directory not found: {root}", file=sys.stderr)
        return 1

    payloads: dict[str, dict[str, Any]] = {}
    versions: dict[str, int] = {}
    detected_class = args.class_name.strip()

    for filename, kind, default_ver in FILE_SPECS:
        found = find_single(root, filename)
        if not found:
            print(f"[SKIP] {kind}: {filename} not found under {root.name}")
            continue
        data = json.loads(found.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            print(f"ERROR: {filename} root is not a JSON object", file=sys.stderr)
            return 2
        payloads[kind] = data
        ver = data.get("version")
        versions[kind] = int(ver) if isinstance(ver, int) and 1 <= ver <= 10 else default_ver
        if not detected_class and isinstance(data.get("className"), str) and data["className"].strip():
            detected_class = data["className"].strip()
        print(f"[READ] kind={kind} schema_v={versions[kind]} bytes={found.stat().st_size}")

    if not payloads:
        print("ERROR: no studio JSON files discovered", file=sys.stderr)
        return 1

    class_name = detected_class or root.name
    roster_names = collect_roster_names(payloads)
    print(f"[INFO] class={class_name} files={len(payloads)} roster_count={len(roster_names)}")

    # Hard zero-name privacy gate for parent_meeting
    if "parent_meeting" in payloads and roster_names:
        serialized = json.dumps(payloads["parent_meeting"], ensure_ascii=False)
        leaked_count = sum(1 for n in roster_names if n in serialized)
        if leaked_count > 0:
            print(
                f"PRIVACY_GATE_FAILED: parent_meeting payload matched {leaked_count} student name(s). Aborting!",
                file=sys.stderr,
            )
            return 3
        print(f"[PRIVACY_OK] parent_meeting verified 0/{len(roster_names)} student names")

    if args.dry_run:
        print(f"DRY_RUN_OK: {len(payloads)} studios ready for class={class_name}")
        return 0

    stmts = ["BEGIN;"]
    for kind, data in payloads.items():
        studio_id = make_studio_id(class_name, kind)
        snap = data.get("snapshotAsOf") or data.get("generatedAt") or None
        snap_sql = sql_str(str(snap).strip()[:32]) if snap else "NULL"
        where_clause = "" if args.force else "WHERE edupi.classroom_studios.revision <= 1"
        stmts.append(
            f"""
INSERT INTO edupi.classroom_studios (
  workspace_id, studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at
) VALUES (
  {sql_str(args.workspace)}::uuid,
  {sql_str(studio_id)},
  {sql_str(class_name)},
  {sql_str(kind)},
  {versions[kind]},
  1,
  'local_sync',
  {snap_sql},
  {sql_dollar_json(data)},
  now()
)
ON CONFLICT (workspace_id, class_name, kind) DO UPDATE SET
  schema_version = EXCLUDED.schema_version,
  revision = CASE WHEN { 'true' if args.force else 'false' } THEN edupi.classroom_studios.revision + 1 ELSE 1 END,
  source = 'local_sync',
  snapshot_as_of = EXCLUDED.snapshot_as_of,
  state_json = EXCLUDED.state_json,
  updated_at = now()
{where_clause};
""".strip()
        )
    stmts.append("COMMIT;")
    stmts.append(
        "SELECT kind || '|v' || schema_version || '|rev=' || revision || '|bytes=' || pg_column_size(state_json) "
        f"|| '|snap=' || coalesce(snapshot_as_of, '-') "
        "FROM edupi.classroom_studios "
        f"WHERE workspace_id = {sql_str(args.workspace)}::uuid AND class_name = {sql_str(class_name)} "
        "ORDER BY kind;"
    )
    sql_bytes = ("\n".join(stmts) + "\n").encode("utf-8")
    gz_bytes = gzip.compress(sql_bytes, compresslevel=6)

    proc = subprocess.run(
        [
            "ssh",
            "-o",
            "ConnectTimeout=15",
            "-o",
            "ServerAliveInterval=10",
            "-o",
            "ServerAliveCountMax=3",
            args.ssh,
            "gzip -dc | docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At",
        ],
        input=gz_bytes,
        capture_output=True,
        check=True,
    )
    print(proc.stdout.decode("utf-8", errors="replace").strip())
    print(f"SYNC_CLASSROOM_STUDIOS_OK: {len(payloads)} studios processed (gzip={len(gz_bytes)}B)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
