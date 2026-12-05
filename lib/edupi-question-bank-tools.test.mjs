import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { saveQuestionBankApiKey } = await jiti.import("./edupi-question-bank-mcp.ts");
const { createEduPiQuestionBankTools } = await jiti.import("./edupi-question-bank-tools.ts");

function makeTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "edupi-qb-tools-test-"));
}

test("createEduPiQuestionBankTools exposes jyeoo and 21cnjy tools with unconnected guidance and live call_tool", async () => {
  const root = makeTempRoot();
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"));
    if (body.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26" } }), {
        status: 200,
        headers: { "content-type": "application/json", "mcp-session-id": "sess-tools" },
      });
    }
    if (body.method === "tools/list") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [{ name: "search_resources", description: "检索课件教案", inputSchema: { type: "object" } }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (body.method === "tools/call") {
      assert.equal(body.params.name, "search_resources");
      assert.equal(body.params.arguments.keyword, "二次函数");
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: "找到 6 份二次函数精品课件" }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("ok", { status: 202 });
  };

  try {
    const [jyeooTool, cn21Tool] = createEduPiQuestionBankTools(root, { fetchImpl: mockFetch });
    assert.equal(jyeooTool.name, "edupi_jyeoo_mcp");
    assert.equal(cn21Tool.name, "edupi_21cnjy_mcp");

    const unconnected = await jyeooTool.execute("call-1", { action: "status" });
    assert.match(unconnected.content[0].text, /尚未连接/);

    await saveQuestionBankApiKey(root, "21cnjy", "sk_test_21cnjy_999999", { fetchImpl: mockFetch });
    const listed = await cn21Tool.execute("call-2", { action: "list_tools" });
    assert.match(listed.content[0].text, /search_resources/);

    const called = await cn21Tool.execute("call-3", {
      action: "call_tool",
      tool_name: "search_resources",
      arguments: { keyword: "二次函数" },
    });
    assert.match(called.content[0].text, /二次函数精品课件/);

    const missingToolName = await cn21Tool.execute("call-4", { action: "call_tool" });
    assert.equal(missingToolName.isError, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
