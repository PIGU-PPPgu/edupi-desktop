import assert from "node:assert/strict";
import test from "node:test";

import {
  recomputeSpaceCounters,
  searchBucketIndexRows,
  workspaceSpaceId,
} from "./bucket-spaces.ts";
import {
  appendHomeworkEvidenceToComments,
  applyHomeworkPointsBatch,
  buildHomeworkActionProposals,
  buildZeroNameMeetingSummaryFromZhixue,
  computeNextFeedbackWeight,
  extractZhixueHomeworkFacts,
  matchClassAlias,
  resolveStudioClassName,
  undoHomeworkPointsBatch,
} from "./l4-homework-chain.ts";
import { checkZeroNameLeak } from "./classroom-studios.ts";
import {
  compileWorkspaceContextSlices,
  extractSkillTriggerTags,
  rankWorkspaceSkillsForTurn,
  resolveWorkspaceSkill,
} from "./core-v2-engine.ts";
import {
  buildClientErrorFingerprint,
  normalizeClientErrorPayload,
  scrubClientErrorText,
} from "./client-errors.ts";

// Helper mirroring harness.ts `userExplicitlyRequestedWordOutput` (imported lazily without Deno runtime deps)
function userExplicitlyRequestedWordOutput(latestUserText) {
  const raw = String(latestUserText || "");
  const cutMarkers = ["📎 附件：", "--- 附件内容：", "[原文件存储路径:", "\n附件内容："];
  let ownText = raw;
  for (const mk of cutMarkers) {
    const idx = ownText.indexOf(mk);
    if (idx >= 0) ownText = ownText.slice(0, idx);
  }
  ownText = ownText.trim();
  if (!ownText) return false;
  if (/(?:不要|别用|不用|别出|別出|别给|拒绝)\s*(?:word|docx)/iu.test(ownText)) return false;
  if (/(?:转成?|换成?|改成?|输出|导出|生成|给我|要)\s*(?:latex|pdf|印刷版\s*pdf)/iu.test(ownText)) {
    return false;
  }
  if (/(?:输出|导出|生成|给我|只要|要一份|要个|要|转成|换成|保存为|发我|保留为|原位修改|原位编辑).{0,10}(?:word|\.docx\b|\bdocx\b|可编辑(?:版|文档)?)/iu.test(ownText)) {
    return true;
  }
  if (/可编辑(?:的)?(?:word|docx|版|文档)/iu.test(ownText)) return true;
  if (/^(?:要\s*)?(?:word|docx)(?:\s*版|\s*格式)?[！!。.~～\s]*$/iu.test(ownText)) return true;
  const strippedInputRef = ownText.replace(/(?:把|用|将|解析|读取|打开|重排|重做|这份|这个|这张|该|上传的|原版|发你的|传你的|菁优网的)\s*[^\s，,。]{0,6}(?:word|docx)/giu, "");
  return /(?:word|\.docx\b|\bdocx\b)\s*(?:版|格式|文件|文档)/iu.test(strippedInputRef);
}

// NOTE: All student names below are strictly synthetic placeholders.

test("Word output guard: ignores attached .docx filename & input references, defaults to LaTeX PDF", () => {
  assert.equal(
    userExplicitlyRequestedWordOutput("用这个咯  📎 附件：📄 青岛版七年级上册5.3同步练习卷.docx\n--- 附件内容：..."),
    false,
  );
  assert.equal(userExplicitlyRequestedWordOutput("把这个 word 试卷按我的模板重新排版"), false);
  assert.equal(userExplicitlyRequestedWordOutput("解析这份 docx 帮我重排一份学生卷"), false);
  assert.equal(userExplicitlyRequestedWordOutput("不要 word，转成 pdf"), false);
  assert.equal(userExplicitlyRequestedWordOutput("帮我输出可编辑 Word 版"), true);
  assert.equal(userExplicitlyRequestedWordOutput("原位修改这份 docx 去掉答案"), true);
  assert.equal(userExplicitlyRequestedWordOutput("给我导出 word 格式"), true);
  assert.equal(userExplicitlyRequestedWordOutput("要 Word 版"), true);
});

test("L4 Zhixue scan: alias matching, missing/tier split, drawing exclusion, consecutive streak", () => {
  assert.equal(matchClassAlias("3班", "703班"), true);
  assert.equal(matchClassAlias("七(3)班", "703班"), true);
  assert.equal(matchClassAlias("七（3）班", "703班"), true);
  assert.equal(matchClassAlias("3班", "704班"), false);
  assert.equal(matchClassAlias("703班", "803班"), false);
  assert.equal(matchClassAlias("八(3)班", "703班"), false);
  assert.equal(resolveStudioClassName("3班", ["702班", "703班"]), "703班");

  const snap = {
    class_name: "3班",
    subject_name: "数学",
    synced_at: "2026-12-04T09:00:00Z",
    students_json: [
      { studentId: "s1", name: "甲同学", averageScoreRate: 92 },
      { studentId: "s2", name: "乙同学", averageScoreRate: 78 },
      { studentId: "s3", name: "丙同学", averageScoreRate: 51 },
      { studentId: "s4", name: "丁同学", averageScoreRate: 40 },
    ],
    reports_json: [
      {
        homeworkId: "hw-new",
        title: "5.3 去分母同步练",
        deployedAt: "2026-12-04T08:00:00Z",
        classReport: { score: 71.5, totalNum: 4, submitNum: 3 },
        students: [
          { studentId: "s1", name: "甲同学", score: 95, scoreRate: 95 },
          { studentId: "s2", name: "乙同学", score: 78, scoreRate: 78 },
          { studentId: "s3", name: "丙同学", score: 48, scoreRate: 48 },
        ],
      },
      {
        homeworkId: "hw-prev",
        title: "5.2 去括号同步练",
        deployedAt: "2026-12-02T08:00:00Z",
        classReport: { score: 70, totalNum: 4, submitNum: 3 },
        students: [
          { studentId: "s1", name: "甲同学", score: 90, scoreRate: 90 },
          { studentId: "s2", name: "乙同学", score: 80, scoreRate: 80 },
          { studentId: "s3", name: "丙同学", score: 52, scoreRate: 52 },
        ],
      },
    ],
    weak_points_json: [
      { topic: "去分母漏乘常数项", avgScoreRate: 46.2, errorRate: 53.8, lowCount: 18 },
      { topic: "作图-三视图", avgScoreRate: 20, errorRate: 80, lowCount: 30 },
    ],
  };

  const facts = extractZhixueHomeworkFacts(snap, { resolvedClassName: "703班" });
  assert.ok(facts);
  assert.equal(facts.homework_id, "hw-new");
  assert.equal(facts.missing_count, 1);
  assert.equal(facts.missing_students[0].name, "丁同学");
  assert.equal(facts.excellent_students[0].name, "甲同学");
  assert.equal(facts.retry_students[0].name, "丙同学");
  assert.equal(facts.weak_topics.length, 1, "drawing topic 作图- should be filtered");
  assert.equal(facts.streak_alerts.length, 2, "丁 consecutive_missing + 丙 consecutive_low");

  const proposals = buildHomeworkActionProposals(facts, { generate_variant_pdf: 1.5 });
  assert.equal(proposals.length, 6);
  assert.equal(proposals[0].id, "generate_variant_pdf", "higher weight proposal ranked first");

  // Parent drafts have ZERO cross-student names and external_send=false
  const pd = proposals.find((p) => p.id === "parent_drafts");
  assert.equal(pd.external_send, false);
  for (const dr of pd.payload.drafts) {
    for (const other of ["甲同学", "乙同学", "丙同学", "丁同学"]) {
      if (other !== dr.name) {
        assert.ok(!dr.text.includes(other), `cross-student leak: ${other} in ${dr.name}`);
      }
    }
  }

  // Points batch apply + idempotent guard + exact undo
  const ptsBase = {
    students: [
      { name: "甲同学", group: "第 1 组", total: 10, balance: 10 },
      { name: "乙同学", group: "第 1 组", total: 10, balance: 10 },
      { name: "丙同学", group: "第 1 组", total: 10, balance: 10 },
      { name: "丁同学", group: "第 1 组", total: 10, balance: 10 },
    ],
    logs: [],
  };
  const r1 = applyHomeworkPointsBatch(ptsBase, {
    batchId: "hw:hw-new",
    homeworkTitle: facts.homework_title,
    facts,
    includeOnTime: false,
  });
  assert.equal(r1.appliedCount, 2); // 甲 +2, 丁 -1
  assert.equal(r1.state.students[0].total, 12);
  assert.equal(r1.state.students[3].total, 9);

  // Double-apply is idempotent
  const rDup = applyHomeworkPointsBatch(r1.state, {
    batchId: "hw:hw-new",
    homeworkTitle: facts.homework_title,
    facts,
  });
  assert.equal(rDup.appliedCount, 0);

  // Undo restores exact pre-batch state
  const u1 = undoHomeworkPointsBatch(r1.state, "hw:hw-new");
  assert.equal(u1.revertedCount, 2);
  assert.equal(u1.state.students[0].total, 10);
  assert.equal(u1.state.students[3].total, 10);

  // Comment evidence append (idempotent)
  const cmBase = {
    students: [
      { name: "甲同学", richness: "偏少", evidence: { traits: [], events: [], trajectory: [] } },
      { name: "丁同学", richness: "偏少", evidence: { traits: [], events: [], trajectory: [] } },
    ],
  };
  const cm1 = appendHomeworkEvidenceToComments(cmBase, facts);
  assert.equal(cm1.updatedStudents, 2);
  const cm2 = appendHomeworkEvidenceToComments(cm1.state, facts);
  assert.equal(cm2.updatedStudents, 0);

  // Parent meeting summary strictly zero-name
  const pm = buildZeroNameMeetingSummaryFromZhixue(snap, "703班", ["甲同学", "乙同学", "丙同学", "丁同学"]);
  assert.equal(pm.snapshotAsOf, "2026-12-04");
  assert.equal(checkZeroNameLeak(pm, ["甲同学", "乙同学", "丙同学", "丁同学"]).ok, true);

  // Feedback weight calibration bounds
  assert.equal(computeNextFeedbackWeight(1.0, "accepted"), 1.12);
  assert.equal(computeNextFeedbackWeight(1.0, "skipped"), 0.9);
  assert.equal(computeNextFeedbackWeight(0.2, "undone"), 0.2);
});

test("Agent Bucket Spaces: Chinese compound search without spaces, trash exclusion, SHA-256 dedupe", () => {
  assert.equal(workspaceSpaceId("03993cf6-eb11-4039-a161-09060a5a2d85"), "edupi-ws-03993cf6");
  const rows = [
    {
      object_id: "o1", workspace_id: "w", space_id: "edupi-ws-03993cf6", folder: "materials",
      title: "5.3 解一元一次方程同步练习卷", file_name: "5.3.docx", storage_key: "w/1.docx",
      ext: "docx", mime_type: "application/docx", size_bytes: 20000, sha256: "aaa",
      is_duplicate: false, duplicate_of_key: null, formula_count: 48, page_count: 2,
      status: "active", previous_folder: null, trashed_at: null, version_num: 1,
      tags_json: ["一元一次方程", "去分母"], preview_snippet: "解方程去分母专项",
      extracted_text: "1. 解方程 $\\dfrac{x+1}{2} - \\dfrac{2x-1}{3} = 1$（去分母注意不要漏乘常数项）",
      chunk_count: 1, chunks_json: [{ idx: 0, text: "1. 解方程 $\\dfrac{x+1}{2} - \\dfrac{2x-1}{3} = 1$" }],
      indexed_at: "2026-12-04", updated_at: "2026-12-04T19:00:00Z",
    },
    {
      object_id: "o2", workspace_id: "w", space_id: "edupi-ws-03993cf6", folder: "deliverables",
      title: "重复上传副本", file_name: "dup.docx", storage_key: "w/2.docx",
      ext: "docx", mime_type: "application/docx", size_bytes: 20000, sha256: "aaa",
      is_duplicate: true, duplicate_of_key: "w/1.docx", formula_count: 48, page_count: 2,
      status: "trashed", previous_folder: "deliverables", trashed_at: "2026-12-04", version_num: 1,
      tags_json: ["去分母"], preview_snippet: "已删除", extracted_text: "去分母",
      chunk_count: 0, chunks_json: [], indexed_at: "2026-12-04", updated_at: "2026-12-04T18:00:00Z",
    },
  ];
  const hits = searchBucketIndexRows(rows, "去分母一元一次方程");
  assert.equal(hits.length, 1, "trashed object excluded by default");
  assert.equal(hits[0].object_id, "o1");
  assert.ok(hits[0].matched_snippet.includes("dfrac"));

  const counters = recomputeSpaceCounters(rows);
  assert.equal(counters.used_bytes, 40000);
  assert.equal(counters.unique_bytes, 20000);
  assert.equal(counters.dedupe_saved_bytes, 20000);
  assert.equal(counters.duplicate_file_count, 1);
  assert.equal(counters.active_file_count, 1);
  assert.equal(counters.trashed_file_count, 1);
});

test("M74 Skill resolution: prefix stripping, inline 触发词 extraction, custom > desktop_sync > builtin", () => {
  const skills = [
    {
      skill_id: "builtin-latex-studio",
      name: "内置排版",
      description: "内置简略说明",
      source: "builtin",
    },
    {
      skill_id: "sync-edu-latex-studio",
      name: "学案与试卷 LaTeX 排版工作室",
      description: "专属排版。触发词：A3双栏, 密封线, 学生版教师版, edupi-exam",
      source: "desktop_sync",
      content: "## 规范\n" + "使用 edupi-exam / edupi-handout 编译双版 PDF。".repeat(6),
    },
    {
      skill_id: "sync-lesson-plan-generator",
      name: "实战教案生成器",
      description: "基于 edupi-lessonplan.cls。触发词：教学设计, 板书设计, 说课稿",
      source: "desktop_sync",
      content: "## 教案规范\n" + "使用 lpstage 记录每环节分钟数并核对总时长。".repeat(6),
    },
  ];

  // Inline Chinese 触发词 parsing
  const tags = extractSkillTriggerTags(skills[1]);
  assert.ok(tags.includes("A3双栏"));
  assert.ok(tags.includes("密封线"));
  assert.ok(tags.includes("edupi-exam"));

  // Short slug without `sync-` resolves directly to sync-edu-latex-studio
  assert.equal(resolveWorkspaceSkill(skills, "edu-latex-studio")?.skill_id, "sync-edu-latex-studio");
  assert.equal(resolveWorkspaceSkill(skills, "edulatexstudio")?.skill_id, "sync-edu-latex-studio");
  assert.equal(resolveWorkspaceSkill(skills, "lesson-plan-generator")?.skill_id, "sync-lesson-plan-generator");
  assert.equal(resolveWorkspaceSkill(skills, "sync-edu-latex-studio")?.skill_id, "sync-edu-latex-studio");

  // Priority: custom > desktop_sync > builtin on identical stripped slug
  const withCollision = [
    { skill_id: "builtin-edu-latex-studio", name: "Built-in", description: "", source: "builtin" },
    { skill_id: "sync-edu-latex-studio", name: "Synced", description: "", source: "desktop_sync" },
  ];
  assert.equal(resolveWorkspaceSkill(withCollision, "edu-latex-studio")?.skill_id, "sync-edu-latex-studio");
  withCollision.push({ skill_id: "custom-edu-latex-studio", name: "Custom", description: "", source: "custom" });
  assert.equal(resolveWorkspaceSkill(withCollision, "edu-latex-studio")?.skill_id, "custom-edu-latex-studio");
});

test("M74 Skill auto-injection: never hidden by matched Core skill and never crowded out by 17 builtins", () => {
  const builtins = Array.from({ length: 17 }, (_, i) => ({
    skill_id: `builtin-stub-${String(i + 1).padStart(2, "0")}`,
    name: `内置占位 ${i + 1}`,
    description: "内置基础模板",
    source: "builtin",
  }));
  const synced = Array.from({ length: 19 }, (_, i) => ({
    skill_id: i === 0 ? "sync-edu-latex-studio" : `sync-edu-skill-${String(i + 1).padStart(2, "0")}`,
    name: i === 0 ? "学案与试卷 LaTeX 排版工作室" : `同步教学技能 ${i + 1}`,
    description:
      i === 0
        ? "生成学生版与教师解析版双 PDF。触发词：A3双栏, 组卷, 导学案, 重排"
        : `专属同步技能 ${i + 1}。触发词：专属词${i + 1}`,
    source: "desktop_sync",
    content:
      i === 0
        ? "# edu-latex-studio\n请使用 edupi-exam.cls 并调用 edupi_compile_latex 编译学生版和教师解析版双 PDF。".repeat(3)
        : "",
  }));

  const ranked = rankWorkspaceSkillsForTurn([...builtins, ...synced], "帮我把这份试卷用 latex 重排成 A3双栏 学生版和教师版");
  assert.equal(ranked.autoInject.length, 1);
  assert.equal(ranked.autoInject[0].skill.skill_id, "sync-edu-latex-studio");
  // All 19 desktop_sync skills must sit ahead of all 17 builtins
  assert.equal(ranked.orderedCatalog.slice(0, 19).every((s) => s.source === "desktop_sync"), true);

  // Even when a Core built-in skill matches strongly, synced edu-latex-studio MUST STILL auto-inject!
  const compiled = compileWorkspaceContextSlices({
    userText: "帮我把这份一元一次方程试卷用 latex 重排成导学案学生版和教师版",
    hasAttachments: false,
    linkedTaskLine: null,
    studentCount: 40,
    classSummaryText: "703班(40)",
    timetableLines: [],
    taskLines: [],
    calendarLines: [],
    memoryLines: [],
    eventLines: [],
    attentionStudents: [],
    workspaceSkills: [...builtins, ...synced],
    activeHttpMcps: [],
    coreSkills: [
      {
        id: "core-math-exam",
        slug: "math-exam",
        name: "核心数学出卷规范",
        category: "math",
        description: "试卷重排与一元一次方程导学案出卷规范",
        trigger_tags: ["试卷", "一元一次方程", "重排", "导学案"],
        guide: "核心数学内置规范正文。",
      },
    ],
    toolPreset: "full",
  });
  const block = compiled.lines.join("\n");
  assert.ok(compiled.matched_core_skills.length > 0, "Core built-in skill matched");
  assert.ok(block.includes("核心数学内置规范正文"), "Core matched skill still present");
  assert.ok(block.includes("已自动激活的专属教学 Skill"), "Synced skill section must NOT be skipped");
  assert.ok(block.includes("sync-edu-latex-studio"), "sync-edu-latex-studio auto-injected");
  assert.ok(block.includes("sync-edu-skill-19"), "19th synced skill must NOT be sliced off by 17 builtins");
});

test("M75 Client error telemetry: secret scrubbing, UUID-stable fingerprinting, and validation", () => {
  const raw =
    "Failed fetch https://x.example/a?token=supersecret123&apikey=abc with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigval123 and sk-abcdefghijklmnopqrstuvwxyz";
  const cleaned = scrubClientErrorText(raw, 400);
  assert.equal(cleaned.includes("supersecret123"), false);
  assert.equal(cleaned.includes("eyJhbGciOi"), false);
  assert.equal(cleaned.includes("sk-abcdef"), false);
  assert.ok(cleaned.includes("token=<redacted>"));
  assert.ok(cleaned.includes("Bearer <redacted>"));
  assert.ok(cleaned.includes("sk-<redacted>"));

  const fp1 = buildClientErrorFingerprint({
    source: "error_boundary",
    errorName: "TypeError",
    errorMessage: "Cannot read chat 03993cf6-eb11-4039-a161-09060a5a2d85 at item 123456",
    routePath: "/chat",
    topFrame: "in ChatFileCard",
  });
  const fp2 = buildClientErrorFingerprint({
    source: "error_boundary",
    errorName: "TypeError",
    errorMessage: "Cannot read chat 30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a at item 998877",
    routePath: "/chat",
    topFrame: "in ChatFileCard",
  });
  assert.equal(fp1, fp2);
  assert.ok(fp1.startsWith("fp_"));

  assert.equal(normalizeClientErrorPayload({ error_message: "   " }), null);
  const norm = normalizeClientErrorPayload({
    source: "global_js",
    error_name: "RangeError",
    error_message: "Invalid time value Bearer secret_tok_999",
    route_path: "/(tabs)/homeroom",
    platform: "iOS",
    app_version: "1.0.0",
    build_number: "64",
    is_fatal: true,
  });
  assert.ok(norm);
  assert.equal(norm.source, "global_js");
  assert.equal(norm.platform, "ios");
  assert.equal(norm.is_fatal, true);
  assert.equal(norm.error_message.includes("secret_tok_999"), false);
});
