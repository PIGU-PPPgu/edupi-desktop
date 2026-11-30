import { NextResponse } from "next/server";
import { EduPiSnapshotError, resolveEduPiBridgeRoots } from "./edupi-core-snapshot";
import { describeEduPiRuntimeStartupFailure, ensureEduPiRuntime } from "./edupi-runtime-supervisor";

export const AUTONOMY_NO_STORE_HEADERS = { "Cache-Control": "no-store, private" } as const;

export class CoreAutonomyRpcError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "CoreAutonomyRpcError";
  }
}

export async function callCoreAutonomyRpc<T extends Record<string, unknown> = Record<string, unknown>>(
  operation: string,
  payload: unknown,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  let roots;
  try {
    roots = resolveEduPiBridgeRoots();
  } catch (error) {
    const code = error instanceof EduPiSnapshotError ? error.code : "configuration";
    const reason = describeEduPiRuntimeStartupFailure(error) || (error instanceof Error ? error.message : "Core 配置不可用");
    throw new CoreAutonomyRpcError(503, code, reason);
  }

  let host;
  try {
    host = await ensureEduPiRuntime(roots);
  } catch (error) {
    const reason = describeEduPiRuntimeStartupFailure(error) || "EduPi Core Runtime 暂不可用";
    throw new CoreAutonomyRpcError(503, "runtime_unavailable", reason);
  }

  let response: Record<string, unknown>;
  try {
    response = await host.call(operation, payload, options.signal, options.timeoutMs);
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === "string"
      ? String((error as { code: string }).code)
      : "runtime_unavailable";
    const status = code === "invalid_request" ? 400 : 503;
    throw new CoreAutonomyRpcError(
      status,
      code,
      status === 400 ? "请求参数不符合 Core 协议约束" : "Core Runtime 调用超时或连接中断",
    );
  }

  if (response.ok !== true) {
    const errorCode = typeof response.error_code === "string" ? response.error_code : "core_rpc_failed";
    const status = errorCode === "activation_pending" || errorCode === "draining" || errorCode === "shutdown"
      ? 503
      : errorCode.includes("not_found")
        ? 404
        : 400;
    throw new CoreAutonomyRpcError(status, errorCode, errorCode);
  }

  const result = response.result;
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new CoreAutonomyRpcError(502, "invalid_core_result", "Core 返回结果格式无效");
  }
  return result as T;
}

export function coreAutonomyErrorResponse(error: unknown, fallbackMessage: string) {
  if (error instanceof CoreAutonomyRpcError) {
    return NextResponse.json(
      { ok: false, error: error.message, code: error.code, external_send: false, fact_write: false },
      { status: error.status, headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    {
      ok: false,
      error: error instanceof Error ? error.message : fallbackMessage,
      code: "internal_error",
      external_send: false,
      fact_write: false,
    },
    { status: 500, headers: AUTONOMY_NO_STORE_HEADERS },
  );
}
