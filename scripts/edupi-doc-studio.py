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
from concurrent.futures import ThreadPoolExecutor, as_completed
import datetime
import gc
import hashlib
import hmac
import io
import ipaddress
import json
import logging
import math
import os
import re
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

# Force headless Agg backend before importing pyplot
import matplotlib

matplotlib.use("Agg")
import matplotlib.font_manager as fm
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
from matplotlib.path import Path as MplPath
import numpy as np
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches as DocxInches
from docx.shared import Pt as DocxPt
from docx.shared import RGBColor as DocxRGB
from openpyxl import Workbook, load_workbook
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
from pypdf import PdfReader, PdfWriter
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
# 6. Full-Format Document Parser (Word / Excel / PPT / PDF / Text)
# ============================================================================

def _download_storage_object(cfg: dict[str, str], workspace_id: str, storage_path: str) -> bytes:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc:
        raise RuntimeError("Missing SUPABASE_SERVICE_ROLE_KEY")
    clean = (storage_path or "").strip().lstrip("/")
    if not workspace_id or not clean.startswith(f"{workspace_id}/") or ".." in clean:
        raise ValueError("非法的存储路径或跨工作区访问被拒绝")
    url = f"{SUPABASE_LOCAL}/storage/v1/object/{STORAGE_BUCKET}/{urllib.parse.quote(clean, safe='/')}"
    return _http_req(
        url,
        headers={"apikey": svc, "Authorization": f"Bearer {svc}"},
        method="GET",
        timeout=20.0,
    )


def _lookup_material_storage(cfg: dict[str, str], workspace_id: str, material_id: str) -> tuple[str, str]:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    q_ws = urllib.parse.quote(workspace_id)
    q_mid = urllib.parse.quote(material_id)
    raw = _http_req(
        f"{SUPABASE_LOCAL}/rest/v1/materials?select=storage_object_key,title,relative_path,material&workspace_id=eq.{q_ws}&material_id=eq.{q_mid}&limit=1",
        headers={
            "apikey": svc,
            "Authorization": f"Bearer {svc}",
            "Accept-Profile": "edupi",
        },
        method="GET",
        timeout=8.0,
    )
    rows = json.loads(raw.decode("utf-8"))
    if not rows:
        raise ValueError(f"未找到材料记录：{material_id}")
    row = rows[0]
    key = str(row.get("storage_object_key") or "").strip()
    if not key:
        raise ValueError("该材料未关联可下载的存储文件")
    meta = row.get("material") if isinstance(row.get("material"), dict) else {}
    fname = str(meta.get("file_name") or os.path.basename(str(row.get("relative_path") or "")) or row.get("title") or "document")
    return key, fname


def _decode_text_smart(raw_bytes: bytes) -> str:
    for enc in ("utf-8", "utf-8-sig", "gb18030", "gbk", "latin-1"):
        try:
            return raw_bytes.decode(enc)
        except Exception:
            continue
    return raw_bytes.decode("utf-8", "replace")


def parse_document_bytes(file_name: str, raw_bytes: bytes) -> dict[str, Any]:
    lower = (file_name or "").lower()
    ext = os.path.splitext(lower)[1].lstrip(".")
    # Sniff magic bytes when filename lacks extension
    if not ext:
        if raw_bytes.startswith(b"%PDF-"):
            ext = "pdf"
        elif raw_bytes.startswith(b"PK\x03\x04"):
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                names = set(zf.namelist())
                if any(n.startswith("word/") for n in names):
                    ext = "docx"
                elif any(n.startswith("ppt/") for n in names):
                    ext = "pptx"
                elif any(n.startswith("xl/") for n in names):
                    ext = "xlsx"

    parts: list[str] = []
    units_count = 1
    fmt = ext or "text"

    if ext == "docx":
        doc = DocxDocument(io.BytesIO(raw_bytes))
        for p in doc.paragraphs:
            t = p.text.strip()
            if t:
                style_name = (p.style.name or "").lower() if p.style else ""
                if "heading 1" in style_name:
                    parts.append(f"# {t}")
                elif "heading 2" in style_name:
                    parts.append(f"## {t}")
                elif "heading" in style_name:
                    parts.append(f"### {t}")
                else:
                    parts.append(t)
        for t_idx, tbl in enumerate(doc.tables, start=1):
            rows_md = []
            for r_i, row in enumerate(tbl.rows):
                cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                rows_md.append("| " + " | ".join(cells) + " |")
                if r_i == 0:
                    rows_md.append("| " + " | ".join(["---"] * len(cells)) + " |")
            if rows_md:
                parts.append(f"\n[表格 {t_idx}]\n" + "\n".join(rows_md))
        units_count = max(1, len(doc.paragraphs))
    elif ext == "xlsx":
        wb_val = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        wb_frm = load_workbook(io.BytesIO(raw_bytes), data_only=False, read_only=True)
        units_count = len(wb_val.sheetnames)
        for sname in wb_val.sheetnames[:10]:
            ws_v = wb_val[sname]
            ws_f = wb_frm[sname]
            parts.append(f"## 工作表：{sname}")
            row_lines = []
            for r_i, (rv, rf) in enumerate(zip(ws_v.iter_rows(values_only=True), ws_f.iter_rows(values_only=True))):
                if r_i >= 180:
                    row_lines.append("...（已截断后续行）")
                    break
                cells = []
                non_empty = False
                for cv, cf in zip(rv[:20], rf[:20]):
                    val = cv if cv is not None else cf
                    s = "" if val is None else str(val).strip().replace("\n", " ")
                    if s:
                        non_empty = True
                    cells.append(s)
                if non_empty:
                    row_lines.append("| " + " | ".join(cells) + " |")
                    if len(row_lines) == 1:
                        row_lines.append("| " + " | ".join(["---"] * len(cells)) + " |")
            parts.append("\n".join(row_lines))
        wb_val.close()
        wb_frm.close()
    elif ext == "pptx":
        prs = Presentation(io.BytesIO(raw_bytes))
        units_count = len(prs.slides)
        for idx, slide in enumerate(prs.slides, start=1):
            slide_lines = [f"## 第 {idx} 页"]
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False):
                    txt = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                    if txt:
                        slide_lines.append(txt)
                if getattr(shape, "has_table", False):
                    tbl = shape.table
                    for r_i, row in enumerate(tbl.rows):
                        cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                        slide_lines.append("| " + " | ".join(cells) + " |")
                        if r_i == 0:
                            slide_lines.append("| " + " | ".join(["---"] * len(cells)) + " |")
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                nt = slide.notes_slide.notes_text_frame.text.strip()
                if nt:
                    slide_lines.append(f"> 演讲备注：{nt}")
            parts.append("\n".join(slide_lines))
    elif ext == "pdf":
        reader = PdfReader(io.BytesIO(raw_bytes))
        units_count = len(reader.pages)
        for idx, page in enumerate(reader.pages[:40], start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                parts.append(f"--- 第 {idx} 页 ---\n{txt}")
    elif ext in ("html", "htm"):
        soup = BeautifulSoup(_decode_text_smart(raw_bytes), "html.parser")
        for tag in soup(["script", "style", "noscript", "svg"]):
            tag.decompose()
        parts.append(soup.get_text("\n", strip=True))
    else:
        parts.append(_decode_text_smart(raw_bytes))

    full_text = "\n\n".join(p for p in parts if p).strip()
    max_chars = 24_000
    truncated = len(full_text) > max_chars
    return {
        "ok": True,
        "file_name": file_name,
        "format": fmt,
        "units_count": units_count,
        "char_count": len(full_text),
        "truncated": truncated,
        "extracted_text": full_text[:max_chars] if full_text else "（未能从该文件提取到可读文本，可能是纯扫描图片 PDF）",
    }


# ============================================================================
# 7. Sandboxed Python / SymPy / NumPy Verification & Data Compute Engine
# ============================================================================

ALLOWED_PY_MODULES = {
    "math",
    "statistics",
    "fractions",
    "decimal",
    "itertools",
    "collections",
    "datetime",
    "json",
    "re",
    "numpy",
    "sympy",
    "random",
}

FORBIDDEN_PY_NAMES = {
    "open",
    "exec",
    "eval",
    "compile",
    "__import__",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "input",
    "breakpoint",
    "memoryview",
    "os",
    "sys",
    "subprocess",
    "socket",
    "urllib",
    "http",
    "pathlib",
    "shutil",
    "ctypes",
    "importlib",
    "builtins",
    "__builtins__",
    "__subclasses__",
    "__bases__",
    "__mro__",
    "__class__",
    "__code__",
    "__globals__",
    "__loader__",
    "__spec__",
}


def _validate_sandbox_ast(code: str):
    if len(code) > 12_000:
        raise ValueError("代码长度超过限制（最大 12,000 字符）")
    tree = ast.parse(code, mode="exec")
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod not in ALLOWED_PY_MODULES:
                    raise ValueError(f"安全沙箱禁止导入模块：{root_mod}")
        elif isinstance(node, ast.ImportFrom):
            root_mod = (node.module or "").split(".")[0]
            if root_mod not in ALLOWED_PY_MODULES:
                raise ValueError(f"安全沙箱禁止导入模块：{root_mod}")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_PY_NAMES:
            raise ValueError(f"安全沙箱禁止使用标识符：{node.id}")
        elif isinstance(node, ast.Attribute) and (node.attr.startswith("__") or node.attr in FORBIDDEN_PY_NAMES):
            raise ValueError(f"安全沙箱禁止访问属性：{node.attr}")


SANDBOX_RUNNER_SCRIPT = r"""
import collections, datetime, decimal, fractions, io, itertools, json, math, random, re, resource, statistics, sys
import numpy as np
import sympy as sp

try:
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
except Exception:
    pass

payload = json.loads(sys.stdin.read())
code = payload.get("code", "")

SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "bin": bin, "bool": bool, "chr": chr,
    "complex": complex, "dict": dict, "divmod": divmod, "enumerate": enumerate,
    "filter": filter, "float": float, "format": format, "frozenset": frozenset,
    "hex": hex, "int": int, "isinstance": isinstance, "len": len, "list": list,
    "map": map, "max": max, "min": min, "oct": oct, "ord": ord, "pow": pow,
    "print": print, "range": range, "repr": repr, "reversed": reversed,
    "round": round, "set": set, "slice": slice, "sorted": sorted, "str": str,
    "sum": sum, "tuple": tuple, "zip": zip, "True": True, "False": False, "None": None,
}
ALLOWED_MODS = {
    "math": math, "statistics": statistics, "fractions": fractions, "decimal": decimal,
    "itertools": itertools, "collections": collections, "datetime": datetime, "json": json,
    "re": re, "random": random, "numpy": np, "sympy": sp,
}
def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if root not in ALLOWED_MODS:
        raise ImportError(f"Module not allowed: {root}")
    return ALLOWED_MODS[root]
SAFE_BUILTINS["__import__"] = _safe_import

env = {
    "__builtins__": SAFE_BUILTINS,
    "math": math, "statistics": statistics, "fractions": fractions,
    "Fraction": fractions.Fraction, "Decimal": decimal.Decimal,
    "itertools": itertools, "collections": collections, "datetime": datetime,
    "json": json, "re": re, "random": random,
    "np": np, "numpy": np, "sp": sp, "sympy": sp,
}

buf = io.StringIO()
orig_stdout = sys.stdout
sys.stdout = buf
err_msg = None
try:
    exec(compile(code, "<edupi-sandbox>", "exec"), env, env)
except Exception as exc:
    err_msg = f"{type(exc).__name__}: {exc}"
finally:
    sys.stdout = orig_stdout

res_val = env.get("result")
res_str = None
if res_val is not None:
    try:
        res_str = json.dumps(res_val, ensure_ascii=False, default=str)[:4000]
    except Exception:
        res_str = str(res_val)[:4000]

print(json.dumps({
    "ok": err_msg is None,
    "stdout": buf.getvalue()[:8000],
    "result": res_str,
    "error": err_msg,
}, ensure_ascii=False))
"""


def run_sandboxed_python(code: str) -> dict[str, Any]:
    clean = (code or "").strip()
    if not clean:
        return {"ok": False, "error": "缺少待执行 Python 计算代码"}
    _validate_sandbox_ast(clean)
    t0 = time.time()
    proc = subprocess.run(
        [sys.executable, "-I", "-c", SANDBOX_RUNNER_SCRIPT],
        input=json.dumps({"code": clean}, ensure_ascii=False),
        capture_output=True,
        text=True,
        timeout=6.0,
        cwd=tempfile.gettempdir(),
        env={"PATH": "/usr/bin:/bin", "PYTHONNOUSERSITE": "1"},
    )
    elapsed_ms = int((time.time() - t0) * 1000)
    raw_out = (proc.stdout or "").strip()
    if not raw_out:
        return {
            "ok": False,
            "error": (proc.stderr or "沙箱无输出").strip()[:400],
            "elapsed_ms": elapsed_ms,
        }
    parsed = json.loads(raw_out.splitlines()[-1])
    parsed["elapsed_ms"] = elapsed_ms
    return parsed


# ============================================================================
# 8. SSRF-Safe Webpage & Article Full-Text Reader
# ============================================================================

def _assert_public_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("仅支持有效的 http/https 公开网页链接")
    host = parsed.hostname.lower()
    if host in ("localhost", "localhost.localdomain") or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError("禁止访问本地或内网地址")
    infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    if not infos:
        raise ValueError("无法解析目标域名")
    for info in infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError(f"安全限制：目标解析到内网或保留地址 ({ip_str})")
    return url


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _assert_public_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_webpage_content(raw_url: str) -> dict[str, Any]:
    url = _assert_public_url(raw_url)
    opener = urllib.request.build_opener(_SafeRedirectHandler())
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
    )
    with opener.open(req, timeout=12.0) as resp:
        final_url = resp.geturl()
        _assert_public_url(final_url)
        ctype = resp.headers.get("Content-Type") or ""
        raw_bytes = resp.read(2 * 1024 * 1024)

    if "text/plain" in ctype or "application/json" in ctype:
        text = _decode_text_smart(raw_bytes).strip()
        return {
            "ok": True,
            "url": final_url,
            "title": final_url,
            "description": "",
            "char_count": len(text),
            "content": text[:16_000],
        }

    html = _decode_text_smart(raw_bytes)
    soup = BeautifulSoup(html, "html.parser")
    title = (soup.title.string or "").strip() if soup.title and soup.title.string else ""
    meta_desc = ""
    desc_tag = soup.find("meta", attrs={"name": "description"}) or soup.find("meta", attrs={"property": "og:description"})
    if desc_tag and desc_tag.get("content"):
        meta_desc = str(desc_tag.get("content")).strip()

    for noise in soup(["script", "style", "noscript", "svg", "iframe", "nav", "footer", "aside", "form"]):
        noise.decompose()

    # Prefer main article container (WeChat mp.weixin.qq.com uses #js_content)
    container = (
        soup.find(id="js_content")
        or soup.find("article")
        or soup.find("main")
        or soup.body
        or soup
    )
    lines: list[str] = []
    seen = set()
    for el in container.find_all(["h1", "h2", "h3", "p", "li", "blockquote", "tr"]):
        txt = re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip()
        if len(txt) < 2 or txt in seen:
            continue
        seen.add(txt)
        if el.name == "h1":
            lines.append(f"# {txt}")
        elif el.name == "h2":
            lines.append(f"## {txt}")
        elif el.name == "h3":
            lines.append(f"### {txt}")
        elif el.name == "li":
            lines.append(f"- {txt}")
        else:
            lines.append(txt)

    content = "\n".join(lines).strip()
    if len(content) < 60:
        content = re.sub(r"\n{3,}", "\n\n", container.get_text("\n", strip=True)).strip()

    return {
        "ok": True,
        "url": final_url,
        "title": title[:180] or final_url,
        "description": meta_desc[:300],
        "char_count": len(content),
        "content": content[:16_000],
    }


# ============================================================================
# 9. Zero-Garbled Chinese Vector-Clean Diagram Generator (Mindmap / Flowchart / Timeline / Seating)
# ============================================================================

def _wrap_cjk(text: str, max_units: int = 16) -> str:
    s = str(text or "").strip()
    if not s:
        return ""
    lines = []
    cur = []
    units = 0.0
    for ch in s:
        if ch == "\n":
            lines.append("".join(cur))
            cur, units = [], 0.0
            continue
        u = 1.0 if ord(ch) > 127 else 0.55
        if units + u > max_units and cur:
            lines.append("".join(cur))
            cur, units = [ch], u
        else:
            cur.append(ch)
            units += u
    if cur:
        lines.append("".join(cur))
    return "\n".join(lines[:4])


def build_diagram_png_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "教学结构图").strip()
    dtype = str(body.get("diagram_type") or "mindmap").strip().lower()
    spec = body.get("spec") if isinstance(body.get("spec"), dict) else body
    palette = ["#C25938", "#1E3A5F", "#2F7A5E", "#B47B2B", "#6B5CA5", "#2B7A9B"]
    soft_palette = ["#FDF1EC", "#EEF3FA", "#ECF7F2", "#FDF6E7", "#F3F0FA", "#ECF6FA"]

    with MPL_LOCK:
        fig = None
        try:
            if dtype == "mindmap":
                root_label = str(spec.get("root") or title).strip()
                branches = spec.get("branches") if isinstance(spec.get("branches"), list) else []
                if not branches:
                    branches = [{"label": "核心概念", "children": ["要点一", "要点二"]}]
                branches = branches[:8]
                total_leaves = sum(max(1, len(b.get("children") or [])) for b in branches if isinstance(b, dict))
                fig_h = max(5.4, min(12.0, total_leaves * 0.72 + 1.8))
                fig, ax = plt.subplots(figsize=(11.5, fig_h), dpi=200)
                fig.patch.set_facecolor("#FBF9F5")
                ax.set_facecolor("#FBF9F5")
                ax.set_xlim(0, 100)
                ax.set_ylim(0, max(10, total_leaves * 10 + 14))
                ax.axis("off")

                top_y = max(10, total_leaves * 10 + 14)
                ax.text(50, top_y - 4.5, title, ha="center", va="center", fontsize=15, color="#1C2430", fontweight="bold")

                # Root node on left center
                root_y = (top_y - 10) / 2.0 + 2
                root_box = mpatches.FancyBboxPatch((3, root_y - 4.2), 20, 8.4, boxstyle="round,pad=0.6,rounding_size=1.8", facecolor="#1E3A5F", edgecolor="none")
                ax.add_patch(root_box)
                ax.text(13, root_y, _wrap_cjk(root_label, 9), ha="center", va="center", fontsize=12, color="#FFFFFF", fontweight="bold")

                cursor_y = top_y - 12.0
                for b_idx, br in enumerate(branches):
                    if not isinstance(br, dict):
                        continue
                    b_label = str(br.get("label") or f"分支{b_idx + 1}")
                    children = [str(c) for c in (br.get("children") or []) if str(c).strip()][:6]
                    span = max(1, len(children))
                    slot_h = span * 10.0
                    b_y = cursor_y - slot_h / 2.0 + 4.5
                    col = palette[b_idx % len(palette)]
                    soft = soft_palette[b_idx % len(soft_palette)]

                    # Smooth Bezier from root -> branch
                    path_rb = MplPath(
                        [(23.5, root_y), (29.5, root_y), (29.5, b_y), (35.5, b_y)],
                        [MplPath.MOVETO, MplPath.CURVE4, MplPath.CURVE4, MplPath.CURVE4],
                    )
                    ax.add_patch(mpatches.PathPatch(path_rb, facecolor="none", edgecolor=col, linewidth=2.2, alpha=0.85))

                    b_box = mpatches.FancyBboxPatch((35.5, b_y - 3.2), 22, 6.4, boxstyle="round,pad=0.5,rounding_size=1.4", facecolor=soft, edgecolor=col, linewidth=1.6)
                    ax.add_patch(b_box)
                    ax.text(46.5, b_y, _wrap_cjk(b_label, 10), ha="center", va="center", fontsize=11, color="#1C2430", fontweight="bold")

                    for c_i, ch_txt in enumerate(children):
                        c_y = cursor_y - c_i * 10.0 - 0.5
                        path_bc = MplPath(
                            [(58.0, b_y), (62.5, b_y), (62.5, c_y), (67.0, c_y)],
                            [MplPath.MOVETO, MplPath.CURVE4, MplPath.CURVE4, MplPath.CURVE4],
                        )
                        ax.add_patch(mpatches.PathPatch(path_bc, facecolor="none", edgecolor=col, linewidth=1.4, alpha=0.65))
                        c_box = mpatches.FancyBboxPatch((67.0, c_y - 3.0), 30, 6.0, boxstyle="round,pad=0.45,rounding_size=1.2", facecolor="#FFFFFF", edgecolor="#D8DCE3", linewidth=1.1)
                        ax.add_patch(c_box)
                        ax.text(82.0, c_y, _wrap_cjk(ch_txt, 15), ha="center", va="center", fontsize=9.8, color="#222831")

                    cursor_y -= slot_h
                summary = f"中文思维导图 · {len(branches)} 主分支"

            elif dtype == "flowchart":
                steps = spec.get("steps") or spec.get("nodes") or []
                if not isinstance(steps, list) or not steps:
                    steps = [{"label": "开始", "kind": "start"}, {"label": "核心步骤", "kind": "process"}, {"label": "总结", "kind": "end"}]
                steps = steps[:10]
                n = len(steps)
                fig_h = max(5.2, min(12.5, n * 1.18 + 1.5))
                fig, ax = plt.subplots(figsize=(8.6, fig_h), dpi=200)
                fig.patch.set_facecolor("#FBF9F5")
                ax.set_facecolor("#FBF9F5")
                top_y = n * 14 + 12
                ax.set_xlim(0, 100)
                ax.set_ylim(0, top_y)
                ax.axis("off")
                ax.text(50, top_y - 4.5, title, ha="center", va="center", fontsize=15, color="#1C2430", fontweight="bold")

                for idx, st in enumerate(steps):
                    st_obj = st if isinstance(st, dict) else {"label": str(st)}
                    lbl = str(st_obj.get("label") or f"步骤 {idx + 1}")
                    detail = str(st_obj.get("detail") or "").strip()
                    kind = str(st_obj.get("kind") or ("start" if idx == 0 else "end" if idx == n - 1 else "process")).lower()
                    cy = top_y - 13 - idx * 14
                    if kind in ("start", "end"):
                        fc, ec, tc = "#1E3A5F", "#1E3A5F", "#FFFFFF"
                        box = mpatches.FancyBboxPatch((22, cy - 3.6), 56, 7.2, boxstyle="round,pad=0.5,rounding_size=3.2", facecolor=fc, edgecolor=ec, linewidth=1.4)
                    elif kind == "decision":
                        fc, ec, tc = "#FDF1EC", "#C25938", "#1C2430"
                        box = mpatches.FancyBboxPatch((16, cy - 4.0), 68, 8.0, boxstyle="round,pad=0.5,rounding_size=1.2", facecolor=fc, edgecolor=ec, linewidth=1.8)
                    else:
                        fc, ec, tc = "#FFFFFF", "#CBD3DF", "#1C2430"
                        box = mpatches.FancyBboxPatch((16, cy - 4.0), 68, 8.0, boxstyle="round,pad=0.5,rounding_size=1.4", facecolor=fc, edgecolor=ec, linewidth=1.4)
                    ax.add_patch(box)
                    text_body = f"{lbl}\n{detail}" if detail else lbl
                    ax.text(50, cy, _wrap_cjk(text_body, 26), ha="center", va="center", fontsize=10.5, color=tc, fontweight="bold" if kind != "process" else "normal")
                    if idx < n - 1:
                        ax.annotate("", xy=(50, cy - 9.4), xytext=(50, cy - 4.3), arrowprops={"arrowstyle": "-|>", "color": "#C25938", "lw": 2.0})
                        edge_lbl = str(st_obj.get("next_label") or "").strip()
                        if edge_lbl:
                            ax.text(53, cy - 6.8, edge_lbl[:16], ha="left", va="center", fontsize=8.8, color="#C25938")
                summary = f"中文流程图 · {n} 个节点"

            elif dtype == "timeline":
                events = spec.get("events") or spec.get("items") or []
                if not isinstance(events, list) or not events:
                    events = [{"date": "阶段一", "title": "导入阶段", "detail": "梳理背景"}]
                events = events[:10]
                n = len(events)
                fig_h = max(5.2, min(12.5, n * 1.12 + 1.5))
                fig, ax = plt.subplots(figsize=(9.2, fig_h), dpi=200)
                fig.patch.set_facecolor("#FBF9F5")
                ax.set_facecolor("#FBF9F5")
                top_y = n * 13 + 12
                ax.set_xlim(0, 100)
                ax.set_ylim(0, top_y)
                ax.axis("off")
                ax.text(50, top_y - 4.5, title, ha="center", va="center", fontsize=15, color="#1C2430", fontweight="bold")

                # Vertical spine
                ax.plot([24, 24], [8, top_y - 11], color="#D6CEC2", linewidth=2.6, zorder=1)
                for idx, ev in enumerate(events):
                    ev_obj = ev if isinstance(ev, dict) else {"date": f"第{idx+1}步", "title": str(ev)}
                    dt = str(ev_obj.get("date") or f"节点 {idx + 1}")
                    et = str(ev_obj.get("title") or "")
                    det = str(ev_obj.get("detail") or "").strip()
                    cy = top_y - 13 - idx * 13
                    col = palette[idx % len(palette)]
                    ax.scatter([24], [cy], s=140, color=col, edgecolors="#FBF9F5", linewidths=2.0, zorder=3)
                    ax.text(20, cy, _wrap_cjk(dt, 9), ha="right", va="center", fontsize=10, color=col, fontweight="bold")
                    card = mpatches.FancyBboxPatch((29, cy - 4.2), 66, 8.4, boxstyle="round,pad=0.5,rounding_size=1.4", facecolor="#FFFFFF", edgecolor="#DCE1E8", linewidth=1.2)
                    ax.add_patch(card)
                    ax.text(32, cy + (1.3 if det else 0), _wrap_cjk(et, 28), ha="left", va="center", fontsize=11, color="#1C2430", fontweight="bold")
                    if det:
                        ax.text(32, cy - 2.0, _wrap_cjk(det, 34), ha="left", va="center", fontsize=9.2, color="#5C6674")
                summary = f"时间轴图示 · {n} 个节点"

            else:
                # Classroom seating chart
                seats = spec.get("seats") or []
                rows_n = int(spec.get("rows") or (len(seats) if isinstance(seats, list) and seats else 5))
                cols_n = int(spec.get("cols") or (max((len(r) for r in seats if isinstance(r, list)), default=6) if isinstance(seats, list) else 6))
                rows_n = max(1, min(10, rows_n))
                cols_n = max(1, min(10, cols_n))
                podium = str(spec.get("podium_label") or "讲台 / 黑板").strip()
                fig, ax = plt.subplots(figsize=(max(8.5, cols_n * 1.45), max(5.6, rows_n * 0.95 + 2.0)), dpi=200)
                fig.patch.set_facecolor("#FBF9F5")
                ax.set_facecolor("#FBF9F5")
                ax.set_xlim(0, cols_n * 14 + 6)
                ax.set_ylim(0, rows_n * 10 + 18)
                ax.axis("off")
                w_tot = cols_n * 14 + 6
                h_tot = rows_n * 10 + 18
                ax.text(w_tot / 2, h_tot - 3.5, title, ha="center", va="center", fontsize=15, color="#1C2430", fontweight="bold")
                pod = mpatches.FancyBboxPatch((w_tot * 0.28, h_tot - 11.5), w_tot * 0.44, 5.2, boxstyle="round,pad=0.3,rounding_size=1.2", facecolor="#1E3A5F", edgecolor="none")
                ax.add_patch(pod)
                ax.text(w_tot / 2, h_tot - 8.9, podium, ha="center", va="center", fontsize=11, color="#FFFFFF", fontweight="bold")

                for r in range(rows_n):
                    row_data = seats[r] if (isinstance(seats, list) and r < len(seats) and isinstance(seats[r], list)) else []
                    for c in range(cols_n):
                        cell = row_data[c] if c < len(row_data) else ""
                        nm = str(cell.get("name") if isinstance(cell, dict) else cell).strip()
                        tag = str(cell.get("tag") if isinstance(cell, dict) else "").strip()
                        x0 = 4 + c * 14
                        y0 = h_tot - 21 - r * 10
                        fc = "#FDF1EC" if tag else ("#FFFFFF" if nm else "#F2EFE9")
                        ec = "#C25938" if tag else "#D4DAE3"
                        desk = mpatches.FancyBboxPatch((x0, y0), 11.6, 7.2, boxstyle="round,pad=0.25,rounding_size=1.0", facecolor=fc, edgecolor=ec, linewidth=1.2)
                        ax.add_patch(desk)
                        ax.text(x0 + 5.8, y0 + (4.4 if tag else 3.6), nm or "空座", ha="center", va="center", fontsize=10.2, color="#1C2430" if nm else "#9AA3B0", fontweight="bold" if nm else "normal")
                        if tag:
                            ax.text(x0 + 5.8, y0 + 1.6, tag[:8], ha="center", va="center", fontsize=7.8, color="#C25938")
                summary = f"班级座位图 · {rows_n}行×{cols_n}列"

            fig.tight_layout(pad=0.4)
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=200, facecolor=fig.get_facecolor())
            return buf.getvalue(), summary
        finally:
            if fig is not None:
                plt.close(fig)


# ============================================================================
# 10. Teaching Audio (.mp3) Studio (English Listening / Chinese Reading / Dictation)
# ============================================================================

VALID_TTS_VOICES = {"alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"}


def _strip_id3v2(mp3_bytes: bytes) -> bytes:
    if len(mp3_bytes) > 10 and mp3_bytes[:3] == b"ID3":
        size = (
            ((mp3_bytes[6] & 0x7F) << 21)
            | ((mp3_bytes[7] & 0x7F) << 14)
            | ((mp3_bytes[8] & 0x7F) << 7)
            | (mp3_bytes[9] & 0x7F)
        )
        return mp3_bytes[10 + size :]
    return mp3_bytes


def build_audio_mp3_bytes(cfg: dict[str, str], body: dict[str, Any]) -> tuple[bytes, str]:
    api_key = cfg.get("OPENAI_REALTIME_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("云端尚未配置音频合成密钥 (OPENAI_REALTIME_API_KEY)")

    default_voice = str(body.get("voice") or "coral").strip().lower()
    if default_voice not in VALID_TTS_VOICES:
        default_voice = "coral"
    default_speed = float(body.get("speed") or 1.0)
    default_speed = max(0.7, min(1.3, default_speed))
    instructions = str(body.get("style_instructions") or "").strip()[:300]

    raw_segments = body.get("segments") if isinstance(body.get("segments"), list) and body.get("segments") else None
    if raw_segments:
        segments = []
        for seg in raw_segments[:12]:
            if isinstance(seg, dict) and str(seg.get("text") or "").strip():
                v = str(seg.get("voice") or default_voice).strip().lower()
                if v not in VALID_TTS_VOICES:
                    v = default_voice
                sp_val = max(0.7, min(1.3, float(seg.get("speed") or default_speed)))
                segments.append({"text": str(seg["text"]).strip()[:2000], "voice": v, "speed": sp_val})
    else:
        txt = str(body.get("text") or body.get("script") or "").strip()
        if not txt:
            raise ValueError("缺少音频朗读脚本 text 或 segments")
        segments = [{"text": txt[:4000], "voice": default_voice, "speed": default_speed}]

    if not segments:
        raise ValueError("音频分段内容为空")

    chunks: list[bytes] = []
    used_model = "tts-1"
    for idx, seg in enumerate(segments):
        last_err = None
        seg_bytes = None
        for model_id in ("gpt-4o-mini-tts", "tts-1"):
            try:
                payload: dict[str, Any] = {
                    "model": model_id,
                    "input": seg["text"],
                    "voice": seg["voice"],
                    "response_format": "mp3",
                    "speed": seg["speed"],
                }
                if model_id == "gpt-4o-mini-tts" and instructions:
                    payload["instructions"] = instructions
                seg_bytes = _http_req(
                    "https://api.openai.com/v1/audio/speech",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                    method="POST",
                    timeout=45.0,
                )
                used_model = model_id
                break
            except Exception as exc:
                last_err = exc
                log.warning("TTS model %s failed: %s", model_id, exc)
        if not seg_bytes:
            raise RuntimeError(f"语音合成失败：{last_err}")
        chunks.append(seg_bytes if idx == 0 else _strip_id3v2(seg_bytes))

    final_mp3 = b"".join(chunks)
    summary = f"教学音频 MP3 · {len(segments)} 段（{used_model}，语速 {default_speed:.2f}x）"
    return final_mp3, summary


# ============================================================================
# 11. Multi-File Bundler (.zip Lesson Pack & Merged Printable .pdf)
# ============================================================================

def _resolve_friendly_names(cfg: dict[str, str], workspace_id: str, storage_paths: list[str]) -> dict[str, str]:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    mapping: dict[str, str] = {}
    if not svc:
        return mapping
    try:
        q_ws = urllib.parse.quote(workspace_id)
        raw = _http_req(
            f"{SUPABASE_LOCAL}/rest/v1/artifacts?select=storage_object_key,title,artifact&workspace_id=eq.{q_ws}&order=updated_at.desc&limit=80",
            headers={"apikey": svc, "Authorization": f"Bearer {svc}", "Accept-Profile": "edupi"},
            method="GET",
            timeout=8.0,
        )
        for row in json.loads(raw.decode("utf-8")):
            k = str(row.get("storage_object_key") or "").strip()
            meta = row.get("artifact") if isinstance(row.get("artifact"), dict) else {}
            fn = str(meta.get("file_name") or "").strip()
            if k and fn:
                mapping[k] = fn
    except Exception:
        pass
    return mapping


def build_bundle_bytes(cfg: dict[str, str], workspace_id: str, body: dict[str, Any]) -> tuple[bytes, str, str, str, str]:
    mode = str(body.get("mode") or "zip").strip().lower()
    raw_paths = body.get("storage_paths") if isinstance(body.get("storage_paths"), list) else []
    paths = [str(p).strip() for p in raw_paths if str(p).strip()][:16]
    if not paths:
        raise ValueError("缺少待打包的文件列表 storage_paths")

    name_map = _resolve_friendly_names(cfg, workspace_id, paths)
    downloaded: list[tuple[str, bytes]] = []
    used_names: set[str] = set()
    for idx, spath in enumerate(paths, start=1):
        data = _download_storage_object(cfg, workspace_id, spath)
        base_name = name_map.get(spath) or os.path.basename(spath)
        # Ensure unique entry names inside zip
        final_name = base_name
        if final_name in used_names:
            stem, ext = os.path.splitext(base_name)
            final_name = f"{stem}_{idx}{ext}"
        used_names.add(final_name)
        downloaded.append((final_name, data))

    if mode == "merge_pdf":
        writer = PdfWriter()
        merged_count = 0
        for fname, data in downloaded:
            if data.startswith(b"%PDF-"):
                rdr = PdfReader(io.BytesIO(data))
                for p in rdr.pages:
                    writer.add_page(p)
                merged_count += 1
            elif data.startswith(b"\x89PNG") or data.startswith(b"\xff\xd8\xff"):
                # Convert PNG/JPG image into crisp A4 PDF page
                img_buf = io.BytesIO()
                with PilImage.open(io.BytesIO(data)) as im:
                    pw, ph = im.size
                max_w, max_h = 170 * mm, 240 * mm
                scale = min(max_w / max(pw, 1), max_h / max(ph, 1))
                doc = SimpleDocTemplate(img_buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm)
                rl_img = RLImage(io.BytesIO(data), width=pw * scale, height=ph * scale)
                rl_img.hAlign = "CENTER"
                doc.build([rl_img])
                rdr = PdfReader(io.BytesIO(img_buf.getvalue()))
                for p in rdr.pages:
                    writer.add_page(p)
                merged_count += 1
        if merged_count == 0:
            raise ValueError("合并 PDF 需要至少 1 份 PDF 或 PNG/JPG 图片文件（Word/PPT 请使用 mode='zip' 打包）")
        out_buf = io.BytesIO()
        writer.write(out_buf)
        return out_buf.getvalue(), f"合并打印版 PDF · 共 {merged_count} 份材料", "pdf", "application/pdf", "pdf"

    # Default: ZIP Lesson Pack
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fname, data in downloaded:
            zf.writestr(fname, data)
    return zip_buf.getvalue(), f"备课材料压缩包 · 共 {len(downloaded)} 份文件", "zip", "application/zip", "archive"


# ============================================================================
# M57: True Background Classroom Recording Processor (No 60s Edge Limit!)
#   1. Parallel OpenAI gpt-4o-mini-transcribe (whisper-1 / Qwen HTTP fallback)
#   2. Parallel AI Structured Analysis (Summary, Knowledge Points, Chapters,
#      Seewo-style Mind Map, Bloom/4MAT Questioning Analysis) + Transcript Polish
#   3. Live Postgres progress updates + Apple APNs Push on BOTH success & failure
# ============================================================================

CLASSROOM_JOBS_LOCK = threading.Lock()
CLASSROOM_ACTIVE_JOBS: set[str] = set()


def _patch_classroom_recording(
    cfg: dict[str, str],
    workspace_id: str,
    recording_id: str,
    fields: dict[str, Any],
) -> None:
    svc_key = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc_key or not workspace_id or not recording_id:
        return
    q_ws = urllib.parse.quote(workspace_id, safe="")
    q_rec = urllib.parse.quote(recording_id, safe="")
    url = f"{SUPABASE_LOCAL}/rest/v1/classroom_recordings?recording_id=eq.{q_rec}&workspace_id=eq.{q_ws}"
    headers = {
        "apikey": svc_key,
        "Authorization": f"Bearer {svc_key}",
        "Content-Type": "application/json",
        "Content-Profile": "edupi",
        "Accept-Profile": "edupi",
        "Prefer": "return=minimal",
    }
    try:
        _http_req(url, headers=headers, data=json.dumps(fields, ensure_ascii=False).encode("utf-8"), method="PATCH", timeout=15.0)
    except Exception as exc:
        log.warning("Patch classroom_recording %s failed: %s", recording_id[:8], exc)


def _notify_classroom_job_edge(
    cfg: dict[str, str],
    payload: dict[str, Any],
) -> None:
    svc_key = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    anon_key = cfg.get("SUPABASE_ANON_KEY", "") or svc_key
    if not svc_key:
        return
    url = f"{SUPABASE_LOCAL}/functions/v1/edupi-mobile-chat"
    headers = {
        "apikey": anon_key,
        "Authorization": f"Bearer {svc_key}",
        "X-EduPi-Service-Key": svc_key,
        "Content-Type": "application/json",
    }
    try:
        _http_req(
            url,
            headers=headers,
            data=json.dumps({"action": "classroom_job_notify", **payload}, ensure_ascii=False).encode("utf-8"),
            method="POST",
            timeout=25.0,
        )
    except Exception as exc:
        log.warning("classroom_job_notify failed: %s", exc)


def _build_multipart_form(fields: dict[str, str], file_field: str, file_name: str, file_bytes: bytes, content_type: str) -> tuple[bytes, str]:
    boundary = f"----EduPiBoundary{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(f"--{boundary}\r\n".encode("utf-8"))
        parts.append(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode("utf-8"))
        parts.append(f"{v}\r\n".encode("utf-8"))
    parts.append(f"--{boundary}\r\n".encode("utf-8"))
    parts.append(f'Content-Disposition: form-data; name="{file_field}"; filename="{file_name}"\r\n'.encode("utf-8"))
    parts.append(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
    parts.append(file_bytes)
    parts.append(b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _transcribe_slice_bytes(
    cfg: dict[str, str],
    audio_bytes: bytes,
    ext: str = "m4a",
    openai_key_override: str | None = None,
    qwen_key_override: str | None = None,
) -> tuple[str, str, str]:
    """Returns (transcript, model_used, last_error)."""
    if len(audio_bytes) < 512:
        return "", "", "切片字节过小"
    mime = "audio/mp4" if ext != "caf" else "audio/x-caf"
    fname = f"slice.{ext}"
    openai_key = (openai_key_override or cfg.get("OPENAI_REALTIME_API_KEY") or "").strip()
    last_err = ""

    if openai_key:
        for model in ("gpt-4o-mini-transcribe", "whisper-1"):
            try:
                body, ctype = _build_multipart_form(
                    {
                        "model": model,
                        "language": "zh",
                        "response_format": "json",
                        "prompt": "这是中国中小学课堂真实师生对话录音，请准确转写中文教学术语、数学物理公式口述与标点。",
                    },
                    "file",
                    fname,
                    audio_bytes,
                    mime,
                )
                raw = _http_req(
                    "https://api.openai.com/v1/audio/transcriptions",
                    headers={
                        "Authorization": f"Bearer {openai_key}",
                        "Content-Type": ctype,
                    },
                    data=body,
                    method="POST",
                    timeout=55.0,
                )
                parsed = json.loads(raw.decode("utf-8", errors="ignore"))
                txt = str(parsed.get("text") or "").strip()
                if txt:
                    return txt, model, ""
            except Exception as exc:
                last_err = f"{model}: {str(exc)[:140]}"
                log.warning("OpenAI slice ASR (%s) failed: %s", model, last_err)

    # Fallback: Qwen HTTP audio completion
    qwen_key = (qwen_key_override or cfg.get("QWEN_AUDIO_API_KEY") or "").strip()
    qwen_base = (cfg.get("QWEN_AUDIO_BASE_URL") or "").strip().rstrip("/")
    if qwen_key and qwen_base:
        try:
            b64_audio = base64.b64encode(audio_bytes).decode("ascii")
            q_body = {
                "model": "qwen-audio-turbo-latest",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "input_audio", "input_audio": {"data": f"data:{mime};base64,{b64_audio}", "format": ext}},
                            {"type": "text", "text": "请原样逐字转写这段中文课堂录音，加准确标点，不要任何总结或额外说明。"},
                        ],
                    }
                ],
                "temperature": 0.1,
            }
            raw = _http_req(
                f"{qwen_base}/chat/completions",
                headers={"Authorization": f"Bearer {qwen_key}", "Content-Type": "application/json"},
                data=json.dumps(q_body, ensure_ascii=False).encode("utf-8"),
                method="POST",
                timeout=55.0,
            )
            parsed = json.loads(raw.decode("utf-8", errors="ignore"))
            txt = str(((parsed.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
            if txt:
                return txt, "qwen-audio-turbo", ""
        except Exception as exc:
            last_err = last_err or f"qwen_asr: {str(exc)[:140]}"
            log.warning("Qwen HTTP slice ASR failed: %s", exc)

    return "", "", last_err or "云端转写模型未返回有效文本"


def _build_llm_candidates(llm_cfg: dict[str, Any], fallback_llm_cfg: dict[str, Any] | None = None) -> list[tuple[str, str, str]]:
    """Builds ordered (base_url, api_key, model_id) candidates with automatic DeepSeek alias & server-default fallback."""
    candidates: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str]] = set()

    def _add(burl: str, key: str, mid: str) -> None:
        b = (burl or "").strip().rstrip("/")
        k = (key or "").strip()
        m = (mid or "").strip()
        if not b or not k or not m:
            return
        if (b, m) in seen:
            return
        seen.add((b, m))
        candidates.append((b, k, m))

    def _add_cfg(c: dict[str, Any] | None) -> None:
        if not isinstance(c, dict):
            return
        b = str(c.get("base_url") or "").strip().rstrip("/")
        k = str(c.get("api_key") or "").strip()
        p = str(c.get("model_id") or "").strip()
        fb = str(c.get("fallback_model_id") or "").strip()
        if not b or not k:
            return
        if p == "group/coding-free" and fb and fb != p:
            _add(b, k, fb)
            _add(b, k, p)
        else:
            # DeepSeek official API uses deepseek-chat / deepseek-reasoner (not deepseek-flash)
            if "api.deepseek.com" in b.lower() and p.lower() in {"deepseek-flash", "deepseek-v3"}:
                _add(b, k, "deepseek-chat")
            _add(b, k, p)
            if fb and fb != p:
                _add(b, k, fb)
            if "api.deepseek.com" in b.lower() and p.lower() != "deepseek-chat":
                _add(b, k, "deepseek-chat")

    _add_cfg(llm_cfg)
    _add_cfg(fallback_llm_cfg)
    return candidates


def _call_chat_llm(
    llm_cfg: dict[str, Any],
    system_prompt: str,
    user_prompt: str,
    max_tokens: int = 2600,
    temperature: float = 0.25,
    timeout: float = 75.0,
    fallback_llm_cfg: dict[str, Any] | None = None,
) -> tuple[str, str]:
    candidates = _build_llm_candidates(llm_cfg, fallback_llm_cfg)
    if not candidates:
        raise RuntimeError("未配置可用的分析大模型密钥，请在设置→模型与密钥库检查")

    last_err = ""
    for base_url, api_key, model_id in candidates:
        try:
            raw = _http_req(
                f"{base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                    "User-Agent": "EduPi-Cloud-Runtime/2.0",
                },
                data=json.dumps(
                    {
                        "model": model_id,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "max_tokens": max_tokens,
                        "temperature": temperature,
                    },
                    ensure_ascii=False,
                ).encode("utf-8"),
                method="POST",
                timeout=timeout,
            )
            data = json.loads(raw.decode("utf-8", errors="ignore"))
            msg = ((data.get("choices") or [{}])[0].get("message") or {})
            content = str(msg.get("content") or "").strip()
            if content:
                return content, model_id
            # Record explicit empty-content reason instead of falling through silently!
            finish = str((data.get("choices") or [{}])[0].get("finish_reason") or "")
            last_err = f"{model_id}: 返回空正文(finish={finish or 'empty'})"
            log.warning("Classroom LLM returned empty content (%s): keys=%s", model_id, list(msg.keys()))
        except Exception as exc:
            last_err = f"{model_id}: {str(exc)[:160]}"
            log.warning("Classroom LLM call failed (%s): %s", model_id, last_err)
    raise RuntimeError(f"AI 总结与分析模型调用失败：{last_err or '模型服务暂不可用'}")


def _repair_unescaped_quotes_in_json(src: str) -> str:
    """Repairs unescaped ASCII double quotes emitted by Chinese LLMs inside JSON string values."""
    out: list[str] = []
    in_str = False
    escaped = False
    n = len(src)
    for i, ch in enumerate(src):
        if escaped:
            out.append(ch)
            escaped = False
            continue
        if ch == "\\" and in_str:
            out.append(ch)
            escaped = True
            continue
        if ch == '"':
            if not in_str:
                in_str = True
                out.append(ch)
            else:
                # Look ahead past whitespace: a real closing JSON quote is followed by : , } ] or end
                j = i + 1
                while j < n and src[j] in " \t\r\n":
                    j += 1
                if j >= n or src[j] in ":,}]":
                    in_str = False
                    out.append(ch)
                else:
                    # Interior unescaped quote inside Chinese string -> convert safely to 『/』 or escaped quote
                    out.append('\\"')
            continue
        if in_str and ch in "\r\n":
            out.append("\\n" if ch == "\n" else "")
            continue
        out.append(ch)
    return "".join(out)


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    s = (raw_text or "").strip()
    s = re.sub(r"<think>[\s\S]*?</think>", "", s, flags=re.IGNORECASE).strip()
    s = re.sub(r"^```(?:json)?\s*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s*```$", "", s).strip()

    def _try_parse(candidate: str) -> dict[str, Any] | None:
        repaired = _repair_unescaped_quotes_in_json(candidate)
        for attempt in (
            candidate,
            re.sub(r",\s*([}\]])", r"\1", candidate),
            repaired,
            re.sub(r",\s*([}\]])", r"\1", repaired),
        ):
            try:
                obj = json.loads(attempt, strict=False)
                if isinstance(obj, dict):
                    return obj
            except Exception:
                pass
        return None

    parsed = _try_parse(s)
    if parsed:
        return parsed
    start = s.find("{")
    end = s.rfind("}")
    if start >= 0 and end > start:
        parsed = _try_parse(s[start : end + 1])
        if parsed:
            return parsed
    log.warning("Could not parse classroom analysis JSON; head=%r", s[:240])
    return {}


def _polish_transcript_chunks(
    llm_cfg: dict[str, Any],
    raw_transcript: str,
    subject: str,
    lesson_title: str,
    fallback_llm_cfg: dict[str, Any] | None = None,
) -> str:
    txt = (raw_transcript or "").strip()
    if len(txt) < 30:
        return txt
    lines = txt.splitlines()
    chunks: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for ln in lines:
        if cur and cur_len + len(ln) > 3600:
            chunks.append("\n".join(cur))
            cur = [ln]
            cur_len = len(ln)
        else:
            cur.append(ln)
            cur_len += len(ln)
    if cur:
        chunks.append("\n".join(cur))

    sys_prompt = (
        f"你是专业的{subject or '中小学'}课堂逐字稿编辑。请把原始语音转写自动润色成清晰易读的课堂文稿：\n"
        "1. 严格保留每一段开头的 [MM:SS] 时间戳标记，不要删减实质教学内容与师生问答；\n"
        "2. 去除口头禅和无意义重复（如“嗯、啊、那个、就是说、对吧对吧”），修正学科同音错别字；\n"
        "3. 补充规范中文标点，按语义合理分段，让老师一眼读懂整节课讲了什么；\n"
        "4. 直接输出润色后的正文，禁止添加开场白、解释或 Markdown 代码块。"
    )

    polished_parts: list[str] = [""] * len(chunks)

    def _polish_one(idx: int, chunk_text: str) -> tuple[int, str]:
        try:
            out, _ = _call_chat_llm(
                llm_cfg,
                sys_prompt,
                f"课题：《{lesson_title}》（第 {idx + 1}/{len(chunks)} 部分）\n\n{chunk_text}",
                max_tokens=2600,
                temperature=0.2,
                timeout=65.0,
                fallback_llm_cfg=fallback_llm_cfg,
            )
            return idx, out.strip() or chunk_text
        except Exception:
            return idx, chunk_text

    with ThreadPoolExecutor(max_workers=min(3, len(chunks))) as pool:
        futs = [pool.submit(_polish_one, i, c) for i, c in enumerate(chunks[:8])]
        for fut in as_completed(futs):
            idx, res_txt = fut.result()
            polished_parts[idx] = res_txt
    if len(chunks) > 8:
        polished_parts.extend(chunks[8:])
    return "\n\n".join(p for p in polished_parts if p).strip()


def _compute_deterministic_metrics(duration_sec: int, transcript: str, acoustics: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    dur = max(1, int(duration_sec or acoustics.get("durationSec") or 60))
    clean_chars = re.sub(r"\[[0-9]{2}:[0-9]{2}\]|\s+|[，。！？、；：“”‘’（）()【】《》,.!?;:\-]", "", transcript or "")
    word_count = len(clean_chars)

    t_pct = int(acoustics.get("teacherSpeakPct") or 0)
    s_pct = int(acoustics.get("studentTurnPct") or 0)
    d_pct = int(acoustics.get("choralOrDiscussPct") or 0)
    q_pct = int(acoustics.get("silenceThinkPct") or 0)
    if t_pct + s_pct + d_pct + q_pct <= 0:
        # Infer sensible breakdown if acoustics was empty (e.g. recovered without live telemetry)
        t_pct, s_pct, d_pct, q_pct = 62, 16, 10, 12

    inter_pct = min(100, s_pct + d_pct)
    norm_sum = max(1, t_pct + inter_pct + q_pct)
    t_pct = round(t_pct * 100 / norm_sum)
    inter_pct = round(inter_pct * 100 / norm_sum)
    q_pct = max(0, 100 - t_pct - inter_pct)

    teacher_sec = max(1, round(dur * t_pct / 100))
    inter_sec = round(dur * inter_pct / 100)
    silence_sec = max(0, dur - teacher_sec - inter_sec)

    active_speak_sec = max(10, teacher_sec + round(inter_sec * 0.5))
    chars_per_sec = round(word_count / active_speak_sec, 1) if word_count > 0 else 0.0
    if chars_per_sec <= 0:
        pace_verdict = "待补充语音数据"
    elif chars_per_sec < 2.6:
        pace_verdict = "节奏偏舒缓（可适度紧凑过渡）"
    elif chars_per_sec <= 6.0:
        pace_verdict = "理想授课语速（3~6 字/秒）"
    else:
        pace_verdict = "语速偏快（重难点建议放慢停顿）"

    if t_pct >= 70:
        style = "讲授主导型"
    elif t_pct <= 35:
        style = "练习探究型"
    elif inter_pct >= 35:
        style = "对话互动型"
    else:
        style = "混合均衡型"

    speech_metrics = {
        "duration_sec": dur,
        "teacher_speak_sec": teacher_sec,
        "word_count": word_count,
        "chars_per_sec": chars_per_sec,
        "pace_verdict": pace_verdict,
        "wait_time_count": int(acoustics.get("waitTimeCount") or 0),
        "longest_monologue_sec": int(acoustics.get("longestTeacherMonologueSec") or 0),
    }
    time_distribution = {
        "teacher_pct": t_pct,
        "interaction_pct": inter_pct,
        "silence_pct": q_pct,
        "teacher_sec": teacher_sec,
        "interaction_sec": inter_sec,
        "silence_sec": silence_sec,
        "teaching_style": style,
        "timeline_bins": (acoustics.get("timelineBins") or [])[:95],
    }
    return speech_metrics, time_distribution


def _run_classroom_background_job(cfg: dict[str, str], payload: dict[str, Any]) -> None:
    ws_id = str(payload.get("workspace_id") or "").strip()
    rec_id = str(payload.get("recording_id") or "").strip()
    local_sid = str(payload.get("local_session_id") or "").strip()
    lesson_title = str(payload.get("lesson_title") or "课堂实录").strip()
    subject = str(payload.get("subject") or "学科").strip()
    class_name = str(payload.get("class_name") or "当前班级").strip()
    duration_sec = max(1, int(payload.get("duration_sec") or 60))
    acoustics = payload.get("acoustics") if isinstance(payload.get("acoustics"), dict) else {}
    slices = payload.get("audio_storage_paths") if isinstance(payload.get("audio_storage_paths"), list) else []
    existing_transcript = str(payload.get("existing_transcript") or "").strip()
    force_asr = bool(payload.get("force_asr"))
    llm_cfg = payload.get("llm_cfg") if isinstance(payload.get("llm_cfg"), dict) else {}
    fallback_llm_cfg = payload.get("fallback_llm_cfg") if isinstance(payload.get("fallback_llm_cfg"), dict) else None
    if not fallback_llm_cfg and cfg.get("EDUPI_CLOUD_LLM_API_KEY"):
        fallback_llm_cfg = {
            "base_url": (cfg.get("EDUPI_CLOUD_LLM_BASE_URL") or "https://api-magpie.intelliedu.cc/v1").rstrip("/"),
            "api_key": cfg.get("EDUPI_CLOUD_LLM_API_KEY") or "",
            "model_id": cfg.get("EDUPI_CLOUD_LLM_MODEL") or "group/coding-free",
            "fallback_model_id": cfg.get("EDUPI_CLOUD_LLM_FALLBACK_MODEL") or "group/coding-l1",
        }
    asr_key_override = str(payload.get("asr_api_key_override") or "").strip() or None
    asr_kind_override = str(payload.get("asr_kind_override") or "").strip().lower()
    teacher_profile = payload.get("teacher_profile") if isinstance(payload.get("teacher_profile"), dict) else {}
    classroom_standards = payload.get("classroom_standards") if isinstance(payload.get("classroom_standards"), list) else []

    t0 = time.time()
    try:
        # Phase 1: Per-slice High-Precision Cloud ASR
        ordered_slices = sorted(
            [s for s in slices if isinstance(s, dict) and str(s.get("path") or "").startswith(f"{ws_id}/")],
            key=lambda x: int(x.get("index") or 0),
        )[:45]

        transcript = existing_transcript
        asr_model_used = "ios_on_device" if len(transcript) >= 40 else ""
        dur_min = max(1.0, duration_sec / 60.0)
        needs_asr = bool(ordered_slices) and (
            force_asr or len(transcript) < 60 or (duration_sec >= 180 and (len(transcript) / dur_min) < 20)
        )

        if needs_asr:
            total = len(ordered_slices)
            _patch_classroom_recording(
                cfg,
                ws_id,
                rec_id,
                {
                    "review_status": "processing",
                    "processing_stage": f"云端高精度转写中（0 / {total} 段 · gpt-4o-mini-transcribe）",
                    "processing_progress": 10,
                    "asr_model": "gpt-4o-mini-transcribe",
                    "review_error": None,
                },
            )
            results: list[str] = [""] * total
            models_seen: list[str] = []
            errors_seen: list[str] = []
            done_count = 0
            done_lock = threading.Lock()

            def _asr_worker(pos: int, sl: dict[str, Any]) -> None:
                nonlocal done_count
                spath = str(sl.get("path") or "")
                ext = "caf" if spath.lower().endswith(".caf") else "m4a"
                try:
                    raw_audio = _download_storage_object(cfg, ws_id, spath)
                    txt, model_name, err_txt = _transcribe_slice_bytes(
                        cfg,
                        raw_audio,
                        ext=ext,
                        openai_key_override=asr_key_override if asr_kind_override == "openai" else None,
                        qwen_key_override=asr_key_override if asr_kind_override == "qwen" else None,
                    )
                    if not txt:
                        # Retry once on transient hiccup
                        txt, model_name, err_txt = _transcribe_slice_bytes(
                            cfg,
                            raw_audio,
                            ext=ext,
                            openai_key_override=asr_key_override if asr_kind_override == "openai" else None,
                            qwen_key_override=asr_key_override if asr_kind_override == "qwen" else None,
                        )
                    with done_lock:
                        if txt:
                            start_min = pos * 2
                            results[pos] = f"[{start_min:02d}:00] {txt}"
                            if model_name:
                                models_seen.append(model_name)
                        elif err_txt:
                            errors_seen.append(err_txt)
                except Exception as exc:
                    with done_lock:
                        errors_seen.append(str(exc)[:120])
                finally:
                    with done_lock:
                        done_count += 1
                        cur_done = done_count
                    pct = 10 + int(55 * cur_done / max(1, total))
                    _patch_classroom_recording(
                        cfg,
                        ws_id,
                        rec_id,
                        {
                            "processing_stage": f"云端高精度转写中（{cur_done} / {total} 段 · gpt-4o-mini-transcribe）",
                            "processing_progress": pct,
                        },
                    )

            with ThreadPoolExecutor(max_workers=3) as pool:
                futs = [pool.submit(_asr_worker, i, sl) for i, sl in enumerate(ordered_slices)]
                for f in as_completed(futs):
                    f.result()

            merged = "\n".join(r for r in results if r).strip()
            if merged:
                transcript = merged
                asr_model_used = models_seen[0] if models_seen else "gpt-4o-mini-transcribe"
                _patch_classroom_recording(
                    cfg,
                    ws_id,
                    rec_id,
                    {
                        "transcript": transcript[:40000],
                        "asr_source": asr_model_used,
                        "asr_model": asr_model_used,
                        "processing_stage": "云端转写完成，正在自动润色并生成思维图谱与课堂分析…",
                        "processing_progress": 68,
                    },
                )
            elif len(transcript) < 20:
                reason = errors_seen[0] if errors_seen else "录音中未检测到清晰人声或转写模型暂时不可用"
                raise RuntimeError(f"云端转写未提取到有效文字（{reason}）")

        if len(transcript) < 12:
            raise RuntimeError("当前录音暂无可用语音内容，请确认麦克风录入了清晰声音后重试")

        # Phase 2: 3-Way Parallel Structured Classroom Analysis (Seewo-Depth + Active School Standards) + Transcript Polishing
        _patch_classroom_recording(
            cfg,
            ws_id,
            rec_id,
            {
                "processing_stage": "正在并发生成 AI 总结、思维图谱、希沃全维分析与校本标准打分…",
                "processing_progress": 74,
            },
        )

        speech_metrics, time_distribution = _compute_deterministic_metrics(duration_sec, transcript, acoustics)
        adopted = teacher_profile.get("adopted_dimensions") or []
        dismissed = teacher_profile.get("dismissed_keys") or []
        total_min_int = max(1, int(round(duration_sec / 60.0)))

        # Pass 1: Core Overview + Mind Map + Behavior Timeline + PTA Process + Learning Pyramid + New Curriculum + Reconstruction
        core_sys = (
            "你是资深中小学学科教研专家与课堂智能反馈分析师（水准对标希沃课堂智能反馈完整报告，结合北师大/华东师大课堂分析模型）。\n"
            "严格遵守证据红线：所有结论、时间段、思维导图都必须 100% 源自真实课堂转写与声学指标，严禁编造视觉/摄像头画面数据（如举手人数、专注度等）！\n"
            "只输出合法 JSON（严禁输出 Markdown 代码块、严禁在中文字符串内部使用英文双引号 \"，引述请一律用「」）：\n"
            "{\n"
            '  "suggested_title": "基于本节真实内容的精准课题名（不超过20字）",\n'
            '  "narrative_summary": "2-3句专业真诚的课程总览与核心摘要（不超过150字）",\n'
            '  "knowledge_points": [{"title": "核心知识点名", "desc": "本节讲解要点（不超过48字）"}],\n'
            '  "chapters": [{"time_sec": 0, "time_label": "00:00", "title": "环节标题（不超过12字）", "summary": "本段核心（不超过42字）"}],\n'
            '  "mind_map": {\n'
            '    "root": "学科：本节核心主题（不超过16字）",\n'
            '    "branches": [\n'
            '      {"title": "1. 一级主干（不超过10字）", "children": ["二级要点1（不超过14字）", "二级要点2"]}\n'
            "    ]\n"
            "  },\n"
            '  "behavior_timeline": [\n'
            '    {"label": "教师讲授", "sec": 900, "segments": [{"start_min": 0, "end_min": 8}]},\n'
            '    {"label": "师生问答", "sec": 240, "segments": [{"start_min": 8, "end_min": 12}]},\n'
            '    {"label": "学生练习", "sec": 180, "segments": [{"start_min": 12, "end_min": 15}]},\n'
            '    {"label": "学生讨论", "sec": 0, "segments": []},\n'
            '    {"label": "自主学习", "sec": 0, "segments": []}\n'
            "  ],\n"
            '  "pta_model": [\n'
            '    {"label": "讲解教学", "sec": 600, "segments": [{"start_min": 0, "end_min": 10}]},\n'
            '    {"label": "交互教学", "sec": 240, "segments": []},\n'
            '    {"label": "探究学习", "sec": 0, "segments": []},\n'
            '    {"label": "巩固检测", "sec": 240, "segments": []},\n'
            '    {"label": "识记学习", "sec": 180, "segments": []},\n'
            '    {"label": "知识总结", "sec": 120, "segments": []},\n'
            '    {"label": "迁移应用", "sec": 0, "segments": []},\n'
            '    {"label": "作业发布", "sec": 0, "segments": []}\n'
            "  ],\n"
            '  "learning_pyramid": {\n'
            '    "comment": "2句概括本节课被动学习与主动学习占比及优化方向（不超过100字）",\n'
            '    "tiers": [\n'
            '      {"label": "听讲", "pct": 55}, {"label": "阅读", "pct": 5}, {"label": "视听", "pct": 10}, {"label": "演示", "pct": 5}, {"label": "讨论", "pct": 10}, {"label": "实践", "pct": 15}, {"label": "教给他人", "pct": 0}\n'
            "    ]\n"
            "  },\n"
            '  "curriculum_alignment": {\n'
            '    "summary": "2-3句结合新课标核心素养的评价（不超过130字）",\n'
            '    "core_competencies": ["落实的核心素养1", "核心素养2"],\n'
            '    "suggestions": ["紧扣新课标的可落地教学建议1（不超过70字）", "建议2"]\n'
            "  },\n"
            '  "process_reconstruction": {\n'
            '    "pre_in_level": "初阶",\n'
            '    "in_post_level": "进阶",\n'
            '    "pre_in_score": 1,\n'
            '    "in_post_score": 2,\n'
            '    "comment": "简评课前与课中、课中与课后链接现状（不超过95字）",\n'
            '    "suggestion": "1句流程重构改进建议（不超过65字）"\n'
            "  },\n"
            '  "interaction_suggestions": [{"title": "互动优化点（不超过14字）", "suggestion": "具体可落地动作（不超过75字）"}],\n'
            '  "signal_cards": [{"kind": "highlight|pacing|questioning|student_evidence|next_step", "title": "不超过14字", "body": "具体发现与建议（不超过80字）", "evidence": "简短原话依据（不超过36字）"}],\n'
            '  "proposed_adaptations": []\n'
            "}\n"
            "硬性要求：\n"
            f"- 课程总时长约 {total_min_int} 分钟，behavior_timeline 和 pta_model 的 segments 必须落在 0..{total_min_int} 分钟内，如实反映本节内容（没发生的行为填 0 秒与空数组）；\n"
            "- learning_pyramid.tiers 7 项 pct 之和必须等于 100；\n"
            "- pre_in_level / in_post_level 只能填 初阶、进阶、高阶（对应 score 1、2、3 或 4）；\n"
            "- mind_map 必须有 3-5 个一级分支，每个分支 2-4 个精炼子节点；knowledge_points 2-5 条；\n"
            + (f"- 优先关注老师已采纳维度：{', '.join(str(d.get('label') or '') for d in adopted if isinstance(d, dict))}\n" if adopted else "")
            + (f"- 禁止推荐已忽略维度：{', '.join(str(k) for k in dismissed)}\n" if dismissed else "")
        )

        # Build school standard rubric prompt block if active standards exist!
        standards_prompt_block = ""
        normalized_stds: list[dict[str, Any]] = []
        for srow in classroom_standards[:4]:
            if not isinstance(srow, dict):
                continue
            sid = str(srow.get("skill_id") or "").strip()
            sname = str(srow.get("name") or "").strip()
            rub = srow.get("rubric_json") if isinstance(srow.get("rubric_json"), dict) else {}
            dims = rub.get("dimensions") if isinstance(rub.get("dimensions"), list) else []
            if not sid or not sname:
                continue
            normalized_stds.append({
                "skill_id": sid,
                "standard_name": str(rub.get("standard_name") or sname),
                "school_or_group": str(rub.get("school_or_group") or ""),
                "summary": str(rub.get("summary") or srow.get("description") or ""),
                "dimensions": dims[:10],
                "content": str(srow.get("content") or "")[:3000],
            })
        if normalized_stds:
            std_lines = ["\n本校/集团已启用的课堂评价标准（必须逐项对照真实课堂逐字稿打分并引述原话证据！）："]
            for st in normalized_stds:
                std_lines.append(f"- 标准 ID={st['skill_id']}｜名称=「{st['standard_name']}」｜机构={st['school_or_group'] or '本校'}")
                if st["dimensions"]:
                    for idx_d, d in enumerate(st["dimensions"], 1):
                        if not isinstance(d, dict):
                            continue
                        w_txt = f"(权重{d.get('weight')})" if d.get("weight") else ""
                        inds = "；".join(str(x) for x in (d.get("indicators") or [])[:4])
                        std_lines.append(
                            f"  {idx_d}. {d.get('name', '')}{w_txt}：{d.get('criteria', '')}"
                            + (f"｜观测点：{inds}" if inds else "")
                        )
                elif st["content"]:
                    std_lines.append(f"  标准正文摘要：{st['content'][:900]}")
            standards_prompt_block = "\n".join(std_lines) + "\n"

        # Pass 2: Deep Questioning (Scatter / IRE / Bloom / 4MAT / Wait & Response / Feedback 5-Types) + Flanders 5-Dim + S-T/Rt-Ch + School Standards Evaluation!
        deep_sys = (
            "你是资深中小学课堂观察与定量分析专家（水准对标希沃课堂智能反馈完整报告：提问有效性、IRE、布鲁姆、4MAT、教师理答评价、弗兰德斯 5 维互动分析、S-T 与 Rt-Ch 教学模式分析"
            + ("，以及本校专属课堂评价标准逐项达标评估" if normalized_stds else "")
            + "）。\n"
            "严格遵守证据红线：所有统计与原话必须源自真实课堂转写与声学数据，严禁凭空编造未发生过的学生原话！\n"
            "只输出合法 JSON（严禁输出 Markdown 代码块、严禁在中文字符串内部使用英文双引号 \"，引述请一律用「」）：\n"
            "{\n"
            '  "question_analysis": {\n'
            '    "summary": "2-3句专业点评本节提问连贯性、高阶思维占比与理答水平（不超过130字）",\n'
            '    "avg_effectiveness": 74,\n'
            '    "eval_count": 3,\n'
            '    "ire_counts": {"normal": 5, "follow_up": 3, "think_then_answer": 2, "no_response": 1},\n'
            '    "bloom_counts": {"remember": 2, "understand": 3, "apply": 4, "analyze": 2, "evaluate": 1, "create": 0},\n'
            '    "four_mat_counts": {"what": 5, "why": 2, "how": 3, "what_if": 2},\n'
            '    "wait_time_buckets": {"under_3s": 6, "sec_3_5": 3, "over_5s": 1},\n'
            '    "response_time_buckets": {"under_5s": 7, "sec_5_15": 2, "over_15s": 1},\n'
            '    "feedback_counts": {"simple_praise": 4, "specific_praise": 2, "encourage": 1, "negative": 0, "repeat": 2},\n'
            '    "scatter_points": [{"minute": 3.5, "score": 72}, {"minute": 11.2, "score": 84}],\n'
            '    "key_questions": [\n'
            '      {"time_label": "03:30", "minute": 3.5, "score": 72, "quote": "从转写中摘录的真实教师原话提问（不超过75字）", "bloom": "应用型", "four_mat": "如何问题", "ire": "追问", "feedback_type": "针对肯定", "evaluation": "简要点评（不超过50字）", "suggestion": "可直接照搬的追问建议（不超过60字）"}\n'
            "    ]\n"
            "  },\n"
            '  "flanders": {\n'
            '    "id_ratio": 1.65,\n'
            '    "pssr": 0.42,\n'
            '    "ccr": 0.78,\n'
            '    "pir": 0.28,\n'
            '    "tqr": 0.34,\n'
            '    "summary": "2-3句专业解读本节课启发/指导比(I/D)、学生稳态比(PSSR)、教学内容比(CCR)、学生发言比(PIR)与教师提问比(TQR)特征（不超过130字）"\n'
            "  },\n"
            '  "st_rt_ch": {\n'
            '    "rt": 0.58,\n'
            '    "ch": 0.32,\n'
            '    "comment": "2句结合 Rt 教师行为占有率与 Ch 师生转换率解读本节教学模式及互动节奏（不超过110字）",\n'
            '    "st_points": [{"t": 0, "s": 0}, {"t": 3, "s": 1}, {"t": 6, "s": 3}, {"t": 10, "s": 5}]\n'
            "  }"
            + (
                ',\n  "standard_evaluations": [\n'
                '    {\n'
                '      "skill_id": "对应标准ID",\n'
                '      "standard_name": "标准名称",\n'
                '      "overall_score": 82,\n'
                '      "overall_verdict": "良好达标",\n'
                '      "summary": "2句概括本节课对该校本标准的整体达成亮点与核心缺口（不超过110字）",\n'
                '      "dimensions": [\n'
                '        {"name": "维度名", "weight": 20, "score": 85, "status": "达标", "evidence": "引述真实课堂原话或具体环节证据（不超过65字）", "suggestion": "下节课可直接落地的改进建议（不超过65字）"}\n'
                "      ]\n"
                "    }\n"
                "  ]\n"
                if normalized_stds
                else "\n"
            )
            + "}\n"
            "硬性要求：\n"
            "- key_questions 尽量提炼 4-10 条本节真实教师提问，覆盖课堂前中后段；scatter_points 与提问时间点对应（minute 在 0.."
            + str(total_min_int)
            + " 之间，score 为 0..100 提问有效性得分）；\n"
            "- ire 只能填 常规问答/追问/思考再答/无响应；feedback_type 只能填 简单肯定/针对肯定/激励/否定/重复/无明显评价；\n"
            "- flanders 5 项数值均为真实比例（id_ratio 0.1..6.0，其余 4 项 0.0..1.0）；st_rt_ch.rt 与 ch 为 0.0..1.0，st_points 给 6-12 个单调递增的 (t, s) 轨迹点反映课堂师生行为推进；\n"
            + (
                "- standard_evaluations 必须完整覆盖全部已启用的校本标准及每个标准的全部维度！status 只能填 达标、部分达标、待加强；overall_score 和维度 score 为 0-100 整数。\n"
                if normalized_stds
                else ""
            )
        )

        transcript_excerpt = transcript if len(transcript) <= 18000 else (transcript[:11000] + "\n...\n" + transcript[-6500:])
        analysis_user = (
            f"课题：《{lesson_title}》｜班级：{class_name}｜学科：{subject}\n"
            f"时长：{duration_sec // 60}分{duration_sec % 60}秒｜总字数：{speech_metrics['word_count']}字｜平均语速：{speech_metrics['chars_per_sec']}字/秒\n"
            f"课堂时间分布：教师讲授 {time_distribution['teacher_pct']}% · 师生互动 {time_distribution['interaction_pct']}% · 思考留白 {time_distribution['silence_pct']}%（{time_distribution['teaching_style']}）\n"
            f"声学线索：教师最长连讲 {speech_metrics['longest_monologue_sec']}秒｜候答留白次数 {speech_metrics['wait_time_count']}次\n"
            + standards_prompt_block
            + f"\n真实课堂完整转写：\n{transcript_excerpt}"
        )

        def _safe_deep_call() -> tuple[dict[str, Any], str]:
            try:
                raw_deep, deep_model = _call_chat_llm(llm_cfg, deep_sys, analysis_user, 3200, 0.22, 95.0, fallback_llm_cfg)
                return _extract_json_object(raw_deep), deep_model
            except Exception as deep_exc:
                log.warning("Classroom deep pass fallback rec=%s: %s", rec_id[:8], str(deep_exc)[:160])
                return {}, ""

        with ThreadPoolExecutor(max_workers=3) as pool:
            fut_core = pool.submit(_call_chat_llm, llm_cfg, core_sys, analysis_user, 2800, 0.25, 90.0, fallback_llm_cfg)
            fut_deep = pool.submit(_safe_deep_call)
            fut_polish = pool.submit(_polish_transcript_chunks, llm_cfg, transcript, subject, lesson_title, fallback_llm_cfg)
            raw_core_text, analysis_model = fut_core.result()
            parsed_deep, _deep_model = fut_deep.result()
            polished_transcript = fut_polish.result()

        parsed = _extract_json_object(raw_core_text)
        suggested_title = str(parsed.get("suggested_title") or "").strip()[:80]
        generic_titles = {"本节课堂实录", "课堂实录", "未命名课堂实录", f"{subject}常态课", "数学常态课"}
        final_title = suggested_title if (suggested_title and (lesson_title in generic_titles or not lesson_title)) else lesson_title

        narrative_summary = str(parsed.get("narrative_summary") or "").strip() or "本节课堂已完成高精度转写、智能润色与全维度智能反馈分析。"
        knowledge_points = [
            {"title": str(k.get("title") or "").strip()[:40], "desc": str(k.get("desc") or "").strip()[:140]}
            for k in (parsed.get("knowledge_points") or [])
            if isinstance(k, dict) and str(k.get("title") or "").strip()
        ][:8]

        raw_mm = parsed.get("mind_map") if isinstance(parsed.get("mind_map"), dict) else {}
        mm_branches = [
            {
                "title": str(b.get("title") or "").strip()[:24],
                "children": [str(c).strip()[:28] for c in (b.get("children") or []) if str(c).strip()][:5],
            }
            for b in (raw_mm.get("branches") or [])
            if isinstance(b, dict) and str(b.get("title") or "").strip()
        ][:6]
        if not mm_branches and knowledge_points:
            mm_branches = [
                {"title": f"{idx + 1}. {kp['title'][:14]}", "children": [kp["desc"][:20]] if kp["desc"] else []}
                for idx, kp in enumerate(knowledge_points[:4])
            ]
        mind_map = {
            "root": str(raw_mm.get("root") or f"{subject}：{final_title}").strip()[:28],
            "branches": mm_branches,
        }

        chapters = [
            {
                "time_sec": max(0, int(ch.get("time_sec") or 0)),
                "time_label": str(ch.get("time_label") or "00:00").strip()[:10],
                "title": str(ch.get("title") or "").strip()[:28],
                "summary": str(ch.get("summary") or "").strip()[:100],
            }
            for ch in (parsed.get("chapters") or [])
            if isinstance(ch, dict) and str(ch.get("title") or "").strip()
        ][:10]

        def _norm_segments(raw_segs: Any) -> list[dict[str, float]]:
            out_s: list[dict[str, float]] = []
            if not isinstance(raw_segs, list):
                return out_s
            for sg in raw_segs[:24]:
                if not isinstance(sg, dict):
                    continue
                try:
                    s_m = max(0.0, min(float(total_min_int), float(sg.get("start_min") or 0)))
                    e_m = max(s_m, min(float(total_min_int), float(sg.get("end_min") or s_m)))
                    if e_m > s_m:
                        out_s.append({"start_min": round(s_m, 1), "end_min": round(e_m, 1)})
                except Exception:
                    continue
            return out_s

        behavior_timeline = []
        raw_bt = parsed.get("behavior_timeline") if isinstance(parsed.get("behavior_timeline"), list) else []
        for row_bt in raw_bt[:8]:
            if not isinstance(row_bt, dict):
                continue
            lbl = str(row_bt.get("label") or "").strip()[:16]
            if not lbl:
                continue
            sec_val = max(0, min(duration_sec, int(row_bt.get("sec") or 0)))
            behavior_timeline.append({
                "label": lbl,
                "sec": sec_val,
                "pct": round(sec_val * 100.0 / max(1, duration_sec), 1),
                "segments": _norm_segments(row_bt.get("segments")),
            })

        pta_model = []
        raw_pta = parsed.get("pta_model") if isinstance(parsed.get("pta_model"), list) else []
        for row_p in raw_pta[:10]:
            if not isinstance(row_p, dict):
                continue
            lbl = str(row_p.get("label") or "").strip()[:16]
            if not lbl:
                continue
            sec_val = max(0, min(duration_sec, int(row_p.get("sec") or 0)))
            pta_model.append({
                "label": lbl,
                "sec": sec_val,
                "pct": round(sec_val * 100.0 / max(1, duration_sec), 1),
                "segments": _norm_segments(row_p.get("segments")),
            })

        # Deterministic Learning Pyramid 7-tier retention calculation (5/10/20/30/50/75/90%)
        pyramid_rates = [
            ("听讲", 5, "passive"),
            ("阅读", 10, "passive"),
            ("视听", 20, "passive"),
            ("演示", 30, "passive"),
            ("讨论", 50, "active"),
            ("实践", 75, "active"),
            ("教给他人", 90, "active"),
        ]
        raw_lp = parsed.get("learning_pyramid") if isinstance(parsed.get("learning_pyramid"), dict) else {}
        lp_map: dict[str, float] = {}
        for t_item in (raw_lp.get("tiers") or []):
            if isinstance(t_item, dict):
                k_lbl = str(t_item.get("label") or "").strip()
                try:
                    lp_map[k_lbl] = max(0.0, float(t_item.get("pct") or 0))
                except Exception:
                    pass
        lp_sum = sum(lp_map.get(lbl, 0.0) for lbl, _, _ in pyramid_rates)
        if lp_sum <= 0:
            # Grounded deterministic fallback from time_distribution
            t_pct = float(time_distribution.get("teacher_pct") or 60)
            i_pct = float(time_distribution.get("interaction_pct") or 25)
            s_pct = max(0.0, 100.0 - t_pct - i_pct)
            lp_map = {"听讲": t_pct, "阅读": 0.0, "视听": 0.0, "演示": 0.0, "讨论": round(i_pct * 0.5, 1), "实践": round(i_pct * 0.5 + s_pct, 1), "教给他人": 0.0}
            lp_sum = sum(lp_map.values()) or 100.0
        lp_tiers = []
        passive_pct = 0.0
        active_pct = 0.0
        est_retention = 0.0
        for lbl, rate, mode_k in pyramid_rates:
            norm_pct = round(lp_map.get(lbl, 0.0) * 100.0 / lp_sum, 1)
            lp_tiers.append({"label": lbl, "pct": norm_pct, "retention_rate": rate, "kind": mode_k})
            if mode_k == "passive":
                passive_pct += norm_pct
            else:
                active_pct += norm_pct
            est_retention += (norm_pct / 100.0) * rate
        learning_pyramid = {
            "comment": str(raw_lp.get("comment") or "").strip()[:180],
            "tiers": lp_tiers,
            "passive_pct": round(passive_pct, 1),
            "active_pct": round(active_pct, 1),
            "estimated_retention_pct": round(est_retention, 1),
        }

        raw_ca = parsed.get("curriculum_alignment") if isinstance(parsed.get("curriculum_alignment"), dict) else {}
        curriculum_alignment = {
            "summary": str(raw_ca.get("summary") or "").strip()[:260],
            "core_competencies": [str(x).strip()[:28] for x in (raw_ca.get("core_competencies") or []) if str(x).strip()][:6],
            "suggestions": [str(x).strip()[:160] for x in (raw_ca.get("suggestions") or []) if str(x).strip()][:4],
        }

        raw_pr = parsed.get("process_reconstruction") if isinstance(parsed.get("process_reconstruction"), dict) else {}
        valid_lvls = {"初阶", "进阶", "高阶"}
        pre_lvl = str(raw_pr.get("pre_in_level") or "初阶").strip()
        post_lvl = str(raw_pr.get("in_post_level") or "进阶").strip()
        if pre_lvl not in valid_lvls:
            pre_lvl = "初阶"
        if post_lvl not in valid_lvls:
            post_lvl = "进阶"
        lvl_score_default = {"初阶": 1, "进阶": 2, "高阶": 3}
        process_reconstruction = {
            "pre_in_level": pre_lvl,
            "in_post_level": post_lvl,
            "pre_in_score": max(1, min(4, int(raw_pr.get("pre_in_score") or lvl_score_default[pre_lvl]))),
            "in_post_score": max(1, min(4, int(raw_pr.get("in_post_score") or lvl_score_default[post_lvl]))),
            "comment": str(raw_pr.get("comment") or "").strip()[:220],
            "suggestion": str(raw_pr.get("suggestion") or "").strip()[:140],
        }

        # Normalize Pass 2 Deep Questioning + Flanders + S-T/Rt-Ch + School Standards Evaluation
        raw_qa = parsed_deep.get("question_analysis") if isinstance(parsed_deep.get("question_analysis"), dict) else (
            parsed.get("question_analysis") if isinstance(parsed.get("question_analysis"), dict) else {}
        )
        bloom_raw = raw_qa.get("bloom_counts") if isinstance(raw_qa.get("bloom_counts"), dict) else {}
        four_raw = raw_qa.get("four_mat_counts") if isinstance(raw_qa.get("four_mat_counts"), dict) else {}
        ire_raw = raw_qa.get("ire_counts") if isinstance(raw_qa.get("ire_counts"), dict) else {}
        wait_raw = raw_qa.get("wait_time_buckets") if isinstance(raw_qa.get("wait_time_buckets"), dict) else {}
        resp_raw = raw_qa.get("response_time_buckets") if isinstance(raw_qa.get("response_time_buckets"), dict) else {}
        fb_raw = raw_qa.get("feedback_counts") if isinstance(raw_qa.get("feedback_counts"), dict) else {}

        key_questions = []
        for q in (raw_qa.get("key_questions") or [])[:12]:
            if not isinstance(q, dict) or not str(q.get("quote") or "").strip():
                continue
            tl = str(q.get("time_label") or "").strip()[:10]
            try:
                q_min = float(q.get("minute") or 0)
            except Exception:
                q_min = 0.0
            if q_min <= 0 and ":" in tl:
                try:
                    mm_p, ss_p = tl.split(":", 1)
                    q_min = round(int(mm_p) + int(ss_p) / 60.0, 1)
                except Exception:
                    q_min = 0.0
            key_questions.append({
                "time_label": tl or f"{int(q_min):02d}:00",
                "minute": round(max(0.0, min(float(total_min_int), q_min)), 1),
                "score": max(0, min(100, int(q.get("score") or 75))),
                "quote": str(q.get("quote") or "").strip()[:150],
                "bloom": str(q.get("bloom") or "理解型").strip()[:12],
                "four_mat": str(q.get("four_mat") or "是何问题").strip()[:12],
                "ire": str(q.get("ire") or "常规问答").strip()[:12],
                "feedback_type": str(q.get("feedback_type") or "简单肯定").strip()[:12],
                "evaluation": str(q.get("evaluation") or "").strip()[:140],
                "suggestion": str(q.get("suggestion") or "").strip()[:160],
            })

        scatter_points = []
        for pt in (raw_qa.get("scatter_points") or [])[:25]:
            if isinstance(pt, dict):
                try:
                    pm = round(max(0.0, min(float(total_min_int), float(pt.get("minute") or 0))), 1)
                    ps = max(0, min(100, int(pt.get("score") or 70)))
                    scatter_points.append({"minute": pm, "score": ps})
                except Exception:
                    continue
        if not scatter_points and key_questions:
            scatter_points = [{"minute": q["minute"], "score": q["score"]} for q in key_questions]
        scatter_points.sort(key=lambda x: x["minute"])

        bloom_counts = {
            "remember": max(0, int(bloom_raw.get("remember") or 0)),
            "understand": max(0, int(bloom_raw.get("understand") or 0)),
            "apply": max(0, int(bloom_raw.get("apply") or 0)),
            "analyze": max(0, int(bloom_raw.get("analyze") or 0)),
            "evaluate": max(0, int(bloom_raw.get("evaluate") or 0)),
            "create": max(0, int(bloom_raw.get("create") or 0)),
        }
        four_mat_counts = {
            "what": max(0, int(four_raw.get("what") or 0)),
            "why": max(0, int(four_raw.get("why") or 0)),
            "how": max(0, int(four_raw.get("how") or 0)),
            "what_if": max(0, int(four_raw.get("what_if") or 0)),
        }
        ire_counts = {
            "normal": max(0, int(ire_raw.get("normal") or 0)),
            "follow_up": max(0, int(ire_raw.get("follow_up") or 0)),
            "think_then_answer": max(0, int(ire_raw.get("think_then_answer") or 0)),
            "no_response": max(0, int(ire_raw.get("no_response") or 0)),
        }
        wait_time_buckets = {
            "under_3s": max(0, int(wait_raw.get("under_3s") or 0)),
            "sec_3_5": max(0, int(wait_raw.get("sec_3_5") or 0)),
            "over_5s": max(0, int(wait_raw.get("over_5s") or 0)),
        }
        response_time_buckets = {
            "under_5s": max(0, int(resp_raw.get("under_5s") or 0)),
            "sec_5_15": max(0, int(resp_raw.get("sec_5_15") or 0)),
            "over_15s": max(0, int(resp_raw.get("over_15s") or 0)),
        }
        feedback_counts = {
            "simple_praise": max(0, int(fb_raw.get("simple_praise") or 0)),
            "specific_praise": max(0, int(fb_raw.get("specific_praise") or 0)),
            "encourage": max(0, int(fb_raw.get("encourage") or 0)),
            "negative": max(0, int(fb_raw.get("negative") or 0)),
            "repeat": max(0, int(fb_raw.get("repeat") or 0)),
        }
        total_q = max(sum(bloom_counts.values()), len(key_questions))
        eval_cnt = max(int(raw_qa.get("eval_count") or 0), sum(feedback_counts.values()))
        question_analysis = {
            "summary": str(raw_qa.get("summary") or "").strip()[:240],
            "total_questions": total_q,
            "eval_count": eval_cnt,
            "avg_effectiveness": max(0, min(100, int(raw_qa.get("avg_effectiveness") or (round(sum(p["score"] for p in scatter_points) / len(scatter_points)) if scatter_points else (72 if total_q > 0 else 0))))),
            "scatter_points": scatter_points,
            "ire_counts": ire_counts,
            "bloom_counts": bloom_counts,
            "four_mat_counts": four_mat_counts,
            "wait_time_buckets": wait_time_buckets,
            "response_time_buckets": response_time_buckets,
            "feedback_counts": feedback_counts,
            "key_questions": key_questions,
        }

        # Flanders 5-Dimension Interaction Model
        raw_fl = parsed_deep.get("flanders") if isinstance(parsed_deep.get("flanders"), dict) else {}
        def _clamp_f(val: Any, lo: float, hi: float, default: float) -> float:
            try:
                return round(max(lo, min(hi, float(val))), 2)
            except Exception:
                return default
        flanders = {
            "id_ratio": _clamp_f(raw_fl.get("id_ratio"), 0.0, 6.0, 1.5),
            "pssr": _clamp_f(raw_fl.get("pssr"), 0.0, 1.0, 0.35),
            "ccr": _clamp_f(raw_fl.get("ccr"), 0.0, 1.0, 0.72),
            "pir": _clamp_f(raw_fl.get("pir"), 0.0, 1.0, round(min(1.0, float(time_distribution.get("interaction_pct") or 25) / 100.0), 2)),
            "tqr": _clamp_f(raw_fl.get("tqr"), 0.0, 1.0, 0.25),
            "summary": str(raw_fl.get("summary") or "").strip()[:240],
        }

        # S-T / Rt-Ch Teaching Mode Analysis (deterministic mode classification from Rt & Ch!)
        raw_st = parsed_deep.get("st_rt_ch") if isinstance(parsed_deep.get("st_rt_ch"), dict) else {}
        rt_val = _clamp_f(raw_st.get("rt"), 0.0, 1.0, round(float(time_distribution.get("teacher_pct") or 60) / 100.0, 2))
        ch_val = _clamp_f(raw_st.get("ch"), 0.0, 1.0, 0.28)
        # Standard S-T quadrant definitions (matches Seewo / S-T theory exactly!)
        if rt_val <= 0.30:
            st_mode_label = "练习型"
        elif rt_val >= 0.70:
            st_mode_label = "讲授型"
        elif ch_val >= 0.40:
            st_mode_label = "对话型"
        else:
            st_mode_label = "混合型"
        st_points: list[dict[str, float]] = []
        for sp in (raw_st.get("st_points") or [])[:20]:
            if isinstance(sp, dict):
                try:
                    st_points.append({"t": round(max(0.0, float(sp.get("t") or 0)), 1), "s": round(max(0.0, float(sp.get("s") or 0)), 1)})
                except Exception:
                    continue
        if len(st_points) < 2:
            t_end = max(1.0, round(total_min_int * rt_val, 1))
            s_end = max(1.0, round(total_min_int * (1.0 - rt_val), 1))
            st_points = [
                {"t": 0.0, "s": 0.0},
                {"t": round(t_end * 0.35, 1), "s": round(s_end * 0.25, 1)},
                {"t": round(t_end * 0.68, 1), "s": round(s_end * 0.62, 1)},
                {"t": t_end, "s": s_end},
            ]
        st_rt_ch = {
            "rt": rt_val,
            "ch": ch_val,
            "mode_label": st_mode_label,
            "comment": str(raw_st.get("comment") or "").strip()[:220],
            "st_points": st_points,
        }

        # Active School / Group Classroom Standard Rubric Evaluations (e.g. 心动课堂3.0!)
        standard_evaluations: list[dict[str, Any]] = []
        raw_se = parsed_deep.get("standard_evaluations") if isinstance(parsed_deep.get("standard_evaluations"), list) else []
        std_by_id = {s["skill_id"]: s for s in normalized_stds}
        for se in raw_se[:4]:
            if not isinstance(se, dict):
                continue
            sid = str(se.get("skill_id") or "").strip()
            ref_std = std_by_id.get(sid) or (normalized_stds[len(standard_evaluations)] if len(standard_evaluations) < len(normalized_stds) else None)
            sname = str(se.get("standard_name") or (ref_std["standard_name"] if ref_std else "")).strip()[:60]
            if not sname:
                continue
            dims_out = []
            for dm in (se.get("dimensions") or [])[:12]:
                if not isinstance(dm, dict) or not str(dm.get("name") or "").strip():
                    continue
                d_score = max(0, min(100, int(dm.get("score") or 75)))
                d_status = str(dm.get("status") or "").strip()
                if d_status not in {"达标", "部分达标", "待加强"}:
                    d_status = "达标" if d_score >= 80 else ("部分达标" if d_score >= 60 else "待加强")
                dims_out.append({
                    "name": str(dm.get("name") or "").strip()[:48],
                    "weight": max(0, min(100, int(dm.get("weight") or 0))),
                    "score": d_score,
                    "status": d_status,
                    "evidence": str(dm.get("evidence") or "").strip()[:140],
                    "suggestion": str(dm.get("suggestion") or "").strip()[:140],
                })
            overall_sc = max(0, min(100, int(se.get("overall_score") or (round(sum(d["score"] for d in dims_out) / len(dims_out)) if dims_out else 78))))
            standard_evaluations.append({
                "skill_id": sid or (ref_std["skill_id"] if ref_std else f"std-{len(standard_evaluations)+1}"),
                "standard_name": sname,
                "school_or_group": ref_std["school_or_group"] if ref_std else "",
                "overall_score": overall_sc,
                "overall_verdict": str(se.get("overall_verdict") or ("优秀达标" if overall_sc >= 88 else "良好达标" if overall_sc >= 75 else "基本达标" if overall_sc >= 60 else "待重点优化")).strip()[:20],
                "summary": str(se.get("summary") or "").strip()[:220],
                "dimensions": dims_out,
            })

        interaction_suggestions = [
            {
                "title": str(item.get("title") or "").strip()[:30],
                "suggestion": str(item.get("suggestion") or "").strip()[:200],
            }
            for item in (parsed.get("interaction_suggestions") or [])
            if isinstance(item, dict) and str(item.get("title") or "").strip()
        ][:4]

        signal_cards = [
            {
                "kind": str(c.get("kind") or "highlight") if str(c.get("kind") or "") in {"highlight", "pacing", "questioning", "student_evidence", "next_step"} else "highlight",
                "title": str(c.get("title") or "").strip()[:28],
                "body": str(c.get("body") or "").strip()[:160],
                "evidence": str(c.get("evidence") or "").strip()[:80],
            }
            for c in (parsed.get("signal_cards") or [])
            if isinstance(c, dict) and str(c.get("title") or "").strip()
        ][:4]

        proposed_adaptations = [
            {
                "key": re.sub(r"[^a-z0-9_]", "_", str(a.get("key") or "").lower())[:32],
                "label": str(a.get("label") or "").strip()[:18],
                "reason": str(a.get("reason") or "").strip()[:90],
            }
            for a in (parsed.get("proposed_adaptations") or [])
            if isinstance(a, dict) and str(a.get("label") or "").strip()
        ][:2]

        md_sections = [f"## 课程总览\n\n{narrative_summary}"]
        if standard_evaluations:
            for se in standard_evaluations:
                dim_md = "\n".join(
                    f"- **{d['name']}**（{d['score']}分 · {d['status']}）：{d['evidence']}" + (f" 建议：{d['suggestion']}" if d["suggestion"] else "")
                    for d in se["dimensions"]
                )
                md_sections.append(f"## 本校标准评估：{se['standard_name']}（{se['overall_score']}分 · {se['overall_verdict']}）\n\n{se['summary']}\n\n{dim_md}")
        if knowledge_points:
            md_sections.append("## 核心知识点\n\n" + "\n".join(f"- **{kp['title']}**：{kp['desc']}" for kp in knowledge_points))
        if chapters:
            md_sections.append("## 教学流程脉络\n\n" + "\n".join(f"- `{c['time_label']}` **{c['title']}**：{c['summary']}" for c in chapters))
        if curriculum_alignment["summary"]:
            md_sections.append("## 新课标与核心素养落实\n\n" + curriculum_alignment["summary"])
        if key_questions:
            md_sections.append(
                "## 关键提问与追问建议\n\n"
                + "\n".join(f"- `{q['time_label']}` 「{q['quote']}」（{q['bloom']} / {q['four_mat']} / {q['ire']}）：{q['evaluation']} 建议：{q['suggestion']}" for q in key_questions)
            )
        if interaction_suggestions:
            md_sections.append("## 互动优化建议\n\n" + "\n".join(f"- **{s['title']}**：{s['suggestion']}" for s in interaction_suggestions))
        review_markdown = str(parsed.get("review_markdown") or "").strip() or "\n\n".join(md_sections)

        teaching_analysis = {
            "speech_metrics": speech_metrics,
            "time_distribution": time_distribution,
            "behavior_timeline": behavior_timeline,
            "pta_model": pta_model,
            "learning_pyramid": learning_pyramid,
            "curriculum_alignment": curriculum_alignment,
            "process_reconstruction": process_reconstruction,
            "chapters": chapters,
            "question_analysis": question_analysis,
            "flanders": flanders,
            "st_rt_ch": st_rt_ch,
            "standard_evaluations": standard_evaluations,
            "interaction_suggestions": interaction_suggestions,
            "analysis_model": analysis_model,
            "asr_model": asr_model_used or "gpt-4o-mini-transcribe",
        }

        recorded_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        obsidian_markdown = "\n".join(
            [
                "---",
                "type: classroom-recording-review",
                f'lesson_title: "{final_title.replace(chr(34), chr(39))}"',
                f'class_name: "{class_name.replace(chr(34), chr(39))}"',
                f'subject: "{subject.replace(chr(34), chr(39))}"',
                f'recorded_at: "{recorded_iso}"',
                f"audio_duration_sec: {duration_sec}",
                f'asr_model: "{asr_model_used}"',
                "privacy: teacher_internal",
                "---",
                "",
                f"# 课堂智能反馈：《{final_title}》（{class_name}）",
                "",
                review_markdown,
            ]
        )

        _patch_classroom_recording(
            cfg,
            ws_id,
            rec_id,
            {
                "lesson_title": final_title,
                "transcript": transcript[:40000],
                "polished_transcript": polished_transcript[:45000],
                "asr_source": asr_model_used or "cloud_asr",
                "asr_model": asr_model_used or "gpt-4o-mini-transcribe",
                "narrative_summary": narrative_summary,
                "knowledge_points": knowledge_points,
                "mind_map": mind_map,
                "teaching_analysis": teaching_analysis,
                "signal_cards": signal_cards,
                "proposed_adaptations": proposed_adaptations,
                "review_markdown": review_markdown,
                "obsidian_markdown": obsidian_markdown,
                "review_status": "reviewed",
                "review_error": None,
                "processing_stage": "已完成",
                "processing_progress": 100,
            },
        )

        elapsed_s = round(time.time() - t0, 1)
        log.info("Classroom background job DONE rec=%s elapsed=%.1fs chars=%d asr=%s", rec_id[:8], elapsed_s, len(transcript), asr_model_used)

        _notify_classroom_job_edge(
            cfg,
            {
                "workspace_id": ws_id,
                "recording_id": rec_id,
                "local_session_id": local_sid,
                "lesson_title": final_title,
                "class_name": class_name,
                "subject": subject,
                "duration_sec": duration_sec,
                "status": "reviewed",
                "narrative_summary": narrative_summary,
                "review_markdown": review_markdown,
                "asr_model": asr_model_used,
            },
        )
    except Exception as exc:
        err_msg = str(exc).strip()[:260] or "云端处理出现未知异常"
        log.exception("Classroom background job FAILED rec=%s: %s", rec_id[:8], err_msg)
        _patch_classroom_recording(
            cfg,
            ws_id,
            rec_id,
            {
                "review_status": "failed",
                "review_error": err_msg,
                "processing_stage": "处理失败",
                "processing_progress": 0,
            },
        )
        _notify_classroom_job_edge(
            cfg,
            {
                "workspace_id": ws_id,
                "recording_id": rec_id,
                "local_session_id": local_sid,
                "lesson_title": lesson_title,
                "class_name": class_name,
                "subject": subject,
                "duration_sec": duration_sec,
                "status": "failed",
                "error_message": err_msg,
            },
        )
    finally:
        with CLASSROOM_JOBS_LOCK:
            CLASSROOM_ACTIVE_JOBS.discard(rec_id)
        gc.collect()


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
                        "capabilities": [
                            "docx",
                            "pptx",
                            "xlsx",
                            "pdf_latex",
                            "chart_png",
                            "ai_image_png",
                            "parse_document",
                            "python_compute",
                            "fetch_webpage",
                            "diagram_png",
                            "audio_mp3",
                            "bundle_zip_pdf",
                        ],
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
                if clen <= 0 or clen > 18 * 1024 * 1024:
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
                # --- Non-asset utility endpoints ---
                if path == "/parse/document":
                    b64 = str(body.get("content_base64") or "").strip()
                    fname = str(body.get("file_name") or "document").strip()
                    if b64:
                        raw_doc = base64.b64decode(b64)
                    elif body.get("storage_path"):
                        spath = str(body["storage_path"]).strip()
                        raw_doc = _download_storage_object(cfg, ws_id, spath)
                        if fname == "document":
                            fname = os.path.basename(spath)
                    elif body.get("material_id"):
                        spath, resolved_name = _lookup_material_storage(cfg, ws_id, str(body["material_id"]).strip())
                        raw_doc = _download_storage_object(cfg, ws_id, spath)
                        fname = resolved_name
                    else:
                        self._send_json(400, {"ok": False, "error": "需提供 content_base64、storage_path 或 material_id"})
                        return
                    parsed = parse_document_bytes(fname, raw_doc)
                    parsed["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, parsed)
                    return

                if path == "/compute/python":
                    res_py = run_sandboxed_python(str(body.get("code") or ""))
                    self._send_json(200, res_py)
                    return

                if path == "/fetch/webpage":
                    res_web = fetch_webpage_content(str(body.get("url") or ""))
                    res_web["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, res_web)
                    return

                if path == "/classroom/process":
                    rec_id = str(body.get("recording_id") or "").strip()
                    if not ws_id or not rec_id:
                        self._send_json(400, {"ok": False, "error": "缺少 workspace_id 或 recording_id"})
                        return
                    with CLASSROOM_JOBS_LOCK:
                        already = rec_id in CLASSROOM_ACTIVE_JOBS
                        if not already:
                            CLASSROOM_ACTIVE_JOBS.add(rec_id)
                    if not already:
                        worker = threading.Thread(
                            target=_run_classroom_background_job,
                            args=(cfg, body),
                            daemon=True,
                        )
                        worker.start()
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "queued": True,
                            "already_running": already,
                            "recording_id": rec_id,
                            "asr_model": "gpt-4o-mini-transcribe",
                        },
                    )
                    return

                # --- Asset generation endpoints (upload to Storage + DB + signed URL) ---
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
                elif path == "/generate/diagram":
                    raw_bytes, summary = build_diagram_png_bytes(body)
                    ext = "png"
                    mime = "image/png"
                    fkind = "image"
                    mkind = "worksheet"
                elif path == "/generate/audio":
                    raw_bytes, summary = build_audio_mp3_bytes(cfg, body)
                    ext = "mp3"
                    mime = "audio/mpeg"
                    fkind = "audio"
                    mkind = "lesson_note"
                elif path == "/bundle/files":
                    raw_bytes, summary, ext, mime, fkind = build_bundle_bytes(cfg, ws_id, body)
                    mkind = "lesson_note"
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
            except ValueError as ve:
                self._send_json(400, {"ok": False, "error": str(ve)[:300]})
            except Exception as exc:
                log.exception("Studio request failed at %s", path)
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
