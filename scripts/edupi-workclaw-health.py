#!/usr/bin/env python3
"""
M85-C: WorkClaw Read-Only Operations Health Inspector.

Single-command diagnostic check for the EduPi WorkClaw production stack:
- 4 host systemd services / timers (`edupi-doc-studio`, `edupi-voice-relay`, `edupi-bucket-indexer.timer`)
- Edge runtime HTTP liveness (`EDGE_HTTP=401` on unauthenticated GET)
- Host memory, disk usage, and Docker container memory stats
- `edupi.workspace_connectors` health metadata (ZERO secret / credential_json values ever queried or printed)
- 24-hour `edupi.mobile_client_errors` count
- RLS coverage (`enabled/total` tables in `edupi` schema)
- Latest `edupi.app_releases` iOS build metadata

Strictly read-only. Never reads or prints tokens, cookies, API keys, passwords, or `credentials_json`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any


DEFAULT_HOST = "ubuntu@43.134.4.108"
DEFAULT_EDGE_DIR = Path(__file__).resolve().parent.parent / "supabase" / "functions" / "edupi-mobile-chat"
REMOTE_EDGE_DIR = "/srv/edupi-supabase/supabase/functions/edupi-mobile-chat"

REMOTE_HEALTH_SH = r"""
set -euo pipefail
echo "===SERVICES==="
for svc in edupi-doc-studio.service edupi-voice-relay.service edupi-bucket-indexer.timer; do
  st=$(systemctl is-active "$svc" 2>/dev/null || echo inactive)
  echo "${svc}=${st}"
done
edge_code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:55321/functions/v1/edupi-mobile-chat || echo 000)
echo "edge_http=${edge_code}"

echo "===RESOURCES==="
free -m | awk '/^Mem:/ {printf "mem_total_mb=%s mem_used_mb=%s mem_avail_mb=%s\n", $2, $3, $7}'
df -BM / | awk 'NR==2 {gsub(/M/,"",$2); gsub(/M/,"",$3); gsub(/M/,"",$4); printf "disk_total_mb=%s disk_used_mb=%s disk_avail_mb=%s disk_use_pct=%s\n", $2, $3, $4, $5}'
docker inspect supabase_edge_runtime_edupi-desktop --format 'edge_mem_limit_bytes={{.HostConfig.Memory}} edge_restart_policy={{.HostConfig.RestartPolicy.Name}}' 2>/dev/null || true
docker stats --no-stream --format '{{.Name}}|{{.MemUsage}}|{{.MemPerc}}|{{.CPUPerc}}' 2>/dev/null | grep -E 'edupi|supabase_edge_runtime|supabase_db' || true

echo "===CONNECTORS==="
docker exec supabase_db_edupi-desktop psql -U postgres -d postgres -AtF '|' -c "
  SELECT left(workspace_id::text, 8), connector_id, enabled,
         coalesce(last_status, 'none'),
         coalesce(to_char(last_tested_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), 'never'),
         coalesce(left(regexp_replace(coalesce(last_error, ''), E'[\\r\\n|]+', ' ', 'g'), 80), '')
  FROM edupi.workspace_connectors
  ORDER BY connector_id, workspace_id
  LIMIT 40;
"

echo "===METRICS==="
docker exec supabase_db_edupi-desktop psql -U postgres -d postgres -AtF '|' -c "
  SELECT
    (SELECT count(*) FROM edupi.mobile_client_errors WHERE last_seen_at >= now() - interval '24 hours') AS errors_24h,
    (SELECT count(*) FROM pg_tables WHERE schemaname = 'edupi' AND rowsecurity = true) AS rls_enabled,
    (SELECT count(*) FROM pg_tables WHERE schemaname = 'edupi') AS rls_total,
    (SELECT count(*) FROM edupi.workspaces) AS workspaces,
    (SELECT count(*) FROM edupi.student_profiles WHERE deleted_at IS NULL) AS students;
"

echo "===LATEST_RELEASE==="
docker exec supabase_db_edupi-desktop psql -U postgres -d postgres -AtF '|' -c "
  SELECT build_number, version,
         coalesce(to_char(published_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI'), 'unknown')
  FROM edupi.app_releases
  ORDER BY build_number DESC
  LIMIT 3;
"
"""

REMOTE_EDGE_SHA_SNIPPET = f"""
echo "===EDGE_SHA256==="
(cd {REMOTE_EDGE_DIR} && sha256sum *.ts) || true
"""


def parse_kv_line(line: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for token in line.strip().split():
        if "=" in token:
            k, v = token.split("=", 1)
            out[k] = v
    return out


def parse_mem_mib(raw: str) -> float | None:
    """Parse Docker stats MemUsage prefix (e.g. '472.5MiB / 768MiB' or '1.05GiB / 2GiB') into MiB."""
    head = str(raw or "").split("/", 1)[0].strip()
    m = re.match(r"^([0-9]+(?:\.[0-9]+)?)\s*(KiB|MiB|GiB|KB|MB|GB|B)$", head, re.I)
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2).lower()
    if unit in ("gib", "gb"):
        return round(val * 1024.0, 1)
    if unit in ("mib", "mb"):
        return round(val, 1)
    if unit in ("kib", "kb"):
        return round(val / 1024.0, 2)
    return round(val / (1024.0 * 1024.0), 3)


def evaluate_edge_runtime_guard(resources: dict[str, Any], warn_mib: float = 550.0) -> dict[str, Any]:
    """Evaluate Edge runtime container memory level, configured limit, and restart policy."""
    containers = resources.get("containers") if isinstance(resources, dict) else []
    edge_row = None
    if isinstance(containers, list):
        for c in containers:
            if isinstance(c, dict) and "edge_runtime" in str(c.get("name") or ""):
                edge_row = c
                break
    mem_mib = parse_mem_mib(edge_row.get("mem_usage", "")) if isinstance(edge_row, dict) else None
    try:
        limit_bytes = int(str(resources.get("edge_mem_limit_bytes") or "0"))
    except ValueError:
        limit_bytes = 0
    limit_mib = round(limit_bytes / (1024.0 * 1024.0), 1) if limit_bytes > 0 else None
    restart_policy = str(resources.get("edge_restart_policy") or "unknown").strip()

    warnings: list[str] = []
    if mem_mib is not None and mem_mib >= warn_mib:
        warnings.append(f"mem_high({mem_mib:.1f}MiB>={warn_mib:.0f}MiB)")
    if limit_mib is None:
        warnings.append("no_mem_limit")
    if restart_policy in ("", "no", "unknown"):
        warnings.append(f"restart_policy={restart_policy or 'none'}")

    return {
        "status": "warn" if warnings else "ok",
        "mem_mib": mem_mib,
        "warn_mib": warn_mib,
        "limit_mib": limit_mib,
        "restart_policy": restart_policy,
        "warnings": warnings,
    }


def parse_remote_output(stdout: str) -> dict[str, Any]:
    sections: dict[str, list[str]] = {}
    cur = ""
    for raw in stdout.splitlines():
        line = raw.strip()
        if line.startswith("===") and line.endswith("==="):
            cur = line.strip("=")
            sections.setdefault(cur, [])
            continue
        if cur and line:
            sections[cur].append(line)

    services: dict[str, str] = {}
    edge_http = 0
    for line in sections.get("SERVICES", []):
        if "=" in line:
            k, v = line.split("=", 1)
            if k == "edge_http":
                try:
                    edge_http = int(v)
                except ValueError:
                    edge_http = 0
            else:
                services[k] = v

    resources: dict[str, Any] = {"containers": []}
    for line in sections.get("RESOURCES", []):
        if "|" in line:
            parts = line.split("|")
            if len(parts) >= 4:
                resources["containers"].append(
                    {
                        "name": parts[0],
                        "mem_usage": parts[1],
                        "mem_pct": parts[2],
                        "cpu_pct": parts[3],
                    }
                )
        else:
            resources.update(parse_kv_line(line))

    connectors: list[dict[str, Any]] = []
    for line in sections.get("CONNECTORS", []):
        parts = line.split("|")
        if len(parts) >= 6:
            connectors.append(
                {
                    "workspace_prefix": parts[0],
                    "connector_id": parts[1],
                    "enabled": parts[2] == "t",
                    "last_status": parts[3],
                    "last_tested_at_cst": parts[4],
                    "last_error": parts[5],
                }
            )

    metrics: dict[str, int] = {}
    metric_lines = sections.get("METRICS", [])
    if metric_lines:
        parts = metric_lines[0].split("|")
        if len(parts) >= 5:
            metrics = {
                "errors_24h": int(parts[0]),
                "rls_enabled": int(parts[1]),
                "rls_total": int(parts[2]),
                "workspaces": int(parts[3]),
                "students": int(parts[4]),
            }

    releases: list[dict[str, Any]] = []
    for line in sections.get("LATEST_RELEASE", []):
        parts = line.split("|")
        if len(parts) >= 3:
            releases.append(
                {
                    "platform": "ios",
                    "build_number": int(parts[0]) if parts[0].isdigit() else parts[0],
                    "version": parts[1],
                    "published_at_cst": parts[2],
                }
            )

    edge_remote_hashes: dict[str, str] = {}
    for line in sections.get("EDGE_SHA256", []):
        parts = line.strip().split()
        if len(parts) >= 2:
            edge_remote_hashes[parts[1]] = parts[0]

    all_services_ok = (
        edge_http == 401
        and all(v == "active" for v in services.values())
        and bool(services)
    )
    rls_ok = (
        metrics.get("rls_total", 0) > 0
        and metrics.get("rls_enabled") == metrics.get("rls_total")
    )
    edge_guard = evaluate_edge_runtime_guard(resources)
    return {
        "ok": all_services_ok and rls_ok,
        "edge_http": edge_http,
        "services": services,
        "resources": resources,
        "edge_guard": edge_guard,
        "connectors": connectors,
        "metrics": metrics,
        "latest_releases": releases,
        **({"_remote_edge_hashes": edge_remote_hashes} if edge_remote_hashes else {}),
    }


def compare_edge_hashes(local_edge_dir: Path, remote_hashes: dict[str, str]) -> dict[str, Any]:
    """Compare local edupi-mobile-chat/*.ts SHA-256 hashes against remote hash map."""
    if not local_edge_dir.is_dir():
        return {"ok": False, "error": f"local edge dir not found: {local_edge_dir}"}
    local_hashes: dict[str, str] = {}
    for p in sorted(local_edge_dir.glob("*.ts")):
        local_hashes[p.name] = hashlib.sha256(p.read_bytes()).hexdigest()

    mismatched: list[str] = []
    local_only: list[str] = []
    remote_only: list[str] = []
    for fname in sorted(set(local_hashes) | set(remote_hashes)):
        if fname not in remote_hashes:
            local_only.append(fname)
        elif fname not in local_hashes:
            remote_only.append(fname)
        elif local_hashes[fname] != remote_hashes[fname]:
            mismatched.append(fname)

    return {
        "ok": not (mismatched or local_only or remote_only),
        "checked": len(local_hashes),
        "remote_count": len(remote_hashes),
        "mismatched": mismatched,
        "local_only": local_only,
        "remote_only": remote_only,
    }


def run_health_check(host: str, timeout: int = 40, include_edge_drift: bool = False) -> dict[str, Any]:
    script = REMOTE_HEALTH_SH + (REMOTE_EDGE_SHA_SNIPPET if include_edge_drift else "")
    try:
        proc = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=12", host, "bash", "-s"],
            input=script,
            text=True,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"ssh_timeout({timeout}s)"}
    if proc.returncode != 0:
        return {
            "ok": False,
            "error": (proc.stderr or proc.stdout or f"ssh exited {proc.returncode}").strip()[:300],
        }
    return parse_remote_output(proc.stdout)


def check_edge_drift(host: str, local_edge_dir: Path, timeout: int = 40) -> dict[str, Any]:
    """Compare SHA-256 of every *.ts file in local Edge dir vs WorkClaw Edge dir (read-only)."""
    if not local_edge_dir.is_dir():
        return {"ok": False, "error": f"local edge dir not found: {local_edge_dir}"}

    try:
        proc = subprocess.run(
            [
                "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=12", host,
                f"cd {REMOTE_EDGE_DIR} && sha256sum *.ts",
            ],
            text=True,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"ssh_timeout({timeout}s)"}
    if proc.returncode != 0:
        return {
            "ok": False,
            "error": (proc.stderr or proc.stdout or f"ssh exited {proc.returncode}").strip()[:240],
        }
    remote_hashes: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2:
            remote_hashes[parts[1]] = parts[0]

    return compare_edge_hashes(local_edge_dir, remote_hashes)


def format_human_report(report: dict[str, Any]) -> str:
    if "error" in report:
        return f"[FAIL] WorkClaw health check error: {report['error']}"
    status_tag = "OK" if report.get("ok") else "WARN"
    res = report.get("resources", {})
    m = report.get("metrics", {})
    lines = [
        f"[{status_tag}] WorkClaw Health Summary",
        f"  Edge HTTP: {report.get('edge_http')} (expected 401)",
        "  Services : "
        + ", ".join(f"{k}={v}" for k, v in sorted(report.get("services", {}).items())),
        f"  Memory   : {res.get('mem_used_mb', '?')}/{res.get('mem_total_mb', '?')} MB (avail {res.get('mem_avail_mb', '?')} MB)",
        f"  Disk /   : {res.get('disk_used_mb', '?')}/{res.get('disk_total_mb', '?')} MB ({res.get('disk_use_pct', '?')} used, avail {res.get('disk_avail_mb', '?')} MB)",
        f"  DB/RLS   : RLS={m.get('rls_enabled', '?')}/{m.get('rls_total', '?')} | workspaces={m.get('workspaces', '?')} | students={m.get('students', '?')} | client_errors_24h={m.get('errors_24h', '?')}",
    ]
    containers = res.get("containers", [])
    if containers:
        lines.append("  Containers:")
        for c in containers:
            lines.append(f"    - {c['name']}: {c['mem_usage']} ({c['mem_pct']}) CPU {c['cpu_pct']}")
    connectors = report.get("connectors", [])
    if connectors:
        lines.append(f"  Connectors ({len(connectors)}):")
        for c in connectors:
            err_part = f" err={c['last_error']}" if c["last_error"] else ""
            lines.append(
                f"    - [{c['workspace_prefix']}] {c['connector_id']}: enabled={c['enabled']} status={c['last_status']} at={c['last_tested_at_cst']}{err_part}"
            )
    releases = report.get("latest_releases", [])
    if releases:
        top = releases[0]
        lines.append(
            f"  Latest Release: {top['platform']} {top['version']} ({top['build_number']}) @ {top['published_at_cst']} CST"
        )
    guard = report.get("edge_guard")
    if isinstance(guard, dict):
        mem_s = f"{guard['mem_mib']:.1f} MiB" if guard.get("mem_mib") is not None else "?"
        lim_s = f"{guard['limit_mib']:.0f} MiB" if guard.get("limit_mib") is not None else "unlimited"
        rp = guard.get("restart_policy") or "unknown"
        warn_tail = f" WARN[{', '.join(guard.get('warnings') or [])}]" if guard.get("warnings") else " OK"
        lines.append(
            f"  Edge Guard    : mem={mem_s} (warn={guard.get('warn_mib', 550):.0f} MiB, limit={lim_s}, restart={rp}) ->{warn_tail}"
        )
    drift = report.get("edge_drift")
    if isinstance(drift, dict):
        if drift.get("ok"):
            lines.append(f"  Edge Drift    : OK (all {drift.get('checked', 0)} *.ts SHA-256 identical)")
        elif "error" in drift:
            lines.append(f"  Edge Drift    : ERROR ({drift['error']})")
        else:
            lines.append(
                f"  Edge Drift    : DRIFTED (mismatched={len(drift.get('mismatched', []))}, "
                f"local_only={len(drift.get('local_only', []))}, remote_only={len(drift.get('remote_only', []))})"
            )
            for tag, key in (("mismatch", "mismatched"), ("local_only", "local_only"), ("remote_only", "remote_only")):
                items = drift.get(key) or []
                if items:
                    lines.append(f"    - {tag}: {', '.join(items)}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Read-only WorkClaw health diagnostic")
    parser.add_argument("--host", default=DEFAULT_HOST, help="SSH target (default: ubuntu@43.134.4.108)")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    parser.add_argument("--timeout", type=int, default=40, help="SSH timeout seconds")
    parser.add_argument(
        "--check-edge-drift",
        action="store_true",
        help="Compare local vs WorkClaw SHA-256 for all edupi-mobile-chat/*.ts files",
    )
    parser.add_argument(
        "--edge-dir",
        default=str(DEFAULT_EDGE_DIR),
        help="Local edupi-mobile-chat directory for --check-edge-drift",
    )
    args = parser.parse_args(argv)

    report = run_health_check(args.host, timeout=args.timeout, include_edge_drift=args.check_edge_drift)
    if args.check_edge_drift and "error" not in report:
        inline_hashes = report.pop("_remote_edge_hashes", None)
        drift = (
            compare_edge_hashes(Path(args.edge_dir), inline_hashes)
            if isinstance(inline_hashes, dict) and inline_hashes
            else check_edge_drift(args.host, Path(args.edge_dir), timeout=args.timeout)
        )
        report["edge_drift"] = drift
        if not drift.get("ok"):
            report["ok"] = False
    else:
        report.pop("_remote_edge_hashes", None)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_human_report(report))
    return 0 if report.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
