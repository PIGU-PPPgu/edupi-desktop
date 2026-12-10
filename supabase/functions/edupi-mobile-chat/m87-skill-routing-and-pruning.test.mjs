import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  classifyMobileChatIntent,
  compileWorkspaceContextSlices,
  normalizeSpokenSkillQuery,
  rankWorkspaceSkillsForTurn,
  selectCloudToolsForIntent,
} from "./core-v2-engine.ts";
import { CORE_TEACHING_SKILLS } from "./core-catalog.ts";

const WORKSPACE_SKILLS = [
  {
    skill_id: "sync-edu-latex-studio",
    name: "学案与试卷 LaTeX 排版工作室",
    description: "专属学校印刷级排版。触发词：A3双栏, 密封线, 学生版教师版, edupi-exam",
    source: "desktop_sync",
    content: "这是完整的学案与试卷 LaTeX 排版规范，默认输出纯黑白 XeLaTeX PDF，支持双栏密封线与学生版教师版双编。".repeat(3),
  },
  {
    skill_id: "sync-duty-roster",
    name: "值日与小组轮岗排班",
    description: "公平值日轮岗与周五大扫除排班",
    source: "desktop_sync",
    content: "这是完整的值日轮岗排班规范，支持小组轮值与个人定岗，自动均衡累计次数与周五大扫除次数。".repeat(3),
  },
  {
    skill_id: "sync-43-smart-seat-grouping",
    name: "智能排座与学习小组分组",
    description: "按学情与身高视力智能排座与小组均衡分组",
    source: "desktop_sync",
    content: "这是完整的智能排座与分组规范，避免同桌干扰，兼顾前后排视力身高与异质小组搭配。".repeat(3),
  },
  {
    skill_id: "sync-03-student-comments",
    name: "学生期末评语工作室",
    description: "基于具体成长事实生成去套话的个性化评语",
    source: "desktop_sync",
    content: "这是完整的学生评语规范，要求逐生基于真实成长记录撰写、两两查重、杜绝模板套话与串档。".repeat(3),
  },
  {
    skill_id: "sync-05-parent-meeting-outline",
    name: "家长会全套准备工作室",
    description: "脱敏聚合班级数据生成家长会提纲与口语逐字稿",
    source: "desktop_sync",
    content: "这是完整的家长会准备规范，严格零姓名泄漏，输出分分钟口语逐字稿与签到反馈方案。".repeat(3),
  },
  {
    skill_id: "sync-39-points-reward-system",
    name: "班级积分量化管理系统",
    description: "个人与小组加减分、荣誉榜与奖品兑换规则",
    source: "desktop_sync",
    content: "这是完整的班级积分量化管理规范，区分累计荣誉分与可兑换余额，支持按组均分公平排行。".repeat(3),
  },
  {
    skill_id: "builtin-latex-pdf-typesetting",
    name: "LaTeX 数学公式与 A4 专业 PDF 排版",
    description: "内置排版说明",
    source: "builtin",
    content: "内置简版排版指引。".repeat(12),
  },
];

const ALL_MOCK_TOOLS = [
  "read_skill",
  "lookup_student",
  "edupi_student_records",
  "edupi_update_student_profile",
  "edupi_create_task",
  "edupi_update_task",
  "edupi_calendar",
  "edupi_memory_write",
  "edupi_memory_forget",
  "edupi_facts",
  "edupi_preparation_artifact",
  "edupi_classroom",
  "edupi_materials",
  "edupi_reminders",
  "edupi_subconscious_note",
  "edupi_subconscious_review",
  "edupi_connectors_list",
  "edupi_connector_read",
  "edupi_connector_propose_send",
  "search_bucket_knowledge",
  "edupi_edit_docx",
  "edupi_generate_word",
  "edupi_generate_ppt",
  "edupi_generate_excel",
  "edupi_produce_teaching_doc",
  "edupi_generate_pdf_latex",
  "edupi_compile_latex",
  "edupi_generate_image",
  "edupi_web_search",
  "edupi_fetch_webpage",
  "edupi_parse_document",
  "edupi_python_compute",
  "edupi_generate_diagram",
  "edupi_generate_audio",
  "edupi_bundle_files",
  "zhixue_sync_now",
  "zhixue_class_report",
  "zhixue_student_trend",
  "zhixue_monthly_report_pack",
  "jyeoo_question_bank",
  "cn21jy_edu_resource",
  "edupi_schedule_urgent_call",
  "edupi_core_skills",
  "edupi_core_memory_recall",
  "edupi_core_capability_package",
  "edupi_core_reflection_and_parent",
  "edupi_get_deliverable_policy",
  "edupi_save_deliverable_spec",
  "edupi_propose_classroom_standard",
  "edupi_app_control",
  "edupi_manage_app_settings",
  "wslh_class_brief",
  "wslh_attendance_query",
  "wslh_duty_and_pe",
  "wslh_propose_duty_check",
  "mcp__custom_bank__search",
].map((name) => ({ type: "function", function: { name, description: name, parameters: { type: "object", properties: {} } } }));

test("M87-A1: 16 spoken & typo commands NEVER misclassify as fast_chat while pure greetings still do", () => {
  const actionableUtterances = [
    "排个版",
    "拍个版",
    "帮我排个版",
    "帮我拍个版",
    "排一下版",
    "重新排一下",
    "做成双栏",
    "按我的模板排版",
    "帮我排个值日",
    "排个班",
    "帮我排个座",
    "调一下座位",
    "给周宁写期末评语",
    "准备周五家长会",
    "给第一组加减分",
    "看看月考成绩分析",
  ];

  for (const text of actionableUtterances) {
    const cls = classifyMobileChatIntent(text);
    assert.notEqual(cls.intent, "fast_chat", `Expected actionable intent for "${text}", got fast_chat`);
    assert.ok(cls.max_skill_guides >= 1, `Expected skill guides enabled for "${text}"`);
  }

  for (const greet of ["你好", "早安", "谢谢", "收到", "好的！"]) {
    assert.equal(classifyMobileChatIntent(greet).intent, "fast_chat", `Greeting "${greet}" should stay fast_chat`);
  }
});

test("M87-A2: Spoken/typo queries decisively auto-inject matching synced Skills across domains", () => {
  assert.ok(normalizeSpokenSkillQuery("帮我拍个版").includes("排版"));

  const cases = [
    { query: "帮我拍个版", expected: "sync-edu-latex-studio" },
    { query: "帮我排个版", expected: "sync-edu-latex-studio" },
    { query: "排一下版，弄好看点", expected: "sync-edu-latex-studio" },
    { query: "帮我排个值日", expected: "sync-duty-roster" },
    { query: "帮我排个座", expected: "sync-43-smart-seat-grouping" },
    { query: "给全班写期末评语", expected: "sync-03-student-comments" },
    { query: "准备周五家长会提纲", expected: "sync-05-parent-meeting-outline" },
    { query: "查一下班级积分榜", expected: "sync-39-points-reward-system" },
  ];

  for (const { query, expected } of cases) {
    const ranked = rankWorkspaceSkillsForTurn(WORKSPACE_SKILLS, query);
    assert.ok(
      ranked.autoInject.some((x) => x.skill.skill_id === expected),
      `Expected "${query}" to auto-inject ${expected}, got ${JSON.stringify(ranked.autoInject.map((x) => x.skill.skill_id))}`,
    );
  }
});

test("M87-A3: Multi-turn follow-up short command carries over prior attachment context & emits auto_injected_skills", () => {
  const priorTurn = "[原文件存储路径: 03993cf6/unit3_exam.docx]\n--- 附件内容：八年级数学第三章单元测试卷 ---";
  const compiled = compileWorkspaceContextSlices({
    userText: "排一下",
    recentContextText: priorTurn,
    hasAttachments: false,
    linkedTaskLine: null,
    studentCount: 52,
    classSummaryText: "八年级1班 52人",
    timetableLines: [],
    taskLines: [],
    calendarLines: [],
    memoryLines: [],
    eventLines: [],
    attentionStudents: [],
    workspaceSkills: WORKSPACE_SKILLS,
    activeHttpMcps: [],
    coreSkills: CORE_TEACHING_SKILLS,
    toolPreset: "full",
  });

  assert.equal(compiled.classification.intent, "document_typeset");
  assert.ok(
    compiled.auto_injected_skills.some((s) => s.skill_id === "sync-edu-latex-studio"),
    "Follow-up '排一下' after uploaded paper must auto-inject sync-edu-latex-studio",
  );
  const promptText = compiled.lines.join("\n");
  assert.ok(promptText.includes("不要犹豫或反问要不要用"));
  assert.ok(promptText.includes("学案与试卷 LaTeX 排版工作室"));
});

test("M87-A4: selectCloudToolsForIntent prunes 56 tools down to focused intent pack with keyword unlocks", () => {
  const typeset = selectCloudToolsForIntent(ALL_MOCK_TOOLS, {
    intent: "document_typeset",
    userText: "帮我拍个版",
    hasWslhToken: true,
    toolPreset: "full",
  });
  const typesetNames = typeset.tools.map((t) => t.function.name);
  assert.ok(typeset.totalBefore >= 55);
  assert.ok(typeset.totalAfter <= 16, `Expected <=16 tools for document_typeset, got ${typeset.totalAfter}`);
  assert.ok(typesetNames.includes("edupi_produce_teaching_doc"));
  assert.ok(typesetNames.includes("edupi_compile_latex"));
  assert.ok(typesetNames.includes("read_skill"));
  assert.ok(typesetNames.includes("mcp__custom_bank__search"));
  assert.equal(typesetNames.includes("edupi_generate_pdf_latex"), false, "Redundant legacy PDF tool should be hidden by default");
  assert.equal(typesetNames.includes("wslh_class_brief"), false, "Unrelated WSLH tools should not clutter typeset turn");

  // Keyword escape hatch dynamically unlocks PPT & audio even during document_typeset
  const multiModal = selectCloudToolsForIntent(ALL_MOCK_TOOLS, {
    intent: "document_typeset",
    userText: "帮我排个版，顺便做个PPT和英语听力音频",
    hasWslhToken: false,
    toolPreset: "full",
  });
  const mmNames = multiModal.tools.map((t) => t.function.name);
  assert.ok(mmNames.includes("edupi_generate_ppt"));
  assert.ok(mmNames.includes("edupi_generate_audio"));

  // Homeroom optimization with WSLH token keeps WSLH tools
  const homeroom = selectCloudToolsForIntent(ALL_MOCK_TOOLS, {
    intent: "class_optimize",
    userText: "帮我排个值日并查考勤",
    hasWslhToken: true,
    toolPreset: "full",
  });
  assert.ok(homeroom.tools.some((t) => t.function.name === "wslh_duty_and_pe"));

  // fast_chat stays tiny and toolPreset none returns 0
  const fast = selectCloudToolsForIntent(ALL_MOCK_TOOLS, {
    intent: "fast_chat",
    userText: "谢谢",
    hasWslhToken: true,
    toolPreset: "full",
  });
  assert.ok(fast.totalAfter <= 10);
  assert.equal(
    selectCloudToolsForIntent(ALL_MOCK_TOOLS, { intent: "document_typeset", userText: "排版", toolPreset: "none" }).totalAfter,
    0,
  );
});

test("M87-C structural sentinels: Edge activeSkills + Mobile ThinkingMorphCard badge + Desktop policy", () => {
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const indexSrc = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
  assert.ok(indexSrc.includes("命中 Skill / 模板或明确动作时立刻动手"));
  assert.ok(indexSrc.includes("payload.activeSkills = activeSkillLabels"));
  assert.ok(indexSrc.includes("recentContextText"));

  const mobileCardSrc = fs.readFileSync(
    path.resolve(dir, "../../../mobile/src/ui/ThinkingMorphCard.tsx"),
    "utf8",
  );
  assert.ok(mobileCardSrc.includes("activeSkills?: string[]"));
  assert.ok(mobileCardSrc.includes("已按《${skillName}》执行"));

  const desktopPromptSrc = fs.readFileSync(
    path.resolve(dir, "../../../lib/edupi-teacher-context-prompt.ts"),
    "utf8",
  );
  assert.ok(desktopPromptSrc.includes("<edupi_skill_execution_policy>"));
  assert.ok(desktopPromptSrc.includes("排个版"));
});
