import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { resolveEduPiDataRoot } from "@/lib/edupi-core-root";
import { EDUPI_ROOT } from "@/lib/edupi-runtime";
import {
  disconnectQuestionBank,
  isQuestionBankProvider,
  listQuestionBankStatuses,
  listQuestionBankTools,
  saveQuestionBankApiKey,
  startQuestionBankOAuthFlow,
} from "@/lib/edupi-question-bank-mcp";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

function resolveQuestionBankDataRoot(): string {
  try {
    return resolveEduPiDataRoot().root;
  } catch {
    return EDUPI_ROOT;
  }
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: NO_STORE_HEADERS });
  }
  try {
    const dataRoot = resolveQuestionBankDataRoot();
    const providers = listQuestionBankStatuses(dataRoot);
    return NextResponse.json({ ok: true, providers }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "读取题库连接状态失败" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: NO_STORE_HEADERS });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "请求格式必须为 JSON" }, { status: 415, headers: NO_STORE_HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await parseJsonWithinLimit(request, 16 * 1024);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "无效的请求体" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "无法解析 JSON 请求体" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  const provider = body.provider;
  if (!isQuestionBankProvider(provider)) {
    return NextResponse.json({ ok: false, error: "未知的题库连接器（仅支持 jyeoo / 21cnjy）" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const dataRoot = resolveQuestionBankDataRoot();

  try {
    if (action === "start_oauth") {
      const flow = await startQuestionBankOAuthFlow(dataRoot, provider);
      return NextResponse.json(
        { ok: true, flow, providers: listQuestionBankStatuses(dataRoot) },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "save_api_key") {
      const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
      const status = await saveQuestionBankApiKey(dataRoot, provider, apiKey);
      return NextResponse.json(
        { ok: true, status, providers: listQuestionBankStatuses(dataRoot) },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "test") {
      const tools = await listQuestionBankTools(dataRoot, provider);
      return NextResponse.json(
        { ok: true, toolCount: tools.length, providers: listQuestionBankStatuses(dataRoot) },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "disconnect") {
      disconnectQuestionBank(dataRoot, provider);
      return NextResponse.json(
        { ok: true, providers: listQuestionBankStatuses(dataRoot) },
        { headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json({ ok: false, error: "不支持的操作类型" }, { status: 400, headers: NO_STORE_HEADERS });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "题库操作失败",
        providers: listQuestionBankStatuses(dataRoot),
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
}
