#!/srv/edupi-doc-studio/venv/bin/python
"""
EduPi True XeLaTeX Typesetting, Word Native OMML Equations, and 4-Agent Teaching-Doc Workflow Engine (M71).

Provides:
  1. `latex_to_omml_element()` — converts LaTeX math into native editable Microsoft Word / WPS OMML (`<m:oMath>`).
  2. `compile_xelatex_pdf()` + `markdown_to_school_latex()` + `structured_plan_to_school_latex()` —
     real XeLaTeX (`ctexart` + `Noto Serif CJK SC` + `amsmath` + `tcolorbox` + `tasks` + `tabularx` + `fancyhdr`)
     producing publication-grade Chinese math study guides, daily layered homework (with side-by-side `(1)(2)`
     calculations & 4-col/2x2 horizontal MCQ choices), and A4/A3 two-column exams with clean `\\vspace` whitespace.
  3. `run_teaching_doc_workflow_stream()` — 4-Agent orchestrated NDJSON streaming pipeline:
     Planner -> SymPy Verifier -> XeLaTeX/OMML Typesetter (with compile self-repair) -> Visual Critic (pdftoppm + QA).
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from functools import lru_cache
from typing import Any, Callable, Generator

try:
    from lxml import etree
except ImportError:
    etree = None

try:
    import latex2mathml.converter as _l2m_converter
    import mathml2omml as _mathml2omml
except Exception:
    _l2m_converter = None
    _mathml2omml = None

log = logging.getLogger("edupi-latex-workflow")

XELATEX_LOCK = threading.Lock()
M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
MC_NS = "http://schemas.openxmlformats.org/markup-compatibility/2006"
W14_NS = "http://schemas.microsoft.com/office/word/2010/wordml"
_MATHTEXT_LOCK = threading.Lock()
_STRUCTURAL_MATH_RE = re.compile(
    r"\\(?:d?frac|tfrac|cfrac|sqrt|sum|int|prod|lim|binom|overline|underline|widehat|widetilde|vec|overrightarrow|begin|over|stackrel|overset|underset)\b"
    r"|[\^_]\{[^{}]{2,}\}"
)

# ============================================================================
# 1. Word Native OMML (<m:oMath>) Equation Converter
# ============================================================================

def has_omml_support() -> bool:
    return etree is not None and _l2m_converter is not None and _mathml2omml is not None


def has_xelatex_support() -> bool:
    return bool(shutil.which("xelatex"))


def has_pdftoppm_support() -> bool:
    return bool(shutil.which("pdftoppm"))


def _normalize_latex_for_mathml(expr: str) -> str:
    s = (expr or "").strip()
    if not s:
        return ""
    # Strip outer delimiters if present
    s = re.sub(r"^(\$\$|\\\[|\$|\\\()", "", s)
    s = re.sub(r"(\$\$|\\\]|\$|\\\))$", "", s).strip()
    # Normalize display/text fraction macros & common Chinese-math macros for latex2mathml
    s = s.replace(r"\dfrac", r"\frac").replace(r"\tfrac", r"\frac").replace(r"\cfrac", r"\frac")
    s = s.replace(r"\leqslant", r"\le").replace(r"\geqslant", r"\ge")
    s = s.replace(r"\because", "∵").replace(r"\therefore", "∴")
    s = s.replace(r"\degree", r"^{\circ}").replace("°", r"^{\circ}")
    s = s.replace("×", r"\times ").replace("÷", r"\div ").replace("≤", r"\le ").replace("≥", r"\ge ").replace("≠", r"\ne ")
    s = s.replace("±", r"\pm ").replace("∠", r"\angle ").replace("△", r"\triangle ").replace("π", r"\pi ")
    s = re.sub(r"\\text\{([^{}]*)\}", r"\\mathrm{\1}", s)
    return s.strip()


def _unwrap_redundant_omml_boxes(root) -> None:
    """Strip bare `<m:box><m:e>...</m:e></m:box>` wrappers produced by mathml2omml so OMML matches MS Word."""
    box_tag = f"{{{M_NS}}}box"
    box_pr_tag = f"{{{M_NS}}}boxPr"
    e_tag = f"{{{M_NS}}}e"
    for _ in range(12):
        changed = False
        for box in list(root.findall(f".//{box_tag}")):
            parent = box.getparent()
            if parent is None:
                continue
            if box.find(box_pr_tag) is not None:
                continue
            children = list(box)
            if len(children) == 1 and children[0].tag == e_tag:
                e_el = children[0]
                idx = list(parent).index(box)
                for offset, sub in enumerate(list(e_el)):
                    e_el.remove(sub)
                    parent.insert(idx + offset, sub)
                parent.remove(box)
                changed = True
        if not changed:
            break
    # Ensure every <m:f> carries <m:fPr><m:type m:val="bar"/></m:fPr> like native Word equations
    f_tag = f"{{{M_NS}}}f"
    fpr_tag = f"{{{M_NS}}}fPr"
    type_tag = f"{{{M_NS}}}type"
    for f_el in root.findall(f".//{f_tag}"):
        fpr = f_el.find(fpr_tag)
        if fpr is None:
            fpr = etree.Element(fpr_tag)
            t_el = etree.SubElement(fpr, type_tag)
            t_el.set(f"{{{M_NS}}}val", "bar")
            f_el.insert(0, fpr)
        elif fpr.find(type_tag) is None:
            t_el = etree.Element(type_tag)
            t_el.set(f"{{{M_NS}}}val", "bar")
            fpr.insert(0, t_el)


def latex_to_omml_element(expr: str, font_size_pt: float = 10.5):
    """Convert a LaTeX math string into a clean lxml `<m:oMath>` element matching native MS Word OMML."""
    if not has_omml_support():
        return None
    norm = _normalize_latex_for_mathml(expr)
    if not norm:
        return None
    try:
        mml = _l2m_converter.convert(norm)
        omml_str = _mathml2omml.convert(mml)
        if not omml_str or "<m:oMath" not in omml_str:
            return None
        # Inject Office Math & WordprocessingML XML namespaces onto the root <m:oMath> tag cleanly
        omml_xml = re.sub(
            r"<m:oMath(?=\s|>)",
            f'<m:oMath xmlns:m="{M_NS}" xmlns:w="{W_NS}"',
            omml_str,
            count=1,
        )
        root = etree.fromstring(omml_xml.encode("utf-8"))
        _unwrap_redundant_omml_boxes(root)
        # Apply Cambria Math + matching body font size to every <m:r> so Word & WPS render crisply
        sz_val = str(int(round(max(8.0, min(22.0, font_size_pt)) * 2)))
        for mr in root.findall(f".//{{{M_NS}}}r"):
            w_rpr = mr.find(f"{{{W_NS}}}rPr")
            if w_rpr is None:
                w_rpr = etree.Element(f"{{{W_NS}}}rPr")
                # Place after <m:rPr> if present, otherwise first child
                m_rpr = mr.find(f"{{{M_NS}}}rPr")
                if m_rpr is not None:
                    idx = list(mr).index(m_rpr) + 1
                    mr.insert(idx, w_rpr)
                else:
                    mr.insert(0, w_rpr)
            rfonts = etree.SubElement(w_rpr, f"{{{W_NS}}}rFonts")
            rfonts.set(f"{{{W_NS}}}ascii", "Cambria Math")
            rfonts.set(f"{{{W_NS}}}hAnsi", "Cambria Math")
            rfonts.set(f"{{{W_NS}}}eastAsia", "宋体")
            sz = etree.SubElement(w_rpr, f"{{{W_NS}}}sz")
            sz.set(f"{{{W_NS}}}val", sz_val)
            szcs = etree.SubElement(w_rpr, f"{{{W_NS}}}szCs")
            szcs.set(f"{{{W_NS}}}val", sz_val)
        return root
    except Exception as exc:
        log.debug("OMML conversion fallback for '%s': %s", norm[:60], exc)
        return None


_SUP_MAP = str.maketrans("0123456789+-=()n", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ")
_SUB_MAP = str.maketrans("0123456789+-=()", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎")


def _extract_braced(s: str, pos: int) -> tuple[str, int]:
    """Read `{...}` starting at `pos` handling nested braces."""
    if pos >= len(s) or s[pos] != "{":
        return (s[pos : pos + 1], pos + 1) if pos < len(s) else ("", pos)
    depth = 0
    start = pos + 1
    i = pos
    while i < len(s):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return s[start:i], i + 1
        i += 1
    return s[start:], len(s)


def _fmt_frac_part(part: str) -> str:
    p = part.strip()
    if re.fullmatch(r"[A-Za-z0-9π]+", p):
        return p
    return f"({p})"


def latex_to_readable_text(expr: str) -> str:
    """Recursively convert LaTeX math into crisp readable Unicode text (for QuickLook & plain-text previews)."""
    s = _normalize_latex_for_mathml(expr)
    if not s:
        return ""

    # Recursively expand \frac{num}{den}
    for _ in range(8):
        m = re.search(r"\\(?:d?frac|tfrac|cfrac)\s*", s)
        if not m:
            break
        num, p1 = _extract_braced(s, m.end())
        while p1 < len(s) and s[p1].isspace():
            p1 += 1
        den, p2 = _extract_braced(s, p1)
        rep = f"{_fmt_frac_part(num)}/{_fmt_frac_part(den)}"
        s = s[: m.start()] + rep + s[p2:]

    # Expand \sqrt[n]{x} and \sqrt{x}
    for _ in range(6):
        m = re.search(r"\\sqrt(?:\[([^\]]+)\])?\s*", s)
        if not m:
            break
        rad_deg = (m.group(1) or "").strip()
        inner, p1 = _extract_braced(s, m.end())
        prefix = f"{rad_deg.translate(_SUP_MAP)}√" if rad_deg else "√"
        rep = f"{prefix}{inner}" if re.fullmatch(r"[A-Za-z0-9]+", inner.strip()) else f"{prefix}({inner.strip()})"
        s = s[: m.start()] + rep + s[p1:]

    s = re.sub(r"\\(?:mathrm|text|textbf|mathbf|mathit|operatorname)\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\(?:left|right|big|Big|bigg|Bigg)\b", "", s)
    for k, v in (
        (r"\times", "×"),
        (r"\cdot", "·"),
        (r"\div", "÷"),
        (r"\pm", "±"),
        (r"\mp", "∓"),
        (r"\leqslant", "≤"),
        (r"\leq", "≤"),
        (r"\le", "≤"),
        (r"\geqslant", "≥"),
        (r"\geq", "≥"),
        (r"\ge", "≥"),
        (r"\neq", "≠"),
        (r"\ne", "≠"),
        (r"\approx", "≈"),
        (r"\equiv", "≡"),
        (r"\angle", "∠"),
        (r"\triangle", "△"),
        (r"\perp", "⊥"),
        (r"\parallel", "∥"),
        (r"\pi", "π"),
        (r"\alpha", "α"),
        (r"\beta", "β"),
        (r"\gamma", "γ"),
        (r"\theta", "θ"),
        (r"\because", "∵"),
        (r"\therefore", "∴"),
        (r"\infty", "∞"),
        (r"\to", "→"),
        (r"\rightarrow", "→"),
        (r"\Rightarrow", "⇒"),
        (r"\Leftrightarrow", "⇔"),
        (r"\circ", "°"),
        (r"\quad", " "),
        (r"\qquad", "  "),
        (r"\,", " "),
        (r"\;", " "),
        (r"\:", " "),
        (r"\!", ""),
        (r"\%", "%"),
        (r"\{", "{"),
        (r"\}", "}"),
    ):
        s = s.replace(k, v)

    s = re.sub(r"\^\{?°\}?", "°", s)

    def _sup_repl(m):
        inner = m.group(1) or m.group(2) or ""
        if inner and all(ch in "0123456789+-=()n" for ch in inner):
            return inner.translate(_SUP_MAP)
        return f"^{inner}" if len(inner) == 1 else f"^({inner})"

    def _sub_repl(m):
        inner = m.group(1) or m.group(2) or ""
        if inner and all(ch in "0123456789+-=()" for ch in inner):
            return inner.translate(_SUB_MAP)
        return f"_{inner}"

    s = re.sub(r"\^(?:\{([^{}]+)\}|([A-Za-z0-9]))", _sup_repl, s)
    s = re.sub(r"_(?:\{([^{}]+)\}|([A-Za-z0-9]))", _sub_repl, s)
    s = s.replace("{", "").replace("}", "")
    s = re.sub(r"\s*-\s*", "−", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def needs_visual_math_fallback(expr: str) -> bool:
    """True when a LaTeX expression has 2D structure (fractions/roots/multi-char powers) worth PNG fallback."""
    norm = _normalize_latex_for_mathml(expr)
    return bool(norm and _STRUCTURAL_MATH_RE.search(norm))


@lru_cache(maxsize=256)
def latex_to_fallback_png(expr: str, font_size_pt: float = 10.5, dpi: int = 240) -> tuple[bytes, float, float, float] | None:
    """Render a 2D LaTeX formula into a crisp transparent PNG for Word `<mc:Fallback>` (Apple QuickLook / WeChat).

    Returns `(png_bytes, width_pt, height_pt, depth_pt)` or `None` if unavailable/unsupported.
    """
    norm = _normalize_latex_for_mathml(expr)
    if not norm:
        return None
    # Skip expressions with CJK characters inside math (matplotlib cm font lacks CJK glyphs)
    if re.search(r"[\u4e00-\u9fff]", norm):
        return None
    # Keep matplotlib mathtext happy with display-style fractions & basic macros
    mt = norm.replace(r"\because", r"\cdot").replace(r"\therefore", r"\cdot")
    mt = mt.replace("−", "-")
    mt = re.sub(r"\\(?:qquad|quad)", r"\\ ", mt)
    try:
        with _MATHTEXT_LOCK:
            import matplotlib
            matplotlib.use("Agg")
            from matplotlib import mathtext, rcParams
            from matplotlib.font_manager import FontProperties
            from PIL import Image

            rcParams["mathtext.fontset"] = "cm"
            rcParams["mathtext.default"] = "it"
            buf = io.BytesIO()
            scale = 1.24 if r"\frac" in mt else 1.06
            prop = FontProperties(size=max(9.0, min(22.0, float(font_size_pt) * scale)))
            # matplotlib math_to_image returns baseline depth in pixels!
            depth_px = mathtext.math_to_image(f"${mt}$", buf, dpi=dpi, format="png", prop=prop, color="#000000")
            raw_png = buf.getvalue()
            if not raw_png:
                return None
            im = Image.open(io.BytesIO(raw_png)).convert("RGBA")
            w_px, h_px = im.size
            if w_px <= 0 or h_px <= 0 or w_px > 2600 or h_px > 900:
                return None
            # Convert white background (if opaque) to true transparent alpha
            px = im.getdata()
            bg = px[0]
            if bg[3] == 255 and bg[0] > 245 and bg[1] > 245 and bg[2] > 245:
                new_px = []
                for r, g, b, a in px:
                    lum = (r + g + b) // 3
                    alpha = max(0, min(255, 255 - lum))
                    new_px.append((0, 0, 0, alpha))
                im.putdata(new_px)
                out_buf = io.BytesIO()
                im.save(out_buf, format="PNG", optimize=True)
                raw_png = out_buf.getvalue()
            px_to_pt = 72.0 / float(dpi)
            w_pt = w_px * px_to_pt
            h_pt = h_px * px_to_pt
            # Shift fraction images down slightly so the fraction bar aligns with the CJK x-height midline
            extra_drop = 1.6 if r"\frac" in mt else 0.0
            depth_pt = float(depth_px or 0.0) * px_to_pt + extra_drop
            return (raw_png, w_pt, h_pt, depth_pt)
    except Exception as exc:
        log.debug("mathtext PNG fallback skipped for '%s': %s", norm[:50], exc)
        return None


def wrap_omml_with_fallback(omml_el, fallback_run_el):
    """Wrap `<m:oMath>` in OOXML `<mc:AlternateContent>` so Word/WPS/LibreOffice keep native editable equations
    while Apple QuickLook / iOS / WeChat preview renders `<mc:Fallback>` cleanly instead of blank whitespace."""
    alt = etree.Element(f"{{{MC_NS}}}AlternateContent", nsmap={"mc": MC_NS, "w14": W14_NS})
    choice = etree.SubElement(alt, f"{{{MC_NS}}}Choice")
    choice.set("Requires", "w14")
    choice.append(omml_el)
    fb = etree.SubElement(alt, f"{{{MC_NS}}}Fallback")
    fb.append(fallback_run_el)
    return alt


# ---------------------------------------------------------------------------
# 1b. Exact Word OMML (<m:oMath> / <m:oMathPara>) -> LaTeX Converter
# ---------------------------------------------------------------------------

_OMML_UNICODE_MAP: dict[str, str] = {
    "×": r"\times",
    "÷": r"\div",
    "≤": r"\le",
    "⩽": r"\le",
    "≥": r"\ge",
    "⩾": r"\ge",
    "≠": r"\ne",
    "±": r"\pm",
    "∓": r"\mp",
    "·": r"\cdot",
    "⋅": r"\cdot",
    "∙": r"\cdot",
    "∞": r"\infty",
    "π": r"\pi",
    "°": r"^\circ",
    "∠": r"\angle",
    "△": r"\triangle",
    "⊥": r"\perp",
    "∥": r"\parallel",
    "≈": r"\approx",
    "∵": r"\because",
    "∴": r"\therefore",
    "−": "-",
    "≡": r"\equiv",
    "∈": r"\in",
    "∉": r"\notin",
    "⊂": r"\subset",
    "⊆": r"\subseteq",
    "∪": r"\cup",
    "∩": r"\cap",
    "∅": r"\emptyset",
    "→": r"\to",
    "⇒": r"\Rightarrow",
    "⇔": r"\Leftrightarrow",
    "α": r"\alpha",
    "β": r"\beta",
    "γ": r"\gamma",
    "θ": r"\theta",
    "λ": r"\lambda",
    "μ": r"\mu",
    "Δ": r"\Delta",
    "Σ": r"\Sigma",
    "Ω": r"\Omega",
    "{": r"\{",
    "}": r"\}",
    "%": r"\%",
    "\u2061": "",
    "\u2062": "",
    "\u2063": "",
    "\u2064": "",
    "\u200b": "",
    "\ufeff": "",
    "\u00a0": " ",
}

_OMML_DELIM_MAP: dict[str, str] = {
    "(": "(",
    ")": ")",
    "[": "[",
    "]": "]",
    "{": r"\{",
    "}": r"\}",
    "|": "|",
    "∣": "|",
    "‖": r"\|",
    "∥": r"\|",
    "⟨": r"\langle",
    "⟩": r"\rangle",
    "〈": r"\langle",
    "〉": r"\rangle",
    "⌊": r"\lfloor",
    "⌋": r"\rfloor",
    "⌈": r"\lceil",
    "⌉": r"\rceil",
    "": "",
}

_OMML_NARY_MAP: dict[str, str] = {
    "∑": r"\sum",
    "∫": r"\int",
    "∬": r"\iint",
    "∭": r"\iiint",
    "∮": r"\oint",
    "∏": r"\prod",
    "∐": r"\coprod",
    "⋃": r"\bigcup",
    "⋂": r"\bigcap",
    "⋁": r"\bigvee",
    "⋀": r"\bigwedge",
}

_OMML_ACC_MAP: dict[str, str] = {
    "\u0302": r"\hat",
    "^": r"\hat",
    "ˆ": r"\hat",
    "\u0304": r"\bar",
    "\u0305": r"\bar",
    "¯": r"\bar",
    "ˉ": r"\bar",
    "\u20d7": r"\vec",
    "\u20d1": r"\vec",
    "→": r"\vec",
    "\u0307": r"\dot",
    "˙": r"\dot",
    ".": r"\dot",
    "\u0308": r"\ddot",
    "¨": r"\ddot",
    "\u0303": r"\tilde",
    "~": r"\tilde",
    "˜": r"\tilde",
    "\u0306": r"\breve",
    "˘": r"\breve",
    "\u030c": r"\check",
    "ˇ": r"\check",
    "\u0301": r"\acute",
    "´": r"\acute",
    "\u0300": r"\grave",
    "`": r"\grave",
}

_OMML_FUNC_RE = re.compile(
    r"^(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|log|ln|lg|exp|lim|max|min|sup|inf|det|gcd|arg|deg|mod)(?![A-Za-z])"
)
_CTRL_WORD_END_RE = re.compile(r"\\[A-Za-z]+$")


def _local_tag(el) -> str:
    tag = getattr(el, "tag", None)
    if not isinstance(tag, str):
        return ""
    return tag.rsplit("}", 1)[-1]


def _find_child(el, local_name: str):
    for ch in el:
        if _local_tag(ch) == local_name:
            return ch
    return None


def _find_children(el, local_name: str) -> list:
    return [ch for ch in el if _local_tag(ch) == local_name]


def _omml_get_val(el) -> str | None:
    if el is None:
        return None
    val = el.get(f"{{{M_NS}}}val")
    if val is None:
        val = el.get(f"{{{W_NS}}}val")
    if val is None:
        val = el.get("val")
    return val


def _omml_chr_prop(pr_el, prop_name: str, default: str) -> tuple[str, bool]:
    """Return `(value, was_present)` preserving explicit empty string `m:val=""`."""
    if pr_el is None:
        return default, False
    ch = _find_child(pr_el, prop_name)
    if ch is None:
        return default, False
    val = _omml_get_val(ch)
    return ("" if val is None else val), True


def _omml_bool_prop(pr_el, prop_name: str, default: bool = False) -> bool:
    if pr_el is None:
        return default
    ch = _find_child(pr_el, prop_name)
    if ch is None:
        return default
    val = _omml_get_val(ch)
    if val is None:
        return True
    return str(val).strip().lower() in ("1", "on", "true", "yes")


def _join_latex_tokens(parts: list[str]) -> str:
    out = ""
    for part in parts:
        if not part:
            continue
        if out and _CTRL_WORD_END_RE.search(out) and part[0].isalnum():
            out += " " + part
        else:
            out += part
    return out


def _map_omml_text(raw: str) -> str:
    if not raw:
        return ""
    pieces = [_OMML_UNICODE_MAP.get(ch, ch) for ch in raw]
    return _join_latex_tokens(pieces)


def _omml_is_balanced_group(s: str) -> bool:
    if len(s) < 2:
        return False
    pairs = {"(": ")", "[": "]", "{": "}"}
    open_ch = s[0]
    close_ch = pairs.get(open_ch)
    if close_ch is None or s[-1] != close_ch:
        return False
    depth = 0
    for i, ch in enumerate(s):
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0 and i < len(s) - 1:
                return False
    return depth == 0


def _omml_wrap_script_base(base: str) -> str:
    b = base.strip()
    if not b:
        return ""
    if len(b) == 1 or _omml_is_balanced_group(b):
        return b
    if re.fullmatch(r"\\[A-Za-z]+|[A-Za-z0-9]+", b):
        return b
    if b.startswith("|") and b.endswith("|") and b.count("|") == 2:
        return b
    return f"{{{b}}}"


def _omml_unwrap_box_children(el) -> list:
    """Return non-property children, unwrapping transparent `<m:box><m:e>...</m:e></m:box>` wrappers."""
    items = [ch for ch in el if _local_tag(ch) and not _local_tag(ch).endswith("Pr")]
    while len(items) == 1 and _local_tag(items[0]) == "box":
        inner_e = _find_child(items[0], "e")
        if inner_e is None:
            break
        items = [ch for ch in inner_e if _local_tag(ch) and not _local_tag(ch).endswith("Pr")]
    return items


def _render_omml_matrix_rows(mat_el) -> str:
    rows: list[str] = []
    for mr in _find_children(mat_el, "mr"):
        cells = [_render_omml_children(c).strip() for c in _find_children(mr, "e")]
        rows.append(" & ".join(cells))
    return " \\\\ ".join(rows)


def _render_omml_eqarr_rows(eqarr_el) -> str:
    rows = [_render_omml_children(r).strip() for r in _find_children(eqarr_el, "e")]
    rows = [r for r in rows if r != ""]
    return " \\\\ ".join(rows)


def _render_omml_children(el) -> str:
    parts: list[str] = []
    for ch in el:
        tag = _local_tag(ch)
        if not tag or tag.endswith("Pr"):
            continue
        rendered = _render_omml_node(ch)
        if rendered:
            parts.append(rendered)
    return _join_latex_tokens(parts)


def _render_omml_node(el) -> str:
    tag = _local_tag(el)
    if not tag or tag.endswith("Pr"):
        return ""

    if tag == "AlternateContent":
        choice = _find_child(el, "Choice")
        return _render_omml_children(choice) if choice is not None else ""

    if tag == "Fallback":
        return ""

    if tag == "oMathPara":
        omaths = [_render_omml_node(ch).strip() for ch in _find_children(el, "oMath")]
        omaths = [x for x in omaths if x]
        return " \\\\ ".join(omaths)

    if tag in ("oMath", "e", "num", "den", "deg", "sub", "sup", "fName", "lim"):
        return _render_omml_children(el)

    if tag == "r":
        # Collect <m:t> / <w:t> runs inside <m:r>, ignoring <m:rPr>/<w:rPr>
        t_parts: list[str] = []
        for ch in el:
            ctag = _local_tag(ch)
            if ctag == "t" and ch.text:
                t_parts.append(_map_omml_text(ch.text))
            elif ctag == "AlternateContent":
                choice = _find_child(ch, "Choice")
                if choice is not None:
                    t_parts.append(_render_omml_children(choice))
        return _join_latex_tokens(t_parts)

    if tag == "t":
        return _map_omml_text(el.text or "")

    if tag == "f":
        fpr = _find_child(el, "fPr")
        f_type, _ = _omml_chr_prop(fpr, "type", "bar")
        num_el = _find_child(el, "num")
        den_el = _find_child(el, "den")
        num = _render_omml_children(num_el).strip() if num_el is not None else ""
        den = _render_omml_children(den_el).strip() if den_el is not None else ""
        if f_type.lower() == "nobar":
            return f"\\genfrac{{}}{{}}{{0pt}}{{}}{{{num}}}{{{den}}}"
        return f"\\frac{{{num}}}{{{den}}}"

    if tag == "rad":
        rad_pr = _find_child(el, "radPr")
        deg_hide = _omml_bool_prop(rad_pr, "degHide", False)
        deg_el = _find_child(el, "deg")
        e_el = _find_child(el, "e")
        deg = "" if (deg_hide or deg_el is None) else _render_omml_children(deg_el).strip()
        body = _render_omml_children(e_el).strip() if e_el is not None else ""
        return f"\\sqrt[{deg}]{{{body}}}" if deg else f"\\sqrt{{{body}}}"

    if tag == "sSup":
        e_el = _find_child(el, "e")
        sup_el = _find_child(el, "sup")
        base = _omml_wrap_script_base(_render_omml_children(e_el) if e_el is not None else "")
        sup = _render_omml_children(sup_el).strip() if sup_el is not None else ""
        return f"{base}^{{{sup}}}"

    if tag == "sSub":
        e_el = _find_child(el, "e")
        sub_el = _find_child(el, "sub")
        base = _omml_wrap_script_base(_render_omml_children(e_el) if e_el is not None else "")
        sub = _render_omml_children(sub_el).strip() if sub_el is not None else ""
        return f"{base}_{{{sub}}}"

    if tag == "sSubSup":
        e_el = _find_child(el, "e")
        sub_el = _find_child(el, "sub")
        sup_el = _find_child(el, "sup")
        base = _omml_wrap_script_base(_render_omml_children(e_el) if e_el is not None else "")
        sub = _render_omml_children(sub_el).strip() if sub_el is not None else ""
        sup = _render_omml_children(sup_el).strip() if sup_el is not None else ""
        return f"{base}_{{{sub}}}^{{{sup}}}"

    if tag == "sPre":
        e_el = _find_child(el, "e")
        sub_el = _find_child(el, "sub")
        sup_el = _find_child(el, "sup")
        base = _render_omml_children(e_el).strip() if e_el is not None else ""
        sub = _render_omml_children(sub_el).strip() if sub_el is not None else ""
        sup = _render_omml_children(sup_el).strip() if sup_el is not None else ""
        return f"{{}}_{{{sub}}}^{{{sup}}}{base}"

    if tag == "d":
        d_pr = _find_child(el, "dPr")
        beg, _ = _omml_chr_prop(d_pr, "begChr", "(")
        end, end_present = _omml_chr_prop(d_pr, "endChr", ")")
        sep, _ = _omml_chr_prop(d_pr, "sepChr", "|")
        e_nodes = _find_children(el, "e")
        if len(e_nodes) == 1:
            inner_nodes = _omml_unwrap_box_children(e_nodes[0])
            if len(inner_nodes) == 1:
                inner_tag = _local_tag(inner_nodes[0])
                if beg == "{" and (end.strip() == "" or not end_present) and inner_tag in ("eqArr", "m"):
                    rows_tex = (
                        _render_omml_eqarr_rows(inner_nodes[0])
                        if inner_tag == "eqArr"
                        else _render_omml_matrix_rows(inner_nodes[0])
                    )
                    return f"\\begin{{cases}}{rows_tex}\\end{{cases}}"
                if inner_tag == "m":
                    env_map = {
                        ("(", ")"): "pmatrix",
                        ("[", "]"): "bmatrix",
                        ("|", "|"): "vmatrix",
                        ("{", "}"): "Bmatrix",
                    }
                    env = env_map.get((beg, end))
                    if env:
                        return f"\\begin{{{env}}}{_render_omml_matrix_rows(inner_nodes[0])}\\end{{{env}}}"
        sep_tex = _OMML_DELIM_MAP.get(sep, _map_omml_text(sep))
        inner = sep_tex.join(_render_omml_children(en).strip() for en in e_nodes)
        beg_tex = _OMML_DELIM_MAP.get(beg, _map_omml_text(beg))
        end_tex = _OMML_DELIM_MAP.get(end, _map_omml_text(end))
        if not beg_tex and not end_tex:
            return inner
        if beg_tex and not end_tex:
            return _join_latex_tokens([r"\left" + beg_tex, inner, r"\right."])
        if end_tex and not beg_tex:
            return _join_latex_tokens([r"\left.", inner, r"\right" + end_tex])
        return _join_latex_tokens([beg_tex, inner, end_tex])

    if tag == "eqArr":
        return _render_omml_eqarr_rows(el)

    if tag == "m":
        return f"\\begin{{matrix}}{_render_omml_matrix_rows(el)}\\end{{matrix}}"

    if tag == "nary":
        n_pr = _find_child(el, "naryPr")
        chr_val, _ = _omml_chr_prop(n_pr, "chr", "∫")
        op = _OMML_NARY_MAP.get(chr_val, _map_omml_text(chr_val) or r"\int")
        sub_hide = _omml_bool_prop(n_pr, "subHide", False)
        sup_hide = _omml_bool_prop(n_pr, "supHide", False)
        sub_el = _find_child(el, "sub")
        sup_el = _find_child(el, "sup")
        e_el = _find_child(el, "e")
        sub = "" if (sub_hide or sub_el is None) else _render_omml_children(sub_el).strip()
        sup = "" if (sup_hide or sup_el is None) else _render_omml_children(sup_el).strip()
        body = _render_omml_children(e_el).strip() if e_el is not None else ""
        head = op
        if sub:
            head += f"_{{{sub}}}"
        if sup:
            head += f"^{{{sup}}}"
        return f"{head} {body}" if body else head

    if tag == "acc":
        acc_pr = _find_child(el, "accPr")
        chr_val, _ = _omml_chr_prop(acc_pr, "chr", "\u0302")
        cmd = _OMML_ACC_MAP.get(chr_val, r"\hat")
        e_el = _find_child(el, "e")
        body = _render_omml_children(e_el).strip() if e_el is not None else ""
        return f"{cmd}{{{body}}}"

    if tag == "bar":
        bar_pr = _find_child(el, "barPr")
        pos, _ = _omml_chr_prop(bar_pr, "pos", "top")
        e_el = _find_child(el, "e")
        body = _render_omml_children(e_el).strip() if e_el is not None else ""
        cmd = r"\underline" if pos.lower() == "bot" else r"\overline"
        return f"{cmd}{{{body}}}"

    if tag == "func":
        fn_el = _find_child(el, "fName")
        e_el = _find_child(el, "e")
        fname = _render_omml_children(fn_el).strip() if fn_el is not None else ""
        arg = _render_omml_children(e_el).strip() if e_el is not None else ""
        if fname and not fname.startswith("\\") and _OMML_FUNC_RE.match(fname):
            fname = "\\" + fname
        if not arg:
            return fname
        if arg[0] in "([{":
            return f"{fname}{arg}"
        return f"{fname} {arg}"

    if tag == "limLow":
        e_el = _find_child(el, "e")
        lim_el = _find_child(el, "lim")
        base = _render_omml_children(e_el).strip() if e_el is not None else ""
        lim = _render_omml_children(lim_el).strip() if lim_el is not None else ""
        if base and not base.startswith("\\") and _OMML_FUNC_RE.match(base):
            base = "\\" + base
        return f"{base}_{{{lim}}}" if lim else base

    if tag == "limUpp":
        e_el = _find_child(el, "e")
        lim_el = _find_child(el, "lim")
        base = _render_omml_children(e_el).strip() if e_el is not None else ""
        lim = _render_omml_children(lim_el).strip() if lim_el is not None else ""
        return f"\\overset{{{lim}}}{{{base}}}" if lim else base

    if tag == "groupChr":
        g_pr = _find_child(el, "groupChrPr")
        chr_val, _ = _omml_chr_prop(g_pr, "chr", "⏟")
        pos, _ = _omml_chr_prop(g_pr, "pos", "bot")
        e_el = _find_child(el, "e")
        body = _render_omml_children(e_el).strip() if e_el is not None else ""
        if chr_val in ("⏞", "︷"):
            return f"\\overbrace{{{body}}}"
        if chr_val in ("⏟", "︸"):
            return f"\\underbrace{{{body}}}"
        if chr_val == "→":
            return f"\\overrightarrow{{{body}}}"
        if pos.lower() == "top":
            return f"\\overline{{{body}}}"
        return body

    if tag == "box":
        e_el = _find_child(el, "e")
        return _render_omml_children(e_el) if e_el is not None else _render_omml_children(el)

    if tag == "borderBox":
        e_el = _find_child(el, "e")
        body = _render_omml_children(e_el).strip() if e_el is not None else _render_omml_children(el).strip()
        return f"\\boxed{{{body}}}" if body else ""

    if tag == "phant":
        p_pr = _find_child(el, "phantPr")
        if p_pr is not None and _find_child(p_pr, "show") is not None and not _omml_bool_prop(p_pr, "show", True):
            return ""
        e_el = _find_child(el, "e")
        return _render_omml_children(e_el) if e_el is not None else ""

    return _render_omml_children(el)


def omml_to_latex(el) -> str:
    """Convert an lxml `<m:oMath>` or `<m:oMathPara>` element into a clean LaTeX string (without outer `$`)."""
    if el is None:
        return ""
    raw = _render_omml_node(el)
    cleaned = re.sub(r"[ \t]{2,}", " ", raw).strip()
    return cleaned


def _append_para_piece(pieces: list[str], piece: str) -> None:
    if not piece:
        return
    # Prevent two adjacent inline formulas `$a$` + `$b$` from collapsing into `$a$$b$`
    if pieces and pieces[-1].endswith("$") and piece.startswith("$"):
        pieces.append(" ")
    pieces.append(piece)


def _walk_paragraph_nodes(container, pieces: list[str]) -> None:
    for ch in container:
        tag = _local_tag(ch)
        if not tag:
            continue
        if tag in ("pPr", "rPr", "del", "moveFrom", "bookmarkStart", "bookmarkEnd", "proofErr", "commentRangeStart", "commentRangeEnd", "Fallback"):
            continue
        if tag == "AlternateContent":
            # Read ONLY <mc:Choice>; explicitly skip <mc:Fallback> to avoid duplicating formulas!
            choice = _find_child(ch, "Choice")
            if choice is not None:
                _walk_paragraph_nodes(choice, pieces)
            continue
        if tag in ("oMath", "oMathPara"):
            ltx = omml_to_latex(ch)
            if ltx:
                _append_para_piece(pieces, f"${ltx}$")
            continue
        if tag == "r":
            for rch in ch:
                rtag = _local_tag(rch)
                if rtag == "t" and rch.text:
                    _append_para_piece(pieces, rch.text)
                elif rtag == "tab":
                    _append_para_piece(pieces, "\t")
                elif rtag in ("br", "cr"):
                    _append_para_piece(pieces, "\n")
                elif rtag == "noBreakHyphen":
                    _append_para_piece(pieces, "-")
                elif rtag in ("oMath", "oMathPara"):
                    # Jyeoo / WPS / Aspose exports frequently nest <m:oMath> inside <w:r>.
                    ltx = omml_to_latex(rch)
                    if ltx:
                        _append_para_piece(pieces, f"${ltx}$")
                elif rtag == "AlternateContent":
                    choice = _find_child(rch, "Choice")
                    if choice is not None:
                        _walk_paragraph_nodes(choice, pieces)
            continue
        if tag in ("hyperlink", "ins", "moveTo", "smartTag", "fldSimple", "sdtContent", "customXml"):
            _walk_paragraph_nodes(ch, pieces)
            continue
        if tag == "sdt":
            sdt_content = _find_child(ch, "sdtContent")
            if sdt_content is not None:
                _walk_paragraph_nodes(sdt_content, pieces)
            continue


def extract_paragraph_text_with_latex(p_el) -> str:
    """Walk a WordprocessingML `<w:p>` element in document order, preserving `<w:r>`/`<w:hyperlink>` text
    and converting `<m:oMath>`/`<m:oMathPara>` to inline `$latex$`. Reads ONLY `<mc:Choice>` inside
    `<mc:AlternateContent>` so `<mc:Fallback>` never duplicates formulas."""
    if p_el is None:
        return ""
    pieces: list[str] = []
    _walk_paragraph_nodes(p_el, pieces)
    return "".join(pieces)


# ============================================================================
# 2. True XeLaTeX Publication PDF Compiler & School Template Transpiler
# ============================================================================

_DANGEROUS_TEX_RE = re.compile(
    r"\\(?:write18|immediate|openout|openin|newwrite|newread|closeout|closein|read|input|include|inputminted|verbatiminput|lstinputlisting|catcode|ShellEscape|directlua|special)\b",
    re.IGNORECASE,
)

_ALLOWED_OVERRIDE_MACROS = frozenset({
    "EduPiForceStudent",
    "EduPiForceTeacher",
    "EduPiForceMono",
    "EduPiForceColor",
    "EduPiForceAThree",
    "EduPiForceAFour",
})

_LP_BANNED_CLICHES = (
    "培养学生的核心素养",
    "提高学生的数学素养",
    "培养学生热爱数学的情感",
    "激发学生学习数学的兴趣",
    "深刻理解",
    "充分体会",
    "希望孩子越来越好",
    "共同努力",
)

_DANGEROUS_TEX_ARG_RE = re.compile(
    r"\\(?:write18|input|include|verbatiminput|lstinputlisting|inputminted|directlua|ShellEscape|special)"
    r"(?:\s*\[[^\]]*\])?(?:\s*\{[^{}]*\})+",
    re.IGNORECASE,
)
_UNSAFE_INCLUDEGRAPHICS_RE = re.compile(
    r"\\includegraphics(?:\[[^\]]*\])?\{\s*(?:[/~]|[A-Za-z]:|[^}]*\.\.[/\\])[^}]*\}",
)
_EDUPI_PROFILE_CMD_RE = re.compile(r"\\edupiprofile\{[^{}]*\}")
_DOC_CLASS_RE = re.compile(r"\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}")


def _sanitize_user_latex_source(tex_source: str) -> str:
    """Strip dangerous TeX primitives, local profile inputs, and traversal includegraphics paths."""
    src = (tex_source or "").strip()
    if not src:
        return ""
    # Local teacher-profile.tex does not exist on cloud sandbox; comment it out safely.
    src = _EDUPI_PROFILE_CMD_RE.sub(lambda m: f"% [cloud-omitted] {m.group(0)}", src)
    # Block absolute / home / parent-traversal image paths.
    src = _UNSAFE_INCLUDEGRAPHICS_RE.sub("% [cloud-blocked includegraphics path]", src)
    # Strip dangerous TeX commands together with their arguments before bare-primitive fallback.
    src = _DANGEROUS_TEX_ARG_RE.sub("", src)
    src = _DANGEROUS_TEX_RE.sub("", src)
    return src


def _detect_latex_doc_class(tex_source: str) -> str:
    m = _DOC_CLASS_RE.search(tex_source or "")
    cls_name = m.group(1).strip() if m else ""
    if cls_name in ("edupi-exam", "edupi-handout", "edupi-lessonplan"):
        return cls_name
    return "generic"


def check_lessonplan_durations(tex_source: str) -> dict[str, Any]:
    """Advisory hygiene & duration-sum check for `edupi-lessonplan.cls` documents."""
    text = tex_source or ""
    meta: dict[str, str] = {}
    idx = text.find(r"\lpmeta{")
    if idx >= 0:
        start = idx + len(r"\lpmeta{")
        depth = 1
        pos = start
        while pos < len(text) and depth > 0:
            if text[pos] == "{":
                depth += 1
            elif text[pos] == "}":
                depth -= 1
            pos += 1
        body = text[start : max(start, pos - 1)]
        for km in re.finditer(r"(\w+)\s*=\s*(?:\{([^{}]*)\}|([^,\n}]+))", body):
            meta[km.group(1).strip()] = (km.group(2) if km.group(2) is not None else km.group(3)).strip()

    stages: list[dict[str, Any]] = []
    for m in re.finditer(r"\\begin\{lpstage\}\{([^{}]+)\}\{(\d+)\}\{([^{}]*)\}", text):
        stages.append({"name": m.group(1).strip(), "minutes": int(m.group(2)), "intent": m.group(3).strip()})

    dur_raw = meta.get("duration", "")
    dur_m = re.search(r"\d+", dur_raw)
    declared_duration = int(dur_m.group(0)) if dur_m else None
    total_minutes = sum(s["minutes"] for s in stages)

    errors: list[str] = []
    warnings: list[str] = []
    if not stages:
        errors.append("未检测到 \\begin{lpstage}{环节名}{分钟}{意图} 教学环节")
    elif declared_duration is not None and total_minutes != declared_duration:
        detail = " + ".join(f"{s['name']}({s['minutes']})" for s in stages)
        errors.append(f"课时时长不匹配：卷头 {declared_duration} 分钟，环节合计 {total_minutes} 分钟（{detail}）")
    if r"\stagescaffold" not in text:
        warnings.append("未检测到预设错答与追问支架（\\stagescaffold）")
    if r"\blackboard" not in text:
        warnings.append("未检测到左右主副板板书（\\blackboard）")
    if "tierhomework" not in text:
        warnings.append("未检测到分层课后任务（tierhomework）")
    cliches = [c for c in _LP_BANNED_CLICHES if c in text]
    for c in cliches:
        warnings.append(f"含空泛套话「{c}」")

    return {
        "ok": len(errors) == 0,
        "declared_duration": declared_duration,
        "total_minutes": total_minutes,
        "stage_count": len(stages),
        "stages": stages,
        "errors": errors,
        "warnings": warnings,
    }

_BLANK_MARKER_TEX_RE = re.compile(
    r"^(?:"
    r"\[\[\s*(?:留白|空行|空白行?|blank|space)\s*[:：]?\s*(\d{1,2})?\s*\]\]"
    r"|\[\s*(?:留白|空行|空白行?|blank)\s*[:：]\s*(\d{1,2})\s*\]"
    r"|<!--\s*(?:blank|space|留白|空行)\s*[:：]?\s*(\d{1,2})\s*-->"
    r"|[（(]\s*(?:此处)?(?:留白|空|预留)\s*(\d{1,2})\s*行(?:作答|答题|空白)?\s*[）)]"
    r")$",
    re.IGNORECASE,
)
_PAGEBREAK_TEX_RE = re.compile(
    r"^(?:\[\[\s*(?:分页|换页|pagebreak|page_break)\s*\]\]|\\pagebreak|={3,}\s*分页\s*={3,})$",
    re.IGNORECASE,
)
_STANDALONE_LINE_TEX_RE = re.compile(
    r"^(?:"
    r"[_\＿—－\-─━…·\.=~=\s]*[_\＿—─━]{5,}[_\＿—－\-─━…·\.=~=\s]*"
    r"|(?:解|答|证明|作答|解答|答题区?|过程|写在这里|我的思考|分析)\s*[:：]\s*[_\＿—－\-─━\s]{4,}"
    r"|(?:\[\s*答题区\s*\]|【\s*答题区\s*】|[（(]\s*(?:请在此处作答|预留作答空间|此处作答|学生作答区)\s*[）)])"
    r")$"
)
_MATH_SPAN_RE = re.compile(r"(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])")
_CHOICE_LINE_RE = re.compile(r"^\s*([A-D])[\.．、\)）]\s*(.+)$")
_CHOICE_INLINE_4_RE = re.compile(
    r"^\s*A[\.．、\)）]\s*(.+?)\s+B[\.．、\)）]\s*(.+?)\s+C[\.．、\)）]\s*(.+?)\s+D[\.．、\)）]\s*(.+?)\s*$"
)
_CHOICE_INLINE_2_RE = re.compile(
    r"^\s*([AC])[\.．、\)）]\s*(.+?)\s+([BD])[\.．、\)）]\s*(.+?)\s*$"
)
_SUBITEM_RE = re.compile(r"^\s*[（(]\s*(\d{1,2})\s*[）)]\s*(.+)$")
_SUBITEM_PAIR_INLINE_RE = re.compile(r"^\s*[（(]1[）)]\s*(.+?)\s{2,}[（(]2[）)]\s*(.+?)\s*$")
_MAJOR_SEC_TEX_RE = re.compile(r"^\s*(?:##\s*)?[一二三四五六七八九十]+[\.．、\s]+(.+)$")
_CALC_SEC_KW = re.compile(r"(计算|解方程|化简|去分母|直接写出得数|解不等式)")
_OBJ_SEC_KW = re.compile(r"(选择|填空|判断|单项|多项)")
_MCQ_STEM_HINT_RE = re.compile(
    r"(?:正确的是|错误的是|不正确的是|变形正确的是|说法正确的是|符合题意的是|"
    r"下列.{0,12}(?:正确|错误|一致|相同)|[（(][\s\u3000]*[）)]\s*$)"
)
_CHAL_SEC_KW = re.compile(r"(培优|压轴|拓展|挑战|提高|综合探究|能力提升|动点)")
_ESSAY_SEC_KW = re.compile(r"(解答|应用|证明|综合|探究|作图|例题|随堂练习|分层练习|巩固|大题)")


def _escape_latex_prose(text: str) -> str:
    """Escape plain prose text for XeLaTeX while converting inline fill-in underscores to crisp rules."""
    if not text:
        return ""
    s = text
    # Convert inline fill-in-the-blank underscores (3+ underscores inside a sentence) into crisp \edupifill
    fill_placeholders: list[str] = []

    def _hold_fill(m: re.Match[str]) -> str:
        n = len(m.group(0))
        width_cm = round(min(4.2, max(1.4, n * 0.24)), 2)
        idx = len(fill_placeholders)
        fill_placeholders.append(f"\\edupifill{{{width_cm}cm}}")
        return f"@@EDUPIFILL{idx}@@"

    s = re.sub(r"[_\＿]{3,}", _hold_fill, s)

    # Convert Markdown **bold** to placeholder before escaping
    bold_placeholders: list[str] = []

    def _hold_bold(m: re.Match[str]) -> str:
        idx = len(bold_placeholders)
        bold_placeholders.append(_escape_latex_plain_chars(m.group(1)))
        return f"@@EDUPIBOLD{idx}@@"

    s = re.sub(r"\*\*([^*]+?)\*\*", _hold_bold, s)
    s = _escape_latex_plain_chars(s)

    for idx, btxt in enumerate(bold_placeholders):
        s = s.replace(f"@@EDUPIBOLD{idx}@@", f"\\textbf{{{btxt}}}")
    for idx, fcmd in enumerate(fill_placeholders):
        s = s.replace(f"@@EDUPIFILL{idx}@@", fcmd)
    return s


def _escape_latex_plain_chars(s: str) -> str:
    # Normalize unicode math operators that occasionally appear outside $...$
    s = s.replace("\\", r"\textbackslash{}")
    s = s.replace("{", r"\{").replace("}", r"\}")
    s = s.replace("%", r"\%").replace("&", r"\&").replace("#", r"\#").replace("_", r"\_")
    s = s.replace("~", r"\textasciitilde{}").replace("^", r"\textasciicircum{}")
    s = s.replace("×", r"$\times$").replace("÷", r"$\div$").replace("≤", r"$\le$").replace("≥", r"$\ge$")
    s = s.replace("≠", r"$\ne$").replace("±", r"$\pm$").replace("°", r"$^\circ$")
    s = s.replace("∠", r"$\angle$").replace("△", r"$\triangle$").replace("∵", r"$\because$").replace("∴", r"$\therefore$")
    s = s.replace("（  ）", r"（\quad\quad）").replace("(  )", r"（\quad\quad）").replace("（    ）", r"（\qquad）")
    return s


def _polish_latex_math_inner(expr: str, is_display: bool = False) -> str:
    s = (expr or "").strip()
    if not s:
        return ""
    s = _DANGEROUS_TEX_RE.sub("", s)
    # Always use tall readable \dfrac for fractions (teacher's #1 complaint was cramped/ugly fractions!)
    s = re.sub(r"\\(?:t)?frac\b", r"\\dfrac", s)
    s = s.replace("×", r"\times ").replace("÷", r"\div ").replace("≤", r"\le ").replace("≥", r"\ge ").replace("≠", r"\ne ")
    s = s.replace("±", r"\pm ").replace("°", r"^{\circ}").replace("∠", r"\angle ").replace("△", r"\triangle ")
    s = s.replace("∵", r"\because ").replace("∴", r"\therefore ").replace("π", r"\pi ")
    # Fix unescaped % inside math
    s = re.sub(r"(?<!\\)%", r"\\%", s)
    return s


def _render_inline_md_to_tex(text: str) -> str:
    """Safely render mixed Chinese prose + inline $...$ / $$...$$ LaTeX math into XeLaTeX."""
    if not text:
        return ""
    # Auto-wrap bare LaTeX commands if LLM forgot $...$ on a standalone \frac{...}{...}
    if "$" not in text and r"\(" not in text and re.search(r"\\(?:d?frac|sqrt|times|div|angle|triangle)\b", text):
        text = re.sub(
            r"((?:[0-9a-zA-Z+\-()=.,\s]*\\(?:d?frac\{[^{}]+\}\{[^{}]+\}|sqrt\{[^{}]+\}|times|div|le|ge|ne|pm|angle|triangle)[0-9a-zA-Z+\-()=.,\s]*)+)",
            lambda m: f"${m.group(1).strip()}$",
            text,
        )

    parts = _MATH_SPAN_RE.split(text)
    out: list[str] = []
    for part in parts:
        if not part:
            continue
        if part.startswith("$$") and part.endswith("$$") and len(part) > 4:
            inner = _polish_latex_math_inner(part[2:-2], is_display=True)
            if inner:
                out.append(f"\\[{inner}\\]")
        elif part.startswith(r"\[") and part.endswith(r"\]") and len(part) > 4:
            inner = _polish_latex_math_inner(part[2:-2], is_display=True)
            if inner:
                out.append(f"\\[{inner}\\]")
        elif part.startswith("$") and part.endswith("$") and len(part) > 2:
            inner = _polish_latex_math_inner(part[1:-1], is_display=False)
            if inner:
                out.append(f"${inner}$")
        elif part.startswith(r"\(") and part.endswith(r"\)") and len(part) > 4:
            inner = _polish_latex_math_inner(part[2:-2], is_display=False)
            if inner:
                out.append(f"${inner}$")
        else:
            out.append(_escape_latex_prose(part))
    return "".join(out)


def _visible_len(s: str) -> int:
    """Approximate visual display width (counting CJK as 2, stripping LaTeX commands)."""
    plain = re.sub(r"\\[a-zA-Z]+", "X", s or "")
    plain = re.sub(r"[{}$^_]", "", plain)
    return sum(2 if ord(ch) > 127 else 1 for ch in plain.strip())


def _render_choices_tasks_tex(options: list[str]) -> str:
    clean = [o.strip() for o in options if o and o.strip()]
    if not clean:
        return ""
    max_w = max(_visible_len(o) for o in clean)
    if len(clean) >= 3 and max_w <= 18:
        cols = 4
    elif max_w <= 38:
        cols = 2
    else:
        cols = 1
    lines = [f"\\begin{{tasks}}({cols})"]
    for opt in clean[:4]:
        # Strip leading A. / B. if caller included it
        stripped = re.sub(r"^[A-Da-d][\.．、\)）]\s*", "", opt)
        lines.append(f"  \\task {_render_inline_md_to_tex(stripped)}")
    lines.append("\\end{tasks}")
    return "\n".join(lines)


def _render_blank_vspace_tex(blank_lines: int, add_solve_prefix: bool = False) -> str:
    n = max(0, min(24, int(blank_lines)))
    if n <= 0:
        return ""
    cm = round(n * 0.56, 2)
    need_cm = round(min(cm + 1.2, 8.5), 2)
    if add_solve_prefix:
        return f"\\par\\noindent 解：\\par\\nopagebreak\\vspace*{{{cm}cm}}\n"
    return f"\\par\\nopagebreak\\vspace*{{{cm}cm}}\n"


def _build_school_latex_preamble(spec: dict[str, Any], title: str) -> str:
    margins = spec.get("margins_cm") if isinstance(spec.get("margins_cm"), dict) else {}
    top_cm = float(margins.get("top", 1.8))
    bot_cm = float(margins.get("bottom", 1.8))
    left_cm = float(margins.get("left", 1.8))
    right_cm = float(margins.get("right", 1.8))
    page_layout = str(spec.get("page_layout") or "a4_portrait").strip().lower()
    line_stretch = max(1.15, min(1.85, float(spec.get("line_spacing", 1.42)) / 1.12))
    color_mode = str(spec.get("color_mode") or "bw_print").strip().lower()
    header_text = str(spec.get("header_text") or "").strip()
    show_footer = bool(spec.get("show_page_number_footer", False))

    if page_layout == "a3_two_col":
        doc_opts = "UTF8,10.5pt,fontset=none,twocolumn"
        geom = f"a3paper,landscape,top={max(1.2, min(2.2, top_cm))}cm,bottom={max(1.4, min(2.2, bot_cm))}cm,left={max(1.4, min(2.2, left_cm))}cm,right={max(1.4, min(2.2, right_cm))}cm,columnsep=1.2cm"
        col_rule = r"\setlength{\columnseprule}{0.4pt}"
    elif page_layout == "b4_two_col":
        doc_opts = "UTF8,10.5pt,fontset=none,twocolumn"
        geom = f"b4paper,landscape,top={max(1.2, min(2.0, top_cm))}cm,bottom={max(1.3, min(2.0, bot_cm))}cm,left={max(1.3, min(2.0, left_cm))}cm,right={max(1.3, min(2.0, right_cm))}cm,columnsep=1.0cm"
        col_rule = r"\setlength{\columnseprule}{0.4pt}"
    else:
        doc_opts = "UTF8,10.5pt,fontset=none"
        geom = f"a4paper,top={top_cm:.2f}cm,bottom={bot_cm:.2f}cm,left={left_cm:.2f}cm,right={right_cm:.2f}cm"
        col_rule = ""

    if color_mode == "editorial":
        box_bg = "edupiSoft"
        box_frame = "edupiAccent"
        box_title_bg = "edupiAccent"
        box_title_fg = "white"
        sec_color = "edupiAccent"
    else:
        box_bg = "black!3"
        box_frame = "black!55"
        box_title_bg = "black!10"
        box_title_fg = "black"
        sec_color = "black"

    if header_text or show_footer:
        esc_hdr = _escape_latex_plain_chars(header_text)
        esc_title = _escape_latex_plain_chars(title[:36])
        fancy_head = (
            f"\\fancyhead[L]{{\\small {esc_hdr}}}\\fancyhead[R]{{\\small\\itshape {esc_title}}}"
            if header_text
            else ""
        )
        fancy_foot = (
            r"\fancyfoot[C]{\small 第~\thepage~页\quad 共~\pageref{LastPage}~页}"
            if show_footer
            else ""
        )
        hdr_block = f"""\\pagestyle{{fancy}}
\\fancyhf{{}}
\\renewcommand{{\\headrulewidth}}{{{'0.4pt' if header_text else '0pt'}}}
\\renewcommand{{\\footrulewidth}}{{0pt}}
{fancy_head}
{fancy_foot}"""
    else:
        hdr_block = r"\pagestyle{empty}"

    return rf"""\documentclass[{doc_opts}]{{ctexart}}
\setCJKmainfont{{Noto Serif CJK SC}}[AutoFakeBold=2.0, ItalicFont=AR PL KaitiM GB]
\setCJKsansfont{{Noto Sans CJK SC}}
\setCJKmonofont{{Noto Sans Mono CJK SC}}
\usepackage[{geom}]{{geometry}}
\usepackage{{amsmath,amssymb,mathtools}}
\usepackage{{tasks,enumitem,booktabs,tabularx,array,needspace,lastpage,fancyhdr,xcolor}}
\usepackage[skins,breakable]{{tcolorbox}}
{col_rule}
\definecolor{{edupiAccent}}{{HTML}}{{4C3575}}
\definecolor{{edupiSoft}}{{HTML}}{{F4F1FA}}
\linespread{{{line_stretch:.2f}}}
\setlength{{\parindent}}{{0pt}}
\setlength{{\parskip}}{{2pt}}
\settasks{{
  label=\Alph*.,
  label-width=1.45em,
  item-indent=1.85em,
  column-sep=0.9em,
  before-skip=2pt,
  after-item-skip=2pt,
  after-skip=4pt
}}
{hdr_block}
\newcommand{{\edupifill}}[1]{{\underline{{\hspace{{#1}}}}}}
\newcommand{{\edupisec}}[1]{{\par\needspace{{3.2\baselineskip}}\vspace{{6pt}}{{\noindent\fontsize{{11.5pt}}{{15pt}}\selectfont\bfseries\color{{{sec_color}}}#1}}\par\vspace{{3pt}}}}
\newcommand{{\edupisub}}[1]{{\par\needspace{{2.5\baselineskip}}\vspace{{4pt}}{{\noindent\bfseries #1}}\par\vspace{{2pt}}}}
\newtcolorbox{{edupibox}}[1][]{{
  enhanced,
  breakable,
  colback={box_bg},
  colframe={box_frame},
  colbacktitle={box_title_bg},
  coltitle={box_title_fg},
  fonttitle=\small\bfseries,
  title={{#1}},
  boxrule=0.55pt,
  arc=2.5pt,
  before upper=\setlength{{\parindent}}{{0pt}},
  top=5pt,
  bottom=5pt,
  left=8pt,
  right=8pt,
  before skip=5pt,
  after skip=6pt
}}
\begin{{document}}
"""


def _build_latex_title_block(spec: dict[str, Any], title: str, subtitle: str = "", meta_line: str = "", include_exam_header: bool = False) -> str:
    hs = str(spec.get("header_style") or "single_line_compact").strip().lower()
    preset = str(spec.get("preset") or "").strip().lower()
    esc_title = _render_inline_md_to_tex(title)
    esc_sub = _render_inline_md_to_tex(subtitle)
    esc_meta = _render_inline_md_to_tex(meta_line)

    if hs == "none":
        return ""
    if hs == "single_line_compact" and (include_exam_header or preset in ("homework_compact", "homework_challenge", "exam_formal")):
        lines = [
            r"\noindent{\fontsize{13.5pt}{17pt}\selectfont\bfseries " + esc_title + r"}\hfill 班级\edupifill{1.8cm}\quad 姓名\edupifill{2.2cm}\par\vspace{5pt}"
        ]
        if esc_sub:
            lines.append(r"\begin{center}\vspace{-4pt}{\small " + esc_sub + r"}\vspace{-2pt}\end{center}")
        if esc_meta and not ("姓名" in meta_line or "班级" in meta_line):
            lines.append(r"\begin{center}\vspace{-4pt}{\small " + esc_meta + r"}\vspace{-2pt}\end{center}")
        return "\n".join(lines) + "\n"
    if hs == "two_line_lesson":
        lines = [r"\begin{center}"]
        if esc_sub:
            lines.append(r"{\fontsize{12pt}{16pt}\selectfont\bfseries " + esc_sub + r"}\\[3pt]")
        lines.append(r"{\fontsize{15pt}{19pt}\selectfont\bfseries " + esc_title + r"}")
        if esc_meta and not ("姓名" in meta_line or "班级" in meta_line):
            lines.append(r"\\[3pt]{\small " + esc_meta + r"}")
        elif include_exam_header:
            lines.append(r"\\[4pt]{\normalsize 班级\edupifill{2.0cm}\qquad 姓名\edupifill{2.4cm}}")
        lines.append(r"\end{center}\vspace{-4pt}")
        return "\n".join(lines) + "\n"

    lines = [r"\begin{center}", r"{\fontsize{15pt}{19pt}\selectfont\bfseries " + esc_title + r"}"]
    if esc_sub:
        lines.append(r"\\[3pt]{\normalsize " + esc_sub + r"}")
    if esc_meta:
        lines.append(r"\\[2pt]{\small " + esc_meta + r"}")
    if include_exam_header or hs == "exam_full":
        lines.append(r"\\[4pt]{\normalsize 班级\edupifill{1.8cm}\quad 姓名\edupifill{2.2cm}\quad 学号\edupifill{1.6cm}\quad 得分\edupifill{1.6cm}}")
    lines.append(r"\end{center}\vspace{-2pt}")
    return "\n".join(lines) + "\n"


def _render_md_table_to_tex(headers: list[str], rows: list[list[str]]) -> str:
    ncols = max(len(headers), max((len(r) for r in rows), default=0))
    if ncols <= 0:
        return ""
    col_spec = "|" + "|".join([">{\\centering\\arraybackslash}X"] * ncols) + "|"
    lines = [
        r"\par\vspace{3pt}{\renewcommand{\arraystretch}{1.45}",
        f"\\noindent\\begin{{tabularx}}{{\\linewidth}}{{{col_spec}}}",
        r"\hline",
    ]
    if headers:
        hdr_cells = " & ".join(f"\\textbf{{{_render_inline_md_to_tex(headers[c] if c < len(headers) else '')}}}" for c in range(ncols))
        lines.append(hdr_cells + r" \\ \hline")
    for r in rows:
        row_cells = " & ".join(_render_inline_md_to_tex(r[c] if c < len(r) else "") for c in range(ncols))
        lines.append(row_cells + r" \\ \hline")
    lines.append(r"\end{tabularx}}\par\vspace{4pt}")
    return "\n".join(lines) + "\n"


def _markdown_block_to_tex(md_text: str, spec: dict[str, Any], is_answer_key: bool = False) -> str:
    """Convert Markdown + LaTeX into school-print XeLaTeX capturing MCQ horizontal grids, (1)(2) pairing, tcolorbox & clean vspace."""
    lines = (md_text or "").replace("\r\n", "\n").split("\n")
    out: list[str] = []
    i = 0
    section_mode = "auto"  # auto | objective | calc | essay | challenge
    no_underlines = bool(spec.get("no_essay_underlines", True)) and not is_answer_key
    add_solve = bool(spec.get("add_solve_prefix", False)) and not is_answer_key
    q_blanks = int(spec.get("question_blank_lines") or 0)
    calc_blanks = int(spec.get("calc_blank_lines") or 5)
    essay_blanks = int(spec.get("essay_blank_lines") or 6)
    chal_blanks = int(spec.get("challenge_blank_lines") or 10)

    def _next_is_blank_or_marker(idx: int) -> bool:
        k = idx
        while k < len(lines) and not lines[k].strip():
            k += 1
        if k > idx + 1:
            return True
        if k < len(lines) and (_BLANK_MARKER_TEX_RE.match(lines[k].strip()) or _STANDALONE_LINE_TEX_RE.match(lines[k].strip())):
            return True
        return False

    while i < len(lines):
        s = lines[i].strip()
        if not s:
            blank_run = 0
            while i < len(lines) and not lines[i].strip():
                blank_run += 1
                i += 1
            if not is_answer_key and blank_run >= 2:
                out.append(_render_blank_vspace_tex(blank_run, add_solve_prefix=False))
            continue

        if _PAGEBREAK_TEX_RE.match(s):
            out.append("\\newpage\n")
            i += 1
            continue

        bm = _BLANK_MARKER_TEX_RE.match(s)
        if bm:
            if not is_answer_key:
                n_str = next((g for g in bm.groups() if g), None)
                n_val = int(n_str) if n_str else max(4, essay_blanks)
                out.append(_render_blank_vspace_tex(n_val, add_solve_prefix=add_solve))
            i += 1
            continue

        if s in ("---", "***", "___") or re.match(r"^[-*_]{3,}\s*$", s):
            if no_underlines and "_" in s and len(s) >= 5:
                out.append(_render_blank_vspace_tex(1))
            i += 1
            continue

        if no_underlines and _STANDALONE_LINE_TEX_RE.match(s):
            run_u = 0
            while i < len(lines) and _STANDALONE_LINE_TEX_RE.match(lines[i].strip()):
                run_u += 1
                i += 1
            out.append(_render_blank_vspace_tex(max(run_u, 2), add_solve_prefix=add_solve))
            continue

        if no_underlines and not add_solve and re.match(r"^\s*解\s*[:：]\s*$", s):
            i += 1
            continue

        # Display math block $$...$$ spanning multiple lines
        if s.startswith("$$") and not (s.endswith("$$") and len(s) > 4):
            buf = [s[2:]]
            i += 1
            while i < len(lines):
                cur = lines[i].strip()
                if cur.endswith("$$"):
                    buf.append(cur[:-2])
                    i += 1
                    break
                buf.append(cur)
                i += 1
            inner = _polish_latex_math_inner("\n".join(buf), is_display=True)
            if inner:
                out.append(f"\\[{inner}\\]\n")
            continue

        # Markdown table -> clean print tabularx
        if s.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip()):
            hdr = [c.strip() for c in s.strip("|").split("|")]
            i += 2
            trows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                trows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            out.append(_render_md_table_to_tex(hdr, trows))
            continue

        # Blockquote > ... -> sleek tcolorbox (ideal for 【探究】【定义】【方法归纳】 in study guides!)
        if s.startswith("> "):
            q_lines = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            box_title = ""
            if q_lines and re.match(r"^\*{0,2}【[^】]{1,24}】", q_lines[0]):
                m_t = re.match(r"^\*{0,2}(【[^】]{1,24}】[^\n]{0,20}?)\*{0,2}\s*[:：]?\s*(.*)$", q_lines[0])
                if m_t:
                    box_title = _render_inline_md_to_tex(m_t.group(1))
                    rest0 = m_t.group(2).strip()
                    q_lines = ([rest0] if rest0 else []) + q_lines[1:]
            body_tex = "\\par\n".join(_render_inline_md_to_tex(ql) for ql in q_lines if ql.strip())
            if box_title:
                out.append(f"\\begin{{edupibox}}[{box_title}]\n{body_tex}\n\\end{{edupibox}}\n")
            else:
                out.append(f"\\begin{{edupibox}}\n{body_tex}\n\\end{{edupibox}}\n")
            continue

        # Section headings
        if s.startswith("## ") or s.startswith("# "):
            htxt = s.lstrip("#").strip()
            if _OBJ_SEC_KW.search(htxt):
                section_mode = "objective"
            elif _CHAL_SEC_KW.search(htxt):
                section_mode = "challenge"
            elif _CALC_SEC_KW.search(htxt):
                section_mode = "calc"
            elif _ESSAY_SEC_KW.search(htxt):
                section_mode = "essay"
            else:
                section_mode = "auto"
            out.append(f"\\edupisec{{{_render_inline_md_to_tex(htxt)}}}\n")
            i += 1
            continue

        if s.startswith("### "):
            out.append(f"\\edupisub{{{_render_inline_md_to_tex(s[4:].strip())}}}\n")
            i += 1
            continue

        if _MAJOR_SEC_TEX_RE.match(s) and len(s) <= 44:
            if _OBJ_SEC_KW.search(s):
                section_mode = "objective"
            elif _CHAL_SEC_KW.search(s):
                section_mode = "challenge"
            elif _CALC_SEC_KW.search(s):
                section_mode = "calc"
            elif _ESSAY_SEC_KW.search(s):
                section_mode = "essay"
            out.append(f"\\edupisec{{{_render_inline_md_to_tex(s)}}}\n")
            i += 1
            continue

        # Choice options block -> horizontal 4-col or 2x2 tasks grid!
        m4 = _CHOICE_INLINE_4_RE.match(s)
        if m4:
            out.append(_render_choices_tasks_tex([m4.group(1), m4.group(2), m4.group(3), m4.group(4)]) + "\n")
            if not is_answer_key:
                out.append("\\vspace{3pt}\n")
            i += 1
            continue

        m2 = _CHOICE_INLINE_2_RE.match(s)
        if m2 and m2.group(1) == "A":
            opts = [m2.group(2), m2.group(4)]
            i += 1
            j2 = i + 1 if (i < len(lines) and not lines[i].strip()) else i
            if j2 < len(lines):
                m2b = _CHOICE_INLINE_2_RE.match(lines[j2].strip())
                if m2b and m2b.group(1) == "C":
                    opts.extend([m2b.group(2), m2b.group(4)])
                    i = j2 + 1
            out.append(_render_choices_tasks_tex(opts) + "\n")
            if not is_answer_key:
                out.append("\\vspace{3pt}\n")
            continue

        mc = _CHOICE_LINE_RE.match(s)
        if mc and mc.group(1) == "A":
            opts = [mc.group(2)]
            i += 1
            while i < len(lines):
                jc = i + 1 if (not lines[i].strip()) else i
                if jc >= len(lines):
                    break
                mc2 = _CHOICE_LINE_RE.match(lines[jc].strip())
                if mc2 and mc2.group(1) != "A":
                    opts.append(mc2.group(2))
                    i = jc + 1
                else:
                    break
            out.append(_render_choices_tasks_tex(opts) + "\n")
            if not is_answer_key:
                out.append("\\vspace{3pt}\n")
            continue

        # Consecutive short (1) ... (2) ... calculation sub-items -> side-by-side 2-col tasks(2)!
        ms1 = _SUBITEM_RE.match(s)
        if ms1 and not is_answer_key and section_mode in ("calc", "auto"):
            sub_items: list[str] = []
            j = i
            while j < len(lines):
                msj = _SUBITEM_RE.match(lines[j].strip())
                if msj:
                    sub_items.append(msj.group(2).strip())
                    j += 1
                else:
                    break
            if len(sub_items) >= 2 and all(_visible_len(x) <= 44 for x in sub_items):
                i = j
                # Pair them in rows of 2 with generous clean writing space under each row!
                for k in range(0, len(sub_items), 2):
                    pair = sub_items[k : k + 2]
                    out.append("\\needspace{4.2cm}\n\\begin{tasks}[label=(\\arabic*),label-width=1.8em,item-indent=2.1em,column-sep=1.2em](2)\n")
                    for idx_p, item_txt in enumerate(pair):
                        num_lbl = k + idx_p + 1
                        out.append(f"  \\task[({num_lbl})] {_render_inline_md_to_tex(item_txt)}\n")
                    out.append("\\end{tasks}\n")
                    if not _next_is_blank_or_marker(i):
                        out.append(_render_blank_vspace_tex(max(4, calc_blanks), add_solve_prefix=add_solve))
                continue

        # Inline (1) ...    (2) ... on one line
        mpair = _SUBITEM_PAIR_INLINE_RE.match(s)
        if mpair and not is_answer_key:
            out.append("\\needspace{4.2cm}\n\\begin{tasks}[label=(\\arabic*),label-width=1.8em,item-indent=2.1em,column-sep=1.2em](2)\n")
            out.append(f"  \\task[(1)] {_render_inline_md_to_tex(mpair.group(1))}\n")
            out.append(f"  \\task[(2)] {_render_inline_md_to_tex(mpair.group(2))}\n")
            out.append("\\end{tasks}\n")
            i += 1
            if not _next_is_blank_or_marker(i):
                out.append(_render_blank_vspace_tex(max(4, calc_blanks), add_solve_prefix=add_solve))
            continue

        # Bullet item
        if re.match(r"^[-*•]\s+", s):
            btxt = re.sub(r"^[-*•]\s+", "", s)
            out.append(f"\\noindent\\hangindent=1.2em $\\cdot$\\ {_render_inline_md_to_tex(btxt)}\\par\n")
            i += 1
            continue

        # Trailing inline [[留白:N]] on same line
        inline_blanks = 0
        m_inl = re.search(
            r"\s*(?:\[\[\s*(?:留白|空行|blank)\s*[:：]?\s*(\d{1,2})\s*\]\]|[（(]\s*(?:留白|空)\s*(\d{1,2})\s*行\s*[）)])\s*$",
            s,
            re.IGNORECASE,
        )
        if m_inl and not is_answer_key:
            inline_blanks = int(m_inl.group(1) or m_inl.group(2) or "0")
            s = s[: m_inl.start()].rstrip()

        # Regular paragraph / numbered question
        is_q = bool(re.match(r"^\s*(?:\d{1,3}[\.．、\)）]|第\s*\d{1,3}\s*题)", s)) and not bool(_SUBITEM_RE.match(s))
        out.append(f"\\par\\noindent {_render_inline_md_to_tex(s)}\\par\n")
        i += 1

        if not is_answer_key:
            if inline_blanks > 0:
                out.append(_render_blank_vspace_tex(inline_blanks, add_solve_prefix=add_solve))
            elif is_q and not _next_is_blank_or_marker(i):
                # Peek past up to 2 blank lines: if options or sub-items follow, don't insert blank!
                peek = i
                skipped_empty = 0
                while peek < len(lines) and not lines[peek].strip() and skipped_empty < 2:
                    peek += 1
                    skipped_empty += 1
                nxt = lines[peek].strip() if peek < len(lines) else ""
                has_followup = bool(
                    _CHOICE_LINE_RE.match(nxt)
                    or _CHOICE_INLINE_4_RE.match(nxt)
                    or _CHOICE_INLINE_2_RE.match(nxt)
                    or _SUBITEM_RE.match(nxt)
                )
                if not has_followup:
                    has_fill = bool(re.search(r"[_\＿]{3,}|（\s{2,}）|\(\s{2,}\)", s))
                    is_obj_stem = (section_mode == "objective") or bool(_MCQ_STEM_HINT_RE.search(s))
                    if is_obj_stem:
                        if has_fill and q_blanks > 0:
                            out.append(_render_blank_vspace_tex(min(1, q_blanks)))
                        else:
                            out.append("\\vspace{3pt}\n")
                    elif section_mode == "challenge" or any(k in s for k in ("动点", "压轴", "分类讨论", "尺规作图")):
                        out.append(_render_blank_vspace_tex(chal_blanks, add_solve_prefix=add_solve))
                    elif section_mode == "calc" or re.search(r"(?:计算|解方程|解下列方程|先化简|化简求值)", s):
                        out.append(_render_blank_vspace_tex(calc_blanks, add_solve_prefix=add_solve))
                    elif section_mode == "essay" and not has_fill:
                        out.append(_render_blank_vspace_tex(essay_blanks, add_solve_prefix=add_solve))
                    elif q_blanks > 0:
                        out.append(_render_blank_vspace_tex(q_blanks))

    return "".join(out)


def markdown_to_school_latex(
    body: dict[str, Any],
    spec: dict[str, Any],
    use_edupi_class: bool = True,
    template_category: str = "",
) -> str:
    title = str(body.get("title") or "教学文档").strip()
    subtitle = str(body.get("subtitle") or "").strip()
    meta_line = str(body.get("meta_line") or "").strip()
    include_exam_header = bool(body.get("include_exam_header", False))
    md_body = str(body.get("content_markdown") or body.get("content") or "").strip()
    answer_key = str(body.get("answer_key") or "").strip()
    tpl_cat = template_category or str(body.get("template_category") or "").strip()

    class_mode = "legacy"
    if use_edupi_class and _find_edupi_latex_template_dir():
        head_tex, class_mode = _build_edupi_class_header(
            spec, title, subtitle, meta_line, include_exam_header, template_category=tpl_cat
        )
        parts = [head_tex, _markdown_block_to_tex(md_body, spec, is_answer_key=False)]
    else:
        parts = [
            _build_school_latex_preamble(spec, title),
            _build_latex_title_block(spec, title, subtitle, meta_line, include_exam_header),
            _markdown_block_to_tex(md_body, spec, is_answer_key=False),
        ]
    if answer_key:
        parts.append("\n\\newpage\n")
        if class_mode in ("exam", "handout"):
            parts.append("\\begin{center}{\\zihao{-3}\\sffamily\\bfseries\\color{EduPrimary}参考答案与解析}\\end{center}\\vspace{2pt}{\\color{EduRule}\\hrule height 0.6pt}\\vspace{6pt}\n")
        else:
            parts.append("\\begin{center}{\\fontsize{14pt}{18pt}\\selectfont\\bfseries 参考答案与解析}\\end{center}\\vspace{2pt}\n")
        parts.append(_markdown_block_to_tex(answer_key, spec, is_answer_key=True))
    parts.append("\n\\end{document}\n")
    return "".join(parts)


_FILL_SLOT_RE = re.compile(r"_{2,}|＿{2,}|（\s{1,}）|\(\s{1,}\)|\\fillin|\\hblank|\\underline\{\s*\\hspace")
_OPEN_SOLVE_STEM_RE = re.compile(
    r"(?:解方程|解不等式|解下列|解这个方程|先化简.{0,8}求值|化简并求值|化简求值|计算\s*[:：]|"
    r"求(?:原方程|该方程|此方程|方程|.{0,12}?)(?:正确的解|的解|的值|的取值范围|的度数|的面积|的周长|的长度|的长|坐标|解析式|代数式)|"
    r"求证|证明|说明理由|是否正确|请改正|写出.{0,6}过程|错解|漏乘|列方程解)"
)


def _effective_question_kind(
    raw_kind: str,
    stem: str,
    options: list[str] | None = None,
    sub_items: list[str] | None = None,
) -> str:
    """Prevent open-ended solve/diagnostic questions from being misclassified as blank-less `fill`."""
    k = (raw_kind or "essay").strip().lower()
    if options:
        return "choice"
    if sub_items and k in ("choice", "fill"):
        return "essay"
    st = (stem or "").strip()
    if k in ("fill", "choice") and st and not _FILL_SLOT_RE.search(st):
        if _OPEN_SOLVE_STEM_RE.search(st):
            return "calc" if re.match(r"^(?:（[^）]{1,8}）|\([^)]{1,8}\))?\s*(?:解方程|计算|化简)\s*[:：]", st) else "essay"
    return k


def _find_edupi_latex_template_dir() -> str:
    """Locate directory containing the teacher's personal edupi-exam.cls / edupi-handout.cls / edupi-common.sty."""
    candidates = [
        os.environ.get("EDUPI_LATEX_TEMPLATES_DIR", "").strip(),
        "/srv/edupi-doc-studio/latex-templates",
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "latex_templates"),
        os.path.expanduser("~/.agents/skills/edu-latex-studio/templates"),
    ]
    for c in candidates:
        if (
            c
            and os.path.isfile(os.path.join(c, "edupi-common.sty"))
            and os.path.isfile(os.path.join(c, "edupi-exam.cls"))
            and os.path.isfile(os.path.join(c, "edupi-handout.cls"))
        ):
            return c
    return ""


def _parse_exam_meta_fields(title: str, subtitle: str, meta_line: str) -> dict[str, str]:
    hay = f"{title} {subtitle} {meta_line}"
    dur_m = re.search(r"(?:限时|建议用时|考试时间|时间)\s*[:：]?\s*(\d{1,3})\s*分钟", hay)
    score_m = re.search(r"(?:满分|总分)\s*[:：]?\s*(\d{1,3})\s*分", hay)
    grade_m = re.search(r"([七八九一二三四五六高初][年级上下册]{1,4})", hay)
    edition_m = re.search(r"(北师大版|人教版|苏科版|浙教版|沪科版|华师大版|湘教版|冀教版)", hay)
    chap_m = re.search(r"(第[一二三四五六七八九十\d]+章[^\s·　|，,]{0,18})", hay)
    date_m = re.search(r"(\d{4}[-年/.]\d{1,2}[-月/.]\d{1,2}日?|\d{1,2}月\d{1,2}日)", hay)
    return {
        "duration": dur_m.group(1) if dur_m else "",
        "totalscore": score_m.group(1) if score_m else "",
        "grade": grade_m.group(1) if grade_m else "",
        "edition": edition_m.group(1) if edition_m else "",
        "chapter": chap_m.group(1) if chap_m else "",
        "date": date_m.group(1) if date_m else "",
    }


def _build_edupi_class_header(
    spec: dict[str, Any],
    title: str,
    subtitle: str,
    meta_line: str,
    include_exam_header: bool,
    template_category: str = "",
) -> tuple[str, str]:
    """Build preamble + masthead using the teacher's personal `edupi-handout.cls` or `edupi-exam.cls`.

    Returns `(preamble_and_head_tex, mode)` where `mode` is `'handout'` or `'exam'`.
    """
    preset = str(spec.get("preset") or "").strip().lower()
    cat = (template_category or "").strip().lower()
    is_handout = (cat == "study_guide") or preset in ("study_guide_lesson", "project_study_guide")
    is_a3 = str(spec.get("page_layout") or "a4_portrait").strip().lower() == "a3_two_col"
    color_opt = "color" if str(spec.get("color_mode") or "bw_print").strip().lower() == "editorial" else "mono"
    mf = _parse_exam_meta_fields(title, subtitle, meta_line)
    t_tex = _escape_latex_plain_chars(title)
    sub_tex = _escape_latex_plain_chars(subtitle or meta_line)
    grade_tex = _escape_latex_plain_chars(mf["grade"])
    edition_tex = _escape_latex_plain_chars(mf["edition"])
    chapter_tex = _escape_latex_plain_chars(mf["chapter"])
    date_tex = _escape_latex_plain_chars(mf["date"])

    # Clean box & subheading aliases using EduPi class theme colors (respects mono/color automatically)
    shared_helpers = r"""
\newtcolorbox{edupibox}[1][探究与归纳]{%
  enhanced, breakable,
  colback=EduTint, colframe=EduRule,
  boxrule=0.5pt, leftrule=2.5pt,
  borderline west={2.5pt}{0pt}{EduPrimary},
  arc=1.5pt, left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=5pt, after skip=6pt,
  fonttitle=\sffamily\bfseries\small,
  coltitle=EduPrimary,
  attach title to upper={\par\vspace{2pt}},
  title={#1},
}
\newcommand{\edupisub}[1]{%
  \par\vspace{5pt}\needspace{2\baselineskip}\noindent{\sffamily\bfseries\color{EduPrimary}#1}\par\vspace{2pt}%
}
\providecommand{\edupifill}[1]{\underline{\hspace*{#1}}}
\setlength{\parskip}{0pt}
\setlength{\parindent}{0pt}
"""

    if is_handout:
        lesson_code = "项目式学案" if preset == "project_study_guide" else "导学案"
        preamble = (
            f"\\documentclass[student,{color_opt}]{{edupi-handout}}\n"
            f"\\edupisetup{{\n"
            f"  school     = {{}},\n"
            f"  term       = {{}},\n"
            f"  grade      = {{{grade_tex}}},\n"
            f"  subject    = {{数学}},\n"
            f"  edition    = {{{edition_tex}}},\n"
            f"  chapter    = {{{chapter_tex or sub_tex}}},\n"
            f"  lesson     = {{{t_tex}}},\n"
            f"  lessoncode = {{{lesson_code}}},\n"
            f"  author     = {{}},\n"
            f"  date       = {{{date_tex}}},\n"
            f"  studentbar = {'true' if include_exam_header else 'false'},\n"
            f"}}\n"
            f"{shared_helpers}\n"
            f"\\providecommand{{\\edupisec}}[1]{{\\handoutsec{{#1}}}}\n"
            f"\\begin{{document}}\n"
            f"\\makehandouthead\n"
        )
        return preamble, "handout"

    # Exam / Mini-quiz / Homework via edupi-exam.cls (A3 2-col w/ sealline OR A4 single-col w/ student bar)
    size_opt = "a3" if is_a3 else "a4"
    seal_opt = "sealline" if is_a3 else "nosealline"
    show_notice = "true" if (cat == "exam" or preset == "exam_formal") and is_a3 else "false"
    margins = spec.get("margins_cm") if isinstance(spec.get("margins_cm"), dict) else {}
    top_cm = float(margins.get("top") or (1.7 if not is_a3 else 1.6))
    bot_cm = float(margins.get("bottom") or (1.7 if not is_a3 else 1.6))
    left_cm = float(margins.get("left") or (1.8 if not is_a3 else 1.6))
    right_cm = float(margins.get("right") or (1.8 if not is_a3 else 1.6))
    geom_override = (
        ""
        if is_a3
        else f"\\AtBeginDocument{{\\newgeometry{{paper=a4paper,top={max(1.2, min(2.6, top_cm)):.2f}cm,bottom={max(1.2, min(2.6, bot_cm)):.2f}cm,left={max(1.2, min(2.5, left_cm)):.2f}cm,right={max(1.2, min(2.5, right_cm)):.2f}cm,headheight=12pt,footskip=9mm}}}}\n"
    )
    preamble = (
        f"\\documentclass[{size_opt},student,{color_opt},{seal_opt}]{{edupi-exam}}\n"
        f"\\usepackage{{tasks}}\n"
        f"\\usepackage{{needspace}}\n"
        f"\\settasks{{label=\\Alph*.,label-width=1.4em,item-indent=1.6em,column-sep=1.0em,after-item-skip=2pt,before-skip=2pt,after-skip=3pt}}\n"
        f"\\exammeta{{\n"
        f"  school     = {{}},\n"
        f"  term       = {{}},\n"
        f"  title      = {{{t_tex}}},\n"
        f"  subtitle   = {{{sub_tex}}},\n"
        f"  grade      = {{{grade_tex}}},\n"
        f"  subject    = {{数学}},\n"
        f"  duration   = {{{_escape_latex_plain_chars(mf['duration'])}}},\n"
        f"  totalscore = {{{_escape_latex_plain_chars(mf['totalscore'])}}},\n"
        f"  shownotice = {show_notice},\n"
        f"}}\n"
        f"{geom_override}"
        f"{shared_helpers}\n"
        f"\\providecommand{{\\edupisec}}[1]{{\\exampart{{#1}}{{}}}}\n"
        f"\\linespread{{{max(1.18, min(1.48, float(spec.get('line_spacing') or 1.38) * 0.92)):.2f}}}\\selectfont\n"
        f"\\begin{{document}}\n"
        f"\\makeexamhead\n"
    )
    return preamble, "exam"


def structured_plan_to_school_latex(
    plan: dict[str, Any],
    spec: dict[str, Any],
    blank_scale: float = 1.0,
    use_edupi_class: bool = True,
    template_category: str = "",
) -> str:
    """Render a verified structured teaching document directly into publication-grade XeLaTeX.

    Prefers the teacher's personal `edupi-handout.cls` / `edupi-exam.cls` when installed,
    and cleanly supports `use_edupi_class=False` as a zero-dependency `ctexart` fallback.
    """
    title = str(plan.get("title") or "数学教学文档").strip()
    subtitle = str(plan.get("subtitle") or "").strip()
    meta_line = str(plan.get("meta_line") or "").strip()
    include_exam_header = bool(plan.get("include_exam_header", True))
    add_solve = bool(spec.get("add_solve_prefix", False))
    q_blanks = int(spec.get("question_blank_lines") or 0)
    default_calc = int(spec.get("calc_blank_lines") or 5)
    default_essay = int(spec.get("essay_blank_lines") or 6)
    default_chal = int(spec.get("challenge_blank_lines") or 10)

    class_mode = "legacy"
    if use_edupi_class and _find_edupi_latex_template_dir():
        head_tex, class_mode = _build_edupi_class_header(
            spec, title, subtitle, meta_line, include_exam_header, template_category=template_category
        )
        parts = [head_tex]
    else:
        parts = [
            _build_school_latex_preamble(spec, title),
            _build_latex_title_block(spec, title, subtitle, meta_line, include_exam_header),
        ]

    sections = plan.get("sections") if isinstance(plan.get("sections"), list) else []
    answer_lines: list[str] = []
    global_q_num = 1
    sec_badge_idx = 0

    for sec in sections:
        if not isinstance(sec, dict):
            continue
        heading = str(sec.get("heading") or "").strip()
        if re.match(r"^(?:[一二三四五六七八九十]+[、.．]\s*)?(?:参考答案|参考答案与解析|答案与解析|标准答案|答案)\s*$", heading):
            continue
        if heading:
            sec_badge_idx += 1
            if class_mode == "handout":
                parts.append(f"\\handoutsec[{sec_badge_idx:02d}]{{{_render_inline_md_to_tex(heading)}}}\n")
            elif class_mode == "exam":
                hm = re.match(r"^([^（(]{1,28}?)\s*[（(]([^）)]{1,48})[）)]\s*$", heading)
                if hm:
                    parts.append(f"\\exampart{{{_render_inline_md_to_tex(hm.group(1).strip())}}}{{{_render_inline_md_to_tex(hm.group(2).strip())}}}\n")
                else:
                    parts.append(f"\\exampart{{{_render_inline_md_to_tex(heading)}}}{{}}\n")
            else:
                parts.append(f"\\edupisec{{{_render_inline_md_to_tex(heading)}}}\n")
        sec_answer_lines: list[str] = []

        # Optional tcolorbox intro / definition / inquiry box (study-guide essence!)
        box = sec.get("box")
        if isinstance(box, dict) and str(box.get("content") or "").strip():
            btitle = _render_inline_md_to_tex(str(box.get("title") or "探究与归纳").strip())
            bcontent = "\\par\n".join(
                _render_inline_md_to_tex(ln)
                for ln in str(box.get("content") or "").splitlines()
                if ln.strip()
            )
            parts.append(f"\\begin{{edupibox}}[{btitle}]\n{bcontent}\n\\end{{edupibox}}\n")

        # Optional analysis table (e.g. 5.3 study-guide 列表分析表)
        tbl = sec.get("table")
        if isinstance(tbl, dict) and (tbl.get("headers") or tbl.get("rows")):
            headers = [str(x) for x in (tbl.get("headers") or [])]
            rows = [[str(c) for c in r] for r in (tbl.get("rows") or []) if isinstance(r, list)]
            parts.append(_render_md_table_to_tex(headers, rows))

        items = sec.get("items") if isinstance(sec.get("items"), list) else []
        # Detect consecutive single calculation items in a calc section -> auto pair into side-by-side 2-col rows!
        idx = 0
        while idx < len(items):
            it = items[idx]
            if not isinstance(it, dict):
                idx += 1
                continue
            num_val = str(it.get("num") or global_q_num).strip()
            stem = str(it.get("stem") or "").strip()
            sub_items = [str(x).strip() for x in (it.get("sub_items") or []) if str(x).strip()] if isinstance(it.get("sub_items"), list) else []
            options = [str(x).strip() for x in (it.get("options") or []) if str(x).strip()] if isinstance(it.get("options"), list) else []
            kind = _effective_question_kind(str(it.get("kind") or "essay"), stem, options, sub_items)
            ans = str(it.get("answer") or "").strip()
            sol = str(it.get("solution") or "").strip()
            raw_blanks = it.get("blank_lines")

            # Auto-pair consecutive standalone short calculation/equation items side-by-side (teacher's signature homework style!)
            if (
                kind == "calc"
                and not sub_items
                and not options
                and _visible_len(stem) <= 46
                and idx + 1 < len(items)
                and isinstance(items[idx + 1], dict)
                and _effective_question_kind(
                    str(items[idx + 1].get("kind") or ""),
                    str(items[idx + 1].get("stem") or ""),
                    items[idx + 1].get("options") if isinstance(items[idx + 1].get("options"), list) else None,
                    items[idx + 1].get("sub_items") if isinstance(items[idx + 1].get("sub_items"), list) else None,
                ) == "calc"
                and not items[idx + 1].get("sub_items")
                and not items[idx + 1].get("options")
                and _visible_len(str(items[idx + 1].get("stem") or "")) <= 46
            ):
                it2 = items[idx + 1]
                num2 = str(it2.get("num") or (global_q_num + 1)).strip()
                stem2 = str(it2.get("stem") or "").strip()
                b1 = int(raw_blanks) if isinstance(raw_blanks, (int, float)) and raw_blanks > 0 else default_calc
                b2 = int(it2.get("blank_lines")) if isinstance(it2.get("blank_lines"), (int, float)) and it2.get("blank_lines") > 0 else default_calc
                row_blanks = max(4, int(round(max(b1, b2) * blank_scale)))

                parts.append("\\needspace{4.5cm}\n\\begin{tasks}[label-width=1.9em,item-indent=2.2em,column-sep=1.2em](2)\n")
                parts.append(f"  \\task[{num_val}.] {_render_inline_md_to_tex(stem)}\n")
                parts.append(f"  \\task[{num2}.] {_render_inline_md_to_tex(stem2)}\n")
                parts.append("\\end{tasks}\n")
                parts.append(_render_blank_vspace_tex(row_blanks, add_solve_prefix=add_solve))

                ans2 = str(it2.get("answer") or "").strip()
                sol2 = str(it2.get("solution") or "").strip()
                if ans or sol:
                    sec_answer_lines.append(f"\\noindent\\textbf{{{num_val}.}} {_render_inline_md_to_tex(ans)}" + (f"　{_render_inline_md_to_tex(sol)}" if sol and sol != ans else "") + r"\par")
                if ans2 or sol2:
                    sec_answer_lines.append(f"\\noindent\\textbf{{{num2}.}} {_render_inline_md_to_tex(ans2)}" + (f"　{_render_inline_md_to_tex(sol2)}" if sol2 and sol2 != ans2 else "") + r"\par")
                global_q_num += 2
                idx += 2
                continue

            # Regular single question
            if kind == "inquiry" and str(it.get("box_title") or "").strip():
                bt = _render_inline_md_to_tex(str(it.get("box_title")).strip())
                parts.append(f"\\begin{{edupibox}}[{bt}]\n{_render_inline_md_to_tex(stem)}\n\\end{{edupibox}}\n")
            else:
                parts.append(f"\\par\\needspace{{3.2\\baselineskip}}\\noindent\\textbf{{{_escape_latex_plain_chars(num_val)}.}} {_render_inline_md_to_tex(stem)}\\par\n")

            if options:
                parts.append(_render_choices_tasks_tex(options) + "\n")
                parts.append("\\vspace{3pt}\n")
            elif sub_items:
                if kind in ("calc", "calc_pair") and all(_visible_len(x) <= 44 for x in sub_items):
                    b_cnt = int(raw_blanks) if isinstance(raw_blanks, (int, float)) and raw_blanks > 0 else default_calc
                    b_cnt = max(4, int(round(b_cnt * blank_scale)))
                    for k in range(0, len(sub_items), 2):
                        pair = sub_items[k : k + 2]
                        parts.append("\\needspace{4.2cm}\n\\begin{tasks}[label=(\\arabic*),label-width=1.8em,item-indent=2.1em,column-sep=1.2em](2)\n")
                        for off, stxt in enumerate(pair):
                            parts.append(f"  \\task[({k + off + 1})] {_render_inline_md_to_tex(stxt)}\n")
                        parts.append("\\end{tasks}\n")
                        parts.append(_render_blank_vspace_tex(b_cnt, add_solve_prefix=add_solve))
                else:
                    for off, stxt in enumerate(sub_items, start=1):
                        parts.append(f"\\noindent\\hspace*{{1.2em}}({off}) {_render_inline_md_to_tex(stxt)}\\par\n")
                    base_b = default_chal if (kind == "challenge" or len(sub_items) >= 3) else default_essay
                    b_cnt = int(raw_blanks) if isinstance(raw_blanks, (int, float)) and raw_blanks > 0 else base_b
                    parts.append(_render_blank_vspace_tex(max(4, int(round(b_cnt * blank_scale))), add_solve_prefix=add_solve))
            else:
                if kind == "choice":
                    parts.append("\\vspace{3pt}\n")
                elif kind == "fill":
                    if q_blanks > 0:
                        parts.append(_render_blank_vspace_tex(min(1, q_blanks)))
                else:
                    base_b = default_calc if kind == "calc" else (default_chal if kind == "challenge" else default_essay)
                    b_cnt = int(raw_blanks) if isinstance(raw_blanks, (int, float)) and raw_blanks >= 3 else base_b
                    parts.append(_render_blank_vspace_tex(max(4, int(round(b_cnt * blank_scale))), add_solve_prefix=add_solve))

            if ans or sol:
                ans_text = _render_inline_md_to_tex(ans)
                sol_text = _render_inline_md_to_tex(sol) if (sol and sol != ans) else ""
                sec_answer_lines.append(
                    f"\\noindent\\textbf{{{_escape_latex_plain_chars(num_val)}.}} "
                    + (f"{ans_text}　" if ans_text else "")
                    + sol_text
                    + r"\par"
                )
            global_q_num += 1
            idx += 1

        if sec_answer_lines:
            if heading:
                answer_lines.append(f"\\edupisub{{{_render_inline_md_to_tex(heading)}}}")
            answer_lines.extend(sec_answer_lines)

    if answer_lines and spec.get("include_answers", True) is not False:
        parts.append("\n\\newpage\n")
        if class_mode in ("exam", "handout"):
            parts.append("\\begin{center}{\\zihao{-3}\\sffamily\\bfseries\\color{EduPrimary}参考答案与解析}\\end{center}\\vspace{2pt}{\\color{EduRule}\\hrule height 0.6pt}\\vspace{6pt}\n")
        else:
            parts.append("\\begin{center}{\\fontsize{14pt}{18pt}\\selectfont\\bfseries 参考答案与解析}\\end{center}\\vspace{2pt}\n")
        parts.append("\n".join(answer_lines) + "\n")

    parts.append("\n\\end{document}\n")
    return "".join(parts)


def structured_plan_to_markdown(plan: dict[str, Any], spec: dict[str, Any] | None = None) -> tuple[str, str]:
    """Convert structured plan to (content_markdown, answer_key) for Word export."""
    md_lines: list[str] = []
    ans_lines: list[str] = []
    global_q = 1
    sp = spec if isinstance(spec, dict) else {}
    default_calc = int(sp.get("calc_blank_lines") or 5)
    default_essay = int(sp.get("essay_blank_lines") or 6)
    default_chal = int(sp.get("challenge_blank_lines") or 9)
    q_blanks = int(sp.get("question_blank_lines") or 0)
    for sec in (plan.get("sections") or []):
        if not isinstance(sec, dict):
            continue
        heading = str(sec.get("heading") or "").strip()
        if re.match(r"^(?:[一二三四五六七八九十]+[、.．]\s*)?(?:参考答案|参考答案与解析|答案与解析|标准答案|答案)\s*$", heading):
            continue
        if heading:
            md_lines.append(f"## {heading}")
        sec_ans_lines: list[str] = []
        box = sec.get("box")
        if isinstance(box, dict) and str(box.get("content") or "").strip():
            bt = str(box.get("title") or "探究与归纳").strip()
            md_lines.append(f"> **{bt}**")
            for bl in str(box.get("content") or "").splitlines():
                if bl.strip():
                    md_lines.append(f"> {bl.strip()}")
        tbl = sec.get("table")
        if isinstance(tbl, dict) and tbl.get("headers"):
            hdrs = [str(x) for x in tbl.get("headers", [])]
            md_lines.append("| " + " | ".join(hdrs) + " |")
            md_lines.append("| " + " | ".join(["---"] * len(hdrs)) + " |")
            for r in (tbl.get("rows") or []):
                if isinstance(r, list):
                    md_lines.append("| " + " | ".join(str(c) for c in r) + " |")
        for it in (sec.get("items") or []):
            if not isinstance(it, dict):
                continue
            num = str(it.get("num") or global_q).strip()
            stem = str(it.get("stem") or "").strip()
            opts = [str(x).strip() for x in (it.get("options") or []) if str(x).strip()] if isinstance(it.get("options"), list) else []
            subs = [str(x).strip() for x in (it.get("sub_items") or []) if str(x).strip()] if isinstance(it.get("sub_items"), list) else []
            kind = _effective_question_kind(str(it.get("kind") or "essay"), stem, opts, subs)
            md_lines.append(f"{num}. {stem}")
            if opts:
                opt_prefix_pat = r"^[A-Da-d][\\.．、\\)）]\\s*"
                md_lines.append("   ".join(f"{chr(65 + k)}. {re.sub(opt_prefix_pat, '', o)}" for k, o in enumerate(opts[:4])))
            for k, sb in enumerate(subs, start=1):
                md_lines.append(f"({k}) {sb}")
            bl = it.get("blank_lines")
            if kind not in ("choice", "fill"):
                base_b = default_calc if kind == "calc" else (default_chal if kind == "challenge" else default_essay)
                b_n = int(bl) if isinstance(bl, (int, float)) and bl >= 3 else base_b
                md_lines.append(f"[[留白:{b_n}]]")
            elif kind == "fill" and q_blanks > 0:
                md_lines.append(f"[[留白:{min(1, q_blanks)}]]")
            ans = str(it.get("answer") or "").strip()
            sol = str(it.get("solution") or "").strip()
            if ans or sol:
                sec_ans_lines.append(f"{num}. {ans}" + (f"　{sol}" if sol and sol != ans else ""))
            global_q += 1
        if sec_ans_lines:
            if heading:
                ans_lines.append(f"### {heading}")
            ans_lines.extend(sec_ans_lines)
    return "\n".join(md_lines), "\n".join(ans_lines)


def _extract_xelatex_error_snippet(log_text: str) -> str:
    lines = (log_text or "").splitlines()
    hits = []
    for idx, ln in enumerate(lines):
        if ln.startswith("!") or re.match(r"^l\.\d+\s", ln):
            hits.append("\n".join(lines[idx : min(len(lines), idx + 3)]))
            if len(hits) >= 3:
                break
    return "\n---\n".join(hits)[:900] if hits else "\n".join(lines[-20:])[:900]


def compile_xelatex_pdf(
    tex_source: str,
    timeout_sec: float = 40.0,
    macros: list[str] | None = None,
) -> dict[str, Any]:
    """Compile a XeLaTeX document safely under XELATEX_LOCK with -no-shell-escape."""
    if not has_xelatex_support():
        return {"ok": False, "error": "xelatex binary not installed"}

    safe_tex = _sanitize_user_latex_source(tex_source or "")
    if r"\documentclass" not in safe_tex:
        return {"ok": False, "error": "Missing \\documentclass in TeX source"}

    active_macros = [m for m in (macros or []) if m in _ALLOWED_OVERRIDE_MACROS]
    if active_macros:
        macro_prefix = "".join(f"\\def\\{m}{{1}}\n" for m in active_macros)
        dc_idx = safe_tex.find(r"\documentclass")
        safe_tex = safe_tex[:dc_idx] + macro_prefix + safe_tex[dc_idx:]

    need_two_pass = (
        (r"\pageref{LastPage}" in safe_tex)
        or (r"\tableofcontents" in safe_tex)
        or ("{edupi-exam}" in safe_tex)
        or ("{edupi-handout}" in safe_tex)
        or ("{edupi-lessonplan}" in safe_tex)
    )
    run_env = os.environ.copy()
    run_env["openin_any"] = "p"
    run_env["openout_any"] = "p"
    tpl_dir = _find_edupi_latex_template_dir()
    if tpl_dir:
        prev_ti = run_env.get("TEXINPUTS", "")
        run_env["TEXINPUTS"] = f"{tpl_dir}:{prev_ti}" if prev_ti else f"{tpl_dir}:"
    t0 = time.time()

    with XELATEX_LOCK:
        with tempfile.TemporaryDirectory(prefix="edupi_tex_") as td:
            tex_path = os.path.join(td, "doc.tex")
            pdf_path = os.path.join(td, "doc.pdf")
            log_path = os.path.join(td, "doc.log")
            with open(tex_path, "w", encoding="utf-8") as f:
                f.write(safe_tex)

            passes = 2 if need_two_pass else 1
            last_stdout = ""
            for p_idx in range(passes):
                try:
                    proc = subprocess.run(
                        ["xelatex", "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "doc.tex"],
                        cwd=td,
                        env=run_env,
                        capture_output=True,
                        text=True,
                        timeout=timeout_sec,
                    )
                    last_stdout = proc.stdout or ""
                    if proc.returncode != 0 or not os.path.exists(pdf_path):
                        log_txt = ""
                        if os.path.exists(log_path):
                            with open(log_path, "r", encoding="utf-8", errors="ignore") as lf:
                                log_txt = lf.read()
                        return {
                            "ok": False,
                            "error": _extract_xelatex_error_snippet(log_txt or last_stdout),
                            "ms": int((time.time() - t0) * 1000),
                        }
                except subprocess.TimeoutExpired:
                    return {"ok": False, "error": f"XeLaTeX compile timed out after {timeout_sec}s", "ms": int((time.time() - t0) * 1000)}

            with open(pdf_path, "rb") as pf:
                pdf_bytes = pf.read()
            log_txt = ""
            if os.path.exists(log_path):
                with open(log_path, "r", encoding="utf-8", errors="ignore") as lf:
                    log_txt = lf.read()

            overfull_cnt = len(re.findall(r"Overfull \\hbox", log_txt))
            page_m = re.search(r"Output written on doc\.pdf \((\d+) page", log_txt)
            page_count = int(page_m.group(1)) if page_m else 1

            return {
                "ok": True,
                "pdf_bytes": pdf_bytes,
                "page_count": page_count,
                "overfull_count": overfull_cnt,
                "tex_source": safe_tex,
                "ms": int((time.time() - t0) * 1000),
            }


def compile_latex_studio_variants(
    tex_source: str,
    *,
    mode: str | None = None,
    mono: bool | None = None,
    paper: str | None = None,
    timeout_sec: float = 48.0,
    llm_cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compile personal `edupi-exam` / `edupi-handout` / `edupi-lessonplan` (or generic) XeLaTeX into 1–2 PDF variants."""
    t0 = time.time()
    src = (tex_source or "").strip()
    doc_class = _detect_latex_doc_class(src)
    if not src or r"\documentclass" not in src or r"\begin{document}" not in src:
        return {
            "ok": False,
            "error": "LaTeX 源码必须包含 \\documentclass 与 \\begin{document}",
            "doc_class": doc_class,
            "repaired": False,
            "ms": int((time.time() - t0) * 1000),
        }

    lesson_check = check_lessonplan_durations(src) if doc_class == "edupi-lessonplan" else None

    base_macros: list[str] = []
    if doc_class in ("edupi-exam", "edupi-handout", "edupi-lessonplan"):
        if mono is True:
            base_macros.append("EduPiForceMono")
        elif mono is False:
            base_macros.append("EduPiForceColor")
    if doc_class == "edupi-exam":
        p_norm = (paper or "").strip().lower()
        if p_norm == "a3":
            base_macros.append("EduPiForceAThree")
        elif p_norm == "a4":
            base_macros.append("EduPiForceAFour")

    if doc_class in ("edupi-exam", "edupi-handout"):
        eff_mode = (mode or "both").strip().lower()
        if eff_mode not in ("both", "student", "teacher", "raw"):
            eff_mode = "both"
        if eff_mode == "both":
            variant_specs = [
                ("student", "学生版", ["EduPiForceStudent", *base_macros]),
                ("teacher", "教师解析版", ["EduPiForceTeacher", *base_macros]),
            ]
        elif eff_mode == "student":
            variant_specs = [("student", "学生版", ["EduPiForceStudent", *base_macros])]
        elif eff_mode == "teacher":
            variant_specs = [("teacher", "教师解析版", ["EduPiForceTeacher", *base_macros])]
        else:
            variant_specs = [("raw", "", list(base_macros))]
    else:
        eff_mode = "raw"
        variant_specs = [("raw", "", list(base_macros))]

    current_tex = src
    repaired = False
    variants_out: list[dict[str, Any]] = []

    for idx, (v_key, v_label, v_macros) in enumerate(variant_specs):
        comp = compile_xelatex_pdf(current_tex, timeout_sec=timeout_sec, macros=v_macros)
        if not comp.get("ok") and idx == 0 and isinstance(llm_cfg, dict) and str(llm_cfg.get("api_key") or "").strip():
            err_msg = str(comp.get("error") or "")
            log.warning("compile_latex_studio_variants(%s) first compile failed, attempting 1-pass LLM repair: %s", doc_class, err_msg[:200])
            try:
                fix_obj = _call_llm_json(
                    llm_cfg,
                    (
                        "你是 XeLaTeX 排版修复专家。根据编译错误修复 TeX 语法问题（例如未转义 % & _ #、花括号不闭合、未知宏、误用未安装的 fontawesome5）。"
                        "必须保留原 \\documentclass 与全部题目/教学内容，禁止删除环境或引入 \\input/\\write18/fontawesome5。"
                        "只返回严格 JSON：{\"fixed_tex\": \"完整修复后的 XeLaTeX 源码\"}。"
                    ),
                    f"【编译错误】\n{err_msg}\n\n【原 TeX 源码】\n{current_tex}",
                    max_tokens=8192,
                    temperature=0.05,
                    timeout_sec=50.0,
                )
                fixed = fix_obj.get("fixed_tex") if isinstance(fix_obj, dict) else None
                if isinstance(fixed, str) and r"\documentclass" in fixed and r"\begin{document}" in fixed:
                    retry_comp = compile_xelatex_pdf(fixed, timeout_sec=timeout_sec, macros=v_macros)
                    if retry_comp.get("ok"):
                        current_tex = fixed
                        comp = retry_comp
                        repaired = True
                        if doc_class == "edupi-lessonplan":
                            lesson_check = check_lessonplan_durations(current_tex)
            except Exception as exc:
                log.warning("compile_latex_studio_variants LLM repair failed: %s", exc)

        if not comp.get("ok"):
            err_txt = str(comp.get("error") or "XeLaTeX compile failed")
            if "fontawesome" in err_txt.lower():
                err_txt += "\n[提示] 云端 TeX Live 未安装 fontawesome5，请移除该宏包并改用 TikZ 或 Unicode 符号。"
            return {
                "ok": False,
                "error": err_txt,
                "failed_variant": v_key,
                "doc_class": doc_class,
                "mode": eff_mode,
                "repaired": repaired,
                "lesson_check": lesson_check,
                "ms": int((time.time() - t0) * 1000),
            }

        variants_out.append({
            "key": v_key,
            "label": v_label,
            "macros": v_macros,
            "pdf_bytes": comp["pdf_bytes"],
            "page_count": int(comp.get("page_count") or 1),
            "overfull_count": int(comp.get("overfull_count") or 0),
            "ms": int(comp.get("ms") or 0),
        })

    return {
        "ok": True,
        "doc_class": doc_class,
        "mode": eff_mode,
        "mono": mono,
        "paper": paper,
        "repaired": repaired,
        "lesson_check": lesson_check,
        "variants": variants_out,
        "ms": int((time.time() - t0) * 1000),
    }


def render_pdf_pages_png(pdf_bytes: bytes, max_pages: int = 3, dpi: int = 110) -> list[bytes]:
    """Render first N pages of a PDF to PNG bytes using pdftoppm for Visual Critic inspection."""
    if not has_pdftoppm_support() or not pdf_bytes:
        return []
    with tempfile.TemporaryDirectory(prefix="edupi_pdfpng_") as td:
        pdf_path = os.path.join(td, "in.pdf")
        out_prefix = os.path.join(td, "page")
        with open(pdf_path, "wb") as f:
            f.write(pdf_bytes)
        try:
            subprocess.run(
                ["pdftoppm", "-png", "-r", str(dpi), "-f", "1", "-l", str(max_pages), pdf_path, out_prefix],
                cwd=td,
                capture_output=True,
                timeout=25,
                check=True,
            )
            pngs: list[bytes] = []
            for fn in sorted(os.listdir(td)):
                if fn.startswith("page-") and fn.endswith(".png"):
                    with open(os.path.join(td, fn), "rb") as pf:
                        pngs.append(pf.read())
            return pngs
        except Exception as exc:
            log.warning("pdftoppm render failed: %s", exc)
            return []


# ============================================================================
# 3. 4-Agent Teaching-Doc Orchestration Workflow (NDJSON Streaming)
# ============================================================================

def _repair_latex_json_string(raw: str) -> str:
    """Protect LaTeX single backslashes inside JSON strings before json.loads().

    Prevents both JSONDecodeError on \\dfrac/\\sqrt/\\pm/\\cdot and silent corruption of
    \\frac -> form-feed, \\times -> tab, \\right -> CR, \\neq -> newline, \\bar -> backspace.
    """
    out: list[str] = []
    in_str = False
    i = 0
    n = len(raw)
    _LATEX_PREFIXES = {
        "f": ("rac", "orall", "lat"),
        "t": ("imes", "ext", "heta", "riangle", "an", "o ", "o\\", "op", "au"),
        "r": ("ight", "ho", "m ", "m{"),
        "b": ("egin", "ar", "eta", "ig", "inom", "oldsymbol", "oxed", "ullet", "ot"),
        "n": ("eq", "ot", "abla", "mid", "u "),
    }
    while i < n:
        ch = raw[i]
        if not in_str:
            out.append(ch)
            if ch == '"':
                in_str = True
            i += 1
            continue
        if ch == '"':
            out.append(ch)
            in_str = False
            i += 1
            continue
        if ch == "\\" and i + 1 < n:
            nxt = raw[i + 1]
            if nxt == "\\":
                out.append("\\\\")
                i += 2
                continue
            if nxt in ('"', "/"):
                out.append("\\" + nxt)
                i += 2
                continue
            if nxt == "u" and i + 5 < n and all(c in "0123456789abcdefABCDEF" for c in raw[i + 2 : i + 6]):
                out.append(raw[i : i + 6])
                i += 6
                continue
            if nxt in _LATEX_PREFIXES:
                rest = raw[i + 2 : i + 14]
                if any(rest.startswith(p) for p in _LATEX_PREFIXES[nxt]):
                    out.append("\\\\" + nxt)
                    i += 2
                    continue
                out.append("\\" + nxt)
                i += 2
                continue
            # Any other single backslash (\d, \s, \p, \c, \l, \o, \g, \i, \a, \m, etc.) is LaTeX!
            out.append("\\\\" + nxt)
            i += 2
            continue
        if ch in ("\n", "\r"):
            out.append("\\n" if ch == "\n" else "")
            i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def _try_parse_llm_json(raw_text: str) -> dict[str, Any]:
    raw = (raw_text or "").strip()
    raw = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.IGNORECASE)
    raw = re.sub(r"\s*```$", "", raw).strip()
    s_idx = raw.find("{")
    e_idx = raw.rfind("}")
    if s_idx >= 0 and e_idx > s_idx:
        raw = raw[s_idx : e_idx + 1]
    no_trailing = re.sub(r",\s*([}\]])", r"\1", raw)
    candidates = [
        _repair_latex_json_string(no_trailing),
        _repair_latex_json_string(raw),
        no_trailing,
        raw,
    ]
    last_err: Exception | None = None
    for cand in candidates:
        try:
            parsed = json.loads(cand, strict=False)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError as exc:
            last_err = exc
    assert last_err is not None
    raise last_err


def _call_llm_json(
    llm_cfg: dict[str, Any],
    system_prompt: str,
    user_content: Any,
    max_tokens: int = 4096,
    temperature: float = 0.2,
    timeout_sec: float = 55.0,
) -> dict[str, Any]:
    base_url = str(llm_cfg.get("base_url") or "").rstrip("/")
    api_key = str(llm_cfg.get("api_key") or "").strip()
    model_id = str(llm_cfg.get("model_id") or "").strip()
    if not base_url or not api_key or not model_id:
        raise ValueError("缺少云端模型配置（base_url / api_key / model_id）")

    model_l = model_id.lower()
    base_l = base_url.lower()
    use_qwen_disable = ("qwen" in model_l) or ("qianwen" in base_l) or ("dashscope" in base_l)
    use_thinking_obj_disable = (
        (("deepseek" in model_l or "deepseek" in base_l) and ("reasoner" not in model_l))
        or any(k in model_l or k in base_l for k in ("glm", "doubao", "volces", "ark", "moonshot", "kimi"))
    )
    allow_thinking_ctrl = use_qwen_disable or use_thinking_obj_disable
    allow_response_format = True
    cur_max_tokens = int(max_tokens)
    json_failures = 0
    transient_retries = 0
    last_json_err: Exception | None = None

    for attempt in range(4):
        sys_msg = (
            system_prompt
            if json_failures == 0
            else (
                system_prompt
                + "\n\n【严格 JSON 校验补正】你上一次输出存在 JSON 语法错误。请只输出单个合法 JSON 对象：中文引号一律用「」或“”，禁止在字符串值内使用未转义的英文双引号 \"，所有 LaTeX 反斜杠必须双写为 \\\\，严禁尾逗号或 Markdown 代码围栏。"
            )
        )
        payload: dict[str, Any] = {
            "model": model_id,
            "temperature": temperature if json_failures == 0 else min(temperature, 0.12),
            "max_tokens": cur_max_tokens,
            "messages": [
                {"role": "system", "content": sys_msg},
                {"role": "user", "content": user_content},
            ],
        }
        if allow_response_format:
            payload["response_format"] = {"type": "json_object"}
        if allow_thinking_ctrl:
            if use_qwen_disable:
                payload["enable_thinking"] = False
            elif use_thinking_obj_disable:
                payload["thinking"] = {"type": "disabled"}

        req = urllib.request.Request(
            f"{base_url}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "EduPi-Cloud-Runtime/2.0",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as herr:
            err_body = ""
            try:
                err_body = herr.read().decode("utf-8", errors="ignore")[:240]
            except Exception:
                pass
            if herr.code == 400 and (allow_thinking_ctrl or allow_response_format) and attempt < 3:
                err_l = err_body.lower()
                if allow_response_format and "response_format" in err_l and "thinking" not in err_l:
                    allow_response_format = False
                elif allow_thinking_ctrl and "thinking" in err_l and "response_format" not in err_l:
                    allow_thinking_ctrl = False
                    cur_max_tokens = max(cur_max_tokens, 16384)
                else:
                    if allow_thinking_ctrl:
                        cur_max_tokens = max(cur_max_tokens, 16384)
                    allow_thinking_ctrl = False
                    allow_response_format = False
                log.warning(
                    "LLM HTTP 400 (%s); retrying with thinking_ctrl=%s response_format=%s max_tokens=%d: %s",
                    model_id, allow_thinking_ctrl, allow_response_format, cur_max_tokens, err_body[:160],
                )
                continue
            if herr.code in (502, 503, 504) and transient_retries == 0 and attempt < 3:
                transient_retries += 1
                log.warning("LLM HTTP %s (%s), retrying once", herr.code, model_id)
                time.sleep(1.5)
                continue
            raise RuntimeError(f"LLM HTTP {herr.code} ({model_id}): {err_body}") from herr

        choice0 = (data.get("choices") or [{}])[0] if isinstance(data, dict) else {}
        msg0 = choice0.get("message") if isinstance(choice0, dict) else {}
        if not isinstance(msg0, dict):
            msg0 = {}
        raw_content = msg0.get("content")
        if isinstance(raw_content, list):
            raw = "".join(
                str(part.get("text") or "") if isinstance(part, dict) else str(part or "")
                for part in raw_content
            ).strip()
        else:
            raw = str(raw_content or "").strip()
        reasoning_raw = str(msg0.get("reasoning_content") or "").strip()
        finish_reason = str(choice0.get("finish_reason") or "") if isinstance(choice0, dict) else ""
        if not raw and reasoning_raw:
            try:
                salvaged = _try_parse_llm_json(reasoning_raw)
                if isinstance(salvaged, dict) and any(
                    k in salvaged for k in ("sections", "layers", "parts", "items", "questions", "fixed_tex", "pass")
                ):
                    log.warning("LLM content empty (finish=%s); salvaged structured JSON from reasoning_content", finish_reason)
                    return salvaged
            except Exception:
                pass
        try:
            return _try_parse_llm_json(raw)
        except json.JSONDecodeError as jerr:
            last_json_err = jerr
            json_failures += 1
            if json_failures == 1 and attempt < 3:
                log.warning(
                    "LLM JSON parse failed on attempt 1 (%s, raw_len=%d, reasoning_len=%d, finish=%s), retrying once",
                    jerr, len(raw), len(reasoning_raw), finish_reason,
                )
                if finish_reason == "length":
                    if len(raw) == 0 and len(reasoning_raw) > 0:
                        cur_max_tokens = min(16384, max(cur_max_tokens * 2, 12000))
                    elif cur_max_tokens < 16384:
                        cur_max_tokens = min(16384, max(cur_max_tokens + 2048, 8192))
                continue
            raise
    raise last_json_err or RuntimeError("LLM JSON 解析失败")


def _normalize_plan_sections(plan: Any) -> dict[str, Any]:
    """Normalize alternate planner JSON shapes (layers/parts/groups/questions) into canonical sections[].items[]."""
    if not isinstance(plan, dict):
        return {"sections": []}
    out = dict(plan)
    raw_secs = out.get("sections")
    if not isinstance(raw_secs, list) or len(raw_secs) == 0:
        for alt_key in ("layers", "parts", "groups", "modules", "blocks"):
            cand = out.get(alt_key)
            if isinstance(cand, list) and len(cand) > 0:
                raw_secs = cand
                break
    if (not isinstance(raw_secs, list) or len(raw_secs) == 0):
        for top_items_key in ("items", "questions", "problems", "exercises"):
            cand_items = out.get(top_items_key)
            if isinstance(cand_items, list) and len(cand_items) > 0:
                raw_secs = [{"heading": str(out.get("section_heading") or "一、练习题"), "items": cand_items}]
                break

    norm_secs: list[dict[str, Any]] = []
    if isinstance(raw_secs, list):
        for sec in raw_secs:
            if not isinstance(sec, dict):
                continue
            sc = dict(sec)
            if not sc.get("heading"):
                sc["heading"] = str(sc.get("title") or sc.get("name") or sc.get("layer") or "").strip()
            items = sc.get("items")
            if not isinstance(items, list) or len(items) == 0:
                for ik in ("questions", "problems", "exercises"):
                    ci = sc.get(ik)
                    if isinstance(ci, list) and len(ci) > 0:
                        items = ci
                        break
            clean_items: list[dict[str, Any]] = []
            if isinstance(items, list):
                for it in items:
                    if isinstance(it, dict):
                        stem = str(it.get("stem") or it.get("question") or it.get("content") or it.get("text") or "").strip()
                        subs = [x for x in (it.get("sub_items") or []) if str(x or "").strip()] if isinstance(it.get("sub_items"), list) else []
                        if stem or subs:
                            it_c = dict(it)
                            if not it_c.get("stem") and stem:
                                it_c["stem"] = stem
                            clean_items.append(it_c)
                    elif isinstance(it, str) and it.strip():
                        clean_items.append({"kind": "essay", "stem": it.strip(), "blank_lines": 5})
            sc["items"] = clean_items
            box = sc.get("box")
            has_box = isinstance(box, dict) and bool(str(box.get("content") or "").strip())
            tbl = sc.get("table")
            has_tbl = isinstance(tbl, dict) and isinstance(tbl.get("rows"), list) and len(tbl["rows"]) > 0
            has_text = bool(str(sc.get("content") or sc.get("intro") or "").strip())
            if clean_items or has_box or has_tbl or has_text:
                norm_secs.append(sc)
    out["sections"] = norm_secs
    return out


def _count_plan_content(plan: dict[str, Any] | None) -> tuple[int, int, int]:
    """Return (section_count, item_count, non_item_block_count) for a normalized plan."""
    if not isinstance(plan, dict):
        return 0, 0, 0
    secs = [s for s in (plan.get("sections") or []) if isinstance(s, dict)]
    items = 0
    extras = 0
    for s in secs:
        items += len([it for it in (s.get("items") or []) if isinstance(it, dict)])
        box = s.get("box")
        if isinstance(box, dict) and str(box.get("content") or "").strip():
            extras += 1
        tbl = s.get("table")
        if isinstance(tbl, dict) and isinstance(tbl.get("rows"), list) and len(tbl["rows"]) > 0:
            extras += 1
        if str(s.get("content") or s.get("intro") or "").strip():
            extras += 1
    return len(secs), items, extras


def _tex_body_content_len(tex_source: str) -> int:
    """Estimate visible body characters after \\begin{document}, excluding title/exam header boilerplate."""
    if not tex_source:
        return 0
    m = re.search(r"\\begin\{document\}([\s\S]*?)\\end\{document\}", tex_source)
    body = m.group(1) if m else tex_source
    body = re.sub(r"(?<!\\)%[^\n]*", "", body)
    # Remove common masthead macros emitted even when 0 questions exist
    body = re.sub(r"\\(?:maketitle|EduPiExamHead|EduPiHandoutHead|thispagestyle|pagestyle|newpage|clearpage|vspace\*?|hspace\*?|noindent|par|medskip|bigskip|smallskip)\b(?:\[[^\]]*\])?(?:\{[^{}]*\})*", "", body)
    body = re.sub(r"\\begin\{center\}[\s\S]{0,400}?\\end\{center\}", "", body, count=1)
    body = re.sub(r"班级\s*[：:＿_ ]*|姓名\s*[：:＿_ ]*|学号\s*[：:＿_ ]*|得分\s*[：:＿_ ]*|日期\s*[：:＿_ ]*|时长\s*[：:＿_ ]*", "", body)
    body = re.sub(r"\\[a-zA-Z]+\*?(?:\[[^\]]*\])?", "", body)
    body = re.sub(r"[\s{}\[\]~\\&$^_]+", "", body)
    return len(body)


_SYMPY_VERIFY_PRELUDE = """def edupi_solutions_equivalent(sol_d, claim_m, var_names, syms):
    loc = {vn: s_obj for vn, s_obj in zip(var_names, syms)}
    sd = {s_obj: sp.sympify(sol_d[s_obj] if s_obj in sol_d else sol_d[vn], loc) for vn, s_obj in zip(var_names, syms)}
    cm = {vn: sp.sympify(claim_m[vn] if vn in claim_m else claim_m[s_obj], loc) for vn, s_obj in zip(var_names, syms)}
    if all(sp.simplify(sd[s_obj] - cm[vn]) == 0 for vn, s_obj in zip(var_names, syms)):
        return True
    sol_free = set().union(*(v.free_symbols for v in sd.values()))
    claim_free = set().union(*(v.free_symbols for v in cm.values()))
    if not sol_free or len(sol_free) != len(claim_free):
        return False
    if not all(s.name in cm for s in sol_free) or not all(s in sd for s in claim_free):
        return False
    c_for_s = {s: cm[s.name] for s in sol_free}
    s_for_c = {s: sd[s] for s in claim_free}
    fwd_ok = all(sp.simplify(sd[s_obj].subs(c_for_s) - cm[vn]) == 0 for vn, s_obj in zip(var_names, syms))
    bwd_ok = all(sp.simplify(cm[vn].subs(s_for_c) - sd[s_obj]) == 0 for vn, s_obj in zip(var_names, syms))
    return bool(fwd_ok and bwd_ok)

def edupi_norm_nonzero_factors(exprs, free_syms):
    out = set()
    for expr in exprs:
        e = sp.sympify(expr)
        try:
            num, _ = sp.fraction(sp.together(sp.simplify(e)))
            if not num.free_symbols:
                continue
            _, factors = sp.factor_list(num)
            for fac, _mult in factors:
                if not fac.free_symbols:
                    continue
                try:
                    out.add(str(sp.Poly(fac, *free_syms).monic().as_expr()))
                except Exception:
                    out.add(str(sp.simplify(fac)))
        except Exception:
            if e.free_symbols:
                out.add(str(sp.simplify(e)))
    return frozenset(out)"""


def edupi_solutions_equivalent(sol_d: dict, claim_m: dict, var_names: list[str] | tuple[str, ...], syms: list | tuple) -> bool:
    """Mutual inverse reparameterization check for parametric system solutions (ported from EduPi Core 56b31cab)."""
    import sympy as sp

    loc = {vn: s_obj for vn, s_obj in zip(var_names, syms)}
    sd = {s_obj: sp.sympify(sol_d[s_obj] if s_obj in sol_d else sol_d[vn], loc) for vn, s_obj in zip(var_names, syms)}
    cm = {vn: sp.sympify(claim_m[vn] if vn in claim_m else claim_m[s_obj], loc) for vn, s_obj in zip(var_names, syms)}
    if all(sp.simplify(sd[s_obj] - cm[vn]) == 0 for vn, s_obj in zip(var_names, syms)):
        return True
    sol_free = set().union(*(v.free_symbols for v in sd.values()))
    claim_free = set().union(*(v.free_symbols for v in cm.values()))
    if not sol_free or len(sol_free) != len(claim_free):
        return False
    if not all(s.name in cm for s in sol_free) or not all(s in sd for s in claim_free):
        return False
    c_for_s = {s: cm[s.name] for s in sol_free}
    s_for_c = {s: sd[s] for s in claim_free}
    fwd_ok = all(sp.simplify(sd[s_obj].subs(c_for_s) - cm[vn]) == 0 for vn, s_obj in zip(var_names, syms))
    bwd_ok = all(sp.simplify(cm[vn].subs(s_for_c) - sd[s_obj]) == 0 for vn, s_obj in zip(var_names, syms))
    return bool(fwd_ok and bwd_ok)


def edupi_norm_nonzero_factors(exprs, free_syms) -> frozenset[str]:
    """Normalize non-constant polynomial factors modulo nonzero scalars (ported from EduPi Core 7aa7846e)."""
    import sympy as sp

    out: set[str] = set()
    for expr in exprs:
        e = sp.sympify(expr)
        try:
            num, _ = sp.fraction(sp.together(sp.simplify(e)))
            if not num.free_symbols:
                continue
            _, factors = sp.factor_list(num)
            for fac, _mult in factors:
                if not fac.free_symbols:
                    continue
                try:
                    out.add(str(sp.Poly(fac, *free_syms).monic().as_expr()))
                except Exception:
                    out.add(str(sp.simplify(fac)))
        except Exception:
            if e.free_symbols:
                out.add(str(sp.simplify(e)))
    return frozenset(out)


def _try_import_sympy():
    try:
        import sympy as sp
        return sp
    except Exception:
        return None


def _latex_atom_to_sympy_str(raw: str) -> str:
    """Convert common inline math LaTeX into a SymPy-parseable expression string."""
    s = (raw or "").strip()
    if not s:
        return ""
    s = s.replace("$$", "").replace("$", "").replace(r"\(", "").replace(r"\)", "").replace(r"\[", "").replace(r"\]", "")
    s = s.replace("−", "-").replace("×", "*").replace("·", "*").replace("÷", "/")
    s = re.sub(r"^\s*(?:参考答案|答案|答|原式|解)\s*[:：]\s*", "", s)
    s = re.sub(r"^\s*[A-Za-z](?:_\{?\d+\}?)?\s*=\s*", "", s)
    s = re.sub(r"\\(?:left|right|big|Big|bigg|Bigg|quad|qquad|,|;|:|!)\b", "", s)
    s = re.sub(r"\\[,;:!]", "", s)
    s = s.replace(r"\cdot", "*").replace(r"\times", "*").replace(r"\div", "/").replace(r"\pi", "pi")
    s = s.replace(r"\infty", "oo")
    s = re.sub(r"\\(?:mathrm|text|mathbf|mathit)\{([^{}]*)\}", r"\1", s)
    # Expand \frac / \dfrac / \tfrac recursively
    for _ in range(8):
        m = re.search(r"\\(?:d?frac|tfrac|cfrac)\s*", s)
        if not m:
            break
        num, p1 = _extract_braced(s, m.end())
        while p1 < len(s) and s[p1].isspace():
            p1 += 1
        den, p2 = _extract_braced(s, p1)
        s = s[: m.start()] + f"(({num})/({den}))" + s[p2:]
    # Expand \sqrt[n]{x} and \sqrt{x}
    for _ in range(6):
        m = re.search(r"\\sqrt(?:\[([^\]]+)\])?\s*", s)
        if not m:
            break
        deg = (m.group(1) or "").strip()
        inner, p1 = _extract_braced(s, m.end())
        rep = f"(({inner})**(1/({deg})))" if deg else f"sqrt({inner})"
        s = s[: m.start()] + rep + s[p1:]
    # Convert ^{...} and ^x to **(...)
    for _ in range(8):
        m = re.search(r"\^\s*\{", s)
        if not m:
            break
        exp_part, p1 = _extract_braced(s, m.end() - 1)
        s = s[: m.start()] + f"**({exp_part})" + s[p1:]
    s = re.sub(r"\^\s*(-?[A-Za-z0-9])", r"**(\1)", s)
    s = re.sub(r"\\(sin|cos|tan|cot|sec|csc|log|ln|exp|abs)\b", r"\1", s)
    s = s.replace(r"\{", "{").replace(r"\}", "}")
    s = s.replace("{", "(").replace("}", ")")
    # Insert implicit multiplication: 2x -> 2*x, 2( -> 2*(, )( -> )*(, )x -> )*x, x( -> x*( (non-func)
    s = re.sub(r"(\d)\s*([A-Za-z(])", r"\1*\2", s)
    s = re.sub(r"\)\s*\(", ")*(", s)
    s = re.sub(r"\)\s*([A-Za-z0-9])", r")*\1", s)
    s = re.sub(r"\b(?!sqrt|sin|cos|tan|cot|sec|csc|log|ln|exp|abs|pi|oo)([A-Za-z])\s*\(", r"\1*(", s)
    return s.strip()


def _parse_fraction_str(raw: str):
    from fractions import Fraction

    s = _latex_atom_to_sympy_str(raw).replace(" ", "")
    if not s:
        return None
    # Strip redundant outer parens & unary minus outside balanced parens (e.g. `-(2)`, `-((3)/(4))`)
    sign_mult = 1
    for _ in range(8):
        if s.startswith("+"):
            s = s[1:]
        elif s.startswith("-") and len(s) > 2 and _omml_is_balanced_group(s[1:]) and s[1] == "(" and s[-1] == ")":
            sign_mult *= -1
            s = s[2:-1]
        elif _omml_is_balanced_group(s) and s.startswith("(") and s.endswith(")"):
            s = s[1:-1]
        else:
            break
    m_frac = re.fullmatch(r"(-?)\(?(-?\d+)\)?/\(?(-?\d+)\)?", s)
    if m_frac:
        sign = -sign_mult if m_frac.group(1) == "-" else sign_mult
        num, den = int(m_frac.group(2)), int(m_frac.group(3))
        if den == 0:
            return None
        return Fraction(sign * num, den)
    if re.fullmatch(r"-?\d+(?:\.\d+)?", s):
        try:
            return sign_mult * Fraction(s)
        except Exception:
            return None
    return None


def _parse_sympy_expr_safe(raw: str):
    sp = _try_import_sympy()
    if sp is None:
        return None
    s = _latex_atom_to_sympy_str(raw)
    if not s or re.search(r"[\u4e00-\u9fff\\=<>]", s):
        return None
    try:
        expr = sp.sympify(s)
        if isinstance(expr, (sp.Basic, int, float)):
            return sp.sympify(expr)
    except Exception:
        return None
    return None


def _exprs_equal(raw_a: str, raw_b: str) -> bool | None:
    """Return True/False when both atoms parse deterministically, else None."""
    fa = _parse_fraction_str(raw_a)
    fb = _parse_fraction_str(raw_b)
    if fa is not None and fb is not None:
        return fa == fb
    sp = _try_import_sympy()
    if sp is not None:
        ea = _parse_sympy_expr_safe(raw_a)
        eb = _parse_sympy_expr_safe(raw_b)
        if ea is not None and eb is not None:
            try:
                return bool(sp.simplify(ea - eb) == 0)
            except Exception:
                return None
    return None


def _split_multi_roots(raw: str) -> list[str] | None:
    """Parse list/set/comma/semicolon-separated multiple roots (e.g. `[-2, 3]`, `{-2, 3}`, `x_1=-2, x_2=3`)."""
    s = (raw or "").strip()
    if not s:
        return None
    s_clean = s.replace("$$", "").replace("$", "").strip()
    m_pm = re.fullmatch(r"(?:[A-Za-z]\s*=\s*)?(?:\\pm|±)\s*(.+)", s_clean)
    if m_pm and m_pm.group(1).strip():
        atom = m_pm.group(1).strip()
        return [f"-({atom})", atom]
    s_clean = re.sub(r"^\s*FiniteSet\((.*)\)\s*$", r"\1", s_clean)
    s_clean = s_clean.replace(r"\{", "{").replace(r"\}", "}")
    has_container = (
        (s_clean.startswith("[") and s_clean.endswith("]"))
        or (s_clean.startswith("{") and s_clean.endswith("}"))
    )
    if has_container:
        inner = s_clean[1:-1].strip()
        # Exclude dict solutions like `{x: 2, y: 3}`
        if ":" in inner:
            return None
        if not inner:
            return []
        parts = [p.strip() for p in re.split(r"[,，;；、]", inner) if p.strip()]
        return parts
    if re.search(r"[,，;；、]|\s*(?:或|和)\s*", s_clean):
        parts = [p.strip() for p in re.split(r"(?:[,，;；、]|\\;|\\quad|\s+(?:或|和|and|or)\s+|[或和])", s_clean) if p.strip()]
        if len(parts) >= 2:
            return parts
    return None


def _root_sets_equal(roots_a: list[str], roots_b: list[str]) -> bool | None:
    if len(roots_a) != len(roots_b):
        return False
    used = [False] * len(roots_b)
    for ra in roots_a:
        matched = False
        saw_unknown = False
        for j, rb in enumerate(roots_b):
            if used[j]:
                continue
            eq = _exprs_equal(ra, rb)
            if eq is True:
                used[j] = True
                matched = True
                break
            if eq is None:
                saw_unknown = True
        if not matched:
            return None if saw_unknown else False
    return True


def _format_scalar_latex(raw: str) -> str:
    fr = _parse_fraction_str(raw)
    if fr is not None:
        if fr.denominator == 1:
            return str(fr.numerator)
        if fr.numerator < 0:
            return f"-\\dfrac{{{-fr.numerator}}}{{{fr.denominator}}}"
        return f"\\dfrac{{{fr.numerator}}}{{{fr.denominator}}}"
    sp = _try_import_sympy()
    if sp is not None:
        ex = _parse_sympy_expr_safe(raw)
        if ex is not None:
            return sp.latex(ex).replace(r"\frac", r"\dfrac")
    return raw.strip()


def _parse_dict_solution(raw: str) -> dict[str, str] | None:
    s = (raw or "").strip().replace("$", "")
    m = re.fullmatch(r"\{\s*(.+)\s*\}", s)
    if m and ":" in m.group(1):
        out: dict[str, str] = {}
        for part in m.group(1).split(","):
            if ":" not in part:
                return None
            k, v = part.split(":", 1)
            k_clean = k.strip().strip("'\"")
            if not re.fullmatch(r"[A-Za-z]\w*", k_clean):
                return None
            out[k_clean] = v.strip()
        return out or None
    # Parse `x = 1 - y, y = y` or `x = 2, y = -1`
    pairs = re.findall(r"([A-Za-z])\s*=\s*([^,，;；]+)", s)
    if len(pairs) >= 2:
        return {k.strip(): v.strip() for k, v in pairs}
    return None


def _extract_claimed_fractions(claimed: str) -> list:
    from fractions import Fraction

    s = (claimed or "").replace("−", "-")
    for _ in range(8):
        m = re.search(r"(-?)\s*\\(?:d?frac|tfrac|cfrac)\s*", s)
        if not m:
            break
        num, p1 = _extract_braced(s, m.end())
        while p1 < len(s) and s[p1].isspace():
            p1 += 1
        den, p2 = _extract_braced(s, p1)
        s = s[: m.start()] + f" {m.group(1)}{num.strip()}/{den.strip()} " + s[p2:]
    out = []
    for tok in re.findall(r"-?\d+(?:/-?\d+|\.\d+)?", s):
        try:
            if "/" in tok:
                n_s, d_s = tok.split("/", 1)
                if int(d_s) != 0:
                    out.append(Fraction(int(n_s), int(d_s)))
            else:
                out.append(Fraction(tok))
        except Exception:
            continue
    return out


def reconcile_sympy_answer(it_obj: dict[str, Any], computed: str) -> tuple[str, str | None]:
    """Compare SymPy `computed` result against `it_obj['answer']` (and `options` for choice questions).

    Returns `(status, note)` where status is one of:
      - `"matched"`: claimed answer matches computed ground truth
      - `"repaired"`: `it_obj["answer"]` was updated in-place to match computed ground truth
      - `"option_mismatch"`: choice question computed answer matches NO option (requires manual review)
      - `"unchecked"`: computed output format could not be safely auto-reconciled
    """
    comp = str(computed or "").strip()
    claimed = str(it_obj.get("answer") or "").strip()
    kind = str(it_obj.get("kind") or "").strip().lower()
    stem = str(it_obj.get("stem") or "")
    if not comp or comp == "None":
        return "unchecked", None

    # 1. Choice questions (A / B / C / D)
    if kind == "choice":
        m_claim = re.search(r"\b([A-D])\b", claimed.upper())
        claimed_letter = m_claim.group(1) if m_claim else ""
        comp_upper = comp.strip("'\"").strip().upper()
        if comp_upper in ("A", "B", "C", "D"):
            if claimed_letter == comp_upper:
                return "matched", None
            it_obj["answer"] = comp_upper
            return "repaired", f"已自动修正答案：{claimed or '空'} → {comp_upper}"
        options = it_obj.get("options") if isinstance(it_obj.get("options"), list) else []
        if options:
            letters = [chr(ord("A") + i) for i in range(min(len(options), 6))]
            comp_roots = _split_multi_roots(comp)
            matched_letters: list[str] = []
            for letter, opt_raw in zip(letters, options):
                opt_clean = re.sub(r"^\s*[A-F][\.．、\)）]\s*", "", str(opt_raw or "").strip())
                eq = None
                if comp_roots is not None:
                    opt_roots = _split_multi_roots(opt_clean)
                    if opt_roots is not None:
                        eq = _root_sets_equal(comp_roots, opt_roots)
                    elif len(comp_roots) == 1:
                        eq = _exprs_equal(comp_roots[0], opt_clean)
                else:
                    eq = _exprs_equal(comp, opt_clean)
                if eq is True:
                    matched_letters.append(letter)
            if len(matched_letters) == 1:
                hit = matched_letters[0]
                if claimed_letter == hit:
                    return "matched", None
                it_obj["answer"] = hit
                return "repaired", f"已自动修正答案：{claimed or '空'} → {hit}（计算值={comp}）"
            if len(matched_letters) == 0:
                return "option_mismatch", f"计算结果 {comp} 未匹配任何选项（待人工复核）"
        return "unchecked", None

    # 2. Dict / parametric system solutions (e.g. `{x: 1 - y, y: y}` vs `x = x, y = 1 - x`)
    comp_dict = _parse_dict_solution(comp)
    if comp_dict is not None:
        sp = _try_import_sympy()
        claim_dict = _parse_dict_solution(claimed)
        if sp is not None and claim_dict is not None and set(comp_dict.keys()) == set(claim_dict.keys()):
            vnames = sorted(comp_dict.keys())
            syms = [sp.Symbol(v) for v in vnames]
            try:
                sol_map = {s: _latex_atom_to_sympy_str(comp_dict[v]) for v, s in zip(vnames, syms)}
                clm_map = {v: _latex_atom_to_sympy_str(claim_dict[v]) for v in vnames}
                if edupi_solutions_equivalent(sol_map, clm_map, vnames, syms):
                    return "matched", None
                tex_pairs = r",\; ".join(f"{v} = {_format_scalar_latex(comp_dict[v])}" for v in vnames)
                it_obj["answer"] = f"${tex_pairs}$"
                return "repaired", f"已自动修正答案：{claimed} → {comp}"
            except Exception:
                return "unchecked", None
        return "unchecked", None

    # 3. Multiple roots (e.g. `[-2, 3]`, `{-2, 3}`, `-2, 3`, `-2; 3`)
    comp_roots = _split_multi_roots(comp)
    if comp_roots is not None:
        if len(comp_roots) == 1:
            comp = comp_roots[0]
        elif len(comp_roots) >= 2:
            claim_roots = _split_multi_roots(claimed)
            if claim_roots is not None:
                eq_set = _root_sets_equal(comp_roots, claim_roots)
                if eq_set is True:
                    return "matched", None
                if eq_set is False:
                    is_eq_q = kind == "calc" or ("方程" in stem) or bool(re.search(r"x\s*(?:_\{?1\}?)?\s*=", claimed))
                    if is_eq_q:
                        tex_roots = r",\; ".join(f"x_{{{i+1}}} = {_format_scalar_latex(r)}" for i, r in enumerate(comp_roots))
                    else:
                        tex_roots = r",\; ".join(_format_scalar_latex(r) for r in comp_roots)
                    it_obj["answer"] = f"${tex_roots}$"
                    return "repaired", f"已自动修正答案：{claimed} → {comp}"
                return "unchecked", None
            # Claimed only gave a single root when SymPy found multiple roots
            if _parse_fraction_str(claimed) is not None or _parse_sympy_expr_safe(claimed) is not None:
                is_eq_q = kind == "calc" or ("方程" in stem) or bool(re.search(r"x\s*=", claimed))
                if is_eq_q:
                    tex_roots = r",\; ".join(f"x_{{{i+1}}} = {_format_scalar_latex(r)}" for i, r in enumerate(comp_roots))
                else:
                    tex_roots = r",\; ".join(_format_scalar_latex(r) for r in comp_roots)
                it_obj["answer"] = f"${tex_roots}$"
                return "repaired", f"已自动修正答案：{claimed} → {comp}"
            return "unchecked", None

    # 4. Single int / fraction
    comp_frac = _parse_fraction_str(comp)
    if comp_frac is not None:
        claimed_fracs = _extract_claimed_fractions(claimed)
        if comp_frac in claimed_fracs:
            return "matched", None
        if not it_obj.get("sub_items"):
            tex_val = _format_scalar_latex(comp)
            needs_x = (kind == "calc" and ("=" in stem or "方程" in stem)) or ("方程" in stem) or bool(re.search(r"\bx\s*=", claimed))
            tex_ans = f"$x = {tex_val}$" if needs_x else f"${tex_val}$"
            it_obj["answer"] = tex_ans
            return "repaired", f"已自动修正答案：{claimed or '空'} → {comp}"
        return "unchecked", None

    # 5. Symbolic expression equivalence via sp.simplify
    sp = _try_import_sympy()
    if sp is not None:
        comp_expr = _parse_sympy_expr_safe(comp)
        claim_expr = _parse_sympy_expr_safe(claimed)
        if comp_expr is not None and claim_expr is not None:
            try:
                if sp.simplify(comp_expr - claim_expr) == 0:
                    return "matched", None
                m_pref = re.match(r"^\s*\$?\s*([A-Za-z]\s*=\s*)", claimed)
                pref = m_pref.group(1) if m_pref else ""
                tex_val = sp.latex(comp_expr).replace(r"\frac", r"\dfrac")
                it_obj["answer"] = f"${pref}{tex_val}$"
                return "repaired", f"已自动修正答案：{claimed} → {comp}"
            except Exception:
                return "unchecked", None

    return "unchecked", None


def build_verifier_summary(
    total_items: int,
    total_chk: int,
    passed_cnt: int,
    failed_cnt: int,
    repaired_answers: int,
) -> tuple[str, str]:
    """Produce honest verifier summary & handoff labels without overclaiming unverified items."""
    total_items = max(0, int(total_items))
    total_chk = max(0, int(total_chk))
    passed_cnt = max(0, min(int(passed_cnt), total_items if total_items > 0 else int(passed_cnt)))
    failed_cnt = max(0, int(failed_cnt))
    repaired_answers = max(0, int(repaired_answers))
    unverified_count = max(0, total_items - passed_cnt)
    missing_script_cnt = max(0, total_items - total_chk)

    if total_items == 0:
        return "未检测到可验算题目（待人工复核）", "0 题待复核"

    if unverified_count == 0 and failed_cnt == 0:
        if repaired_answers > 0:
            return f"已自动验算 {passed_cnt}/{total_items} 题，自动修正 {repaired_answers} 处", f"{passed_cnt}/{total_items} 题已验算"
        return f"已自动验算 {passed_cnt}/{total_items} 题，全部验算一致", f"{passed_cnt}/{total_items} 题已验算"

    parts = [f"已自动验算 {passed_cnt}/{total_items} 题"]
    if repaired_answers > 0:
        parts.append(f"自动修正 {repaired_answers} 处")
    if missing_script_cnt > 0 and failed_cnt > 0:
        parts.append(f"另有 {missing_script_cnt} 题未提供验算脚本、{failed_cnt} 题验算未通过（待人工复核）")
    elif missing_script_cnt > 0:
        parts.append(f"另有 {missing_script_cnt} 题未提供验算脚本（待人工复核）")
    else:
        parts.append(f"另有 {max(failed_cnt, unverified_count)} 题验算未通过（待人工复核）")

    handoff = f"{passed_cnt}/{total_items} 题已验算" if passed_cnt > 0 else f"0/{total_items} 题待复核"
    return "，".join(parts), handoff


_LEAKED_UNDERLINE_RE = re.compile(r"(?:_{6,}|＿{6,})")
_HEADER_FILL_LINE_RE = re.compile(r"^\s*(?:班级|姓名|学号|得分|日期|考号)\s*[:：]")
_LEAKED_DOLLAR_RE = re.compile(r"\$\$[^$]+\$\$|\$(?:[^$\n]*[\\^_=+\-*/A-Za-z][^$\n]*)\$")
_LEAKED_LATEX_MACRO_RE = re.compile(r"\\(?:d?frac|tfrac|cfrac|sqrt|times|div|begin|end)\b")
_TEX_ERR_LEAK_RE = re.compile(r"(?:!\s*Undefined control sequence|!\s*LaTeX Error|!\s*Missing \$ inserted)")


def inspect_pdf_quality(
    pdf_bytes: bytes,
    tex_source: str = "",
    overfull_count: int = 0,
    no_essay_underlines: bool = True,
) -> dict[str, Any]:
    """Run deterministic structural quality checks on a compiled PDF and its TeX source."""
    is_empty = (not pdf_bytes) or len(pdf_bytes) < 200 or (not pdf_bytes.startswith(b"%PDF-"))
    ov = max(0, int(overfull_count or 0))
    leaked_underlines = 0
    error_leaks = 0
    issues: list[str] = []

    if is_empty:
        issues.append("生成的 PDF 为空或文件头异常")

    body_tex = tex_source or ""
    if r"\begin{document}" in body_tex:
        body_tex = body_tex.split(r"\begin{document}", 1)[1]
    if r"\end{document}" in body_tex:
        body_tex = body_tex.split(r"\end{document}", 1)[0]

    for ln in body_tex.splitlines():
        stripped = re.sub(r"(?<!\\)%.*$", "", ln)
        if not stripped.strip():
            continue
        if no_essay_underlines and not _HEADER_FILL_LINE_RE.match(stripped):
            leaked_underlines += len(_LEAKED_UNDERLINE_RE.findall(stripped))
        if _TEX_ERR_LEAK_RE.search(stripped):
            error_leaks += 1

    # Also inspect rendered PDF text when pypdf is installed
    rendered_text_checked = False
    if not is_empty:
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(pdf_bytes))
            rendered_text_checked = True
            for page in reader.pages[:12]:
                ptxt = page.extract_text() or ""
                if _TEX_ERR_LEAK_RE.search(ptxt):
                    error_leaks += 1
                if no_essay_underlines and leaked_underlines == 0:
                    for rln in ptxt.splitlines():
                        if not _HEADER_FILL_LINE_RE.match(rln):
                            leaked_underlines += len(_LEAKED_UNDERLINE_RE.findall(rln))
        except Exception:
            pass

    if ov > 0:
        issues.append(f"行宽溢出告警 {ov} 处")
    if leaked_underlines > 0:
        issues.append(f"检出原始横线 ________ {leaked_underlines} 处")
    if error_leaks > 0:
        issues.append(f"检出未转义/编译错误文本 {error_leaks} 处")

    return {
        "ok": (not is_empty) and ov == 0 and leaked_underlines == 0 and error_leaks == 0,
        "is_empty": is_empty,
        "overfull_count": ov,
        "leaked_underlines": leaked_underlines,
        "error_leaks": error_leaks,
        "rendered_text_checked": rendered_text_checked,
        "issues": issues,
    }


def inspect_docx_quality(docx_bytes: bytes, no_essay_underlines: bool = True) -> dict[str, Any]:
    """Unzip a `.docx` archive and deterministically verify OMML wrapping and leaked raw LaTeX/underlines."""
    import zipfile

    if not docx_bytes or not docx_bytes.startswith(b"PK\x03\x04"):
        return {
            "ok": False,
            "is_empty": True,
            "total_omath": 0,
            "wrapped_alt_content": 0,
            "bare_omath": 0,
            "leaked_dollar_math": 0,
            "leaked_latex_macros": 0,
            "leaked_underlines": 0,
            "issues": ["生成的 Word 文档为空或不是有效的 .docx 压缩包"],
        }

    try:
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
            doc_xml = zf.read("word/document.xml")
        root = etree.fromstring(doc_xml)
    except Exception as exc:
        return {
            "ok": False,
            "is_empty": True,
            "total_omath": 0,
            "wrapped_alt_content": 0,
            "bare_omath": 0,
            "leaked_dollar_math": 0,
            "leaked_latex_macros": 0,
            "leaked_underlines": 0,
            "issues": [f"Word XML 解析失败：{str(exc)[:80]}"],
        }

    def _in_ancestor(el, local_name: str) -> bool:
        cur = el.getparent()
        while cur is not None:
            if _local_tag(cur) == local_name:
                return True
            cur = cur.getparent()
        return False

    omaths = [
        el for el in root.iter()
        if _local_tag(el) == "oMath" and not _in_ancestor(el, "Fallback") and not _in_ancestor(el, "oMath")
    ]
    total_omath = len(omaths)
    bare_omath = sum(1 for el in omaths if not _in_ancestor(el, "AlternateContent"))
    wrapped_alt = sum(
        1
        for el in root.iter()
        if _local_tag(el) == "AlternateContent"
        and any(_local_tag(sub) == "oMath" for ch in el if _local_tag(ch) == "Choice" for sub in ch.iter())
    )

    leaked_dollar_math = 0
    leaked_latex_macros = 0
    leaked_underlines = 0
    for p_el in root.iter():
        if _local_tag(p_el) != "p":
            continue
        wt_parts: list[str] = []
        for sub in p_el.iter():
            if _local_tag(sub) == "t" and sub.tag == f"{{{W_NS}}}t" and sub.text:
                if _in_ancestor(sub, "Fallback") or _in_ancestor(sub, "oMath"):
                    continue
                wt_parts.append(sub.text)
        ptxt = "".join(wt_parts)
        if not ptxt:
            continue
        leaked_dollar_math += len(_LEAKED_DOLLAR_RE.findall(ptxt))
        leaked_latex_macros += len(_LEAKED_LATEX_MACRO_RE.findall(ptxt))
        if no_essay_underlines and not _HEADER_FILL_LINE_RE.match(ptxt):
            leaked_underlines += len(_LEAKED_UNDERLINE_RE.findall(ptxt))

    issues: list[str] = []
    if bare_omath > 0:
        issues.append(f"未包裹兼容层的裸公式 <m:oMath> {bare_omath} 处")
    if leaked_dollar_math > 0:
        issues.append(f"泄漏原始 $...$ 定界符 {leaked_dollar_math} 处")
    if leaked_latex_macros > 0:
        issues.append(f"泄漏原始 LaTeX 命令 {leaked_latex_macros} 处")
    if leaked_underlines > 0:
        issues.append(f"检出原始横线 ________ {leaked_underlines} 处")

    return {
        "ok": len(issues) == 0,
        "is_empty": False,
        "total_omath": total_omath,
        "wrapped_alt_content": wrapped_alt,
        "bare_omath": bare_omath,
        "leaked_dollar_math": leaked_dollar_math,
        "leaked_latex_macros": leaked_latex_macros,
        "leaked_underlines": leaked_underlines,
        "issues": issues,
    }


def _run_sympy_batch_verify(
    plan: dict[str, Any],
    run_python_fn: Callable[[str], dict[str, Any]],
) -> tuple[int, int, list[dict[str, Any]]]:
    """Run Agent 2 SymPy verification over every item with verify_py."""
    checks: list[tuple[int, int, str, str, str]] = []  # (sec_idx, item_idx, num, verify_py, claimed_answer)
    sections = plan.get("sections") if isinstance(plan.get("sections"), list) else []
    for si, sec in enumerate(sections):
        if not isinstance(sec, dict):
            continue
        for ii, it in enumerate(sec.get("items") or []):
            if not isinstance(it, dict):
                continue
            vpy = str(it.get("verify_py") or "").strip()
            if vpy:
                checks.append((si, ii, str(it.get("num") or f"{si+1}-{ii+1}"), vpy, str(it.get("answer") or "")))

    if not checks:
        return 0, 0, []

    # Build a single isolated Python batch verification script (sp, math, Fraction already pre-loaded in sandbox!)
    runner_lines = [
        _SYMPY_VERIFY_PRELUDE,
        "x, y, z, a, b, c, m, n, t, k = sp.symbols('x y z a b c m n t k')",
        "results = []",
    ]
    for idx_c, (si, ii, num, vpy, claimed) in enumerate(checks[:40]):
        indented = "\n".join("    " + ln for ln in vpy.splitlines())
        runner_lines.append(
            f"try:\n    ans = None\n{indented}\n"
            f"    results.append({{'idx': {idx_c}, 'ok': True, 'computed': str(ans)}})\n"
            f"except Exception as _e:\n"
            f"    results.append({{'idx': {idx_c}, 'ok': False, 'error': str(_e)[:120]}})"
        )
    runner_lines.append("result = results")

    py_res = run_python_fn("\n".join(runner_lines))
    parsed_results: list[dict[str, Any]] = []
    try:
        raw_out = py_res.get("result") or py_res.get("stdout") or "[]"
        if isinstance(raw_out, list):
            parsed_results = raw_out
        else:
            decoded = json.loads(str(raw_out).strip())
            if isinstance(decoded, str):
                decoded = json.loads(decoded)
            if isinstance(decoded, list):
                parsed_results = decoded
    except Exception as parse_exc:
        log.warning("SymPy batch verify parse failed: %s | py_res=%s", parse_exc, str(py_res)[:240])
        parsed_results = []

    passed = 0
    report: list[dict[str, Any]] = []
    res_by_idx = {r.get("idx"): r for r in parsed_results if isinstance(r, dict)}
    for idx_c, (si, ii, num, _vpy, claimed) in enumerate(checks[:40]):
        r = res_by_idx.get(idx_c) or {"ok": False, "error": "no_output"}
        computed = str(r.get("computed") or "").strip()
        ok = bool(r.get("ok")) and computed not in ("", "None")
        if ok:
            passed += 1
        report.append({
            "sec_idx": si,
            "item_idx": ii,
            "num": num,
            "ok": ok,
            "claimed": claimed,
            "computed": computed,
            "error": r.get("error"),
        })
    return passed, len(checks[:40]), report


def run_teaching_doc_workflow_stream(
    cfg: dict[str, str],
    body: dict[str, Any],
    resolve_spec_fn: Callable[[dict[str, Any]], dict[str, Any]],
    build_docx_fn: Callable[[dict[str, Any]], tuple[bytes, str]],
    run_python_fn: Callable[[str], dict[str, Any]],
    upload_asset_fn: Callable[..., dict[str, Any]],
    safe_filename_fn: Callable[[str, str], str],
) -> Generator[dict[str, Any], None, None]:
    """Execute the 4-Agent Teaching-Doc Pipeline and yield real-time NDJSON workflow state events."""
    wf_t0 = time.time()
    wf_id = f"wf-{uuid.uuid4().hex[:10]}"
    ws_id = str(body.get("workspace_id") or "").strip()
    session_id = str(body.get("session_id") or "").strip() or None
    task_id = str(body.get("task_id") or "").strip() or None
    subject = str(body.get("subject") or "数学").strip() or "数学"
    class_name = str(body.get("class_name") or "").strip() or None
    req_prompt = str(body.get("request_prompt") or body.get("prompt") or body.get("requirements") or "").strip()
    title_hint = str(body.get("title") or "").strip()
    template_name = str(body.get("template_name") or "").strip()
    template_category = str(body.get("template_category") or "homework").strip()
    template_content = str(body.get("template_content") or "").strip()
    reference_material = str(body.get("reference_material") or "").strip()
    output_format = str(body.get("output_format") or "latex_pdf").strip().lower()
    if output_format not in ("latex_pdf", "word_docx"):
        output_format = "latex_pdf"
    llm_cfg = body.get("llm_cfg") if isinstance(body.get("llm_cfg"), dict) else {}
    vision_cfg = body.get("vision_cfg") if isinstance(body.get("vision_cfg"), dict) else None

    spec = resolve_spec_fn(body)

    stages: list[dict[str, Any]] = [
        {
            "id": "planner",
            "role": "整理题目",
            "short_label": "出题",
            "status": "running",
            "summary": f"正在按「{template_name or '学校黑白模板'}」整理板块、题量和留白…",
        },
        {
            "id": "verifier",
            "role": "核对答案",
            "short_label": "核对",
            "status": "pending",
            "summary": "等题目整理好后逐题核对答案",
        },
        {
            "id": "typesetter",
            "role": "排版制卷" if output_format == "latex_pdf" else "Word 排版",
            "short_label": "排版",
            "status": "pending",
            "summary": "等答案核对完成后开始排版",
        },
        {
            "id": "critic",
            "role": "检查版面",
            "short_label": "检查",
            "status": "pending",
            "summary": "等排版完成后逐页检查公式、留白和分页",
        },
    ]

    def _snapshot(status: str = "running", page_count: int | None = None, repair_rounds: int = 0) -> dict[str, Any]:
        return {
            "workflow_id": wf_id,
            "title": title_hint or "制作教学文档",
            "output_format": output_format,
            "template_name": template_name or None,
            "status": status,
            "elapsed_ms": int((time.time() - wf_t0) * 1000),
            **({"page_count": page_count} if page_count else {}),
            **({"repair_rounds": repair_rounds} if repair_rounds > 0 else {}),
            "stages": [dict(s) for s in stages],
        }

    yield {"type": "workflow_state", "workflow": _snapshot("running")}

    # =========================================================================
    # AGENT 1: Curriculum & Question Planner
    # =========================================================================
    t_s1 = time.time()
    try:
        # If caller already supplied pre-built content_markdown with no request_prompt, convert cleanly;
        # otherwise invoke Planner LLM to produce rich structured JSON with verify_py!
        pre_md = str(body.get("content_markdown") or "").strip()
        plan: dict[str, Any] | None = None

        if req_prompt and llm_cfg.get("api_key"):
            planner_sys = (
                "你是资深初中/高中数学教研组长（Agent 1 教研组题规划师）。只输出严格合法 JSON，绝不输出 markdown 代码块。\n"
                "核心铁律：\n"
                "1. 所有数学公式/分式/方程/幂次必须使用标准 LaTeX `$...$`，例如 `$\\dfrac{2x-1}{3} - \\dfrac{x+2}{4} = 1$`、`$a^2b$`、`$-0.1\\overline{4}$`，严禁写丑陋的 `(2x-1)/(3)` 纯文本！\n"
                "2. 解答题/计算题/应用题严禁出现横线（禁止 `________`），也不要写「解：」前缀；用 `blank_lines` 字段指定纯净留白行数（计算题 5-6 行，普通解答 6-8 行，压轴/大应用 10-16 行）。\n"
                "3. 数学题的答案优先选干净整数或简洁分数（避免出现 17/31 这类怪异分母），每道计算/方程/应用题务必给出 `verify_py`（1-4 行合法 SymPy 代码，将最终数值或解赋给 `ans`，例如 `ans = sp.solve(sp.Eq((2*x-1)/3 - (x+2)/4, 1), x)[0]`）供 Agent 2 实跑验算！\n"
                "4. 若是课时学案（study_guide），包含 `box`（探究/定义归纳框）和 `table`（列表分析表）；若是分层作业/计算专项，把每道计算题标为 `kind: \"calc\"`（排版师会自动将相邻两道计算题左右并排排版！）；选择题题干末尾加 `（　　）`，把 4 个选项放进 `options` 数组（不要带 A./B. 前缀，排版师会自动 4 列/2x2 横排！）。\n"
                "5. 严禁在 `sections` 中新建名为「参考答案」的板块！系统会自动汇总每道题的 `answer` 与 `solution` 另起独立参考答案页。"
            )
            ref_mat_block = (
                "【老师提供的参考材料/真题/薄弱点】\n" + reference_material[:16000]
                if reference_material
                else ""
            )
            pre_md_block = (
                "【已整理的完整正文/题目草稿（请全部忠实转为下方 JSON sections，严禁返回空 sections）】\n" + pre_md[:16000]
                if pre_md
                else ""
            )
            planner_user = f"""请按以下老师要求规划完整教学文档结构与题目（输出严格 JSON）：
【老师要求】{req_prompt}
【标题提示】{title_hint or "请根据课题拟定简洁学校标题"}
【模板分类】{template_category}（模板名：{template_name or "学校黑白印刷默认"}）
【参考模板骨架与习惯】
{template_content[:1400] if template_content else "纯黑白印刷、纯空行留白、零横线、不加解：、独立答案页。"}
{ref_mat_block}
{pre_md_block}

输出 JSON 结构：
{{
  "title": "标题（如：12月3日 去分母与利润问题分层作业）",
  "subtitle": "可选副标题（日常作业留空字符串即可，课时学案填章名）",
  "include_exam_header": true,
  "sections": [
    {{
      "heading": "一、去分母解方程（共15题）",
      "box": {{"title": "【探究】可选归纳框", "content": "可选内容"}} ,
      "table": {{"headers": [], "rows": []}},
      "items": [
        {{
          "num": "1",
          "kind": "calc | choice | fill | essay | challenge | inquiry",
          "stem": "含 $...$ LaTeX 的题干",
          "options": ["选项A内容", "选项B内容", "选项C内容", "选项D内容"],
          "sub_items": [],
          "blank_lines": 5,
          "verify_py": "ans = sp.solve(sp.Eq((2*x-1)/3 - (x+2)/4, 1), x)[0]",
          "answer": "$x = 1$",
          "solution": "去分母乘 12 得 $4(2x-1)-3(x+2)=12$，解得 $x=1$。"
        }}
      ]
    }}
  ]
}}
注意：不要输出空的 box 或空 table；按老师要求的精确题量出齐，每道题都要高质量、无重复。"""

            try:
                raw_plan = _call_llm_json(llm_cfg, planner_sys, planner_user, max_tokens=6500, temperature=0.25, timeout_sec=75.0)
                plan = _normalize_plan_sections(raw_plan)
                _s_cnt, _i_cnt, _e_cnt = _count_plan_content(plan)
                if _s_cnt == 0 or (_i_cnt == 0 and _e_cnt == 0):
                    log.warning("Workflow Agent 1 returned empty sections (keys=%s); retrying once", list(raw_plan.keys()) if isinstance(raw_plan, dict) else "?")
                    retry_prompt = (
                        planner_user
                        + "\n\n【强制要求】你上一次返回的 `sections` 为空（0 板块、0 题）。本次必须在 `sections` 数组中输出至少 1 个非空板块且包含具体题目 `items`（含 `stem`、`answer`），严禁返回空数组！"
                    )
                    raw_plan_2 = _call_llm_json(llm_cfg, planner_sys, retry_prompt, max_tokens=7200, temperature=0.2, timeout_sec=75.0)
                    plan = _normalize_plan_sections(raw_plan_2)
                    _s_cnt, _i_cnt, _e_cnt = _count_plan_content(plan)
                if _s_cnt == 0 or (_i_cnt == 0 and _e_cnt == 0):
                    if len(re.sub(r"\s+", "", pre_md)) >= 40:
                        log.warning("Workflow Agent 1 still returned 0 sections; falling back to pre-built content_markdown (%d chars)", len(pre_md))
                        plan = None
                    else:
                        raise RuntimeError("组题规划未生成任何题目或正文板块（sections 为空），已拦截空白文件输出，请重试。")
                elif plan.get("title"):
                    title_hint = str(plan["title"]).strip()
            except Exception as plan_exc:
                if len(re.sub(r"\s+", "", pre_md)) >= 40:
                    log.warning("Workflow Agent 1 failed (%s); falling back to pre-built content_markdown (%d chars)", plan_exc, len(pre_md))
                    plan = None
                else:
                    raise
        elif len(re.sub(r"\s+", "", pre_md)) >= 4:
            plan = None
        else:
            raise ValueError("缺少有效的 request_prompt 或 content_markdown（正文为空，已拦截空白文件）")

        total_secs, total_items, total_extras = _count_plan_content(plan)
        if plan is not None:
            qty_desc = f"{total_items} 道题" if total_items > 0 else f"{total_extras} 处正文块"
            s0_summary = f"已按「{template_name or template_category}」整理 {total_secs} 个板块、共 {qty_desc}"
            s0_handoff = qty_desc
            s0_detail = "；".join(str(s.get("heading") or "") for s in (plan.get("sections") or []) if isinstance(s, dict) and s.get("heading"))[:240]
        else:
            s0_summary = f"已载入完整正文草稿（{len(pre_md)} 字符），直接按「{template_name or template_category}」排版"
            s0_handoff = "正文草稿"
            s0_detail = pre_md[:180]
        stages[0].update({
            "status": "done",
            "elapsed_ms": int((time.time() - t_s1) * 1000),
            "summary": s0_summary,
            "handoff_to": "核对答案",
            "handoff_label": s0_handoff,
            "detail": s0_detail,
        })
        stages[1].update({
            "status": "running",
            "summary": "正在逐题核对计算与应用题答案…",
        })
        yield {"type": "workflow_state", "workflow": _snapshot("running")}
    except Exception as exc:
        log.warning("Workflow Agent 1 (planner) failed: %s", exc, exc_info=True)
        stages[0].update({
            "status": "error",
            "elapsed_ms": int((time.time() - t_s1) * 1000),
            "summary": f"组题规划异常：{str(exc)[:140]}",
        })
        yield {"type": "final", "ok": False, "error": str(exc)[:240], "workflow": _snapshot("error")}
        return

    # =========================================================================
    # AGENT 2: SymPy Mathematical Verifier (honors teacher auto_verify_math pref)
    # =========================================================================
    include_answers = body.get("include_answers") is not False
    auto_verify_math = body.get("auto_verify_math") is not False
    spec["include_answers"] = include_answers
    t_s2 = time.time()
    verify_detail_lines: list[str] = []
    repaired_answers = 0
    if plan and auto_verify_math:
        passed_cnt, total_chk, report = _run_sympy_batch_verify(plan, run_python_fn)
        failed_cnt = max(0, total_chk - passed_cnt)
        # Reconcile SymPy ground truth against claimed answers (scalars, fractions, multi-roots, symbolic, choices)
        for item_r in report:
            num = item_r["num"]
            comp = item_r.get("computed", "")
            if item_r["ok"]:
                sec_obj = plan["sections"][item_r["sec_idx"]]
                it_obj = sec_obj["items"][item_r["item_idx"]]
                rec_status, rec_note = reconcile_sympy_answer(it_obj, comp)
                if rec_status == "repaired":
                    repaired_answers += 1
                    verify_detail_lines.append(f"第{num}题 ✓ 答案={comp}（{rec_note}）")
                elif rec_status == "option_mismatch":
                    passed_cnt = max(0, passed_cnt - 1)
                    failed_cnt += 1
                    verify_detail_lines.append(f"第{num}题 ⚠ {rec_note}")
                else:
                    verify_detail_lines.append(f"第{num}题 ✓ 答案={comp}")
            else:
                verify_detail_lines.append(f"第{num}题 ✗ 验算脚本异常({item_r.get('error') or '无输出'})")

        unverified_count = max(0, total_items - passed_cnt)
        v_summary, v_handoff = build_verifier_summary(
            total_items=total_items,
            total_chk=total_chk,
            passed_cnt=passed_cnt,
            failed_cnt=failed_cnt,
            repaired_answers=repaired_answers,
        )
        if unverified_count > 0:
            verify_detail_lines.append(f"统计：共 {total_items} 题，已自动验算 {passed_cnt} 题，未验算/待复核 {unverified_count} 题")

        stages[1].update({
            "status": "repaired" if repaired_answers > 0 else "done",
            "elapsed_ms": int((time.time() - t_s2) * 1000),
            "summary": v_summary,
            "handoff_to": "排版制卷" if output_format == "latex_pdf" else "Word 排版",
            "handoff_label": v_handoff,
            "detail": "\n".join(verify_detail_lines[:24]) if verify_detail_lines else None,
        })
    else:
        stages[1].update({
            "status": "skipped",
            "elapsed_ms": int((time.time() - t_s2) * 1000),
            "summary": "已按教师偏好跳过自动验算" if (plan and not auto_verify_math) else "使用已有正文直接进入排版",
            "handoff_to": "排版制卷" if output_format == "latex_pdf" else "Word 排版",
            "handoff_label": "按偏好跳过" if (plan and not auto_verify_math) else "已有正文",
        })

    stages[2].update({
        "status": "running",
        "summary": (
            "正在按学校黑白格式排版（宋体、标准分式、大留白无横线）…"
            if output_format == "latex_pdf"
            else "正在整理 Word 文档与可编辑公式…"
        ),
    })
    yield {"type": "workflow_state", "workflow": _snapshot("running")}

    # =========================================================================
    # AGENT 3: XeLaTeX / Word OMML Typesetter (with compile self-repair!)
    # =========================================================================
    t_s3 = time.time()
    repair_rounds = 0
    final_bytes: bytes = b""
    page_count = 1
    overfull_count = 0
    omml_count = 0
    tex_source = ""
    doc_summary = ""
    blank_scale = 1.0

    try:
        if output_format == "latex_pdf":
            tpl_cat = str(body.get("template_category") or "").strip()
            used_personal_cls = False
            if plan:
                tex_source = structured_plan_to_school_latex(
                    plan, spec, blank_scale=blank_scale, use_edupi_class=True, template_category=tpl_cat
                )
            else:
                tex_source = markdown_to_school_latex(
                    body, spec, use_edupi_class=True, template_category=tpl_cat
                )
            used_personal_cls = ("{edupi-exam}" in tex_source) or ("{edupi-handout}" in tex_source)

            if _tex_body_content_len(tex_source) < 4:
                raise RuntimeError("排版正文为空，已拦截空白 PDF 输出，请补充题目内容后重试。")

            comp = compile_xelatex_pdf(tex_source)
            # Self-repair loop if XeLaTeX reports any syntax error!
            for attempt in range(2):
                if comp.get("ok"):
                    break
                repair_rounds += 1
                err_msg = str(comp.get("error") or "")
                log.warning("XeLaTeX compile error (attempt %d): %s", attempt + 1, err_msg[:200])
                if llm_cfg.get("api_key"):
                    try:
                        fix_obj = _call_llm_json(
                            llm_cfg,
                            "你是 XeLaTeX 排版修复专家。根据编译错误修复下面 TeX 代码中的语法问题（如未转义 % & _ #、未闭合花括号或未知宏），返回严格 JSON {\"fixed_tex\": \"完整修复后的TeX源码\"}。",
                            f"【编译错误】\n{err_msg}\n\n【原 TeX 源码】\n{tex_source}",
                            max_tokens=7000,
                            temperature=0.05,
                            timeout_sec=45.0,
                        )
                        if isinstance(fix_obj.get("fixed_tex"), str) and r"\begin{document}" in fix_obj["fixed_tex"]:
                            tex_source = fix_obj["fixed_tex"]
                            comp = compile_xelatex_pdf(tex_source)
                            continue
                    except Exception as fix_exc:
                        log.warning("XeLaTeX LLM repair failed: %s", fix_exc)
                # Deterministic emergency cleanup of stray unescaped symbols
                tex_source = re.sub(r"(?<!\\)&(?![ \t]*\n|[^\\]*\\\\)", r"\\&", tex_source)
                comp = compile_xelatex_pdf(tex_source)

            # Bulletproof fallback to standalone ctexart preamble if personal cls fails to compile
            if not comp.get("ok") and used_personal_cls:
                log.warning("Personal edupi cls compile failed, falling back to standalone preamble: %s", str(comp.get("error") or "")[:180])
                if plan:
                    tex_source = structured_plan_to_school_latex(
                        plan, spec, blank_scale=blank_scale, use_edupi_class=False, template_category=tpl_cat
                    )
                else:
                    tex_source = markdown_to_school_latex(
                        body, spec, use_edupi_class=False, template_category=tpl_cat
                    )
                comp = compile_xelatex_pdf(tex_source)
                if comp.get("ok"):
                    repair_rounds += 1

            if not comp.get("ok"):
                raise RuntimeError(f"XeLaTeX 编译失败：{comp.get('error', 'unknown')[:180]}")

            final_bytes = comp["pdf_bytes"]
            page_count = int(comp.get("page_count") or 1)
            overfull_count = int(comp.get("overfull_count") or 0)
            layout_tag = "A3 横向双栏" if spec.get("page_layout") == "a3_two_col" else "A4 竖版"
            doc_summary = f"印刷版 PDF · {layout_tag} {page_count} 页 · 纯黑白留白"

            stages[2].update({
                "status": "repaired" if repair_rounds > 0 else "done",
                "elapsed_ms": int((time.time() - t_s3) * 1000),
                "summary": (
                    f"排版完成（自动微调 {repair_rounds} 次）：{layout_tag} {page_count} 页 PDF"
                    if repair_rounds > 0
                    else f"排版完成：{layout_tag} {page_count} 页印刷版 PDF"
                ),
                "handoff_to": "检查版面",
                "handoff_label": f"{layout_tag} · {page_count} 页 PDF",
                "detail": f"共 {page_count} 页 · 边距 {spec.get('margins_cm')}",
            })
        else:
            if plan:
                md_body, ans_body = structured_plan_to_markdown(plan, spec=spec)
                docx_body = {
                    **body,
                    "title": str(plan.get("title") or title_hint or "教学文档"),
                    "subtitle": str(plan.get("subtitle") or ""),
                    "include_exam_header": bool(plan.get("include_exam_header", True)),
                    "content_markdown": md_body,
                    "answer_key": ans_body if include_answers else "",
                    "template_spec": spec,
                }
            else:
                docx_body = {**body, "template_spec": spec}
            final_bytes, doc_summary = build_docx_fn(docx_body)
            # Count native <m:oMath> nodes in output docx accurately (excluding <m:oMathPara>)
            try:
                docx_pre_qa = inspect_docx_quality(final_bytes, no_essay_underlines=bool(spec.get("no_essay_underlines", True)))
                omml_count = int(docx_pre_qa.get("total_omath") or 0)
            except Exception:
                omml_count = 0

            stages[2].update({
                "status": "done",
                "elapsed_ms": int((time.time() - t_s3) * 1000),
                "summary": f"Word 排版完成：含 {omml_count} 处可编辑公式，纯黑白无横线",
                "handoff_to": "检查版面",
                "handoff_label": f"{omml_count} 处可编辑公式",
                "detail": doc_summary,
            })

        stages[3].update({
            "status": "running",
            "summary": (
                f"正在逐页检查 {page_count} 页的公式、留白与分页…"
                if output_format == "latex_pdf"
                else "正在检查 Word 公式、纯黑白与留白规范…"
            ),
        })
        yield {"type": "workflow_state", "workflow": _snapshot("running", page_count=page_count, repair_rounds=repair_rounds)}
    except Exception as exc:
        stages[2].update({
            "status": "error",
            "elapsed_ms": int((time.time() - t_s3) * 1000),
            "summary": f"排版编译失败：{str(exc)[:140]}",
        })
        yield {"type": "final", "ok": False, "error": str(exc)[:240], "workflow": _snapshot("error", repair_rounds=repair_rounds)}
        return

    # =========================================================================
    # AGENT 4: Visual & Structural Quality Critic (with 1-pass layout polish)
    # =========================================================================
    t_s4 = time.time()
    critic_notes: list[str] = []
    critic_repaired = False
    no_underlines_flag = bool(spec.get("no_essay_underlines", True))

    if output_format == "latex_pdf":
        pdf_qa = inspect_pdf_quality(
            final_bytes,
            tex_source=tex_source,
            overfull_count=overfull_count,
            no_essay_underlines=no_underlines_flag,
        )
        page_pngs = render_pdf_pages_png(final_bytes, max_pages=6, dpi=105)
        if page_pngs:
            critic_notes.append(f"已渲染 {len(page_pngs)}/{page_count} 页样张")
        if pdf_qa["issues"]:
            critic_notes.extend(pdf_qa["issues"])

        # Optional Vision LLM visual inspection on up to 6 rendered pages (bounded to 24s!)
        v_cfg = vision_cfg if (vision_cfg and vision_cfg.get("api_key")) else None
        v_pass: bool | None = None
        v_issues: list[str] = []
        needs_blank_adjust = False
        polish_reasons: list[str] = []

        if v_cfg and page_pngs:
            try:
                content_parts: list[dict[str, Any]] = [
                    {
                        "type": "text",
                        "text": (
                            "你是学校教研印刷视觉质检官（Agent 4）。请审阅下面渲染的数学学案/作业页面截图，输出严格 JSON：\n"
                            "{\"pass\": true/false, \"score\": 0-100, \"summary\": \"1句话质检结论(<=36字)\", \"blank_scale_adjust\": 1.0(如需增大留白填1.2，太松填0.85), \"issues\": [\"问题1\"]}\n"
                            "重点检查：①分式/公式是否清晰无乱码；②解答题是否有纯净空白而非横线；③是否存在文字重叠、边缘溢出或孤立标题。"
                        ),
                    }
                ]
                for png in page_pngs[:6]:
                    content_parts.append({
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{base64.b64encode(png).decode('ascii')}"},
                    })
                v_res = _call_llm_json(v_cfg, "你只输出严格合法 JSON。", content_parts, max_tokens=500, temperature=0.1, timeout_sec=24.0)
                v_score = int(v_res.get("score") or 0)
                v_sum = str(v_res.get("summary") or "").strip()
                v_pass = v_res.get("pass") if isinstance(v_res.get("pass"), bool) else None
                raw_issues = v_res.get("issues") if isinstance(v_res.get("issues"), list) else []
                v_issues = [str(x).strip() for x in raw_issues if str(x).strip()]
                score_txt = f"视觉评分 {v_score}/100" if v_score > 0 else "视觉审图完成"
                critic_notes.append(f"{score_txt}：{v_sum}" if v_sum else score_txt)
                if v_pass is False:
                    adj = float(v_res.get("blank_scale_adjust") or 1.0)
                    if plan and 0.75 <= adj <= 1.35 and abs(adj - 1.0) >= 0.08:
                        blank_scale = adj
                        needs_blank_adjust = True
                        polish_reasons.append(f"留白比例调整为 {adj:.2f}")
                    if v_issues:
                        polish_reasons.extend(v_issues[:4])
                    elif v_sum:
                        polish_reasons.append(v_sum)
            except Exception as v_exc:
                err_low = str(v_exc).lower()
                is_timeout = isinstance(v_exc, TimeoutError) or ("timed out" in err_low) or ("timeout" in err_low)
                log.debug("Vision critic skipped gracefully: %s", v_exc)
                if is_timeout:
                    critic_notes.append("视觉审图超时，仅完成结构核查")
                else:
                    critic_notes.append("视觉审图失败，仅完成结构核查")
        else:
            critic_notes.append("已完成结构与公式核查（未启用视觉审图）")

        needs_tex_repair = (
            (overfull_count >= 2)
            or (v_pass is False and bool(v_issues))
            or (pdf_qa["leaked_underlines"] > 0)
        )
        if overfull_count >= 2:
            polish_reasons.append(f"行宽溢出 {overfull_count} 处")
        if pdf_qa["leaked_underlines"] > 0:
            polish_reasons.append(f"检出原始横线 {pdf_qa['leaked_underlines']} 处")

        # Optional 1-pass layout & TeX source repair (safely falling back to compiled PDF on any failure)
        if needs_blank_adjust or needs_tex_repair:
            base_tex = tex_source
            if needs_blank_adjust and plan:
                base_tex = structured_plan_to_school_latex(
                    plan,
                    spec,
                    blank_scale=blank_scale,
                    use_edupi_class=used_personal_cls,
                    template_category=tpl_cat,
                )

            repaired_applied = False
            if needs_tex_repair and llm_cfg.get("api_key") and base_tex:
                try:
                    issue_lines = "\n".join(f"- {r}" for r in polish_reasons if r)
                    fix_obj = _call_llm_json(
                        llm_cfg,
                        (
                            "你是 XeLaTeX 教研排版精修专家。请针对下面列出的版面问题对 TeX 源码做最小化修复"
                            "（如适当断行避免 Overfull \\hbox、将长公式拆分或改用 \\allowbreak、清除解答题原始下划线 `________` 改为空白 \\vspace），"
                            "严禁增删题目或改动数学数值与答案！返回严格 JSON {\"fixed_tex\": \"完整修复后的TeX源码\"}。"
                        ),
                        f"【待修复问题】\n{issue_lines}\n\n【当前 TeX 源码】\n{base_tex}",
                        max_tokens=7200,
                        temperature=0.05,
                        timeout_sec=45.0,
                    )
                    cand_tex = fix_obj.get("fixed_tex") if isinstance(fix_obj, dict) else None
                    if isinstance(cand_tex, str) and r"\begin{document}" in cand_tex:
                        re_comp = compile_xelatex_pdf(cand_tex)
                        if re_comp.get("ok") and re_comp.get("pdf_bytes"):
                            new_ov = int(re_comp.get("overfull_count") or 0)
                            # Accept if Vision flagged issues, underlines were targeted, or overfull didn't worsen
                            if (v_pass is False) or (pdf_qa["leaked_underlines"] > 0) or (new_ov <= overfull_count):
                                final_bytes = re_comp["pdf_bytes"]
                                tex_source = cand_tex
                                page_count = int(re_comp.get("page_count") or page_count)
                                overfull_count = new_ov
                                repair_rounds += 1
                                critic_repaired = True
                                repaired_applied = True
                                reason_txt = "；".join(polish_reasons[:2]) or "版面精修"
                                critic_notes.append(f"已完成 1 轮 TeX 源码精修并重编为 {page_count} 页（{reason_txt}）")
                except Exception as rep_exc:
                    log.warning("Critic LLM TeX repair failed, keeping compiled PDF: %s", rep_exc)

            if not repaired_applied and needs_blank_adjust and plan:
                re_comp = compile_xelatex_pdf(base_tex)
                if re_comp.get("ok") and re_comp.get("pdf_bytes"):
                    final_bytes = re_comp["pdf_bytes"]
                    tex_source = base_tex
                    page_count = int(re_comp.get("page_count") or page_count)
                    overfull_count = int(re_comp.get("overfull_count") or 0)
                    repair_rounds += 1
                    critic_repaired = True
                    repaired_applied = True
                    critic_notes.append(f"已调整留白重编为 {page_count} 页（blank_scale={blank_scale:.2f}）")

            if not repaired_applied and (needs_tex_repair or needs_blank_adjust):
                critic_notes.append("自动版面修复未生效，已保留原编译 PDF")

        # Keep the honest vision/structure status visible in summary
        primary_notes = [n for n in critic_notes if any(k in n for k in ("视觉", "结构与公式核查", "溢出", "横线", "精修", "留白"))]
        summary_text = " · ".join((primary_notes or critic_notes)[:2])
        stages[3].update({
            "status": "repaired" if critic_repaired else "done",
            "elapsed_ms": int((time.time() - t_s4) * 1000),
            "summary": summary_text,
            "handoff_to": "已完成",
            "handoff_label": f"已核查 · {page_count} 页 PDF",
            "detail": "\n".join(critic_notes),
        })
    else:
        docx_qa = inspect_docx_quality(final_bytes, no_essay_underlines=no_underlines_flag)
        omml_count = int(docx_qa.get("total_omath") or 0)
        docx_notes = [
            f"公式统计：共 {docx_qa['total_omath']} 处 <m:oMath>（已包裹 <mc:AlternateContent> {docx_qa['wrapped_alt_content']} 处，裸公式 {docx_qa['bare_omath']} 处）",
            f"泄漏核查：原始 $...$ {docx_qa['leaked_dollar_math']} 处 · 原始 LaTeX 命令 {docx_qa['leaked_latex_macros']} 处 · 原始横线 {docx_qa['leaked_underlines']} 处",
            "已完成结构与公式核查（未启用视觉审图）",
        ]
        if docx_qa["issues"]:
            docx_summary = (
                f"已完成结构与公式核查（未启用视觉审图）· 发现 {len(docx_qa['issues'])} 项告警："
                + "；".join(docx_qa["issues"][:2])
            )
        else:
            docx_summary = (
                f"已完成结构与公式核查（未启用视觉审图）：{docx_qa['total_omath']} 处公式已兼容包裹，无原始 LaTeX/横线泄漏"
            )
        stages[3].update({
            "status": "done",
            "elapsed_ms": int((time.time() - t_s4) * 1000),
            "summary": docx_summary,
            "handoff_to": "已完成",
            "handoff_label": "已核查 · Word 文档",
            "detail": "\n".join(docx_notes + ([doc_summary] if doc_summary else [])),
        })

    # Upload verified final artifact
    ext = "pdf" if output_format == "latex_pdf" else "docx"
    mime = "application/pdf" if ext == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    fkind = "pdf" if ext == "pdf" else "word"
    mkind = "assessment" if template_category in ("exam", "homework") else "lesson_note"
    final_title = str((plan or {}).get("title") or title_hint or "数学教学文档").strip()[:120]
    fname = safe_filename_fn(str(body.get("file_name") or final_title), ext)

    upload_res = upload_asset_fn(
        cfg,
        workspace_id=ws_id,
        session_id=session_id,
        task_id=task_id,
        title=final_title,
        file_name=fname,
        ext=ext,
        mime_type=mime,
        file_kind=fkind,
        material_kind=mkind,
        content_bytes=final_bytes,
        summary=doc_summary,
        subject=subject,
        class_name=class_name,
        extra_meta={
            "engine": "xelatex" if output_format == "latex_pdf" else "docx_omml",
            "page_count": page_count,
            "omml_count": omml_count,
            "repair_rounds": repair_rounds,
            "workflow_id": wf_id,
        },
    )

    final_wf = _snapshot("completed", page_count=page_count, repair_rounds=repair_rounds)
    wf_card = f"```edupi-workflow\n{json.dumps(final_wf, ensure_ascii=False)}\n```"

    yield {
        "type": "final",
        **upload_res,
        "output_format": output_format,
        "page_count": page_count,
        "omml_count": omml_count,
        "repair_rounds": repair_rounds,
        "workflow": final_wf,
        "workflow_card": wf_card,
        "ms": int((time.time() - wf_t0) * 1000),
    }
