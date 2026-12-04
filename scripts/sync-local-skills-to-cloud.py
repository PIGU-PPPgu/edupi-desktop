#!/usr/bin/env python3
"""Sync freshly updated local EduPi teaching skills (~/.agents/skills & ~/.pi/agent/skills)
into self-hosted WorkClaw Supabase `edupi.workspace_skills` (`source = 'desktop_sync'`).

Usage:
  python3 scripts/sync-local-skills-to-cloud.py [--workspace <uuid>] [--ssh <host>] [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"
DEFAULT_SSH_HOST = "ubuntu@43.134.4.108"

# Curated core EduPi education skills to mirror to Cloud (ordered by priority)
SKILL_SOURCES: list[tuple[str, str, list[str]]] = [
    (
        "sync-educlaw-orchestrator",
        "多技能协同备课编排",
        [
            "~/.agents/skills/educlaw-orchestrator-1.0.0/SKILL.md",
            "~/.pi/agent/skills/educlaw-orchestrator/SKILL.md",
        ],
    ),
    (
        "sync-edu-latex-studio",
        "学案与试卷 LaTeX 排版工作室",
        [
            "~/.agents/skills/edu-latex-studio/SKILL.md",
            "~/.pi/agent/skills/edu-latex-studio/SKILL.md",
        ],
    ),
    (
        "sync-lesson-plan-generator",
        "教案与教学设计规范",
        [
            "~/.agents/skills/lesson-plan-generator/SKILL.md",
            "~/.pi/agent/skills/lesson-plan-generator/SKILL.md",
        ],
    ),
    (
        "sync-student-analytics",
        "学生学情分析与分层辅导规范",
        [
            "~/.agents/skills/student-analytics/SKILL.md",
            "~/.pi/agent/skills/student-analytics/SKILL.md",
        ],
    ),
    (
        "sync-homework-grader",
        "作业批改与错因诊断规范",
        [
            "~/.agents/skills/homework-grader/SKILL.md",
            "~/.pi/agent/skills/homework-grader/SKILL.md",
        ],
    ),
    (
        "sync-parent-communication",
        "家校沟通草稿规范",
        [
            "~/.agents/skills/parent-communication/SKILL.md",
            "~/.pi/agent/skills/parent-communication/SKILL.md",
        ],
    ),
    (
        "sync-zhixue-monthly-report",
        "智学网月度学情报告规范",
        [
            "~/.agents/skills/zhixue-monthly-report/SKILL.md",
            "~/.pi/agent/skills/zhixue-monthly-report/SKILL.md",
        ],
    ),
    (
        "sync-smart-seat-grouping",
        "智能座位编排与分组规范",
        [
            "~/.agents/skills/smart-seat-grouping/SKILL.md",
            "~/.pi/agent/skills/smart-seat-grouping/SKILL.md",
        ],
    ),
    (
        "sync-duty-roster",
        "值日与小组轮岗排班",
        [
            "~/.agents/skills/duty-roster/SKILL.md",
            "~/.pi/agent/skills/duty-roster/SKILL.md",
        ],
    ),
    (
        "sync-points-reward-system",
        "班级积分量化管理",
        [
            "~/.agents/skills/points-reward-system/SKILL.md",
            "~/.pi/agent/skills/points-reward-system/SKILL.md",
        ],
    ),
    (
        "sync-parent-meeting-outline",
        "家长会演示与逐字稿",
        [
            "~/.agents/skills/parent-meeting-outline/SKILL.md",
            "~/.pi/agent/skills/parent-meeting-outline/SKILL.md",
        ],
    ),
    (
        "sync-student-comments",
        "学生期末与阶段评语",
        [
            "~/.agents/skills/student-comments/SKILL.md",
            "~/.pi/agent/skills/student-comments/SKILL.md",
        ],
    ),
    (
        "sync-school-group-exam-analysis",
        "校级与教研组联考分析",
        [
            "~/.agents/skills/school-group-exam-analysis/SKILL.md",
            "~/.pi/agent/skills/school-group-exam-analysis/SKILL.md",
        ],
    ),
    (
        "sync-docx-section-split",
        "Word 文档按章节拆分",
        [
            "~/.agents/skills/docx-section-split-1.0.0/SKILL.md",
            "~/.agents/skills/docx-section-split/SKILL.md",
            "~/.pi/agent/skills/docx-section-split/SKILL.md",
        ],
    ),
    (
        "sync-handdrawn-25d",
        "手绘 2.5D 互动数学课件",
        [
            "~/.agents/skills/handdrawn-25d/SKILL.md",
            "~/.pi/agent/skills/handdrawn-25d/SKILL.md",
        ],
    ),
    (
        "sync-wedulab-craft",
        "高精度 3D/2D 交互教学资源",
        [
            "~/.agents/skills/wedulab-craft-1.0.0/SKILL.md",
            "~/.agents/skills/wedulab-craft/SKILL.md",
            "~/.pi/agent/skills/wedulab-craft/SKILL.md",
        ],
    ),
    (
        "sync-edu-analytic-geometry",
        "解析几何配图与解题规范",
        [
            "~/.agents/skills/edu-analytic-geometry/SKILL.md",
            "~/.pi/agent/skills/edu-analytic-geometry/SKILL.md",
        ],
    ),
    (
        "sync-edu-solid-geometry",
        "立体几何配图与解题规范",
        [
            "~/.agents/skills/edu-solid-geometry/SKILL.md",
            "~/.pi/agent/skills/edu-solid-geometry/SKILL.md",
        ],
    ),
    (
        "sync-edu-chem-reaction",
        "化学反应与实验图示规范",
        [
            "~/.agents/skills/edu-chem-reaction/SKILL.md",
            "~/.pi/agent/skills/edu-chem-reaction/SKILL.md",
        ],
    ),
]

BANNED_BRAND_RE = re.compile(r"希沃|Seewo|seewo|心动课堂")


def parse_skill_md(path: Path, fallback_title: str) -> tuple[str, str, str]:
    raw = path.read_text(encoding="utf-8", errors="replace").strip()
    desc = ""
    body = raw
    fm_match = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$", raw)
    if fm_match:
        fm = fm_match.group(1)
        body = fm_match.group(2).strip()
        # Support both single-line `description: ...` and block scalar `description: >-`
        m_block = re.search(r"^description:\s*[>|]-?\s*\n((?:[ \t]+.*\n?)+)", fm, flags=re.MULTILINE)
        if m_block:
            desc = re.sub(r"\s+", " ", m_block.group(1)).strip()
        else:
            m_line = re.search(r"^description:\s*(.+)$", fm, flags=re.MULTILINE)
            if m_line:
                desc = m_line.group(1).strip().strip('"').strip("'")

    # Strip any forbidden competitor brand words if present
    clean_desc = BANNED_BRAND_RE.sub("", desc).strip()[:280]
    clean_body = BANNED_BRAND_RE.sub("", body).strip()[:16000]
    return fallback_title, clean_desc, clean_body


def resolve_first(candidates: list[str]) -> Path | None:
    for raw in candidates:
        p = Path(os.path.expanduser(raw))
        if p.exists() and p.is_file():
            return p.resolve()
    return None


def sql_literal(val: str) -> str:
    return "'" + val.replace("'", "''") + "'"


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync local EduPi skills to WorkClaw cloud.")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--ssh", default=DEFAULT_SSH_HOST)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    records: list[dict[str, str]] = []
    for skill_id, title, paths in SKILL_SOURCES:
        resolved = resolve_first(paths)
        if not resolved:
            print(f"[SKIP] {skill_id}: not found in {paths}", file=sys.stderr)
            continue
        name, desc, content = parse_skill_md(resolved, title)
        records.append({
            "skill_id": skill_id,
            "name": name,
            "description": desc,
            "content": content,
            "path": str(resolved),
        })
        print(f"[READ] {skill_id} ({name}): {len(content)} chars from {resolved.name}")

    if not records:
        print("No local skills found to sync.", file=sys.stderr)
        return 1

    if args.dry_run:
        print(f"DRY_RUN_OK: {len(records)} skills ready.")
        return 0

    stmts = ["BEGIN;"]
    for rec in records:
        stmts.append(
            f"""
INSERT INTO edupi.workspace_skills (
  workspace_id, skill_id, name, description, content, source, enabled, skill_kind, updated_at
) VALUES (
  {sql_literal(args.workspace)}::uuid,
  {sql_literal(rec['skill_id'])},
  {sql_literal(rec['name'])},
  {sql_literal(rec['description'])},
  {sql_literal(rec['content'])},
  'desktop_sync',
  true,
  'general',
  now()
)
ON CONFLICT (workspace_id, skill_id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  content = EXCLUDED.content,
  source = 'desktop_sync',
  enabled = true,
  updated_at = now();
""".strip()
        )
    stmts.append("COMMIT;")
    stmts.append(
        f"SELECT skill_id || '|' || name || '|' || length(content) FROM edupi.workspace_skills "
        f"WHERE workspace_id = {sql_literal(args.workspace)}::uuid AND source = 'desktop_sync' ORDER BY skill_id;"
    )
    sql_payload = "\n".join(stmts) + "\n"

    proc = subprocess.run(
        [
            "ssh",
            "-o",
            "ConnectTimeout=12",
            args.ssh,
            "docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At",
        ],
        input=sql_payload,
        text=True,
        capture_output=True,
        check=True,
    )
    print(proc.stdout.strip())
    print(f"SYNC_LOCAL_SKILLS_OK: {len(records)} skills mirrored to {args.workspace}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
