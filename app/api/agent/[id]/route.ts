import { NextResponse } from "next/server";
import { resolveSessionPath } from "@/lib/session-reader";
import { getRpcSession } from "@/lib/rpc-manager";
import { startHarnessSession } from "@/lib/harness/runtime";
import { eduPiDirectPromptGate } from "@/lib/edupi-direct-prompt-gate";
import { callCoreAutonomyRpc } from "@/lib/edupi-core-autonomy";
import {
  emitL5ImplicitFeedback,
  extractExplicitChatPreferenceCues,
} from "@/lib/edupi-l5-perception-emitter";

async function hasEducationChatDistillationConsent(): Promise<boolean> {
  try {
    const data = await callCoreAutonomyRpc("rsi_consent_read", {}, { timeoutMs: 2_000 });
    const consent =
      data && typeof data === "object" && data.consent && typeof data.consent === "object"
        ? (data.consent as Record<string, unknown>)
        : null;
    return consent?.consented === true && consent.allow_prompt_tuning === true;
  } catch {
    return false;
  }
}

function maybeDistillEducationChatPreferences(
  sessionId: string,
  session: { isEduPiEducationSession?: () => boolean },
  body: { type: string; [key: string]: unknown }
): void {
  if (!["prompt", "steer", "follow_up", "mobile_prompt"].includes(body.type)) return;
  if (typeof session.isEduPiEducationSession !== "function" || !session.isEduPiEducationSession()) {
    return;
  }
  const rawMsg =
    typeof body.message === "string"
      ? body.message
      : typeof body.text === "string"
        ? body.text
        : "";
  if (!rawMsg) return;
  const extracted = extractExplicitChatPreferenceCues(rawMsg);
  if (extracted.cues.length === 0) return;
  void hasEducationChatDistillationConsent()
    .then((authorized) => {
      if (!authorized) return;
      return emitL5ImplicitFeedback({
        source: "chat_distill",
        category: extracted.category,
        runId: `chat-${sessionId}`,
        feedbackText: extracted.cues.join("；"),
      });
    })
    .catch(() => {});
}

// POST /api/agent/[id] - Send a command to an existing session
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const body = await req.json() as { type: string; [key: string]: unknown };
    if (["prompt", "steer", "follow_up", "mobile_prompt"].includes(body.type)) {
      const gate = eduPiDirectPromptGate();
      if (gate !== "allowed") return NextResponse.json({ error: gate === "core_first_required"
        ? "主动运行期间请先停止当前回复，再发送新消息" : "Core 状态暂不可用，消息未发送" }, { status: gate === "core_first_required" ? 409 : 503 });
    }

    // Fast path: already-running session
    const existing = getRpcSession(id);
    if (existing?.isAlive()) {
      const result = await existing.send(body);
      maybeDistillEducationChatPreferences(id, existing, body);
      return NextResponse.json({ success: true, data: result });
    }

    const filePath = await resolveSessionPath(id);
    if (!filePath) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const { session } = await startHarnessSession(id, filePath, undefined);
    if (["prompt", "steer", "follow_up", "mobile_prompt"].includes(body.type)) {
      const gate = eduPiDirectPromptGate();
      if (gate !== "allowed") return NextResponse.json({ error: gate === "core_first_required"
        ? "主动运行期间请先停止当前回复，再发送新消息" : "Core 状态暂不可用，消息未发送" }, { status: gate === "core_first_required" ? 409 : 503 });
    }
    const result = await session.send(body);
    maybeDistillEducationChatPreferences(id, session, body);

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// GET /api/agent/[id] - Get current agent state
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const session = getRpcSession(id);
    if (!session || !session.isAlive()) {
      return NextResponse.json({ running: false });
    }

    const state = await session.send({ type: "get_state" });
    return NextResponse.json({ running: true, state });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
