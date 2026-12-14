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
import csv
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

# Ensure sibling module `edupi_latex_workflow.py` is importable from /usr/local/bin or scripts/
_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)
import edupi_latex_workflow as _latex_wf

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
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm as DocxCm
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
    cred_dir = (os.environ.get("CREDENTIALS_DIRECTORY") or "").strip()
    candidate_files: list[str] = []
    if cred_dir:
        candidate_files.append(os.path.join(cred_dir, "studio_env"))
    candidate_files.append(ENV_FILE)
    for fpath in candidate_files:
        if fpath and os.path.exists(fpath):
            try:
                with open(fpath, "r", encoding="utf-8") as f:
                    for line in f:
                        s = line.strip()
                        if not s or s.startswith("#") or "=" not in s:
                            continue
                        k, v = s.split("=", 1)
                        cfg.setdefault(k.strip(), v.strip().strip('"').strip("'"))
            except OSError as exc:
                log.warning("Could not read env file %s: %s", fpath, exc)
    for env_key in (
        "SUPABASE_SERVICE_ROLE_KEY",
        "SUPABASE_ANON_KEY",
        "OPENAI_REALTIME_API_KEY",
        "QWEN_AUDIO_API_KEY",
        "QWEN_AUDIO_BASE_URL",
        "QWEN_AUDIO_TTS_MODEL",
        "QWEN_AUDIO_TTS_VOICE",
        "QWEN_AUDIO_TTS_WS_URL",
        "CN_VOICE_PROXY_URL",
        "CN_VOICE_PROXY_TOKEN",
        "EDUPI_CLOUD_LLM_API_KEY",
        "EDUPI_CLOUD_LLM_BASE_URL",
        "EDUPI_CLOUD_LLM_MODEL",
        "EDUPI_CLOUD_LLM_FALLBACK_MODEL",
        "EDUPI_CLOUD_LLM_PROVIDER",
    ):
        val = (os.environ.get(env_key) or "").strip()
        if val:
            cfg.setdefault(env_key, val)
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


def _extract_asset_preview_text(ext: str, content_bytes: bytes, max_chars: int = 3600) -> str:
    """Best-effort plain-text preview for generated PDF/DOCX artifacts so text viewers are never blank."""
    e = (ext or "").lower().lstrip(".")
    try:
        if e == "pdf" and content_bytes[:4] == b"%PDF":
            proc = subprocess.run(
                ["pdftotext", "-layout", "-", "-"],
                input=content_bytes,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                timeout=4.0,
            )
            if proc.returncode == 0 and proc.stdout:
                txt = proc.stdout.decode("utf-8", errors="ignore")
                lines = [re.sub(r"[ \t]{2,}", " ", ln).strip() for ln in txt.splitlines()]
                cleaned = "\n".join(ln for ln in lines if ln)
                if cleaned:
                    return cleaned[:max_chars]
        elif e == "docx":
            import xml.etree.ElementTree as ET

            def _local(tag: str) -> str:
                return tag.rsplit("}", 1)[-1] if "}" in tag else tag

            def _fmt_part(s: str) -> str:
                st = s.strip()
                return st if re.fullmatch(r"[A-Za-z0-9π]+", st) else f"({st})"

            def _walk_docx_text(el) -> str:
                ln = _local(el.tag)
                # Skip mc:Fallback so formulas inside mc:AlternateContent are never duplicated
                if ln == "Fallback":
                    return ""
                if ln == "t":
                    return el.text or ""
                if ln == "tab":
                    return "  "
                if ln in ("br", "cr"):
                    return "\n"
                if ln == "f":
                    num_s = ""
                    den_s = ""
                    for ch in el:
                        cln = _local(ch.tag)
                        if cln == "num":
                            num_s = _walk_docx_text(ch)
                        elif cln == "den":
                            den_s = _walk_docx_text(ch)
                    if num_s or den_s:
                        return f"{_fmt_part(num_s)}/{_fmt_part(den_s)}"
                    return ""
                if ln == "rad":
                    deg_s = ""
                    body_s = ""
                    for ch in el:
                        cln = _local(ch.tag)
                        if cln == "deg":
                            deg_s = _walk_docx_text(ch).strip()
                        elif cln == "e":
                            body_s = _walk_docx_text(ch).strip()
                    p = f"{deg_s}√" if deg_s else "√"
                    return f"{p}{body_s}" if re.fullmatch(r"[A-Za-z0-9]+", body_s) else f"{p}({body_s})"
                if ln == "sSup":
                    base_s = ""
                    sup_s = ""
                    for ch in el:
                        cln = _local(ch.tag)
                        if cln == "e":
                            base_s = _walk_docx_text(ch)
                        elif cln == "sup":
                            sup_s = _walk_docx_text(ch).strip()
                    if sup_s == "°":
                        return f"{base_s}°"
                    return f"{base_s}^{sup_s}" if len(sup_s) <= 1 else f"{base_s}^({sup_s})"
                if ln == "sSub":
                    base_s = ""
                    sub_s = ""
                    for ch in el:
                        cln = _local(ch.tag)
                        if cln == "e":
                            base_s = _walk_docx_text(ch)
                        elif cln == "sub":
                            sub_s = _walk_docx_text(ch).strip()
                    return f"{base_s}_{sub_s}"
                return "".join(_walk_docx_text(ch) for ch in el)

            with zipfile.ZipFile(io.BytesIO(content_bytes)) as zf:
                if "word/document.xml" in zf.namelist():
                    root = ET.fromstring(zf.read("word/document.xml"))
                    paras: list[str] = []
                    for p_el in root.iter():
                        if _local(p_el.tag) == "p":
                            line = _walk_docx_text(p_el).strip()
                            if line:
                                paras.append(line)
                    cleaned = "\n\n".join(paras)
                    if cleaned:
                        return cleaned[:max_chars]
    except Exception:
        pass
    return ""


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

    preview_text = _extract_asset_preview_text(ext, content_bytes)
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
        **({"preview_text": preview_text} if preview_text else {}),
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

def _set_docx_run_font(
    run,
    font_name: str = "宋体",
    size_pt: float | None = None,
    bold: bool = False,
    color: tuple[int, int, int] | None = None,
    ascii_font: str | None = None,
):
    ea_font = font_name or "宋体"
    lat_font = ascii_font or ("Times New Roman" if ea_font in ("宋体", "新宋体", "SimSun", "NSimSun", "仿宋", "楷体", "Noto Serif CJK SC") else ea_font)
    run.font.name = lat_font
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:eastAsia"), ea_font)
    rFonts.set(qn("w:ascii"), lat_font)
    rFonts.set(qn("w:hAnsi"), lat_font)
    rFonts.set(qn("w:cs"), lat_font)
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


def _add_docx_page_number_footer(section, east_asia_font: str = "宋体", ascii_font: str = "Times New Roman"):
    fp = section.footer.paragraphs[0]
    fp.text = ""
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.paragraph_format.space_before = DocxPt(0)
    fp.paragraph_format.space_after = DocxPt(0)

    def _append_field(field_name: str):
        r_begin = fp.add_run()
        _set_docx_run_font(r_begin, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
        fld_begin = OxmlElement("w:fldChar")
        fld_begin.set(qn("w:fldCharType"), "begin")
        r_begin._element.append(fld_begin)

        r_instr = fp.add_run()
        _set_docx_run_font(r_instr, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = f" {field_name} "
        r_instr._element.append(instr)

        r_sep = fp.add_run()
        _set_docx_run_font(r_sep, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
        fld_sep = OxmlElement("w:fldChar")
        fld_sep.set(qn("w:fldCharType"), "separate")
        r_sep._element.append(fld_sep)

        r_val = fp.add_run("1")
        _set_docx_run_font(r_val, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)

        r_end = fp.add_run()
        _set_docx_run_font(r_end, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
        fld_end = OxmlElement("w:fldChar")
        fld_end.set(qn("w:fldCharType"), "end")
        r_end._element.append(fld_end)

    r1 = fp.add_run("第 ")
    _set_docx_run_font(r1, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
    _append_field("PAGE")
    r2 = fp.add_run(" 页 共 ")
    _set_docx_run_font(r2, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)
    _append_field("NUMPAGES")
    r3 = fp.add_run(" 页")
    _set_docx_run_font(r3, east_asia_font, size_pt=9.0, color=(0, 0, 0), ascii_font=ascii_font)


DOCX_STYLE_PRESETS: dict[str, dict[str, Any]] = {
    "school_bw_print": {
        "preset": "school_bw_print",
        "color_mode": "bw_print",
        "font_east_asia": "宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 15.0,
        "subtitle_size_pt": 10.5,
        "h1_size_pt": 13.5,
        "h2_size_pt": 12.0,
        "h3_size_pt": 10.5,
        "line_spacing": 1.45,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 0.0,
        "h2_before_pt": 6.0,
        "h2_after_pt": 2.0,
        "h3_before_pt": 3.0,
        "h3_after_pt": 0.0,
        "margins_cm": {"top": 2.0, "bottom": 2.0, "left": 2.0, "right": 2.0},
        "page_layout": "a4_portrait",
        "header_style": "single_line_compact",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": False,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 5,
        "essay_blank_lines": 6,
        "challenge_blank_lines": 10,
        "add_solve_prefix": False,
    },
    "homework_compact": {
        "preset": "homework_compact",
        "color_mode": "bw_print",
        "font_east_asia": "新宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 14.0,
        "subtitle_size_pt": 10.5,
        "h1_size_pt": 12.0,
        "h2_size_pt": 11.0,
        "h3_size_pt": 10.5,
        "line_spacing": 1.5,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 0.0,
        "h2_before_pt": 4.0,
        "h2_after_pt": 0.0,
        "h3_before_pt": 2.0,
        "h3_after_pt": 0.0,
        "margins_cm": {"top": 1.27, "bottom": 1.27, "left": 1.27, "right": 1.27},
        "page_layout": "a4_portrait",
        "header_style": "single_line_compact",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": False,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 5,
        "essay_blank_lines": 6,
        "challenge_blank_lines": 9,
        "add_solve_prefix": False,
    },
    "homework_challenge": {
        "preset": "homework_challenge",
        "color_mode": "bw_print",
        "font_east_asia": "新宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 14.0,
        "subtitle_size_pt": 10.5,
        "h1_size_pt": 12.0,
        "h2_size_pt": 11.5,
        "h3_size_pt": 10.5,
        "line_spacing": 1.5,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 0.0,
        "h2_before_pt": 4.0,
        "h2_after_pt": 0.0,
        "h3_before_pt": 2.0,
        "h3_after_pt": 0.0,
        "margins_cm": {"top": 2.5, "bottom": 2.5, "left": 2.0, "right": 2.0},
        "page_layout": "a4_portrait",
        "header_style": "single_line_compact",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": False,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 6,
        "essay_blank_lines": 8,
        "challenge_blank_lines": 12,
        "add_solve_prefix": False,
    },
    "study_guide_lesson": {
        "preset": "study_guide_lesson",
        "color_mode": "bw_print",
        "font_east_asia": "宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 15.0,
        "subtitle_size_pt": 12.0,
        "h1_size_pt": 13.5,
        "h2_size_pt": 12.0,
        "h3_size_pt": 10.5,
        "line_spacing": 1.45,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 0.0,
        "h2_before_pt": 6.0,
        "h2_after_pt": 2.0,
        "h3_before_pt": 3.0,
        "h3_after_pt": 0.0,
        "margins_cm": {"top": 2.0, "bottom": 2.0, "left": 2.0, "right": 2.0},
        "page_layout": "a4_portrait",
        "header_style": "two_line_lesson",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": False,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 4,
        "essay_blank_lines": 6,
        "challenge_blank_lines": 10,
        "add_solve_prefix": False,
    },
    "exam_formal": {
        "preset": "exam_formal",
        "color_mode": "bw_print",
        "font_east_asia": "新宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 15.5,
        "subtitle_size_pt": 10.5,
        "h1_size_pt": 13.5,
        "h2_size_pt": 12.0,
        "h3_size_pt": 10.5,
        "line_spacing": 1.45,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 0.0,
        "h2_before_pt": 6.0,
        "h2_after_pt": 2.0,
        "h3_before_pt": 3.0,
        "h3_after_pt": 0.0,
        "margins_cm": {"top": 2.54, "bottom": 2.54, "left": 1.91, "right": 1.91},
        "page_layout": "a4_portrait",
        "header_style": "single_line_compact",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": True,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 5,
        "essay_blank_lines": 10,
        "challenge_blank_lines": 16,
        "add_solve_prefix": False,
    },
    "project_study_guide": {
        "preset": "project_study_guide",
        "color_mode": "bw_print",
        "font_east_asia": "宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 20.0,
        "subtitle_size_pt": 11.5,
        "h1_size_pt": 15.0,
        "h2_size_pt": 13.0,
        "h3_size_pt": 11.0,
        "line_spacing": 1.4,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 2.0,
        "h2_before_pt": 8.0,
        "h2_after_pt": 3.0,
        "h3_before_pt": 4.0,
        "h3_after_pt": 1.0,
        "margins_cm": {"top": 2.0, "bottom": 2.0, "left": 2.0, "right": 2.0},
        "page_layout": "a4_portrait",
        "header_style": "centered_title",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": True,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 3,
        "essay_blank_lines": 5,
        "challenge_blank_lines": 6,
        "add_solve_prefix": False,
    },
    "research_formal": {
        "preset": "research_formal",
        "color_mode": "bw_print",
        "font_east_asia": "宋体",
        "font_ascii": "Times New Roman",
        "body_size_pt": 10.5,
        "title_size_pt": 16.0,
        "subtitle_size_pt": 11.0,
        "h1_size_pt": 14.0,
        "h2_size_pt": 12.0,
        "h3_size_pt": 10.5,
        "line_spacing": 1.33,
        "paragraph_before_pt": 0.0,
        "paragraph_after_pt": 2.0,
        "h2_before_pt": 8.0,
        "h2_after_pt": 3.0,
        "h3_before_pt": 4.0,
        "h3_after_pt": 1.0,
        "margins_cm": {"top": 2.05, "bottom": 2.05, "left": 2.3, "right": 2.3},
        "page_layout": "a4_portrait",
        "header_style": "centered_title",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": True,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 0,
        "essay_blank_lines": 0,
        "challenge_blank_lines": 0,
        "add_solve_prefix": False,
    },
    "editorial_color": {
        "preset": "editorial_color",
        "color_mode": "editorial",
        "font_east_asia": "Microsoft YaHei",
        "font_ascii": "Microsoft YaHei",
        "body_size_pt": 10.5,
        "title_size_pt": 18.0,
        "subtitle_size_pt": 11.0,
        "h1_size_pt": 15.0,
        "h2_size_pt": 13.0,
        "h3_size_pt": 11.5,
        "line_spacing": 1.35,
        "paragraph_before_pt": 1.5,
        "paragraph_after_pt": 4.0,
        "h2_before_pt": 10.0,
        "h2_after_pt": 4.0,
        "h3_before_pt": 7.0,
        "h3_after_pt": 2.5,
        "margins_cm": {"top": 2.16, "bottom": 2.16, "left": 2.29, "right": 2.29},
        "page_layout": "a4_portrait",
        "header_style": "centered_title",
        "show_watermark_header": False,
        "header_text": "",
        "show_page_number_footer": False,
        "no_essay_underlines": True,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": 4,
        "essay_blank_lines": 5,
        "challenge_blank_lines": 8,
        "add_solve_prefix": False,
    },
}

_BLANK_MARKER_RE = re.compile(
    r"^(?:"
    r"\[\[\s*(?:留白|空行|空白行?|blank|space)\s*[:：]?\s*(\d{1,2})?\s*\]\]"
    r"|\[\s*(?:留白|空行|空白行?|blank)\s*[:：]\s*(\d{1,2})\s*\]"
    r"|<!--\s*(?:blank|space|留白|空行)\s*[:：]?\s*(\d{1,2})\s*-->"
    r"|[（(]\s*(?:此处)?(?:留白|空|预留)\s*(\d{1,2})\s*行(?:作答|答题|空白)?\s*[）)]"
    r")$",
    re.IGNORECASE,
)
_PAGEBREAK_MARKER_RE = re.compile(
    r"^(?:\[\[\s*(?:分页|换页|pagebreak|page_break)\s*\]\]|\\pagebreak|={3,}\s*分页\s*={3,})$",
    re.IGNORECASE,
)
_STANDALONE_UNDERLINE_RE = re.compile(
    r"^(?:"
    r"[_\＿—－\-─━…·\.=~=\s]*[_\＿—─━]{5,}[_\＿—－\-─━…·\.=~=\s]*"
    r"|(?:解|答|证明|作答|解答|答题区?|过程|写在这里|我的思考|分析)\s*[:：]\s*[_\＿—－\-─━\s]{4,}"
    r"|(?:\[\s*答题区\s*\]|【\s*答题区\s*】|[（(]\s*(?:请在此处作答|预留作答空间|此处作答|学生作答区)\s*[）)])"
    r")$"
)
_DOCX_CALC_SECTION_KW = re.compile(r"(计算|解方程|化简|直接写出得数|竖式|脱式|口算与计算|解不等式)")
_DOCX_CHALLENGE_SECTION_KW = re.compile(r"(培优|压轴|拓展|挑战|提高|思考交流|综合探究|能力提升|选做|附加题)")
_DOCX_STUDY_GUIDE_BLOCK_RE = re.compile(
    r"^\s*(?:【\s*(?:例题?\s*\d*|变式\s*\d*|合作探究\s*\d*|自主探究\s*\d*|思考交流|探究\s*\d*|练习\s*\d*|巩固练习|迁移应用|拓展提升)\s*】)"
)
_DOCX_CHALLENGE_STEM_KW = re.compile(r"(动点|压轴|分类讨论|尺规作图|画图|作图|探究|是否存在|请说明理由)")
_DOCX_CALC_STEM_KW = re.compile(r"(?:^|\s|[\.．、])(?:计算|解方程|解下列方程|先化简|化简求值|解不等式|求下列|分解因式)")
_DOCX_SUBPART_3_RE = re.compile(r"^\s*[（(]\s*[3-9]\s*[）)]")


def _safe_clamp_float(val: Any, lo: float, hi: float, default: float) -> float:
    if val is None or val == "":
        return default
    try:
        return max(lo, min(hi, float(val)))
    except Exception:
        return default


def _safe_clamp_int(val: Any, lo: int, hi: int, default: int) -> int:
    if val is None or val == "":
        return default
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except Exception:
        return default


def _resolve_docx_style_spec(body: dict[str, Any]) -> dict[str, Any]:
    raw_spec = body.get("template_spec") if isinstance(body.get("template_spec"), dict) else {}
    preset_key = str(
        body.get("style_preset")
        or raw_spec.get("preset")
        or raw_spec.get("style_preset")
        or ""
    ).strip().lower()
    if preset_key not in DOCX_STYLE_PRESETS:
        if str(body.get("color_mode") or raw_spec.get("color_mode") or "").strip().lower() == "editorial":
            preset_key = "editorial_color"
        else:
            mkind = str(body.get("material_kind") or "").strip().lower()
            title_l = str(body.get("title") or "").lower()
            if any(k in title_l for k in ("期末", "期中", "模拟卷", "单元测试", "月考", "检测卷")):
                preset_key = "exam_formal"
            elif any(k in title_l for k in ("培优", "压轴")):
                preset_key = "homework_challenge"
            elif any(k in title_l for k in ("学案", "导学案", "探究单")):
                preset_key = "study_guide_lesson"
            elif any(k in title_l for k in ("作业", "练习", "分层", "小测", "计算")):
                preset_key = "homework_compact"
            elif any(k in title_l for k in ("校本", "课题", "纲要", "教研", "汇报", "总结")):
                preset_key = "research_formal"
            elif mkind in ("assessment", "worksheet") or body.get("include_exam_header"):
                preset_key = "school_bw_print"
            else:
                preset_key = "school_bw_print"

    base = dict(DOCX_STYLE_PRESETS[preset_key])
    base["margins_cm"] = dict(DOCX_STYLE_PRESETS[preset_key]["margins_cm"])

    def _pick(key: str, default: Any = None) -> Any:
        if key in body and body[key] is not None and body[key] != "":
            return body[key]
        if key in raw_spec and raw_spec[key] is not None and raw_spec[key] != "":
            return raw_spec[key]
        return default

    color_mode = str(_pick("color_mode", base["color_mode"])).strip().lower()
    base["color_mode"] = "editorial" if color_mode == "editorial" else "bw_print"

    ea = str(_pick("font_east_asia", base["font_east_asia"])).strip()
    if ea:
        base["font_east_asia"] = ea[:40]
    asc = str(_pick("font_ascii", base["font_ascii"])).strip()
    if asc:
        base["font_ascii"] = asc[:40]

    base["body_size_pt"] = _safe_clamp_float(_pick("body_size_pt"), 8.0, 18.0, base["body_size_pt"])
    base["title_size_pt"] = _safe_clamp_float(_pick("title_size_pt"), 11.0, 28.0, base["title_size_pt"])
    base["subtitle_size_pt"] = _safe_clamp_float(_pick("subtitle_size_pt"), 9.0, 18.0, base["subtitle_size_pt"])
    base["h1_size_pt"] = _safe_clamp_float(_pick("h1_size_pt"), 10.5, 22.0, base["h1_size_pt"])
    base["h2_size_pt"] = _safe_clamp_float(_pick("h2_size_pt"), 10.0, 18.0, base["h2_size_pt"])
    base["h3_size_pt"] = _safe_clamp_float(_pick("h3_size_pt"), 9.5, 16.0, base["h3_size_pt"])
    base["line_spacing"] = _safe_clamp_float(_pick("line_spacing"), 1.0, 2.6, base["line_spacing"])
    base["paragraph_before_pt"] = _safe_clamp_float(_pick("paragraph_before_pt"), 0.0, 24.0, base["paragraph_before_pt"])
    base["paragraph_after_pt"] = _safe_clamp_float(_pick("paragraph_after_pt"), 0.0, 24.0, base["paragraph_after_pt"])
    base["h2_before_pt"] = _safe_clamp_float(_pick("h2_before_pt"), 0.0, 24.0, base["h2_before_pt"])
    base["h2_after_pt"] = _safe_clamp_float(_pick("h2_after_pt"), 0.0, 18.0, base["h2_after_pt"])
    base["h3_before_pt"] = _safe_clamp_float(_pick("h3_before_pt"), 0.0, 18.0, base["h3_before_pt"])
    base["h3_after_pt"] = _safe_clamp_float(_pick("h3_after_pt"), 0.0, 12.0, base["h3_after_pt"])

    # If caller sets question_spacing_pt=0 explicitly, zero out body paragraph spacing
    if _pick("question_spacing_pt") is not None:
        qs = _safe_clamp_float(_pick("question_spacing_pt"), 0.0, 36.0, 0.0)
        if qs == 0.0:
            base["paragraph_before_pt"] = 0.0
            base["paragraph_after_pt"] = 0.0

    raw_margins = _pick("margins_cm") or _pick("margin_cm")
    if isinstance(raw_margins, (int, float)):
        mv = _safe_clamp_float(raw_margins, 0.8, 4.0, 2.0)
        base["margins_cm"] = {"top": mv, "bottom": mv, "left": mv, "right": mv}
    elif isinstance(raw_margins, dict):
        for side in ("top", "bottom", "left", "right"):
            if side in raw_margins:
                base["margins_cm"][side] = _safe_clamp_float(raw_margins.get(side), 0.8, 4.0, base["margins_cm"][side])

    layout = str(_pick("page_layout", base["page_layout"])).strip().lower()
    if layout in ("a4_portrait", "a3_two_col", "b4_two_col"):
        base["page_layout"] = layout

    hs = str(_pick("header_style", base["header_style"])).strip().lower()
    if hs in ("single_line_compact", "two_line_lesson", "exam_full", "centered_title", "none"):
        base["header_style"] = hs

    if _pick("show_watermark_header") is not None:
        base["show_watermark_header"] = bool(_pick("show_watermark_header"))
    base["header_text"] = str(_pick("header_text", base["header_text"]) or "").strip()[:80]
    if _pick("show_page_number_footer") is not None:
        base["show_page_number_footer"] = bool(_pick("show_page_number_footer"))
    if _pick("no_essay_underlines") is not None:
        base["no_essay_underlines"] = bool(_pick("no_essay_underlines"))
    if _pick("preserve_blank_lines") is not None:
        base["preserve_blank_lines"] = bool(_pick("preserve_blank_lines"))

    base["question_blank_lines"] = _safe_clamp_int(_pick("question_blank_lines"), 0, 12, base["question_blank_lines"])
    # Support legacy alias answer_blank_lines if essay_blank_lines wasn't explicitly set
    explicit_essay = _pick("essay_blank_lines")
    if explicit_essay is None and _pick("answer_blank_lines") is not None:
        explicit_essay = _pick("answer_blank_lines")
    base["calc_blank_lines"] = _safe_clamp_int(_pick("calc_blank_lines"), 0, 20, base["calc_blank_lines"])
    base["essay_blank_lines"] = _safe_clamp_int(explicit_essay, 0, 24, base["essay_blank_lines"])
    base["challenge_blank_lines"] = _safe_clamp_int(_pick("challenge_blank_lines"), 0, 28, base["challenge_blank_lines"])

    # Strict default: NO auto `解：` prefix unless explicitly enabled!
    if _pick("add_solve_prefix") is not None:
        base["add_solve_prefix"] = bool(_pick("add_solve_prefix"))
    else:
        base["add_solve_prefix"] = False

    if base["color_mode"] == "editorial":
        base["ink_color"] = (34, 40, 49)
        base["title_color"] = (28, 36, 48)
        base["h1_color"] = (28, 36, 48)
        base["h2_color"] = (194, 89, 56)
        base["h3_color"] = (30, 58, 95)
        base["muted_color"] = (90, 98, 110)
        base["table_header_bg"] = "1E3A5F"
        base["table_header_color"] = (255, 255, 255)
        base["table_alt_bg"] = "F7F8FA"
    else:
        base["ink_color"] = (0, 0, 0)
        base["title_color"] = (0, 0, 0)
        base["h1_color"] = (0, 0, 0)
        base["h2_color"] = (0, 0, 0)
        base["h3_color"] = (0, 0, 0)
        base["muted_color"] = (0, 0, 0)
        base["table_header_bg"] = "F2F2F2"
        base["table_header_color"] = (0, 0, 0)
        base["table_alt_bg"] = "FFFFFF"

    return base


def _add_pure_blank_paragraph(doc: DocxDocument, spec: dict[str, Any], text_prefix: str = ""):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = DocxPt(0)
    p.paragraph_format.space_after = DocxPt(0)
    p.paragraph_format.line_spacing = spec["line_spacing"]
    if text_prefix:
        r = p.add_run(text_prefix)
        _set_docx_run_font(
            r,
            font_name=spec["font_east_asia"],
            size_pt=spec["body_size_pt"],
            color=spec["ink_color"],
            ascii_font=spec["font_ascii"],
        )
    else:
        # Set paragraph mark rPr so Word/WPS gives exact body-height Enter blank lines
        pPr = p._p.get_or_add_pPr()
        rPr = OxmlElement("w:rPr")
        rFonts = OxmlElement("w:rFonts")
        rFonts.set(qn("w:eastAsia"), spec["font_east_asia"])
        rFonts.set(qn("w:ascii"), spec["font_ascii"])
        rFonts.set(qn("w:hAnsi"), spec["font_ascii"])
        rPr.append(rFonts)
        sz_val = str(int(round(spec["body_size_pt"] * 2)))
        sz = OxmlElement("w:sz")
        sz.set(qn("w:val"), sz_val)
        szCs = OxmlElement("w:szCs")
        szCs.set(qn("w:val"), sz_val)
        rPr.append(sz)
        rPr.append(szCs)
        pPr.append(rPr)
    return p


def _clean_docx_inline_math(text: str) -> str:
    """Convert raw inline LaTeX ($3x+5=2x+9$, \\times, \\frac{a}{b}, etc.) into clean readable Word math text."""
    if not text or ("$" not in text and "\\" not in text):
        return text

    def _convert_expr(expr: str) -> str:
        s = expr.strip()
        # Basic \frac{a}{b} -> a/b (single level)
        s = re.sub(r"\\d?frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", s)
        repls = [
            (r"\times", "×"),
            (r"\cdot", "·"),
            (r"\div", "÷"),
            (r"\pm", "±"),
            (r"\leq", "≤"),
            (r"\le", "≤"),
            (r"\geq", "≥"),
            (r"\ge", "≥"),
            (r"\neq", "≠"),
            (r"\ne", "≠"),
            (r"\approx", "≈"),
            (r"\angle", "∠"),
            (r"\triangle", "△"),
            (r"\perp", "⊥"),
            (r"\parallel", "∥"),
            (r"\pi", "π"),
            (r"^\circ", "°"),
            (r"\circ", "°"),
            (r"\because", "∵"),
            (r"\therefore", "∴"),
            (r"\sqrt", "√"),
            (r"\left", ""),
            (r"\right", ""),
        ]
        for k, v in repls:
            s = s.replace(k, v)
        s = re.sub(r"\\text\{([^{}]*)\}", r"\1", s)
        return s

    out = re.sub(r"\$\$([^$]+)\$\$", lambda m: _convert_expr(m.group(1)), text)
    out = re.sub(r"\$([^$\n]+)\$", lambda m: _convert_expr(m.group(1)), out)
    return out


_DOCX_MATH_SPLIT_RE = re.compile(r"(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])")


def _build_omml_fallback_run(
    p,
    latex_expr: str,
    size_pt: float = 10.5,
    base_color: tuple[int, int, int] = (0, 0, 0),
    font_name: str = "宋体",
):
    """Build `<w:r>` fallback for `<mc:Fallback>` (240DPI transparent PNG for 2D math, else italic Cambria Math)."""
    fb_run_el = None
    try:
        if _latex_wf.needs_visual_math_fallback(latex_expr):
            png_info = _latex_wf.latex_to_fallback_png(latex_expr, font_size_pt=size_pt, dpi=240)
            if png_info is not None:
                png_bytes, w_pt, h_pt, depth_pt = png_info
                tmp_run = p.add_run()
                tmp_run.add_picture(io.BytesIO(png_bytes), width=DocxPt(w_pt), height=DocxPt(h_pt))
                fb_run_el = tmp_run._r
                p._p.remove(fb_run_el)
                # Shift inline formula image down by its typographic descender depth (half-points)
                shift_hp = -int(round(max(0.0, depth_pt) * 2.0))
                if shift_hp != 0:
                    rpr = fb_run_el.find(qn("w:rPr"))
                    if rpr is None:
                        rpr = OxmlElement("w:rPr")
                        fb_run_el.insert(0, rpr)
                    pos_el = OxmlElement("w:position")
                    pos_el.set(qn("w:val"), str(shift_hp))
                    rpr.append(pos_el)
    except Exception:
        fb_run_el = None

    if fb_run_el is None:
        readable = _latex_wf.latex_to_readable_text(latex_expr) or _clean_docx_inline_math(latex_expr)
        tmp_run = p.add_run(readable)
        _set_docx_run_font(
            tmp_run,
            font_name=font_name,
            size_pt=size_pt,
            bold=False,
            color=base_color,
            ascii_font="Cambria Math",
        )
        tmp_run.italic = bool(re.search(r"[A-Za-z]", readable))
        fb_run_el = tmp_run._r
        p._p.remove(fb_run_el)
    return fb_run_el


def _has_xml_ancestor_local(el, local_name: str) -> bool:
    cur = el.getparent()
    while cur is not None:
        tag = cur.tag if isinstance(cur.tag, str) else ""
        if tag.rsplit("}", 1)[-1] == local_name:
            return True
        cur = cur.getparent()
    return False


def _infer_omml_font_size_pt(target_el, p_el, default_pt: float = 10.5) -> float:
    for node in (target_el, p_el):
        try:
            for sz in node.xpath(".//*[local-name()='sz']"):
                val = sz.get(qn("w:val")) or sz.get("val")
                if val:
                    pt = int(val) / 2.0
                    if 6.0 <= pt <= 36.0:
                        return pt
        except Exception:
            continue
    return default_pt


def _iter_docx_paragraphs_all(doc: DocxDocument):
    """Yield every unique Paragraph across document body, nested tables, and defined headers/footers."""
    seen_p: set = set()

    def _walk(container):
        for p in getattr(container, "paragraphs", ()):
            if p._p not in seen_p:
                seen_p.add(p._p)
                yield p
        for tbl in getattr(container, "tables", ()):
            seen_tc: set = set()
            for row in tbl.rows:
                for cell in row.cells:
                    if cell._tc in seen_tc:
                        continue
                    seen_tc.add(cell._tc)
                    yield from _walk(cell)

    yield from _walk(doc)
    for sec in doc.sections:
        for hf_attr in (
            "header",
            "footer",
            "first_page_header",
            "first_page_footer",
            "even_page_header",
            "even_page_footer",
        ):
            try:
                hf = getattr(sec, hf_attr, None)
                if hf is None:
                    continue
                # Avoid materializing empty header/footer XML parts on sections with no definition
                if getattr(hf, "is_linked_to_previous", False):
                    continue
                yield from _walk(hf)
            except Exception:
                continue


def ensure_docx_omml_quicklook_compat(
    doc: DocxDocument,
    default_size_pt: float = 10.5,
    default_font: str = "宋体",
    default_color: tuple[int, int, int] = (0, 0, 0),
) -> int:
    """Wrap every bare `<m:oMath>` / `<m:oMathPara>` in `<mc:AlternateContent>` with a QuickLook fallback run.

    Idempotent: skips any OMML node that already has an `<mc:AlternateContent>` ancestor.
    Handles paragraphs in body, tables (including nested), and headers/footers.
    Returns the number of equations wrapped.
    """
    wrapped_count = 0
    for p in _iter_docx_paragraphs_all(doc):
        p_el = p._p
        # 1. Wrap bare display <m:oMathPara> elements first so child <m:oMath> stay valid inside <mc:Choice>
        omath_paras = [
            el for el in p_el.xpath(".//*[local-name()='oMathPara']")
            if not _has_xml_ancestor_local(el, "AlternateContent")
            and not _has_xml_ancestor_local(el, "oMathPara")
            and not _has_xml_ancestor_local(el, "oMath")
            and el.xpath(".//*[local-name()='oMath']")
        ]
        # 2. Then wrap standalone inline <m:oMath> elements not inside <m:oMathPara>
        inline_omaths = [
            el for el in p_el.xpath(".//*[local-name()='oMath']")
            if not _has_xml_ancestor_local(el, "AlternateContent")
            and not _has_xml_ancestor_local(el, "oMathPara")
            and not _has_xml_ancestor_local(el, "oMath")
        ]
        for target_el in (*omath_paras, *inline_omaths):
            parent = target_el.getparent()
            if parent is None or _has_xml_ancestor_local(target_el, "AlternateContent"):
                continue
            try:
                if target_el.tag.rsplit("}", 1)[-1] == "oMathPara":
                    for sub_m in target_el.xpath(".//*[local-name()='oMath']"):
                        _latex_wf._unwrap_redundant_omml_boxes(sub_m)
                else:
                    _latex_wf._unwrap_redundant_omml_boxes(target_el)
                latex_expr = _latex_wf.omml_to_latex(target_el)
                fb_input = latex_expr if latex_expr else "".join(target_el.itertext()).strip()
                sz_pt = _infer_omml_font_size_pt(target_el, p_el, default_pt=default_size_pt)
                fb_run_el = _build_omml_fallback_run(
                    p,
                    fb_input,
                    size_pt=sz_pt,
                    base_color=default_color,
                    font_name=default_font,
                )
                parent = target_el.getparent()
                if parent is None:
                    continue
                parent_local = parent.tag.rsplit("}", 1)[-1]
                if parent_local == "r" and parent.getparent() is not None:
                    # Jyeoo / WPS / Aspose nest <m:oMath> inside <w:r>; hoist <mc:AlternateContent>
                    # to <w:p> level (splitting <w:r> if sibling text runs exist) so <w:r> is never nested.
                    from copy import deepcopy as _dc
                    from lxml import etree as _et
                    r_el = parent
                    gp = r_el.getparent()
                    r_children = list(r_el)
                    t_pos = r_children.index(target_el)
                    rpr_el = next((c for c in r_children if c.tag.rsplit("}", 1)[-1] == "rPr"), None)
                    before_nodes = [c for c in r_children[:t_pos] if c is not rpr_el]
                    after_nodes = [c for c in r_children[t_pos + 1:] if c is not rpr_el]
                    r_idx = list(gp).index(r_el)
                    try:
                        alt_el = _latex_wf.wrap_omml_with_fallback(target_el, fb_run_el)
                        gp.remove(r_el)
                        ins_at = r_idx
                        if before_nodes:
                            b_run = _et.Element(r_el.tag, r_el.attrib)
                            if rpr_el is not None:
                                b_run.append(_dc(rpr_el))
                            for bn in before_nodes:
                                b_run.append(bn)
                            gp.insert(ins_at, b_run)
                            ins_at += 1
                        gp.insert(ins_at, alt_el)
                        ins_at += 1
                        if after_nodes:
                            a_run = _et.Element(r_el.tag, r_el.attrib)
                            if rpr_el is not None:
                                a_run.append(_dc(rpr_el))
                            for an in after_nodes:
                                a_run.append(an)
                            gp.insert(ins_at, a_run)
                        wrapped_count += 1
                    except Exception:
                        if target_el.getparent() is None:
                            r_el.insert(t_pos, target_el)
                        if r_el.getparent() is None:
                            gp.insert(r_idx, r_el)
                        raise
                else:
                    idx = list(parent).index(target_el)
                    try:
                        alt_el = _latex_wf.wrap_omml_with_fallback(target_el, fb_run_el)
                        parent.insert(idx, alt_el)
                        wrapped_count += 1
                    except Exception:
                        if target_el.getparent() is None:
                            parent.insert(idx, target_el)
                        raise
            except Exception as exc:
                log.debug("OMML QuickLook fallback wrap skipped for equation: %s", exc)
    return wrapped_count


def _add_docx_formatted_runs(
    p,
    text: str,
    size_pt: float = 10.5,
    base_color: tuple[int, int, int] = (0, 0, 0),
    font_name: str = "宋体",
    ascii_font: str | None = "Times New Roman",
):
    raw_text = str(text or "")
    if not raw_text:
        return
    # Split out LaTeX math spans and compile each into native Word OMML (<m:oMath>) equations!
    tokens = _DOCX_MATH_SPLIT_RE.split(raw_text)
    for tok in tokens:
        if not tok:
            continue
        is_math = (
            (tok.startswith("$$") and tok.endswith("$$") and len(tok) > 4)
            or (tok.startswith("$") and tok.endswith("$") and len(tok) > 2)
            or (tok.startswith(r"\(") and tok.endswith(r"\)") and len(tok) > 4)
            or (tok.startswith(r"\[") and tok.endswith(r"\]") and len(tok) > 4)
        )
        if is_math:
            omml_el = _latex_wf.latex_to_omml_element(tok, font_size_pt=size_pt)
            if omml_el is not None:
                # Build mc:Fallback so Apple QuickLook (iOS/macOS/WeChat) displays formulas instead of blank holes
                fb_run_el = _build_omml_fallback_run(
                    p,
                    tok,
                    size_pt=size_pt,
                    base_color=base_color,
                    font_name=font_name,
                )
                p._p.append(_latex_wf.wrap_omml_with_fallback(omml_el, fb_run_el))
                continue
            fallback_txt = _latex_wf.latex_to_readable_text(tok) or _clean_docx_inline_math(tok)
            run = p.add_run(fallback_txt)
            _set_docx_run_font(run, font_name=font_name, size_pt=size_pt, bold=False, color=base_color, ascii_font=ascii_font)
            continue

        cleaned = _clean_docx_inline_math(tok)
        parts = re.split(r"(\*\*[^*]+\*\*)", cleaned)
        for part in parts:
            if not part:
                continue
            if part.startswith("**") and part.endswith("**") and len(part) > 4:
                run = p.add_run(part[2:-2])
                _set_docx_run_font(run, font_name=font_name, size_pt=size_pt, bold=True, color=base_color, ascii_font=ascii_font)
            else:
                run = p.add_run(part)
                _set_docx_run_font(run, font_name=font_name, size_pt=size_pt, bold=False, color=base_color, ascii_font=ascii_font)


def _add_docx_table(doc: DocxDocument, headers: list[str], rows: list[list[str]], spec: dict[str, Any] | None = None):
    st = spec or DOCX_STYLE_PRESETS["school_bw_print"]
    ink = st.get("ink_color", (0, 0, 0))
    hdr_bg = st.get("table_header_bg", "F2F2F2")
    hdr_fg = st.get("table_header_color", (0, 0, 0))
    alt_bg = st.get("table_alt_bg", "FFFFFF")
    ea_font = st.get("font_east_asia", "宋体")
    asc_font = st.get("font_ascii", "Times New Roman")
    body_sz = max(9.0, float(st.get("body_size_pt", 10.5)) - 0.5)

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
            p.paragraph_format.space_before = DocxPt(2.5)
            p.paragraph_format.space_after = DocxPt(2.5)
            run = p.add_run(val)
            _set_docx_run_font(run, font_name=ea_font, size_pt=body_sz, bold=True, color=hdr_fg, ascii_font=asc_font)
            if hdr_bg and hdr_bg != "FFFFFF":
                _shade_docx_cell(hdr_cells[c], hdr_bg)
        row_idx = 1
    for idx, r in enumerate(rows):
        cells = tbl.rows[row_idx + idx].cells
        bg = alt_bg if idx % 2 == 1 else "FFFFFF"
        for c in range(cols):
            val = str(r[c]) if c < len(r) else ""
            cells[c].text = ""
            p = cells[c].paragraphs[0]
            p.paragraph_format.space_before = DocxPt(2.0)
            p.paragraph_format.space_after = DocxPt(2.0)
            _add_docx_formatted_runs(p, val, size_pt=body_sz, base_color=ink, font_name=ea_font, ascii_font=asc_font)
            if bg and bg != "FFFFFF":
                _shade_docx_cell(cells[c], bg)
    gap_p = doc.add_paragraph()
    gap_p.paragraph_format.space_before = DocxPt(0)
    gap_p.paragraph_format.space_after = DocxPt(0 if st.get("color_mode") == "bw_print" else 4)


def _render_markdown_into_docx(
    doc: DocxDocument,
    md_text: str,
    spec: dict[str, Any] | None = None,
    is_answer_key: bool = False,
    stats: dict[str, int] | None = None,
):
    st = spec or _resolve_docx_style_spec({})
    ea_font = st["font_east_asia"]
    asc_font = st["font_ascii"]
    body_sz = st["body_size_pt"]
    ink = st["ink_color"]
    line_sp = st["line_spacing"]
    p_before = st["paragraph_before_pt"]
    p_after = st["paragraph_after_pt"]
    no_underlines = bool(st.get("no_essay_underlines", True)) and not is_answer_key
    preserve_blanks = bool(st.get("preserve_blank_lines", True)) and not is_answer_key

    lines = (md_text or "").replace("\r\n", "\n").split("\n")
    i = 0
    last_kind = "start"  # start | heading | content | blank | table | break
    while i < len(lines):
        raw = lines[i]
        s = raw.strip()

        # 1. Consecutive blank lines — preserve intentional blank lines instead of silently dropping!
        if not s:
            blank_run = 0
            while i < len(lines) and not lines[i].strip():
                blank_run += 1
                i += 1
            if not preserve_blanks or last_kind in ("start", "break"):
                continue
            next_s = lines[i].strip() if i < len(lines) else ""
            next_is_heading = next_s.startswith("#") or bool(_PAGEBREAK_MARKER_RE.match(next_s))
            if blank_run >= 2:
                emit_n = min(25, blank_run)
                for _ in range(emit_n):
                    _add_pure_blank_paragraph(doc, st)
                    if stats is not None:
                        stats["preserved_blank_lines"] = stats.get("preserved_blank_lines", 0) + 1
                last_kind = "blank"
            elif blank_run == 1 and last_kind == "content" and next_s and not next_is_heading:
                # Keep a single blank line only when explicit question_blank_lines isn't rewriting gaps
                # and previous line wasn't a Markdown list/table separator
                if not next_s.startswith("|") and not re.match(r"^[-*•]\s+", next_s):
                    if st.get("question_blank_lines", 0) == 0 and st.get("color_mode") == "bw_print":
                        # Standard markdown puts 1 newline between paragraphs; do NOT spam blank lines
                        # between choice options (A./B./C./D.) or right before sub-options.
                        prev_txt = (doc.paragraphs[-1].text or "").strip() if doc.paragraphs else ""
                        if not _DOCX_OPTION_LINE_RE.match(next_s) and not _DOCX_MAJOR_SECTION_RE.match(prev_txt):
                            if _DOCX_QUESTION_START_RE.match(next_s) and not _DOCX_OPTION_LINE_RE.match(prev_txt):
                                pass  # Handled cleanly by _ensure_docx_blank_lines
            continue

        # 2. Explicit page-break markers
        if _PAGEBREAK_MARKER_RE.match(s):
            doc.add_page_break()
            last_kind = "break"
            i += 1
            continue

        # 3. Explicit blank-line markers: [[留白:6]], [[空行:8]], [blank:5], （留白6行）
        bm = _BLANK_MARKER_RE.match(s)
        if bm:
            n_str = next((g for g in bm.groups() if g), None)
            n_lines = _safe_clamp_int(n_str, 1, 25, max(4, st.get("essay_blank_lines", 6)))
            if not is_answer_key:
                for _ in range(n_lines):
                    _add_pure_blank_paragraph(doc, st)
                    if stats is not None:
                        stats["marker_blank_lines"] = stats.get("marker_blank_lines", 0) + 1
                last_kind = "blank"
            i += 1
            continue

        # 4. Horizontal rule --- / *** / ___: NEVER accidentally split a worksheet into pages!
        if s in ("---", "***", "___") or re.match(r"^[-*_]{3,}\s*$", s):
            if no_underlines and "_" in s and len(s) >= 5:
                _add_pure_blank_paragraph(doc, st)
                if stats is not None:
                    stats["stripped_underlines"] = stats.get("stripped_underlines", 0) + 1
                last_kind = "blank"
            elif st.get("color_mode") == "editorial" and s == "---":
                _add_pure_blank_paragraph(doc, st)
                last_kind = "blank"
            i += 1
            continue

        # 5. Strip standalone essay answer horizontal underlines -> real pure <w:p/> blank paragraphs!
        if no_underlines and _STANDALONE_UNDERLINE_RE.match(s):
            prefix = ""
            if st.get("add_solve_prefix") and re.match(r"^(?:解|证明|答)\s*[:：]", s):
                m_pre = re.match(r"^(解|证明|答)\s*[:：]", s)
                prefix = f"{m_pre.group(1)}：" if m_pre else ""
            _add_pure_blank_paragraph(doc, st, text_prefix=prefix)
            if stats is not None:
                stats["stripped_underlines"] = stats.get("stripped_underlines", 0) + 1
            last_kind = "blank"
            i += 1
            continue

        # 6. Strip stray standalone `解：` when add_solve_prefix is False
        if no_underlines and not st.get("add_solve_prefix") and re.match(r"^\s*解\s*[:：]\s*$", s):
            _add_pure_blank_paragraph(doc, st)
            last_kind = "blank"
            i += 1
            continue

        # 7. Markdown table detection
        if s.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip()):
            hdr = [c.strip() for c in s.strip("|").split("|")]
            i += 2
            tbl_rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                tbl_rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            _add_docx_table(doc, hdr, tbl_rows, spec=st)
            last_kind = "table"
            continue

        if s.startswith("### "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(st["h3_before_pt"])
            p.paragraph_format.space_after = DocxPt(st["h3_after_pt"])
            p.paragraph_format.line_spacing = line_sp
            p.paragraph_format.keep_with_next = True
            run = p.add_run(s[4:].strip())
            _set_docx_run_font(run, font_name=ea_font, size_pt=st["h3_size_pt"], bold=True, color=st["h3_color"], ascii_font=asc_font)
            last_kind = "heading"
            i += 1
            continue
        if s.startswith("## "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(st["h2_before_pt"])
            p.paragraph_format.space_after = DocxPt(st["h2_after_pt"])
            p.paragraph_format.line_spacing = line_sp
            p.paragraph_format.keep_with_next = True
            run = p.add_run(s[3:].strip())
            _set_docx_run_font(run, font_name=ea_font, size_pt=st["h2_size_pt"], bold=True, color=st["h2_color"], ascii_font=asc_font)
            last_kind = "heading"
            i += 1
            continue
        if s.startswith("# "):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(st["h2_before_pt"] + 2.0)
            p.paragraph_format.space_after = DocxPt(st["h2_after_pt"] + 1.0)
            p.paragraph_format.line_spacing = line_sp
            p.paragraph_format.keep_with_next = True
            run = p.add_run(s[2:].strip())
            _set_docx_run_font(run, font_name=ea_font, size_pt=st["h1_size_pt"], bold=True, color=st["h1_color"], ascii_font=asc_font)
            last_kind = "heading"
            i += 1
            continue
        if s.startswith("> "):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = DocxInches(0.2)
            p.paragraph_format.space_before = DocxPt(p_before)
            p.paragraph_format.space_after = DocxPt(p_after)
            p.paragraph_format.line_spacing = line_sp
            _add_docx_formatted_runs(p, s[2:].strip(), size_pt=max(9.5, body_sz - 0.5), base_color=st["muted_color"], font_name=ea_font, ascii_font=asc_font)
            last_kind = "content"
            i += 1
            continue
        if re.match(r"^[-*•]\s+", s):
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_before = DocxPt(p_before)
            p.paragraph_format.space_after = DocxPt(p_after)
            p.paragraph_format.line_spacing = line_sp
            _add_docx_formatted_runs(p, re.sub(r"^[-*•]\s+", "", s), size_pt=body_sz, base_color=ink, font_name=ea_font, ascii_font=asc_font)
            last_kind = "content"
            i += 1
            continue

        # Also clean inline trailing marker like `...。（留白8行）` or `...[[留白:8]]`
        inline_blanks = 0
        m_inline = re.search(
            r"\s*(?:\[\[\s*(?:留白|空行|blank)\s*[:：]?\s*(\d{1,2})\s*\]\]|[（(]\s*(?:留白|空)\s*(\d{1,2})\s*行\s*[）)])\s*$",
            s,
            re.IGNORECASE,
        )
        if m_inline and not is_answer_key:
            n_val = m_inline.group(1) or m_inline.group(2)
            inline_blanks = _safe_clamp_int(n_val, 1, 25, 0)
            s = s[: m_inline.start()].rstrip()

        if s:
            p = doc.add_paragraph()
            p.paragraph_format.space_before = DocxPt(p_before)
            p.paragraph_format.space_after = DocxPt(p_after)
            p.paragraph_format.line_spacing = line_sp
            _add_docx_formatted_runs(p, s, size_pt=body_sz, base_color=ink, font_name=ea_font, ascii_font=asc_font)
            last_kind = "content"
        if inline_blanks > 0:
            for _ in range(inline_blanks):
                _add_pure_blank_paragraph(doc, st)
                if stats is not None:
                    stats["marker_blank_lines"] = stats.get("marker_blank_lines", 0) + 1
            last_kind = "blank"
        i += 1


def _ensure_docx_question_blank_lines(
    doc: DocxDocument,
    spec: dict[str, Any],
    stop_before_el: Any = None,
) -> int:
    q_blanks = int(spec.get("question_blank_lines") or 0)
    calc_blanks = int(spec.get("calc_blank_lines") or 0)
    essay_blanks = int(spec.get("essay_blank_lines") or 0)
    challenge_blanks = int(spec.get("challenge_blank_lines") or 0)
    if max(q_blanks, calc_blanks, essay_blanks, challenge_blanks) <= 0:
        return 0

    add_solve = bool(spec.get("add_solve_prefix", False))
    ea_font = spec["font_east_asia"]
    asc_font = spec["font_ascii"]
    body_sz = float(spec["body_size_pt"])
    line_sp = float(spec["line_spacing"])

    section_mode = "auto"  # auto | objective | calc | essay | challenge
    records: list[tuple[Any, int, int, bool]] = []  # (anchor_el, existing_blanks, target_blanks, has_solve)

    cur_anchor = None
    cur_stem = ""
    cur_has_options = False
    cur_has_subpart3 = False
    cur_has_fill_blank = False
    cur_has_solve = False
    cur_existing = 0
    cur_is_study_block = False

    def _compute_target() -> int:
        if cur_has_options:
            return q_blanks
        if section_mode == "objective":
            return q_blanks
        if cur_has_fill_blank and section_mode == "auto" and not cur_is_study_block and not _DOCX_CALC_STEM_KW.search(cur_stem):
            return q_blanks
        if section_mode == "challenge" or cur_has_subpart3 or _DOCX_CHALLENGE_STEM_KW.search(cur_stem):
            return max(q_blanks, challenge_blanks)
        if section_mode == "calc" or _DOCX_CALC_STEM_KW.search(cur_stem):
            return max(q_blanks, calc_blanks)
        if section_mode == "essay" or cur_is_study_block:
            return max(q_blanks, essay_blanks)
        return q_blanks

    def _flush():
        nonlocal cur_anchor, cur_stem, cur_has_options, cur_has_subpart3, cur_has_fill_blank, cur_has_solve, cur_existing, cur_is_study_block
        if cur_anchor is not None:
            tgt = _compute_target()
            if tgt > 0:
                records.append((cur_anchor, cur_existing, tgt, cur_has_solve))
        cur_anchor = None
        cur_stem = ""
        cur_has_options = False
        cur_has_subpart3 = False
        cur_has_fill_blank = False
        cur_has_solve = False
        cur_existing = 0
        cur_is_study_block = False

    for p in list(doc.paragraphs):
        if stop_before_el is not None and p._p is stop_before_el:
            break
        txt = (p.text or "").strip()
        has_rich = _paragraph_has_rich_object(p._p)
        if _DOCX_APPENDIX_HEADING_RE.match(txt):
            break

        # Skip header/title block lines before any section or question
        sec_m = _DOCX_MAJOR_SECTION_RE.match(txt)
        is_lesson_stage = bool(re.match(r"^\s*第[一二三四五六七八九十]+环节", txt))
        if sec_m or is_lesson_stage:
            _flush()
            stitle = sec_m.group(1) if sec_m else txt
            if _DOCX_OBJECTIVE_SECTION_KW.search(stitle):
                section_mode = "objective"
            elif _DOCX_CHALLENGE_SECTION_KW.search(stitle):
                section_mode = "challenge"
            elif _DOCX_CALC_SECTION_KW.search(stitle):
                section_mode = "calc"
            elif _DOCX_ESSAY_SECTION_KW.search(stitle) or any(k in stitle for k in ("例题", "随堂练习", "探究新知", "分层练习", "基础过关", "巩固")):
                section_mode = "essay"
            else:
                section_mode = "auto"
            continue

        # Detect study-guide blocks like 【例题1】 / 【合作探究】
        if _DOCX_STUDY_GUIDE_BLOCK_RE.match(txt):
            _flush()
            cur_anchor = p._p
            cur_stem = txt
            cur_is_study_block = True
            cur_existing = 0
            continue

        # Ignore top-level (1) (2) subparts as standalone question resets; only reset on main numbered questions `1.` `1、` `第1题`
        is_subpart = bool(re.match(r"^\s*[（(]\s*\d{1,2}\s*[）)]", txt))
        is_main_q = bool(re.match(r"^\s*(?:\d{1,3}[\.．、\)）]|第\s*\d{1,3}\s*题)", txt)) and not is_subpart
        if is_main_q:
            _flush()
            cur_anchor = p._p
            cur_stem = txt
            cur_has_fill_blank = bool(re.search(r"_{3,}|＿{3,}|（\s{2,}）|\(\s{2,}\)", txt))
            cur_has_solve = bool(re.search(r"^\s*解\s*[:：]", txt))
            cur_existing = 0
            continue

        if cur_anchor is not None:
            if not txt and not has_rich:
                cur_existing += 1
            else:
                # If a table sits immediately after this paragraph and before next content, still fine
                cur_anchor = p._p
                cur_existing = 0
                if _DOCX_OPTION_LINE_RE.match(txt):
                    cur_has_options = True
                if _DOCX_SUBPART_3_RE.match(txt):
                    cur_has_subpart3 = True
                if re.match(r"^\s*解\s*[:：]\s*$", txt):
                    cur_has_solve = True
                if len(cur_stem) < 120:
                    cur_stem += " " + txt

    _flush()

    inserted = 0
    for anchor_el, existing, target, has_solve in records:
        need = max(0, target - existing)
        if need <= 0:
            continue
        # Insert after any already-existing trailing empty paragraphs so ordering stays clean
        cursor = anchor_el
        for _ in range(existing):
            nxt = cursor.getnext()
            if nxt is not None and nxt.tag == qn("w:p"):
                cursor = nxt
            else:
                break
        for idx in range(need):
            prefix = "解：" if (idx == 0 and add_solve and not has_solve and existing == 0) else ""
            new_p = OxmlElement("w:p")
            pPr = OxmlElement("w:pPr")
            sp = OxmlElement("w:spacing")
            sp.set(qn("w:before"), "0")
            sp.set(qn("w:after"), "0")
            sp.set(qn("w:line"), str(int(round(line_sp * 240))))
            sp.set(qn("w:lineRule"), "auto")
            pPr.append(sp)
            rPr_p = OxmlElement("w:rPr")
            rFonts_p = OxmlElement("w:rFonts")
            rFonts_p.set(qn("w:eastAsia"), ea_font)
            rFonts_p.set(qn("w:ascii"), asc_font)
            rFonts_p.set(qn("w:hAnsi"), asc_font)
            rPr_p.append(rFonts_p)
            sz_val = str(int(round(body_sz * 2)))
            sz_el = OxmlElement("w:sz")
            sz_el.set(qn("w:val"), sz_val)
            szcs_el = OxmlElement("w:szCs")
            szcs_el.set(qn("w:val"), sz_val)
            rPr_p.append(sz_el)
            rPr_p.append(szcs_el)
            pPr.append(rPr_p)
            new_p.append(pPr)
            if prefix:
                r = OxmlElement("w:r")
                rPr = OxmlElement("w:rPr")
                rf = OxmlElement("w:rFonts")
                rf.set(qn("w:eastAsia"), ea_font)
                rf.set(qn("w:ascii"), asc_font)
                rf.set(qn("w:hAnsi"), asc_font)
                rPr.append(rf)
                sz = OxmlElement("w:sz")
                sz.set(qn("w:val"), sz_val)
                szcs = OxmlElement("w:szCs")
                szcs.set(qn("w:val"), sz_val)
                rPr.append(sz)
                rPr.append(szcs)
                r.append(rPr)
                t = OxmlElement("w:t")
                t.text = prefix
                r.append(t)
                new_p.append(r)
            cursor.addnext(new_p)
            cursor = new_p
            inserted += 1
    return inserted


def build_docx_bytes(body: dict[str, Any]) -> tuple[bytes, str]:
    title = str(body.get("title") or "教学文档").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    meta_line = str(body.get("meta_line") or "").strip()
    include_exam_header = bool(body.get("include_exam_header", False))
    markdown_body = str(body.get("content_markdown") or body.get("content") or "").strip()
    sections = body.get("sections") if isinstance(body.get("sections"), list) else []
    tables = body.get("tables") if isinstance(body.get("tables"), list) else []
    answer_key = str(body.get("answer_key") or "").strip()

    spec = _resolve_docx_style_spec(body)
    ea_font = spec["font_east_asia"]
    asc_font = spec["font_ascii"]
    body_sz = spec["body_size_pt"]
    ink = spec["ink_color"]
    render_stats: dict[str, int] = {}

    doc = DocxDocument()
    # Set Normal style baseline so Word/WPS defaults match teacher's print layout
    try:
        normal_style = doc.styles["Normal"]
        normal_style.font.name = asc_font
        normal_style.font.size = DocxPt(body_sz)
        normal_style.paragraph_format.space_before = DocxPt(0)
        normal_style.paragraph_format.space_after = DocxPt(0)
        normal_style.paragraph_format.line_spacing = spec["line_spacing"]
        ns_rpr = normal_style.element.get_or_add_rPr()
        ns_rf = ns_rpr.find(qn("w:rFonts"))
        if ns_rf is None:
            ns_rf = OxmlElement("w:rFonts")
            ns_rpr.insert(0, ns_rf)
        ns_rf.set(qn("w:eastAsia"), ea_font)
        ns_rf.set(qn("w:ascii"), asc_font)
        ns_rf.set(qn("w:hAnsi"), asc_font)
    except Exception:
        pass

    margins = spec["margins_cm"]
    page_layout = spec["page_layout"]
    for sec in doc.sections:
        if page_layout == "a3_two_col":
            sec.orientation = WD_ORIENT.LANDSCAPE
            sec.page_width = DocxCm(42.0)
            sec.page_height = DocxCm(29.7)
            _set_section_columns(sec, 2, sep=True, space_twips=567)
        elif page_layout == "b4_two_col":
            sec.orientation = WD_ORIENT.LANDSCAPE
            sec.page_width = DocxCm(36.4)
            sec.page_height = DocxCm(25.7)
            _set_section_columns(sec, 2, sep=True, space_twips=480)
        else:
            sec.orientation = WD_ORIENT.PORTRAIT
            sec.page_width = DocxCm(21.0)
            sec.page_height = DocxCm(29.7)
            _set_section_columns(sec, 1, sep=False)

        sec.top_margin = DocxCm(margins["top"])
        sec.bottom_margin = DocxCm(margins["bottom"])
        sec.left_margin = DocxCm(margins["left"])
        sec.right_margin = DocxCm(margins["right"])

        if spec["header_text"]:
            hdr = sec.header.paragraphs[0]
            hdr.text = ""
            hdr.alignment = WD_ALIGN_PARAGRAPH.CENTER
            hrun = hdr.add_run(spec["header_text"])
            _set_docx_run_font(hrun, font_name=ea_font, size_pt=9.0, color=ink, ascii_font=asc_font)
        elif spec["show_watermark_header"]:
            hdr = sec.header.paragraphs[0]
            hdr.text = ""
            hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            hrun = hdr.add_run(f"EduPi 教学工作台 · {title[:36]}")
            _set_docx_run_font(hrun, font_name=ea_font, size_pt=8.5, color=(140, 145, 155), ascii_font=asc_font)
        if spec["show_page_number_footer"]:
            _add_docx_page_number_footer(sec, east_asia_font=ea_font, ascii_font=asc_font)

    # Title Block matching teacher's real school templates
    header_style = spec["header_style"]
    if header_style == "single_line_compact" and (include_exam_header or spec["preset"] in ("homework_compact", "homework_challenge", "exam_formal")):
        tp = doc.add_paragraph()
        tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        tp.paragraph_format.space_before = DocxPt(0)
        tp.paragraph_format.space_after = DocxPt(4)
        tp.paragraph_format.line_spacing = spec["line_spacing"]
        trun = tp.add_run(title)
        _set_docx_run_font(trun, font_name=ea_font, size_pt=spec["title_size_pt"], bold=True, color=spec["title_color"], ascii_font=asc_font)
        irun = tp.add_run("    班级                姓名              ")
        _set_docx_run_font(irun, font_name=ea_font, size_pt=body_sz, bold=False, color=ink, ascii_font=asc_font)
        if subtitle:
            sp = doc.add_paragraph()
            sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            sp.paragraph_format.space_before = DocxPt(0)
            sp.paragraph_format.space_after = DocxPt(2)
            _set_docx_run_font(sp.add_run(subtitle), font_name=ea_font, size_pt=spec["subtitle_size_pt"], color=spec["muted_color"], ascii_font=asc_font)
        if meta_line and not ("姓名" in meta_line or "班级" in meta_line):
            mp = doc.add_paragraph()
            mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            mp.paragraph_format.space_before = DocxPt(0)
            mp.paragraph_format.space_after = DocxPt(4)
            _set_docx_run_font(mp.add_run(meta_line), font_name=ea_font, size_pt=9.5, color=spec["muted_color"], ascii_font=asc_font)
    elif header_style == "two_line_lesson":
        if subtitle:
            sp = doc.add_paragraph()
            sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            sp.paragraph_format.space_before = DocxPt(0)
            sp.paragraph_format.space_after = DocxPt(2)
            _set_docx_run_font(sp.add_run(subtitle), font_name=ea_font, size_pt=spec["subtitle_size_pt"], bold=True, color=spec["title_color"], ascii_font=asc_font)
        tp = doc.add_paragraph()
        tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        tp.paragraph_format.space_before = DocxPt(0)
        tp.paragraph_format.space_after = DocxPt(4)
        _set_docx_run_font(tp.add_run(title), font_name=ea_font, size_pt=spec["title_size_pt"], bold=True, color=spec["title_color"], ascii_font=asc_font)
        if meta_line and not ("姓名" in meta_line or "班级" in meta_line):
            mp = doc.add_paragraph()
            mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            mp.paragraph_format.space_before = DocxPt(0)
            mp.paragraph_format.space_after = DocxPt(4)
            _set_docx_run_font(mp.add_run(meta_line), font_name=ea_font, size_pt=9.5, color=spec["muted_color"], ascii_font=asc_font)
        elif include_exam_header:
            ep = doc.add_paragraph()
            ep.alignment = WD_ALIGN_PARAGRAPH.CENTER
            ep.paragraph_format.space_before = DocxPt(0)
            ep.paragraph_format.space_after = DocxPt(4)
            _set_docx_run_font(ep.add_run("班级                姓名              "), font_name=ea_font, size_pt=body_sz, color=ink, ascii_font=asc_font)
    elif header_style != "none":
        tp = doc.add_paragraph()
        tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        tp.paragraph_format.space_before = DocxPt(0 if spec["color_mode"] == "bw_print" else 2)
        tp.paragraph_format.space_after = DocxPt(4)
        _set_docx_run_font(tp.add_run(title), font_name=ea_font, size_pt=spec["title_size_pt"], bold=True, color=spec["title_color"], ascii_font=asc_font)
        if subtitle:
            sp = doc.add_paragraph()
            sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            sp.paragraph_format.space_before = DocxPt(0)
            sp.paragraph_format.space_after = DocxPt(4)
            _set_docx_run_font(sp.add_run(subtitle), font_name=ea_font, size_pt=spec["subtitle_size_pt"], color=spec["muted_color"], ascii_font=asc_font)
        if meta_line:
            mp = doc.add_paragraph()
            mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            mp.paragraph_format.space_before = DocxPt(0)
            mp.paragraph_format.space_after = DocxPt(6)
            _set_docx_run_font(mp.add_run(meta_line), font_name=ea_font, size_pt=9.5, color=spec["muted_color"], ascii_font=asc_font)
        if include_exam_header or header_style == "exam_full":
            ep = doc.add_paragraph()
            ep.alignment = WD_ALIGN_PARAGRAPH.CENTER
            ep.paragraph_format.space_before = DocxPt(0)
            ep.paragraph_format.space_after = DocxPt(6)
            ep_text = (
                "班级：__________    姓名：__________    学号：________    得分：________"
                if header_style == "exam_full"
                else "班级                姓名              "
            )
            _set_docx_run_font(ep.add_run(ep_text), font_name=ea_font, size_pt=body_sz, color=ink, ascii_font=asc_font)

    if markdown_body:
        _render_markdown_into_docx(doc, markdown_body, spec=spec, is_answer_key=False, stats=render_stats)

    for sec_obj in sections:
        if not isinstance(sec_obj, dict):
            continue
        heading = str(sec_obj.get("heading") or "").strip()
        if heading:
            hp = doc.add_paragraph()
            hp.paragraph_format.space_before = DocxPt(spec["h2_before_pt"])
            hp.paragraph_format.space_after = DocxPt(spec["h2_after_pt"])
            hp.paragraph_format.line_spacing = spec["line_spacing"]
            hrun = hp.add_run(heading)
            _set_docx_run_font(hrun, font_name=ea_font, size_pt=spec["h2_size_pt"], bold=True, color=spec["h2_color"], ascii_font=asc_font)
        sec_body = str(sec_obj.get("body") or sec_obj.get("content") or "").strip()
        if sec_body:
            _render_markdown_into_docx(doc, sec_body, spec=spec, is_answer_key=False, stats=render_stats)
        bullets = sec_obj.get("bullets") if isinstance(sec_obj.get("bullets"), list) else []
        for b in bullets:
            bp = doc.add_paragraph(style="List Bullet")
            bp.paragraph_format.space_before = DocxPt(spec["paragraph_before_pt"])
            bp.paragraph_format.space_after = DocxPt(spec["paragraph_after_pt"])
            bp.paragraph_format.line_spacing = spec["line_spacing"]
            _add_docx_formatted_runs(bp, str(b), size_pt=body_sz, base_color=ink, font_name=ea_font, ascii_font=asc_font)
        sec_tbl = sec_obj.get("table")
        if isinstance(sec_tbl, dict):
            _add_docx_table(
                doc,
                [str(x) for x in (sec_tbl.get("headers") or [])],
                [[str(c) for c in row] for row in (sec_tbl.get("rows") or []) if isinstance(row, list)],
                spec=spec,
            )

    for tbl_obj in tables:
        if not isinstance(tbl_obj, dict):
            continue
        t_title = str(tbl_obj.get("title") or "").strip()
        if t_title:
            tp2 = doc.add_paragraph()
            tp2.paragraph_format.space_before = DocxPt(spec["h3_before_pt"] + 2.0)
            tp2.paragraph_format.space_after = DocxPt(spec["h3_after_pt"] + 1.0)
            _set_docx_run_font(tp2.add_run(t_title), font_name=ea_font, size_pt=spec["h3_size_pt"], bold=True, color=spec["h3_color"], ascii_font=asc_font)
        _add_docx_table(
            doc,
            [str(x) for x in (tbl_obj.get("headers") or [])],
            [[str(c) for c in row] for row in (tbl_obj.get("rows") or []) if isinstance(row, list)],
            spec=spec,
        )

    # Guarantee real empty <w:p/> blank lines for essay/calc/challenge questions (before appending answer key)
    auto_blanks = _ensure_docx_question_blank_lines(doc, spec)
    total_blanks = (
        auto_blanks
        + render_stats.get("marker_blank_lines", 0)
        + render_stats.get("preserved_blank_lines", 0)
        + render_stats.get("stripped_underlines", 0)
    )

    if answer_key:
        doc.add_page_break()
        ap = doc.add_paragraph()
        ap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        ap.paragraph_format.space_before = DocxPt(0)
        ap.paragraph_format.space_after = DocxPt(6)
        _set_docx_run_font(ap.add_run("参考答案与解析"), font_name=ea_font, size_pt=spec["title_size_pt"], bold=True, color=spec["title_color"], ascii_font=asc_font)
        _render_markdown_into_docx(doc, answer_key, spec=spec, is_answer_key=True)

    buf = io.BytesIO()
    doc.save(buf)
    mode_tag = "黑白印刷" if spec["color_mode"] == "bw_print" else "彩版"
    parts = [f"Word 文档（{mode_tag}）"]
    if total_blanks > 0:
        parts.append(f"真实留白 {total_blanks} 空行")
    if render_stats.get("stripped_underlines", 0) > 0:
        parts.append(f"已去横线 {render_stats['stripped_underlines']} 处")
    if answer_key:
        parts.append("含独立参考答案页")
    summary = " · ".join(parts)
    return buf.getvalue(), summary


# ============================================================================
# 1b. Lossless In-Place OOXML Word (.docx) Editor (Preserves MathType/OMML/Images)
# ============================================================================

_DOCX_APPENDIX_HEADING_RE = re.compile(
    r"^\s*(?:(?:一|二|三|四|五|六|七|八|九|十)+[\.．、\s]*)?"
    r"(?:参考答案与试题解析|参考答案与解析|参考答案及解析|答案与试题解析|答案与解析|试题解析|参考答案|答案部分)\s*$"
)
_DOCX_MAJOR_SECTION_RE = re.compile(
    r"^\s*[一二三四五六七八九十]+[\.．、\s]+(.+)$"
)
_DOCX_ESSAY_SECTION_KW = re.compile(
    r"(解答|计算|证明|应用|综合|探究|简答|作图|阅读|实验|问答|论述|分析说明|大题|写作|作文)"
)
_DOCX_OBJECTIVE_SECTION_KW = re.compile(
    r"(选择|填空|判断|单项|多项|口算|默写|连线)"
)
_DOCX_QUESTION_START_RE = re.compile(
    r"^\s*(?:\(?\d{1,3}\)?[\.．、\)）]|第\s*\d{1,3}\s*题)"
)
_DOCX_OPTION_LINE_RE = re.compile(r"^\s*[A-Ha-h][\.．、\)）]")
_DOCX_INLINE_ANSWER_START_RE = re.compile(
    r"^\s*(?:"
    r"【\s*(?:答案|参考答案|解答|解析|分析|点评|考点|专题|思路点拨|详解|试题解析|方法归纳)\s*】"
    r"|(?:参考)?(?:答案|解析|解答|分析|点评|考点|专题)\s*[:：]"
    r"|(?:解|证明|答)\s*[:：]"
    r")"
)
_DOCX_TRAILING_INLINE_ANS_RE = re.compile(
    r"(?:【\s*(?:答案|参考答案)\s*】.*|[（(]\s*(?:参考)?答案\s*[:：][^）)]*[）)])\s*$"
)


def persist_uploaded_source_file(
    cfg: dict[str, str],
    workspace_id: str,
    file_name: str,
    ext: str,
    raw_bytes: bytes,
) -> str | None:
    svc = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc or not workspace_id or not re.match(r"^[0-9a-fA-F-]{36}$", workspace_id):
        return None
    clean_ext = re.sub(r"[^a-z0-9]", "", (ext or "").lower())[:10]
    if clean_ext not in ("docx", "pptx", "xlsx", "pdf"):
        return None
    mime_map = {
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pdf": "application/pdf",
    }
    object_key = f"{workspace_id}/chat-uploads/{uuid.uuid4().hex[:14]}.{clean_ext}"
    upload_url = f"{SUPABASE_LOCAL}/storage/v1/object/{STORAGE_BUCKET}/{object_key}"
    _http_req(
        upload_url,
        headers={
            "apikey": svc,
            "Authorization": f"Bearer {svc}",
            "Content-Type": mime_map[clean_ext],
            "x-upsert": "true",
        },
        data=raw_bytes,
        method="POST",
        timeout=20.0,
    )
    return object_key


def _count_docx_media_and_math(doc: DocxDocument) -> tuple[int, int]:
    body = doc.element.body
    formulas = len(body.xpath(".//*[local-name()='oMath' or local-name()='oMathPara' or local-name()='object']"))
    images = len(body.xpath(".//*[local-name()='drawing' or local-name()='pict']"))
    return formulas, images


def _paragraph_has_rich_object(p_el) -> bool:
    return bool(
        p_el.xpath(".//*[local-name()='oMath' or local-name()='oMathPara' or local-name()='drawing' or local-name()='pict' or local-name()='object']")
    )


def _insert_blank_paragraph_after(
    p_el,
    text_prefix: str = "",
    line_pt: float = 20.0,
    font_size_pt: float = 10.5,
    line_spacing: float = 1.45,
    east_asia_font: str = "宋体",
    ascii_font: str = "Times New Roman",
):
    new_p = OxmlElement("w:p")
    pPr = OxmlElement("w:pPr")
    spacing = OxmlElement("w:spacing")
    spacing.set(qn("w:before"), "0")
    spacing.set(qn("w:after"), "0")
    if line_spacing and line_spacing > 0:
        spacing.set(qn("w:line"), str(int(round(line_spacing * 240))))
        spacing.set(qn("w:lineRule"), "auto")
    else:
        spacing.set(qn("w:line"), str(int(round(line_pt * 20))))
        spacing.set(qn("w:lineRule"), "atLeast")
    pPr.append(spacing)
    sz_val = str(int(round(font_size_pt * 2)))
    p_rpr = OxmlElement("w:rPr")
    p_rf = OxmlElement("w:rFonts")
    p_rf.set(qn("w:eastAsia"), east_asia_font)
    p_rf.set(qn("w:ascii"), ascii_font)
    p_rf.set(qn("w:hAnsi"), ascii_font)
    p_rpr.append(p_rf)
    p_sz = OxmlElement("w:sz")
    p_sz.set(qn("w:val"), sz_val)
    p_szcs = OxmlElement("w:szCs")
    p_szcs.set(qn("w:val"), sz_val)
    p_rpr.append(p_sz)
    p_rpr.append(p_szcs)
    pPr.append(p_rpr)
    new_p.append(pPr)
    if text_prefix:
        r = OxmlElement("w:r")
        rPr = OxmlElement("w:rPr")
        rFonts = OxmlElement("w:rFonts")
        rFonts.set(qn("w:eastAsia"), east_asia_font)
        rFonts.set(qn("w:ascii"), ascii_font)
        rFonts.set(qn("w:hAnsi"), ascii_font)
        rPr.append(rFonts)
        sz = OxmlElement("w:sz")
        sz.set(qn("w:val"), sz_val)
        szCs = OxmlElement("w:szCs")
        szCs.set(qn("w:val"), sz_val)
        rPr.append(sz)
        rPr.append(szCs)
        r.append(rPr)
        t = OxmlElement("w:t")
        t.text = text_prefix
        r.append(t)
        new_p.append(r)
    p_el.addnext(new_p)
    return new_p


def _set_section_columns(section, num_cols: int, sep: bool = True, space_twips: int = 425):
    sectPr = section._sectPr
    cols = sectPr.find(qn("w:cols"))
    if cols is None:
        cols = OxmlElement("w:cols")
        sectPr.append(cols)
    cols.set(qn("w:num"), str(max(1, int(num_cols))))
    cols.set(qn("w:space"), str(space_twips))
    if num_cols > 1 and sep:
        cols.set(qn("w:sep"), "1")
    elif qn("w:sep") in cols.attrib:
        del cols.attrib[qn("w:sep")]


def _apply_docx_edits(raw_bytes: bytes, opts: dict[str, Any]) -> tuple[bytes, dict[str, Any]]:
    doc = DocxDocument(io.BytesIO(raw_bytes))
    formulas_before, images_before = _count_docx_media_and_math(doc)

    remove_answers = str(opts.get("remove_answers") or "none").strip().lower()
    if remove_answers not in ("none", "essay_only", "all", "appendix"):
        remove_answers = "none"

    try:
        answer_blank_lines = max(0, min(20, int(opts.get("answer_blank_lines") or 0)))
    except Exception:
        answer_blank_lines = 0
    try:
        question_blank_lines = max(0, min(12, int(opts.get("question_blank_lines") or 0)))
    except Exception:
        question_blank_lines = 0
    blank_lines_scope = str(opts.get("blank_lines_scope") or "essay").strip().lower()
    # Default FALSE per teacher preference: pure blank lines without auto `解：`
    add_solve_prefix = bool(opts.get("add_solve_prefix", False))
    strip_essay_underlines = bool(opts.get("strip_essay_underlines", False))
    remove_watermark_header = bool(opts.get("remove_watermark_header", False))
    bw_print = bool(opts.get("bw_print", False))

    def _opt_float(key: str, lo: float, hi: float) -> float | None:
        v = opts.get(key)
        if v is None or v == "":
            return None
        try:
            f = float(v)
            return max(lo, min(hi, f))
        except Exception:
            return None

    question_spacing_pt = _opt_float("question_spacing_pt", 0.0, 48.0)
    line_spacing = _opt_float("line_spacing", 1.0, 2.8)
    paragraph_after_pt = _opt_float("paragraph_after_pt", 0.0, 36.0)
    paragraph_before_pt = _opt_float("paragraph_before_pt", 0.0, 36.0)
    font_size_pt = _opt_float("font_size_pt", 8.0, 22.0)
    page_layout = str(opts.get("page_layout") or "keep").strip().lower()

    removed_paragraphs = 0
    stripped_inline_answers = 0
    stripped_underlines = 0
    inserted_blank_paragraphs = 0
    replaced_hits = 0

    # 1. Surgical answer stripping (preserving all remaining OOXML elements untouched)
    if remove_answers != "none":
        in_appendix = False
        section_is_essay = False
        appendix_section_is_essay = False
        in_answer_block = False
        appendix_heading_el = None
        appendix_kept_count = 0
        to_remove: list[Any] = []

        for p in list(doc.paragraphs):
            txt = (p.text or "").strip()
            has_rich = _paragraph_has_rich_object(p._p)

            if _DOCX_APPENDIX_HEADING_RE.match(txt):
                in_appendix = True
                in_answer_block = False
                appendix_section_is_essay = False
                appendix_heading_el = p._p
                if remove_answers in ("all", "appendix"):
                    to_remove.append(p._p)
                continue

            if in_appendix:
                if remove_answers in ("all", "appendix"):
                    to_remove.append(p._p)
                    continue
                if remove_answers == "essay_only":
                    sec_m = _DOCX_MAJOR_SECTION_RE.match(txt)
                    if sec_m:
                        sec_title = sec_m.group(1)
                        if _DOCX_ESSAY_SECTION_KW.search(sec_title):
                            appendix_section_is_essay = True
                            to_remove.append(p._p)
                            continue
                        elif _DOCX_OBJECTIVE_SECTION_KW.search(sec_title):
                            appendix_section_is_essay = False
                            appendix_kept_count += 1
                            continue
                    if appendix_section_is_essay:
                        to_remove.append(p._p)
                    else:
                        if txt or has_rich:
                            appendix_kept_count += 1
                continue

            # Main body before appendix
            sec_m = _DOCX_MAJOR_SECTION_RE.match(txt)
            if sec_m:
                in_answer_block = False
                sec_title = sec_m.group(1)
                if _DOCX_ESSAY_SECTION_KW.search(sec_title):
                    section_is_essay = True
                elif _DOCX_OBJECTIVE_SECTION_KW.search(sec_title):
                    section_is_essay = False
                continue

            if _DOCX_QUESTION_START_RE.match(txt):
                in_answer_block = False
                # Optional trailing inline answer on the question stem line when stripping all answers
                if remove_answers == "all" and _DOCX_TRAILING_INLINE_ANS_RE.search(txt) and not has_rich:
                    for run in p.runs:
                        if run.text and _DOCX_TRAILING_INLINE_ANS_RE.search(run.text):
                            run.text = _DOCX_TRAILING_INLINE_ANS_RE.sub("", run.text)
                            stripped_inline_answers += 1
                continue

            if _DOCX_OPTION_LINE_RE.match(txt):
                in_answer_block = False
                continue

            should_strip_inline = (
                remove_answers == "all"
                or (remove_answers == "essay_only" and section_is_essay)
            )
            if should_strip_inline:
                if _DOCX_INLINE_ANSWER_START_RE.match(txt):
                    in_answer_block = True
                    to_remove.append(p._p)
                    continue
                if in_answer_block:
                    to_remove.append(p._p)
                    continue

        if remove_answers == "essay_only" and appendix_heading_el is not None and appendix_kept_count == 0:
            to_remove.append(appendix_heading_el)

        seen_ids: set[int] = set()
        for el in to_remove:
            eid = id(el)
            if eid in seen_ids:
                continue
            seen_ids.add(eid)
            parent = el.getparent()
            if parent is not None:
                parent.remove(el)
                removed_paragraphs += 1

    # 1b. Optional standalone horizontal-line stripping -> pure empty <w:p/> blank paragraphs
    if strip_essay_underlines:
        in_appendix = False
        for p in list(doc.paragraphs):
            txt = (p.text or "").strip()
            if _DOCX_APPENDIX_HEADING_RE.match(txt):
                in_appendix = True
                continue
            if in_appendix or _paragraph_has_rich_object(p._p):
                continue
            if _STANDALONE_UNDERLINE_RE.match(txt):
                for run in p.runs:
                    run.text = ""
                p.paragraph_format.space_before = DocxPt(0)
                p.paragraph_format.space_after = DocxPt(0)
                stripped_underlines += 1

    # 2. Safe run-level text replacements (never disturbs formulas or images)
    raw_repls = opts.get("replacements")
    if isinstance(raw_repls, list):
        clean_repls: list[tuple[str, str]] = []
        for item in raw_repls[:25]:
            if isinstance(item, dict):
                f_str = str(item.get("find") or "")
                r_str = str(item.get("replace") or "")
                if f_str:
                    clean_repls.append((f_str, r_str))
        if clean_repls:
            for p in doc.paragraphs:
                for f_str, r_str in clean_repls:
                    if f_str not in (p.text or ""):
                        continue
                    run_hit = False
                    for run in p.runs:
                        if run.text and f_str in run.text:
                            run.text = run.text.replace(f_str, r_str)
                            replaced_hits += 1
                            run_hit = True
                    if not run_hit and not _paragraph_has_rich_object(p._p) and p.runs:
                        full_txt = p.text.replace(f_str, r_str)
                        p.runs[0].text = full_txt
                        for extra_r in p.runs[1:]:
                            extra_r.text = ""
                        replaced_hits += 1

    # 3. Auto-insert structured writing space after 解答题 / 计算题 AND/OR between every question
    if answer_blank_lines > 0 or question_blank_lines > 0:
        paras = list(doc.paragraphs)
        in_appendix = False
        section_is_essay = False
        question_ends: list[tuple[Any, int, int, bool]] = []  # (anchor_p_el, existing_blanks, target_blanks, has_solve)
        current_q_last_el = None
        current_q_has_solve = False
        current_q_is_essay = False
        trailing_blanks = 0

        def _flush_q():
            nonlocal current_q_last_el, current_q_has_solve, current_q_is_essay, trailing_blanks
            if current_q_last_el is not None:
                tgt = question_blank_lines
                if answer_blank_lines > 0 and (current_q_is_essay or blank_lines_scope == "all"):
                    tgt = max(tgt, answer_blank_lines)
                if tgt > 0:
                    question_ends.append((current_q_last_el, trailing_blanks, tgt, current_q_has_solve))
                current_q_last_el = None
                current_q_has_solve = False
                current_q_is_essay = False
                trailing_blanks = 0

        for p in paras:
            txt = (p.text or "").strip()
            has_rich = _paragraph_has_rich_object(p._p)
            if _DOCX_APPENDIX_HEADING_RE.match(txt):
                _flush_q()
                in_appendix = True
                break
            if in_appendix:
                break

            sec_m = _DOCX_MAJOR_SECTION_RE.match(txt)
            if sec_m:
                _flush_q()
                sec_title = sec_m.group(1)
                if _DOCX_ESSAY_SECTION_KW.search(sec_title) or _DOCX_CALC_SECTION_KW.search(sec_title):
                    section_is_essay = True
                elif _DOCX_OBJECTIVE_SECTION_KW.search(sec_title):
                    section_is_essay = False
                continue

            is_subpart = bool(re.match(r"^\s*[（(]\s*\d{1,2}\s*[）)]", txt))
            if _DOCX_QUESTION_START_RE.match(txt) and not is_subpart:
                _flush_q()
                current_q_last_el = p._p
                current_q_is_essay = section_is_essay or bool(_DOCX_CALC_STEM_KW.search(txt))
                current_q_has_solve = bool(re.search(r"^\s*解\s*[:：]", txt))
                trailing_blanks = 0
                continue

            if current_q_last_el is not None:
                if not txt and not has_rich:
                    trailing_blanks += 1
                else:
                    current_q_last_el = p._p
                    if _DOCX_OPTION_LINE_RE.match(txt):
                        current_q_is_essay = False
                    if re.match(r"^\s*解\s*[:：]\s*$", txt):
                        current_q_has_solve = True
                    trailing_blanks = 0
        _flush_q()

        for anchor_el, existing_blanks, target_blanks, has_solve in question_ends:
            need = max(0, target_blanks - existing_blanks)
            if need <= 0:
                continue
            cursor = anchor_el
            for _ in range(existing_blanks):
                nxt = cursor.getnext()
                if nxt is not None and nxt.tag == qn("w:p"):
                    cursor = nxt
                else:
                    break
            for idx in range(need):
                prefix = "解：" if (idx == 0 and add_solve_prefix and not has_solve and existing_blanks == 0 and target_blanks >= 3) else ""
                cursor = _insert_blank_paragraph_after(
                    cursor,
                    text_prefix=prefix,
                    line_spacing=line_spacing or 1.45,
                    font_size_pt=font_size_pt or 10.5,
                )
                inserted_blank_paragraphs += 1

    # 4. Typography & spacing adjustments (question separation, line height, font size, B&W print)
    if any(x is not None for x in (question_spacing_pt, line_spacing, paragraph_after_pt, paragraph_before_pt, font_size_pt)) or bw_print:
        prev_was_section = False
        in_appendix = False
        for p in doc.paragraphs:
            txt = (p.text or "").strip()
            has_rich = _paragraph_has_rich_object(p._p)
            if not txt and not has_rich:
                if question_spacing_pt == 0.0:
                    p.paragraph_format.space_before = DocxPt(0)
                    p.paragraph_format.space_after = DocxPt(0)
                continue
            if _DOCX_APPENDIX_HEADING_RE.match(txt):
                in_appendix = True
                prev_was_section = True
                continue
            is_section = bool(_DOCX_MAJOR_SECTION_RE.match(txt))
            is_q_start = bool(_DOCX_QUESTION_START_RE.match(txt))
            is_option = bool(_DOCX_OPTION_LINE_RE.match(txt))

            pf = p.paragraph_format
            if line_spacing is not None:
                pf.line_spacing = line_spacing
            if question_spacing_pt is not None and not in_appendix:
                if question_spacing_pt <= 0.0:
                    # Honor exact 0pt when teacher requests zero extra paragraph spacing!
                    pf.space_before = DocxPt(4.0 if is_section else 0.0)
                    pf.space_after = DocxPt(0.0)
                elif is_section:
                    pf.space_before = DocxPt(max(8.0, question_spacing_pt))
                    pf.space_after = DocxPt(4.0)
                elif is_q_start:
                    pf.space_before = DocxPt(question_spacing_pt * (0.5 if prev_was_section else 1.0))
                    pf.space_after = DocxPt(question_spacing_pt * 0.35)
                elif is_option:
                    pf.space_before = DocxPt(0.0)
                    pf.space_after = DocxPt(question_spacing_pt * 0.35)
                else:
                    pf.space_after = DocxPt(question_spacing_pt * 0.35)
            if paragraph_before_pt is not None:
                pf.space_before = DocxPt(paragraph_before_pt)
            if paragraph_after_pt is not None:
                pf.space_after = DocxPt(paragraph_after_pt)

            if font_size_pt is not None and not is_section:
                for run in p.runs:
                    if run.text:
                        run.font.size = DocxPt(font_size_pt)
            if bw_print:
                for run in p.runs:
                    if run.text:
                        run.font.color.rgb = DocxRGB(0, 0, 0)

            prev_was_section = is_section

    # 5. Page margins, optional watermark removal & exam page layout
    margin_opt = opts.get("margin_cm")
    for sec in doc.sections:
        if remove_watermark_header:
            for hp in sec.header.paragraphs:
                if "EduPi" in (hp.text or "") or "教学工作台" in (hp.text or ""):
                    hp.text = ""
        if page_layout == "a4_portrait":
            sec.orientation = WD_ORIENT.PORTRAIT
            sec.page_width = DocxCm(21.0)
            sec.page_height = DocxCm(29.7)
            _set_section_columns(sec, 1, sep=False)
        elif page_layout == "a3_two_col":
            sec.orientation = WD_ORIENT.LANDSCAPE
            sec.page_width = DocxCm(42.0)
            sec.page_height = DocxCm(29.7)
            _set_section_columns(sec, 2, sep=True, space_twips=567)
        elif page_layout == "b4_two_col":
            sec.orientation = WD_ORIENT.LANDSCAPE
            sec.page_width = DocxCm(36.4)
            sec.page_height = DocxCm(25.7)
            _set_section_columns(sec, 2, sep=True, space_twips=480)

        if isinstance(margin_opt, (int, float)):
            m = max(0.8, min(4.0, float(margin_opt)))
            sec.top_margin = DocxCm(m)
            sec.bottom_margin = DocxCm(m)
            sec.left_margin = DocxCm(m)
            sec.right_margin = DocxCm(m)
        elif isinstance(margin_opt, dict):
            for side, attr in (("top", "top_margin"), ("bottom", "bottom_margin"), ("left", "left_margin"), ("right", "right_margin")):
                val = margin_opt.get(side)
                if isinstance(val, (int, float)):
                    setattr(sec, attr, DocxCm(max(0.8, min(4.0, float(val)))))

    formulas_after, images_after = _count_docx_media_and_math(doc)
    wrapped_omml_fallbacks = ensure_docx_omml_quicklook_compat(
        doc,
        default_size_pt=font_size_pt or 10.5,
    )
    out_buf = io.BytesIO()
    doc.save(out_buf)
    stats = {
        "formulas_before": formulas_before,
        "formulas_after": formulas_after,
        "images_before": images_before,
        "images_after": images_after,
        "wrapped_omml_fallbacks": wrapped_omml_fallbacks,
        "removed_paragraphs": removed_paragraphs,
        "stripped_inline_answers": stripped_inline_answers,
        "stripped_underlines": stripped_underlines,
        "inserted_blank_paragraphs": inserted_blank_paragraphs,
        "replaced_hits": replaced_hits,
    }
    return out_buf.getvalue(), stats


def analyze_docx_template_bytes(raw_bytes: bytes, file_name: str = "template.docx") -> dict[str, Any]:
    """Extract real OOXML typography, margins, blank-line runs, header style, and outline from a teacher's .docx."""
    if not raw_bytes.startswith(b"PK\x03\x04"):
        raise ValueError("仅支持标准 .docx 文件解析版式参数")
    doc = DocxDocument(io.BytesIO(raw_bytes))
    formulas_cnt, images_cnt = _count_docx_media_and_math(doc)

    # 1. Section page size, margins, columns, header/footer
    width_cm, height_cm = 21.0, 29.7
    margins = {"top": 2.0, "bottom": 2.0, "left": 2.0, "right": 2.0}
    columns = 1
    orientation = "portrait"
    header_text = ""
    has_page_num_footer = False

    if doc.sections:
        sec = doc.sections[0]
        try:
            width_cm = round(sec.page_width.cm, 2)
            height_cm = round(sec.page_height.cm, 2)
            margins = {
                "top": round(sec.top_margin.cm, 2),
                "bottom": round(sec.bottom_margin.cm, 2),
                "left": round(sec.left_margin.cm, 2),
                "right": round(sec.right_margin.cm, 2),
            }
            orientation = "landscape" if width_cm > height_cm else "portrait"
        except Exception:
            pass
        cols_el = sec._sectPr.find(qn("w:cols"))
        if cols_el is not None and cols_el.get(qn("w:num")):
            try:
                columns = max(1, int(cols_el.get(qn("w:num"))))
            except Exception:
                columns = 1
        try:
            header_text = " ".join((p.text or "").strip() for p in sec.header.paragraphs if (p.text or "").strip())[:100]
        except Exception:
            header_text = ""
        try:
            footer_xml = sec.footer._element.xml
            has_page_num_footer = ("PAGE" in footer_xml) or ("页" in "".join((p.text or "") for p in sec.footer.paragraphs))
        except Exception:
            has_page_num_footer = False

    if width_cm >= 38.0 and columns >= 2:
        page_layout = "a3_two_col"
        page_size = "A3"
    elif width_cm >= 33.0 and columns >= 2:
        page_layout = "b4_two_col"
        page_size = "B4"
    else:
        page_layout = "a4_portrait"
        page_size = "A4"

    # 2. Fonts, sizes, colors, spacing, blank runs, underlines, outline
    ea_counts: dict[str, int] = {}
    asc_counts: dict[str, int] = {}
    sz_counts: dict[float, int] = {}
    line_counts: dict[float, int] = {}
    before_vals: list[float] = []
    after_vals: list[float] = []
    colored_runs = 0
    total_runs = 0
    blank_runs: list[int] = []
    cur_blank = 0
    standalone_underlines = 0
    has_solve_prefix = False
    outline: list[str] = []
    excerpt_lines: list[str] = []
    title_size_pt: float | None = None
    first_nonempty_lines: list[str] = []

    for idx, p in enumerate(doc.paragraphs):
        txt = (p.text or "").strip()
        has_rich = _paragraph_has_rich_object(p._p)
        if not txt and not has_rich:
            cur_blank += 1
            continue
        if cur_blank > 0:
            blank_runs.append(cur_blank)
            cur_blank = 0

        if len(first_nonempty_lines) < 5:
            first_nonempty_lines.append(txt)
        if len("\n".join(excerpt_lines)) < 2200:
            excerpt_lines.append(txt[:260])

        if re.match(r"^\s*解\s*[:：]", txt):
            has_solve_prefix = True
        if _STANDALONE_UNDERLINE_RE.match(txt):
            standalone_underlines += 1

        # Outline candidates
        if (
            idx < 3
            or _DOCX_MAJOR_SECTION_RE.match(txt)
            or re.match(r"^\s*第[一二三四五六七八九十]+环节", txt)
            or _DOCX_STUDY_GUIDE_BLOCK_RE.match(txt)
            or (len(txt) <= 36 and any(k in txt for k in ("学习目标", "教学目标", "重难点", "随堂练习", "课后作业", "课堂小结", "课程定位", "学情分析")))
        ):
            if len(outline) < 24 and txt not in outline:
                outline.append(txt[:80])

        # Spacing metrics
        pPr = p._p.find(qn("w:pPr"))
        if pPr is not None:
            sp = pPr.find(qn("w:spacing"))
            if sp is not None:
                if sp.get(qn("w:before")):
                    try:
                        before_vals.append(round(int(sp.get(qn("w:before"))) / 20.0, 1))
                    except Exception:
                        pass
                if sp.get(qn("w:after")):
                    try:
                        after_vals.append(round(int(sp.get(qn("w:after"))) / 20.0, 1))
                    except Exception:
                        pass
                if sp.get(qn("w:line")) and sp.get(qn("w:lineRule"), "auto") == "auto":
                    try:
                        lv = round(int(sp.get(qn("w:line"))) / 240.0, 2)
                        if 1.0 <= lv <= 2.6:
                            line_counts[lv] = line_counts.get(lv, 0) + 1
                    except Exception:
                        pass

        # Run typography metrics
        for run in p.runs:
            rtxt = (run.text or "").strip()
            if not rtxt:
                continue
            total_runs += 1
            rPr = run._element.find(qn("w:rPr"))
            if rPr is not None:
                rf = rPr.find(qn("w:rFonts"))
                if rf is not None:
                    ea = rf.get(qn("w:eastAsia"))
                    asc = rf.get(qn("w:ascii")) or rf.get(qn("w:hAnsi"))
                    if ea:
                        ea_counts[ea] = ea_counts.get(ea, 0) + len(rtxt)
                    if asc:
                        asc_counts[asc] = asc_counts.get(asc, 0) + len(rtxt)
                sz = rPr.find(qn("w:sz"))
                if sz is not None and sz.get(qn("w:val")):
                    try:
                        pt = round(int(sz.get(qn("w:val"))) / 2.0, 1)
                        if idx == 0 and title_size_pt is None:
                            title_size_pt = pt
                        sz_counts[pt] = sz_counts.get(pt, 0) + len(rtxt)
                    except Exception:
                        pass
                col = rPr.find(qn("w:color"))
                if col is not None:
                    cval = (col.get(qn("w:val")) or "").upper()
                    if cval and cval not in ("AUTO", "000000", "111111", "222222", "333333", "1C2430"):
                        colored_runs += 1
    if cur_blank > 0:
        blank_runs.append(cur_blank)

    font_ea = max(ea_counts.items(), key=lambda kv: kv[1])[0] if ea_counts else "宋体"
    font_asc = max(asc_counts.items(), key=lambda kv: kv[1])[0] if asc_counts else "Times New Roman"
    body_size_pt = max(sz_counts.items(), key=lambda kv: kv[1])[0] if sz_counts else 10.5
    line_spacing = max(line_counts.items(), key=lambda kv: kv[1])[0] if line_counts else 1.45
    p_before = round(sum(before_vals) / len(before_vals), 1) if before_vals else 0.0
    p_after = round(sum(after_vals) / len(after_vals), 1) if after_vals else 0.0
    if p_before < 1.0:
        p_before = 0.0
    if p_after < 1.0:
        p_after = 0.0

    color_mode = "editorial" if (total_runs > 0 and (colored_runs / total_runs) >= 0.15) else "bw_print"
    big_blanks = [b for b in blank_runs if b >= 2]
    sorted_blanks = sorted(big_blanks)
    median_blanks = sorted_blanks[len(sorted_blanks) // 2] if sorted_blanks else 0
    max_blank = max(blank_runs) if blank_runs else 0

    first_line = first_nonempty_lines[0] if first_nonempty_lines else ""
    if ("班级" in first_line and "姓名" in first_line):
        header_style = "single_line_compact"
    elif any("第" in ln and "课时" in ln for ln in first_nonempty_lines[:2]):
        header_style = "two_line_lesson"
    elif any("学号" in ln and "得分" in ln for ln in first_nonempty_lines[:3]):
        header_style = "exam_full"
    else:
        header_style = "centered_title"

    fname_and_top = (file_name + " " + " ".join(first_nonempty_lines[:3])).lower()
    if any(k in fname_and_top for k in ("期末", "期中", "模拟卷", "单元测试", "月考", "检测卷", "试卷")):
        suggested_category = "exam"
    elif any(k in fname_and_top for k in ("学案", "导学案", "探究单", "实践学案")):
        suggested_category = "study_guide"
    elif any(k in fname_and_top for k in ("教案", "教学设计")):
        suggested_category = "lesson_plan"
    elif any(k in fname_and_top for k in ("校本", "课题", "教研", "纲要", "汇报", "总结")):
        suggested_category = "research"
    elif any(k in fname_and_top for k in ("通知", "家长会", "告家长书")):
        suggested_category = "notice"
    else:
        suggested_category = "homework"

    calc_blanks = max(4, min(10, median_blanks)) if median_blanks >= 2 else (0 if suggested_category in ("research", "notice", "lesson_plan") else 5)
    essay_blanks = max(5, min(14, median_blanks + 1)) if median_blanks >= 2 else (0 if suggested_category in ("research", "notice", "lesson_plan") else 6)
    challenge_blanks = max(essay_blanks + 2, min(20, max_blank)) if max_blank >= 4 else (0 if suggested_category in ("research", "notice", "lesson_plan") else 10)

    recommended_spec = {
        "preset": "school_bw_print" if color_mode == "bw_print" else "editorial_color",
        "color_mode": color_mode,
        "page_layout": page_layout,
        "margins_cm": margins,
        "font_east_asia": font_ea,
        "font_ascii": font_asc,
        "body_size_pt": body_size_pt,
        "title_size_pt": title_size_pt or max(14.0, body_size_pt + 3.5),
        "line_spacing": line_spacing,
        "paragraph_before_pt": p_before,
        "paragraph_after_pt": p_after,
        "header_style": header_style,
        "show_watermark_header": False,
        "header_text": header_text if header_text and "EduPi" not in header_text else "",
        "show_page_number_footer": has_page_num_footer,
        "no_essay_underlines": standalone_underlines <= 1,
        "preserve_blank_lines": True,
        "question_blank_lines": 0,
        "calc_blank_lines": calc_blanks,
        "essay_blank_lines": essay_blanks,
        "challenge_blank_lines": challenge_blanks,
        "add_solve_prefix": False,
    }

    return {
        "ok": True,
        "file_name": file_name,
        "page_size": page_size,
        "orientation": orientation,
        "width_cm": width_cm,
        "height_cm": height_cm,
        "columns": columns,
        "margins_cm": margins,
        "font_east_asia": font_ea,
        "font_ascii": font_asc,
        "body_size_pt": body_size_pt,
        "title_size_pt": title_size_pt or 15.0,
        "line_spacing": line_spacing,
        "paragraph_before_pt": p_before,
        "paragraph_after_pt": p_after,
        "color_mode": color_mode,
        "header_style": header_style,
        "header_text": header_text,
        "has_page_number_footer": has_page_num_footer,
        "blank_runs": blank_runs[:40],
        "max_blank_run": max_blank,
        "median_essay_blanks": median_blanks,
        "standalone_underline_lines": standalone_underlines,
        "has_solve_prefix": has_solve_prefix,
        "table_count": len(doc.tables),
        "formula_count": formulas_cnt,
        "image_count": images_cnt,
        "paragraph_count": len(doc.paragraphs),
        "outline_headings": outline,
        "sample_excerpt": "\n".join(excerpt_lines)[:2200],
        "suggested_category": suggested_category,
        "recommended_template_spec": recommended_spec,
    }


def edit_docx_in_place(cfg: dict[str, str], ws_id: str, body: dict[str, Any]) -> dict[str, Any]:
    spath = str(body.get("source_storage_path") or body.get("storage_path") or "").strip()
    mat_id = str(body.get("material_id") or "").strip()
    resolved_name = ""
    if spath:
        raw_doc = _download_storage_object(cfg, ws_id, spath)
        resolved_name = os.path.basename(spath)
    elif mat_id:
        spath, resolved_name = _lookup_material_storage(cfg, ws_id, mat_id)
        raw_doc = _download_storage_object(cfg, ws_id, spath)
    else:
        raise ValueError("需提供 source_storage_path 或 material_id（请从对话附件的 [原文件存储路径: ...] 传入）")

    if not raw_doc.startswith(b"PK\x03\x04"):
        raise ValueError("源文档不是有效的 .docx 格式，无法执行 OOXML 原位修改")

    base_title = str(body.get("title") or "").strip()
    if not base_title:
        stem = os.path.splitext(resolved_name)[0] if resolved_name else "重排试卷"
        base_title = stem if not re.match(r"^[0-9a-f]{12,}$", stem) else "重排 Word 文档"
    base_title = base_title[:100]

    session_id = str(body.get("session_id") or "").strip() or None
    task_id = str(body.get("task_id") or "").strip() or None
    subject = str(body.get("subject") or "").strip() or None
    class_name = str(body.get("class_name") or "").strip() or None
    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    split_mode = bool(body.get("split_student_teacher"))
    if split_mode:
        stu_opts = dict(body)
        if str(stu_opts.get("remove_answers") or "none").strip().lower() == "none":
            stu_opts["remove_answers"] = "all"
        if not stu_opts.get("answer_blank_lines"):
            stu_opts["answer_blank_lines"] = 5
        stu_bytes, stu_stats = _apply_docx_edits(raw_doc, stu_opts)
        stu_title = f"{base_title}（学生卷）"
        stu_summary = (
            f"原位无损精排学生卷 · 保留 {stu_stats['formulas_after']} 处公式/{stu_stats['images_after']} 张图"
            + (f" · 去答案 {stu_stats['removed_paragraphs']} 段" if stu_stats["removed_paragraphs"] else "")
            + (f" · 留白 {stu_stats['inserted_blank_paragraphs']} 行" if stu_stats["inserted_blank_paragraphs"] else "")
        )
        stu_res = upload_and_record_asset(
            cfg,
            workspace_id=ws_id,
            session_id=session_id,
            task_id=task_id,
            title=stu_title,
            file_name=safe_display_filename(stu_title, "docx"),
            ext="docx",
            mime_type=mime,
            file_kind="word",
            material_kind="assessment",
            content_bytes=stu_bytes,
            summary=stu_summary,
            subject=subject,
            class_name=class_name,
            extra_meta={"edit_stats": stu_stats, "source_storage_path": spath},
        )

        tea_opts = dict(body)
        tea_opts["remove_answers"] = "none"
        tea_opts["answer_blank_lines"] = 0
        tea_bytes, tea_stats = _apply_docx_edits(raw_doc, tea_opts)
        tea_title = f"{base_title}（教师解析卷）"
        tea_summary = (
            f"原位无损精排教师解析卷 · 保留全部 {tea_stats['formulas_after']} 处公式/{tea_stats['images_after']} 张图与参考答案"
        )
        tea_res = upload_and_record_asset(
            cfg,
            workspace_id=ws_id,
            session_id=session_id,
            task_id=task_id,
            title=tea_title,
            file_name=safe_display_filename(tea_title, "docx"),
            ext="docx",
            mime_type=mime,
            file_kind="word",
            material_kind="assessment",
            content_bytes=tea_bytes,
            summary=tea_summary,
            subject=subject,
            class_name=class_name,
            extra_meta={"edit_stats": tea_stats, "source_storage_path": spath},
        )

        combined_cards = "\n\n".join(
            [str(stu_res.get("markdown_card") or ""), str(tea_res.get("markdown_card") or "")]
        ).strip()
        return {
            **stu_res,
            "markdown_card": combined_cards,
            "student_file": stu_res,
            "teacher_file": tea_res,
            "edit_stats": stu_stats,
            "teacher_edit_stats": tea_stats,
        }

    edited_bytes, stats = _apply_docx_edits(raw_doc, body)
    out_title = f"{base_title}（重排版）" if not any(k in base_title for k in ("重排", "学生卷", "精排", "修改版", "无答案")) else base_title
    summary_parts = [f"原位无损精排 Word · 保留 {stats['formulas_after']} 处公式与 {stats['images_after']} 张插图"]
    if stats["removed_paragraphs"] > 0:
        summary_parts.append(f"清理答案 {stats['removed_paragraphs']} 段")
    if stats["inserted_blank_paragraphs"] > 0:
        summary_parts.append(f"插入答题留白 {stats['inserted_blank_paragraphs']} 行")
    if stats["replaced_hits"] > 0:
        summary_parts.append(f"替换 {stats['replaced_hits']} 处")
    summary = " · ".join(summary_parts)

    res = upload_and_record_asset(
        cfg,
        workspace_id=ws_id,
        session_id=session_id,
        task_id=task_id,
        title=out_title,
        file_name=safe_display_filename(str(body.get("file_name") or out_title), "docx"),
        ext="docx",
        mime_type=mime,
        file_kind="word",
        material_kind=str(body.get("material_kind") or "assessment"),
        content_bytes=edited_bytes,
        summary=summary,
        subject=subject,
        class_name=class_name,
        extra_meta={"edit_stats": stats, "source_storage_path": spath},
    )
    res["edit_stats"] = stats
    return res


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
    title = str(body.get("title") or "教学文档").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    meta_line = str(body.get("meta_line") or "").strip()
    include_exam_header = bool(body.get("include_exam_header", False))
    markdown_body = str(body.get("content_markdown") or body.get("content") or "").strip()
    answer_key = str(body.get("answer_key") or "").strip()
    raw_latex_source = str(body.get("latex_source") or "").strip()

    # Primary Path (M71): True XeLaTeX publication compiler (ctex + Noto Serif CJK SC + amsmath + tcolorbox + tasks)!
    if str(body.get("engine") or "").strip().lower() != "reportlab" and _latex_wf.has_xelatex_support():
        try:
            spec = _resolve_docx_style_spec(body)
            if raw_latex_source:
                if r"\documentclass" in raw_latex_source:
                    tex_src = raw_latex_source
                else:
                    tex_src = (
                        _latex_wf._build_school_latex_preamble(spec, title)
                        + _latex_wf._build_latex_title_block(spec, title, subtitle, meta_line, include_exam_header)
                        + raw_latex_source
                        + "\n\\end{document}\n"
                    )
            else:
                tex_src = _latex_wf.markdown_to_school_latex(body, spec)
            comp = _latex_wf.compile_xelatex_pdf(tex_src)
            if comp.get("ok") and comp.get("pdf_bytes"):
                pg = int(comp.get("page_count") or 1)
                layout_tag = "A3 横向双栏" if spec.get("page_layout") == "a3_two_col" else "A4 印刷版"
                summary = f"真 XeLaTeX PDF · {layout_tag} · 共 {pg} 页" + (" · 含独立答案页" if answer_key else "")
                return comp["pdf_bytes"], summary
            log.warning("XeLaTeX compile failed in /generate/pdf, falling back to ReportLab: %s", str(comp.get("error") or "")[:240])
        except Exception as tex_exc:
            log.warning("XeLaTeX pipeline exception, falling back to ReportLab: %s", tex_exc)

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
    custom_key = str(body.get("custom_openai_api_key") or "").strip()
    allow_server = bool(body.get("allow_server_media_key", False))
    api_key = custom_key or (cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if allow_server else "")
    if not api_key:
        raise ValueError("内测版 AI 绘图需自备 OpenAI/生图 API Key（函数图表与流程图免费可用）")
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
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            return _http_req(
                url,
                headers={"apikey": svc, "Authorization": f"Bearer {svc}"},
                method="GET",
                timeout=35.0,
            )
        except Exception as exc:
            last_exc = exc
            is_retryable = isinstance(exc, (TimeoutError, urllib.error.URLError)) or (
                isinstance(exc, urllib.error.HTTPError) and exc.code in (408, 429, 500, 502, 503, 504)
            )
            if attempt == 0 and is_retryable:
                log.warning("Storage download retry (attempt 2) for %s after: %s", os.path.basename(clean), exc)
                time.sleep(1.5)
                continue
            raise
    assert last_exc is not None
    raise last_exc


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
    for enc in ("utf-8-sig", "utf-8", "gb18030", "gbk", "latin-1"):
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
    formula_count = 0
    fmt = ext or "text"

    if ext == "docx":
        def _extract_docx_para(p_obj) -> str:
            try:
                return _latex_wf.extract_paragraph_text_with_latex(p_obj._p).strip()
            except Exception:
                return (p_obj.text or "").strip()

        def _count_para_omath(p_el) -> int:
            try:
                return len(
                    p_el.xpath(
                        ".//*[local-name()='oMath'"
                        " and not(ancestor::*[local-name()='Fallback'])"
                        " and not(ancestor::*[local-name()='oMath'])]"
                    )
                )
            except Exception:
                return 0

        doc = DocxDocument(io.BytesIO(raw_bytes))
        for p in doc.paragraphs:
            formula_count += _count_para_omath(p._p)
            t = _extract_docx_para(p)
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
                cells: list[str] = []
                prev_tc = None
                for c in row.cells:
                    # Deduplicate horizontally merged cells (<w:gridSpan>) so Chinese rubric tables don't bloat 4x
                    if c._tc is prev_tc:
                        continue
                    prev_tc = c._tc
                    cell_lines: list[str] = []
                    for cp in c.paragraphs:
                        formula_count += _count_para_omath(cp._p)
                        ct = _extract_docx_para(cp)
                        if ct:
                            cell_lines.append(ct)
                    cell_txt = " ".join(cell_lines) if cell_lines else c.text.strip()
                    cells.append(cell_txt.replace("\n", " ").strip())
                if not any(cells):
                    continue
                rows_md.append("| " + " | ".join(cells) + " |")
                if len(rows_md) == 1:
                    rows_md.append("| " + " | ".join(["---"] * len(cells)) + " |")
            if rows_md:
                parts.append(f"\n[表格 {t_idx}]\n" + "\n".join(rows_md))
        units_count = max(1, len(doc.paragraphs))
    elif ext == "xlsx":
        use_merged_mode = len(raw_bytes) <= 4_000_000
        wb_val = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=not use_merged_mode)
        wb_frm = load_workbook(io.BytesIO(raw_bytes), data_only=False, read_only=not use_merged_mode)
        units_count = len(wb_val.sheetnames)
        for sname in wb_val.sheetnames[:10]:
            ws_v = wb_val[sname]
            ws_f = wb_frm[sname]
            parts.append(f"## 工作表：{sname}")
            row_lines = []
            if use_merged_mode:
                # Resolve vertical merges (col 1 & 2 inherit parent dimension/sub-indicator cleanly)
                # and skip duplicate horizontal merged cells so Chinese rubric sheets stay compact & exact!
                horiz_skip: set[tuple[int, int]] = set()
                vert_inherit: dict[tuple[int, int], str] = {}
                for rng in ws_v.merged_cells.ranges:
                    top_val = ws_v.cell(rng.min_row, rng.min_col).value
                    if top_val is None:
                        top_val = ws_f.cell(rng.min_row, rng.min_col).value
                    top_txt = "" if top_val is None else str(top_val).strip().replace("\n", " ")
                    for rr in range(rng.min_row, min(rng.max_row, 200) + 1):
                        for cc in range(rng.min_col, min(rng.max_col, 24) + 1):
                            if cc > rng.min_col:
                                horiz_skip.add((rr, cc))
                            elif rr > rng.min_row:
                                if rng.min_col <= 2 and top_txt:
                                    vert_inherit[(rr, cc)] = top_txt
                                elif top_txt:
                                    vert_inherit[(rr, cc)] = "(同上)"
                max_r = min(ws_v.max_row or 0, 200)
                max_c = min(ws_v.max_column or 0, 24)
                for rr in range(1, max_r + 1):
                    cells: list[str] = []
                    for cc in range(1, max_c + 1):
                        if (rr, cc) in horiz_skip:
                            continue
                        cv = ws_v.cell(rr, cc).value
                        cf = ws_f.cell(rr, cc).value
                        val = cv if cv is not None else cf
                        s = "" if val is None else str(val).strip().replace("\n", " ")
                        if not s and (rr, cc) in vert_inherit:
                            s = vert_inherit[(rr, cc)]
                        cells.append(s)
                    while cells and not cells[-1]:
                        cells.pop()
                    if any(cells):
                        row_lines.append("| " + " | ".join(cells) + " |")
                        if len(row_lines) == 1:
                            row_lines.append("| " + " | ".join(["---"] * len(cells)) + " |")
                if (ws_v.max_row or 0) > 200:
                    row_lines.append("...（已截断后续行）")
            else:
                for r_i, (rv, rf) in enumerate(zip(ws_v.iter_rows(values_only=True), ws_f.iter_rows(values_only=True))):
                    if r_i >= 180:
                        row_lines.append("...（已截断后续行）")
                        break
                    cells = []
                    for cv, cf in zip(rv[:20], rf[:20]):
                        val = cv if cv is not None else cf
                        cells.append("" if val is None else str(val).strip().replace("\n", " "))
                    while cells and not cells[-1]:
                        cells.pop()
                    if any(cells):
                        row_lines.append("| " + " | ".join(cells) + " |")
                        if len(row_lines) == 1:
                            row_lines.append("| " + " | ".join(["---"] * len(cells)) + " |")
            parts.append("\n".join(row_lines))
        wb_val.close()
        wb_frm.close()
    elif ext in ("csv", "tsv"):
        delim = "\t" if ext == "tsv" else ","
        raw_txt = _decode_text_smart(raw_bytes)
        reader_csv = csv.reader(io.StringIO(raw_txt), delimiter=delim)
        row_lines = []
        seen_table_header = False
        last_col0 = ""
        last_col1 = ""
        for r_i, raw_row in enumerate(reader_csv):
            if r_i >= 220:
                row_lines.append("...（已截断后续行）")
                break
            cells = [str(c or "").strip().replace("\n", " ") for c in raw_row[:24]]
            while cells and not cells[-1]:
                cells.pop()
            if not any(cells):
                continue
            non_empty_cnt = sum(1 for c in cells if c)
            if not seen_table_header and non_empty_cnt >= 3:
                seen_table_header = True
            elif seen_table_header and len(cells) >= 3:
                if cells[0]:
                    last_col0 = cells[0]
                    last_col1 = cells[1] if len(cells) > 1 else ""
                elif any(cells[1:]):
                    if last_col0:
                        cells[0] = last_col0
                    if len(cells) > 1 and cells[1]:
                        last_col1 = cells[1]
                    elif len(cells) > 2 and any(cells[2:]) and last_col1:
                        cells[1] = last_col1
            row_lines.append("| " + " | ".join(cells) + " |")
            if len(row_lines) == 1:
                row_lines.append("| " + " | ".join(["---"] * len(cells)) + " |")
        units_count = max(1, len(row_lines))
        parts.append("\n".join(row_lines))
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
        "formula_count": formula_count,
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
    # M79: block string-eval & file-IO surfaces on numpy/sympy/str
    # (note: `sp.sympify` / `sp.S` are replaced inside the runner with an eval-free math AST parser
    #  so _SYMPY_VERIFY_PRELUDE keeps working without exposing CPython eval)
    "parse_expr",
    "parse_latex",
    "parse_mathematica",
    "parse_maxima",
    "lambdify",
    "fromfile",
    "tofile",
    "fromregex",
    "load",
    "loadtxt",
    "genfromtxt",
    "save",
    "savetxt",
    "savez",
    "savez_compressed",
    "memmap",
    "DataSource",
    "ctypeslib",
    "f2py",
    "distutils",
    "testing",
    "utilities",
    "external",
    "format_map",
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
            for alias in node.names:
                if alias.name == "*" or alias.name.startswith("_") or alias.name in FORBIDDEN_PY_NAMES:
                    raise ValueError(f"安全沙箱禁止导入成员：{alias.name}")
        elif isinstance(node, ast.Name) and (node.id.startswith("__") or node.id in FORBIDDEN_PY_NAMES):
            raise ValueError(f"安全沙箱禁止使用标识符：{node.id}")
        elif isinstance(node, ast.Attribute) and (
            node.attr.startswith("_")
            or node.attr in FORBIDDEN_PY_NAMES
            or node.attr == "format"
        ):
            raise ValueError(f"安全沙箱禁止访问属性：{node.attr}")


SANDBOX_RUNNER_SCRIPT = r"""
import ast as _ast, collections, datetime, decimal, fractions, io, itertools, json, math, random, re, resource, statistics, sys, types
import numpy as _np
import sympy as _sp

# Pre-warm common sympy solvers & monomial codegen before dropping file descriptors & locking compile/exec
try:
    _wx, _wy, _wz = _sp.symbols("_wx _wy _wz")
    _sp.solve(_wx**2 - 1, _wx)
    _sp.solve([_wx + _wy - 3, _wx - _wy - 1], [_wx, _wy])
    _sp.simplify(2 * _wx + _sp.sqrt(9) / 3 - 1)
    _sp.simplify(_sp.sin(_wx)**2 + _sp.cos(_wx)**2)
    _sp.diff(_wx**3, _wx)
    _sp.integrate(_wx**2, _wx)
    _sp.factor(_wx**2 - 4)
    _sp.factor_list(_wx**2 - 1)
    _sp.fraction(_sp.together(1 / _wx + 1 / (_wx + 1)))
    _sp.Poly(_wx**2 + _wy + _wz, _wx, _wy, _wz)
    _sp.Matrix([[1, 2], [3, 4]]).det()
    _np.linalg.solve(_np.array([[2.0, 1.0], [1.0, 3.0]]), _np.array([1.0, 2.0]))
    _np.percentile(_np.array([1.0, 2.0, 3.0]), 50)
    _np.std(_np.array([1.0, 2.0, 3.0]))
    _np.corrcoef(_np.array([1.0, 2.0]), _np.array([2.0, 4.0]))
    _np.polyfit(_np.array([1.0, 2.0, 3.0]), _np.array([2.0, 4.0, 6.0]), 1)
    del _wx, _wy, _wz
except Exception:
    pass

payload = json.loads(sys.stdin.read())
code = payload.get("code", "")

_BLOCKED_NP = {
    "load", "loads", "loadtxt", "genfromtxt", "fromfile", "fromregex", "frompyfunc",
    "save", "savetxt", "savez", "savez_compressed", "tofile", "memmap", "DataSource",
    "ctypeslib", "testing", "test", "f2py", "distutils", "recfromcsv", "recfromtxt",
    "show_config", "show_runtime", "get_include", "os", "sys", "io", "lib",
}
_safe_np_dict = {}
for _k in (
    "array", "asarray", "arange", "linspace", "logspace", "zeros", "ones", "full", "eye", "diag", "empty",
    "sum", "prod", "mean", "median", "average", "std", "var", "min", "max", "argmin", "argmax", "ptp",
    "percentile", "quantile", "histogram", "bincount", "unique", "sort", "argsort", "where", "clip",
    "abs", "sqrt", "cbrt", "exp", "log", "log2", "log10", "power", "mod", "floor", "ceil", "round", "rint",
    "sin", "cos", "tan", "arcsin", "arccos", "arctan", "arctan2", "degrees", "radians", "hypot",
    "dot", "matmul", "cross", "inner", "outer", "transpose", "reshape", "ravel", "concatenate", "stack",
    "vstack", "hstack", "corrcoef", "cov", "polyfit", "polyval", "roots", "interp", "trapezoid", "trapz",
    "isclose", "allclose", "isnan", "isinf", "isfinite", "nanmean", "nanmedian", "nanstd", "nanvar", "nansum",
    "count_nonzero", "cumsum", "cumprod", "diff", "pi", "e", "inf", "nan", "float64", "int64", "bool_",
):
    if hasattr(_np, _k) and _k not in _BLOCKED_NP:
        _safe_np_dict[_k] = getattr(_np, _k)
_safe_np_dict["linalg"] = types.SimpleNamespace(**{
    _k: getattr(_np.linalg, _k)
    for _k in ("solve", "inv", "det", "eig", "eigvals", "norm", "matrix_rank", "lstsq", "svd", "qr", "cholesky")
    if hasattr(_np.linalg, _k)
})
safe_np = types.SimpleNamespace(**_safe_np_dict)

_in_ast_parse = [False]
_SAFE_MATH_FUNCS = {
    "sqrt": _sp.sqrt, "cbrt": _sp.cbrt, "root": _sp.root, "Abs": _sp.Abs, "abs": _sp.Abs,
    "sin": _sp.sin, "cos": _sp.cos, "tan": _sp.tan, "cot": _sp.cot, "sec": _sp.sec, "csc": _sp.csc,
    "asin": _sp.asin, "acos": _sp.acos, "atan": _sp.atan, "atan2": _sp.atan2,
    "sinh": _sp.sinh, "cosh": _sp.cosh, "tanh": _sp.tanh,
    "exp": _sp.exp, "log": _sp.log, "ln": _sp.log,
    "Rational": _sp.Rational, "Integer": _sp.Integer, "Float": _sp.Float,
    "floor": _sp.floor, "ceiling": _sp.ceiling, "factorial": _sp.factorial,
    "binomial": _sp.binomial, "gcd": _sp.gcd, "lcm": _sp.lcm,
    "Max": _sp.Max, "Min": _sp.Min, "Mod": _sp.Mod, "Pow": _sp.Pow,
}
_SAFE_MATH_CONSTS = {
    "pi": _sp.pi, "E": _sp.E, "I": _sp.I, "oo": _sp.oo, "zoo": _sp.zoo, "nan": _sp.nan,
}
_SYM_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,20}$")

def _safe_sympify(val, locals_map=None, *_extra, **_kw):
    if isinstance(val, _sp.Basic):
        return val
    if isinstance(val, (int, float, complex, bool)):
        return _sp.sympify(val)
    if isinstance(val, fractions.Fraction):
        return _sp.Rational(val.numerator, val.denominator)
    if isinstance(val, decimal.Decimal):
        return _sp.Float(str(val))
    if isinstance(val, (list, tuple)):
        return [_safe_sympify(x, locals_map) for x in val]
    if not isinstance(val, str):
        raise ValueError("安全沙箱 sympify() 仅支持数值、符号对象或纯数学表达式字符串")
    s = val.strip()
    if not s or len(s) > 400:
        raise ValueError("数学表达式长度超出限制")
    if "__" in s:
        raise ValueError("安全沙箱禁止在表达式中使用双下划线标识符")
    s_norm = s.replace("^", "**")
    _in_ast_parse[0] = True
    try:
        tree = _ast.parse(s_norm, mode="eval")
    finally:
        _in_ast_parse[0] = False
    loc = locals_map if isinstance(locals_map, dict) else {}

    def _walk(node, depth=0):
        if depth > 40:
            raise ValueError("数学表达式嵌套过深")
        if isinstance(node, _ast.Expression):
            return _walk(node.body, depth + 1)
        if isinstance(node, _ast.Constant) and isinstance(node.value, (int, float, complex)) and not isinstance(node.value, bool):
            return _sp.Integer(node.value) if isinstance(node.value, int) else _sp.sympify(node.value)
        if isinstance(node, _ast.UnaryOp):
            operand = _walk(node.operand, depth + 1)
            if isinstance(node.op, _ast.UAdd):
                return +operand
            if isinstance(node.op, _ast.USub):
                return -operand
            raise ValueError("不支持的一元运算符")
        if isinstance(node, _ast.BinOp):
            left = _walk(node.left, depth + 1)
            right = _walk(node.right, depth + 1)
            if isinstance(node.op, _ast.Add):
                return left + right
            if isinstance(node.op, _ast.Sub):
                return left - right
            if isinstance(node.op, _ast.Mult):
                return left * right
            if isinstance(node.op, _ast.Div):
                return _sp.Rational(int(left), int(right)) if isinstance(left, _sp.Integer) and isinstance(right, _sp.Integer) and int(right) != 0 else left / right
            if isinstance(node.op, _ast.Pow):
                if right.is_number and right.is_real:
                    try:
                        if abs(float(right)) > 1000:
                            raise ValueError("指数过大")
                    except (TypeError, OverflowError):
                        raise ValueError("指数过大")
                return left ** right
            raise ValueError("不支持的二元运算符")
        if isinstance(node, _ast.Name):
            nm = node.id
            if nm in loc:
                lv = loc[nm]
                if isinstance(lv, (_sp.Basic, int, float, complex)) and not isinstance(lv, bool):
                    return lv if isinstance(lv, _sp.Basic) else _sp.sympify(lv)
                raise ValueError(f"非法局部符号类型: {nm}")
            if nm in _SAFE_MATH_CONSTS:
                return _SAFE_MATH_CONSTS[nm]
            if _SYM_NAME_RE.match(nm) and not nm.startswith("_"):
                return _sp.Symbol(nm)
            raise ValueError(f"安全沙箱禁止符号名: {nm}")
        if isinstance(node, _ast.Call) and isinstance(node.func, _ast.Name) and not node.keywords:
            fn_name = node.func.id
            if fn_name not in _SAFE_MATH_FUNCS:
                raise ValueError(f"安全沙箱禁止在表达式中调用函数: {fn_name}")
            if len(node.args) > 8:
                raise ValueError("函数参数过多")
            return _SAFE_MATH_FUNCS[fn_name](*[_walk(a, depth + 1) for a in node.args])
        raise ValueError(f"安全沙箱拒绝非数学语法节点: {type(node).__name__}")

    return _walk(tree)

_safe_sp_dict = {"S": _safe_sympify, "sympify": _safe_sympify}
for _k in (
    "Symbol", "symbols", "Integer", "Float", "Rational", "Number", "Eq", "Ne", "Lt", "Le", "Gt", "Ge",
    "And", "Or", "Not", "solve", "solveset", "linsolve", "nonlinsolve", "nsolve", "simplify", "expand",
    "factor", "factor_list", "fraction", "collect", "cancel", "apart", "together", "trigsimp", "powsimp", "radsimp", "ratsimp",
    "diff", "integrate", "limit", "series", "summation", "product", "Matrix", "det", "eye", "zeros", "ones",
    "sqrt", "cbrt", "root", "Abs", "sign", "floor", "ceiling", "Mod", "Pow", "exp", "log", "ln",
    "sin", "cos", "tan", "cot", "sec", "csc", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh",
    "pi", "E", "I", "oo", "zoo", "nan", "Reals", "Complexes", "Integers", "Naturals", "Interval", "FiniteSet",
    "binomial", "factorial", "gcd", "lcm", "igcd", "ilcm", "isprime", "factorint", "divisors", "primefactors",
    "Poly", "degree", "roots", "real_roots", "nroots", "discriminant", "latex", "pretty", "N", "Max", "Min",
    "Piecewise", "Function", "dsolve", "Derivative", "Integral", "Sum", "Product",
):
    if hasattr(_sp, _k):
        _safe_sp_dict[_k] = getattr(_sp, _k)
safe_sp = types.SimpleNamespace(**_safe_sp_dict)

def _safe_format(value, spec=""):
    if not isinstance(value, (int, float, complex, bool, str, decimal.Decimal, fractions.Fraction)):
        raise TypeError("安全沙箱 format() 仅支持基础数值与字符串")
    return format(value, str(spec)[:32])

SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "bin": bin, "bool": bool, "chr": chr,
    "complex": complex, "dict": dict, "divmod": divmod, "enumerate": enumerate,
    "filter": filter, "float": float, "format": _safe_format, "frozenset": frozenset,
    "hex": hex, "int": int, "isinstance": isinstance, "len": len, "list": list,
    "map": map, "max": max, "min": min, "oct": oct, "ord": ord, "pow": pow,
    "print": print, "range": range, "repr": repr, "reversed": reversed,
    "round": round, "set": set, "slice": slice, "sorted": sorted, "str": str,
    "sum": sum, "tuple": tuple, "zip": zip, "True": True, "False": False, "None": None,
    "Exception": Exception, "ValueError": ValueError, "TypeError": TypeError, "ZeroDivisionError": ZeroDivisionError,
}
ALLOWED_MODS = {
    "math": math, "statistics": statistics, "fractions": fractions, "decimal": decimal,
    "itertools": itertools, "collections": collections, "datetime": datetime, "json": json,
    "re": re, "random": random, "numpy": safe_np, "sympy": safe_sp,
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
    "np": safe_np, "numpy": safe_np, "sp": safe_sp, "sympy": safe_sp,
}

_compiled = compile(code, "<edupi-sandbox>", "exec")
_exec_armed = [True]
_SAFE_INTERNAL_IMPORT_ROOTS = {
    "math", "statistics", "fractions", "decimal", "itertools", "collections", "datetime",
    "json", "re", "random", "numpy", "sympy", "mpmath", "operator", "functools", "numbers",
    "copy", "bisect", "heapq", "warnings", "string", "unicodedata",
}
_BLOCKED_AUDIT_PREFIXES = (
    "os.", "posix.", "nt.", "subprocess.", "socket.", "urllib.", "http.", "ftplib.", "smtplib.",
    "ctypes.", "cffi.", "fcntl.", "mmap.", "shutil.", "tempfile.", "glob.", "pathlib.",
    "sqlite3.", "marshal.", "pickle.", "gc.", "signal.", "syslog.", "pty.", "resource.",
    "webbrowser.", "winreg.", "sys._getframe", "sys._current_frames",
    "sys.settrace", "sys.setprofile", "sys.addaudithook", "sys.excepthook",
    "code.__new__", "function.__new__", "dlopen",
)
def _audit_hook(event, args):
    if event == "open":
        raise PermissionError("安全沙箱禁止打开文件")
    if event == "import":
        mod_name = str(args[0] or "") if args else ""
        root_name = mod_name.split(".")[0]
        if root_name in _SAFE_INTERNAL_IMPORT_ROOTS and (mod_name in sys.modules or root_name in ("numpy", "sympy", "mpmath")):
            return
        raise PermissionError(f"安全沙箱禁止导入模块: {mod_name}")
    if event == "exec":
        if _exec_armed[0] and args and args[0] is _compiled:
            _exec_armed[0] = False
            return
        raise PermissionError("安全沙箱禁止动态 exec")
    if event == "compile":
        if _in_ast_parse[0]:
            return
        raise PermissionError("安全沙箱禁止动态 compile")
    if event == "object.__getattr__":
        if len(args) >= 2 and isinstance(args[1], str) and args[1].startswith("__"):
            raise PermissionError("安全沙箱禁止访问内部属性")
        return
    for pfx in _BLOCKED_AUDIT_PREFIXES:
        if event == pfx or event.startswith(pfx):
            raise PermissionError(f"安全沙箱拦截敏感操作: {event}")

# Kernel-enforced isolation BEFORE executing user code: no new file descriptors, no sockets, no file writes, no fork
for _lim_name, _lim_val in (
    ("RLIMIT_CPU", (5, 5)),
    ("RLIMIT_FSIZE", (0, 0)),
    ("RLIMIT_NOFILE", (0, 0)),
    ("RLIMIT_NPROC", (0, 0)),
):
    _lim = getattr(resource, _lim_name, None)
    if _lim is not None:
        try:
            resource.setrlimit(_lim, _lim_val)
        except Exception:
            pass

sys.addaudithook(_audit_hook)

buf = io.StringIO()
orig_stdout = sys.stdout
sys.stdout = buf
err_msg = None
try:
    exec(_compiled, env, env)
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
        env={
            "PATH": "/usr/bin:/bin",
            "PYTHONNOUSERSITE": "1",
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "NUMEXPR_NUM_THREADS": "1",
        },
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


def fetch_webpage_content(raw_url: str, timeout: float = 12.0) -> dict[str, Any]:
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
    with opener.open(req, timeout=max(2.0, min(20.0, float(timeout)))) as resp:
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


_GATED_QUESTION_HOST_HINTS = (
    "jyeoo.com",
    "21cnjy.com",
    "zxxk.com",
    "xkw.com",
    "passport.",
    "vip.",
)
_GATED_PATH_HINTS = ("/login", "/signin", "/auth", "/register", "/pay", "/vip")
_GATED_CONTENT_RE = re.compile(
    r"(?:请先登录|登录后查看|开通\s*VIP|升级\s*VIP|立即购买|付费下载|充值下载|人机验证|安全验证|滑动验证|验证码)",
    re.IGNORECASE,
)


def _clean_public_url(raw_url: str) -> str:
    s = str(raw_url or "").strip()
    if not s:
        return ""
    try:
        parsed = urllib.parse.urlparse(s)
        if parsed.query:
            kept = [
                (k, v)
                for k, v in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
                if not k.lower().startswith("utm_")
            ]
            parsed = parsed._replace(query=urllib.parse.urlencode(kept))
        return urllib.parse.urlunparse(parsed)
    except Exception:
        return s


def _is_gated_question_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or "").lower()
        path = (parsed.path or "").lower()
        if any(h in host for h in _GATED_QUESTION_HOST_HINTS):
            return True
        if any(p in path for p in _GATED_PATH_HINTS):
            return True
        return False
    except Exception:
        return True


def _looks_like_gated_content(text: str) -> bool:
    sample = (text or "").strip()
    if len(sample) < 80:
        return True
    hits = len(_GATED_CONTENT_RE.findall(sample[:1200]))
    return hits >= 2 or (hits >= 1 and len(sample) < 280)


def search_open_web(
    cfg: dict[str, str],
    query: str,
    mode: str = "general",
    context_size: str = "medium",
    api_key_override: str = "",
    allow_server_key: bool = True,
) -> dict[str, Any]:
    """
    M104: Zero-login open-web public search & K12 question/material retrieval.
    Strictly searches publicly accessible web pages via sanctioned OpenAI Responses web_search_preview;
    never bypasses logins, paywalls, or CAPTCHAs.
    """
    clean_q = re.sub(r"\s+", " ", str(query or "")).strip()[:320]
    if not clean_q:
        return {"ok": False, "error": "缺少搜索关键词"}

    oa_key = str(api_key_override or "").strip()
    if not oa_key and allow_server_key:
        oa_key = str(cfg.get("OPENAI_REALTIME_API_KEY") or os.environ.get("OPENAI_REALTIME_API_KEY") or "").strip()
    if not oa_key:
        return {
            "ok": False,
            "code": "byok_required",
            "error": "未配置全网检索密钥（请在「设置 → AI 模型与密钥」中配置 OpenAI Key）",
        }

    eff_mode = mode if mode in ("general", "k12_questions", "lesson_materials") else "general"
    eff_ctx = context_size if context_size in ("low", "medium", "high") else "medium"

    if eff_mode == "k12_questions":
        prompt_text = (
            f"请全网公开检索与「{clean_q}」匹配的真实公开试题/真题与解析"
            "（仅检索无需登录即可公开查看题干的网页，跳过隐藏题干的付费或登录下载页）："
            "直接给出 3–5 道完整题干（保留完整数字、条件与设问）、简洁答案与关键步骤要点、难度标注以及公开来源网址。"
            "禁止让用户跳转外部网站登录下载。"
        )
    elif eff_mode == "lesson_materials":
        prompt_text = (
            f"请全网公开检索「{clean_q}」的优质公开教学设计、重难点解析、课堂导入例题与课标依据，"
            "用中文精炼结构化汇总并附公开来源链接。"
        )
    else:
        prompt_text = f"请用中文简洁准确汇总以下主题的最新公开权威信息，并附公开来源链接：{clean_q}"

    payload = {
        "model": "gpt-4.1-mini",
        "tools": [{"type": "web_search_preview", "search_context_size": eff_ctx}],
        "input": prompt_text,
    }
    req = urllib.request.Request(
        "https://api.openai.com/v1/responses",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {oa_key}",
            "Content-Type": "application/json",
            "User-Agent": "EduPi-DocStudio/2.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=28.0) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
    except urllib.error.HTTPError as exc:
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8", errors="ignore")[:200]
        except Exception:
            pass
        return {"ok": False, "error": f"全网检索请求失败 (HTTP {exc.code}): {err_body}"}
    except Exception as exc:
        return {"ok": False, "error": f"全网检索超时或异常: {exc}"}

    try:
        data = json.loads(raw)
    except Exception:
        return {"ok": False, "error": "全网检索响应解析失败"}

    chunks: list[str] = []
    citations: list[dict[str, str]] = []
    seen_urls: set[str] = set()
    if isinstance(data.get("output_text"), str) and data["output_text"].strip():
        chunks.append(data["output_text"].strip())
    for item in data.get("output") or []:
        if not isinstance(item, dict):
            continue
        for c in item.get("content") or []:
            if not isinstance(c, dict):
                continue
            if not chunks and isinstance(c.get("text"), str) and c["text"].strip():
                chunks.append(c["text"].strip())
            for ann in c.get("annotations") or []:
                if not isinstance(ann, dict):
                    continue
                u = _clean_public_url(str(ann.get("url") or "").strip())
                if not u or u in seen_urls:
                    continue
                seen_urls.add(u)
                t = str(ann.get("title") or "").strip() or u
                citations.append({"title": t[:140], "url": u[:400]})

    summary = "\n\n".join(chunks).strip()
    return {
        "ok": True,
        "mode": eff_mode,
        "query": clean_q,
        "summary": summary[:4500] or "未检索到直接公开结果",
        "citations": citations[:8],
        "login_required": False,
    }


def search_open_k12_questions(
    cfg: dict[str, str],
    query: str,
    grade: str = "",
    subject: str = "",
    question_type: str = "",
    difficulty: str = "",
    count: int = 5,
    enrich_pages: bool = True,
    api_key_override: str = "",
    allow_server_key: bool = True,
) -> dict[str, Any]:
    """
    M106: Multi-source zero-login open K12 question extraction pipeline.
    1) Queries publicly accessible K12 questions & solutions via sanctioned OpenAI web_search_preview.
    2) Cleanly separates open public URLs from login/paywall stub domains (never bypassing any gate).
    3) Optionally enriches up to 2 publicly readable HTML pages in parallel (strict 6s timeout,
       discarding any page with login/VIP/CAPTCHA gates) so the LLM gets verified complete stems.
    """
    from concurrent.futures import ThreadPoolExecutor

    clean_q = re.sub(r"\s+", " ", str(query or "")).strip()[:260]
    if not clean_q:
        return {"ok": False, "error": "缺少搜题关键词或知识点"}
    safe_count = max(1, min(10, int(count or 5)))
    parts = [p for p in (str(grade or "").strip()[:32], str(subject or "").strip()[:32], clean_q) if p]
    if str(question_type or "").strip():
        parts.append(f"题型：{str(question_type).strip()[:32]}")
    if str(difficulty or "").strip():
        parts.append(f"难度：{str(difficulty).strip()[:24]}")
    parts.append(f"精选 {safe_count} 道完整公开真题与解析")
    enriched_query = " ".join(parts)

    base = search_open_web(
        cfg=cfg,
        query=enriched_query,
        mode="k12_questions",
        context_size="high" if safe_count >= 5 else "medium",
        api_key_override=api_key_override,
        allow_server_key=allow_server_key,
    )
    if not base.get("ok"):
        return base

    all_cites = base.get("citations") or []
    open_cites: list[dict[str, str]] = []
    skipped_gated = 0
    for c in all_cites:
        u = str(c.get("url") or "")
        if _is_gated_question_url(u):
            skipped_gated += 1
        else:
            open_cites.append(c)

    enriched_sources: list[dict[str, str]] = []
    if enrich_pages and open_cites:
        html_candidates = [
            c for c in open_cites
            if not re.search(r"\.(?:pdf|doc|docx|ppt|pptx|xls|xlsx|zip|rar|png|jpe?g)(?:\?|#|$)", c["url"], re.IGNORECASE)
        ][:2]

        def _fetch_one(cite: dict[str, str]) -> dict[str, str] | None:
            try:
                page = fetch_webpage_content(cite["url"], timeout=6.0)
                if not page.get("ok"):
                    return None
                txt = str(page.get("content") or "").strip()
                if _looks_like_gated_content(txt):
                    return None
                return {
                    "title": str(page.get("title") or cite.get("title") or "")[:120],
                    "url": str(page.get("url") or cite["url"])[:400],
                    "excerpt": txt[:1400],
                }
            except Exception:
                return None

        if html_candidates:
            with ThreadPoolExecutor(max_workers=2) as pool:
                for res in pool.map(_fetch_one, html_candidates):
                    if res:
                        enriched_sources.append(res)

    return {
        "ok": True,
        "query": clean_q,
        "grade": str(grade or "").strip()[:32],
        "subject": str(subject or "").strip()[:32],
        "question_type": str(question_type or "").strip()[:32],
        "difficulty": str(difficulty or "").strip()[:24],
        "requested_count": safe_count,
        "summary": base.get("summary") or "",
        "open_citations": open_cites[:6],
        "citations": all_cites[:8],
        "skipped_gated_domains": skipped_gated,
        "enriched_sources": enriched_sources,
        "login_required": False,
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
    allow_server = bool(body.get("allow_server_media_key", False))
    cn_proxy_url = cfg.get("CN_VOICE_PROXY_URL", "").strip().rstrip("/")
    cn_proxy_token = cfg.get("CN_VOICE_PROXY_TOKEN", "").strip()
    custom_qwen_key = str(body.get("custom_qwen_api_key") or "").strip()
    qwen_key = custom_qwen_key or (cfg.get("QWEN_AUDIO_API_KEY", "").strip() if allow_server else "")
    qwen_ws_url = cfg.get("QWEN_AUDIO_TTS_WS_URL", "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference").strip()
    qwen_model = cfg.get("QWEN_AUDIO_TTS_MODEL", "qwen-audio-3.0-tts-plus").strip()
    req_provider = str(body.get("provider") or "").strip().lower()
    raw_voice_in = str(body.get("voice") or "").strip().lower()
    prefer_cn_relay = bool(cn_proxy_url and qwen_key) and (
        req_provider in ("aliyun", "qwen", "cn")
        or raw_voice_in.startswith("longan")
    )

    custom_openai_key = str(body.get("custom_openai_api_key") or "").strip()
    api_key = custom_openai_key or (cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if allow_server else "")
    if not api_key and not prefer_cn_relay:
        raise ValueError("内测版 AI 配音需自备 OpenAI 或阿里云通义语音 API Key")

    default_voice = raw_voice_in or "coral"
    if not default_voice.startswith("longan") and default_voice not in VALID_TTS_VOICES:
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
                if not v.startswith("longan") and v not in VALID_TTS_VOICES:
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
        if prefer_cn_relay or (cn_proxy_url and qwen_key and seg["voice"].startswith("longan")):
            try:
                cn_headers = {"Content-Type": "application/json"}
                if cn_proxy_token:
                    cn_headers["X-EduPi-Relay-Token"] = cn_proxy_token
                cn_voice = seg["voice"] if seg["voice"].startswith("longan") else "longanqian"
                seg_bytes = _http_req(
                    f"{cn_proxy_url}/v1/tts",
                    headers=cn_headers,
                    data=json.dumps(
                        {
                            "text": seg["text"],
                            "voice": cn_voice,
                            "model": qwen_model,
                            "rate": seg["speed"],
                            "ws_url": qwen_ws_url,
                            "api_key": qwen_key,
                        },
                        ensure_ascii=False,
                    ).encode("utf-8"),
                    method="POST",
                    timeout=20.0,
                )
                used_model = f"{qwen_model}@cn-relay"
            except Exception as exc:
                last_err = exc
                log.warning("CN voice relay failed, falling back to OpenAI TTS: %s", exc)
        if not seg_bytes and api_key:
            oai_voice = seg["voice"] if seg["voice"] in VALID_TTS_VOICES else "coral"
            for model_id in ("gpt-4o-mini-tts", "tts-1"):
                try:
                    payload: dict[str, Any] = {
                        "model": model_id,
                        "input": seg["text"],
                        "voice": oai_voice,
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
#      Knowledge Mind Map, Multi-Dim Teaching & Questioning Analysis) + Transcript Polish
#   3. Live Postgres progress updates + Apple APNs Push on BOTH success & failure
# ============================================================================

CLASSROOM_JOBS_LOCK = threading.Lock()
CLASSROOM_ACTIVE_JOBS: set[str] = set()


def _patch_classroom_recording(
    cfg: dict[str, str],
    workspace_id: str,
    recording_id: str,
    fields: dict[str, Any],
    *,
    critical: bool = False,
) -> None:
    svc_key = cfg.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc_key or not workspace_id or not recording_id:
        if critical:
            raise RuntimeError("缺少服务端配置，无法写入课堂分析结果")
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
    payload_bytes = json.dumps(fields, ensure_ascii=False).encode("utf-8")
    attempts = 3 if critical else 1
    last_exc: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            _http_req(url, headers=headers, data=payload_bytes, method="PATCH", timeout=25.0 if critical else 15.0)
            return
        except Exception as exc:
            last_exc = exc
            if attempt < attempts:
                time.sleep(1.5 * attempt)
    log.warning("Patch classroom_recording %s failed (critical=%s): %s", recording_id[:8], critical, last_exc)
    if critical and last_exc is not None:
        raise RuntimeError(f"保存课堂分析结果失败：{str(last_exc)[:160]}") from last_exc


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
    allow_server_fallback: bool = False,
) -> tuple[str, str, str]:
    """Returns (transcript, model_used, last_error)."""
    if len(audio_bytes) < 512:
        return "", "", "切片字节过小"
    mime = "audio/mp4" if ext != "caf" else "audio/x-caf"
    fname = f"slice.{ext}"
    openai_key = (
        (openai_key_override or "").strip()
        or (cfg.get("OPENAI_REALTIME_API_KEY", "").strip() if allow_server_fallback else "")
    )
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

    # Fallback: Qwen HTTP audio completion (only with explicit custom Qwen key or allow_server_fallback)
    qwen_key = (
        (qwen_key_override or "").strip()
        or (cfg.get("QWEN_AUDIO_API_KEY", "").strip() if allow_server_fallback else "")
    )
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
        disable_thinking = bool(
            re.search(r"dashscope|qianwen|intelliedu", base_url, flags=re.IGNORECASE)
            or model_id.lower().startswith("qwen")
        )
        req_payload: dict[str, Any] = {
            "model": model_id,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "max_tokens": max_tokens,
            "temperature": temperature,
        }
        if disable_thinking:
            req_payload["enable_thinking"] = False
        try:
            try:
                raw = _http_req(
                    f"{base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                        "User-Agent": "EduPi-Cloud-Runtime/2.0",
                    },
                    data=json.dumps(req_payload, ensure_ascii=False).encode("utf-8"),
                    method="POST",
                    timeout=timeout,
                )
            except urllib.error.HTTPError as he:
                if he.code in (400, 422) and "enable_thinking" in req_payload:
                    req_payload.pop("enable_thinking", None)
                    raw = _http_req(
                        f"{base_url}/chat/completions",
                        headers={
                            "Authorization": f"Bearer {api_key}",
                            "Content-Type": "application/json",
                            "User-Agent": "EduPi-Cloud-Runtime/2.0",
                        },
                        data=json.dumps(req_payload, ensure_ascii=False).encode("utf-8"),
                        method="POST",
                        timeout=timeout,
                    )
                else:
                    raise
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
    raw_lines = txt.splitlines()
    # Split overly long single-line transcripts cleanly on Chinese/English sentence endings
    lines: list[str] = []
    for raw_ln in raw_lines:
        if len(raw_ln) <= 3200:
            lines.append(raw_ln)
        else:
            sents = re.split(r"(?<=[。！？!?\.])\s*", raw_ln)
            buf = ""
            for s in sents:
                if buf and len(buf) + len(s) > 3000:
                    lines.append(buf)
                    buf = s
                else:
                    buf += s
            if buf:
                lines.append(buf)
    chunks: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for ln in lines:
        if cur and cur_len + len(ln) > 3200:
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


def _safe_int(val: Any, default: int = 0, lo: int | None = None, hi: int | None = None) -> int:
    if val is None or isinstance(val, bool):
        res = default
    elif isinstance(val, (int, float)):
        res = int(round(val)) if not (val != val) else default
    else:
        m = re.search(r"-?\d+(?:\.\d+)?", str(val).strip())
        res = int(round(float(m.group(0)))) if m else default
    if lo is not None:
        res = max(lo, res)
    if hi is not None:
        res = min(hi, res)
    return res


def _safe_float(val: Any, default: float = 0.0, lo: float | None = None, hi: float | None = None) -> float:
    if val is None or isinstance(val, bool):
        res = default
    elif isinstance(val, (int, float)):
        res = float(val) if not (val != val) else default
    else:
        m = re.search(r"-?\d+(?:\.\d+)?", str(val).strip())
        res = float(m.group(0)) if m else default
    if lo is not None:
        res = max(lo, res)
    if hi is not None:
        res = min(hi, res)
    return res


def _uniform_transcript_excerpt(transcript: str, max_chars: int = 24000) -> str:
    if len(transcript) <= max_chars:
        return transcript
    # Sample 5 evenly-spaced windows across the entire lesson (0%, 25%, 50%, 75%, 100%) — NEVER drop the middle!
    win_count = 5
    win_len = max_chars // win_count
    total = len(transcript)
    step = (total - win_len) / max(1, win_count - 1)
    parts: list[str] = []
    for i in range(win_count):
        start = int(round(i * step))
        parts.append(transcript[start : start + win_len].strip())
    return "\n\n...（中段承接）...\n\n".join(parts)


def _compute_deterministic_metrics(duration_sec: int, transcript: str, acoustics: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    dur = max(1, _safe_int(duration_sec or acoustics.get("durationSec"), 60, 1))
    clean_chars = re.sub(r"\[[0-9]{1,3}:[0-9]{2}\]|\s+|[，。！？、；：“”‘’（）()【】《》,.!?;:\-]", "", transcript or "")
    word_count = len(clean_chars)

    t_pct = _safe_int(acoustics.get("teacherSpeakPct"), 0, 0, 100)
    s_pct = _safe_int(acoustics.get("studentTurnPct"), 0, 0, 100)
    d_pct = _safe_int(acoustics.get("choralOrDiscussPct"), 0, 0, 100)
    q_pct = _safe_int(acoustics.get("silenceThinkPct"), 0, 0, 100)
    has_real_acoustics = (t_pct + s_pct + d_pct + q_pct) > 0
    if not has_real_acoustics:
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
        "wait_time_count": _safe_int(acoustics.get("waitTimeCount"), 0, 0),
        "longest_monologue_sec": _safe_int(acoustics.get("longestTeacherMonologueSec"), 0, 0),
    }
    time_distribution = {
        "teacher_pct": t_pct,
        "interaction_pct": inter_pct,
        "silence_pct": q_pct,
        "teacher_sec": teacher_sec,
        "interaction_sec": inter_sec,
        "silence_sec": silence_sec,
        "teaching_style": style,
        "acoustics_grounded": has_real_acoustics,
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
    duration_sec = max(1, _safe_int(payload.get("duration_sec"), 60, 1))
    acoustics = payload.get("acoustics") if isinstance(payload.get("acoustics"), dict) else {}
    slices = payload.get("audio_storage_paths") if isinstance(payload.get("audio_storage_paths"), list) else []
    existing_transcript = str(payload.get("existing_transcript") or "").strip()
    force_asr = bool(payload.get("force_asr"))
    llm_cfg = payload.get("llm_cfg") if isinstance(payload.get("llm_cfg"), dict) else {}
    # Strictly respect BYOK quota policy from Edge Function: only use fallback_llm_cfg if explicitly provided!
    fallback_llm_cfg = payload.get("fallback_llm_cfg") if isinstance(payload.get("fallback_llm_cfg"), dict) else None
    asr_key_override = str(payload.get("asr_api_key_override") or "").strip() or None
    asr_kind_override = str(payload.get("asr_kind_override") or "").strip().lower()
    allow_server_asr_key = bool(payload.get("allow_server_asr_key", False))
    teacher_profile = payload.get("teacher_profile") if isinstance(payload.get("teacher_profile"), dict) else {}
    classroom_standards = payload.get("classroom_standards") if isinstance(payload.get("classroom_standards"), list) else []

    t0 = time.time()
    try:
        # Phase 1: Per-slice High-Precision Cloud ASR (up to 90 slices = 180 min!)
        ordered_slices = sorted(
            [s for s in slices if isinstance(s, dict) and str(s.get("path") or "").startswith(f"{ws_id}/")],
            key=lambda x: _safe_int(x.get("index"), 0, 0),
        )[:90]

        transcript = existing_transcript
        asr_model_used = "ios_on_device" if len(transcript) >= 40 else ""
        dur_min = max(1.0, duration_sec / 60.0)
        needs_asr = bool(ordered_slices) and (
            force_asr or len(transcript) < 60 or (duration_sec >= 180 and (len(transcript) / dur_min) < 20)
        )

        if needs_asr:
            if not asr_key_override and not allow_server_asr_key:
                raise RuntimeError("云端课堂转写需自备 OpenAI 或阿里云通义语音 API Key")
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
            success_count = 0
            done_lock = threading.Lock()

            def _asr_worker(pos: int, sl: dict[str, Any]) -> None:
                nonlocal done_count, success_count
                spath = str(sl.get("path") or "")
                ext = "caf" if spath.lower().endswith(".caf") else "m4a"
                slice_idx = max(1, _safe_int(sl.get("index"), pos + 1, 1, 200))
                try:
                    raw_audio = _download_storage_object(cfg, ws_id, spath)
                    txt, model_name, err_txt = _transcribe_slice_bytes(
                        cfg,
                        raw_audio,
                        ext=ext,
                        openai_key_override=asr_key_override if asr_kind_override == "openai" else None,
                        qwen_key_override=asr_key_override if asr_kind_override == "qwen" else None,
                        allow_server_fallback=allow_server_asr_key,
                    )
                    if not txt:
                        txt, model_name, err_txt = _transcribe_slice_bytes(
                            cfg,
                            raw_audio,
                            ext=ext,
                            openai_key_override=asr_key_override if asr_kind_override == "openai" else None,
                            qwen_key_override=asr_key_override if asr_kind_override == "qwen" else None,
                            allow_server_fallback=allow_server_asr_key,
                        )
                    with done_lock:
                        if txt:
                            # Use actual slice index (1-based) so missing intermediate slices NEVER shift timestamps!
                            start_min = (slice_idx - 1) * 2
                            results[pos] = f"[{start_min:02d}:00] {txt}"
                            success_count += 1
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
            # Guard against silently marking a mostly-failed ASR run as "reviewed"
            if total >= 2 and success_count < (total * 0.5) and len(existing_transcript) < 60:
                reason = errors_seen[0] if errors_seen else "过半音频分段转写失败"
                raise RuntimeError(f"云端转写失败过多（仅成功 {success_count}/{total} 段：{reason}），请稍后重试")

            if merged:
                transcript = merged
                asr_model_used = models_seen[0] if models_seen else "gpt-4o-mini-transcribe"
                _patch_classroom_recording(
                    cfg,
                    ws_id,
                    rec_id,
                    {
                        "transcript": transcript[:60000],
                        "asr_source": asr_model_used,
                        "asr_model": asr_model_used,
                        "processing_stage": "云端转写完成，正在并发润色、生成思维图谱与全维度分析…",
                        "processing_progress": 68,
                    },
                )
            elif len(transcript) < 20:
                reason = errors_seen[0] if errors_seen else "录音中未检测到清晰人声或转写模型暂时不可用"
                raise RuntimeError(f"云端转写未提取到有效文字（{reason}）")

        if len(transcript) < 12:
            raise RuntimeError("当前录音暂无可用语音内容，请确认麦克风录入了清晰声音后重试")

        # Phase 2: 4-Way Parallel Structured Classroom Analysis (Core / Deep Multi-Dim / Dedicated School Standards / Polish)
        _patch_classroom_recording(
            cfg,
            ws_id,
            rec_id,
            {
                "processing_stage": "正在并发生成 AI 总结、思维图谱、全维度教学分析与校本标准打分…",
                "processing_progress": 74,
            },
        )

        speech_metrics, time_distribution = _compute_deterministic_metrics(duration_sec, transcript, acoustics)
        adopted = teacher_profile.get("adopted_dimensions") or []
        dismissed = teacher_profile.get("dismissed_keys") or []
        total_min_float = max(0.5, round(duration_sec / 60.0, 2))
        total_min_display = max(1, int(round(duration_sec / 60.0)))

        # Pass 1: Core Overview + Mind Map + Behavior Timeline + PTA + Learning Pyramid + New Curriculum + Reconstruction
        core_sys = (
            "你是资深中小学学科教研专家与课堂智能反馈分析师（结合北师大/华东师大与新课标课堂行为分析模型）。\n"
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
            '    {"label": "教师讲授", "sec": 480, "segments": [{"start_min": 0, "end_min": 8}]},\n'
            '    {"label": "师生问答", "sec": 240, "segments": [{"start_min": 8, "end_min": 12}]},\n'
            '    {"label": "学生练习", "sec": 180, "segments": [{"start_min": 12, "end_min": 15}]},\n'
            '    {"label": "学生讨论", "sec": 0, "segments": []},\n'
            '    {"label": "自主学习", "sec": 0, "segments": []}\n'
            "  ],\n"
            '  "pta_model": [\n'
            '    {"label": "讲解教学", "sec": 600, "segments": [{"start_min": 0, "end_min": 10}]},\n'
            '    {"label": "交互教学", "sec": 240, "segments": [{"start_min": 10, "end_min": 14}]},\n'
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
            '    "comment": "简评课前与课中、课中与课后链接现状（不超过95字）",\n'
            '    "suggestion": "1句流程重构改进建议（不超过65字）"\n'
            "  },\n"
            '  "interaction_suggestions": [{"title": "互动优化点（不超过14字）", "suggestion": "具体可落地动作（不超过75字）"}],\n'
            '  "signal_cards": [{"kind": "highlight|pacing|questioning|student_evidence|next_step", "title": "不超过14字", "body": "具体发现与建议（不超过80字）", "evidence": "简短原话依据（不超过36字）"}],\n'
            '  "proposed_adaptations": []\n'
            "}\n"
            "硬性要求：\n"
            f"- 课程总时长 {total_min_float} 分钟，behavior_timeline 和 pta_model 的 segments 必须落在 0..{total_min_float} 分钟内，且各条 sec 与 segments 时长之和一致（未发生的行为填 0 秒与空数组）；\n"
            "- learning_pyramid.tiers 必须严格使用这 7 个标签（听讲/阅读/视听/演示/讨论/实践/教给他人）且 pct 之和等于 100；\n"
            "- pre_in_level / in_post_level 只能填 初阶、进阶、高阶；\n"
            "- mind_map 必须有 3-5 个一级分支，每个分支 2-4 个精炼子节点；knowledge_points 2-5 条；\n"
            + (f"- 优先关注老师已采纳维度：{', '.join(str(d.get('label') or '') for d in adopted if isinstance(d, dict))}\n" if adopted else "")
            + (f"- 禁止推荐已忽略维度：{', '.join(str(k) for k in dismissed)}\n" if dismissed else "")
        )

        # Pass 2: Deep Questioning (Scatter / IRE / Bloom / 4MAT / Feedback 5-Types) + Flanders 5-Dim + S-T/Rt-Ch
        # (Strictly grounded in real transcript; NO hallucinated wait/response second buckets!)
        deep_sys = (
            "你是资深中小学课堂观察与定量分析专家（专攻提问有效性、IRE、布鲁姆、4MAT、教师理答评价、弗兰德斯 5 维互动分析、S-T 与 Rt-Ch 教学模式）。\n"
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
            "  }\n"
            "}\n"
            "硬性要求：\n"
            f"- key_questions 尽量提炼 4-10 条本节真实教师提问；scatter_points 与提问时间对应（minute 在 0..{total_min_float}，score 为 0..100 整数）；\n"
            "- ire 只能填 常规问答/追问/思考再答/无响应；feedback_type 只能填 简单肯定/针对肯定/激励/否定/重复/无明显评价；\n"
            "- flanders 5 项均为纯数字（id_ratio 0.0..6.0，其余 4 项 0.0..1.0）；\n"
            "- st_rt_ch.rt 与 ch 为纯小数且满足数学约束 ch <= min(2*rt, 2*(1-rt))；st_points 为 6-10 个单调非递减 (t, s) 轨迹点。\n"
        )

        # Normalize active school / group evaluation standards for Dedicated Pass 3!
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
                "dimensions": [d for d in dims if isinstance(d, dict) and str(d.get("name") or "").strip()][:12],
                "content": str(srow.get("content") or "")[:3000],
            })

        transcript_excerpt = _uniform_transcript_excerpt(transcript, 24000)
        analysis_user = (
            f"课题：《{lesson_title}》｜班级：{class_name}｜学科：{subject}\n"
            f"时长：{duration_sec // 60}分{duration_sec % 60}秒（{total_min_float}分钟）｜总字数：{speech_metrics['word_count']}字｜平均语速：{speech_metrics['chars_per_sec']}字/秒\n"
            + (
                f"实测声学课堂时间分布：教师讲授 {time_distribution['teacher_pct']}% · 师生互动 {time_distribution['interaction_pct']}% · 思考留白 {time_distribution['silence_pct']}%（{time_distribution['teaching_style']}）｜最长连讲 {speech_metrics['longest_monologue_sec']}秒｜候答留白 {speech_metrics['wait_time_count']}次\n"
                if time_distribution.get("acoustics_grounded")
                else "声学遥测：本节无实时声学采样，请完全依据下方真实逐字稿判断讲授/互动结构。\n"
            )
            + f"\n真实课堂完整转写：\n{transcript_excerpt}"
        )

        def _call_json_with_retry(sys_p: str, usr_p: str, max_tok: int, temp: float, timeout_s: float) -> tuple[dict[str, Any], str]:
            last_model = ""
            for attempt in range(2):
                try:
                    raw_txt, mdl = _call_chat_llm(llm_cfg, sys_p, usr_p, max_tok, temp, timeout_s, fallback_llm_cfg)
                    last_model = mdl or last_model
                    obj = _extract_json_object(raw_txt)
                    if obj:
                        return obj, last_model
                except Exception as exc:
                    log.warning("Classroom JSON pass attempt %d failed rec=%s: %s", attempt + 1, rec_id[:8], str(exc)[:140])
            return {}, last_model

        def _run_standards_pass() -> list[dict[str, Any]]:
            if not normalized_stds:
                return []
            has_hierarchical = False
            std_lines = [
                "以下是本校/集团启用的课堂教学评价标准，请严格逐个标准、逐个一级维度及全部二级细项对照真实课堂逐字稿与声学数据客观打分，并引用真实课堂原话或具体环节作为依据："
            ]
            for st in normalized_stds:
                std_lines.append(f"\n【标准 ID={st['skill_id']}｜名称={st['standard_name']}｜机构={st['school_or_group'] or '本校'}】")
                if st["dimensions"]:
                    for idx_d, d in enumerate(st["dimensions"], 1):
                        w_val = _safe_int(d.get("weight"), 0, 0, 100)
                        w_txt = f"（权重/分值 {w_val}）" if w_val > 0 else ""
                        subs = [s for s in (d.get("sub_indicators") or []) if isinstance(s, dict) and str(s.get("name") or "").strip()][:8]
                        if subs:
                            has_hierarchical = True
                            std_lines.append(f"  {idx_d}. {d.get('name', '')}{w_txt}：{d.get('criteria', '')}")
                            for s_item in subs:
                                scode = str(s_item.get("code") or "").strip()
                                sname = str(s_item.get("name") or "").strip()
                                sw = _safe_int(s_item.get("weight"), 0, 0, 100)
                                sw_txt = f"（分值/权重 {sw}）" if sw > 0 else ""
                                kobs = str(s_item.get("key_observation") or "").strip()
                                prefix = f"{scode} " if scode else ""
                                std_lines.append(f"     - 二级细项 {prefix}{sname}{sw_txt}" + (f"｜观测点：{kobs}" if kobs else ""))
                                lvs = [lv for lv in (s_item.get("levels") or []) if isinstance(lv, dict) and str(lv.get("label") or "").strip()][:5]
                                if lvs:
                                    lv_txt = "；".join(f"[{lv.get('label', '')}] {str(lv.get('description') or '')[:90]}" for lv in lvs)
                                    std_lines.append(f"       等级标尺：{lv_txt}")
                        else:
                            inds = "；".join(str(x) for x in (d.get("indicators") or [])[:5])
                            std_lines.append(
                                f"  {idx_d}. {d.get('name', '')}{w_txt}：{d.get('criteria', '')}"
                                + (f"｜观测点：{inds}" if inds else "")
                            )
                elif st["content"]:
                    std_lines.append(f"  标准正文：{st['content'][:1600]}")

            if has_hierarchical:
                std_sys = (
                    "你是资深学校教研督导与听评课专家。请严格对照本校课堂评价标准的每一个一级维度及其下每一条二级细项指标，基于真实课堂逐字稿与声学时间比例进行客观、诚实的逐项达标评估。\n"
                    "证据红线：evidence 必须引用本节真实课堂原话、具体教学环节或实测师生时长占比（若某细项在课堂中未体现，如实打低分并写明「本节未见明显体现」），严禁编造！\n"
                    "只输出合法 JSON（严禁 Markdown 代码块、严禁中文字符串内部用英文双引号 \"）：\n"
                    '{"standard_evaluations":[{"skill_id":"标准ID","standard_name":"标准名称","overall_score":82,"overall_verdict":"良好达标","summary":"2句概括整体达成亮点与核心缺口（不超过110字）","dimensions":[{"name":"一级维度名（与标准逐字一致）","weight":0,"score":82,"level":"对应表现等级（如有效发生）","status":"达标","evidence":"该一级维度整体课堂依据（不超过65字）","suggestion":"该维度核心改进动作（不超过65字）","sub_scores":[{"code":"1.1","name":"二级细项名（与标准逐字一致）","weight":0,"score":84,"level":"严格匹配该细项等级标尺中的等级名","status":"达标","evidence":"真实课堂原话或实测依据（不超过55字）","suggestion":"具体可落地改进建议（不超过50字）"}]}]}]}\n'
                    "硬性要求：\n"
                    "1. 每个标准的 dimensions 必须完整覆盖全部一级维度；凡含二级细项的维度，sub_scores 必须 100% 覆盖全部二级细项（如 1.1~4.3），绝不遗漏任何一条！\n"
                    "2. score 为 0-100 整数（完全未体现可打 0-40）；level 严格从该细项提供的等级标尺名称中选取（若该细项未提供等级标尺则留空字符串）。\n"
                    "3. status 严格对应：>=80填达标、60-79填部分达标、<60填待加强。\n"
                    "4. 涉及师生时间比例（如讲授占比、学生主动学习占比、连续讲授时长）的细项，必须优先以输入中给出的实测声学时长比例和最长连讲秒数作为评分依据。"
                )
            else:
                std_sys = (
                    "你是资深学校教研督导与听评课专家。请严格对照本校课堂评价标准的每一个维度，基于真实课堂逐字稿进行客观、诚实的逐项达标评估。\n"
                    "证据红线：evidence 必须引用本节真实课堂原话或具体教学环节（若某维度在课堂中未体现，如实打低分并写明「本节未见明显体现」），严禁编造！\n"
                    "只输出合法 JSON（严禁 Markdown 代码块、严禁中文字符串内部用英文双引号 \"）：\n"
                    '{"standard_evaluations":[{"skill_id":"标准ID","standard_name":"标准名称","overall_score":82,"overall_verdict":"良好达标","summary":"2句概括整体达成亮点与核心缺口（不超过110字）","dimensions":[{"name":"维度名（与标准逐字一致）","weight":20,"score":85,"status":"达标","evidence":"真实课堂原话或具体环节依据（不超过75字）","suggestion":"下节课可直接落地的改进动作（不超过75字）"}]}]}\n'
                    "硬性要求：每个标准的 dimensions 必须覆盖全部维度，不得遗漏；score 为 0-100 整数（完全未体现可打 0-40）；status 严格对应：>=80填达标、60-79填部分达标、<60填待加强。"
                )
            std_usr = "\n".join(std_lines) + "\n\n" + analysis_user
            max_tok_std = 4400 if has_hierarchical else 2600
            timeout_std = 110.0 if has_hierarchical else 90.0
            obj, _ = _call_json_with_retry(std_sys, std_usr, max_tok_std, 0.16, timeout_std)
            return obj.get("standard_evaluations") if isinstance(obj.get("standard_evaluations"), list) else []

        with ThreadPoolExecutor(max_workers=4) as pool:
            fut_core = pool.submit(_call_json_with_retry, core_sys, analysis_user, 2800, 0.22, 95.0)
            fut_deep = pool.submit(_call_json_with_retry, deep_sys, analysis_user, 2800, 0.2, 95.0)
            fut_stds = pool.submit(_run_standards_pass)
            fut_polish = pool.submit(_polish_transcript_chunks, llm_cfg, transcript, subject, lesson_title, fallback_llm_cfg)
            parsed, analysis_model = fut_core.result()
            parsed_deep, deep_model = fut_deep.result()
            raw_se_list = fut_stds.result()
            polished_transcript = fut_polish.result()

        if not parsed:
            raise RuntimeError("云端大模型未能生成结构化课堂分析（JSON 解析失败），请点击重试")
        if not analysis_model and deep_model:
            analysis_model = deep_model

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
                "time_sec": _safe_int(ch.get("time_sec"), 0, 0, duration_sec),
                "time_label": str(ch.get("time_label") or "00:00").strip()[:10],
                "title": str(ch.get("title") or "").strip()[:28],
                "summary": str(ch.get("summary") or "").strip()[:100],
            }
            for ch in (parsed.get("chapters") or [])
            if isinstance(ch, dict) and str(ch.get("title") or "").strip()
        ][:10]

        def _norm_segments(raw_segs: Any) -> list[dict[str, float]]:
            pairs: list[tuple[float, float]] = []
            if not isinstance(raw_segs, list):
                return []
            for sg in raw_segs[:24]:
                if not isinstance(sg, dict):
                    continue
                s_m = _safe_float(sg.get("start_min"), 0.0, 0.0, total_min_float)
                e_m = _safe_float(sg.get("end_min"), s_m, s_m, total_min_float)
                if e_m > s_m:
                    pairs.append((round(s_m, 2), round(e_m, 2)))
            if not pairs:
                return []
            # Sort & merge overlapping segments so durations never exceed 100%
            pairs.sort(key=lambda x: x[0])
            merged_p: list[list[float]] = [[pairs[0][0], pairs[0][1]]]
            for s_m, e_m in pairs[1:]:
                if s_m <= merged_p[-1][1]:
                    merged_p[-1][1] = max(merged_p[-1][1], e_m)
                else:
                    merged_p.append([s_m, e_m])
            return [{"start_min": round(a, 1), "end_min": round(b, 1)} for a, b in merged_p]

        def _normalize_lanes(raw_list: Any, limit: int, scale_to_100: bool) -> list[dict[str, Any]]:
            lanes: list[dict[str, Any]] = []
            if not isinstance(raw_list, list):
                return lanes
            for row_l in raw_list[:limit]:
                if not isinstance(row_l, dict):
                    continue
                lbl = str(row_l.get("label") or "").strip()[:16]
                if not lbl:
                    continue
                segs = _norm_segments(row_l.get("segments"))
                seg_sec = int(round(sum((sg["end_min"] - sg["start_min"]) * 60.0 for sg in segs)))
                raw_sec = _safe_int(row_l.get("sec"), 0, 0, duration_sec)
                # Prefer segment-grounded duration when segments are present
                sec_val = min(duration_sec, seg_sec if seg_sec > 0 else raw_sec)
                lanes.append({"label": lbl, "sec": sec_val, "pct": 0.0, "segments": segs})
            total_sec_sum = sum(x["sec"] for x in lanes)
            if scale_to_100 and total_sec_sum > duration_sec and total_sec_sum > 0:
                ratio = duration_sec / float(total_sec_sum)
                for x in lanes:
                    x["sec"] = int(round(x["sec"] * ratio))
            denom = float(max(duration_sec, sum(x["sec"] for x in lanes) if scale_to_100 else duration_sec, 1))
            for x in lanes:
                x["pct"] = round(min(100.0, x["sec"] * 100.0 / denom), 1)
            return lanes

        behavior_timeline = _normalize_lanes(parsed.get("behavior_timeline"), 8, scale_to_100=True)
        pta_model = _normalize_lanes(parsed.get("pta_model"), 10, scale_to_100=False)

        # Deterministic Learning Pyramid 7-tier retention calculation (strictly sums to 100.0%!)
        pyramid_rates = [
            ("听讲", 5, "passive"),
            ("阅读", 10, "passive"),
            ("视听", 20, "passive"),
            ("演示", 30, "passive"),
            ("讨论", 50, "active"),
            ("实践", 75, "active"),
            ("教给他人", 90, "active"),
        ]
        synonym_to_tier = {
            "听讲": "听讲", "讲授": "听讲", "讲解": "听讲", "教师讲授": "听讲",
            "阅读": "阅读", "自读": "阅读", "阅读材料": "阅读",
            "视听": "视听", "看视频": "视听", "多媒体": "视听",
            "演示": "演示", "示范": "演示", "实验演示": "演示",
            "讨论": "讨论", "小组讨论": "讨论", "合作讨论": "讨论", "师生讨论": "讨论", "交流": "讨论",
            "实践": "实践", "练习": "实践", "动手": "实践", "探究": "实践", "做题": "实践",
            "教给他人": "教给他人", "教授他人": "教给他人", "展示讲解": "教给他人", "生生互讲": "教给他人", "小老师": "教给他人",
        }
        raw_lp = parsed.get("learning_pyramid") if isinstance(parsed.get("learning_pyramid"), dict) else {}
        lp_map: dict[str, float] = {lbl: 0.0 for lbl, _, _ in pyramid_rates}
        for t_item in (raw_lp.get("tiers") or []):
            if isinstance(t_item, dict):
                k_lbl = str(t_item.get("label") or "").strip()
                mapped = synonym_to_tier.get(k_lbl)
                if not mapped:
                    for syn_k, target_k in synonym_to_tier.items():
                        if syn_k in k_lbl:
                            mapped = target_k
                            break
                if mapped:
                    lp_map[mapped] += _safe_float(t_item.get("pct"), 0.0, 0.0, 100.0)
        lp_sum = sum(lp_map.values())
        if lp_sum <= 0:
            t_pct = _safe_float(time_distribution.get("teacher_pct"), 60.0, 0.0, 100.0)
            i_pct = _safe_float(time_distribution.get("interaction_pct"), 25.0, 0.0, 100.0)
            s_pct = max(0.0, 100.0 - t_pct - i_pct)
            lp_map = {"听讲": t_pct, "阅读": 0.0, "视听": 0.0, "演示": 0.0, "讨论": round(i_pct * 0.5, 1), "实践": round(i_pct * 0.5 + s_pct, 1), "教给他人": 0.0}
            lp_sum = sum(lp_map.values()) or 100.0
        raw_pcts = [round(lp_map[lbl] * 100.0 / lp_sum, 1) for lbl, _, _ in pyramid_rates]
        # Exact largest-tier rounding reconciliation so sum(tiers.pct) == 100.0 exactly!
        diff_pct = round(100.0 - sum(raw_pcts), 1)
        if abs(diff_pct) > 0:
            max_i = max(range(len(raw_pcts)), key=lambda i: raw_pcts[i])
            raw_pcts[max_i] = round(max(0.0, raw_pcts[max_i] + diff_pct), 1)
        lp_tiers = []
        passive_pct = 0.0
        est_retention = 0.0
        for (lbl, rate, mode_k), norm_pct in zip(pyramid_rates, raw_pcts):
            lp_tiers.append({"label": lbl, "pct": norm_pct, "retention_rate": rate, "kind": mode_k})
            if mode_k == "passive":
                passive_pct += norm_pct
            est_retention += (norm_pct / 100.0) * rate
        passive_pct = round(min(100.0, passive_pct), 1)
        active_pct = round(max(0.0, 100.0 - passive_pct), 1)
        learning_pyramid = {
            "comment": str(raw_lp.get("comment") or "").strip()[:180],
            "tiers": lp_tiers,
            "passive_pct": passive_pct,
            "active_pct": active_pct,
            "estimated_retention_pct": round(est_retention, 1),
        }

        raw_ca = parsed.get("curriculum_alignment") if isinstance(parsed.get("curriculum_alignment"), dict) else {}
        curriculum_alignment = {
            "summary": str(raw_ca.get("summary") or "").strip()[:260],
            "core_competencies": [str(x).strip()[:28] for x in (raw_ca.get("core_competencies") or []) if str(x).strip()][:6],
            "suggestions": [str(x).strip()[:160] for x in (raw_ca.get("suggestions") or []) if str(x).strip()][:4],
        }

        raw_pr = parsed.get("process_reconstruction") if isinstance(parsed.get("process_reconstruction"), dict) else {}
        lvl_score_map = {"初阶": 1, "进阶": 2, "高阶": 3}
        pre_lvl = str(raw_pr.get("pre_in_level") or "初阶").strip()
        post_lvl = str(raw_pr.get("in_post_level") or "进阶").strip()
        if pre_lvl not in lvl_score_map:
            pre_lvl = "初阶"
        if post_lvl not in lvl_score_map:
            post_lvl = "进阶"
        process_reconstruction = {
            "pre_in_level": pre_lvl,
            "in_post_level": post_lvl,
            "pre_in_score": lvl_score_map[pre_lvl],
            "in_post_score": lvl_score_map[post_lvl],
            "comment": str(raw_pr.get("comment") or "").strip()[:220],
            "suggestion": str(raw_pr.get("suggestion") or "").strip()[:140],
        }

        # Normalize Pass 2 Deep Questioning + Flanders + S-T/Rt-Ch (NO fabricated fallback if Pass 2 empty!)
        raw_qa = parsed_deep.get("question_analysis") if isinstance(parsed_deep.get("question_analysis"), dict) else {}
        bloom_raw = raw_qa.get("bloom_counts") if isinstance(raw_qa.get("bloom_counts"), dict) else {}
        four_raw = raw_qa.get("four_mat_counts") if isinstance(raw_qa.get("four_mat_counts"), dict) else {}
        ire_raw = raw_qa.get("ire_counts") if isinstance(raw_qa.get("ire_counts"), dict) else {}
        fb_raw = raw_qa.get("feedback_counts") if isinstance(raw_qa.get("feedback_counts"), dict) else {}

        key_questions = []
        for q in (raw_qa.get("key_questions") or [])[:12]:
            if not isinstance(q, dict) or not str(q.get("quote") or "").strip():
                continue
            tl = str(q.get("time_label") or "").strip()[:10]
            q_min = _safe_float(q.get("minute"), -1.0, -1.0, total_min_float)
            if q_min < 0 and ":" in tl:
                try:
                    mm_p, ss_p = tl.split(":", 1)
                    q_min = round(min(total_min_float, max(0.0, int(mm_p) + int(ss_p) / 60.0)), 1)
                except Exception:
                    q_min = 0.0
            q_min = round(max(0.0, min(total_min_float, q_min if q_min >= 0 else 0.0)), 1)
            q_score = _safe_int(q.get("score"), 72, 0, 100)
            key_questions.append({
                "time_label": tl or f"{int(q_min):02d}:00",
                "minute": q_min,
                "score": q_score,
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
                pm = round(_safe_float(pt.get("minute"), 0.0, 0.0, total_min_float), 1)
                ps = _safe_int(pt.get("score"), 70, 0, 100)
                scatter_points.append({"minute": pm, "score": ps})
        if not scatter_points and key_questions:
            scatter_points = [{"minute": q["minute"], "score": q["score"]} for q in key_questions]
        scatter_points.sort(key=lambda x: x["minute"])

        bloom_counts = {
            "remember": _safe_int(bloom_raw.get("remember"), 0, 0),
            "understand": _safe_int(bloom_raw.get("understand"), 0, 0),
            "apply": _safe_int(bloom_raw.get("apply"), 0, 0),
            "analyze": _safe_int(bloom_raw.get("analyze"), 0, 0),
            "evaluate": _safe_int(bloom_raw.get("evaluate"), 0, 0),
            "create": _safe_int(bloom_raw.get("create"), 0, 0),
        }
        four_mat_counts = {
            "what": _safe_int(four_raw.get("what"), 0, 0),
            "why": _safe_int(four_raw.get("why"), 0, 0),
            "how": _safe_int(four_raw.get("how"), 0, 0),
            "what_if": _safe_int(four_raw.get("what_if"), 0, 0),
        }
        ire_counts = {
            "normal": _safe_int(ire_raw.get("normal"), 0, 0),
            "follow_up": _safe_int(ire_raw.get("follow_up"), 0, 0),
            "think_then_answer": _safe_int(ire_raw.get("think_then_answer"), 0, 0),
            "no_response": _safe_int(ire_raw.get("no_response"), 0, 0),
        }
        feedback_counts = {
            "simple_praise": _safe_int(fb_raw.get("simple_praise"), 0, 0),
            "specific_praise": _safe_int(fb_raw.get("specific_praise"), 0, 0),
            "encourage": _safe_int(fb_raw.get("encourage"), 0, 0),
            "negative": _safe_int(fb_raw.get("negative"), 0, 0),
            "repeat": _safe_int(fb_raw.get("repeat"), 0, 0),
        }
        total_q = max(sum(bloom_counts.values()), sum(four_mat_counts.values()), len(key_questions))
        eval_cnt = max(_safe_int(raw_qa.get("eval_count"), 0, 0), sum(feedback_counts.values()))
        scatter_avg = round(sum(p["score"] for p in scatter_points) / len(scatter_points)) if scatter_points else 0
        avg_eff = (
            _safe_int(raw_qa.get("avg_effectiveness"), scatter_avg, 0, 100)
            if total_q > 0
            else 0
        )
        question_analysis = {
            "summary": str(raw_qa.get("summary") or "").strip()[:240],
            "total_questions": total_q,
            "eval_count": eval_cnt,
            "avg_effectiveness": avg_eff,
            "scatter_points": scatter_points,
            "ire_counts": ire_counts,
            "bloom_counts": bloom_counts,
            "four_mat_counts": four_mat_counts,
            "feedback_counts": feedback_counts,
            "key_questions": key_questions,
        }

        # Flanders 5-Dimension Interaction Model (ONLY emit when Pass 2 returned real analysis!)
        raw_fl = parsed_deep.get("flanders") if isinstance(parsed_deep.get("flanders"), dict) else None
        flanders = None
        if raw_fl and any(raw_fl.get(k) is not None for k in ("id_ratio", "pssr", "ccr", "pir", "tqr")):
            flanders = {
                "id_ratio": round(_safe_float(raw_fl.get("id_ratio"), 0.0, 0.0, 6.0), 2),
                "pssr": round(_safe_float(raw_fl.get("pssr"), 0.0, 0.0, 1.0), 2),
                "ccr": round(_safe_float(raw_fl.get("ccr"), 0.0, 0.0, 1.0), 2),
                "pir": round(_safe_float(raw_fl.get("pir"), 0.0, 0.0, 1.0), 2),
                "tqr": round(_safe_float(raw_fl.get("tqr"), 0.0, 0.0, 1.0), 2),
                "summary": str(raw_fl.get("summary") or "").strip()[:240],
            }

        # S-T / Rt-Ch Teaching Mode Analysis (mathematically clamped STRICTLY inside triangle Ch <= min(2*Rt, 2*(1-Rt))!)
        raw_st = parsed_deep.get("st_rt_ch") if isinstance(parsed_deep.get("st_rt_ch"), dict) else None
        st_rt_ch = None
        if raw_st and raw_st.get("rt") is not None:
            rt_val = round(_safe_float(raw_st.get("rt"), 0.5, 0.0, 1.0), 2)
            max_valid_ch = min(1.0, 2.0 * rt_val, 2.0 * (1.0 - rt_val))
            ch_val = round(_safe_float(raw_st.get("ch"), min(0.25, max_valid_ch), 0.0, max_valid_ch), 2)
            if rt_val <= 0.30:
                st_mode_label = "练习型"
            elif rt_val >= 0.70:
                st_mode_label = "讲授型"
            elif ch_val >= 0.40:
                st_mode_label = "对话型"
            else:
                st_mode_label = "混合型"
            # Build strictly monotonic S-T trajectory consistent with rt_val & total_min_float
            st_points: list[dict[str, float]] = []
            prev_t, prev_s = 0.0, 0.0
            for sp in (raw_st.get("st_points") or [])[:16]:
                if isinstance(sp, dict):
                    t_cur = max(prev_t, _safe_float(sp.get("t"), prev_t, 0.0, total_min_float))
                    s_cur = max(prev_s, _safe_float(sp.get("s"), prev_s, 0.0, total_min_float))
                    st_points.append({"t": round(t_cur, 1), "s": round(s_cur, 1)})
                    prev_t, prev_s = t_cur, s_cur
            if len(st_points) < 2 or (st_points[-1]["t"] + st_points[-1]["s"]) <= 0:
                t_end = round(total_min_float * rt_val, 1)
                s_end = round(total_min_float * (1.0 - rt_val), 1)
                st_points = [
                    {"t": 0.0, "s": 0.0},
                    {"t": round(t_end * 0.35, 1), "s": round(s_end * 0.28, 1)},
                    {"t": round(t_end * 0.7, 1), "s": round(s_end * 0.65, 1)},
                    {"t": t_end, "s": s_end},
                ]
            st_rt_ch = {
                "rt": rt_val,
                "ch": ch_val,
                "mode_label": st_mode_label,
                "comment": str(raw_st.get("comment") or "").strip()[:220],
                "st_points": st_points,
            }

        # Normalize Dedicated Pass 3 School Standard Evaluations (100% dimension coverage + strict anti-misattribution + deterministic score!)
        standard_evaluations: list[dict[str, Any]] = []
        valid_raw_se: list[tuple[int, dict[str, Any]]] = [
            (i, x) for i, x in enumerate(raw_se_list) if isinstance(x, dict)
        ]

        def _norm_std_key(s: Any) -> str:
            return re.sub(r"\s+", "", str(s or "").strip()).lower()

        # Pass A: Exact skill_id or normalized standard_name match first (prevents StdB ever getting misattributed to StdA!)
        matched_raw_by_std: dict[int, tuple[int, dict[str, Any]]] = {}
        used_raw_indices: set[int] = set()
        for idx_s, ref_std in enumerate(normalized_stds):
            rid = str(ref_std.get("skill_id") or "").strip()
            rname_norm = _norm_std_key(ref_std.get("standard_name"))
            found: tuple[int, dict[str, Any]] | None = None
            for r_i, r_obj in valid_raw_se:
                if r_i in used_raw_indices:
                    continue
                if rid and str(r_obj.get("skill_id") or "").strip() == rid:
                    found = (r_i, r_obj)
                    break
            if not found and rname_norm:
                for r_i, r_obj in valid_raw_se:
                    if r_i in used_raw_indices:
                        continue
                    if _norm_std_key(r_obj.get("standard_name")) == rname_norm:
                        found = (r_i, r_obj)
                        break
            if found:
                matched_raw_by_std[idx_s] = found
                used_raw_indices.add(found[0])

        # Pass B: Safe positional fallback ONLY when raw entry is unclaimed by any other standard
        if len(normalized_stds) == 1 and len(valid_raw_se) == 1 and 0 not in matched_raw_by_std:
            matched_raw_by_std[0] = valid_raw_se[0]
            used_raw_indices.add(valid_raw_se[0][0])
        else:
            for idx_s, ref_std in enumerate(normalized_stds):
                if idx_s in matched_raw_by_std:
                    continue
                if idx_s < len(raw_se_list) and idx_s not in used_raw_indices and isinstance(raw_se_list[idx_s], dict):
                    matched_raw_by_std[idx_s] = (idx_s, raw_se_list[idx_s])
                    used_raw_indices.add(idx_s)

        for idx_s, ref_std in enumerate(normalized_stds):
            pair = matched_raw_by_std.get(idx_s)
            if not pair:
                continue
            se = pair[1]
            llm_dims = [dm for dm in (se.get("dimensions") or []) if isinstance(dm, dict) and str(dm.get("name") or "").strip()]
            llm_by_name = {str(dm.get("name") or "").strip(): dm for dm in llm_dims}
            dims_out: list[dict[str, Any]] = []

            ref_dims = ref_std.get("dimensions") or []
            ref_has_explicit_weights = bool(ref_dims) and any(_safe_int(rd.get("weight"), 0, 0, 100) > 0 for rd in ref_dims[:12])

            def _infer_level_label(score_val: int, raw_label: Any, ref_levels: Any, *, allow_fallback: bool = True) -> str:
                lbl_s = str(raw_label or "").strip().lstrip("□☐☑✓•·- ")[:24]
                lv_list = [
                    str(lv.get("label") or "").strip().lstrip("□☐☑✓•·- ")[:24]
                    for lv in (ref_levels or [])
                    if isinstance(lv, dict) and str(lv.get("label") or "").strip()
                ]
                if lv_list:
                    if lbl_s:
                        for lv_name in lv_list:
                            if lbl_s == lv_name or lv_name in lbl_s or lbl_s in lv_name:
                                return lv_name
                    if not allow_fallback:
                        return ""
                    # Detect high->low ordering (e.g. 优秀/良好/合格 or A/B/C or 普遍深入/有效发生/初步尝试)
                    first_l, last_l = lv_list[0], lv_list[-1]
                    is_high_to_low = bool(
                        len(lv_list) >= 2
                        and (
                            re.search(r"优秀|卓越|突出|普遍|深入|高阶|一级|特优|^A(\b|级|等|$)", first_l)
                            or re.search(r"不合格|待改进|待加强|较差|初步|未达|低阶|^C(\b|级|等|$)|^D(\b|级|等|$)", last_l)
                        )
                    )
                    ordered_low_to_high = list(reversed(lv_list)) if is_high_to_low else lv_list
                    if len(ordered_low_to_high) >= 3:
                        if score_val >= 82:
                            return ordered_low_to_high[-1]
                        if score_val >= 60:
                            return ordered_low_to_high[len(ordered_low_to_high) // 2]
                        return ordered_low_to_high[0]
                    if len(ordered_low_to_high) == 2:
                        return ordered_low_to_high[-1] if score_val >= 72 else ordered_low_to_high[0]
                    return ordered_low_to_high[0]
                return lbl_s

            if ref_dims:
                for rd in ref_dims[:12]:
                    rname = str(rd.get("name") or "").strip()[:72]
                    rweight = _safe_int(rd.get("weight"), 0, 0, 100)
                    matched_dm = llm_by_name.get(rname)
                    if not matched_dm:
                        rn_key = _norm_std_key(rname)
                        for k_name, cand_dm in llm_by_name.items():
                            kn_key = _norm_std_key(k_name)
                            if rn_key and kn_key and (rn_key in kn_key or kn_key in rn_key):
                                matched_dm = cand_dm
                                break

                    ref_subs = [
                        rs for rs in (rd.get("sub_indicators") or [])
                        if isinstance(rs, dict) and str(rs.get("name") or "").strip()
                    ][:8]
                    sub_scores_out: list[dict[str, Any]] = []
                    if ref_subs:
                        raw_subs_list = [
                            ss for ss in ((matched_dm or {}).get("sub_scores") or [])
                            if isinstance(ss, dict) and (str(ss.get("name") or "").strip() or str(ss.get("code") or "").strip())
                        ]
                        used_sub_i: set[int] = set()
                        ref_sub_has_weights = any(_safe_int(rs.get("weight"), 0, 0, 100) > 0 for rs in ref_subs)
                        for rs in ref_subs:
                            rs_code = str(rs.get("code") or "").strip()[:16]
                            rs_name = str(rs.get("name") or "").strip()[:72]
                            rs_weight = _safe_int(rs.get("weight"), 0, 0, 100)
                            rs_levels = rs.get("levels") or []
                            matched_sub: dict[str, Any] | None = None
                            matched_sub_idx: int | None = None
                            rs_code_norm = _norm_std_key(rs_code)
                            rs_name_norm = _norm_std_key(rs_name)
                            # 1) Exact code match
                            if rs_code_norm:
                                for si, cand_s in enumerate(raw_subs_list):
                                    if si in used_sub_i:
                                        continue
                                    if _norm_std_key(cand_s.get("code")) == rs_code_norm:
                                        matched_sub, matched_sub_idx = cand_s, si
                                        break
                            # 2) Exact or substring name match
                            if matched_sub is None and rs_name_norm:
                                for si, cand_s in enumerate(raw_subs_list):
                                    if si in used_sub_i:
                                        continue
                                    cn = _norm_std_key(cand_s.get("name"))
                                    if cn and (cn == rs_name_norm or rs_name_norm in cn or cn in rs_name_norm):
                                        matched_sub, matched_sub_idx = cand_s, si
                                        break
                            if matched_sub_idx is not None:
                                used_sub_i.add(matched_sub_idx)
                            if matched_sub:
                                s_sc = _safe_int(matched_sub.get("score"), 0, 0, 100)
                                s_st = "达标" if s_sc >= 80 else ("部分达标" if s_sc >= 60 else "待加强")
                                s_lv = _infer_level_label(s_sc, matched_sub.get("level"), rs_levels)
                                sub_item: dict[str, Any] = {
                                    "name": rs_name,
                                    "weight": rs_weight if ref_sub_has_weights else 0,
                                    "score": s_sc,
                                    "status": s_st,
                                    "evidence": str(matched_sub.get("evidence") or "本节转写中未见充分佐证").strip()[:140],
                                    "suggestion": str(matched_sub.get("suggestion") or "").strip()[:140],
                                }
                                if rs_code:
                                    sub_item["code"] = rs_code
                                if s_lv:
                                    sub_item["level"] = s_lv
                                sub_scores_out.append(sub_item)
                            else:
                                s_lv = _infer_level_label(0, "", rs_levels, allow_fallback=False)
                                sub_item = {
                                    "name": rs_name,
                                    "weight": rs_weight if ref_sub_has_weights else 0,
                                    "score": 0,
                                    "status": "待加强",
                                    "evidence": "本节课堂转写中未明显体现该二级细项",
                                    "suggestion": f"下节课可对照「{rs_code + ' ' if rs_code else ''}{rs_name}」补充对应环节",
                                }
                                if rs_code:
                                    sub_item["code"] = rs_code
                                if s_lv:
                                    sub_item["level"] = s_lv
                                sub_scores_out.append(sub_item)

                    if sub_scores_out:
                        # Deterministic parent dimension score aligned strictly with its sub-scores!
                        if all(ss["weight"] > 0 for ss in sub_scores_out):
                            sub_w_sum = sum(ss["weight"] for ss in sub_scores_out)
                            d_score = int(round(sum(ss["score"] * ss["weight"] for ss in sub_scores_out) / float(sub_w_sum)))
                        else:
                            d_score = int(round(sum(ss["score"] for ss in sub_scores_out) / float(len(sub_scores_out))))
                        d_score = max(0, min(100, d_score))
                        d_status = "达标" if d_score >= 80 else ("部分达标" if d_score >= 60 else "待加强")
                        first_ref_levels = ref_subs[0].get("levels") if ref_subs else None
                        d_level = _infer_level_label(d_score, (matched_dm or {}).get("level"), first_ref_levels)
                        dim_entry: dict[str, Any] = {
                            "name": rname,
                            "weight": rweight if ref_has_explicit_weights else 0,
                            "score": d_score,
                            "status": d_status,
                            "evidence": str((matched_dm or {}).get("evidence") or sub_scores_out[0]["evidence"]).strip()[:150],
                            "suggestion": str((matched_dm or {}).get("suggestion") or next((ss["suggestion"] for ss in sub_scores_out if ss["suggestion"]), "")).strip()[:150],
                            "sub_scores": sub_scores_out,
                        }
                        if d_level:
                            dim_entry["level"] = d_level
                        dims_out.append(dim_entry)
                    elif matched_dm:
                        d_score = _safe_int(matched_dm.get("score"), 0, 0, 100)
                        d_status = "达标" if d_score >= 80 else ("部分达标" if d_score >= 60 else "待加强")
                        d_level = str(matched_dm.get("level") or "").strip()[:24]
                        dim_entry = {
                            "name": rname,
                            # Never allow LLM to hallucinate spurious weight on an unweighted rubric!
                            "weight": rweight if ref_has_explicit_weights else 0,
                            "score": d_score,
                            "status": d_status,
                            "evidence": str(matched_dm.get("evidence") or "本节转写中未见充分佐证").strip()[:150],
                            "suggestion": str(matched_dm.get("suggestion") or "").strip()[:150],
                        }
                        if d_level:
                            dim_entry["level"] = d_level
                        dims_out.append(dim_entry)
                    else:
                        dims_out.append({
                            "name": rname,
                            "weight": rweight if ref_has_explicit_weights else 0,
                            "score": 0,
                            "status": "待加强",
                            "evidence": "本节课堂转写中未明显体现该维度",
                            "suggestion": f"下节课可对照「{rname}」补充对应环节设计",
                        })
            else:
                for dm in llm_dims[:12]:
                    d_score = _safe_int(dm.get("score"), 0, 0, 100)
                    d_status = "达标" if d_score >= 80 else ("部分达标" if d_score >= 60 else "待加强")
                    dims_out.append({
                        "name": str(dm.get("name") or "").strip()[:72],
                        "weight": _safe_int(dm.get("weight"), 0, 0, 100),
                        "score": d_score,
                        "status": d_status,
                        "evidence": str(dm.get("evidence") or "").strip()[:150],
                        "suggestion": str(dm.get("suggestion") or "").strip()[:150],
                    })

            if not dims_out:
                continue
            # Use weighted average ONLY when EVERY dimension has a positive weight (never silently zero out unweighted dimensions!)
            if all(d["weight"] > 0 for d in dims_out):
                weight_sum = sum(d["weight"] for d in dims_out)
                overall_sc = int(round(sum(d["score"] * d["weight"] for d in dims_out) / float(weight_sum)))
            else:
                overall_sc = int(round(sum(d["score"] for d in dims_out) / float(len(dims_out))))
            overall_sc = max(0, min(100, overall_sc))
            verdict = "优秀达标" if overall_sc >= 88 else ("良好达标" if overall_sc >= 75 else ("基本达标" if overall_sc >= 60 else "待重点优化"))
            standard_evaluations.append({
                "skill_id": ref_std["skill_id"],
                "standard_name": ref_std["standard_name"],
                "school_or_group": ref_std["school_or_group"],
                "overall_score": overall_sc,
                "overall_verdict": verdict,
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

        # Always compose structured review_markdown containing ALL passes (never clobbered by Pass 1!)
        md_sections = [f"## 课程总览\n\n{narrative_summary}"]
        if standard_evaluations:
            for se in standard_evaluations:
                dim_lines_md: list[str] = []
                for d in se["dimensions"]:
                    lv_tag = f" · {d['level']}" if d.get("level") else ""
                    dim_lines_md.append(
                        f"- **{d['name']}**（{d['score']}分{lv_tag} · {d['status']}）：{d['evidence']}"
                        + (f" 建议：{d['suggestion']}" if d["suggestion"] else "")
                    )
                    for ss in (d.get("sub_scores") or []):
                        sc_p = f"{ss['code']} " if ss.get("code") else ""
                        slv = f" · {ss['level']}" if ss.get("level") else ""
                        dim_lines_md.append(
                            f"  - {sc_p}{ss['name']}（{ss['score']}分{slv} · {ss['status']}）：{ss['evidence']}"
                            + (f" 建议：{ss['suggestion']}" if ss.get("suggestion") else "")
                        )
                dim_md = "\n".join(dim_lines_md)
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
        review_markdown = "\n\n".join(md_sections)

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

        # critical=True ensures we NEVER send a false "已完成" push if persistence fails!
        _patch_classroom_recording(
            cfg,
            ws_id,
            rec_id,
            {
                "lesson_title": final_title,
                "transcript": transcript[:60000],
                "polished_transcript": polished_transcript[:65000],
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
            critical=True,
        )

        elapsed_s = round(time.time() - t0, 1)
        log.info("Classroom background job DONE rec=%s elapsed=%.1fs chars=%d asr=%s stds=%d", rec_id[:8], elapsed_s, len(transcript), asr_model_used, len(standard_evaluations))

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
                        "xelatex_ready": _latex_wf.has_xelatex_support(),
                        "omml_ready": _latex_wf.has_omml_support(),
                        "pdftoppm_ready": _latex_wf.has_pdftoppm_support(),
                        "ai_image_ready": bool(cfg.get("OPENAI_REALTIME_API_KEY")),
                        "capabilities": [
                            "docx",
                            "docx_omml",
                            "pptx",
                            "xlsx",
                            "pdf_latex",
                            "xelatex_pdf",
                            "teaching_doc_workflow",
                            "chart_png",
                            "ai_image_png",
                            "parse_document",
                            "analyze_docx_template",
                            "python_compute",
                            "fetch_webpage",
                            "search_web",
                            "search_questions",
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
                    # Persist original uploaded binary (especially .docx) into workspace Storage
                    # so follow-up turns can perform lossless OOXML in-place editing (`edupi_edit_docx`).
                    if b64 and ws_id and len(raw_doc) <= 12 * 1024 * 1024:
                        try:
                            persisted_key = persist_uploaded_source_file(
                                cfg,
                                ws_id,
                                fname,
                                str(parsed.get("format") or os.path.splitext(fname)[1].lstrip(".")),
                                raw_doc,
                            )
                            if persisted_key:
                                parsed["source_storage_path"] = persisted_key
                        except Exception as persist_exc:
                            log.warning("Persist uploaded source binary failed (%s): %s", fname, persist_exc)
                    parsed["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, parsed)
                    return

                if path == "/edit/docx":
                    edit_res = edit_docx_in_place(cfg, ws_id, body)
                    edit_res["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, edit_res)
                    return

                if path == "/analyze/docx-template":
                    b64 = str(body.get("content_base64") or "").strip()
                    fname = str(body.get("file_name") or "template.docx").strip()
                    if b64:
                        raw_doc = base64.b64decode(b64)
                    elif body.get("storage_path"):
                        spath = str(body["storage_path"]).strip()
                        raw_doc = _download_storage_object(cfg, ws_id, spath)
                        if fname == "template.docx":
                            fname = os.path.basename(spath)
                    elif body.get("material_id"):
                        spath, resolved_name = _lookup_material_storage(cfg, ws_id, str(body["material_id"]).strip())
                        raw_doc = _download_storage_object(cfg, ws_id, spath)
                        fname = resolved_name
                    else:
                        self._send_json(400, {"ok": False, "error": "需提供 content_base64、storage_path 或 material_id"})
                        return
                    analyzed = analyze_docx_template_bytes(raw_doc, fname)
                    if b64 and ws_id and len(raw_doc) <= 12 * 1024 * 1024:
                        try:
                            persisted_key = persist_uploaded_source_file(cfg, ws_id, fname, "docx", raw_doc)
                            if persisted_key:
                                analyzed["source_storage_path"] = persisted_key
                        except Exception as persist_exc:
                            log.warning("Persist template docx failed (%s): %s", fname, persist_exc)
                    analyzed["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, analyzed)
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

                if path == "/search/web":
                    res_search = search_open_web(
                        cfg=cfg,
                        query=str(body.get("query") or ""),
                        mode=str(body.get("mode") or "general"),
                        context_size=str(body.get("context_size") or "medium"),
                        api_key_override=str(body.get("api_key_override") or ""),
                        allow_server_key=bool(body.get("allow_server_key", True)),
                    )
                    res_search["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, res_search)
                    return

                if path == "/search/questions":
                    res_qs = search_open_k12_questions(
                        cfg=cfg,
                        query=str(body.get("query") or ""),
                        grade=str(body.get("grade") or ""),
                        subject=str(body.get("subject") or ""),
                        question_type=str(body.get("question_type") or ""),
                        difficulty=str(body.get("difficulty") or ""),
                        count=int(body.get("count") or 5),
                        enrich_pages=bool(body.get("enrich_pages", True)),
                        api_key_override=str(body.get("api_key_override") or ""),
                        allow_server_key=bool(body.get("allow_server_key", True)),
                    )
                    res_qs["ms"] = int((time.time() - t0) * 1000)
                    self._send_json(200, res_qs)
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

                if path == "/workflow/teaching-doc":
                    # Stream real-time NDJSON events across the 4-Agent Pipeline so mobile shows live handoffs!
                    self.send_response(200)
                    self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    for ev in _latex_wf.run_teaching_doc_workflow_stream(
                        cfg=cfg,
                        body=body,
                        resolve_spec_fn=_resolve_docx_style_spec,
                        build_docx_fn=build_docx_bytes,
                        run_python_fn=run_sandboxed_python,
                        upload_asset_fn=upload_and_record_asset,
                        safe_filename_fn=safe_display_filename,
                    ):
                        line = (json.dumps(ev, ensure_ascii=False) + "\n").encode("utf-8")
                        self.wfile.write(line)
                        self.wfile.flush()
                    return

                if path == "/compile/latex":
                    tex_src = str(body.get("latex_source") or "").strip()
                    mode_arg = str(body.get("mode") or "").strip().lower() or None
                    mono_arg = body.get("mono") if isinstance(body.get("mono"), bool) else None
                    paper_arg = str(body.get("paper") or "").strip().lower() or None
                    llm_cfg_arg = body.get("llm_cfg") if isinstance(body.get("llm_cfg"), dict) else None
                    base_title = str(body.get("title") or "LaTeX 教学文档").strip()
                    comp_res = _latex_wf.compile_latex_studio_variants(
                        tex_src,
                        mode=mode_arg,
                        mono=mono_arg,
                        paper=paper_arg,
                        timeout_sec=48.0,
                        llm_cfg=llm_cfg_arg,
                    )
                    if not comp_res.get("ok"):
                        self._send_json(
                            200,
                            {
                                "ok": False,
                                "error": comp_res.get("error") or "XeLaTeX 编译失败",
                                "failed_variant": comp_res.get("failed_variant"),
                                "doc_class": comp_res.get("doc_class") or "generic",
                                "mode": comp_res.get("mode"),
                                "repaired": bool(comp_res.get("repaired")),
                                "lesson_check": comp_res.get("lesson_check"),
                                "ms": int((time.time() - t0) * 1000),
                            },
                        )
                        return

                    doc_cls = str(comp_res.get("doc_class") or "generic")
                    default_mkind = (
                        "assessment"
                        if doc_cls == "edupi-exam"
                        else ("lesson_note" if doc_cls == "edupi-lessonplan" else "worksheet")
                    )
                    mkind = str(body.get("material_kind") or default_mkind).strip() or default_mkind
                    color_tag = "黑白印刷" if mono_arg is True else ("墨蓝彩版" if mono_arg is False else "模板默认配色")
                    uploaded_files: list[dict[str, Any]] = []
                    for var in comp_res.get("variants") or []:
                        v_label = str(var.get("label") or "").strip()
                        v_title = f"{base_title}（{v_label}）" if v_label else base_title
                        v_fname = safe_display_filename(v_title, "pdf")
                        v_bytes = var["pdf_bytes"]
                        v_pages = int(var.get("page_count") or 1)
                        v_overfull = int(var.get("overfull_count") or 0)
                        v_summary = f"专属 LaTeX（{doc_cls}）· {v_label or '成品'} · {v_pages} 页 · {color_tag}"
                        up = upload_and_record_asset(
                            cfg,
                            workspace_id=ws_id,
                            session_id=session_id,
                            task_id=task_id,
                            title=v_title,
                            file_name=v_fname,
                            ext="pdf",
                            mime_type="application/pdf",
                            file_kind="pdf",
                            material_kind=mkind,
                            content_bytes=v_bytes,
                            summary=v_summary,
                            subject=subject,
                            class_name=class_name,
                        )
                        uploaded_files.append({
                            "key": var.get("key") or "raw",
                            "label": v_label or "成品",
                            "artifact_id": up.get("artifact_id"),
                            "material_id": up.get("material_id"),
                            "title": v_title,
                            "file_name": up.get("file_name") or v_fname,
                            "size_bytes": len(v_bytes),
                            "page_count": v_pages,
                            "overfull_count": v_overfull,
                            "signed_url": up.get("signed_url"),
                            "storage_path": up.get("storage_path"),
                            "markdown_card": up.get("markdown_card") or "",
                        })
                    total_ms = int((time.time() - t0) * 1000)
                    first_f = uploaded_files[0] if uploaded_files else {}
                    log.info(
                        "Compiled LaTeX (%s, mode=%s, %d file(s), repaired=%s, %dms) ws=%s",
                        doc_cls, comp_res.get("mode"), len(uploaded_files), comp_res.get("repaired"), total_ms, ws_id[:8],
                    )
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "doc_class": doc_cls,
                            "mode": comp_res.get("mode"),
                            "mono": mono_arg,
                            "paper": paper_arg,
                            "repaired": bool(comp_res.get("repaired")),
                            "lesson_check": comp_res.get("lesson_check"),
                            "files": uploaded_files,
                            "artifact_id": first_f.get("artifact_id"),
                            "material_id": first_f.get("material_id"),
                            "file_name": first_f.get("file_name"),
                            "signed_url": first_f.get("signed_url"),
                            "storage_path": first_f.get("storage_path"),
                            "markdown_card": "\n\n".join(f["markdown_card"] for f in uploaded_files if f.get("markdown_card")),
                            "ms": total_ms,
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
