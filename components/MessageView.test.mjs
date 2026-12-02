import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { MessageView, replaceUserMessageText } = await jiti.import("./MessageView.tsx");
const { createComposerContext, composeTeacherMessage } = await jiti.import("../lib/edupi-composer-context.ts");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");

function renderMessage(message, props = {}) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, { message, ...props }),
    ),
  );
}

test("renders assistant image blocks and exposes the sidebar preview action", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "test",
    model: "test",
    content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }],
  }, { onOpenImage() {} });
  assert.match(html, /aria-label="在侧栏查看图片"/);
  assert.match(html, /src="data:image\/png;base64,AAAA"/);
});

test("tool image results stay visible when their tool call is collapsed", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "qr-1", toolName: "edupi_show_qr", input: {} }] };
  const result = { role: "toolResult", toolCallId: "qr-1", content: [{ type: "text", text: "二维码已显示" }, { type: "image", data: "AAAA", mimeType: "image/png" }], details: { visual: { kind: "qr", title: "扫码" } } };
  const html = renderMessage(message, { toolResults: new Map([["qr-1", result]]) });
  assert.match(html, /aria-label="打开扫码窗口"/);
  assert.match(html, /src="data:image\/png;base64,AAAA"/);
  assert.match(html, /aria-expanded="false"/);
});

test("a reopened QR result renders its deferred image reference", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "qr-1", toolName: "edupi_show_qr", input: {} }] };
  const url = "/api/sessions/session-1/entries/tr1/image?blockIndex=1";
  const result = { role: "toolResult", toolCallId: "qr-1", content: [{ type: "image", source: { type: "url", url } }], details: { visual: { kind: "qr", title: "扫码" } } };
  const html = renderMessage(message, { toolResults: new Map([["qr-1", result]]) });
  assert.match(html, /aria-label="打开扫码窗口"/);
  assert.match(html, /src="\/api\/sessions\/session-1\/entries\/tr1\/image\?blockIndex=1"/);
});

test("a legacy Zhixue login result does not reuse the shared local QR in a browser", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "login-1", toolName: "zhixue_login", input: {} }] };
  for (const toolName of ["zhixue_login", undefined]) {
    const result = { role: "toolResult", toolCallId: "login-1", toolName, content: [{ type: "text", text: "请扫码" }], details: { visual: { kind: "qr", title: "智学网登录", path: "/tmp/workspace/.edupi/zhixue/login-qr.png" } } };
    const html = renderMessage(message, { cwd: "/tmp/workspace", sessionId: "session-1", toolResults: new Map([["login-1", result]]) });
    assert.doesNotMatch(html, /edupi-chat-visual-result/);
  }
});

test("a normal QR result remains visible in a browser", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "qr-1", toolName: "edupi_show_qr", input: {} }] };
  const result = { role: "toolResult", toolCallId: "qr-1", content: [{ type: "text", text: "二维码已显示" }], details: { visual: { kind: "qr", title: "扫码", path: "/tmp/workspace/data/qr.png" } } };
  const html = renderMessage(message, { cwd: "/tmp/workspace", sessionId: "session-1", toolResults: new Map([["qr-1", result]]) });
  assert.match(html, /aria-label="打开扫码窗口"/);
  assert.match(html, /src="\/api\/files\/tmp\/workspace\/data\/qr\.png\?type=read&amp;sessionId=session-1&amp;qrRefresh=0"/);
});

test("a tool can show a local output image without sending its bytes to the model", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "image-1", toolName: "edupi_show_image", input: {} }] };
  const result = { role: "toolResult", toolCallId: "image-1", content: [{ type: "text", text: "已显示" }], details: { visual: { kind: "image", title: "示意图", path: "/tmp/workspace/.edupi/output/example.png" } } };
  const html = renderMessage(message, { cwd: "/tmp/workspace", sessionId: "session-1", toolResults: new Map([["image-1", result]]) });
  assert.match(html, /aria-label="在侧栏查看示意图"/);
  assert.match(html, /src="\/api\/files\/tmp\/workspace\/\.edupi\/output\/example\.png\?type=read&amp;sessionId=session-1"/);
  const outside = { ...result, details: { visual: { kind: "image", title: "其他会话图片", path: "/tmp/other/secret.png" } } };
  const restricted = renderMessage(message, { cwd: "/tmp/workspace", toolResults: new Map([["image-1", outside]]) });
  assert.doesNotMatch(restricted, /edupi-chat-visual-result/);
});

test("visual tool paths preserve literal hash and percent characters in filenames", () => {
  const message = { role: "assistant", provider: "test", model: "test", content: [{ type: "toolCall", toolCallId: "image-1", toolName: "edupi_show_image", input: {} }] };
  for (const [filename, encoded] of [["lesson#1.png", "lesson%231.png"], ["lesson%23.png", "lesson%2523.png"]]) {
    const path = `/tmp/workspace/.edupi/output/${filename}`;
    const result = { role: "toolResult", toolCallId: "image-1", content: [{ type: "text", text: "已显示" }], details: { visual: { kind: "image", title: "示意图", path } } };
    const html = renderMessage(message, { cwd: "/tmp/workspace", sessionId: "session-1", toolResults: new Map([["image-1", result]]) });
    assert.match(html, new RegExp(`src="/api/files/tmp/workspace/\\.edupi/output/${encoded}\\?type=read`));
  }
});

test("settled assistant diagrams open as previews instead of raw Mermaid source", () => {
  const html = renderMessage({ role: "assistant", provider: "test", model: "test", content: [{ type: "text", text: "```mermaid\ngraph TD\nA-->B\n```" }] });
  assert.match(html, /mermaid-block-loading/);
  assert.doesNotMatch(html, /<pre[^>]*>graph TD/);
});

test("assistant HTML waits for sanitization before mounting a visual preview", () => {
  const content = "```html\n<svg><circle cx=\"40\" cy=\"40\" r=\"30\"/></svg>\n```";
  const assistant = renderMessage({ role: "assistant", provider: "test", model: "test", content: [{ type: "text", text: content }] });
  const user = renderMessage({ role: "user", content });
  assert.match(assistant, /markdown-code-lang[^>]*>html</i);
  assert.doesNotMatch(assistant, /<iframe/);
  assert.doesNotMatch(user, /<iframe/);
});

const COMPLETE_SKILL_EXPANSION = `<skill name="review" location="/skills/review/SKILL.md">
References are relative to /skills/review.

Review the supplied files.
</skill>

src/main.ts`;

test("renders a provider error when the assistant message has no content", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [],
    stopReason: "error",
    errorMessage: "OpenAI API error (403): <html>request forbidden</html>",
  });

  assert.match(html, /role="alert"/);
  assert.match(html, /Error: OpenAI API error \(403\)/);
  assert.match(html, /&lt;html&gt;request forbidden&lt;\/html&gt;/);
});

test("renders partial assistant content before the provider error", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Partial response" }],
    stopReason: "error",
    errorMessage: "Connection closed",
  });

  assert.match(html, /Partial response/);
  assert.match(html, /Error: Connection closed/);
});

test("renders a complete SDK skill expansion as a compact command", () => {
  const html = renderMessage({
    role: "user",
    content: COMPLETE_SKILL_EXPANSION,
  });

  assert.match(html, /\/skill:review/);
  assert.match(html, /src\/main\.ts/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /Review the supplied files/);
});

test("does not collapse incomplete skill-looking user text", () => {
  const html = renderMessage({
    role: "user",
    content: '<skill name="review" location="/skills/review/SKILL.md">\nordinary user text',
  });

  assert.match(html, /ordinary user text/);
  assert.doesNotMatch(html, /aria-expanded/);
});

test("shows the teacher request first and keeps the page reference behind disclosure", () => {
  const context = createComposerContext("教学任务：第一课备课\n任务 ID：task-1", "第一课备课");
  const html = renderMessage({ role: "user", content: composeTeacherMessage(context, "先看看学生哪里容易困惑") });
  assert.match(html, /先看看学生哪里容易困惑/);
  assert.match(html, /<details class="message-user-context"><summary>参考：第一课备课<\/summary>/);
  assert.match(html, /任务 ID：task-1/);
  assert.doesNotMatch(html, /EduPi 页面参考 v1/);
});

test("keeps attached images when restoring a compact command for editing", () => {
  const image = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: "QUJDRA==" },
  };
  const restored = replaceUserMessageText({
    role: "user",
    content: [{ type: "text", text: COMPLETE_SKILL_EXPANSION }, image],
  }, "/skill:review src/main.ts");

  assert.deepEqual(restored.content, [
    { type: "text", text: "/skill:review src/main.ts" },
    image,
  ]);
});

test("message actions use icons while keeping accessible names", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: { role: "user", content: "Edit this" },
        entryId: "entry-1",
        prevAssistantEntryId: "entry-0",
        onFork() {},
        onNavigate() {},
        onEditContent() {},
      }),
    ),
  );

  assert.match(html, /aria-label="Copy message"/);
  assert.match(html, /aria-label="Edit from here/);
  assert.match(html, /aria-label="New session/);
  assert.doesNotMatch(html, />Copy</);
  assert.doesNotMatch(html, />Edit from here</);
  assert.doesNotMatch(html, />New session</);
});

test("renders Core v2 microkernel tool calls with Chinese labels and concise action/query previews", () => {
  const message = {
    role: "assistant",
    provider: "test",
    model: "test",
    content: [
      { type: "toolCall", toolCallId: "k1", toolName: "edu_math_verify", input: { action: "solve_equation", expression: "x^2 - 5*x + 6 = 0" } },
      { type: "toolCall", toolCallId: "k2", toolName: "edu_class_optimize", input: { action: "optimize_seating" } },
      { type: "toolCall", toolCallId: "k3", toolName: "edu_verify_and_repair", input: { domain: "student_reports" } },
    ],
  };
  const html = renderMessage(message, {
    toolResults: new Map([
      ["k1", { role: "toolResult", toolCallId: "k1", content: [{ type: "text", text: "{\"ok\":true}" }], isError: false }],
      ["k2", { role: "toolResult", toolCallId: "k2", content: [{ type: "text", text: "{\"ok\":true}" }], isError: false }],
      ["k3", { role: "toolResult", toolCallId: "k3", content: [{ type: "text", text: "{\"ok\":true}" }], isError: false }],
    ]),
  });
  assert.match(html, /title="edu_math_verify"[^>]*>理科验算与课时核查<\/span>/);
  assert.match(html, /x\^2 - 5\*x \+ 6 = 0/);
  assert.match(html, /title="edu_class_optimize"[^>]*>排座与均衡分组<\/span>/);
  assert.match(html, /optimize_seating/);
  assert.match(html, /title="edu_verify_and_repair"[^>]*>自动核验与校准<\/span>/);
  assert.match(html, /student_reports/);
});

test("renders Wave 2 Core v2 math & Office sub-actions with Chinese preview summaries", () => {
  const message = {
    role: "assistant",
    provider: "test",
    model: "test",
    content: [
      { type: "toolCall", toolCallId: "m1", toolName: "edu_math_verify", input: { action: "solve_system", equations: ["2*x+y=7", "x-y=2"] } },
      { type: "toolCall", toolCallId: "m2", toolName: "edu_math_verify", input: { action: "solve_inequality", inequality: "3*x - 1 <= 8" } },
      { type: "toolCall", toolCallId: "m3", toolName: "edu_math_verify", input: { action: "verify_step_chain", steps: ["x^2-4=0", "(x-2)(x+2)=0"] } },
      { type: "toolCall", toolCallId: "m4", toolName: "edu_artifact_deliver", input: { action: "render_xlsx_workbook", output_path: "/tmp/seating.xlsx" } },
      { type: "toolCall", toolCallId: "m5", toolName: "edu_artifact_deliver", input: { action: "render_pptx_deck", output_path: "/tmp/parent.pptx" } },
      { type: "toolCall", toolCallId: "m6", toolName: "edu_artifact_deliver", input: { action: "verify_artifact", file_path: "/tmp/parent.pptx" } },
    ],
  };
  const html = renderMessage(message, {
    toolResults: new Map(
      ["m1", "m2", "m3", "m4", "m5", "m6"].map((id) => [
        id,
        { role: "toolResult", toolCallId: id, content: [{ type: "text", text: "{\"ok\":true}" }], isError: false },
      ]),
    ),
  });
  assert.match(html, /解方程组 · 2\*x\+y=7; x-y=2/);
  assert.match(html, /解不等式 · 3\*x - 1 &lt;= 8/);
  assert.match(html, /分步推演验算 · 2 步/);
  assert.match(html, /生成 Excel 表格 · seating\.xlsx/);
  assert.match(html, /生成 PPT 课件 · parent\.pptx/);
  assert.match(html, /独立回读验真 · parent\.pptx/);
});
