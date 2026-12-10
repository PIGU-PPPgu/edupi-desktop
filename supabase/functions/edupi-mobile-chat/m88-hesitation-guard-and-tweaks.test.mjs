import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  classifyMobileChatIntent,
  detectPrematureTypesetHesitation,
  rankWorkspaceSkillsForTurn,
} from "./core-v2-engine.ts";
import { buildDocQuickTweaks } from "../../../mobile/src/utils/docQuickTweaks.ts";

const LATEX_SKILL = {
  skill_id: "sync-edu-latex-studio",
  name: "学案与试卷 LaTeX 排版工作室",
  description: "专属学校印刷级排版。触发词：A3双栏, 密封线, 学生版教师版, edupi-exam",
  source: "desktop_sync",
  content: "这是完整的学案与试卷 LaTeX 排版规范，默认输出纯黑白 XeLaTeX PDF，支持双栏密封线与学生版教师版双编。".repeat(3),
};

test("M88-A1: detectPrematureTypesetHesitation catches A/B/C deflection when material exists and zero tools ran", () => {
  const res = detectPrematureTypesetHesitation({
    intent: "document_typeset",
    userText: "下面两道八年级数学例题帮我拍个版：\n1. 解方程 x^2 - 5x + 6 = 0\n2. 解方程 2x^2 - 3x - 2 = 0",
    draftText: "好的，排版前请先确认以下选项：\nA. A4 单栏黑白印刷 PDF\nB. A3 双栏带密封线\n您需要哪种格式？",
    toolsExecutedCount: 0,
    allowTools: true,
  });
  assert.equal(res.hesitated, true);
  assert.equal(res.reason, "premature_typeset_hesitation");
  assert.match(res.repairPrompt, /edupi_produce_teaching_doc\(output_format="latex_pdf"\)/);

  // Follow-up tweak with prior edupi-file card in recentContextText
  const followUp = detectPrematureTypesetHesitation({
    intent: "document_typeset",
    userText: "帮我换 Word 可编辑版",
    recentContextText: "```edupi-file\n{\"title\":\"一元二次方程例题\"}\n```",
    draftText: "要不要我按原来的留白行数重新生成 Word 版本？",
    toolsExecutedCount: 0,
    allowTools: true,
  });
  assert.equal(followUp.hesitated, true);
  assert.match(followUp.repairPrompt, /word_docx/);
});

test("M88-A2: detectPrematureTypesetHesitation never false-triggers when tools ran, file exists, or no material exists", () => {
  // Already executed a tool
  assert.equal(
    detectPrematureTypesetHesitation({
      intent: "document_typeset",
      userText: "1. 解方程 x^2 - 1 = 0 帮我拍个版",
      draftText: "已排好，要不要改 A3 双栏？",
      toolsExecutedCount: 1,
      allowTools: true,
    }).hesitated,
    false,
  );

  // Already includes edupi-file card
  assert.equal(
    detectPrematureTypesetHesitation({
      intent: "document_typeset",
      userText: "1. 解方程 x^2 - 1 = 0 帮我拍个版",
      draftText: "```edupi-file\n{}\n```\n要不要改双栏？",
      toolsExecutedCount: 0,
      allowTools: true,
    }).hesitated,
    false,
  );

  // Truly missing content/material -> allow normal clarifying question!
  assert.equal(
    detectPrematureTypesetHesitation({
      intent: "document_typeset",
      userText: "帮我排个版",
      recentContextText: "",
      hasAttachments: false,
      draftText: "请把需要排版的题目或文件发给我，您需要哪种格式？",
      toolsExecutedCount: 0,
      allowTools: true,
    }).hesitated,
    false,
  );

  // Non-typeset intent
  assert.equal(
    detectPrematureTypesetHesitation({
      intent: "parent_communication",
      userText: "跟周宁妈妈沟通一下最近作业情况",
      draftText: "您希望语气更温和还是更正式？A. 温和鼓励 B. 偏严肃",
      toolsExecutedCount: 0,
      allowTools: true,
    }).hesitated,
    false,
  );
});

test("M88-A3: Post-PDF follow-up tweak phrases route to document_typeset and auto-inject latex studio", () => {
  const recent = "```edupi-file\n{\"title\":\"八年级数学随堂小练\",\"format\":\"pdf\"}\n```";
  for (const phrase of ["字再大一点", "解答题多留两行", "补教师解析版", "换 Word 可编辑版", "记住这个版式"]) {
    const cls = classifyMobileChatIntent(phrase, { recentContextText: recent });
    assert.equal(cls.intent, "document_typeset", `Expected document_typeset for "${phrase}", got ${cls.intent}`);
  }
  const ranked = rankWorkspaceSkillsForTurn([LATEX_SKILL], "字再大一点，解答题多留两行", {
    recentContextText: recent,
  });
  assert.ok(
    ranked.autoInject.some((x) => x.skill.skill_id === "sync-edu-latex-studio"),
    "Follow-up typography tweak should auto-inject sync-edu-latex-studio",
  );
});

test("M88-B: buildDocQuickTweaks returns tailored 1-tap chips for PDF/Word/PPT and empty for images/audio", () => {
  const pdfChips = buildDocQuickTweaks([{ file_name: "unit3.pdf", format: "pdf", title: "第三章小练" }]);
  assert.equal(pdfChips.length, 4);
  assert.deepEqual(
    pdfChips.map((c) => c.label),
    ["改 A3 双栏", "补教师解析版", "换 Word 可编辑版", "记住这个版式"],
  );
  assert.ok(pdfChips[0].prompt.includes("《第三章小练》"));

  const docxChips = buildDocQuickTweaks([{ file_name: "exam.docx", format: "docx", title: "单元测试" }]);
  assert.equal(docxChips.length, 4);
  assert.equal(docxChips[0].label, "转黑白印刷 PDF");

  const pptChips = buildDocQuickTweaks([{ file_name: "lesson.pptx", format: "pptx", title: "函数复习" }]);
  assert.equal(pptChips.length, 3);
  assert.equal(pptChips[0].label, "文字再精简一版");

  assert.deepEqual(buildDocQuickTweaks([{ file_name: "plot.png", format: "png" }]), []);
  assert.deepEqual(buildDocQuickTweaks([{ file_name: "listening.mp3", format: "mp3" }]), []);
  assert.deepEqual(buildDocQuickTweaks([]), []);
});

test("M88 structural sentinels: index.ts hesitation guard + template badge + ChatMessageBubble tweak strip", () => {
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const indexSrc = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
  assert.ok(indexSrc.includes("detectPrematureTypesetHesitation("));
  assert.ok(indexSrc.includes("parsedRes.applied_template?.name"));
  assert.ok(indexSrc.includes('tool.name === "edupi_compile_latex"'));

  const bubbleSrc = fs.readFileSync(
    path.resolve(dir, "../../../mobile/src/components/ChatMessageBubble.tsx"),
    "utf8",
  );
  assert.ok(bubbleSrc.includes("buildDocQuickTweaks"));
  assert.ok(bubbleSrc.includes("styles.docTweakChip"));
});
