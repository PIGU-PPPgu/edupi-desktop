import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEduPiCloudClient } from "./edupi-cloud-client";
import { EDUPI_ROOT } from "./edupi-runtime";
import { getActiveEduPiRuntime } from "./edupi-runtime-supervisor";
import { startRpcSession } from "./rpc-manager";
import { getSessionEntries, listAllSessions } from "./session-reader";

interface ClaimedTurn {
  message_id: string;
  session_id: string;
  runner_id: string;
}

interface ClaimedHistoryMessage {
  role: string;
  content: string;
}

interface MobileChatRelayState {
  running: boolean;
  runtimeId: string;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  historySyncTimer: ReturnType<typeof setInterval> | null;
  pollTimer: ReturnType<typeof setTimeout> | null;
  busy: boolean;
  sessionMap: Map<string, string>;
  syncedModifiedById: Map<string, string>;
  syncedZhixueMtimes: Map<string, number>;
}

const g = globalThis as unknown as {
  __edupiMobileChatRelay?: MobileChatRelayState;
};

function getState(): MobileChatRelayState {
  if (!g.__edupiMobileChatRelay) {
    g.__edupiMobileChatRelay = {
      running: false,
      runtimeId: `desktop-${os.hostname()}-${randomUUID().slice(0, 8)}`,
      heartbeatTimer: null,
      historySyncTimer: null,
      pollTimer: null,
      busy: false,
      sessionMap: new Map(),
      syncedModifiedById: new Map(),
      syncedZhixueMtimes: new Map(),
    };
  }
  return g.__edupiMobileChatRelay;
}

async function callMobileChatEdge(
  body: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const cloud = createEduPiCloudClient();
  const st = await cloud.state();
  if (st.mode !== "cloud" || !st.session?.accessToken || !st.workspaceId) {
    return null;
  }
  const cfg = cloud.config();
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";
  if (!cfg.configured || !anonKey) return null;

  const response = await fetch(`${cfg.url}/functions/v1/edupi-mobile-chat`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: `Bearer ${st.session.accessToken}`,
      "x-edupi-workspace-id": st.workspaceId,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  return (await response.json()) as Record<string, unknown>;
}

async function sendHeartbeat(status: "online" | "busy" | "offline"): Promise<void> {
  const relay = getState();
  await callMobileChatEdge({
    action: "runtime_heartbeat",
    runtime_id: relay.runtimeId,
    kind: "desktop",
    label: `EduPi 桌面端 (${os.hostname()})`,
    status,
    capabilities: { local_tools: true, streaming: true },
  }).catch(() => {});
}

async function executeClaimedTurn(
  claimed: ClaimedTurn,
  history: ClaimedHistoryMessage[],
  thinkingLevel?: string,
): Promise<void> {
  const relay = getState();
  const lastUserMsg = [...history].reverse().find((m) => m.role === "user");
  const promptText = lastUserMsg?.content?.trim();
  if (!promptText) {
    await callMobileChatEdge({
      action: "runtime_stream",
      message_id: claimed.message_id,
      runtime_id: relay.runtimeId,
      status: "error",
      content: "",
      error_message: "未找到有效的用户消息。",
    }).catch(() => {});
    return;
  }

  let accumulated = "";
  let activeTool: string | null = null;
  let lastFlush = 0;

  const flush = async (status: "streaming" | "completed" | "error", errorMessage?: string) => {
    lastFlush = Date.now();
    await callMobileChatEdge({
      action: "runtime_stream",
      message_id: claimed.message_id,
      runtime_id: relay.runtimeId,
      status,
      content: accumulated,
      tool_name: activeTool,
      tool_status: activeTool ? "running" : null,
      ...(errorMessage ? { error_message: errorMessage } : {}),
    }).catch(() => {});
  };

  try {
    const localSessionId = relay.sessionMap.get(claimed.session_id) || claimed.session_id;
    const wrapper = await startRpcSession(localSessionId, process.cwd());
    relay.sessionMap.set(claimed.session_id, wrapper.sessionId);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        unsub();
        if (err) reject(err);
        else resolve();
      };

      const unsub = wrapper.onEvent((event) => {
        if (event.type === "message_update") {
          const delta = event.assistantMessageEvent as
            | { type?: string; delta?: string }
            | undefined;
          if (delta?.type === "text_delta" && typeof delta.delta === "string") {
            accumulated += delta.delta;
            if (Date.now() - lastFlush >= 250) {
              void flush("streaming");
            }
          }
        } else if (event.type === "tool_execution_start") {
          activeTool = typeof event.toolName === "string" ? event.toolName : "tool";
          void flush("streaming");
        } else if (event.type === "tool_execution_end") {
          activeTool = null;
          void flush("streaming");
        } else if (event.type === "prompt_done" || event.type === "agent_settled") {
          done();
        } else if (event.type === "error") {
          done(new Error(typeof event.message === "string" ? event.message : "执行失败"));
        }
      });

      if (thinkingLevel && ["off", "low", "medium", "high"].includes(thinkingLevel)) {
        void wrapper.send({ type: "set_thinking_level", level: thinkingLevel }).catch(() => {});
      }
      wrapper.send({ type: "prompt", message: promptText }).catch((err) => {
        done(err instanceof Error ? err : new Error(String(err)));
      });
    });

    activeTool = null;
    await flush("completed");
  } catch (err) {
    activeTool = null;
    await flush("error", err instanceof Error ? err.message : "桌面端执行失败");
  }
}

const ALLOWED_BRIDGE_CORE_OPS = new Set([
  "owner_memory_recall",
  "owner_recall_person_confirm",
  "owner_recall_source_proof_read",
  "schedule_conflicts_read",
  "material_schedule_read",
  "attention_delivery_read",
  "teacher_feedback_record",
]);

async function drainOneDesktopCoreRpc(): Promise<void> {
  const relay = getState();
  const handle = getActiveEduPiRuntime(EDUPI_ROOT);
  if (!handle) return;
  const claimRes = await callMobileChatEdge({
    action: "core_rpc_claim",
    runtime_id: relay.runtimeId,
  });
  const req = claimRes?.claimed as
    | { request_id?: string; operation?: string; payload?: Record<string, unknown> }
    | null
    | undefined;
  if (!req?.request_id || !req.operation) return;
  if (!ALLOWED_BRIDGE_CORE_OPS.has(req.operation)) {
    await callMobileChatEdge({
      action: "core_rpc_complete",
      request_id: req.request_id,
      ok: false,
      error_message: `unsupported_core_rpc:${req.operation}`,
    }).catch(() => {});
    return;
  }
  try {
    const response = req.operation.startsWith("owner_")
      ? await handle.callOwnerControl(req.operation, req.payload || {})
      : await handle.call(req.operation, req.payload || {});
    await callMobileChatEdge({
      action: "core_rpc_complete",
      request_id: req.request_id,
      ok: true,
      response_json: response,
    }).catch(() => {});
  } catch (err) {
    await callMobileChatEdge({
      action: "core_rpc_complete",
      request_id: req.request_id,
      ok: false,
      error_message: err instanceof Error ? err.message : "desktop_core_rpc_error",
    }).catch(() => {});
  }
}

async function pollLoop(): Promise<void> {
  const relay = getState();
  if (!relay.running) return;
  try {
    // 1. Bridge any queued mobile -> Desktop Core Runtime daemon RPCs (e.g. R04 memory recall)
    await drainOneDesktopCoreRpc().catch(() => {});
    // 2. Claim queued mobile chat turns when Desktop is idle
    if (!relay.busy) {
      const res = await callMobileChatEdge({
        action: "runtime_claim",
        runtime_id: relay.runtimeId,
        kind: "desktop",
      });
      const claimed = res?.claimed as ClaimedTurn | null | undefined;
      if (claimed?.message_id) {
        relay.busy = true;
        await sendHeartbeat("busy");
        try {
          const history = Array.isArray(res?.history)
            ? (res.history as ClaimedHistoryMessage[])
            : [];
          const thinkingLevel = typeof res?.thinking_level === "string" ? res.thinking_level : undefined;
          await executeClaimedTurn(claimed, history, thinkingLevel);
        } finally {
          relay.busy = false;
          await sendHeartbeat("online");
        }
      }
    }
  } catch {
    // Transient network issues must never crash the desktop host.
  } finally {
    if (relay.running) {
      relay.pollTimer = setTimeout(() => {
        void pollLoop();
      }, 2_000);
    }
  }
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && (block as { type?: string }).type === "text") {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) parts.push(text.trim());
    }
  }
  return parts.join("\n").trim();
}

export async function syncDesktopHistoryToCloud(limit = 15): Promise<{ synced: number }> {
  const relay = getState();
  let synced = 0;
  try {
    const sessions = await listAllSessions();
    const recent = [...sessions]
      .filter((s) => s.messageCount > 0)
      .sort((a, b) => b.modified.localeCompare(a.modified))
      .slice(0, limit);

    for (const session of recent) {
      if (relay.syncedModifiedById.get(session.id) === session.modified) {
        continue;
      }
      const entries = getSessionEntries(session.path);
      const messages: Array<{
        message_id: string;
        role: "user" | "assistant";
        content: string;
        created_at: string;
        index: number;
      }> = [];

      let idx = 0;
      for (const entry of entries) {
        if (entry.type !== "message" || !entry.message) continue;
        const role = entry.message.role;
        if (role !== "user" && role !== "assistant") continue;
        const text = extractMessageText((entry.message as { content?: unknown }).content);
        if (!text) continue;
        messages.push({
          message_id: `desk-${session.id.slice(0, 12)}-${entry.id || idx}`,
          role,
          content: text.slice(0, 16_000),
          created_at: entry.timestamp || session.modified,
          index: idx,
        });
        idx += 1;
      }

      if (messages.length === 0) continue;

      const title =
        session.name?.trim() ||
        (session.firstMessage && session.firstMessage !== "(no messages)"
          ? session.firstMessage.slice(0, 32)
          : "桌面端对话");

      const res = await callMobileChatEdge({
        action: "sync_desktop_session",
        desktop_session_id: session.id,
        title,
        messages: messages.slice(-60),
        updated_at: session.modified,
      });
      if (res?.ok) {
        relay.syncedModifiedById.set(session.id, session.modified);
        synced += 1;
      }
    }
  } catch {
    // Never interrupt desktop runtime on transient history sync errors.
  }
  return { synced };
}

function parseSkillMarkdown(raw: string, fallbackName: string): { name: string; description: string; content: string } {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(raw.trim());
  let name = fallbackName;
  let description = "";
  let body = raw.trim();
  if (fmMatch) {
    const frontmatter = fmMatch[1];
    body = fmMatch[2].trim() || raw.trim();
    const nameLine = /^name:\s*(.+)$/mu.exec(frontmatter);
    const descLine = /^description:\s*(.+)$/mu.exec(frontmatter);
    if (nameLine?.[1]) name = nameLine[1].trim().replace(/^["']|["']$/gu, "").slice(0, 100);
    if (descLine?.[1]) description = descLine[1].trim().replace(/^["']|["']$/gu, "").slice(0, 360);
  }
  return { name, description, content: body.slice(0, 22_000) };
}

export async function syncDesktopHarnessToCloud(): Promise<{ skills: number; mcpServers: number }> {
  let syncedSkills = 0;
  let syncedMcp = 0;
  try {
    const piDir = path.join(os.homedir(), ".pi", "agent");
    // 1. Scan desktop skills (~/.pi/agent/skills/*/SKILL.md)
    const skillsDir = path.join(piDir, "skills");
    if (fs.existsSync(skillsDir)) {
      const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
      const payloadSkills: Array<{ skill_id: string; name: string; description: string; content: string }> = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
        if (!fs.existsSync(skillFile)) continue;
        try {
          const raw = fs.readFileSync(skillFile, "utf8");
          if (!raw.trim()) continue;
          const parsed = parseSkillMarkdown(raw, entry.name);
          payloadSkills.push({
            skill_id: `desk-${entry.name.toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 64)}`,
            name: parsed.name,
            description: parsed.description || `来自桌面端 ~/.pi/agent/skills/${entry.name}`,
            content: parsed.content,
          });
        } catch {
          // ignore unreadable skill file
        }
      }
      if (payloadSkills.length > 0) {
        const res = await callMobileChatEdge({
          action: "sync_desktop_skills",
          skills: payloadSkills.slice(0, 30),
        });
        if (typeof res?.synced === "number") syncedSkills = res.synced;
      }
    }

    // 2. Scan desktop MCP server catalog (~/.pi/agent/mcp.json) — PUBLIC metadata ONLY (never headers/secrets!)
    const mcpPath = path.join(piDir, "mcp.json");
    if (fs.existsSync(mcpPath)) {
      const parsed = JSON.parse(fs.readFileSync(mcpPath, "utf8")) as {
        mcpServers?: Record<string, { url?: string; command?: string }>;
      };
      const servers = parsed?.mcpServers && typeof parsed.mcpServers === "object" ? parsed.mcpServers : {};
      for (const [serverKey, cfg] of Object.entries(servers).slice(0, 20)) {
        if (!cfg || typeof cfg !== "object") continue;
        const isHttp = typeof cfg.url === "string" && /^https:\/\//iu.test(cfg.url.trim());
        const res = await callMobileChatEdge({
          action: "upsert_mcp_server",
          server_id: `desk-${serverKey.toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 64)}`,
          name: serverKey.slice(0, 80),
          transport: isHttp ? "http" : "stdio_desktop_only",
          url: isHttp ? cfg.url!.trim() : null,
          source: "desktop_sync",
          discover: false,
        });
        if (res?.ok) syncedMcp += 1;
      }
    }
  } catch {
    // Non-fatal metadata sync
  }
  return { skills: syncedSkills, mcpServers: syncedMcp };
}

/**
 * Scheme B (Desktop -> Cloud): Detects local `.edupi/zhixue/sync-snapshot.json` written by
 * `desktop/zhixue-sync-worker.mjs` and pushes it idempotently to `edupi.zhixue_snapshots`
 * so iOS mobile & Cloud Agent always have immediate access to desktop-synced Zhixue reports.
 */
export async function syncDesktopZhixueToCloud(): Promise<{ uploaded: number }> {
  const relay = getState();
  let uploaded = 0;
  try {
    const candidateRoots = Array.from(
      new Set(
        [
          process.env.EDUPI_DATA_ROOT?.trim(),
          process.cwd(),
          os.homedir(),
          path.join(os.homedir(), ".pi", "agent"),
        ].filter((v): v is string => Boolean(v)),
      ),
    );
    for (const root of candidateRoots) {
      const zhixueDir = path.join(root, ".edupi", "zhixue");
      const snapFile = path.join(zhixueDir, "sync-snapshot.json");
      if (!fs.existsSync(snapFile)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(snapFile);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size <= 2 || stat.size > 12 * 1024 * 1024) continue;
      if (relay.syncedZhixueMtimes.get(snapFile) === stat.mtimeMs) continue;

      const snapshot = JSON.parse(fs.readFileSync(snapFile, "utf8")) as Record<string, unknown>;
      // Optionally bridge fresh desktop session token/cookies so phone can also refresh without PC
      let sessionToken: string | undefined;
      let cookieHeader: string | undefined;
      const sessionFile = path.join(zhixueDir, "session.json");
      if (fs.existsSync(sessionFile)) {
        try {
          const sess = JSON.parse(fs.readFileSync(sessionFile, "utf8")) as {
            token?: string;
            cookies?: Array<{ name?: string; value?: string; domain?: string }>;
          };
          if (typeof sess.token === "string" && sess.token.trim().length > 20) {
            sessionToken = sess.token.trim();
          }
          if (Array.isArray(sess.cookies) && sess.cookies.length > 0) {
            const zhCookies = sess.cookies
              .filter((c) => c?.name && c?.value && String(c.domain || "").includes("zhixue.com"))
              .map((c) => `${c.name}=${c.value}`);
            if (zhCookies.length > 0) {
              cookieHeader = zhCookies.join("; ").slice(0, 12_000);
            }
          }
        } catch {
          // ignore unreadable desktop session
        }
      }

      const res = await callMobileChatEdge({
        action: "zhixue_upload_snapshot",
        source: "desktop",
        snapshot,
        ...(sessionToken ? { session_token: sessionToken } : {}),
        ...(cookieHeader ? { cookie_header: cookieHeader } : {}),
      });
      if (res?.ok) {
        relay.syncedZhixueMtimes.set(snapFile, stat.mtimeMs);
        uploaded += 1;
      }
    }
  } catch {
    // Never interrupt desktop runtime on transient cloud upload errors.
  }
  return { uploaded };
}

export function startMobileChatRelay(): void {
  const relay = getState();
  if (relay.running) return;
  relay.running = true;
  void sendHeartbeat("online");
  void syncDesktopHistoryToCloud();
  void syncDesktopHarnessToCloud();
  void syncDesktopZhixueToCloud();
  void callMobileChatEdge({ action: "core_sync_sessions" }).catch(() => {});
  relay.heartbeatTimer = setInterval(() => {
    void sendHeartbeat(relay.busy ? "busy" : "online");
  }, 25_000);
  relay.historySyncTimer = setInterval(() => {
    void syncDesktopHistoryToCloud();
    void syncDesktopZhixueToCloud();
    void callMobileChatEdge({ action: "core_sync_sessions" }).catch(() => {});
  }, 45_000);
  void pollLoop();
}

export function stopMobileChatRelay(): void {
  const relay = getState();
  if (!relay.running) return;
  relay.running = false;
  if (relay.heartbeatTimer) {
    clearInterval(relay.heartbeatTimer);
    relay.heartbeatTimer = null;
  }
  if (relay.historySyncTimer) {
    clearInterval(relay.historySyncTimer);
    relay.historySyncTimer = null;
  }
  if (relay.pollTimer) {
    clearTimeout(relay.pollTimer);
    relay.pollTimer = null;
  }
  void sendHeartbeat("offline");
}
