import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

function loadTs() {
  for (const candidate of [
    "typescript",
    path.join(ROOT, "mobile/node_modules/typescript"),
  ]) {
    try {
      return require(candidate);
    } catch {
      // try next
    }
  }
  throw new Error("typescript module not found");
}

const ts = loadTs();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", transpiled.outputText);
  fn(mod.exports, require, mod);
  return mod.exports;
}

const studios = loadTsModule("supabase/functions/edupi-mobile-chat/classroom-studios.ts");
const memGov = loadTsModule("supabase/functions/edupi-mobile-chat/agent-memory-governance.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

// ---------------------------------------------------------------------------
// 1. M96 (#7): Fused Graph Evidence Enrichment into Comments Studio
// ---------------------------------------------------------------------------
test("injectFusedGraphEvidenceIntoComments enriches structured evidence & anonymizes peer names", () => {
  const baseState = {
    version: 1,
    className: "初二1班",
    students: [
      {
        name: "林同学",
        comment: "",
        approved: false,
        richness: "偏少",
        evidence: { traits: ["书写工整"], events: [], trajectory: [], errorPatterns: [], insights: [], parentNotes: [] },
      },
    ],
  };
  const fusedGraph = {
    student_summaries: [
      { name: "林同学", traits: ["书写工整", "课堂敢举手"] },
      { name: "陈同学", traits: ["逻辑清晰"] },
    ],
    knowledge_items: [
      { student_name: "林同学", topic: "全等三角形证明", mastery: "solid" },
      { student_name: "林同学", topic: "一次函数应用", mastery: "weak" },
      { student_name: "陈同学", topic: "二次根式化简", mastery: "solid" },
    ],
    relationship_edges: [
      {
        student_a_name: "林同学",
        student_b_name: "陈同学",
        relation_label: "师徒结对",
        tone: "supportive",
      },
    ],
  };

  const res = studios.injectFusedGraphEvidenceIntoComments(baseState, fusedGraph);
  assert.equal(res.enriched_students, 2);
  assert.ok(res.added_bullets >= 6);
  const stuList = res.state.students;
  assert.equal(stuList.length, 2);

  const lin = stuList.find((s) => s.name === "林同学");
  assert.ok(lin && typeof lin.evidence === "object" && !Array.isArray(lin.evidence));
  assert.ok(lin.evidence.insights.some((x) => x.includes("全等三角形证明")));
  assert.ok(lin.evidence.errorPatterns.some((x) => x.includes("一次函数应用")));
  assert.ok(lin.evidence.events.some((x) => x.includes("师徒结对")));
  // Privacy & anti-cross-name guarantee: peer evidence must NOT embed the other student's name
  assert.ok(!lin.evidence.events.some((x) => x.includes("陈同学")));
  assert.ok(lin.evidence.traits.includes("课堂敢举手"));
  assert.equal(lin.richness, "充足");

  // Idempotency on 2nd run
  const second = studios.injectFusedGraphEvidenceIntoComments(res.state, fusedGraph);
  assert.equal(second.enriched_students, 0);
  assert.equal(second.added_bullets, 0);
});

// ---------------------------------------------------------------------------
// 2. M96 (#7): Class-Wide Anti-Error, Cross-Name, Redline & Pairwise Dedup Audit
// ---------------------------------------------------------------------------
test("auditAllClassComments catches cross-name leak, redline word, cliche & pairwise similarity", () => {
  const sharedTemplate =
    "这学期在数学课堂上认真听讲，作业书写工整规范，几何辅助线步骤越来越清晰，遇到难题能主动找同学讨论并及时订正错题，期待下学期继续保持这份踏实专注的学习劲头。";
  const state = {
    className: "初二1班",
    students: [
      {
        name: "张明远",
        approved: true,
        comment:
          "张明远本学期在一次函数图像分析上进步很大，课堂笔记条理清晰，经常主动帮同桌梳理错题思路，期中后计算准确率稳步提升，愿你下学期继续在压轴题上多做一题多解的尝试。",
      },
      {
        name: "李思涵",
        approved: false,
        // Cross-name leak: mentions 张明远!
        comment:
          "李思涵本学期表现稳健，和张明远一样笔记工整，在几何证明单元能清晰写出每一步依据，课后订正十分认真，下学期可继续加强复杂综合题的审题速度训练。",
      },
      {
        name: "王浩然",
        approved: false,
        // Redline harmful label word + cliche
        comment:
          "王浩然基础偏弱但不算差生，平时上课偶尔走神，希望下学期克服粗心大意，作业按时独立完成，认真对待每次周测复习，相信你未来可期、再接再厉。",
      },
      {
        name: "周雨晴",
        approved: false,
        comment: `周雨晴${sharedTemplate}`,
      },
      {
        name: "赵子墨",
        approved: false,
        comment: `赵子墨${sharedTemplate}`,
      },
      {
        name: "吴晨曦",
        approved: false,
        comment: "",
      },
    ],
  };

  const report = studios.auditAllClassComments(state);
  assert.equal(report.class_name, "初二1班");
  assert.equal(report.total_students, 6);
  assert.equal(report.drafted_count, 5);
  assert.equal(report.approved_count, 1);
  assert.equal(report.empty_count, 1);
  assert.equal(report.cross_name_error_count, 1);
  assert.equal(report.redline_error_count, 1);
  assert.equal(report.hard_error_count, 2);
  assert.ok(report.cliche_warning_count >= 1);
  assert.ok(report.hard_error_students.some((e) => e.name === "李思涵"));
  assert.ok(report.hard_error_students.some((e) => e.name === "王浩然"));
  assert.equal(report.duplicate_pairs.length, 1);
  assert.equal(report.duplicate_pairs[0].student_a, "周雨晴");
  assert.equal(report.duplicate_pairs[0].student_b, "赵子墨");
  assert.ok(report.duplicate_pairs[0].similarity_pct >= 80);
  // Only 张明远 is drafted with 0 hard errors & 0 duplicates -> 1/5 = 20%
  assert.equal(report.pass_rate_pct, 20);
});

// ---------------------------------------------------------------------------
// 3. M96 (#7): Academic CSV Export with RFC-4180 Escaping & Formula-Injection Protection
// ---------------------------------------------------------------------------
test("buildCommentsAcademicCsv escapes commas/quotes/newlines & neutralizes formula injection", () => {
  const state = {
    className: "初二1班",
    students: [
      { name: "林同学", approved: true, comment: "思路清晰，\"几何证明\"步步有据，继续加油！" },
      { name: "陈同学", approved: false, comment: "=HYPERLINK(\"http://evil.example\")" },
      { name: "周同学", approved: false, comment: "+SUM(A1:A2)\n第二行内容" },
      { name: "空同学", approved: false, comment: "" },
    ],
  };

  const allCsv = studios.buildCommentsAcademicCsv(state);
  const lines = allCsv.split("\n");
  assert.equal(lines[0], "班级,姓名,状态,字数,评语正文");
  assert.ok(allCsv.includes("\"思路清晰，\"\"几何证明\"\"步步有据，继续加油！\""));
  assert.ok(allCsv.includes("\"'=HYPERLINK(\"\"http://evil.example\"\")\""));
  assert.ok(allCsv.includes("\"'+SUM(A1:A2)\n第二行内容\""));
  assert.ok(allCsv.includes("初二1班,空同学,未起草,0,"));

  const approvedCsv = studios.buildCommentsAcademicCsv(state, { approvedOnly: true });
  assert.ok(approvedCsv.includes("林同学"));
  assert.ok(!approvedCsv.includes("陈同学"));
  assert.ok(!approvedCsv.includes("空同学"));
});

// ---------------------------------------------------------------------------
// 4. M96 (#9): Agent Memory Governance & Direct-Execution Prefs Engine
// ---------------------------------------------------------------------------
test("normalizeAgentExecutionPrefs & formatAgentExecutionPrefsPromptBlock enforce teacher rules", () => {
  const def = memGov.normalizeAgentExecutionPrefs(null);
  assert.equal(def.default_doc_format, "latex_pdf");
  assert.equal(def.include_answer_key_by_default, true);
  assert.equal(def.auto_verify_math, true);
  assert.equal(def.direct_execute_without_asking, true);

  const custom = memGov.normalizeAgentExecutionPrefs({
    default_doc_format: "word_docx",
    include_answer_key_by_default: false,
    auto_verify_math: true,
    direct_execute_without_asking: true,
    custom_execution_note: "初二数学练习卷\n严格控制20分钟题量",
  });
  assert.equal(custom.default_doc_format, "word_docx");
  assert.equal(custom.include_answer_key_by_default, false);
  assert.equal(custom.custom_execution_note, "初二数学练习卷 严格控制20分钟题量");

  const block = memGov.formatAgentExecutionPrefsPromptBlock(custom);
  assert.ok(block.includes("老师设定的小派直出执行偏好"));
  assert.ok(block.includes("可编辑 Word"));
  assert.ok(block.includes("默认仅出学生题面"));
  assert.ok(block.includes("edupi_python_compute"));
  assert.ok(block.includes("直出免反复反问（已开启）"));
  assert.ok(block.includes("初二数学练习卷 严格控制20分钟题量"));
});

test("isUserVisibleMemoryRow filters all internal system records & extracts prefs cleanly", () => {
  const rows = [
    { memory_id: "agent-execution-prefs-v1", category: "preference", state: "active", content: "prefs", memory: { kind: "agent_execution_prefs", default_doc_format: "word_docx", direct_execute_without_asking: true } },
    { memory_id: "proactive-agent-state-v1", category: "system", state: "active", content: "{}", memory: { kind: "proactive_agent_state" } },
    { memory_id: "m-l4", category: "system", state: "active", content: "policy", memory: { kind: "l4_policy" } },
    { memory_id: "m-sub", category: "system", state: "active", content: "sig", memory: { kind: "subconscious_signal" } },
    { memory_id: "m-archived", category: "teaching", state: "archived", content: "旧规则", memory: { kind: "teacher_pinned" } },
    { memory_id: "m-real-1", category: "class_rule", state: "active", content: "周五第2节固定班会课", memory: { kind: "teacher_pinned", pinned: true }, updated_at: "2026-12-14T10:00:00Z" },
    { memory_id: "m-real-2", category: "teaching", state: "active", content: "数学小练解答题禁止画横线", memory: {}, updated_at: "2026-12-14T11:00:00Z" },
  ];

  const prefs = memGov.extractAgentExecutionPrefsFromRows(rows);
  assert.equal(prefs.default_doc_format, "word_docx");

  const visible = rows.filter((r) => memGov.isUserVisibleMemoryRow(r)).map((r) => memGov.toGovernedMemoryItem(r));
  assert.equal(visible.length, 2);
  assert.deepEqual(
    visible.map((v) => v.memory_id),
    ["m-real-1", "m-real-2"],
  );
  assert.equal(visible[0].pinned, true);
  assert.equal(visible[1].pinned, false);
});

// ---------------------------------------------------------------------------
// 5. Static Wiring & Build 83 Sentinels
// ---------------------------------------------------------------------------
test("Cloud index.ts, Mobile UI, app.json & releaseNotes.ts wire M96 Build 83 end-to-end", () => {
  const indexTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(indexTs.includes('mode === "agent_memory_governance"'));
  assert.ok(indexTs.includes('action === "agent_memory_mutate"'));
  assert.ok(indexTs.includes('action === "classroom_comments_sync_graph"'));
  assert.ok(indexTs.includes('action === "classroom_comments_audit_all"'));
  assert.ok(indexTs.includes("formatAgentExecutionPrefsPromptBlock"));

  const apiTs = fs.readFileSync(path.join(ROOT, "mobile/src/api/l4AndSpace.ts"), "utf8");
  assert.ok(apiTs.includes("syncCommentsFromGraphApi"));
  assert.ok(apiTs.includes("auditClassCommentsApi"));
  assert.ok(apiTs.includes("fetchAgentMemoryGovernance"));
  assert.ok(apiTs.includes("mutateAgentMemoryApi"));

  const queriesTs = fs.readFileSync(path.join(ROOT, "mobile/src/state/queries.ts"), "utf8");
  assert.ok(queriesTs.includes("useAgentMemoryGovernanceQuery"));
  assert.ok(queriesTs.includes("useAgentMemoryMutation"));

  const studioView = fs.readFileSync(path.join(ROOT, "mobile/src/components/ClassroomStudioViews.tsx"), "utf8");
  assert.ok(studioView.includes("灌入融合图谱素材"));
  assert.ok(studioView.includes("全班防雷质检"));
  assert.ok(studioView.includes("复制教务 CSV"));

  const memSheet = fs.readFileSync(path.join(ROOT, "mobile/src/components/AgentMemoryPrefSheet.tsx"), "utf8");
  assert.ok(memSheet.includes("小派记忆与直出执行自检台"));
  assert.ok(memSheet.includes("直出免反复反问模式"));

  const settingsTsx = fs.readFileSync(path.join(ROOT, "mobile/src/app/settings.tsx"), "utf8");
  assert.ok(settingsTsx.includes("AgentMemoryPrefSheet"));
  assert.ok(
    settingsTsx.includes("教学记忆与交付偏好") || settingsTsx.includes("小派记忆与直出执行自检台"),
  );

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 83);

  const notesTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(notesTs.includes("build_number: 83"));
});

console.log(`\nALL M96 TESTS PASSED (${passed}/${passed})`);
