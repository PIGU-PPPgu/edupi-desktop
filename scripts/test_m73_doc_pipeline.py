#!/usr/bin/env python3
"""Unit tests for M73 Word OMML <-> LaTeX, QuickLook compat wrapping, SymPy verifier & Step 4 Critic.

Uses strictly synthetic mathematical equations (zero real student names or private data).
Run with: `python3 -B scripts/test_m73_doc_pipeline.py`
"""

from __future__ import annotations

import ast
import importlib.util
import io
import json
import os
import sys
import types
import unittest
import urllib.error
import zipfile
from unittest import mock

from docx import Document as DocxDocument
from lxml import etree

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import edupi_latex_workflow as lwf  # noqa: E402

M_NS = lwf.M_NS
W_NS = lwf.W_NS
MC_NS = lwf.MC_NS

try:
    import sympy as sp  # noqa: E402
except Exception:
    sp = None


def _load_doc_studio_module():
    """Import `scripts/edupi-doc-studio.py` via importlib, stubbing only optional PDF-only packages if absent."""
    mod_name = "edupi_doc_studio_under_test"
    if mod_name in sys.modules:
        return sys.modules[mod_name]

    stubbed: list[str] = []
    if importlib.util.find_spec("pypdf") is None:
        fake_pypdf = types.ModuleType("pypdf")
        fake_pypdf.PdfReader = object
        fake_pypdf.PdfWriter = object
        sys.modules["pypdf"] = fake_pypdf
        stubbed.append("pypdf")

    if importlib.util.find_spec("reportlab") is None:
        rl_names = [
            "reportlab",
            "reportlab.lib",
            "reportlab.lib.colors",
            "reportlab.lib.enums",
            "reportlab.lib.pagesizes",
            "reportlab.lib.styles",
            "reportlab.lib.units",
            "reportlab.pdfbase",
            "reportlab.pdfbase.pdfmetrics",
            "reportlab.pdfbase.ttfonts",
            "reportlab.platypus",
        ]
        for name in rl_names:
            sys.modules[name] = types.ModuleType(name)
            stubbed.append(name)
        sys.modules["reportlab.lib.enums"].TA_CENTER = 1
        sys.modules["reportlab.lib.enums"].TA_LEFT = 0
        sys.modules["reportlab.lib.pagesizes"].A4 = (595.0, 842.0)
        sys.modules["reportlab.lib.styles"].ParagraphStyle = object
        sys.modules["reportlab.lib.units"].mm = 2.8346
        sys.modules["reportlab.pdfbase.ttfonts"].TTFont = object
        for attr in ("Image", "PageBreak", "Paragraph", "SimpleDocTemplate", "Spacer", "Table", "TableStyle"):
            setattr(sys.modules["reportlab.platypus"], attr, object)

    spec = importlib.util.spec_from_file_location(mod_name, os.path.join(SCRIPTS_DIR, "edupi-doc-studio.py"))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = mod
    spec.loader.exec_module(mod)
    return mod


doc_studio = _load_doc_studio_module()


def _xml(fragment: str):
    wrapped = (
        f'<root xmlns:m="{M_NS}" xmlns:w="{W_NS}" xmlns:mc="{MC_NS}" '
        f'xmlns:w14="{lwf.W14_NS}">{fragment}</root>'
    )
    return etree.fromstring(wrapped.encode("utf-8"))[0]


def _build_synthetic_jyeoo_docx() -> bytes:
    """Build a synthetic Word document mimicking Jyeoo bare `<m:oMath>` equations across body, table, and header."""
    doc = DocxDocument()

    # Header with bare OMML
    hdr = doc.sections[0].header
    hdr.is_linked_to_previous = False
    hp = hdr.paragraphs[0]
    hp.add_run("单元测试 ")
    hp._p.append(_xml("<m:oMath><m:r><m:t>a+b</m:t></m:r></m:oMath>"))

    # Body paragraph 1: fraction wrapped in redundant <m:box> and missing <m:fPr>
    p1 = doc.add_paragraph()
    p1.add_run("1. 解方程：")
    p1._p.append(
        _xml(
            "<m:oMath>"
            "<m:box><m:e>"
            "<m:f><m:num><m:r><m:t>2x−1</m:t></m:r></m:num><m:den><m:r><m:t>3</m:t></m:r></m:den></m:f>"
            "</m:e></m:box>"
            "<m:r><m:t>=1</m:t></m:r>"
            "</m:oMath>"
        )
    )
    p1.add_run("。")

    # Body paragraph 2: simple inline math (should take italic Cambria Math fallback, not PNG)
    p2 = doc.add_paragraph()
    p2.add_run("2. 若 ")
    p2._p.append(_xml("<m:oMath><m:r><m:t>x+1=5</m:t></m:r></m:oMath>"))
    p2.add_run("，求值。")

    # Body paragraph 3: display <m:oMathPara> with system of equations
    p3 = doc.add_paragraph()
    p3._p.append(
        _xml(
            "<m:oMathPara><m:oMath>"
            "<m:d>"
            '<m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
            "<m:e><m:eqArr>"
            "<m:e><m:r><m:t>x+y=5</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>2x−y=1</m:t></m:r></m:e>"
            "</m:eqArr></m:e>"
            "</m:d>"
            "</m:oMath></m:oMathPara>"
        )
    )

    # Table with bare <m:oMath> radical + horizontally merged header cell
    tbl = doc.add_table(rows=2, cols=2)
    merged = tbl.cell(0, 0).merge(tbl.cell(0, 1))
    merged.text = "基础计算表"
    c_left = tbl.cell(1, 0)
    c_left.text = "题号 A"
    c_right = tbl.cell(1, 1)
    c_right.text = ""
    cp = c_right.paragraphs[0]
    cp.add_run("化简 ")
    cp._p.append(
        _xml(
            "<m:oMath>"
            "<m:rad><m:radPr><m:degHide m:val='1'/></m:radPr><m:e>"
            "<m:f><m:num><m:r><m:t>9</m:t></m:r></m:num><m:den><m:r><m:t>4</m:t></m:r></m:den></m:f>"
            "</m:e></m:rad>"
            "</m:oMath>"
        )
    )

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


class TestM73DocPipeline(unittest.TestCase):
    def test_ast_clean_both_scripts(self):
        for fn in ("edupi_latex_workflow.py", "edupi-doc-studio.py"):
            path = os.path.join(SCRIPTS_DIR, fn)
            with open(path, "r", encoding="utf-8") as f:
                ast.parse(f.read(), filename=fn)

    def test_omml_to_latex_constructs(self):
        # Simple fraction
        el_frac = _xml(
            "<m:oMath><m:f>"
            "<m:num><m:r><m:t>2x−1</m:t></m:r></m:num>"
            "<m:den><m:r><m:t>3</m:t></m:r></m:den>"
            "</m:f></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_frac), r"\frac{2x-1}{3}")

        # Nested fraction
        el_nested = _xml(
            "<m:oMath><m:f>"
            "<m:num><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:r><m:t>+x</m:t></m:r></m:num>"
            "<m:den><m:r><m:t>3</m:t></m:r></m:den>"
            "</m:f></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_nested), r"\frac{\frac{1}{2}+x}{3}")

        # Radicals (hidden degree & explicit degree)
        el_sqrt = _xml(
            "<m:oMath><m:rad><m:radPr><m:degHide m:val='1'/></m:radPr>"
            "<m:deg><m:r><m:t>2</m:t></m:r></m:deg>"
            "<m:e><m:r><m:t>x+1</m:t></m:r></m:e></m:rad></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_sqrt), r"\sqrt{x+1}")

        el_cbrt = _xml(
            "<m:oMath><m:rad>"
            "<m:deg><m:r><m:t>3</m:t></m:r></m:deg>"
            "<m:e><m:r><m:t>8x</m:t></m:r></m:e></m:rad></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_cbrt), r"\sqrt[3]{8x}")

        # Scripts: sSup, sSub, sSubSup
        el_sup = _xml("<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>")
        self.assertEqual(lwf.omml_to_latex(el_sup), "x^{2}")

        el_sub = _xml("<m:oMath><m:sSub><m:e><m:r><m:t>a</m:t></m:r></m:e><m:sub><m:r><m:t>n+1</m:t></m:r></m:sub></m:sSub></m:oMath>")
        self.assertEqual(lwf.omml_to_latex(el_sub), "a_{n+1}")

        el_subsup = _xml(
            "<m:oMath><m:sSubSup>"
            "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
            "<m:sub><m:r><m:t>1</m:t></m:r></m:sub>"
            "<m:sup><m:r><m:t>2</m:t></m:r></m:sup>"
            "</m:sSubSup></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_subsup), "x_{1}^{2}")

        # Delimiters (default parens, custom sepChr, abs)
        el_delim = _xml("<m:oMath><m:d><m:e><m:r><m:t>x+1</m:t></m:r></m:e></m:d></m:oMath>")
        self.assertEqual(lwf.omml_to_latex(el_delim), "(x+1)")

        el_sep = _xml(
            "<m:oMath><m:d>"
            '<m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/><m:sepChr m:val=","/></m:dPr>'
            "<m:e><m:r><m:t>a</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>b</m:t></m:r></m:e>"
            "</m:d></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_sep), "[a,b]")

        # System of equations via <m:d>{ + <m:eqArr>
        el_sys = _xml(
            "<m:oMath><m:d>"
            '<m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
            "<m:e><m:eqArr>"
            "<m:e><m:r><m:t>x+y=5</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>2x−y=1</m:t></m:r></m:e>"
            "</m:eqArr></m:e>"
            "</m:d></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_sys), r"\begin{cases}x+y=5 \\ 2x-y=1\end{cases}")

        # Standalone <m:eqArr> & <m:m>
        el_eqarr = _xml(
            "<m:oMath><m:eqArr>"
            "<m:e><m:r><m:t>x=2</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>y=3</m:t></m:r></m:e>"
            "</m:eqArr></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_eqarr), r"x=2 \\ y=3")

        el_mat = _xml(
            "<m:oMath><m:d><m:e><m:m>"
            "<m:mr><m:e><m:r><m:t>1</m:t></m:r></m:e><m:e><m:r><m:t>2</m:t></m:r></m:e></m:mr>"
            "<m:mr><m:e><m:r><m:t>3</m:t></m:r></m:e><m:e><m:r><m:t>4</m:t></m:r></m:e></m:mr>"
            "</m:m></m:e></m:d></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_mat), r"\begin{pmatrix}1 & 2 \\ 3 & 4\end{pmatrix}")

        # nary, acc, bar, func, box
        el_sum = _xml(
            "<m:oMath><m:nary>"
            '<m:naryPr><m:chr m:val="∑"/></m:naryPr>'
            "<m:sub><m:r><m:t>i=1</m:t></m:r></m:sub>"
            "<m:sup><m:r><m:t>n</m:t></m:r></m:sup>"
            "<m:e><m:r><m:t>i</m:t></m:r></m:e>"
            "</m:nary></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_sum), r"\sum_{i=1}^{n} i")

        el_acc_bar = _xml(
            "<m:oMath>"
            '<m:acc><m:accPr><m:chr m:val="\u0304"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>'
            "<m:r><m:t>+</m:t></m:r>"
            '<m:acc><m:accPr><m:chr m:val="\u0302"/></m:accPr><m:e><m:r><m:t>y</m:t></m:r></m:e></m:acc>'
            "<m:r><m:t>+</m:t></m:r>"
            '<m:acc><m:accPr><m:chr m:val="\u20d7"/></m:accPr><m:e><m:r><m:t>a</m:t></m:r></m:e></m:acc>'
            "<m:r><m:t>+</m:t></m:r>"
            '<m:acc><m:accPr><m:chr m:val="\u0307"/></m:accPr><m:e><m:r><m:t>z</m:t></m:r></m:e></m:acc>'
            "</m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_acc_bar), r"\bar{x}+\hat{y}+\vec{a}+\dot{z}")

        el_bars = _xml(
            "<m:oMath>"
            '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e><m:r><m:t>AB</m:t></m:r></m:e></m:bar>'
            "<m:r><m:t>,</m:t></m:r>"
            '<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e><m:r><m:t>CD</m:t></m:r></m:e></m:bar>'
            "</m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_bars), r"\overline{AB},\underline{CD}")

        el_func = _xml(
            "<m:oMath><m:func>"
            "<m:fName><m:r><m:t>sin</m:t></m:r></m:fName>"
            "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
            "</m:func></m:oMath>"
        )
        self.assertEqual(lwf.omml_to_latex(el_func), r"\sin x")

        # Unicode operator mapping
        el_uni = _xml("<m:oMath><m:r><m:t>∵a×b÷c≤d≥e≠f±g∓h·∞+π+90°∠A△B⊥C∥D≈1∴2−1</m:t></m:r></m:oMath>")
        ltx_uni = lwf.omml_to_latex(el_uni)
        for token in (
            r"\because",
            r"\times",
            r"\div",
            r"\le",
            r"\ge",
            r"\ne",
            r"\pm",
            r"\mp",
            r"\cdot",
            r"\infty",
            r"\pi",
            r"^\circ",
            r"\angle",
            r"\triangle",
            r"\perp",
            r"\parallel",
            r"\approx",
            r"\therefore",
            "2-1",
        ):
            self.assertIn(token, ltx_uni)

    def test_extract_paragraph_order_and_skip_fallback(self):
        p_el = _xml(
            "<w:p>"
            "<w:r><w:t>见</w:t></w:r>"
            "<w:hyperlink><w:r><w:t>例1</w:t></w:r></w:hyperlink>"
            "<w:r><w:t>：</w:t></w:r>"
            "<mc:AlternateContent>"
            '<mc:Choice Requires="w14"><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></mc:Choice>'
            "<mc:Fallback><w:r><w:t>SHOULD_NOT_APPEAR</w:t></w:r></mc:Fallback>"
            "</mc:AlternateContent>"
            "<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>"
            "<w:r><w:t>完成</w:t></w:r>"
            "</w:p>"
        )
        txt = lwf.extract_paragraph_text_with_latex(p_el)
        self.assertEqual(txt, r"见例1：$\frac{1}{2}$ $x$完成")
        self.assertNotIn("SHOULD_NOT_APPEAR", txt)

    def test_parse_document_bytes_extracts_bare_omml(self):
        raw = _build_synthetic_jyeoo_docx()
        # Sanity check: raw python-docx drops OMML
        raw_doc = DocxDocument(io.BytesIO(raw))
        self.assertEqual(raw_doc.paragraphs[0].text.strip(), "1. 解方程：。")

        parsed = doc_studio.parse_document_bytes("synthetic_exam.docx", raw)
        self.assertTrue(parsed["ok"])
        self.assertEqual(parsed["formula_count"], 4)  # 3 in body + 1 in table cell
        text = parsed["extracted_text"]
        self.assertIn(r"$\frac{2x-1}{3}=1$", text)
        self.assertIn("$x+1=5$", text)
        self.assertIn(r"$\begin{cases}x+y=5 \\ 2x-y=1\end{cases}$", text)
        self.assertIn(r"$\sqrt{\frac{9}{4}}$", text)

    def test_ensure_docx_omml_quicklook_compat_idempotent_and_no_dup_parse(self):
        raw = _build_synthetic_jyeoo_docx()
        doc = DocxDocument(io.BytesIO(raw))

        wrapped_1 = doc_studio.ensure_docx_omml_quicklook_compat(doc)
        self.assertEqual(wrapped_1, 5)  # 3 body + 1 table + 1 header

        # Idempotent re-run must wrap 0 additional elements and never double-wrap
        wrapped_2 = doc_studio.ensure_docx_omml_quicklook_compat(doc)
        self.assertEqual(wrapped_2, 0)

        out_buf = io.BytesIO()
        doc.save(out_buf)
        wrapped_bytes = out_buf.getvalue()

        # Verify zero bare <m:oMath> in BOTH document.xml and header1.xml, no nested AlternateContent,
        # and <m:fPr><m:type m:val="bar"/> added + redundant <m:box> unwrapped
        qa = lwf.inspect_docx_quality(wrapped_bytes)
        self.assertTrue(qa["ok"], f"Unexpected docx QA issues: {qa}")
        self.assertEqual(qa["total_omath"], 4)
        self.assertEqual(qa["wrapped_alt_content"], 4)
        self.assertEqual(qa["bare_omath"], 0)

        with zipfile.ZipFile(io.BytesIO(wrapped_bytes)) as zf:
            doc_root = etree.fromstring(zf.read("word/document.xml"))
            self.assertEqual(len(doc_root.xpath(".//*[local-name()='box']")), 0)
            for f_el in doc_root.xpath(".//*[local-name()='f']"):
                t_els = f_el.xpath("./*[local-name()='fPr']/*[local-name()='type']")
                self.assertTrue(t_els, "Missing <m:fPr><m:type/> on <m:f>")
                self.assertEqual(t_els[0].get(f"{{{M_NS}}}val"), "bar")
            # No nested AlternateContent
            nested_ac = doc_root.xpath(".//*[local-name()='AlternateContent']//*[local-name()='AlternateContent']")
            self.assertEqual(len(nested_ac), 0)
            # 2D fraction & radical produced embedded transparent PNG fallbacks; simple equation got Cambria Math
            media_pngs = [n for n in zf.namelist() if n.startswith("word/media/") and n.endswith(".png")]
            self.assertGreaterEqual(len(media_pngs), 2)
            fb_drawings = doc_root.xpath(".//*[local-name()='Fallback']//*[local-name()='drawing']")
            self.assertGreaterEqual(len(fb_drawings), 2)
            # Empty <m:fPr/> also receives <m:type m:val="bar"/>
            empty_fpr_el = _xml("<m:oMath><m:f><m:fPr/><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>3</m:t></m:r></m:den></m:f></m:oMath>")
            lwf._unwrap_redundant_omml_boxes(empty_fpr_el)
            self.assertEqual(empty_fpr_el.xpath(".//*[local-name()='fPr']/*[local-name()='type']")[0].get(f"{{{M_NS}}}val"), "bar")
            # Header also wrapped with 0 bare oMath
            hdr_names = [n for n in zf.namelist() if n.startswith("word/header") and n.endswith(".xml")]
            self.assertTrue(hdr_names)
            for hn in hdr_names:
                h_root = etree.fromstring(zf.read(hn))
                bare_h = h_root.xpath(".//*[local-name()='oMath' and not(ancestor::*[local-name()='AlternateContent'])]")
                self.assertEqual(len(bare_h), 0)

        # Parsing wrapped docx must NOT duplicate formulas from <mc:Fallback>!
        parsed_before = doc_studio.parse_document_bytes("before.docx", raw)
        parsed_after = doc_studio.parse_document_bytes("after.docx", wrapped_bytes)
        self.assertEqual(parsed_after["extracted_text"], parsed_before["extracted_text"])
        self.assertEqual(parsed_after["formula_count"], parsed_before["formula_count"])

        # End-to-end `_apply_docx_edits` (called by `edit_docx_in_place`) wraps all bare OMML
        edited_bytes, stats = doc_studio._apply_docx_edits(raw, {"remove_answers": "none"})
        self.assertEqual(stats["wrapped_omml_fallbacks"], 5)
        self.assertEqual(lwf.inspect_docx_quality(edited_bytes)["bare_omath"], 0)

    def test_sandbox_ast_allows_verify_prelude(self):
        doc_studio._validate_sandbox_ast(lwf._SYMPY_VERIFY_PRELUDE)

    @unittest.skipIf(sp is None, "sympy not installed in this Python interpreter")
    def test_sympy_core_helpers_and_batch_verify(self):
        x, y = sp.symbols("x y")
        # 56b31cab: mutual inverse reparameterization
        sol_y_free = {x: 1 - y, y: y}
        self.assertTrue(lwf.edupi_solutions_equivalent(sol_y_free, {"x": x, "y": 1 - x}, ["x", "y"], [x, y]))
        self.assertTrue(lwf.edupi_solutions_equivalent(sol_y_free, {"x": 1 - y, "y": y}, ["x", "y"], [x, y]))
        self.assertFalse(lwf.edupi_solutions_equivalent(sol_y_free, {"x": 0, "y": 1}, ["x", "y"], [x, y]))
        self.assertFalse(lwf.edupi_solutions_equivalent(sol_y_free, {"x": x, "y": 2 - x}, ["x", "y"], [x, y]))

        # 7aa7846e: monic nonzero polynomial factors modulo scalar multiples
        self.assertEqual(
            lwf.edupi_norm_nonzero_factors([2 * y], (x, y)),
            lwf.edupi_norm_nonzero_factors([-5 * y ** 2], (x, y)),
        )
        self.assertEqual(
            lwf.edupi_norm_nonzero_factors([3 * x - 6 * y], (x, y)),
            lwf.edupi_norm_nonzero_factors([6 * y - 3 * x], (x, y)),
        )
        self.assertEqual(lwf.edupi_norm_nonzero_factors([7], (x, y)), frozenset())
        self.assertNotEqual(
            lwf.edupi_norm_nonzero_factors([x * y], (x, y)),
            lwf.edupi_norm_nonzero_factors([x], (x, y)),
        )

        # Verify _run_sympy_batch_verify preloads both helpers and passes sandbox AST validation
        def _fake_sandbox(code: str):
            doc_studio._validate_sandbox_ast(code)
            env = {"sp": sp}
            exec(compile(code, "<test-sandbox>", "exec"), env, env)
            return {"ok": True, "result": json.dumps(env.get("result"))}

        plan = {
            "sections": [
                {
                    "heading": "一、测试",
                    "items": [
                        {
                            "num": "1",
                            "kind": "calc",
                            "verify_py": "ans = edupi_solutions_equivalent({x: 1-y, y: y}, {'x': x, 'y': 1-x}, ['x','y'], [x,y])",
                            "answer": "True",
                        },
                        {
                            "num": "2",
                            "kind": "calc",
                            "verify_py": "ans = (edupi_norm_nonzero_factors([2*y], (x, y)) == edupi_norm_nonzero_factors([-3*y], (x, y)))",
                            "answer": "True",
                        },
                    ],
                }
            ]
        }
        passed, total, rep = lwf._run_sympy_batch_verify(plan, _fake_sandbox)
        self.assertEqual((passed, total), (2, 2))
        self.assertEqual([r["computed"] for r in rep], ["True", "True"])

    def test_reconcile_sympy_answer_variants(self):
        # Single negative fraction repair
        it1 = {"kind": "calc", "stem": "解方程", "answer": r"$x = \dfrac{3}{4}$"}
        st1, _ = lwf.reconcile_sympy_answer(it1, "-3/4")
        self.assertEqual(st1, "repaired")
        self.assertEqual(it1["answer"], r"$x = -\dfrac{3}{4}$")

        # Single negative fraction match
        it1_ok = {"kind": "calc", "stem": "解方程", "answer": r"$x = -\dfrac{3}{4}$"}
        self.assertEqual(lwf.reconcile_sympy_answer(it1_ok, "-3/4")[0], "matched")

        # Multiple roots match (different order & separators)
        it_mr_ok = {"kind": "calc", "stem": "解方程", "answer": "$x_1 = 3, x_2 = -2$"}
        self.assertEqual(lwf.reconcile_sympy_answer(it_mr_ok, "[-2, 3]")[0], "matched")
        it_mr_semi = {"kind": "fill", "stem": "求根", "answer": "3; -2"}
        self.assertEqual(lwf.reconcile_sympy_answer(it_mr_semi, "{-2, 3}")[0], "matched")
        it_mr_pm = {"kind": "calc", "stem": "解方程", "answer": r"$x = \pm 2$"}
        self.assertEqual(lwf.reconcile_sympy_answer(it_mr_pm, "[-2, 2]")[0], "matched")

        # Multiple roots repair when claimed is wrong
        it_mr_bad = {"kind": "calc", "stem": "解方程", "answer": "$x_1 = 2, x_2 = -3$"}
        st_mr, _ = lwf.reconcile_sympy_answer(it_mr_bad, "[-2, 3]")
        self.assertEqual(st_mr, "repaired")
        self.assertIn("-2", it_mr_bad["answer"])
        self.assertIn("3", it_mr_bad["answer"])

        # Choice question matching & repair & mismatch
        it_ch_fix = {"kind": "choice", "options": ["1", "2", r"$\dfrac{3}{2}$", "4"], "answer": "A"}
        st_cf, _ = lwf.reconcile_sympy_answer(it_ch_fix, "3/2")
        self.assertEqual(st_cf, "repaired")
        self.assertEqual(it_ch_fix["answer"], "C")

        it_ch_miss = {"kind": "choice", "options": ["1", "2", "3", "4"], "answer": "B"}
        st_cm, _ = lwf.reconcile_sympy_answer(it_ch_miss, "99")
        self.assertEqual(st_cm, "option_mismatch")
        self.assertEqual(it_ch_miss["answer"], "B")

        if sp is not None:
            # Symbolic equivalence & repair
            it_sym_ok = {"kind": "fill", "stem": "化简", "answer": "$1 + 2x$"}
            self.assertEqual(lwf.reconcile_sympy_answer(it_sym_ok, "2*x + 1")[0], "matched")

            it_sym_bad = {"kind": "fill", "stem": "化简", "answer": "$2x + 5$"}
            st_sb, _ = lwf.reconcile_sympy_answer(it_sym_bad, "2*x + 1")
            self.assertEqual(st_sb, "repaired")
            self.assertIn("2 x + 1", it_sym_bad["answer"])

            # Parametric dict equivalence
            it_par = {"kind": "essay", "stem": "解方程组", "answer": "$x = x, y = 1 - x$"}
            self.assertEqual(lwf.reconcile_sympy_answer(it_par, "{x: 1 - y, y: y}")[0], "matched")

    def test_honest_verifier_summary_text(self):
        forbidden = ("答案全部一致", "其余题结构完整", "文字内容已检查完整")
        s_partial, h_partial = lwf.build_verifier_summary(total_items=5, total_chk=3, passed_cnt=3, failed_cnt=0, repaired_answers=0)
        self.assertEqual(s_partial, "已自动验算 3/5 题，另有 2 题未提供验算脚本（待人工复核）")
        self.assertEqual(h_partial, "3/5 题已验算")
        for bad in forbidden:
            self.assertNotIn(bad, s_partial)

        s_zero, h_zero = lwf.build_verifier_summary(total_items=4, total_chk=0, passed_cnt=0, failed_cnt=0, repaired_answers=0)
        self.assertEqual(s_zero, "已自动验算 0/4 题，另有 4 题未提供验算脚本（待人工复核）")
        self.assertEqual(h_zero, "0/4 题待复核")
        for bad in forbidden:
            self.assertNotIn(bad, s_zero)

        s_rep, _ = lwf.build_verifier_summary(total_items=5, total_chk=4, passed_cnt=3, failed_cnt=1, repaired_answers=2)
        self.assertIn("自动修正 2 处", s_rep)
        self.assertIn("待人工复核", s_rep)
        for bad in forbidden:
            self.assertNotIn(bad, s_rep)

        s_all, _ = lwf.build_verifier_summary(total_items=5, total_chk=5, passed_cnt=5, failed_cnt=0, repaired_answers=0)
        self.assertEqual(s_all, "已自动验算 5/5 题，全部验算一致")

    def test_deterministic_pdf_and_docx_quality_inspectors(self):
        fake_pdf = b"%PDF-1.5\n" + b"0" * 300
        tex_bad = r"\begin{document}" + "\n姓名：________\n1. 解答：________\n" + r"\end{document}"
        qa_pdf = lwf.inspect_pdf_quality(fake_pdf, tex_source=tex_bad, overfull_count=2, no_essay_underlines=True)
        self.assertFalse(qa_pdf["ok"])
        self.assertEqual(qa_pdf["overfull_count"], 2)
        self.assertEqual(qa_pdf["leaked_underlines"], 1)  # header line excluded, body line caught

        qa_empty = lwf.inspect_pdf_quality(b"", tex_source="", overfull_count=0)
        self.assertTrue(qa_empty["is_empty"])
        self.assertFalse(qa_empty["ok"])

        # Dirty docx with bare oMath, leaked $...$, \dfrac, and ________
        bad_doc = DocxDocument()
        p = bad_doc.add_paragraph(r"计算 $x+1$ 和 \dfrac{1}{2} ________")
        p._p.append(_xml("<m:oMath><m:r><m:t>y=2</m:t></m:r></m:oMath>"))
        buf = io.BytesIO()
        bad_doc.save(buf)
        qa_docx = lwf.inspect_docx_quality(buf.getvalue(), no_essay_underlines=True)
        self.assertFalse(qa_docx["ok"])
        self.assertEqual(qa_docx["total_omath"], 1)
        self.assertEqual(qa_docx["bare_omath"], 1)
        self.assertGreaterEqual(qa_docx["leaked_dollar_math"], 1)
        self.assertGreaterEqual(qa_docx["leaked_latex_macros"], 1)
        self.assertEqual(qa_docx["leaked_underlines"], 1)

    def test_step4_critic_max_pages_honest_vision_and_overfull_repair(self):
        fake_pdf_v1 = b"%PDF-1.5\n" + b"A" * 300
        fake_pdf_v2 = b"%PDF-1.5\n" + b"B" * 300
        captured_max_pages: list[int] = []
        compile_calls = {"n": 0}

        def _fake_compile(_tex: str):
            compile_calls["n"] += 1
            if compile_calls["n"] == 1:
                return {"ok": True, "pdf_bytes": fake_pdf_v1, "page_count": 4, "overfull_count": 2}
            return {"ok": True, "pdf_bytes": fake_pdf_v2, "page_count": 4, "overfull_count": 0}

        def _fake_render(_pdf: bytes, max_pages: int = 3, dpi: int = 110):
            captured_max_pages.append(max_pages)
            return [b"\x89PNG\r\n\x1a\nfake"] * 4

        def _fake_llm(cfg, sys_prompt, user_content, **_kw):
            if cfg.get("role") == "vision":
                raise TimeoutError("request timed out")
            return {"fixed_tex": r"\documentclass{ctexart}\begin{document}repaired\end{document}"}

        uploaded: dict = {}

        def _fake_upload(_cfg, **kw):
            uploaded.update(kw)
            return {"ok": True, "asset_id": "test-asset"}

        body = {
            "workspace_id": "ws-test",
            "title": "合成数学练习",
            "content_markdown": "1. 计算 $1+1$",
            "output_format": "latex_pdf",
            "llm_cfg": {"api_key": "test-key", "role": "text"},
            "vision_cfg": {"api_key": "test-vkey", "role": "vision"},
        }
        with (
            mock.patch.object(lwf, "compile_xelatex_pdf", side_effect=_fake_compile),
            mock.patch.object(lwf, "render_pdf_pages_png", side_effect=_fake_render),
            mock.patch.object(lwf, "_call_llm_json", side_effect=_fake_llm),
        ):
            events = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body=body,
                    resolve_spec_fn=lambda _b: {"page_layout": "a4_portrait", "margins_cm": {"top": 2}, "no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", ""),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=_fake_upload,
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )

        self.assertEqual(captured_max_pages, [6])
        final_ev = events[-1]
        critic_stage = final_ev["workflow"]["stages"][3]
        self.assertEqual(critic_stage["status"], "repaired")
        self.assertIn("视觉审图超时，仅完成结构核查", critic_stage["detail"])
        self.assertNotIn("视觉质检通过", critic_stage["summary"])
        self.assertEqual(uploaded["content_bytes"], fake_pdf_v2)

    def test_step4_critic_no_vision_fallback_and_word_qa(self):
        fake_pdf_orig = b"%PDF-1.5\n" + b"X" * 300
        uploaded_pdf: dict = {}

        # Case 1: no vision_cfg + overfull=2 where LLM repair throws -> keeps original PDF honestly
        with (
            mock.patch.object(lwf, "compile_xelatex_pdf", return_value={"ok": True, "pdf_bytes": fake_pdf_orig, "page_count": 2, "overfull_count": 2}),
            mock.patch.object(lwf, "render_pdf_pages_png", return_value=[b"\x89PNG\r\n\x1a\n"] * 2),
            mock.patch.object(lwf, "_call_llm_json", side_effect=RuntimeError("llm down")),
        ):
            events = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body={
                        "workspace_id": "ws-test",
                        "title": "回退测试",
                        "content_markdown": "1. 计算 $2+2$",
                        "output_format": "latex_pdf",
                        "llm_cfg": {"api_key": "k"},
                    },
                    resolve_spec_fn=lambda _b: {"page_layout": "a4_portrait", "margins_cm": {"top": 2}, "no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", ""),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=lambda _cfg, **kw: uploaded_pdf.update(kw) or {"ok": True},
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )
        cs = events[-1]["workflow"]["stages"][3]
        self.assertEqual(cs["status"], "done")
        self.assertIn("已完成结构与公式核查（未启用视觉审图）", cs["detail"])
        self.assertNotIn("视觉质检通过", cs["summary"])
        self.assertEqual(uploaded_pdf["content_bytes"], fake_pdf_orig)

        # Case 2: Vision Critic pass=False with issues (even with overfull=0) triggers LLM TeX repair
        fake_pdf_fixed = b"%PDF-1.5\n" + b"Y" * 300
        comp_seq = iter([
            {"ok": True, "pdf_bytes": fake_pdf_orig, "page_count": 2, "overfull_count": 0},
            {"ok": True, "pdf_bytes": fake_pdf_fixed, "page_count": 2, "overfull_count": 0},
        ])
        uploaded_v: dict = {}

        def _fake_llm_v(cfg, _sys, _usr, **_kw):
            if cfg.get("role") == "vision":
                return {"pass": False, "score": 68, "summary": "第2页长公式靠边", "blank_scale_adjust": 1.0, "issues": ["第2页公式溢出右边距"]}
            return {"fixed_tex": r"\documentclass{ctexart}\begin{document}fixed\end{document}"}

        with (
            mock.patch.object(lwf, "compile_xelatex_pdf", side_effect=lambda _t: next(comp_seq)),
            mock.patch.object(lwf, "render_pdf_pages_png", return_value=[b"\x89PNG\r\n\x1a\n"] * 2),
            mock.patch.object(lwf, "_call_llm_json", side_effect=_fake_llm_v),
        ):
            ev_v = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body={
                        "workspace_id": "ws-test",
                        "title": "视觉精修测试",
                        "content_markdown": "1. 计算 $3+3$",
                        "output_format": "latex_pdf",
                        "llm_cfg": {"api_key": "k", "role": "text"},
                        "vision_cfg": {"api_key": "vk", "role": "vision"},
                    },
                    resolve_spec_fn=lambda _b: {"page_layout": "a4_portrait", "margins_cm": {"top": 2}, "no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", ""),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=lambda _cfg, **kw: uploaded_v.update(kw) or {"ok": True},
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )
        self.assertEqual(ev_v[-1]["workflow"]["stages"][3]["status"], "repaired")
        self.assertEqual(uploaded_v["content_bytes"], fake_pdf_fixed)

        # Case 3: Word output reports exact bare/wrapped counts honestly
        raw_jyeoo = _build_synthetic_jyeoo_docx()
        ev_w = list(
            lwf.run_teaching_doc_workflow_stream(
                cfg={},
                body={
                    "workspace_id": "ws-test",
                    "title": "Word质检测试",
                    "content_markdown": "1. 测试",
                    "output_format": "word_docx",
                },
                resolve_spec_fn=lambda _b: {"no_essay_underlines": True},
                build_docx_fn=lambda _b: (raw_jyeoo, "合成测试文档"),
                run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                upload_asset_fn=lambda _cfg, **kw: {"ok": True},
                safe_filename_fn=lambda name, ext: f"{name}.{ext}",
            )
        )
        ws = ev_w[-1]["workflow"]["stages"][3]
        self.assertIn("裸公式 4 处", ws["detail"])
        self.assertIn("未启用视觉审图", ws["summary"])
        self.assertNotIn("检查通过", ws["summary"])

    def test_jyeoo_nested_omath_inside_w_r(self):
        """Real Jyeoo .docx exports nest <m:oMath> inside <w:r>; ensure extraction & non-nested QuickLook wrap."""
        from lxml import etree as _et
        import docx as _docx
        import io as _io

        doc = _docx.Document()
        p = doc.add_paragraph()
        p._p.append(
            _et.fromstring(
                '<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
                ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">'
                '<w:t>解方程</w:t>'
                '<m:oMath><m:f><m:num><m:r><m:t>x-1</m:t></m:r></m:num>'
                '<m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:r><m:t>=1</m:t></m:r></m:oMath>'
                '<w:t>的解为</w:t>'
                '</w:r>'
            )
        )
        extracted = lwf.extract_paragraph_text_with_latex(p._p)
        self.assertIn(r"$\frac{x-1}{2}=1$", extracted)
        self.assertIn("解方程", extracted)
        self.assertIn("的解为", extracted)

        ds = _load_doc_studio_module()
        wrapped = ds.ensure_docx_omml_quicklook_compat(doc)
        self.assertEqual(wrapped, 1)
        # Ensure zero nested <w:r> inside <w:r>
        nested_runs = p._p.xpath(".//*[local-name()='r']//*[local-name()='r' and namespace-uri()='http://schemas.openxmlformats.org/wordprocessingml/2006/main']")
        self.assertEqual(len(nested_runs), 0)
        buf = _io.BytesIO()
        doc.save(buf)
        q = lwf.inspect_docx_quality(buf.getvalue())
        self.assertEqual(q["total_omath"], 1)
        self.assertEqual(q["bare_omath"], 0)
        self.assertEqual(q["wrapped_alt_content"], 1)
        # Re-extract after wrap must preserve text without duplicating formula
        doc2 = _docx.Document(_io.BytesIO(buf.getvalue()))
        re_ext = lwf.extract_paragraph_text_with_latex(doc2.paragraphs[0]._p)
        self.assertEqual(re_ext.count(r"\frac{x-1}{2}"), 1)

    def test_blank_pdf_guard_rescues_pre_md_and_blocks_empty_shell(self):
        """M73.1: empty planner sections must rescue pre_md when present, and abort (no upload) when absent."""
        # 1. Normalize alternate LLM shapes (layers / questions)
        norm = lwf._normalize_plan_sections({
            "title": "分层练习",
            "layers": [{"name": "A层基础", "questions": [{"question": "解方程 $2x-1=5$", "answer": "$x=3$"}]}],
        })
        secs, items, extras = lwf._count_plan_content(norm)
        self.assertEqual((secs, items, extras), (1, 1, 0))
        self.assertEqual(norm["sections"][0]["heading"], "A层基础")
        self.assertEqual(norm["sections"][0]["items"][0]["stem"], "解方程 $2x-1=5$")

        # 2. Empty planner sections + NO pre_md -> hard abort, upload NEVER called
        uploaded_calls = []
        with mock.patch.object(lwf, "_call_llm_json", return_value={"title": "空作业", "sections": []}):
            evs = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body={
                        "workspace_id": "ws-test",
                        "title": "空作业",
                        "requirements": "出 6 道方程题",
                        "output_format": "latex_pdf",
                        "llm_cfg": {"base_url": "http://127.0.0.1", "api_key": "k", "model_id": "m"},
                    },
                    resolve_spec_fn=lambda _b: {"no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", "x"),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=lambda _cfg, **kw: uploaded_calls.append(kw) or {"ok": True},
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )
        self.assertFalse(evs[-1]["ok"])
        self.assertEqual(evs[-1]["workflow"]["status"], "error")
        self.assertIn("空白", evs[-1]["error"])
        self.assertEqual(len(uploaded_calls), 0)

        # 3. Empty planner sections + rich pre_md -> rescues pre_md instead of compiling blank shell
        captured_tex = []
        rich_md = "## A 层基础\n1. 解方程：$\\dfrac{x-1}{2} - \\dfrac{2+3x}{3} = 1$\n2. 若关于 $x$ 的方程 $2x+m=7$ 的解为 $x=2$，求 $m$ 的值。\n"
        with (
            mock.patch.object(lwf, "_call_llm_json", return_value={"title": "12月7日作业", "sections": []}),
            mock.patch.object(
                lwf,
                "compile_xelatex_pdf",
                side_effect=lambda tex: (captured_tex.append(tex), {"ok": True, "pdf_bytes": b"%PDF-1.5\n" + b"0" * 600, "page_count": 1, "overfull_count": 0})[1],
            ),
            mock.patch.object(lwf, "render_pdf_pages_png", return_value=[]),
        ):
            evs2 = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body={
                        "workspace_id": "ws-test",
                        "title": "12月7日作业",
                        "request_prompt": "按 A/B/C 层排版",
                        "content_markdown": rich_md,
                        "output_format": "latex_pdf",
                        "llm_cfg": {"base_url": "http://127.0.0.1", "api_key": "k", "model_id": "m"},
                    },
                    resolve_spec_fn=lambda _b: {"no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", "x"),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=lambda _cfg, **kw: {"ok": True, "artifact_id": "a1", "storage_path": "ws/a1.pdf"},
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )
        self.assertTrue(evs2[-1]["ok"])
        self.assertTrue(captured_tex and "2x+m=7" in captured_tex[0])
        self.assertNotIn("0 个板块", evs2[-1]["workflow"]["stages"][0]["summary"])

        # 4. Planner exception (e.g. empty JSON response) + rich pre_md -> rescues pre_md
        with (
            mock.patch.object(lwf, "_call_llm_json", side_effect=json.JSONDecodeError("Expecting value", "", 0)),
            mock.patch.object(
                lwf,
                "compile_xelatex_pdf",
                return_value={"ok": True, "pdf_bytes": b"%PDF-1.5\n" + b"0" * 600, "page_count": 1, "overfull_count": 0},
            ),
            mock.patch.object(lwf, "render_pdf_pages_png", return_value=[]),
        ):
            evs3 = list(
                lwf.run_teaching_doc_workflow_stream(
                    cfg={},
                    body={
                        "workspace_id": "ws-test",
                        "title": "12月7日作业",
                        "request_prompt": "按模板排版",
                        "content_markdown": rich_md,
                        "output_format": "latex_pdf",
                        "llm_cfg": {"base_url": "http://127.0.0.1", "api_key": "k", "model_id": "m"},
                    },
                    resolve_spec_fn=lambda _b: {"no_essay_underlines": True},
                    build_docx_fn=lambda _b: (b"", "x"),
                    run_python_fn=lambda _c: {"ok": True, "result": "[]"},
                    upload_asset_fn=lambda _cfg, **kw: {"ok": True, "artifact_id": "a2", "storage_path": "ws/a2.pdf"},
                    safe_filename_fn=lambda name, ext: f"{name}.{ext}",
                )
            )
        self.assertTrue(evs3[-1]["ok"])

    def test_m74_mcq_no_giant_blanks_even_with_blank_line_and_equation_kw(self):
        md = (
            "## 一、选择题\n"
            "1. 在解方程 $\\frac{x-1}{2}-1=\\frac{2x+3}{3}$ 时，去分母正确的是（ ）\n"
            "\n"
            "A. $3(x-1)-1=2(2x+3)$\n"
            "B. $3(x-1)-6=2(2x+3)$\n"
            "C. $3x-1-6=4x+3$\n"
            "D. $3(x-1)+6=2(2x+3)$\n"
            "\n"
            "2. 下列变形正确的是（ ）\n"
            "\n"
            "A. $x=1$  B. $x=2$  C. $x=3$  D. $x=4$\n"
            "\n"
            "## 二、解答题\n"
            "3. 解方程：$\\frac{x-1}{2}-1=\\frac{2x+3}{3}$\n"
        )
        spec = {
            "question_blank_lines": 3,
            "calc_blank_lines": 5,
            "essay_blank_lines": 6,
            "challenge_blank_lines": 9,
            "add_solve_prefix": False,
        }
        tex = lwf._markdown_block_to_tex(md, spec, is_answer_key=False)
        mcq_part, essay_part = tex.split("二、解答题", 1)
        self.assertNotIn(r"\vspace*{", mcq_part, f"MCQ must not receive giant calc/question blanks: {mcq_part}")
        self.assertIn(r"\vspace{3pt}", mcq_part)
        self.assertIn(r"\vspace*{2.8cm}", essay_part, "Open solve question must retain calc writing space")

        # Also test standalone stem without section header & missing options line, containing 解方程 + 正确的是
        md_no_sec = "1. 在解方程 $2x=4$ 时，下列说法正确的是（ ）\n2. 解方程：$3x-1=8$\n"
        tex2 = lwf._markdown_block_to_tex(md_no_sec, spec, is_answer_key=False)
        p1, p2 = tex2.split("2. 解方程", 1)
        self.assertNotIn(r"\vspace*{", p1)
        self.assertIn(r"\vspace*{2.8cm}", p2)

        # structured_plan_to_school_latex MCQ options must get compact \vspace{3pt} even when q_blanks=3
        plan = {
            "title": "小测",
            "sections": [
                {
                    "heading": "一、选择题",
                    "items": [
                        {
                            "num": "1",
                            "kind": "choice",
                            "stem": "在解方程 $2x=6$ 时，正确的是（ ）",
                            "options": ["$x=1$", "$x=2$", "$x=3$", "$x=4$"],
                            "answer": "C",
                        }
                    ],
                },
                {
                    "heading": "二、填空题",
                    "items": [
                        {
                            "num": "2",
                            "kind": "fill",
                            "stem": "若 $x+1=3$，则 $x=\\underline{\\hspace{1cm}}$。",
                            "answer": "2",
                        }
                    ],
                },
            ],
        }
        plan_tex = lwf.structured_plan_to_school_latex(plan, spec, use_edupi_class=False)
        mcq_sec, fill_sec = plan_tex.split("二、填空题", 1)
        self.assertNotIn(r"\vspace*{", mcq_sec)
        self.assertIn(r"\vspace{3pt}", mcq_sec)
        # Fill blank capped at 1 line (0.56cm), never 3 lines (1.68cm)
        self.assertIn(r"\vspace*{0.56cm}", fill_sec)
        self.assertNotIn(r"\vspace*{1.68cm}", fill_sec)

    def test_m74_call_llm_json_deepseek_thinking_disable_and_400_fallback(self):
        sent_payloads: list[dict] = []

        class _FakeResp:
            def __init__(self, body_obj: dict):
                self._raw = json.dumps(body_obj).encode("utf-8")

            def read(self):
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def _fake_urlopen_ok(req, timeout=0):
            sent_payloads.append(json.loads(req.data.decode("utf-8")))
            return _FakeResp({"choices": [{"finish_reason": "stop", "message": {"content": '{"ok": true}'}}]})

        with mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen_ok):
            res = lwf._call_llm_json(
                {"base_url": "https://api.deepseek.com", "api_key": "test-key", "model_id": "deepseek-flash"},
                "sys",
                "user",
                max_tokens=4096,
            )
        self.assertEqual(res, {"ok": True})
        self.assertEqual(sent_payloads[0].get("thinking"), {"type": "disabled"})
        self.assertEqual(sent_payloads[0].get("response_format"), {"type": "json_object"})
        self.assertNotIn("enable_thinking", sent_payloads[0])

        # HTTP 400 on unsupported `thinking` -> strips `thinking` and bumps max_tokens to >= 16384
        sent_400: list[dict] = []

        def _fake_urlopen_400(req, timeout=0):
            pl = json.loads(req.data.decode("utf-8"))
            sent_400.append(pl)
            if len(sent_400) == 1:
                raise urllib.error.HTTPError(
                    req.full_url,
                    400,
                    "Bad Request",
                    {},
                    io.BytesIO(b'{"error":{"message":"unknown field: thinking"}}'),
                )
            return _FakeResp({"choices": [{"finish_reason": "stop", "message": {"content": '{"sections": []}'}}]})

        with mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen_400):
            res2 = lwf._call_llm_json(
                {"base_url": "https://api.deepseek.com", "api_key": "test-key", "model_id": "deepseek-flash"},
                "sys",
                "user",
                max_tokens=4096,
            )
        self.assertEqual(res2, {"sections": []})
        self.assertEqual(len(sent_400), 2)
        self.assertIn("thinking", sent_400[0])
        self.assertNotIn("thinking", sent_400[1])
        self.assertGreaterEqual(sent_400[1]["max_tokens"], 16384)

    def test_m74_sanitize_and_compile_latex_studio_variants_and_lesson_check(self):
        dirty_tex = (
            "\\documentclass[a4]{edupi-exam}\n"
            "\\edupiprofile{teacher-profile.tex}\n"
            "\\begin{document}\n"
            "\\immediate\\write18{id}\\input{/etc/passwd}\\newwrite\\foo\\verbatiminput{secret}\n"
            "\\includegraphics[width=3cm]{/etc/passwd}\n"
            "\\includegraphics{../escape.png}\n"
            "Hello\n"
            "\\end{document}\n"
        )
        cleaned = lwf._sanitize_user_latex_source(dirty_tex)
        self.assertIn("% [cloud-omitted] \\edupiprofile{teacher-profile.tex}", cleaned)
        self.assertNotIn("\\write18", cleaned)
        self.assertNotIn("\\immediate", cleaned)
        self.assertNotIn("\\input", cleaned)
        self.assertNotIn("\\newwrite", cleaned)
        self.assertNotIn("\\verbatiminput", cleaned)
        self.assertNotIn("/etc/passwd", cleaned)
        self.assertNotIn("../escape.png", cleaned)

        # Dual-variant macro injection (student + teacher + mono + a3)
        calls: list[list[str] | None] = []

        def _fake_compile(tex_src, timeout_sec=40.0, macros=None):
            calls.append(list(macros or []))
            return {"ok": True, "pdf_bytes": b"%PDF-1.5\nok", "page_count": 2, "overfull_count": 0, "ms": 12}

        with mock.patch.object(lwf, "compile_xelatex_pdf", side_effect=_fake_compile):
            out = lwf.compile_latex_studio_variants(
                "\\documentclass{edupi-exam}\n\\begin{document}\nHi\n\\end{document}\n",
                mode="both",
                mono=True,
                paper="a3",
            )
        self.assertTrue(out["ok"])
        self.assertEqual(out["doc_class"], "edupi-exam")
        self.assertEqual(len(out["variants"]), 2)
        self.assertEqual(out["variants"][0]["label"], "学生版")
        self.assertEqual(out["variants"][1]["label"], "教师解析版")
        self.assertEqual(calls[0], ["EduPiForceStudent", "EduPiForceMono", "EduPiForceAThree"])
        self.assertEqual(calls[1], ["EduPiForceTeacher", "EduPiForceMono", "EduPiForceAThree"])

        # Lesson plan duration check
        lp_tex = (
            "\\documentclass{edupi-lessonplan}\n"
            "\\lpmeta{lesson={数轴}, duration={40}}\n"
            "\\begin{document}\n"
            "\\begin{lpstage}{情境导入}{5}{激活经验}\\stagescaffold{追问}\\end{lpstage}\n"
            "\\begin{lpstage}{核心探究}{20}{建立概念}\\end{lpstage}\n"
            "\\begin{lpstage}{巩固小结}{15}{检测达标}\\end{lpstage}\n"
            "\\blackboard{主}{副}\n"
            "\\begin{tierhomework}A/B/C\\end{tierhomework}\n"
            "\\end{document}\n"
        )
        chk_ok = lwf.check_lessonplan_durations(lp_tex)
        self.assertTrue(chk_ok["ok"])
        self.assertEqual(chk_ok["declared_duration"], 40)
        self.assertEqual(chk_ok["total_minutes"], 40)
        self.assertEqual(chk_ok["stage_count"], 3)

        chk_bad = lwf.check_lessonplan_durations(lp_tex.replace("duration={40}", "duration={45}"))
        self.assertFalse(chk_bad["ok"])
        self.assertIn("45", chk_bad["errors"][0])

    def test_m75_local_perception_feeder_parsers_and_recursion(self):
        import sqlite3
        import tempfile
        import time as _time

        fp = os.path.join(SCRIPTS_DIR, "edupi-local-perception-feeder.py")
        sp = importlib.util.spec_from_file_location("edupi_perception_feeder", fp)
        pf = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(pf)

        # 1. Epoch ms / s / ISO date parsing
        d_ms, s_ms = pf.parse_epoch_or_iso_date(1764864000000)
        self.assertIsNotNone(d_ms)
        self.assertIsNotNone(s_ms)
        d_iso, _ = pf.parse_epoch_or_iso_date("2026-12-06T09:00:00+08:00")
        self.assertEqual(d_iso, "2026-12-06")

        # 2. DingTalk todo parser: active uncompleted + recent overdue kept, stale overdue skipped
        now_ts = 1796400000.0
        my_tasks = {
            "data": {
                "todos": [
                    {"taskId": "t1", "subject": "提交七年级数学周测卷", "dueTime": int((now_ts + 86400) * 1000), "priority": 40},
                ]
            }
        }
        overdue = {
            "data": {
                "overdue": [
                    {"taskId": "t2", "subject": "近3天逾期教研汇总", "dueTime": int((now_ts - 3 * 86400) * 1000), "priority": 30},
                    {"taskId": "t3", "subject": "60天前历史逾期", "dueTime": int((now_ts - 60 * 86400) * 1000), "priority": 20},
                    {"taskId": "t1", "subject": "重复ID", "dueTime": int((now_ts - 86400) * 1000), "priority": 20},
                ]
            }
        }
        sigs, stats = pf.parse_dingtalk_todo_payload(my_tasks, overdue, now_ts=now_ts, overdue_window_days=14)
        refs = [s["source_ref"] for s in sigs]
        self.assertIn("dws_todo:t1", refs)
        self.assertIn("dws_todo:t2", refs)
        self.assertNotIn("dws_todo:t3", refs, "Stale >14d overdue must be skipped for noise control")
        self.assertEqual(stats["active_uncompleted"], 1)
        self.assertEqual(stats["overdue_recent"], 1)
        self.assertEqual(stats["overdue_stale_skipped"], 1)

        # 3. Calendar parser skips cancelled events
        cal = {
            "result": {
                "events": [
                    {"id": "e1", "summary": "七年级数学集体备课", "start": {"dateTime": "2026-12-07T14:00:00+08:00"}, "status": "confirmed"},
                    {"id": "e2", "summary": "已取消会议", "start": {"dateTime": "2026-12-07T16:00:00+08:00"}, "status": "cancelled"},
                ]
            }
        }
        csigs = pf.parse_dingtalk_calendar_payload(cal)
        self.assertEqual(len(csigs), 1)
        self.assertEqual(csigs[0]["source_ref"], "dws_cal:e1")

        # 4. Bounded recursive desktop scan picks nested .tex/.docx and prunes node_modules & deep >max_depth
        with tempfile.TemporaryDirectory() as td:
            sub = os.path.join(td, "数学备课", "第五章")
            os.makedirs(sub)
            with open(os.path.join(sub, "一元一次方程导学案.tex"), "w", encoding="utf-8") as f:
                f.write("\\documentclass{edupi-handout}\n")
            nm = os.path.join(td, "node_modules")
            os.makedirs(nm)
            with open(os.path.join(nm, "试卷.docx"), "w", encoding="utf-8") as f:
                f.write("ignored")
            too_deep = os.path.join(td, "a", "b", "c", "d")
            os.makedirs(too_deep)
            with open(os.path.join(too_deep, "期末试卷.pdf"), "w", encoding="utf-8") as f:
                f.write("too deep")
            found = pf.scan_desktop_dirs([td], days=7, max_depth=3)
            self.assertEqual(len(found), 1)
            self.assertIn("一元一次方程导学案", found[0]["title"])

            # 5. Read-only Desktop L5 SQLite bridge
            dbp = os.path.join(td, "l5.db")
            conn = sqlite3.connect(dbp)
            conn.execute(
                "CREATE TABLE edupi_mastra_workflow_snapshots (workflow_name TEXT, run_id TEXT, status TEXT, updated_at TEXT)"
            )
            now_iso = pf.datetime.datetime.now(tz=pf.CST_TZ).isoformat()
            conn.execute(
                "INSERT INTO edupi_mastra_workflow_snapshots VALUES ('morning-brief', 'run_abc', 'suspended', ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO edupi_mastra_workflow_snapshots VALUES ('old-job', 'run_done', 'completed', ?)",
                (now_iso,),
            )
            conn.commit()
            conn.close()
            ok_l5, l5_sigs = pf.scan_desktop_l5_db(dbp, days=7)
            self.assertTrue(ok_l5)
            self.assertEqual(len(l5_sigs), 1)
            self.assertEqual(l5_sigs[0]["source_ref"], "l5wf:run_abc")

    def test_m75_feeder_feishu_zhixue_cache_and_local_l5_push(self):
        import http.server
        import json as _json
        import tempfile
        import threading

        fp = os.path.join(SCRIPTS_DIR, "edupi-local-perception-feeder.py")
        sp = importlib.util.spec_from_file_location("edupi_perception_feeder_ext", fp)
        pf = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(pf)

        # 1. Feishu task / calendar / chat message parsers (skip completed & app messages)
        ft = pf.parse_feishu_task_payload({
            "ok": True,
            "data": {"items": [
                {"guid": "ft1", "summary": "提交七年级期中质量分析", "due": {"timestamp": "1796572800000"}},
                {"guid": "ft2", "summary": "已完成事项", "completed_at": "1796400000000"},
            ]},
        })
        self.assertEqual(len(ft), 1)
        self.assertEqual(ft[0]["source_kind"], "manual_clip")
        self.assertEqual(ft[0]["raw_context"]["provider"], "feishu")
        self.assertEqual(ft[0]["source_ref"], "lark_task:ft1")

        fc = pf.parse_feishu_calendar_payload({
            "ok": True,
            "data": {"items": [{"event_id": "fe1", "summary": "初一数学教研会", "start_time": {"date": "2026-12-08"}}]},
        })
        self.assertEqual(len(fc), 1)
        self.assertEqual(fc[0]["due_date"], "2026-12-08")

        fm = pf.parse_feishu_chat_messages("oc_1", "数学组", {
            "ok": True,
            "data": {"items": [
                {"message_id": "om_bot", "sender": {"sender_type": "app"}, "body": {"content": "{\"text\":\"机器人回复\"}"}},
                {"message_id": "om_1", "sender": {"sender_type": "user"}, "create_time": "1796572800000",
                 "body": {"content": "{\"text\":\"@_user_1 请明天下午前提交周测成绩汇总\"}"}},
            ]},
        })
        self.assertEqual(len(fm), 1)
        self.assertEqual(fm[0]["source_ref"], "lark_msg:om_1")
        self.assertEqual(fm[0]["action_kind"], "exam_review")

        # 2. Offline Zhixue cache scanner emits aggregate-only signals without student names
        with tempfile.TemporaryDirectory() as td:
            mem = os.path.join(td, ".edupi", "memory")
            os.makedirs(mem)
            with open(os.path.join(mem, "zhixue_store.json"), "w", encoding="utf-8") as f:
                _json.dump({
                    "built_at": "2026-11-23T17:30:00+08:00",
                    "source": {"month": "2026-11"},
                    "class": {"name": "七(3)班", "avg_score": 82.5, "submit_rate": 0.91, "submit_rate_prev": 0.96, "fail_count": 4},
                    "hw_review": {"gap_count": 3},
                }, f)
            with open(os.path.join(mem, "zhixue_insights.json"), "w", encoding="utf-8") as f:
                _json.dump({"built_at": "2026-11-23T17:30:00+08:00", "month": "2026-11", "insights": [{"text": "敏感学生姓名不应外泄"}]}, f)
            ok_zx, zx_sigs, zx_stats = pf.scan_zhixue_cache(td)
            self.assertTrue(ok_zx)
            self.assertEqual(len(zx_sigs), 2)
            self.assertEqual(zx_stats["insights_count"], 1)
            for s in zx_sigs:
                self.assertEqual(s["source_kind"], "zhixue")
                self.assertNotIn("敏感学生姓名", s["title"] + s["summary"])

            # 3. Local L5 /perception/ingest push verifies token & rejects non-loopback
            bad_ep = os.path.join(td, "bad-ep.json")
            with open(bad_ep, "w", encoding="utf-8") as f:
                _json.dump({"url": "http://example.com:9999", "pid": os.getpid(), "token": "secret"}, f)
            bad_res = pf.push_signals_to_local_l5(zx_sigs, endpoint_path=bad_ep)
            self.assertFalse(bad_res["ok"])
            self.assertEqual(bad_res["reason"], "non_loopback_url")

            received = []
            class Handler(http.server.BaseHTTPRequestHandler):
                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0"))
                    body = _json.loads(self.rfile.read(length).decode("utf-8"))
                    received.append((self.path, self.headers.get("x-edupi-l5-token"), body))
                    out = _json.dumps({"accepted": len(body.get("events", [])), "deduplicated": 0, "cruiseScheduled": True}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(out)))
                    self.end_headers()
                    self.wfile.write(out)
                def log_message(self, *args):
                    pass

            srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                good_ep = os.path.join(td, "good-ep.json")
                with open(good_ep, "w", encoding="utf-8") as f:
                    _json.dump({"url": f"http://127.0.0.1:{srv.server_address[1]}", "pid": os.getpid(), "token": "tok_test_123"}, f)
                res = pf.push_signals_to_local_l5(ft + zx_sigs, endpoint_path=good_ep, trigger_cruise=True)
                self.assertTrue(res["ok"])
                self.assertEqual(res["accepted"], 3)
                self.assertEqual(len(received), 1)
                self.assertEqual(received[0][0], "/perception/ingest")
                self.assertEqual(received[0][1], "tok_test_123")
                sources = [ev["source"] for ev in received[0][2]["events"]]
                self.assertEqual(sources, ["im_message", "zhixue_score_alert", "zhixue_score_alert"])
            finally:
                srv.shutdown()
                srv.server_close()

            # 4. Atomic spool-dir folding preserves concurrent Desktop writes during HTTP drain
            spool_dir = os.path.join(td, pf.OFFLINE_SPOOL_DIRNAME)
            os.makedirs(spool_dir, mode=0o700, exist_ok=True)
            with open(os.path.join(spool_dir, "00000000000001-batch1.jsonl"), "w", encoding="utf-8") as f:
                f.write(_json.dumps({"eventId": "sp-1", "source": "im_message", "content": "离线事件1"}) + "\n")
            with open(os.path.join(spool_dir, ".tmp-inflight.jsonl"), "w", encoding="utf-8") as f:
                f.write(_json.dumps({"eventId": "sp-tmp", "source": "im_message", "content": "未完成临时文件"}) + "\n")

            spool_received = []
            injected = {"done": False}

            class SpoolHandler(http.server.BaseHTTPRequestHandler):
                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0"))
                    body = _json.loads(self.rfile.read(length).decode("utf-8"))
                    spool_received.append(body)
                    # Simulate a concurrent Desktop TS spool write while HTTP POST is in flight
                    if not injected["done"]:
                        injected["done"] = True
                        with open(os.path.join(spool_dir, "00000000000002-batch2.jsonl"), "w", encoding="utf-8") as f2:
                            f2.write(_json.dumps({"eventId": "sp-2", "source": "academic_portal_notice", "content": "并发补写事件2"}) + "\n")
                    out = _json.dumps({"accepted": len(body.get("events", [])), "deduplicated": 0, "cruiseScheduled": True}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(out)))
                    self.end_headers()
                    self.wfile.write(out)
                def log_message(self, *args):
                    pass

            srv2 = http.server.HTTPServer(("127.0.0.1", 0), SpoolHandler)
            t2 = threading.Thread(target=srv2.serve_forever, daemon=True)
            t2.start()
            try:
                ep2 = os.path.join(td, "spool-ep.json")
                with open(ep2, "w", encoding="utf-8") as f:
                    _json.dump({"url": f"http://127.0.0.1:{srv2.server_address[1]}", "pid": os.getpid(), "token": "tok_sp"}, f)
                r1 = pf.push_signals_to_local_l5([], endpoint_path=ep2, trigger_cruise=True)
                self.assertTrue(r1["ok"])
                self.assertEqual([ev["eventId"] for ev in spool_received[0]["events"]], ["sp-1"])
                # Concurrent spool file 2 and hidden dotfile MUST remain untouched on disk
                remaining_names = sorted(os.listdir(spool_dir))
                self.assertIn("00000000000002-batch2.jsonl", remaining_names)
                self.assertIn(".tmp-inflight.jsonl", remaining_names)
                self.assertNotIn("00000000000001-batch1.jsonl", remaining_names)

                r2 = pf.push_signals_to_local_l5([], endpoint_path=ep2, trigger_cruise=True)
                self.assertTrue(r2["ok"])
                self.assertEqual([ev["eventId"] for ev in spool_received[1]["events"]], ["sp-2"])
                self.assertNotIn("00000000000002-batch2.jsonl", os.listdir(spool_dir))
            finally:
                srv2.shutdown()
                srv2.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
