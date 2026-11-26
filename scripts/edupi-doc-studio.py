#!/srv/edupi-doc-studio/venv/bin/python
"""
EduPi Cloud Document & Multimodal Studio (`edupi-doc-studio.service`)

Lightweight, memory-safe (<120MB RAM) production microservice running on WorkClaw
bound strictly to loopback (`127.0.0.1:18766`) and Docker bridge (`172.18.0.1:18766`).
Authenticated with constant-time `X-EduPi-Service-Key` == `SUPABASE_SERVICE_ROLE_KEY`.

Capabilities:
  - POST /generate/docx   : Real styled Word (.docx) lesson plans, exams (with page-break answer key), notices
  - POST /generate/pptx   : Real 16:9 widescreen PowerPoint (.pptx) teaching courseware with speaker notes
  - POST /generate/xlsx   : Real multi-sheet Excel (.xlsx) gradebooks/tables with native Excel formulas
  - POST /generate/pdf    : Real Chinese A4 PDF (.pdf) with wqy-zenhei font + 300-DPI LaTeX math typesetting
  - POST /generate/image  : Real AI images (OpenAI gpt-image-1 / dall-e-3) + exact matplotlib Chinese charts / math plots
  - GET  /health          : Service & dependency health check

Every generated asset is uploaded directly to local Supabase Storage (`edupi-materials`),
recorded in `edupi.materials` & `edupi.artifacts`, and returned with a signed HTTPS URL
plus an `edupi-file` Markdown card block for inline rendering in EduPi iOS/Desktop.
"""

from __future__ import annotations

import ast
import base64
import datetime
import gc
import hashlib
import hmac
import io
import json
import logging
import math
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

# Force headless Agg backend before importing pyplot
import matplotlib

matplotlib.use("Agg")
import matplotlib.font_manager as fm
import matplotlib.pyplot as plt
import numpy as np
from docx import Document as DocxDocument
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches as DocxInches
from docx.shared import Pt as DocxPt
from docx.shared import RGBColor as DocxRGB
from openpyxl import Workbook
from openpyxl.styles import Alignment as XlAlignment
from openpyxl.styles import Border as XlBorder
from openpyxl.styles import Font as XlFont
from openpyxl.styles import PatternFill as XlFill
from openpyxl.styles import Side as XlSide
from openpyxl.utils import get_column_letter
from PIL import Image as PilImage
from pptx import Presentation
from pptx.dml.color import RGBColor as PptxRGB
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches as PptxInches
from pptx.util import Pt as PptxPt
from reportlab.lib import colors as rl_colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image as RLImage,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table as RLTable,
    TableStyle as RLTableStyle,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [doc-studio] %(levelname)s %(message)s",
)
log = logging.getLogger("edupi-doc-studio")

PORT = int(os.environ.get("DOC_STUDIO_PORT", "18766"))
SUPABASE_LOCAL = os.environ.get("SUPABASE_LOCAL_URL", "http://127.0.0.1:55321").rstrip("/")
PUBLIC_SUPABASE_URL = os.environ.get("PUBLIC_SUPABASE_URL", "https://edupi.intelliclass.online").rstrip("/")
ENV_FILE = os.environ.get("EDUPI_ENV_FILE", "/srv/edupi-supabase/supabase/.env")
STORAGE_BUCKET = "edupi-materials"
WQY_FONT_PATH = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"
CJK_FONT_NAME = "WQYZenHei"

# Global lock for matplotlib (pyplot state is not thread-safe)
MPL_LOCK = threading.Lock()


def init_cjk_fonts() -> bool:
    if not os.path.exists(WQY_FONT_PATH):
        log.warning("Chinese font missing at %s", WQY_FONT_PATH)
        return False
    try:
        pdfmetrics.registerFont(TTFont(CJK_FONT_NAME, WQY_FONT_PATH, subfontIndex=0))
    except Exception as exc:
        log.warning("ReportLab font register failed: %s", exc)
    try:
        fm.fontManager.addfont(WQY_FONT_PATH)
        prop = fm.FontProperties(fname=WQY_FONT_PATH)
        plt.rcParams["font.sans-serif"] = [prop.get_name(), "WenQuanYi Zen Hei", "DejaVu Sans"]
        plt.rcParams["axes.unicode_minus"] = False
        plt.rcParams["mathtext.fontset"] = "cm"
    except Exception as exc:
        log.warning("Matplotlib font register failed: %s", exc)
    return True


def load_runtime_config() -> dict[str, str]:
    cfg: dict[str, str] = {}
    if os.path.exists(ENV_FILE):
        with open(ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    if not cfg.get("SUPABASE_SERVICE_ROLE_KEY"):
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
            log.warning("Could not read edge env: %s", exc)
    return cfg


def safe_display_filename(title: str, ext: str) -> str:
    clean = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", (title or "EduPi教学文件").strip())
    clean = re.sub(r"\s+", "_", clean).strip("._ ")
    if not clean:
        clean = "EduPi教学文件"
    clean = clean[:64]
    if not clean.lower().endswith(f".{ext.lower()}"):
        clean = f"{clean}.{ext.lower()}"
    return clean


def sanitize_material_kind(raw_kind: str | None) -> str:
    allowed = {"worksheet", "lesson_note", "assessment", "classroom_record", "other"}
    k = (raw_kind or "").strip().lower()
    if k in allowed:
        return k
    if any(w in k for w in ("exam", "quiz", "test", "paper", "测", "卷")):
        return "assessment"
    if any(w in k for w in ("lesson", "plan", "ppt", "slide", "教案", "课件")):
        return "lesson_note"
    if any(w in k for w in ("worksheet", "handout", "讲义", "练")):
        return "worksheet"
    if any(w in k for w in ("grade", "excel", "sheet", "attendance", "成绩", "考勤", "班")):
        return "classroom_record"
    return "other"


def format_size_label(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n / (1024 * 1024):.2f} MB"


# ============================================================================
# Supabase Storage Upload + Signed URL + DB Persistence
# ============================================================================

def _http_req(
    url: str,
    headers: dict[str, str],
    data: bytes | None = None,
    method: str = "GET",
    timeout: float = 20.0,
) -> bytes:
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", "replace")[:400]
        raise RuntimeError(f"HTTP {e.code} {url}: {err_body}") from e


def upload_and_record_asset(
    cfg: dict[str, str],
    *,
    workspace_id: str,
    session_id: str | None,
    task_id: str | None,
    title: str,
    file_name: str,
    ext: str,
    mime_type: str,
    file_kind: str,
    material_kind: str,
    content_bytes: bytes,
    summary: str = "",
    subject: str | None = None,
    class_name: str | None = None,
    extra_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc:
        raise RuntimeError("Missing SUPABASE_SERVICE_ROLE_KEY")
    if not workspace_id or not re.match(r"^[0-9a-fA-F-]{36}$", workspace_id):
        raise ValueError("Invalid workspace_id")

    size_bytes = len(content_bytes)
    sha_hex = hashlib.sha256(content_bytes).hexdigest()
    sha_str = f"sha256:{sha_hex}"
    short_id = uuid.uuid4().hex[:12]
    material_id = f"mat-gen-{short_id}"
    artifact_id = f"art-gen-{short_id}"
    # Strictly ASCII object key avoids URL normalization / CJK encoding surprises in storage-api
    object_key = f"{workspace_id}/{material_id}/{uuid.uuid4().hex[:8]}-asset.{ext.lower()}"

    # 1. Upload binary to local Supabase Storage private bucket `edupi-materials`
    upload_url = f"{SUPABASE_LOCAL}/storage/v1/object/{STORAGE_BUCKET}/{object_key}"
    _http_req(
        upload_url,
        headers={
            "apikey": svc,
            "Authorization": f"Bearer {svc}",
            "Content-Type": mime_type,
            "x-upsert": "true",
        },
        data=content_bytes,
        method="POST",
        timeout=25.0,
    )

    # 2. Generate 7-day signed download URL
    sign_url = f"{SUPABASE_LOCAL}/storage/v1/object/sign/{STORAGE_BUCKET}/{object_key}"
    sign_raw = _http_req(
        sign_url,
        headers={
            "apikey": svc,
            "Authorization": f"Bearer {svc}",
            "Content-Type": "application/json",
        },
        data=json.dumps({"expiresIn": 604800}).encode("utf-8"),
        method="POST",
        timeout=10.0,
    )
    sign_obj = json.loads(sign_raw.decode("utf-8"))
    signed_rel = str(sign_obj.get("signedURL") or sign_obj.get("signedUrl") or "")
    if signed_rel.startswith("http"):
        signed_url = signed_rel
    else:
        if not signed_rel.startswith("/"):
            signed_rel = "/" + signed_rel
        if not signed_rel.startswith("/storage/v1"):
            signed_rel = "/storage/v1" + signed_rel
        signed_url = f"{PUBLIC_SUPABASE_URL}{signed_rel}"

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    db_headers = {
        "apikey": svc,
        "Authorization": f"Bearer {svc}",
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }

    meta_payload = {
        "file_name": file_name,
        "mime_type": mime_type,
        "file_kind": file_kind,
        "ext": ext.lower(),
        "size_bytes": size_bytes,
        "size_label": format_size_label(size_bytes),
        "storage_bucket": STORAGE_BUCKET,
        "storage_path": object_key,
        "summary": summary[:400],
        "generated_by": "edupi_doc_studio",
        "generated_at": now_iso,
        **(extra_meta or {}),
    }

    # 3. Record in edupi.materials
    try:
        _http_req(
            f"{SUPABASE_LOCAL}/rest/v1/materials",
            headers=db_headers,
            data=json.dumps(
                {
                    "workspace_id": workspace_id,
                    "material_id": material_id,
                    "title": title[:180],
                    "kind": sanitize_material_kind(material_kind),
                    "subject": (subject or "")[:60] or None,
                    "class_id": (class_name or "")[:60] or None,
                    "relative_path": f"generated/{file_name}",
                    "source_hash": sha_str,
                    "storage_bucket": STORAGE_BUCKET,
                    "storage_object_key": object_key,
                    "intake_state": "accepted",
                    "metadata_revision": 1,
                    "metadata_history_count": 1,
                    "metadata_updated_at": now_iso,
                    "upload_verified_at": now_iso,
                    "material": meta_payload,
                    "external_send": False,
                },
                ensure_ascii=False,
            ).encode("utf-8"),
            method="POST",
            timeout=10.0,
        )
    except Exception as exc:
        log.warning("Insert edupi.materials failed (non-fatal): %s", exc)

    # 4. Record in edupi.artifacts
    try:
        _http_req(
            f"{SUPABASE_LOCAL}/rest/v1/artifacts",
            headers=db_headers,
            data=json.dumps(
                {
                    "workspace_id": workspace_id,
                    "artifact_id": artifact_id,
                    "title": title[:180],
                    "relative_path": f"generated/{file_name}",
                    "storage_bucket": STORAGE_BUCKET,
                    "storage_object_key": object_key,
                    "session_id": session_id or None,
                    "task_id": task_id or None,
                    "origin": "preparation",
                    "access": "read_only",
                    "sha256": sha_str,
                    "size_bytes": size_bytes,
                    "revision": 1,
                    "artifact": {
                        **meta_payload,
                        "material_id": material_id,
                        "signed_url": signed_url,
                    },
                    "external_send": False,
                },
                ensure_ascii=False,
            ).encode("utf-8"),
            method="POST",
            timeout=10.0,
        )
    except Exception as exc:
        log.warning("Insert edupi.artifacts failed (non-fatal): %s", exc)

    card_obj = {
        "id": artifact_id,
        "material_id": material_id,
        "title": title[:120],
        "file_name": file_name,
        "file_kind": file_kind,
        "mime_type": mime_type,
        "size_bytes": size_bytes,
        "storage_path": object_key,
        "signed_url": signed_url,
        "summary": summary[:160],
    }
    markdown_card = f"```edupi-file\n{json.dumps(card_obj, ensure_ascii=False)}\n```"

    return {
        "ok": True,
        "artifact_id": artifact_id,
        "material_id": material_id,
        "title": title,
        "file_name": file_name,
        "file_kind": file_kind,
        "mime_type": mime_type,
        "size_bytes": size_bytes,
        "size_label": format_size_label(size_bytes),
        "storage_bucket": STORAGE_BUCKET,
        "storage_path": object_key,
        "signed_url": signed_url,
        "sha256": sha_str,
        "markdown_card": markdown_card,
    }


# ============================================================================
# 1. Word (.docx) Generator
# ============================================================================

def _set_docx_run_font(run, font_name: str = "Microsoft YaHei", size_pt: float | None = None, bold: bool = False, color: tuple[int, int, int] | None = None):
    run.font.name = font_name
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:eastAsia"), font_name)
    rFonts.set(qn("w:ascii"), font_name)
    rFonts.set(qn("w:hAnsi"), font_name)
    if size_pt is not None:
        run.font.size = DocxPt(size_pt)
    if bold:
        run.bold = True
    if color is not None:
        run.font.color.rgb = DocxRGB(*color)


def _shade_docx_cell(cell, fill_hex: str):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill_hex)
    tcPr.append(shd)


def _add_docx_formatted_runs(p, text: str, size_pt: float = 10.5, base_color: tuple[int, int, int] = (34, 40, 49)):
    # Parse **bold** inline segments cleanly
    parts = re.split(r"(\*\*[^*]+\*\*)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            run = p.add_run(part[2:-2])
            _set_docx_run_font(run, size_pt=size_pt, bold=True, color=base_color)
        else:
            run = p.add_run(part)
            _set_docx_run_font(run, size_pt=size_pt, bold=False, color=base_color)


def _add_docx_table(doc: DocxDocument, headers: list[str], rows: list[list[str]]):
    cols = max(len(headers), max((len(r) for r in rows), default=0))
    if cols <= 0:
        return
    tbl = doc.add_table(rows=(1 if headers else 0) + len(rows), cols=cols)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.style = "Table Grid"
    row_idx = 0
    if headers:
        hdr_cells = tbl.rows[0].cells
        for c in range(cols):
            val = str(headers[c]) if c < len(headers) else ""
            hdr_cells[c].text = ""
            p = hdr_cells[c].paragraphs[0]
            p.paragraph_format.space_before = DocxPt(3)
            p.paragraph_format.space_after = DocxPt(3)
            run = p.add_run(val)
            _set_docx_run_font(run, size_pt=10, bold=True, color=(255, 255, 255))
            _shade_docx_cell(hdr_cells[c], "1E3A5F")
        row_idx = 1
    for idx, r in enumerate(rows):
        cells = tbl.rows[row_idx + idx].cells
        bg = "F7F8FA" if idx % 2 == 1 else "FFFFFF"
        for c in range(cols):
            val = str(r[c]) if c < len(r) else ""
            cells[c].text = ""
            p = cells[c].paragraphs[0]
            p.paragraph_format.space_before = DocxPt(2.5)
            p.paragraph_format.space_after = DocxPt(2.5)
            _add_docx_formatted_runs(p, val, size_pt=9.5)
            _shade_docx_cell(cells[c], bg)
    doc.add_paragraph().paragraph_format.space_after = DocxPt(4)


def _render_markdown_into_docx(doc: DocxDocument, md_text: str):
    lines = (md_text or "").replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        raw = lines[i]
        s = raw.strip()
        if not s:
            i += 1
            continue
        if s in ("---", "***", "___"):
            doc.add_page_break()
            i += 1
            continue
        # Markdown table detection
        if s.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip()):
            hdr = [c.strip() for c in s.strip("|").split("|")]
            i += 2
            tbl_rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                tbl_rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            _add_docx_table(doc, hdr, tbl_rows)
            continue
        if s.startswith("### "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(8)
            p.paragraph_format.space_after = DocxPt(3)
            run = p.add_run(s[4:].strip())
            _set_docx_run_font(run, size_pt=12, bold=True, color=(30, 58, 95))
            i += 1
            continue
        if s.startswith("## "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(12)
            p.paragraph_format.space_after = DocxPt(4)
            run = p.add_run(s[3:].strip())
            _set_docx_run_font(run, size_pt=13.5, bold=True, color=(194, 89, 56))
            i += 1
            continue
        if s.startswith("# "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(14)
            p.paragraph_format.space_after = DocxPt(6)
            run = p.add_run(s[2:].strip())
            _set_docx_run_font(run, size_pt=15.5, bold=True, color=(28, 36, 48))
            i += 1
            continue
        if s.startswith("> "):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = DocxInches(0.25)
            p.paragraph_format.space_before = DocxPt(3)
            p.paragraph_format.space_after = DocxPt(4)
            _add_docx_formatted_runs(p, s[2:].strip(), size_pt=10, base_color=(90, 98, 110))
            i += 1
            continue
        if re.match(r"^[-*•]\s+", s):
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_before = DocxPt(1.5)
            p.paragraph_format.space_after = DocxPt(2.5)
            _add_docx_formatted_runs(p, re.sub(r"^[-*•]\s+", "", s), size_pt=10.5)
            i += 1
            continue
        p = doc.add_paragraph()
        p.paragraph_format.space_before = DocxPt(1.5)
        p.paragraph_format.space_after = DocxPt(4)
        p.paragraph_format.line_spacing = 1.35
        _add_docx_formatted_runs(p, s, size_pt=10.5)
        i += 1


def build_docx_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "EduPi 教学文档").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    meta_line = str(body.get("meta_line") or "").strip()
    include_exam_header = bool(body.get("include_exam_header", False))
    markdown_body = str(body.get("content_markdown") or body.get("content") or "").strip()
    sections = body.get("sections") if isinstance(body.get("sections"), list) else []
    tables = body.get("tables") if isinstance(body.get("tables"), list) else []
    answer_key = str(body.get("answer_key") or "").strip()

    doc = DocxDocument()
    for sec in doc.sections:
        sec.page_width = DocxInches(8.27)   # A4
        sec.page_height = DocxInches(11.69)
        sec.top_margin = DocxInches(0.85)
        sec.bottom_margin = DocxInches(0.85)
        sec.left_margin = DocxInches(0.9)
        sec.right_margin = DocxInches(0.9)
        hdr = sec.header.paragraphs[0]
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hrun = hdr.add_run(f"EduPi 教学工作台 · {title[:36]}")
        _set_docx_run_font(hrun, size_pt=8.5, color=(140, 145, 155))

    # Title Block
    tp = doc.add_paragraph()
    tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    tp.paragraph_format.space_before = DocxPt(2)
    tp.paragraph_format.space_after = DocxPt(4)
    trun = tp.add_run(title)
    _set_docx_run_font(trun, size_pt=19, bold=True, color=(28, 36, 48))

    if subtitle:
        sp = doc.add_paragraph()
        sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        sp.paragraph_format.space_after = DocxPt(6)
        srun = sp.add_run(subtitle)
        _set_docx_run_font(srun, size_pt=11, color=(100, 108, 120))

    if meta_line:
        mp = doc.add_paragraph()
        mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        mp.paragraph_format.space_after = DocxPt(8)
        mrun = mp.add_run(meta_line)
        _set_docx_run_font(mrun, size_pt=9.5, color=(120, 126, 136))

    if include_exam_header:
        ep = doc.add_paragraph()
        ep.alignment = WD_ALIGN_PARAGRAPH.CENTER
        ep.paragraph_format.space_after = DocxPt(10)
        erun = ep.add_run("班级：____________    姓名：____________    学号：________    得分：________")
        _set_docx_run_font(erun, size_pt=10.5, bold=True, color=(40, 45, 55))

    if markdown_body:
        _render_markdown_into_docx(doc, markdown_body)

    for sec_obj in sections:
        if not isinstance(sec_obj, dict):
            continue
        heading = str(sec_obj.get("heading") or "").strip()
        if heading:
            hp = doc.add_paragraph()
            hp.paragraph_format.space_before = DocxPt(11)
            hp.paragraph_format.space_after = DocxPt(4)
            hrun = hp.add_run(heading)
            _set_docx_run_font(hrun, size_pt=13.5, bold=True, color=(194, 89, 56))
        sec_body = str(sec_obj.get("body") or sec_obj.get("content") or "").strip()
        if sec_body:
            _render_markdown_into_docx(doc, sec_body)
        bullets = sec_obj.get("bullets") if isinstance(sec_obj.get("bullets"), list) else []
        for b in bullets:
            bp = doc.add_paragraph(style="List Bullet")
            bp.paragraph_format.space_before = DocxPt(1.5)
            bp.paragraph_format.space_after = DocxPt(2.5)
            _add_docx_formatted_runs(bp, str(b), size_pt=10.5)
        sec_tbl = sec_obj.get("table")
        if isinstance(sec_tbl, dict):
            _add_docx_table(
                doc,
                [str(x) for x in (sec_tbl.get("headers") or [])],
                [[str(c) for c in row] for row in (sec_tbl.get("rows") or []) if isinstance(row, list)],
            )

    for tbl_obj in tables:
        if not isinstance(tbl_obj, dict):
            continue
        t_title = str(tbl_obj.get("title") or "").strip()
        if t_title:
            tp2 = doc.add_paragraph()
            tp2.paragraph_format.space_before = DocxPt(8)
            tp2.paragraph_format.space_after = DocxPt(3)
            _set_docx_run_font(tp2.add_run(t_title), size_pt=11.5, bold=True, color=(30, 58, 95))
        _add_docx_table(
            doc,
            [str(x) for x in (tbl_obj.get("headers") or [])],
            [[str(c) for c in row] for row in (tbl_obj.get("rows") or []) if isinstance(row, list)],
        )

    if answer_key:
        doc.add_page_break()
        ap = doc.add_paragraph()
        ap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        ap.paragraph_format.space_after = DocxPt(8)
        _set_docx_run_font(ap.add_run("参考答案与解析"), size_pt=16, bold=True, color=(30, 58, 95))
        _render_markdown_into_docx(doc, answer_key)

    buf = io.BytesIO()
    doc.save(buf)
    summary = f"Word 文档 · {len(sections) or 1} 部分" + ("（含独立参考答案页）" if answer_key else "")
    return buf.getvalue(), summary


# ============================================================================
# 2. PowerPoint (.pptx) 16:9 Teaching Courseware Generator
# ============================================================================

PPT_THEMES = {
    "warm_editorial": {
        "bg": (251, 249, 245),
        "card": (255, 255, 255),
        "ink": (28, 36, 48),
        "muted": (102, 110, 122),
        "accent": (194, 89, 56),
        "accent_dark": (30, 58, 95),
        "soft": (244, 236, 229),
    },
    "academy_navy": {
        "bg": (246, 248, 252),
        "card": (255, 255, 255),
        "ink": (22, 34, 56),
        "muted": (96, 108, 128),
        "accent": (27, 54, 93),
        "accent_dark": (196, 138, 42),
        "soft": (233, 239, 248),
    },
    "forest_chalk": {
        "bg": (244, 248, 245),
        "card": (255, 255, 255),
        "ink": (24, 46, 38),
        "muted": (88, 110, 102),
        "accent": (31, 91, 72),
        "accent_dark": (196, 106, 58),
        "soft": (228, 240, 234),
    },
}


def _set_pptx_bg(slide, rgb: tuple[int, int, int]):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = PptxRGB(*rgb)


def _set_pptx_font(run, size_pt: float, color: tuple[int, int, int], bold: bool = False):
    run.font.name = "Microsoft YaHei"
    run.font.size = PptxPt(size_pt)
    run.font.bold = bold
    run.font.color.rgb = PptxRGB(*color)


def _add_pptx_run(p, text: str, size_pt: float, color: tuple[int, int, int], bold: bool = False):
    r = p.add_run()
    r.text = str(text)
    _set_pptx_font(r, size_pt, color, bold=bold)
    return r


def _add_pptx_rect(slide, left, top, width, height, fill_rgb: tuple[int, int, int], line_rgb: tuple[int, int, int] | None = None):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    shape.adjustments[0] = 0.04
    shape.fill.solid()
    shape.fill.fore_color.rgb = PptxRGB(*fill_rgb)
    if line_rgb is not None:
        shape.line.color.rgb = PptxRGB(*line_rgb)
        shape.line.width = PptxPt(1)
    else:
        shape.line.fill.background()
    return shape


def _add_pptx_slide_footer(slide, theme: dict, idx: int, total: int, deck_title: str):
    tb = slide.shapes.add_textbox(PptxInches(0.65), PptxInches(7.02), PptxInches(9.5), PptxInches(0.32))
    p = tb.text_frame.paragraphs[0]
    _add_pptx_run(p, f"EduPi 教学课件 · {deck_title[:32]}", 10, theme["muted"])

    nb = slide.shapes.add_textbox(PptxInches(11.4), PptxInches(7.02), PptxInches(1.3), PptxInches(0.32))
    np_ = nb.text_frame.paragraphs[0]
    np_.alignment = PP_ALIGN.RIGHT
    _add_pptx_run(np_, f"{idx} / {total}", 10, theme["muted"], bold=True)


def build_pptx_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "EduPi 教学课件").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    author_line = str(body.get("author") or body.get("meta_line") or "").strip()
    theme_key = str(body.get("theme") or "warm_editorial").strip()
    theme = PPT_THEMES.get(theme_key, PPT_THEMES["warm_editorial"])
    raw_slides = body.get("slides") if isinstance(body.get("slides"), list) else []

    prs = Presentation()
    prs.slide_width = PptxInches(13.333)
    prs.slide_height = PptxInches(7.5)
    blank = prs.slide_layouts[6]

    total_slides = 1 + len(raw_slides)

    # Cover Slide
    cover = prs.slides.add_slide(blank)
    _set_pptx_bg(cover, theme["bg"])
    # Left architectural accent strip
    bar = cover.shapes.add_shape(MSO_SHAPE.RECTANGLE, PptxInches(0), PptxInches(0), PptxInches(0.35), PptxInches(7.5))
    bar.fill.solid()
    bar.fill.fore_color.rgb = PptxRGB(*theme["accent"])
    bar.line.fill.background()

    # Soft decorative card on right
    deco = _add_pptx_rect(cover, PptxInches(0.85), PptxInches(1.35), PptxInches(11.6), PptxInches(4.75), theme["card"], (232, 228, 220))
    deco.shadow.inherit = False

    badge = _add_pptx_rect(cover, PptxInches(1.35), PptxInches(1.85), PptxInches(2.3), PptxInches(0.42), theme["soft"])
    bp = badge.text_frame.paragraphs[0]
    bp.alignment = PP_ALIGN.CENTER
    _add_pptx_run(bp, "EDUPI 教学课件", 12, theme["accent"], bold=True)

    tb = cover.shapes.add_textbox(PptxInches(1.35), PptxInches(2.5), PptxInches(10.6), PptxInches(1.8))
    tf = tb.text_frame
    tf.word_wrap = True
    p_title = tf.paragraphs[0]
    _add_pptx_run(p_title, title, 38, theme["ink"], bold=True)

    if subtitle:
        p_sub = tf.add_paragraph()
        p_sub.space_before = PptxPt(14)
        _add_pptx_run(p_sub, subtitle, 20, theme["muted"])

    meta = author_line or datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y年%m月%d日 · EduPi 智能备课")
    mb = cover.shapes.add_textbox(PptxInches(1.35), PptxInches(5.2), PptxInches(10.6), PptxInches(0.5))
    _add_pptx_run(mb.text_frame.paragraphs[0], meta, 14, theme["accent_dark"], bold=True)

    # Content Slides
    for s_idx, item in enumerate(raw_slides, start=2):
        if not isinstance(item, dict):
            continue
        slide = prs.slides.add_slide(blank)
        layout = str(item.get("layout") or "bullets").strip().lower()
        s_title = str(item.get("title") or f"第 {s_idx - 1} 部分").strip()
        s_sub = str(item.get("subtitle") or "").strip()
        notes = str(item.get("notes") or item.get("speaker_notes") or "").strip()

        if layout == "section":
            _set_pptx_bg(slide, theme["accent_dark"])
            num_box = slide.shapes.add_textbox(PptxInches(1.1), PptxInches(1.9), PptxInches(2.4), PptxInches(0.9))
            _add_pptx_run(num_box.text_frame.paragraphs[0], f"0{s_idx - 1}" if s_idx - 1 < 10 else str(s_idx - 1), 44, theme["accent"], bold=True)
            tbox = slide.shapes.add_textbox(PptxInches(1.1), PptxInches(2.9), PptxInches(11.0), PptxInches(2.0))
            tbox.text_frame.word_wrap = True
            _add_pptx_run(tbox.text_frame.paragraphs[0], s_title, 36, (255, 255, 255), bold=True)
            if s_sub:
                p2 = tbox.text_frame.add_paragraph()
                p2.space_before = PptxPt(14)
                _add_pptx_run(p2, s_sub, 18, (218, 224, 236))
        else:
            _set_pptx_bg(slide, theme["bg"])
            # Top accent pill + header
            pill = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, PptxInches(0.65), PptxInches(0.55), PptxInches(0.1), PptxInches(0.55))
            pill.fill.solid()
            pill.fill.fore_color.rgb = PptxRGB(*theme["accent"])
            pill.line.fill.background()

            htb = slide.shapes.add_textbox(PptxInches(0.9), PptxInches(0.45), PptxInches(11.6), PptxInches(0.75))
            htb.text_frame.word_wrap = True
            _add_pptx_run(htb.text_frame.paragraphs[0], s_title, 26, theme["ink"], bold=True)
            if s_sub:
                stb = slide.shapes.add_textbox(PptxInches(0.9), PptxInches(1.12), PptxInches(11.6), PptxInches(0.4))
                _add_pptx_run(stb.text_frame.paragraphs[0], s_sub, 13.5, theme["muted"])

            top_y = PptxInches(1.62 if s_sub else 1.35)
            body_h = PptxInches(5.15 if s_sub else 5.42)

            if layout == "two_column":
                left_card = _add_pptx_rect(slide, PptxInches(0.65), top_y, PptxInches(5.85), body_h, theme["card"], (230, 226, 218))
                right_card = _add_pptx_rect(slide, PptxInches(6.82), top_y, PptxInches(5.85), body_h, theme["card"], (230, 226, 218))
                for card, col_title, col_items in [
                    (left_card, str(item.get("left_title") or "要点一"), item.get("left_items") or []),
                    (right_card, str(item.get("right_title") or "要点二"), item.get("right_items") or []),
                ]:
                    tf = card.text_frame
                    tf.word_wrap = True
                    tf.margin_left = PptxInches(0.32)
                    tf.margin_right = PptxInches(0.28)
                    tf.margin_top = PptxInches(0.28)
                    p0 = tf.paragraphs[0]
                    _add_pptx_run(p0, col_title, 19, theme["accent"], bold=True)
                    for b in (col_items if isinstance(col_items, list) else [])[:6]:
                        pb = tf.add_paragraph()
                        pb.space_before = PptxPt(12)
                        _add_pptx_run(pb, f"•  {b}", 16, theme["ink"])
            elif layout == "table" and isinstance(item.get("table"), dict):
                tbl_data = item["table"]
                headers = [str(x) for x in (tbl_data.get("headers") or [])]
                rows = [[str(c) for c in r] for r in (tbl_data.get("rows") or []) if isinstance(r, list)]
                n_cols = max(len(headers), max((len(r) for r in rows), default=0))
                n_rows = (1 if headers else 0) + min(len(rows), 8)
                if n_cols > 0 and n_rows > 0:
                    shape = slide.shapes.add_table(n_rows, n_cols, PptxInches(0.65), top_y, PptxInches(12.02), min(body_h, PptxInches(0.65 * n_rows + 0.4)))
                    tbl = shape.table
                    r_offset = 0
                    if headers:
                        for c in range(n_cols):
                            cell = tbl.cell(0, c)
                            cell.fill.solid()
                            cell.fill.fore_color.rgb = PptxRGB(*theme["accent_dark"])
                            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
                            p = cell.text_frame.paragraphs[0]
                            _add_pptx_run(p, headers[c] if c < len(headers) else "", 14, (255, 255, 255), bold=True)
                        r_offset = 1
                    for r_i, row in enumerate(rows[:8]):
                        bg_c = theme["card"] if r_i % 2 == 0 else theme["soft"]
                        for c in range(n_cols):
                            cell = tbl.cell(r_offset + r_i, c)
                            cell.fill.solid()
                            cell.fill.fore_color.rgb = PptxRGB(*bg_c)
                            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
                            p = cell.text_frame.paragraphs[0]
                            _add_pptx_run(p, row[c] if c < len(row) else "", 13.5, theme["ink"])
            else:
                # Default bullets / quiz layout inside clean card
                card = _add_pptx_rect(slide, PptxInches(0.65), top_y, PptxInches(12.02), body_h, theme["card"], (230, 226, 218))
                tf = card.text_frame
                tf.word_wrap = True
                tf.margin_left = PptxInches(0.45)
                tf.margin_right = PptxInches(0.4)
                tf.margin_top = PptxInches(0.35)
                bullets = item.get("bullets") or item.get("items") or []
                if isinstance(bullets, str):
                    bullets = [x.strip() for x in bullets.split("\n") if x.strip()]
                first = True
                font_sz = 17.5 if len(bullets) <= 5 else 15.5
                for b_idx, b in enumerate(bullets[:8], start=1):
                    p = tf.paragraphs[0] if first else tf.add_paragraph()
                    first = False
                    p.space_before = PptxPt(0 if b_idx == 1 else 13)
                    prefix = f"{b_idx}.  " if layout == "quiz" else "▸  "
                    _add_pptx_run(p, prefix, font_sz, theme["accent"], bold=True)
                    _add_pptx_run(p, str(b), font_sz, theme["ink"])
                callout = str(item.get("callout") or "").strip()
                if callout:
                    pc = tf.add_paragraph()
                    pc.space_before = PptxPt(18)
                    _add_pptx_run(pc, f"💡 课堂提示：{callout}", 14.5, theme["accent_dark"], bold=True)

            _add_pptx_slide_footer(slide, theme, s_idx, total_slides, title)

        if notes:
            slide.notes_slide.notes_text_frame.text = notes

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue(), f"16:9 教学课件 · 共 {total_slides} 页"


# ============================================================================
# 3. Excel (.xlsx) Generator with Real Native Formulas
# ============================================================================

def _coerce_excel_cell(val: Any) -> Any:
    if isinstance(val, (int, float)):
        return val
    if val is None:
        return ""
    s = str(val).strip()
    if not s:
        return ""
    # Preserve Excel formulas verbatim!
    if s.startswith("="):
        return s
    # Convert clean numeric strings to real numbers so Excel formulas work
    if re.match(r"^-?\d+(\.\d+)?$", s) and not (len(s) > 1 and s.startswith("0") and not s.startswith("0.")):
        try:
            return int(s) if "." not in s else float(s)
        except ValueError:
            return s
    return s


def _display_width(text: str) -> float:
    w = 0.0
    for ch in str(text):
        w += 2.1 if ord(ch) > 127 else 1.05
    return w


def build_xlsx_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "EduPi 教学数据表").strip()
    raw_sheets = body.get("sheets") if isinstance(body.get("sheets"), list) and body.get("sheets") else None
    if not raw_sheets:
        raw_sheets = [
            {
                "name": str(body.get("sheet_name") or "数据表")[:28],
                "title": title,
                "headers": body.get("headers") or [],
                "rows": body.get("rows") or [],
                "include_summary_row": bool(body.get("include_summary_row", False)),
            }
        ]

    wb = Workbook()
    # Remove default sheet after creating ours
    first_sheet = True
    total_rows = 0

    thin = XlSide(style="thin", color="D8DCE3")
    border = XlBorder(left=thin, right=thin, top=thin, bottom=thin)
    hdr_fill = XlFill("solid", fgColor="1E3A5F")
    zebra_fill = XlFill("solid", fgColor="F6F8FB")
    sum_fill = XlFill("solid", fgColor="FDF1EC")
    title_font = XlFont(name="Microsoft YaHei", size=14, bold=True, color="1C2430")
    hdr_font = XlFont(name="Microsoft YaHei", size=10.5, bold=True, color="FFFFFF")
    body_font = XlFont(name="Microsoft YaHei", size=10, color="222831")
    sum_font = XlFont(name="Microsoft YaHei", size=10.5, bold=True, color="C25938")

    for idx, sh in enumerate(raw_sheets[:8]):
        if not isinstance(sh, dict):
            continue
        sh_name = re.sub(r"[\\/*?:\[\]]", "_", str(sh.get("name") or f"工作表{idx + 1}"))[:28] or f"Sheet{idx + 1}"
        ws = wb.active if first_sheet else wb.create_sheet(title=sh_name)
        ws.title = sh_name
        first_sheet = False

        headers = [str(h) for h in (sh.get("headers") or [])]
        rows = [r for r in (sh.get("rows") or []) if isinstance(r, list)]
        n_cols = max(len(headers), max((len(r) for r in rows), default=0), 1)
        sh_title = str(sh.get("title") or title).strip()

        # Row 1: Title banner
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=n_cols)
        tcell = ws.cell(row=1, column=1, value=sh_title)
        tcell.font = title_font
        tcell.alignment = XlAlignment(horizontal="left", vertical="center")
        ws.row_dimensions[1].height = 28

        # Row 2: Headers
        hdr_row = 2
        ws.row_dimensions[hdr_row].height = 24
        for c in range(1, n_cols + 1):
            val = headers[c - 1] if c - 1 < len(headers) else f"列{c}"
            cell = ws.cell(row=hdr_row, column=c, value=val)
            cell.font = hdr_font
            cell.fill = hdr_fill
            cell.border = border
            cell.alignment = XlAlignment(horizontal="center", vertical="center", wrap_text=True)

        # Data rows
        data_start = 3
        numeric_col_counts = [0] * n_cols
        for r_i, row in enumerate(rows):
            cur_r = data_start + r_i
            ws.row_dimensions[cur_r].height = 21
            for c in range(1, n_cols + 1):
                raw_v = row[c - 1] if c - 1 < len(row) else ""
                val = _coerce_excel_cell(raw_v)
                if isinstance(val, (int, float)):
                    numeric_col_counts[c - 1] += 1
                cell = ws.cell(row=cur_r, column=c, value=val)
                cell.font = body_font
                cell.border = border
                if r_i % 2 == 1:
                    cell.fill = zebra_fill
                is_num = isinstance(val, (int, float)) or (isinstance(val, str) and val.startswith("="))
                cell.alignment = XlAlignment(horizontal="right" if is_num else "left", vertical="center")
                if isinstance(val, float):
                    cell.number_format = "0.00"
        total_rows += len(rows)

        # Optional automatic formula summary row
        if sh.get("include_summary_row") and len(rows) > 0:
            sum_r = data_start + len(rows)
            ws.row_dimensions[sum_r].height = 23
            for c in range(1, n_cols + 1):
                cell = ws.cell(row=sum_r, column=c)
                cell.font = sum_font
                cell.fill = sum_fill
                cell.border = border
                if c == 1:
                    cell.value = "汇总 / 均值"
                    cell.alignment = XlAlignment(horizontal="center", vertical="center")
                elif numeric_col_counts[c - 1] >= max(1, len(rows) // 2):
                    col_ltr = get_column_letter(c)
                    cell.value = f"=AVERAGE({col_ltr}{data_start}:{col_ltr}{sum_r - 1})"
                    cell.number_format = "0.0"
                    cell.alignment = XlAlignment(horizontal="right", vertical="center")
                else:
                    cell.value = ""

        ws.freeze_panes = "A3"

        # Auto column widths (CJK-aware)
        for c in range(1, n_cols + 1):
            col_ltr = get_column_letter(c)
            max_w = _display_width(headers[c - 1] if c - 1 < len(headers) else "") + 4
            for r_i, row in enumerate(rows[:60]):
                if c - 1 < len(row):
                    v = row[c - 1]
                    s_v = str(v) if not (isinstance(v, str) and v.startswith("=")) else "0000.00"
                    max_w = max(max_w, _display_width(s_v) + 3)
            ws.column_dimensions[col_ltr].width = min(max(max_w, 10), 42)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), f"Excel 表格 · {len(wb.sheetnames)} 个工作表，{total_rows} 行数据"


# ============================================================================
# 4. Chinese A4 PDF + Real LaTeX Math Typesetting Generator
# ============================================================================

UNICODE_MATH_MAP = {
    r"\times": "×",
    r"\cdot": "·",
    r"\div": "÷",
    r"\pm": "±",
    r"\mp": "∓",
    r"\leq": "≤",
    r"\le": "≤",
    r"\geq": "≥",
    r"\ge": "≥",
    r"\neq": "≠",
    r"\ne": "≠",
    r"\approx": "≈",
    r"\equiv": "≡",
    r"\infty": "∞",
    r"\pi": "π",
    r"\alpha": "α",
    r"\beta": "β",
    r"\gamma": "γ",
    r"\delta": "δ",
    r"\Delta": "Δ",
    r"\theta": "θ",
    r"\lambda": "λ",
    r"\mu": "μ",
    r"\sigma": "σ",
    r"\omega": "ω",
    r"\angle": "∠",
    r"\triangle": "△",
    r"\perp": "⊥",
    r"\parallel": "∥",
    r"\because": "∵",
    r"\therefore": "∴",
    r"\rightarrow": "→",
    r"\Rightarrow": "⇒",
    r"\iff": "⇔",
    r"\in": "∈",
    r"\subset": "⊂",
    r"\cup": "∪",
    r"\cap": "∩",
    r"\degree": "°",
    r"^\circ": "°",
}


def _render_latex_block_png(latex_expr: str, font_size: int = 14, dpi: int = 260) -> tuple[bytes, float, float] | None:
    expr = latex_expr.strip()
    if not expr:
        return None
    # Strip outer delimiters if passed
    expr = re.sub(r"^(\$\$|\\\[|\$|\\\()", "", expr)
    expr = re.sub(r"(\$\$|\\\]|\$|\\\))$", "", expr).strip()
    if not expr:
        return None
    with MPL_LOCK:
        fig = None
        try:
            fig = plt.figure(figsize=(6.5, 0.9), dpi=dpi)
            fig.patch.set_alpha(0.0)
            ax = fig.add_axes([0, 0, 1, 1])
            ax.axis("off")
            ax.text(0.5, 0.5, f"${expr}$", fontsize=font_size, ha="center", va="center", color="#1C2430")
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=dpi, bbox_inches="tight", pad_inches=0.06, transparent=True)
            png_bytes = buf.getvalue()
            with PilImage.open(io.BytesIO(png_bytes)) as im:
                px_w, px_h = im.size
            # Convert pixels at `dpi` to PDF points (72 pt/in)
            pt_w = px_w * 72.0 / dpi
            pt_h = px_h * 72.0 / dpi
            return png_bytes, pt_w, pt_h
        except Exception as exc:
            log.warning("LaTeX mathtext render fallback for '%s': %s", expr[:60], exc)
            return None
        finally:
            if fig is not None:
                plt.close(fig)


def _xml_escape(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _inline_latex_to_readable(expr: str) -> str:
    s = expr.strip()
    # Handle simple \frac{a}{b} -> (a)/(b) for inline text
    s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", s)
    s = re.sub(r"\\sqrt\{([^{}]+)\}", r"√(\1)", s)
    for k, v in UNICODE_MATH_MAP.items():
        s = s.replace(k, v)
    s = re.sub(r"\^\{([^{}]+)\}", r"<sup>\1</sup>", s)
    s = re.sub(r"\^([0-9a-zA-Z])", r"<sup>\1</sup>", s)
    s = re.sub(r"_\{([^{}]+)\}", r"<sub>\1</sub>", s)
    s = re.sub(r"_([0-9a-zA-Z])", r"<sub>\1</sub>", s)
    s = s.replace("{", "").replace("}", "").replace("\\", "")
    return s


def _md_inline_to_rl(text: str) -> tuple[str, list[str]]:
    """Converts inline markdown (**bold**, $math$) to ReportLab XML and extracts complex inline LaTeX formulas."""
    complex_formulas: list[str] = []

    def repl_math(m: re.Match[str]) -> str:
        raw_expr = (m.group(1) or m.group(2) or "").strip()
        if any(tok in raw_expr for tok in (r"\frac", r"\sqrt", r"\sum", r"\int", r"\lim", r"\matrix", r"\begin")):
            complex_formulas.append(raw_expr)
        return f"<i>{_inline_latex_to_readable(_xml_escape(raw_expr))}</i>"

    escaped = _xml_escape(text)
    # Match $...$ or \(...\)
    escaped = re.sub(r"\$([^$\n]+?)\$|\\\((.+?)\\\)", repl_math, escaped)
    # Match **bold**
    escaped = re.sub(r"\*\*([^*]+?)\*\*", r"<b>\1</b>", escaped)
    return escaped, complex_formulas


def build_pdf_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "EduPi 教学讲义").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    meta_line = str(body.get("meta_line") or "").strip()
    include_exam_header = bool(body.get("include_exam_header", False))
    markdown_body = str(body.get("content_markdown") or body.get("content") or "").strip()
    answer_key = str(body.get("answer_key") or "").strip()

    font = CJK_FONT_NAME if CJK_FONT_NAME in pdfmetrics.getRegisteredFontNames() else "Helvetica"
    st_title = ParagraphStyle("EduTitle", fontName=font, fontSize=18, leading=24, alignment=TA_CENTER, textColor=rl_colors.HexColor("#1C2430"), spaceAfter=4)
    st_sub = ParagraphStyle("EduSub", fontName=font, fontSize=10.5, leading=15, alignment=TA_CENTER, textColor=rl_colors.HexColor("#666E7A"), spaceAfter=6)
    st_h1 = ParagraphStyle("EduH1", fontName=font, fontSize=14.5, leading=20, textColor=rl_colors.HexColor("#1C2430"), spaceBefore=12, spaceAfter=5)
    st_h2 = ParagraphStyle("EduH2", fontName=font, fontSize=12.5, leading=18, textColor=rl_colors.HexColor("#C25938"), spaceBefore=10, spaceAfter=4)
    st_h3 = ParagraphStyle("EduH3", fontName=font, fontSize=11, leading=16, textColor=rl_colors.HexColor("#1E3A5F"), spaceBefore=8, spaceAfter=3)
    st_body = ParagraphStyle("EduBody", fontName=font, fontSize=10.5, leading=16.5, alignment=TA_LEFT, textColor=rl_colors.HexColor("#222831"), spaceAfter=4)
    st_bullet = ParagraphStyle("EduBullet", fontName=font, fontSize=10.5, leading=16.5, leftIndent=14, firstLineIndent=-8, textColor=rl_colors.HexColor("#222831"), spaceAfter=3)
    st_quote = ParagraphStyle("EduQuote", fontName=font, fontSize=9.8, leading=15, leftIndent=14, textColor=rl_colors.HexColor("#545E6C"), backColor=rl_colors.HexColor("#F6F4EF"), borderPadding=6, spaceAfter=6)
    st_tbl = ParagraphStyle("EduTbl", fontName=font, fontSize=9.2, leading=13, textColor=rl_colors.HexColor("#222831"))
    st_tbl_h = ParagraphStyle("EduTblH", fontName=font, fontSize=9.5, leading=13, textColor=rl_colors.white)

    story: list[Any] = []
    math_rendered_count = 0
    max_img_w = 160 * mm

    def append_latex_image(expr: str):
        nonlocal math_rendered_count
        rendered = _render_latex_block_png(expr)
        if rendered:
            png_bytes, pt_w, pt_h = rendered
            scale = min(1.0, max_img_w / max(pt_w, 1.0))
            img = RLImage(io.BytesIO(png_bytes), width=pt_w * scale, height=pt_h * scale)
            img.hAlign = "CENTER"
            story.append(Spacer(1, 2 * mm))
            story.append(img)
            story.append(Spacer(1, 3 * mm))
            math_rendered_count += 1
        else:
            story.append(Paragraph(f"<i>{_inline_latex_to_readable(_xml_escape(expr))}</i>", st_quote))

    def append_markdown(md_text: str):
        # First normalize multiline $$ ... $$ blocks onto explicit markers
        normalized = (md_text or "").replace("\r\n", "\n")
        # Extract $$ ... $$ or \[ ... \] display blocks
        tokens = re.split(r"(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])", normalized)
        for tok in tokens:
            if not tok or not tok.strip():
                continue
            ts = tok.strip()
            if (ts.startswith("$$") and ts.endswith("$$")) or (ts.startswith(r"\[") and ts.endswith(r"\]")):
                append_latex_image(ts[2:-2])
                continue
            lines = tok.split("\n")
            i = 0
            while i < len(lines):
                s = lines[i].strip()
                if not s:
                    i += 1
                    continue
                if s in ("---", "***", "___"):
                    story.append(Spacer(1, 3 * mm))
                    i += 1
                    continue
                if s.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip()):
                    hdr = [c.strip() for c in s.strip("|").split("|")]
                    i += 2
                    trows = []
                    while i < len(lines) and lines[i].strip().startswith("|"):
                        trows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                        i += 1
                    ncols = max(len(hdr), max((len(r) for r in trows), default=0))
                    if ncols > 0:
                        data_grid = [[Paragraph(_md_inline_to_rl(hdr[c] if c < len(hdr) else "")[0], st_tbl_h) for c in range(ncols)]]
                        for r in trows:
                            data_grid.append([Paragraph(_md_inline_to_rl(r[c] if c < len(r) else "")[0], st_tbl) for c in range(ncols)])
                        col_w = (168 * mm) / ncols
                        tbl = RLTable(data_grid, colWidths=[col_w] * ncols, repeatRows=1)
                        tbl.setStyle(
                            RLTableStyle(
                                [
                                    ("BACKGROUND", (0, 0), (-1, 0), rl_colors.HexColor("#1E3A5F")),
                                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [rl_colors.white, rl_colors.HexColor("#F7F8FA")]),
                                    ("GRID", (0, 0), (-1, -1), 0.5, rl_colors.HexColor("#D8DCE3")),
                                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                                ]
                            )
                        )
                        story.append(Spacer(1, 2 * mm))
                        story.append(tbl)
                        story.append(Spacer(1, 3 * mm))
                    continue
                if s.startswith("### "):
                    story.append(Paragraph(_md_inline_to_rl(s[4:].strip())[0], st_h3))
                elif s.startswith("## "):
                    story.append(Paragraph(_md_inline_to_rl(s[3:].strip())[0], st_h2))
                elif s.startswith("# "):
                    story.append(Paragraph(_md_inline_to_rl(s[2:].strip())[0], st_h1))
                elif s.startswith("> "):
                    story.append(Paragraph(_md_inline_to_rl(s[2:].strip())[0], st_quote))
                elif re.match(r"^[-*•]\s+", s):
                    xml_s, extra_f = _md_inline_to_rl(re.sub(r"^[-*•]\s+", "", s))
                    story.append(Paragraph(f"•  {xml_s}", st_bullet))
                    for f_expr in extra_f[:2]:
                        append_latex_image(f_expr)
                else:
                    xml_s, extra_f = _md_inline_to_rl(s)
                    story.append(Paragraph(xml_s, st_body))
                    for f_expr in extra_f[:2]:
                        append_latex_image(f_expr)
                i += 1

    # Header block
    story.append(Paragraph(_xml_escape(title), st_title))
    if subtitle:
        story.append(Paragraph(_xml_escape(subtitle), st_sub))
    if meta_line:
        story.append(Paragraph(_xml_escape(meta_line), st_sub))
    if include_exam_header:
        story.append(
            Paragraph(
                "班级：____________    姓名：____________    学号：________    得分：________",
                ParagraphStyle("ExamHdr", parent=st_sub, textColor=rl_colors.HexColor("#1C2430"), spaceBefore=4, spaceAfter=8),
            )
        )
    story.append(Spacer(1, 3 * mm))

    append_markdown(markdown_body)

    if answer_key:
        story.append(PageBreak())
        story.append(Paragraph("参考答案与解析", st_title))
        story.append(Spacer(1, 3 * mm))
        append_markdown(answer_key)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=title,
        author="EduPi",
    )

    def draw_page_chrome(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont(font, 8.5)
        canvas.setFillColor(rl_colors.HexColor("#8C919B"))
        canvas.drawRightString(A4[0] - 20 * mm, A4[1] - 11 * mm, f"EduPi · {title[:28]}")
        canvas.drawCentredString(A4[0] / 2.0, 10 * mm, f"第 {doc_obj.page} 页")
        canvas.restoreState()

    doc.build(story, onFirstPage=draw_page_chrome, onLaterPages=draw_page_chrome)
    summary = f"A4 排版 PDF" + (f" · 含 {math_rendered_count} 处 LaTeX 高清公式" if math_rendered_count else "")
    return buf.getvalue(), summary


# ============================================================================
# 5. Image & Math/Data Chart (.png) Generator
# ============================================================================

SAFE_MATH_FUNCS = {
    "sin": np.sin,
    "cos": np.cos,
    "tan": np.tan,
    "abs": np.abs,
    "sqrt": np.sqrt,
    "exp": np.exp,
    "log": np.log,
    "log10": np.log10,
    "pi": math.pi,
    "e": math.e,
}


def _safe_eval_math_expr(expr: str, x_vals: np.ndarray) -> np.ndarray:
    cleaned = expr.strip().replace("^", "**")
    if cleaned.lower().startswith("y="):
        cleaned = cleaned[2:].strip()
    tree = ast.parse(cleaned, mode="eval")

    def _eval(node: ast.AST) -> Any:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.Name):
            if node.id == "x":
                return x_vals
            if node.id in SAFE_MATH_FUNCS:
                return SAFE_MATH_FUNCS[node.id]
            raise ValueError(f"Unsupported symbol: {node.id}")
        if isinstance(node, ast.UnaryOp):
            v = _eval(node.operand)
            if isinstance(node.op, ast.UAdd):
                return +v
            if isinstance(node.op, ast.USub):
                return -v
        if isinstance(node, ast.BinOp):
            l = _eval(node.left)
            r = _eval(node.right)
            if isinstance(node.op, ast.Add):
                return l + r
            if isinstance(node.op, ast.Sub):
                return l - r
            if isinstance(node.op, ast.Mult):
                return l * r
            if isinstance(node.op, ast.Div):
                return l / r
            if isinstance(node.op, ast.Pow):
                return np.power(l, r)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in SAFE_MATH_FUNCS:
            fn = SAFE_MATH_FUNCS[node.func.id]
            if callable(fn):
                return fn(*[_eval(a) for a in node.args])
        raise ValueError("Unsupported math expression")

    res = _eval(tree)
    if np.isscalar(res):
        return np.full_like(x_vals, float(res), dtype=float)
    return np.asarray(res, dtype=float)


def build_chart_png_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "教学数据图表").strip()
    chart_type = str(body.get("chart_type") or "bar").strip().lower()
    spec = body.get("chart_spec") if isinstance(body.get("chart_spec"), dict) else body
    palette = ["#C25938", "#1E3A5F", "#2F7A5E", "#D49B35", "#6B5CA5", "#3A86A8"]

    with MPL_LOCK:
        fig, ax = plt.subplots(figsize=(7.6, 4.8), dpi=200)
        fig.patch.set_facecolor("#FBF9F5")
        ax.set_facecolor("#FFFFFF")
        try:
            if chart_type in ("math", "math_function", "function"):
                exprs = spec.get("expressions") or spec.get("functions") or ["x**2 - 2*x - 3"]
                if isinstance(exprs, str):
                    exprs = [exprs]
                xr = spec.get("x_range") if isinstance(spec.get("x_range"), list) and len(spec.get("x_range")) == 2 else [-6, 6]
                x = np.linspace(float(xr[0]), float(xr[1]), 600)
                ax.spines["left"].set_position("zero")
                ax.spines["bottom"].set_position("zero")
                ax.spines["right"].set_color("none")
                ax.spines["top"].set_color("none")
                ax.grid(True, linestyle="--", alpha=0.35, color="#B8C0CC")
                for idx, ex in enumerate(exprs[:5]):
                    label = None
                    expr_str = ex
                    if isinstance(ex, dict):
                        expr_str = str(ex.get("expr") or ex.get("expression") or "")
                        label = str(ex.get("label") or expr_str)
                    else:
                        label = f"y = {expr_str}"
                    y = _safe_eval_math_expr(str(expr_str), x)
                    y = np.where(np.isfinite(y) & (np.abs(y) < 1e4), y, np.nan)
                    ax.plot(x, y, linewidth=2.4, color=palette[idx % len(palette)], label=label)
                # Optional annotated key points
                points = spec.get("points") if isinstance(spec.get("points"), list) else []
                for pt in points[:8]:
                    if isinstance(pt, dict) and "x" in pt and "y" in pt:
                        px, py = float(pt["x"]), float(pt["y"])
                        ax.scatter([px], [py], color="#C25938", s=45, zorder=5)
                        if pt.get("label"):
                            ax.annotate(str(pt["label"]), (px, py), textcoords="offset points", xytext=(6, 6), fontsize=9.5, color="#1C2430")
                if isinstance(spec.get("y_range"), list) and len(spec["y_range"]) == 2:
                    ax.set_ylim(float(spec["y_range"][0]), float(spec["y_range"][1]))
                ax.legend(frameon=True, facecolor="#FBF9F5", edgecolor="#E2DDD5", fontsize=10)
                ax.set_title(title, fontsize=14, fontweight="bold", color="#1C2430", pad=14)
            elif chart_type == "pie":
                labels = [str(l) for l in (spec.get("labels") or ["A", "B", "C"])]
                values = [float(v) for v in (spec.get("values") or [40, 35, 25])]
                ax.pie(values, labels=labels, autopct="%1.1f%%", startangle=140, colors=palette[: len(values)], textprops={"fontsize": 10.5, "color": "#1C2430"})
                ax.set_title(title, fontsize=14, fontweight="bold", color="#1C2430", pad=12)
            elif chart_type == "line":
                labels = [str(l) for l in (spec.get("labels") or [])]
                series = spec.get("series") if isinstance(spec.get("series"), list) else [{"name": title, "values": spec.get("values") or []}]
                x_idx = np.arange(len(labels)) if labels else None
                for idx, s_obj in enumerate(series[:5]):
                    vals = [float(v) for v in (s_obj.get("values") or [])]
                    xs = x_idx if (x_idx is not None and len(x_idx) == len(vals)) else np.arange(len(vals))
                    ax.plot(xs, vals, marker="o", linewidth=2.4, markersize=6, color=palette[idx % len(palette)], label=str(s_obj.get("name") or f"系列{idx + 1}"))
                    for x_i, y_i in zip(xs, vals):
                        ax.annotate(f"{y_i:g}", (x_i, y_i), textcoords="offset points", xytext=(0, 7), ha="center", fontsize=8.5, color="#4A5260")
                if labels:
                    ax.set_xticks(np.arange(len(labels)))
                    ax.set_xticklabels(labels, fontsize=10)
                ax.grid(True, axis="y", linestyle="--", alpha=0.4)
                if spec.get("y_label"):
                    ax.set_ylabel(str(spec["y_label"]), fontsize=10.5, color="#3A4250")
                if len(series) > 1:
                    ax.legend(frameon=True, facecolor="#FBF9F5")
                ax.set_title(title, fontsize=14, fontweight="bold", color="#1C2430", pad=12)
            else:
                # Default bar chart
                labels = [str(l) for l in (spec.get("labels") or ["项1", "项2", "项3"])]
                values = [float(v) for v in (spec.get("values") or [80, 92, 76])]
                bars = ax.bar(labels, values, color=[palette[i % len(palette)] for i in range(len(values))], width=0.56, edgecolor="none")
                for b in bars:
                    h = b.get_height()
                    ax.annotate(f"{h:g}", (b.get_x() + b.get_width() / 2.0, h), textcoords="offset points", xytext=(0, 5), ha="center", fontsize=9.5, fontweight="bold", color="#1C2430")
                ax.grid(True, axis="y", linestyle="--", alpha=0.38)
                ax.spines["top"].set_visible(False)
                ax.spines["right"].set_visible(False)
                if spec.get("y_label"):
                    ax.set_ylabel(str(spec["y_label"]), fontsize=10.5, color="#3A4250")
                ax.set_title(title, fontsize=14, fontweight="bold", color="#1C2430", pad=12)

            fig.tight_layout()
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=200, facecolor=fig.get_facecolor())
            return buf.getvalue(), f"高清教学图表 ({chart_type})"
        finally:
            plt.close(fig)


def build_ai_image_png_bytes(cfg: dict[str, str], body: dict[str, Any]) -> tuple[bytes, str]:
    api_key = cfg.get("OPENAI_REALTIME_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("云端尚未配置 AI 绘图密钥 (OPENAI_REALTIME_API_KEY)")
    prompt = str(body.get("prompt") or body.get("title") or "").strip()
    if not prompt:
        raise ValueError("缺少图片生成提示词 prompt")
    size = str(body.get("size") or "1024x1024").strip()
    if size not in ("1024x1024", "1536x1024", "1024x1536"):
        size = "1024x1024"

    last_err = None
    for model_id, extra in [
        ("gpt-image-1-mini", {"quality": "medium"}),
        ("gpt-image-1.5", {"quality": "medium"}),
        ("gpt-image-2", {}),
    ]:
        try:
            payload = {"model": model_id, "prompt": prompt[:3500], "n": 1, "size": size, **extra}
            raw = _http_req(
                "https://api.openai.com/v1/images/generations",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                data=json.dumps(payload).encode("utf-8"),
                method="POST",
                timeout=60.0,
            )
            parsed = json.loads(raw.decode("utf-8"))
            item = ((parsed.get("data") or [{}])[0]) if isinstance(parsed, dict) else {}
            if item.get("b64_json"):
                return base64.b64decode(item["b64_json"]), f"AI 教学配图 ({model_id})"
            if item.get("url"):
                img_bytes = _http_req(str(item["url"]), headers={}, method="GET", timeout=30.0)
                return img_bytes, f"AI 教学配图 ({model_id})"
        except Exception as exc:
            last_err = exc
            log.warning("OpenAI image model %s failed: %s", model_id, exc)
    raise RuntimeError(f"AI 图片生成失败：{last_err}")


# ============================================================================
# HTTP Server
# ============================================================================

def make_handler(cfg: dict[str, str]):
    svc_key = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")

    class StudioHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            log.info("%s " + fmt, self.address_string(), *args)

        def _send_json(self, code: int, obj: dict[str, Any]):
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _check_auth(self) -> bool:
            provided = (self.headers.get("X-EduPi-Service-Key") or "").strip()
            if not svc_key or not provided or not hmac.compare_digest(provided, svc_key):
                self._send_json(401, {"ok": False, "error": "Unauthorized"})
                return False
            return True

        def do_GET(self):
            if self.path.split("?")[0] == "/health":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "service": "edupi-doc-studio",
                        "cjk_font": os.path.exists(WQY_FONT_PATH),
                        "ai_image_ready": bool(cfg.get("OPENAI_REALTIME_API_KEY")),
                        "capabilities": ["docx", "pptx", "xlsx", "pdf_latex", "chart_png", "ai_image_png"],
                    },
                )
                return
            self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self):
            if not self._check_auth():
                return
            path = self.path.split("?")[0]
            try:
                clen = int(self.headers.get("Content-Length") or "0")
                if clen <= 0 or clen > 4 * 1024 * 1024:
                    self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
                    return
                body = json.loads(self.rfile.read(clen).decode("utf-8"))
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": f"Invalid JSON: {exc}"})
                return

            t0 = time.time()
            ws_id = str(body.get("workspace_id") or "").strip()
            session_id = str(body.get("session_id") or "").strip() or None
            task_id = str(body.get("task_id") or "").strip() or None
            title = str(body.get("title") or "EduPi 教学文件").strip()[:120]
            subject = str(body.get("subject") or "").strip() or None
            class_name = str(body.get("class_name") or "").strip() or None

            try:
                if path == "/generate/docx":
                    raw_bytes, summary = build_docx_bytes(body)
                    ext = "docx"
                    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    fkind = "word"
                    mkind = str(body.get("material_kind") or ("assessment" if body.get("include_exam_header") else "lesson_note"))
                elif path == "/generate/pptx":
                    raw_bytes, summary = build_pptx_bytes(body)
                    ext = "pptx"
                    mime = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    fkind = "ppt"
                    mkind = "lesson_note"
                elif path == "/generate/xlsx":
                    raw_bytes, summary = build_xlsx_bytes(body)
                    ext = "xlsx"
                    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    fkind = "excel"
                    mkind = "classroom_record"
                elif path == "/generate/pdf":
                    raw_bytes, summary = build_pdf_bytes(body)
                    ext = "pdf"
                    mime = "application/pdf"
                    fkind = "pdf"
                    mkind = str(body.get("material_kind") or ("assessment" if body.get("include_exam_header") else "worksheet"))
                elif path == "/generate/image":
                    mode = str(body.get("mode") or "chart").strip().lower()
                    if mode == "ai":
                        raw_bytes, summary = build_ai_image_png_bytes(cfg, body)
                    else:
                        raw_bytes, summary = build_chart_png_bytes(body)
                    ext = "png"
                    mime = "image/png"
                    fkind = "image"
                    mkind = "worksheet"
                else:
                    self._send_json(404, {"ok": False, "error": f"Unknown endpoint: {path}"})
                    return

                fname = safe_display_filename(str(body.get("file_name") or title), ext)
                res = upload_and_record_asset(
                    cfg,
                    workspace_id=ws_id,
                    session_id=session_id,
                    task_id=task_id,
                    title=title,
                    file_name=fname,
                    ext=ext,
                    mime_type=mime,
                    file_kind=fkind,
                    material_kind=mkind,
                    content_bytes=raw_bytes,
                    summary=summary,
                    subject=subject,
                    class_name=class_name,
                )
                res["ms"] = int((time.time() - t0) * 1000)
                log.info("Generated %s (%s, %d bytes, %dms) ws=%s", fkind, fname, len(raw_bytes), res["ms"], ws_id[:8])
                self._send_json(200, res)
            except Exception as exc:
                log.exception("Generation failed at %s", path)
                self._send_json(500, {"ok": False, "error": str(exc)[:300]})
            finally:
                gc.collect()

    return StudioHandler


def detect_docker_bridge_ip() -> str | None:
    try:
        out = subprocess.check_output(
            ["docker", "inspect", "supabase_edge_runtime_edupi-desktop", "--format", "{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}"],
            text=True,
            timeout=5,
        ).strip()
        if re.match(r"^\d+\.\d+\.\d+\.\d+$", out):
            return out
    except Exception:
        pass
    return None


def main():
    init_cjk_fonts()
    cfg = load_runtime_config()
    handler_cls = make_handler(cfg)

    bind_hosts = ["127.0.0.1"]
    bridge_ip = os.environ.get("DOC_STUDIO_BRIDGE_IP") or detect_docker_bridge_ip()
    if bridge_ip and bridge_ip not in bind_hosts:
        bind_hosts.append(bridge_ip)

    servers: list[ThreadingHTTPServer] = []
    threads: list[threading.Thread] = []
    for host in bind_hosts:
        try:
            srv = ThreadingHTTPServer((host, PORT), handler_cls)
            srv.daemon_threads = True
            servers.append(srv)
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            threads.append(t)
            log.info("EduPi Document & Multimodal Studio listening on http://%s:%d", host, PORT)
        except Exception as exc:
            log.warning("Could not bind %s:%d: %s", host, PORT, exc)

    if not servers:
        log.error("No listeners started, exiting.")
        sys.exit(1)

    stop = threading.Event()

    def _sig(_s, _f):
        stop.set()

    signal.signal(signal.SIGINT, _sig)
    signal.signal(signal.SIGTERM, _sig)

    while not stop.is_set():
        stop.wait(1.0)
    for srv in servers:
        srv.shutdown()


if __name__ == "__main__":
    main()
