import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { projectWorkflowView, projectManagedWorkflow } = await jiti.import("./edupi-workflow-view.ts");
const { normalizeToolCalls } = await jiti.import("./normalize.ts");
const user = text => ({ role: "user", content: text });
const assistant = (...calls) => ({ role: "assistant", content: calls.map(([id, name]) => ({
  type: "toolCall", toolCallId: id, toolName: name, input: { path: "/private/synthetic" },
})) });
const result = (id, isError = false) => ({ role: "toolResult", toolCallId: id, content: [], isError });

test("projects only the current turn's observed tools and keeps command input private", () => {
  const view = projectWorkflowView([
    user("earlier"), assistant(["old", "bash"]), result("old"),
    user("current"), assistant(["read-1", "read"], ["find-1", "find"]), result("read-1"),
  ], true, ["find"]);
  assert.equal(view.phases.length, 1);
  assert.deepEqual(view.phases[0].steps.map(step => step.status), ["done", "running"]);
  assert.equal(view.completed, 1);
  assert.equal(view.total, 2);
  assert.equal(JSON.stringify(view).includes("/private/synthetic"), false);
  assert.equal(view.status, "running");
});

test("distinguishes failed and interrupted results without inventing completed work", () => {
  const failed = projectWorkflowView([user("current"), assistant(["a", "edit"]), result("a", true)], false);
  assert.equal(failed.status, "failed");
  assert.equal(failed.completed, 0);
  const interrupted = projectWorkflowView([user("current"), assistant(["a", "bash"])], false);
  assert.equal(interrupted.status, "interrupted");
  assert.equal(interrupted.phases[0].steps[0].status, "interrupted");
});

test("a declined or blocked workflow does not invent a completed graph", () => {
  for (const status of ["declined", "blocked"]) {
    const messages = [user("run workflow"), assistant(["workflow-1", "edupi_workflow"]),
      { role: "toolResult", toolCallId: "workflow-1", toolName: "edupi_workflow", isError: false,
        details: { status }, content: [{ type: "text", text: "工作流未启动。" }] }];
    assert.equal(projectWorkflowView(messages, false), null);
    const withRead = [user("run workflow"), assistant(["workflow-1", "edupi_workflow"], ["read-1", "read"]),
      messages[2], result("read-1")];
    const view = projectWorkflowView(withRead, false);
    assert.equal(view.total, 1);
    assert.equal(view.completed, 1);
    assert.equal(view.phases[0].steps[0].toolName, "read");
  }
  const diskMessage = normalizeToolCalls({ role: "assistant", content: [
    { type: "toolCall", id: "disk-workflow", name: "edupi_workflow", arguments: { title: "合成" } },
  ] });
  assert.equal(projectWorkflowView([user("run workflow"), diskMessage,
    { role: "toolResult", toolCallId: "disk-workflow", toolName: "edupi_workflow", isError: false,
      details: { status: "declined" }, content: [{ type: "text", text: "工作流未启动。" }] }], false), null);
});

test("adds live tools only when history has no active call and bounds the display", () => {
  const live = projectWorkflowView([user("current")], true, ["bash"]);
  assert.equal(live.phases[0].steps[0].name, "运行命令");
  assert.equal(projectWorkflowView([user("current")], true), null);
  const many = [user("current")];
  for (let index = 0; index < 20; index++) {
    many.push(assistant([`tool-${index}`, "read"]), result(`tool-${index}`));
  }
  const bounded = projectWorkflowView(many, false);
  assert.equal(bounded.phases.length, 12);
  assert.equal(bounded.hiddenPhases, 8);
  assert.equal(bounded.completed, 20);
  assert.equal(bounded.status, "done");
});

test("projects named managed phases and participant state without inventing completion", () => {
  const view = projectManagedWorkflow({ title: "备课工作流", status: "running", phases: [
    { id: "p1", name: "查阅学情", status: "done", agents: [{ id: "a1", name: "学情核对", status: "done" }] },
    { id: "p2", name: "形成方案", status: "running", agents: [{ id: "a2", name: "教案", status: "running" }, { id: "a3", name: "材料", status: "pending" }] },
  ] });
  assert.equal(view.title, "备课工作流");
  assert.equal(view.managed, true);
  assert.deepEqual(view.phases.map(phase => phase.name), ["查阅学情", "形成方案"]);
  assert.equal(view.completed, 1);
  assert.equal(view.total, 3);
  assert.equal(view.phases[1].steps[1].status, "pending");
});

test("managed graph labels repeated and skipped branches truthfully", () => {
  const view = projectManagedWorkflow({ title: "合成", status: "done", phases: [
    { id: "p0", name: "复核", visits: 2, status: "done", agents: [{ id: "a0", name: "核对", status: "done" }] },
    { id: "p1", name: "旁路", visits: 0, status: "skipped", agents: [{ id: "a1", name: "未运行", status: "skipped" }] },
  ] });
  assert.equal(view.phases[0].name, "复核 · 第 2 轮");
  assert.equal(view.phases[1].status, "skipped");
  assert.equal(view.completed, 1);
  assert.equal(view.total, 2);
});

test("counts failures after the display limit and keeps the newest tool calls", () => {
  const messages = [user("many calls")];
  for (let index = 0; index < 48; index++) messages.push(assistant([`done-${index}`, "read"]), result(`done-${index}`));
  messages.push(assistant(["failed-49", "write"]), result("failed-49", true));
  const view = projectWorkflowView(messages, false);
  assert.equal(view.status, "failed");
  assert.equal(view.completed, 48);
  assert.equal(view.total, 49);
  assert.equal(view.hiddenSteps, 37);
  assert.equal(view.phases.at(-1).steps[0].id, "failed-49");
  assert.equal(view.phases.at(-1).status, "failed");
});

test("maps all eight Core v2 microkernel tools to friendly Chinese workflow labels", () => {
  const expected = [
    ["edu_context_load", "按需载入教学规范"],
    ["edu_math_verify", "理科验算与课时核查"],
    ["edu_class_diagnose", "学情认知诊断"],
    ["edu_class_optimize", "排座与均衡分组"],
    ["edu_verify_and_repair", "自动核验与校准"],
    ["edu_artifact_deliver", "文档渲染与提前备稿"],
    ["edu_web_research", "合规教研检索"],
    ["edu_memory_and_rsi", "记忆溯源与习惯演进"],
  ];
  const calls = expected.map(([toolName], idx) => [`k-${idx}`, toolName]);
  const view = projectWorkflowView([
    user("测试微内核流程"),
    assistant(...calls),
    ...calls.map(([id]) => result(id)),
  ], false);
  assert.deepEqual(
    view.phases[0].steps.map((step) => [step.toolName, step.name]),
    expected,
  );
});

test("maps Wave 2 Core v2 math and Office sub-actions to Chinese workflow step labels", () => {
  const messages = [
    user("测试第二波子动作中文标签"),
    {
      role: "assistant",
      content: [
        { type: "toolCall", toolCallId: "w1", toolName: "edu_math_verify", input: { action: "solve_system", equations: ["x+y=5", "x-y=1"] } },
        { type: "toolCall", toolCallId: "w2", toolName: "edu_math_verify", input: { action: "solve_inequality", inequality: "2*x - 3 > 5" } },
        { type: "toolCall", toolCallId: "w3", toolName: "edu_math_verify", input: { action: "verify_step_chain", steps: ["x^2-9=0", "(x-3)(x+3)=0"] } },
        { type: "toolCall", toolCallId: "w4", toolName: "edu_artifact_deliver", input: { action: "render_xlsx_workbook", output_path: "/tmp/seating.xlsx" } },
        { type: "toolCall", toolCallId: "w5", toolName: "edu_artifact_deliver", input: { action: "render_pptx_deck", output_path: "/tmp/parent.pptx" } },
        { type: "toolCall", toolCallId: "w6", toolName: "edu_artifact_deliver", input: { action: "verify_artifact", file_path: "/tmp/parent.pptx" } },
      ],
    },
    result("w1"),
    result("w2"),
    result("w3"),
    result("w4"),
    result("w5"),
    result("w6"),
  ];
  const view = projectWorkflowView(messages, false);
  assert.deepEqual(
    view.phases[0].steps.map((step) => step.name),
    [
      "理科验算与课时核查 · 解方程组",
      "理科验算与课时核查 · 解不等式",
      "理科验算与课时核查 · 分步推演验算",
      "文档渲染与提前备稿 · 生成 Excel 表格",
      "文档渲染与提前备稿 · 生成 PPT 课件",
      "文档渲染与提前备稿 · 回读验真成品",
    ],
  );
});
