import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { inflateRawSync } from "node:zlib";
import { readCloudState } from "./edupi-cloud-store";
import {
  computeL5PerceptionEventId,
  extractL5DueDate,
  redactL5PerceptionText,
  type L5ExternalPerceptionEventInput,
} from "./edupi-l5-perception-emitter";

const execFileAsync = promisify(execFile);

export interface L5BridgeConfig {
  watchedFolders: string[];
  outputFolder: string;
  dingtalkEnabled: boolean;
  feishuEnabled: boolean;
  lookbackHours: number;
  lastSyncedAt: string | null;
  feishuLastSyncedAt?: string | null;
}

export interface L5CollectedSignal {
  source_kind: "dingtalk" | "desktop_folder" | "feishu" | "zhixue";
  source_ref: string;
  title: string;
  summary: string;
  due_date: string | null;
  due_time: string | null;
  priority: number;
  action_kind: "submit_file" | "class_prep" | "exam_review" | "followup";
  deliverable_format: "latex_pdf" | "word_docx" | "xlsx" | "pptx";
  raw_context: Record<string, unknown>;
}

export interface L5CloudSignal extends Omit<L5CollectedSignal, "source_kind"> {
  source_kind: "dingtalk" | "desktop_folder" | "zhixue" | "manual_clip";
}

export interface DingTalkAuthSnapshot {
  available: boolean;
  authenticated: boolean;
  userName: string | null;
  corpName: string | null;
  error: string | null;
  /** True only when CLI definitively reported an auth/token expiry (never on transient timeout/format errors). */
  authExpired?: boolean;
}

export interface FeishuAuthSnapshot {
  available: boolean;
  authenticated: boolean;
  botAvailable: boolean;
  userAvailable: boolean;
  error: string | null;
  /** True only when lark-cli definitively reported auth/token expiry (never on missing CLI, fresh unlogged install, or transient network timeout). */
  authExpired?: boolean;
}

const DEFAULT_CLOUD_URL = "https://edupi.intelliclass.online";
const NOISE_RE = /(?:祝您|祝各位|早安|晚安|注意保暖|记得喝水|访客预约|已读|收到|辛苦了|(?:^|[\s_-])(?:smoke|unit|e2e|dummy|mock)[-_]?test(?=$|[\s_.-]|\d)|^test[-_\s]|测试样例|仅用于测试)/iu;
const ACTIONABLE_DOC_RE = /(?:提交|上交|报送|截稿|截止|汇总|质量分析|分析|计划|总结|教案|学案|导学案|讲义|备课|作业|练习|试卷|小测|周测|月考|期中|期末|测试|讲评|错题|教研|方案|表|清单|名单|成绩|通知|公告|课表|校历|评语|家长会|反思|值日|座位|提纲|汇报|申请|Proposal|批阅)/iu;
const ALLOWED_EXTS = new Set([".docx", ".doc", ".xlsx", ".xls", ".csv", ".pdf", ".pptx", ".md", ".txt"]);
const SKIPPED_DIR_NAMES = new Set(["node_modules", ".git", "Library", "Applications", "__pycache__"]);

function configFilePath(): string {
  const explicit = process.env.EDUPI_L5_BRIDGE_CONFIG_PATH?.trim();
  if (explicit) {
    const resolved = path.resolve(explicit);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    return resolved;
  }
  const base = path.join(os.homedir(), ".pi", "agent");
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, "edupi-l5-config.json");
}

function defaultWatchedFolders(): string[] {
  const home = os.homedir();
  const candidates = [
    path.join(home, "Desktop", "每天补充作业"),
    path.join(home, "Downloads", "📋 工作文档"),
    path.join(home, "Desktop", "待交文件"),
    path.join(home, "Desktop"),
    path.join(home, "Downloads"),
    path.join(home, "Documents"),
  ];
  const existing = candidates.filter((dir) => {
    try {
      const st = fs.lstatSync(dir);
      return !st.isSymbolicLink() && st.isDirectory();
    } catch {
      return false;
    }
  });
  return existing.length > 0 ? existing.slice(0, 6) : [path.join(home, "Desktop")];
}

export function defaultOutputFolder(): string {
  return path.join(os.homedir(), "Desktop", "EduPi 今日待微调");
}

export function readL5BridgeConfig(): L5BridgeConfig {
  const p = configFilePath();
  const defaults: L5BridgeConfig = {
    watchedFolders: defaultWatchedFolders(),
    outputFolder: defaultOutputFolder(),
    dingtalkEnabled: true,
    feishuEnabled: true,
    lookbackHours: 72,
    lastSyncedAt: null,
    feishuLastSyncedAt: null,
  };
  try {
    if (!fs.existsSync(p)) return defaults;
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<L5BridgeConfig>;
    return {
      watchedFolders:
        Array.isArray(raw.watchedFolders) && raw.watchedFolders.length > 0
          ? raw.watchedFolders.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 10)
          : defaults.watchedFolders,
      outputFolder:
        typeof raw.outputFolder === "string" && raw.outputFolder.trim().length > 0
          ? raw.outputFolder.trim()
          : defaults.outputFolder,
      dingtalkEnabled: raw.dingtalkEnabled !== false,
      feishuEnabled: raw.feishuEnabled !== false,
      lookbackHours: typeof raw.lookbackHours === "number" ? Math.min(168, Math.max(12, Math.round(raw.lookbackHours))) : 72,
      lastSyncedAt: typeof raw.lastSyncedAt === "string" ? raw.lastSyncedAt : null,
      feishuLastSyncedAt: typeof raw.feishuLastSyncedAt === "string" ? raw.feishuLastSyncedAt : null,
    };
  } catch {
    return defaults;
  }
}

export function saveL5BridgeConfig(patch: Partial<L5BridgeConfig>): L5BridgeConfig {
  const cur = readL5BridgeConfig();
  const next: L5BridgeConfig = {
    ...cur,
    ...(Array.isArray(patch.watchedFolders)
      ? { watchedFolders: patch.watchedFolders.map((s) => s.trim()).filter(Boolean).slice(0, 10) }
      : {}),
    ...(typeof patch.outputFolder === "string" && patch.outputFolder.trim()
      ? { outputFolder: patch.outputFolder.trim() }
      : {}),
    ...(typeof patch.dingtalkEnabled === "boolean" ? { dingtalkEnabled: patch.dingtalkEnabled } : {}),
    ...(typeof patch.feishuEnabled === "boolean" ? { feishuEnabled: patch.feishuEnabled } : {}),
    ...(typeof patch.lookbackHours === "number"
      ? { lookbackHours: Math.min(168, Math.max(12, Math.round(patch.lookbackHours))) }
      : {}),
    ...(patch.lastSyncedAt !== undefined ? { lastSyncedAt: patch.lastSyncedAt } : {}),
    ...(patch.feishuLastSyncedAt !== undefined ? { feishuLastSyncedAt: patch.feishuLastSyncedAt } : {}),
  };
  const p = configFilePath();
  fs.writeFileSync(p, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
  return next;
}

function resolveDwsBinary(): string | null {
  const candidates = [
    process.env.EDUPI_DWS_BIN?.trim() || "",
    path.join(os.homedir(), ".local", "bin", "dws"),
    "/usr/local/bin/dws",
    "/opt/homebrew/bin/dws",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      if (fs.existsSync(bin)) return bin;
    } catch {
      // ignore
    }
  }
  return "dws";
}

function parseJsonObjectFromStdout(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  const s = clean.indexOf("{");
  const e = clean.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try {
    const parsed = JSON.parse(clean.slice(s, e + 1)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const DWS_TRANSIENT_NETWORK_RE =
  /(?:network|connection\s+reset|econnreset|etimedout|enotfound|eai_again|socket\s+hang\s+up|timed?\s*out|502|503|504|temporarily\s+unavailable)/iu;
const DWS_AUTH_FAILURE_RE =
  /(?:unauthenticated|not\s+logged\s+in|token[\s_-]*(?:expired|invalid|revoked)|refresh[\s_-]*token[\s_-]*(?:expired|invalid|revoked)|invalid[\s_-]*(?:token|grant)|unauthorized|\b401\b|login\s+required|未登录|令牌.*(?:过期|失效|无效)|授权.*失效|登录已过期|凭证已过期|请重新登录|请重新授权)/iu;

async function runDwsJsonWithStatus(
  args: string[],
  timeoutMs = 8_500
): Promise<{
  data: Record<string, unknown> | null;
  cliMissing: boolean;
  timedOut: boolean;
  error: string | null;
}> {
  const bin = resolveDwsBinary();
  if (!bin) return { data: null, cliMissing: true, timedOut: false, error: "未检测到钉钉 dws CLI" };
  try {
    const { stdout } = await execFileAsync(bin, [...args, "--format", "json"], {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, PATH: `${path.join(os.homedir(), ".local", "bin")}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin` },
    });
    const parsed = parseJsonObjectFromStdout(stdout);
    return { data: parsed, cliMissing: false, timedOut: false, error: parsed ? null : "dws 返回格式异常" };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string; killed?: boolean; signal?: string };
    if (e?.code === "ENOENT") {
      return { data: null, cliMissing: true, timedOut: false, error: "未检测到钉钉 dws CLI" };
    }
    const timedOut = Boolean(e?.killed || e?.code === "ETIMEDOUT" || e?.signal === "SIGTERM");
    // Many CLIs exit non-zero on expired auth while still printing valid JSON status to stdout
    const parsedFromErr = parseJsonObjectFromStdout(e?.stdout) ?? parseJsonObjectFromStdout(e?.stderr);
    const errSnippet = redactL5PerceptionText(
      (typeof e?.stderr === "string" && e.stderr.trim()) ||
        (typeof e?.message === "string" && e.message.trim()) ||
        "钉钉 CLI 执行失败",
      120
    );
    return {
      data: parsedFromErr,
      cliMissing: false,
      timedOut,
      error: errSnippet || "钉钉 CLI 暂时不可用",
    };
  }
}

async function runDwsJson(args: string[], timeoutMs = 8_500): Promise<Record<string, unknown> | null> {
  const res = await runDwsJsonWithStatus(args, timeoutMs);
  return res.data;
}

export async function probeDingTalkAuth(): Promise<DingTalkAuthSnapshot> {
  const res = await runDwsJsonWithStatus(["auth", "status"], 6_000);
  if (res.cliMissing) {
    return { available: false, authenticated: false, userName: null, corpName: null, error: "未检测到钉钉 dws CLI", authExpired: false };
  }
  const data = res.data;
  if (!data) {
    // Only mark authExpired when stderr explicitly confirms auth/token failure (never on timeout, network reset, or malformed stdout!)
    const definitiveAuthErr =
      !res.timedOut &&
      Boolean(res.error && DWS_AUTH_FAILURE_RE.test(res.error) && !DWS_TRANSIENT_NETWORK_RE.test(res.error));
    return {
      available: true,
      authenticated: false,
      userName: null,
      corpName: null,
      error: res.error || "钉钉状态探测暂时不可用",
      authExpired: definitiveAuthErr,
    };
  }
  const authenticated = data.authenticated === true && data.token_valid !== false;
  const explicitUnauth = data.authenticated === false || data.token_valid === false;
  const structuredErrText = typeof data.error === "string" && data.error.trim() ? data.error.trim() : res.error || "";
  const isTransientStructuredErr =
    res.timedOut || (Boolean(structuredErrText) && DWS_TRANSIENT_NETWORK_RE.test(structuredErrText));
  return {
    available: true,
    authenticated,
    userName: typeof data.user_name === "string" ? data.user_name : null,
    corpName: typeof data.corp_name === "string" ? data.corp_name : null,
    error: authenticated ? null : (structuredErrText ? redactL5PerceptionText(structuredErrText, 120) : "钉钉未登录或令牌已过期"),
    authExpired: !authenticated && explicitUnauth && !isTransientStructuredErr,
  };
}

function formatBeijingDateTime(epochOrIso: unknown): { date: string | null; time: string | null; ms: number | null } {
  let ms: number | null = null;
  if (typeof epochOrIso === "number" && Number.isFinite(epochOrIso) && epochOrIso > 1e11) {
    ms = epochOrIso;
  } else if (typeof epochOrIso === "string" && epochOrIso.trim()) {
    const parsed = Date.parse(epochOrIso);
    if (Number.isFinite(parsed)) ms = parsed;
  }
  if (ms === null) return { date: null, time: null, ms: null };
  const bj = new Date(ms + 8 * 3_600_000);
  return {
    date: bj.toISOString().slice(0, 10),
    time: bj.toISOString().slice(11, 16),
    ms,
  };
}

function inferFormat(title: string, ext = ""): "latex_pdf" | "word_docx" | "xlsx" | "pptx" {
  const lowExt = ext.toLowerCase();
  if (lowExt === ".xlsx" || lowExt === ".xls" || lowExt === ".csv" || /(?:统计表|汇总表|成绩表|台账|名单)/u.test(title)) return "xlsx";
  if (lowExt === ".pptx" || /(?:课件|ppt)/iu.test(title)) return "pptx";
  if (/(?:学案|导学案|作业|练习|试卷|小测|限时训练|错题|重练)/u.test(title) && !/(?:word|docx)/iu.test(title)) {
    return "latex_pdf";
  }
  return "word_docx";
}

function inferActionKind(title: string): "submit_file" | "class_prep" | "exam_review" | "followup" {
  if (/(?:错题|重练|讲评|质量分析)/u.test(title)) return "exam_review";
  if (/(?:学案|导学案|教案|作业|练习|课件|公开课)/u.test(title)) return "class_prep";
  return "submit_file";
}

export async function collectDingTalkSignals(lookbackHours = 72): Promise<{
  auth: DingTalkAuthSnapshot;
  signals: L5CollectedSignal[];
  scanned: { todos: number; events: number; recentDocs: number };
}> {
  const auth = await probeDingTalkAuth();
  if (!auth.authenticated) {
    // Emit a weekly-deduplicated auth-expired signal ONLY when CLI definitively reports auth/token expiry
    const authSignals: L5CollectedSignal[] = [];
    if (auth.available && auth.authExpired === true) {
      const bjNow = new Date(Date.now() + 8 * 3_600_000);
      const startOfYear = new Date(Date.UTC(bjNow.getUTCFullYear(), 0, 1));
      const weekNum = Math.ceil(((bjNow.getTime() - startOfYear.getTime()) / 86_400_000 + startOfYear.getUTCDay() + 1) / 7);
      const weekKey = `${bjNow.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
      authSignals.push({
        source_kind: "dingtalk",
        source_ref: `dws-auth-expired:${weekKey}`,
        title: "钉钉感知登录已失效，需重新授权",
        summary: `钉钉 CLI 认证已失效（${auth.error || "令牌过期"}），请重新登录后恢复待办/日程/文档主动感知`,
        due_date: null,
        due_time: null,
        priority: 82,
        action_kind: "followup",
        deliverable_format: "word_docx",
        raw_context: { kind: "dingtalk_auth_expired", reason: auth.error || "token_expired", week: weekKey },
      });
    }
    return { auth, signals: authSignals, scanned: { todos: 0, events: 0, recentDocs: 0 } };
  }

  const nowMs = Date.now();
  const bjNow = new Date(nowMs + 8 * 3_600_000);
  const startIso = `${bjNow.toISOString().slice(0, 10)}T00:00:00+08:00`;
  const endIso = `${new Date(nowMs + (8 + 72) * 3_600_000).toISOString().slice(0, 10)}T23:59:59+08:00`;

  const [myTasksRes, overdueRes, calRes, driveRes] = await Promise.all([
    runDwsJson(["todo", "+get-my-tasks"], 8_500),
    runDwsJson(["todo", "+overdue"], 8_500),
    runDwsJson(["calendar", "event", "list", "--start", startIso, "--end", endIso], 8_500),
    runDwsJson(["drive", "recent"], 8_500),
  ]);
  const extractTodoCards = (res: Record<string, unknown> | null): Array<Record<string, unknown>> => {
    if (!res) return [];
    const nested = (res.result as Record<string, unknown> | undefined)?.todoCards;
    if (Array.isArray(nested)) return nested as Array<Record<string, unknown>>;
    if (Array.isArray(res.todoCards)) return res.todoCards as Array<Record<string, unknown>>;
    if (Array.isArray(res.tasks)) return res.tasks as Array<Record<string, unknown>>;
    if (Array.isArray(res.items)) return res.items as Array<Record<string, unknown>>;
    return [];
  };
  let mergedTodoCards = [...extractTodoCards(myTasksRes), ...extractTodoCards(overdueRes)];
  if (mergedTodoCards.length === 0 && !myTasksRes && !overdueRes) {
    // Fallback for older dws versions lacking +get-my-tasks
    const legacyTodoRes = await runDwsJson(["todo", "task", "list"], 8_500);
    mergedTodoCards = extractTodoCards(legacyTodoRes);
  }
  const seenTodoIds = new Set<string>();
  const todoCards: Array<Record<string, unknown>> = [];
  for (const card of mergedTodoCards) {
    const cid = String(card.taskId || card.id || card.subject || "").trim();
    if (!cid || seenTodoIds.has(cid)) continue;
    seenTodoIds.add(cid);
    todoCards.push(card);
  }

  const todoSignals: L5CollectedSignal[] = [];
  const calSignals: L5CollectedSignal[] = [];
  const driveSignals: L5CollectedSignal[] = [];
  const cutoffMs = nowMs - lookbackHours * 3_600_000;
  const bjToday = bjNow.toISOString().slice(0, 10);

  // 1. DingTalk Pending & Overdue Todos (strictly incomplete & non-noise!)
  for (const card of todoCards) {
    const stage = Number(card.finalStatusStage ?? 0);
    if (stage === 2 || card.isDone === true || card.done === true) continue;
    const subject = String(card.subject || "").trim();
    if (!subject || subject.length < 3 || NOISE_RE.test(subject)) continue;
    const rawDesc = String(card.description || card.detail || card.content || "").trim();
    const cleanDesc = rawDesc ? redactL5PerceptionText(rawDesc, 120) : "";
    const due = formatBeijingDateTime(card.dueTime);
    const createdRef = formatBeijingDateTime(card.createdTime || card.createTime || card.created_at).date || bjToday;
    const dueDate =
      due.date ??
      extractL5DueDate(`${subject} ${cleanDesc}`, { resolveRelative: true, referenceYmd: createdRef }) ??
      null;
    const id = String(card.taskId || card.id || createHash("sha1").update(subject).digest("hex").slice(0, 10));
    todoSignals.push({
      source_kind: "dingtalk",
      source_ref: `dws-todo:${id}`,
      title: subject.slice(0, 96),
      summary: `钉钉待办${dueDate ? ` · 截止 ${dueDate}${due.time ? ` ${due.time}` : ""}` : ""}${cleanDesc ? ` · ${cleanDesc}` : ""}`.slice(0, 280),
      due_date: dueDate,
      due_time: due.time,
      priority: dueDate === bjToday ? 95 : 84,
      action_kind: inferActionKind(subject),
      deliverable_format: inferFormat(subject),
      raw_context: { kind: "dingtalk_todo", task_id: id, priority: card.priority },
    });
  }

  // 2. DingTalk Calendar Events (next 3 days, actionable school meetings / open classes / deadlines)
  const calEvents = Array.isArray((calRes?.result as Record<string, unknown> | undefined)?.events)
    ? ((calRes!.result as Record<string, unknown>).events as Array<Record<string, unknown>>)
    : [];
  for (const ev of calEvents) {
    const title = String(ev.summary || ev.title || "").trim();
    if (!title || title.length < 3 || NOISE_RE.test(title)) continue;
    const startObj = ev.start as Record<string, unknown> | undefined;
    const dt = formatBeijingDateTime(startObj?.dateTime || startObj?.date || ev.startTime);
    const id = String(ev.id || ev.eventId || createHash("sha1").update(`${title}:${dt.date}`).digest("hex").slice(0, 10));
    const desc = typeof ev.description === "string" && ev.description.trim()
      ? redactL5PerceptionText(ev.description, 100)
      : "";
    calSignals.push({
      source_kind: "dingtalk",
      source_ref: `dws-cal:${id}`,
      title: title.slice(0, 96),
      summary: `钉钉日程${dt.date ? ` ${dt.date}${dt.time ? ` ${dt.time}` : ""}` : ""}${ev.location ? ` · ${String((ev.location as Record<string, unknown>)?.displayName || ev.location).slice(0, 24)}` : ""}${desc ? ` · ${desc}` : ""}`.slice(0, 280),
      due_date: dt.date,
      due_time: dt.time,
      priority: dt.date === bjToday ? 88 : 76,
      action_kind: inferActionKind(title),
      deliverable_format: inferFormat(title),
      raw_context: { kind: "dingtalk_calendar", event_id: id },
    });
  }

  // 3. DingTalk Recent Drive Docs (modified/accessed within lookbackHours & actionable title)
  const recentDocs = Array.isArray(driveRes?.recentItems)
    ? (driveRes!.recentItems as Array<Record<string, unknown>>)
    : [];
  for (const item of recentDocs.slice(0, 15)) {
    const name = String(item.name || "").trim();
    const ext = String(item.extension || "").trim();
    const upd = formatBeijingDateTime(item.updateTime || item.accessTime);
    if (!name || NOISE_RE.test(name) || !ACTIONABLE_DOC_RE.test(name)) continue;
    if (upd.ms !== null && upd.ms < cutoffMs) continue;
    const nodeId = String(item.nodeId || createHash("sha1").update(name).digest("hex").slice(0, 10));
    const extractedDue = extractL5DueDate(name, { resolveRelative: true, referenceYmd: upd.date || bjToday }) ?? null;
    driveSignals.push({
      source_kind: "dingtalk",
      source_ref: `dws-doc:${nodeId}`,
      title: `${name}${ext && !name.endsWith(`.${ext}`) ? `.${ext}` : ""}`.slice(0, 96),
      // Keep update date strictly in raw_context metadata (never in summary) so cloud ingestL5Signals
      // never re-parses an undated template's modification date as an overdue due_date!
      summary: "钉钉近期文档，可自动协同补全或基于此模板出稿",
      due_date: extractedDue,
      due_time: null,
      priority: 76,
      action_kind: inferActionKind(name),
      deliverable_format: inferFormat(name, ext ? `.${ext}` : ""),
      raw_context: { kind: "dingtalk_drive", node_id: nodeId, doc_url: item.docUrl || null, extension: ext, updated_at: upd.date || null },
    });
  }

  // Reserve per-source quotas (todos 6, calendar 5, drive 4) then backfill leftovers up to 15
  // so a busy Todo list can never starve upcoming Calendar meetings or Drive docs.
  const MAX_DINGTALK_SIGNALS = 15;
  todoSignals.sort((a, b) => b.priority - a.priority);
  calSignals.sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  const reservedTodos = todoSignals.slice(0, 6);
  const reservedCal = calSignals.slice(0, 5);
  const reservedDrive = driveSignals.slice(0, 4);
  const leftover = [
    ...todoSignals.slice(6),
    ...calSignals.slice(5),
    ...driveSignals.slice(4),
  ];
  const signals = [...reservedTodos, ...reservedCal, ...reservedDrive, ...leftover].slice(0, MAX_DINGTALK_SIGNALS);

  return {
    auth,
    signals,
    scanned: { todos: todoCards.length, events: calEvents.length, recentDocs: recentDocs.length },
  };
}

const MAX_OFFICE_PREVIEW_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_PREVIEW_FILE_BYTES = 256 * 1024;
const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 512 * 1024;

function readBoundedFileNoFollow(filePath: string, maxBytes: number): Buffer | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    const buf = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < st.size) {
      const n = fs.readSync(fd, buf, offset, st.size - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    return offset > 0 ? buf.subarray(0, offset) : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_m, n) => {
      const code = Number(n);
      return Number.isInteger(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    });
}

function extractZipEntryUtf8Sync(
  buf: Buffer,
  targetEntryName: string,
  maxUncompressedBytes = MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES
): string | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from tail
  const searchStart = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= searchStart; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;
  const cdEntryCount = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > buf.length || cdEntryCount === 0 || cdEntryCount > 4096) return null;

  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let idx = 0; idx < cdEntryCount && cursor + 46 <= cdEnd; idx += 1) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    if (cursor + 46 + nameLen > cdEnd) break;
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (name !== targetEntryName) continue;
    if (uncompressedSize > maxUncompressedBytes || compressedSize > buf.length) return null;
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
    const lfNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lfExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) return null;
    const slice = buf.subarray(dataStart, dataEnd);
    if (method === 0) {
      return slice.toString("utf8");
    }
    if (method === 8) {
      try {
        const inflated = inflateRawSync(slice, { maxOutputLength: maxUncompressedBytes });
        return inflated.toString("utf8");
      } catch {
        return null;
      }
    }
    return null;
  }
  return null;
}

const SAFE_TABLE_HEADER_CELL_RE =
  /^(?:序号|编号|学号|考号|准考证号|姓名|学生姓名|学生|性别|班级|年级|学科|科目|语文|数学|英语|物理|化学|生物|历史|地理|道法|政治|道德与法治|科学|体育|音乐|美术|信息|总分|总成绩|均分|平均分|平均|及格率|优秀率|及格|优秀|排名|名次|班排|校排|年级排名|班级排名|学科排名|等级|等第|成绩|分数|得分|得分率|正确率|错误率|题号|知识点|考点|日期|时间|提交日期|截止日期|备注|说明|项目|标题|任务|名称|状态|组别|小组|岗位|职务|考勤|考勤状态|是否缺考|缺考人数|阶段|进度|家长|联系方式|电话|作业|单元|模块|课程|节次|教师|任课教师|班主任|座位|座次|第\d+题|小题\d+|[TQtq]\d+|(?:语文|数学|英语|物理|化学|生物|历史|地理|道法|政治|科学)(?:成绩|分数|得分|排名|名次|等级)?|id|no\.?|name|student|class|grade|subject|score|total|rank|avg|average|rate|status|date|time|note|notes|remark|remarks|topic|chapter|group|role)$/iu;

function looksLikeSafeHeaderRow(cells: readonly string[]): boolean {
  if (cells.length < 2 || cells.length > 30) return false;
  for (const cell of cells) {
    const clean = cell.trim();
    if (!clean || clean.length > 20) return false;
    // Every single cell must match the strict column-header allowlist so headerless
    // student rows like "测试生甲,数学,缺考" can never pass as a table header.
    if (!SAFE_TABLE_HEADER_CELL_RE.test(clean)) return false;
  }
  return true;
}

function parseSharedStringsTable(ssXml: string | null): string[] {
  if (!ssXml) return [];
  const table: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gu;
  let sim: RegExpExecArray | null;
  while ((sim = siRe.exec(ssXml)) !== null && table.length < 4096) {
    const parts: string[] = [];
    const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(sim[1])) !== null) {
      parts.push(decodeXmlEntities(tm[1]));
    }
    table.push(parts.join("").replace(/\s+/gu, " ").trim());
  }
  return table;
}

function extractXlsxFirstRowCells(sheetXml: string | null, sharedStrings: readonly string[]): string[] {
  if (!sheetXml) return [];
  // Strictly extract ONLY row r="1" (never row 2+ student records or remarks!)
  const row1Match =
    sheetXml.match(/<row\b[^>]*\br="1"[^>]*>([\s\S]*?)<\/row>/u) ??
    sheetXml.match(/<sheetData[^>]*>\s*<row\b[^>]*>([\s\S]*?)<\/row>/u);
  if (!row1Match) return [];
  const rowXml = row1Match[1];
  const cells: string[] = [];
  const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/gu;
  let cm: RegExpExecArray | null;
  while ((cm = cellRe.exec(rowXml)) !== null && cells.length < 12) {
    const attrs = cm[1] || "";
    const inner = cm[2] || "";
    const refMatch = attrs.match(/\br="[A-Z]+(\d+)"/u);
    if (refMatch && refMatch[1] !== "1") continue;
    const typeMatch = attrs.match(/\bt="([^"]+)"/u);
    const cellType = typeMatch ? typeMatch[1] : "";
    let val = "";
    if (cellType === "s") {
      const vMatch = inner.match(/<v>(\d+)<\/v>/u);
      if (vMatch) {
        const idx = Number(vMatch[1]);
        if (Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length) {
          val = sharedStrings[idx];
        }
      }
    } else if (cellType === "inlineStr" || cellType === "str") {
      const tParts: string[] = [];
      const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(inner)) !== null) {
        tParts.push(decodeXmlEntities(tm[1]));
      }
      val = tParts.join("").replace(/\s+/gu, " ").trim();
    } else {
      const vMatch = inner.match(/<v>([^<]+)<\/v>/u);
      if (vMatch) val = decodeXmlEntities(vMatch[1]).trim();
    }
    if (val) cells.push(val);
  }
  return cells;
}

function sniffLocalTextPreview(filePath: string, ext: string): { localPreview: string; cloudTableMeta: string } {
  try {
    if (ext === ".txt" || ext === ".md") {
      const buf = readBoundedFileNoFollow(filePath, MAX_TEXT_PREVIEW_FILE_BYTES);
      if (!buf) return { localPreview: "", cloudTableMeta: "" };
      return {
        localPreview: redactL5PerceptionText(buf.subarray(0, 32_768).toString("utf8").replace(/\s+/gu, " "), 320),
        cloudTableMeta: "",
      };
    }
    if (ext === ".csv") {
      // Strictly emit column headers ONLY when Row 1 passes safe header validation; never emit student rows!
      const buf = readBoundedFileNoFollow(filePath, MAX_TEXT_PREVIEW_FILE_BYTES);
      if (!buf) return { localPreview: "", cloudTableMeta: "" };
      const text = buf.toString("utf8").replace(/^\uFEFF/u, "");
      const lines = text.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return { localPreview: "", cloudTableMeta: "" };
      const firstRowCells = lines[0]
        .split(/[,，\t;]/u)
        .map((cell) => cell.replace(/^"|"$/gu, "").trim())
        .filter((cell) => cell.length > 0);
      if (looksLikeSafeHeaderRow(firstRowCells)) {
        const dataRows = Math.max(0, lines.length - 1);
        const safe = redactL5PerceptionText(`表头：${firstRowCells.slice(0, 8).join("、")}；共 ${dataRows} 行数据`, 240);
        return { localPreview: safe, cloudTableMeta: safe };
      }
      const countOnly = `表格文件共 ${lines.length} 行数据`;
      return { localPreview: countOnly, cloudTableMeta: countOnly };
    }
    if (ext === ".docx") {
      const buf = readBoundedFileNoFollow(filePath, MAX_OFFICE_PREVIEW_FILE_BYTES);
      if (!buf) return { localPreview: "", cloudTableMeta: "" };
      const xml = extractZipEntryUtf8Sync(buf, "word/document.xml");
      if (!xml) return { localPreview: "", cloudTableMeta: "" };
      const extractRuns = (fragment: string): string => {
        const parts: string[] = [];
        const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/gu;
        let tm: RegExpExecArray | null;
        while ((tm = tokenRe.exec(fragment)) !== null) {
          if (tm[1] !== undefined) parts.push(decodeXmlEntities(tm[1]));
          else if (tm[0].startsWith("<w:tab")) parts.push(" ");
          else parts.push("\n");
        }
        // Preserve intra-paragraph continuity (e.g. split <w:t>12</w:t><w:t>月20日前</w:t>) without inserting fake spaces
        return parts.join("").replace(/[ \t]+/gu, " ").trim();
      };
      const paragraphs: string[] = [];
      let total = 0;
      const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gu;
      let pm: RegExpExecArray | null;
      while ((pm = paraRe.exec(xml)) !== null && total < 450) {
        const line = extractRuns(pm[1]);
        if (!line) continue;
        paragraphs.push(line);
        total += line.length;
      }
      if (paragraphs.length === 0) {
        const fallback = extractRuns(xml);
        if (!fallback) return { localPreview: "", cloudTableMeta: "" };
        return { localPreview: redactL5PerceptionText(fallback.replace(/\s+/gu, " "), 320), cloudTableMeta: "" };
      }
      return { localPreview: redactL5PerceptionText(paragraphs.join(" ").replace(/\s+/gu, " "), 320), cloudTableMeta: "" };
    }
    if (ext === ".xlsx") {
      // Cloud-safe metadata emits ONLY sheet count + validated allowlist Row-1 headers (NEVER raw sheetNames,
      // which teachers sometimes name after individual students!). Local preview keeps sheetNames strictly loopback-only.
      const buf = readBoundedFileNoFollow(filePath, MAX_OFFICE_PREVIEW_FILE_BYTES);
      if (!buf) return { localPreview: "", cloudTableMeta: "" };
      const wbXml = extractZipEntryUtf8Sync(buf, "xl/workbook.xml", 128 * 1024);
      const sheetNames: string[] = [];
      if (wbXml) {
        const sheetRe = /<sheet\b[^>]*\bname="([^"]{1,40})"/gu;
        let sm: RegExpExecArray | null;
        while ((sm = sheetRe.exec(wbXml)) !== null && sheetNames.length < 5) {
          sheetNames.push(decodeXmlEntities(sm[1]).trim());
        }
      }
      const sheet1Xml = extractZipEntryUtf8Sync(buf, "xl/worksheets/sheet1.xml", 256 * 1024);
      const ssXml = extractZipEntryUtf8Sync(buf, "xl/sharedStrings.xml", 256 * 1024);
      const row1Cells = extractXlsxFirstRowCells(sheet1Xml, parseSharedStringsTable(ssXml));
      const safeHeaders = looksLikeSafeHeaderRow(row1Cells) ? row1Cells.slice(0, 8) : [];
      const localParts = [
        sheetNames.length > 0 ? `工作表：${sheetNames.join("、")}` : "",
        safeHeaders.length > 0 ? `栏目：${safeHeaders.join("、")}` : "",
      ].filter(Boolean);
      const cloudParts = [
        sheetNames.length > 0 ? `工作表 ${sheetNames.length} 个` : "",
        safeHeaders.length > 0 ? `栏目：${safeHeaders.join("、")}` : "",
      ].filter(Boolean);
      return {
        localPreview: localParts.length > 0 ? redactL5PerceptionText(localParts.join("；"), 240) : "",
        cloudTableMeta: cloudParts.length > 0 ? redactL5PerceptionText(cloudParts.join("；"), 200) : "",
      };
    }
  } catch {
    // ignore
  }
  return { localPreview: "", cloudTableMeta: "" };
}

export function collectDesktopFolderSignals(
  config: Pick<L5BridgeConfig, "watchedFolders" | "outputFolder" | "lookbackHours">
): {
  signals: L5CollectedSignal[];
  scannedFolders: number;
  scannedFiles: number;
} {
  const nowMs = Date.now();
  const cutoffMs = nowMs - config.lookbackHours * 3_600_000;
  const outputAbs = path.resolve(config.outputFolder);

  interface FolderFileCandidate {
    mtimeMs: number;
    size: number;
    full: string;
    abs: string;
    ext: string;
    baseName: string;
    folderLabel: string;
    fingerprint: string;
  }

  const candidates: FolderFileCandidate[] = [];
  // Track the shallowest depth at which each directory was scanned so overlapping roots
  // (e.g. parent + child) never skip depth-1 subdirectories of a child watched root!
  const visitedDirDepth = new Map<string, number>();
  const seenFiles = new Set<string>();
  let scannedFolders = 0;
  let scannedFiles = 0;

  const visit = (dir: string, depth: number) => {
    const abs = path.resolve(dir);
    if (abs === outputAbs || abs.startsWith(`${outputAbs}${path.sep}`)) return;
    let canonicalDir = abs;
    try {
      const dst = fs.lstatSync(abs);
      if (dst.isSymbolicLink() || !dst.isDirectory()) return;
      canonicalDir = fs.realpathSync(abs);
    } catch {
      return;
    }
    const prevDepth = visitedDirDepth.get(canonicalDir);
    if (prevDepth !== undefined && prevDepth <= depth) return;
    visitedDirDepth.set(canonicalDir, depth);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
      if (prevDepth === undefined) scannedFolders += 1;
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("~$") || entry.isSymbolicLink()) continue;
      const full = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        if (depth < 1 && !SKIPPED_DIR_NAMES.has(entry.name)) visit(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        const canonicalFile = `${canonicalDir}${path.sep}${entry.name}`;
        if (seenFiles.has(canonicalFile)) continue;
        seenFiles.add(canonicalFile);
        scannedFiles += 1;
        if (st.mtimeMs < cutoffMs || st.size === 0 || st.size > 40 * 1024 * 1024) continue;
        const baseName = path.basename(entry.name, ext).trim();
        if (!baseName || NOISE_RE.test(baseName)) continue;
        if (!ACTIONABLE_DOC_RE.test(baseName) && !/待交|作业|学案|试卷|教案|计划|分析|工作文档/u.test(abs)) continue;
        const folderLabel = path.basename(abs);
        // Stable per canonical file path so editing a document replaces its prior deadline/content
        // in Core instead of creating duplicate events with stale dates!
        const fingerprint = createHash("sha1")
          .update(canonicalFile)
          .digest("hex")
          .slice(0, 14);
        candidates.push({
          mtimeMs: st.mtimeMs,
          size: st.size,
          full,
          abs,
          ext,
          baseName,
          folderLabel,
          fingerprint,
        });
      } catch {
        // ignore unreadable file
      }
    }
  };

  for (const folder of config.watchedFolders) {
    if (folder) visit(folder, 0);
  }

  // Sort by mtime FIRST and only read/decompress previews for the top 12 winners!
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const topCandidates = candidates.slice(0, 12);
  const signals: L5CollectedSignal[] = topCandidates.map((cand) => {
    const { localPreview, cloudTableMeta } = sniffLocalTextPreview(cand.full, cand.ext);
    const isTableFile = cand.ext === ".csv" || cand.ext === ".xlsx";
    const fileMtimeBjDate = new Date(cand.mtimeMs + 8 * 3_600_000).toISOString().slice(0, 10);
    const extractedDue =
      extractL5DueDate(`${cand.baseName} ${localPreview}`, { resolveRelative: true, referenceYmd: fileMtimeBjDate }) ?? null;
    // Never place raw DOCX/TXT/MD body text or raw XLSX sheet names into cloud-visible `summary` or `table_meta`;
    // keep body & sheet-name previews strictly in local-only `raw_context.local_preview` (stripped by `toCloudL5Signal`).
    const safeCloudSummary = isTableFile
      ? `桌面文件夹「${cand.folderLabel}」新增/更新表格${cloudTableMeta ? `：${cloudTableMeta.slice(0, 180)}` : ""}`
      : `桌面文件夹「${cand.folderLabel}」新增/更新文档（${cand.ext.slice(1).toUpperCase()}）`;
    return {
      source_kind: "desktop_folder",
      source_ref: `folder:${cand.fingerprint}`,
      title: `${cand.baseName}${cand.ext}`.slice(0, 96),
      summary: safeCloudSummary,
      due_date: extractedDue,
      due_time: null,
      priority: /待交|截稿|上交/u.test(`${cand.abs} ${cand.baseName}`) ? 90 : 75,
      action_kind: inferActionKind(cand.baseName),
      deliverable_format: inferFormat(cand.baseName, cand.ext),
      raw_context: {
        kind: "desktop_folder_file",
        local_path: cand.full,
        folder_name: cand.folderLabel,
        size_bytes: cand.size,
        mtime_sec: Math.floor(cand.mtimeMs / 1000),
        ...(isTableFile && cloudTableMeta ? { table_meta: cloudTableMeta } : {}),
        ...(localPreview ? { local_preview: localPreview } : {}),
      },
    };
  });

  return {
    signals,
    scannedFolders,
    scannedFiles,
  };
}

export interface WatchedFolderObserverHandle {
  watchedCount: number;
  close: () => void;
}

/**
 * Lightweight, self-healing debounced observer over teacher watched folders.
 * Combines native `fs.watch` with a low-cost `unref()`'d directory-signature fallback poll
 * so macOS FSEvents / iCloud Drive / sandboxed mounts never silently drop file additions or edits.
 * Ignores hidden, temp, noise, and output-folder files so EduPi's own deliverables never cause loops.
 */
export function startWatchedFolderObserver(options: {
  folders: ReadonlyArray<string>;
  outputFolder?: string;
  debounceMs?: number;
  pollIntervalMs?: number;
  onRelevantChange: (changedInfo: { folder: string; fileName: string }) => void;
}): WatchedFolderObserverHandle {
  const debounceMs = Math.max(100, Math.min(30_000, options.debounceMs ?? 2_500));
  const pollIntervalMs = Math.max(100, Math.min(300_000, options.pollIntervalMs ?? 15_000));
  const outputAbs = options.outputFolder ? path.resolve(options.outputFolder) : null;
  const watcherMap = new Map<string, fs.FSWatcher>();
  const watchedDirs: string[] = [];
  const rootDirs: string[] = [];
  const seenDirs = new Set<string>();
  const knownSignatures = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastChange: { folder: string; fileName: string } | null = null;
  let closed = false;

  const isRelevantFileName = (dir: string, rawFilename: string): string | null => {
    const base = path.basename(rawFilename).normalize("NFC");
    if (!base || base.startsWith(".") || base.startsWith("~$")) return null;
    const full = path.join(dir, base);
    if (outputAbs && (full === outputAbs || full.startsWith(`${outputAbs}${path.sep}`))) return null;
    const ext = path.extname(base).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) return null;
    const stem = path.basename(base, ext).trim();
    if (!stem || NOISE_RE.test(stem)) return null;
    return base;
  };

  const scheduleNotify = (folder: string, fileName: string) => {
    if (closed) return;
    lastChange = { folder, fileName };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (closed || !lastChange) return;
      const payload = lastChange;
      lastChange = null;
      try {
        options.onRelevantChange(payload);
      } catch {
        // never propagate watcher callback errors
      }
    }, debounceMs);
    timer.unref?.();
  };

  const scanDirSignatures = (dir: string, emitChanges: boolean) => {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || entry.isSymbolicLink()) continue;
        const base = isRelevantFileName(dir, entry.name);
        if (!base) continue;
        const full = path.join(dir, entry.name);
        try {
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink() || !st.isFile()) continue;
          const sig = `${Math.floor(st.mtimeMs)}:${st.size}`;
          const prev = knownSignatures.get(full);
          if (prev !== sig) {
            knownSignatures.set(full, sig);
            if (emitChanges) {
              scheduleNotify(dir, base);
            }
          }
        } catch {
          // ignore transient file race
        }
      }
    } catch {
      // ignore unavailable directory
    }
  };

  let syncDepth1Subdirs: (notifyNewFiles: boolean) => void = () => {};

  const registerDir = (dirAbs: string, isRoot: boolean, notifyExistingAsNew = false): string | null => {
    try {
      const abs = path.resolve(dirAbs);
      if (outputAbs && (abs === outputAbs || abs.startsWith(`${outputAbs}${path.sep}`))) return null;
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
      const real = fs.realpathSync(abs);
      if (seenDirs.has(real)) return real;
      seenDirs.add(real);
      watchedDirs.push(real);
      if (isRoot && !rootDirs.includes(real)) rootDirs.push(real);
      scanDirSignatures(real, notifyExistingAsNew);
      try {
        const watcher = fs.watch(real, { persistent: false }, (_eventType, rawFilename) => {
          if (closed) return;
          if (isRoot) {
            // Re-sync depth-1 subdirs when a root folder changes so newly created subdirs are watched live
            syncDepth1Subdirs(true);
          }
          if (typeof rawFilename !== "string" || !rawFilename) {
            scanDirSignatures(real, true);
            return;
          }
          const base = isRelevantFileName(real, rawFilename);
          if (!base) return;
          // Refresh signature cache so the fallback poll does not double-notify this same write
          try {
            const full = path.join(real, rawFilename);
            const fst = fs.lstatSync(full);
            if (!fst.isSymbolicLink() && fst.isFile()) {
              knownSignatures.set(full, `${Math.floor(fst.mtimeMs)}:${fst.size}`);
            }
          } catch {
            // ignore
          }
          scheduleNotify(real, base);
        });
        watcher.on("error", () => {
          // non-fatal watcher error; fallback poll still active
        });
        watcherMap.set(real, watcher);
      } catch {
        // non-fatal EMFILE / unsupported fs.watch; fallback poll still covers `real`
      }
      return real;
    } catch {
      return null;
    }
  };

  const MAX_WATCHED_DIRS = 24;
  const MAX_POLLED_DIRS = 128;
  const configuredRoots = options.folders
    .slice(0, 10)
    .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
    .map((d) => path.resolve(d));
  const polledOverflowDirs = new Set<string>();

  const enumerateAllScopeDirs = (): string[] => {
    const scope: string[] = [];
    const seen = new Set<string>();
    const pushIfValid = (dirAbs: string) => {
      if (scope.length >= MAX_POLLED_DIRS) return;
      if (outputAbs && (dirAbs === outputAbs || dirAbs.startsWith(`${outputAbs}${path.sep}`))) return;
      try {
        const st = fs.lstatSync(dirAbs);
        if (st.isSymbolicLink() || !st.isDirectory()) return;
        const real = fs.realpathSync(dirAbs);
        if (seen.has(real)) return;
        seen.add(real);
        scope.push(real);
      } catch {
        // ignore missing/unmounted directory
      }
    };
    for (const rootAbs of configuredRoots) pushIfValid(rootAbs);
    const activeRoots = [...scope];
    for (const rootReal of activeRoots) {
      if (scope.length >= MAX_POLLED_DIRS) break;
      try {
        const entries = fs.readdirSync(rootReal, { withFileTypes: true });
        for (const entry of entries) {
          if (scope.length >= MAX_POLLED_DIRS) break;
          if (
            !entry.isDirectory() ||
            entry.isSymbolicLink() ||
            entry.name.startsWith(".") ||
            entry.name.startsWith("~$") ||
            SKIPPED_DIR_NAMES.has(entry.name)
          ) {
            continue;
          }
          pushIfValid(path.join(rootReal, entry.name));
        }
      } catch {
        // ignore unreadable directory
      }
    }
    return scope;
  };

  syncDepth1Subdirs = (notifyNewFiles: boolean) => {
    // Re-check configured roots that were unavailable/unmounted at startup
    for (const rootAbs of configuredRoots) {
      registerDir(rootAbs, true, notifyNewFiles);
    }
    // First prune deleted subdirectories to reclaim native watch slots
    for (let i = watchedDirs.length - 1; i >= 0; i -= 1) {
      const dir = watchedDirs[i];
      if (rootDirs.includes(dir)) continue;
      let alive = false;
      try {
        const st = fs.lstatSync(dir);
        alive = !st.isSymbolicLink() && st.isDirectory();
      } catch {
        alive = false;
      }
      if (!alive) {
        watchedDirs.splice(i, 1);
        seenDirs.delete(dir);
        const w = watcherMap.get(dir);
        if (w) {
          try {
            w.close();
          } catch {
            // ignore
          }
          watcherMap.delete(dir);
        }
      }
    }
    // Round-robin allocate remaining native watch slots across all roots' depth-1 subdirs
    const perRootQueues: string[][] = [];
    for (const rootReal of rootDirs) {
      const subQueue: string[] = [];
      try {
        const entries = fs.readdirSync(rootReal, { withFileTypes: true });
        for (const entry of entries) {
          if (
            !entry.isDirectory() ||
            entry.isSymbolicLink() ||
            entry.name.startsWith(".") ||
            entry.name.startsWith("~$") ||
            SKIPPED_DIR_NAMES.has(entry.name)
          ) {
            continue;
          }
          subQueue.push(path.join(rootReal, entry.name));
        }
      } catch {
        // ignore unreadable directory
      }
      if (subQueue.length > 0) perRootQueues.push(subQueue);
    }
    let progressed = true;
    while (progressed && watchedDirs.length < Math.max(MAX_WATCHED_DIRS, rootDirs.length)) {
      progressed = false;
      for (const queue of perRootQueues) {
        if (watchedDirs.length >= Math.max(MAX_WATCHED_DIRS, rootDirs.length)) break;
        const nextSub = queue.shift();
        if (!nextSub) continue;
        progressed = true;
        registerDir(nextSub, false, notifyNewFiles);
      }
    }
  };

  // Pass 1: Reserve native watch slots for ALL configured root folders first so no root is ever starved
  for (const rootAbs of configuredRoots) {
    registerDir(rootAbs, true, false);
  }
  // Pass 2: Distribute remaining native slots across depth-1 subdirectories & seed overflow dir baselines
  syncDepth1Subdirs(false);
  for (const dir of enumerateAllScopeDirs()) {
    if (!seenDirs.has(dir)) {
      polledOverflowDirs.add(dir);
      scanDirSignatures(dir, false);
    }
  }

  if (configuredRoots.length > 0) {
    pollTimer = setInterval(() => {
      if (closed) return;
      syncDepth1Subdirs(true);
      const allScopeDirs = enumerateAllScopeDirs();
      for (const dir of allScopeDirs) {
        const isBrandNewOverflow = !seenDirs.has(dir) && !polledOverflowDirs.has(dir);
        if (isBrandNewOverflow) polledOverflowDirs.add(dir);
        scanDirSignatures(dir, true);
      }
    }, pollIntervalMs);
    pollTimer.unref?.();
  }

  return {
    watchedCount: watchedDirs.length,
    close: () => {
      if (closed) return;
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      for (const w of watcherMap.values()) {
        try {
          w.close();
        } catch {
          // ignore
        }
      }
      watcherMap.clear();
    },
  };
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function formatEpochSecondsOrMs(value: unknown): { date: string | null; time: string | null; ms: number | null } {
  if (typeof value === "number" && Number.isFinite(value)) {
    return formatBeijingDateTime(value > 1e11 ? value : value > 1e9 ? value * 1000 : null);
  }
  if (typeof value === "string" && /^\d{10,13}$/u.test(value.trim())) {
    const num = Number(value.trim());
    return formatBeijingDateTime(num > 1e11 ? num : num * 1000);
  }
  return formatBeijingDateTime(value);
}

const FEISHU_AUTH_FAILURE_RE =
  /(?:9999166[348]|99991677|\b2000[45]\b|tenant_access_token[\s_-]*(?:expired|invalid)|user_access_token[\s_-]*(?:expired|invalid)|refresh[\s_-]*token[\s_-]*(?:expired|invalid|revoked)|token[\s_-]*(?:expired|invalid|revoked)|invalid[\s_-]*(?:token|grant)|unauthenticated|unauthorized|\b401\b|auth[\s_-]*(?:expired|invalid)|session[\s_-]*expired|login\s+required|令牌.*(?:过期|失效|无效)|授权.*(?:过期|失效|无效)|登录已过期|登录已失效|凭证已过期|请重新登录|请重新授权)/iu;

function sanitizeFeishuPerceptionText(value: unknown, maxLen = 280): string {
  const base = redactL5PerceptionText(value, Math.max(maxLen * 2, 600));
  return base
    .replace(/\b(?:t|u)-[A-Za-z0-9_-]{16,}\b/gu, "[REDACTED_TOKEN]")
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/gu, "[已脱敏手机号]")
    .replace(/(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/gu, "[已脱敏证件号]")
    .replace(/<at\b[^>]*>[^<]*<\/at>/giu, " ")
    .replace(/@_user_\d+\s*/gu, "")
    .replace(/[ \t]{2,}/gu, " ")
    .trim()
    .slice(0, maxLen);
}

function resolveLarkBinary(): string | null {
  const explicit = process.env.EDUPI_LARK_BIN?.trim() || "";
  if (explicit) {
    try {
      return fs.existsSync(explicit) ? explicit : null;
    } catch {
      return null;
    }
  }
  const candidates = [
    path.join(os.homedir(), ".local", "bin", "lark-cli"),
    "/usr/local/bin/lark-cli",
    "/opt/homebrew/bin/lark-cli",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      if (fs.existsSync(bin)) return bin;
    } catch {
      // ignore
    }
  }
  return "lark-cli";
}

async function runLarkJsonWithStatus(
  args: string[],
  options: { timeoutMs?: number; appendFormatJson?: boolean } = {}
): Promise<{
  data: Record<string, unknown> | null;
  cliMissing: boolean;
  timedOut: boolean;
  error: string | null;
}> {
  const bin = resolveLarkBinary();
  if (!bin) {
    return { data: null, cliMissing: true, timedOut: false, error: "未检测到飞书 lark-cli" };
  }
  const fullArgs = options.appendFormatJson ? [...args, "--format", "json"] : args;
  try {
    const { stdout } = await execFileAsync(bin, fullArgs, {
      timeout: options.timeoutMs ?? 8_500,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        PATH: `${path.join(os.homedir(), ".local", "bin")}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`,
      },
    });
    const parsed = parseJsonObjectFromStdout(stdout);
    return {
      data: parsed,
      cliMissing: false,
      timedOut: false,
      error: parsed ? null : "lark-cli 返回格式异常",
    };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      killed?: boolean;
      signal?: string;
    };
    if (e?.code === "ENOENT") {
      return { data: null, cliMissing: true, timedOut: false, error: "未检测到飞书 lark-cli" };
    }
    const timedOut = Boolean(e?.killed || e?.code === "ETIMEDOUT" || e?.signal === "SIGTERM");
    const parsedFromErr = parseJsonObjectFromStdout(e?.stdout) ?? parseJsonObjectFromStdout(e?.stderr);
    const rawErr =
      (typeof e?.stderr === "string" && e.stderr.trim()) ||
      (typeof e?.message === "string" ? e.message.replace(/^Command failed:[^\n]*\n?/iu, "").trim() : "") ||
      "飞书 CLI 执行失败";
    const errSnippet = sanitizeFeishuPerceptionText(rawErr, 120);
    return {
      data: parsedFromErr,
      cliMissing: false,
      timedOut,
      error: errSnippet || "飞书 CLI 暂时不可用",
    };
  }
}

async function runLarkJson(
  args: string[],
  options: { timeoutMs?: number; appendFormatJson?: boolean } = {}
): Promise<Record<string, unknown> | null> {
  const res = await runLarkJsonWithStatus(args, options);
  return res.data;
}

export async function probeFeishuAuth(): Promise<FeishuAuthSnapshot> {
  // Note: `lark-cli auth status` natively outputs JSON and rejects `--format json`.
  const res = await runLarkJsonWithStatus(["auth", "status"], { timeoutMs: 6_000, appendFormatJson: false });
  if (res.cliMissing) {
    return {
      available: false,
      authenticated: false,
      botAvailable: false,
      userAvailable: false,
      error: "未检测到飞书 lark-cli",
      authExpired: false,
    };
  }
  const data = res.data;
  if (!data) {
    const definitiveAuthErr =
      !res.timedOut &&
      Boolean(res.error && FEISHU_AUTH_FAILURE_RE.test(res.error) && !DWS_TRANSIENT_NETWORK_RE.test(res.error));
    return {
      available: true,
      authenticated: false,
      botAvailable: false,
      userAvailable: false,
      error: res.error || "飞书状态探测暂时不可用",
      authExpired: definitiveAuthErr,
    };
  }
  const identities = asPlainObject(data.identities);
  const botObj = asPlainObject(identities?.bot);
  const userObj = asPlainObject(identities?.user);
  const botExpired = botObj?.expired === true || botObj?.token_valid === false;
  const userExpired = userObj?.expired === true || userObj?.token_valid === false;
  const botAvailable = botObj?.available === true && !botExpired;
  const userAvailable = userObj?.available === true && !userExpired;
  const authenticated =
    (botAvailable || userAvailable) && data.token_valid !== false && data.authenticated !== false;
  const payloadErrParts = [
    typeof data.error === "string" ? data.error.trim() : "",
    typeof data.msg === "string" ? data.msg.trim() : "",
    typeof data.code === "number" || typeof data.code === "string" ? String(data.code).trim() : "",
    typeof botObj?.error === "string" ? botObj.error.trim() : "",
    typeof userObj?.error === "string" ? userObj.error.trim() : "",
  ].filter(Boolean);
  const structuredErrText =
    payloadErrParts.length > 0 ? payloadErrParts.join(" · ") : res.error || "";
  const isTransientStructuredErr =
    res.timedOut || (Boolean(structuredErrText) && DWS_TRANSIENT_NETWORK_RE.test(structuredErrText));
  const explicitExpired =
    data.token_valid === false ||
    botExpired ||
    userExpired ||
    (Boolean(structuredErrText) && FEISHU_AUTH_FAILURE_RE.test(structuredErrText));
  const authExpired = !authenticated && explicitExpired && !isTransientStructuredErr;
  return {
    available: true,
    authenticated,
    botAvailable,
    userAvailable,
    error: authenticated
      ? null
      : structuredErrText
        ? sanitizeFeishuPerceptionText(structuredErrText, 120)
        : "飞书 lark-cli 未登录（无可用 bot/user 身份）",
    authExpired,
  };
}

function extractFeishuPostText(parsed: Record<string, unknown>): string {
  const pickLocaleBlock = (obj: Record<string, unknown>): Record<string, unknown> | null => {
    if (Array.isArray(obj.content)) return obj;
    for (const key of ["zh_cn", "zh_CN", "en_us", "en_US", "ja_jp"]) {
      const candidate = asPlainObject(obj[key]);
      if (candidate && Array.isArray(candidate.content)) return candidate;
    }
    const nestedPost = asPlainObject(obj.post);
    if (nestedPost) return pickLocaleBlock(nestedPost);
    return null;
  };
  const block = pickLocaleBlock(parsed);
  if (!block) return "";
  const lines: string[] = [];
  if (typeof block.title === "string" && block.title.trim()) {
    lines.push(block.title.trim());
  }
  const paragraphs = Array.isArray(block.content) ? block.content : [];
  for (const rawParagraph of paragraphs.slice(0, 12)) {
    if (!Array.isArray(rawParagraph)) continue;
    const segments: string[] = [];
    for (const rawNode of rawParagraph.slice(0, 30)) {
      const node = asPlainObject(rawNode);
      if (!node) continue;
      const tag = String(node.tag || "").toLowerCase();
      if (tag === "at") continue;
      if (typeof node.text === "string" && node.text.trim()) {
        segments.push(node.text.trim());
      } else if (tag === "a" && typeof node.href === "string" && /^https:\/\/[^\s]{4,200}$/iu.test(node.href.trim())) {
        segments.push(node.href.trim());
      }
    }
    const joined = segments.join(" ").trim();
    if (joined) lines.push(joined);
  }
  return lines.join("；").trim();
}

export function parseFeishuTaskPayload(payload: unknown, maxItems = 10): L5CollectedSignal[] {
  const root = asPlainObject(payload);
  if (!root || root.ok === false) return [];
  const data = asPlainObject(root.data) ?? root;
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data.tasks) ? data.tasks : [];
  const out: L5CollectedSignal[] = [];
  for (const raw of items) {
    const item = asPlainObject(raw);
    if (!item) continue;
    const completed = item.completed_at;
    if (completed !== undefined && completed !== null && completed !== "" && completed !== "0" && completed !== 0) {
      continue;
    }
    const tid = String(item.guid || item.id || item.task_id || "").trim();
    const title = sanitizeFeishuPerceptionText(item.summary || item.title || "", 96);
    if (!tid || title.length < 2 || NOISE_RE.test(title)) continue;
    const cleanDesc = sanitizeFeishuPerceptionText(item.description || item.note || "", 120);
    const dueObj = asPlainObject(item.due);
    const due = formatEpochSecondsOrMs(dueObj?.timestamp ?? item.due_time);
    const dueDate = due.date ?? extractL5DueDate(`${title} ${cleanDesc}`) ?? null;
    const actionKind = inferActionKind(title);
    out.push({
      source_kind: "feishu",
      source_ref: `lark_task:${tid.slice(0, 40)}`,
      title: `飞书待办：${title}`.slice(0, 96),
      summary: `来源：飞书任务${dueDate ? ` · 截止 ${dueDate}${due.time ? ` ${due.time}` : ""}` : ""}${cleanDesc ? ` · ${cleanDesc}` : ""}`.slice(0, 280),
      due_date: dueDate,
      due_time: due.time,
      priority: dueDate ? 82 : 78,
      action_kind: actionKind,
      deliverable_format: inferFormat(title),
      raw_context: { provider: "feishu", kind: "feishu_task", task_id: tid.slice(0, 40) },
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export function parseFeishuCalendarPayload(payload: unknown, maxItems = 8): L5CollectedSignal[] {
  const root = asPlainObject(payload);
  if (!root || root.ok === false) return [];
  const data = asPlainObject(root.data) ?? root;
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data.events) ? data.events : [];
  const out: L5CollectedSignal[] = [];
  for (const raw of items) {
    const item = asPlainObject(raw);
    if (!item) continue;
    const status = String(item.status || "").toLowerCase();
    if (status === "cancelled" || status === "canceled") continue;
    const eid = String(item.event_id || item.id || "").trim();
    const title = sanitizeFeishuPerceptionText(item.summary || item.title || "", 96);
    if (!eid || !title || NOISE_RE.test(title)) continue;
    const stObj = asPlainObject(item.start_time);
    const dt = formatEpochSecondsOrMs(stObj?.timestamp ?? stObj?.date ?? item.start_time);
    const locObj = asPlainObject(item.location);
    const location = sanitizeFeishuPerceptionText(locObj?.name || locObj?.address || (typeof item.location === "string" ? item.location : ""), 32);
    const desc = sanitizeFeishuPerceptionText(item.description || "", 100);
    out.push({
      source_kind: "feishu",
      source_ref: `lark_cal:${eid.slice(0, 40)}`,
      title: `飞书日程：${title}`.slice(0, 96),
      summary: `来源：飞书日历${dt.date ? ` · ${dt.date}${dt.time ? ` ${dt.time}` : ""}` : ""}${location ? ` · ${location}` : ""}${desc ? ` · ${desc}` : ""}`.slice(0, 280),
      due_date: dt.date,
      due_time: dt.time,
      priority: 76,
      action_kind: inferActionKind(title),
      deliverable_format: inferFormat(title),
      raw_context: { provider: "feishu", kind: "feishu_calendar", event_id: eid.slice(0, 40) },
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export function parseFeishuChatMessages(
  chatId: string,
  chatName: string,
  payload: unknown,
  maxItems = 4
): L5CollectedSignal[] {
  const root = asPlainObject(payload);
  if (!root || root.ok === false) return [];
  const data = asPlainObject(root.data) ?? root;
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data.messages) ? data.messages : [];
  const out: L5CollectedSignal[] = [];
  for (const raw of items) {
    const msg = asPlainObject(raw);
    if (!msg || msg.deleted === true) continue;
    const sender = asPlainObject(msg.sender);
    if (sender?.sender_type === "app") continue;
    const mid = String(msg.message_id || msg.id || "").trim();
    if (!mid) continue;
    let bodyText = "";
    const body = asPlainObject(msg.body);
    if (typeof body?.content === "string") {
      const rawContent = body.content.trim();
      try {
        const parsed = JSON.parse(rawContent) as unknown;
        const parsedObj = asPlainObject(parsed);
        if (parsedObj) {
          if (typeof parsedObj.text === "string") {
            bodyText = parsedObj.text.trim();
          } else {
            bodyText = extractFeishuPostText(parsedObj);
          }
        }
      } catch {
        bodyText = rawContent;
      }
    } else if (typeof msg.content === "string") {
      bodyText = msg.content.trim();
    }
    bodyText = sanitizeFeishuPerceptionText(bodyText, 280);
    if (bodyText.length < 4 || NOISE_RE.test(bodyText)) continue;
    const created = formatEpochSecondsOrMs(msg.create_time);
    const extractedDue = extractL5DueDate(bodyText) ?? null;
    const label = sanitizeFeishuPerceptionText(chatName || "飞书群", 24) || "飞书群";
    out.push({
      source_kind: "feishu",
      source_ref: `lark_msg:${mid.slice(0, 40)}`,
      title: `飞书群消息（${label}）：${bodyText.slice(0, 44)}`.slice(0, 96),
      summary: bodyText.slice(0, 280),
      due_date: extractedDue,
      due_time: null,
      priority: ACTIONABLE_DOC_RE.test(bodyText) ? 80 : 74,
      action_kind: inferActionKind(bodyText),
      deliverable_format: inferFormat(bodyText),
      raw_context: {
        provider: "feishu",
        kind: "feishu_im",
        chat_id: chatId.slice(0, 40),
        message_id: mid.slice(0, 40),
        created_date: created.date,
        created_time: created.time,
      },
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export async function collectFeishuSignals(lookbackHours = 72, maxChats = 6): Promise<{
  auth: FeishuAuthSnapshot;
  signals: L5CollectedSignal[];
  scanned: { chats: number; messages: number; tasks: number; events: number };
}> {
  const auth = await probeFeishuAuth();
  if (!auth.authenticated) {
    const authSignals: L5CollectedSignal[] = [];
    if (auth.available && auth.authExpired === true) {
      const bjNow = new Date(Date.now() + 8 * 3_600_000);
      const startOfYear = new Date(Date.UTC(bjNow.getUTCFullYear(), 0, 1));
      const weekNum = Math.ceil(((bjNow.getTime() - startOfYear.getTime()) / 86_400_000 + startOfYear.getUTCDay() + 1) / 7);
      const weekKey = `${bjNow.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
      authSignals.push({
        source_kind: "feishu",
        source_ref: `lark-auth-expired:${weekKey}`,
        title: "飞书只读感知登录已失效，需重新授权",
        summary: `飞书 lark-cli 认证已失效（${auth.error || "令牌过期"}），请重新登录后恢复任务/日程/群消息只读感知`,
        due_date: null,
        due_time: null,
        priority: 82,
        action_kind: "followup",
        deliverable_format: "word_docx",
        raw_context: { provider: "feishu", kind: "feishu_auth_expired", reason: auth.error || "token_expired", week: weekKey },
      });
    }
    return { auth, signals: authSignals, scanned: { chats: 0, messages: 0, tasks: 0, events: 0 } };
  }
  const msgSignals: L5CollectedSignal[] = [];
  let taskSignals: L5CollectedSignal[] = [];
  let calSignals: L5CollectedSignal[] = [];
  const scanned = { chats: 0, messages: 0, tasks: 0, events: 0 };

  if (auth.botAvailable) {
    const chatsRes = await runLarkJson(["im", "+chat-list", "--as", "bot"], {
      timeoutMs: 10_000,
      appendFormatJson: true,
    });
    if (chatsRes && chatsRes.ok !== false) {
      const cdata = asPlainObject(chatsRes.data) ?? chatsRes;
      const chatItems = Array.isArray(cdata.items)
        ? cdata.items
        : Array.isArray(cdata.chats)
          ? cdata.chats
          : [];
      scanned.chats = chatItems.length;
      const cutoffSec = Math.floor((Date.now() - Math.max(12, lookbackHours) * 3_600_000) / 1000);
      for (const rawChat of chatItems.slice(0, maxChats)) {
        const ch = asPlainObject(rawChat);
        const cid = String(ch?.chat_id || "").trim();
        const cname = String(ch?.name || "").trim();
        if (!cid) continue;
        const msgsRes = await runLarkJson(
          [
            "im",
            "+chat-messages-list",
            "--as",
            "bot",
            "--chat-id",
            cid,
            "--start-time",
            String(cutoffSec),
            "--order",
            "desc",
            "--page-size",
            "10",
          ],
          { timeoutMs: 10_000, appendFormatJson: true }
        );
        const parsed = parseFeishuChatMessages(cid, cname, msgsRes, 4);
        scanned.messages += parsed.length;
        msgSignals.push(...parsed);
      }
    }
  }

  if (auth.userAvailable) {
    const [tasksRes, calRes] = await Promise.all([
      runLarkJson(["task", "+get-my-tasks"], { timeoutMs: 10_000, appendFormatJson: true }),
      runLarkJson(["calendar", "+agenda"], { timeoutMs: 10_000, appendFormatJson: true }),
    ]);
    taskSignals = parseFeishuTaskPayload(tasksRes, 10);
    calSignals = parseFeishuCalendarPayload(calRes, 8);
    scanned.tasks = taskSignals.length;
    scanned.events = calSignals.length;
  }

  // Reserve capacity per source (tasks 6, calendar 4, chat messages 5), then backfill up to 15
  // prioritizing actionable tasks and upcoming calendar events so busy chats never starve them.
  const MAX_FEISHU_SIGNALS = 15;
  const reservedTasks = taskSignals.slice(0, 6);
  const reservedCal = calSignals.slice(0, 4);
  const reservedMsgs = msgSignals.slice(0, 5);
  const leftover = [
    ...taskSignals.slice(6),
    ...calSignals.slice(4),
    ...msgSignals.slice(5),
  ];
  const signals = [...reservedTasks, ...reservedCal, ...reservedMsgs, ...leftover].slice(0, MAX_FEISHU_SIGNALS);

  return { auth, signals, scanned };
}

function readJsonNoFollow(filePath: string, maxBytes = 8 * 1024 * 1024): Record<string, unknown> | null {
  let fd: number | null = null;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    fd = fs.openSync(filePath, flags);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    const raw = fs.readFileSync(fd, "utf8");
    return asPlainObject(JSON.parse(raw));
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Read-only offline Zhixue cache collector (zero QR login required).
 * Strictly emits class-level aggregates — never includes individual student names or IDs.
 */
export function collectZhixueCacheSignals(dataRoot?: string, maxItems = 6): {
  signals: L5CollectedSignal[];
  stats: { storeLoaded: boolean; insightsCount: number; snapshotLoaded: boolean };
} {
  const rootStr = (dataRoot || process.env.EDUPI_PROJECT_ROOT || process.env.EDUPI_DATA_ROOT || "").trim();
  const stats = { storeLoaded: false, insightsCount: 0, snapshotLoaded: false };
  if (!rootStr) return { signals: [], stats };
  const root = path.resolve(rootStr);
  const signals: L5CollectedSignal[] = [];

  const store = readJsonNoFollow(path.join(root, ".edupi", "memory", "zhixue_store.json"));
  if (store) {
    stats.storeLoaded = true;
    const builtAt = String(store.built_at || "");
    const asOf = formatBeijingDateTime(builtAt).date;
    const src = asPlainObject(store.source);
    const cls = asPlainObject(store.class);
    const hwr = asPlainObject(store.hw_review);
    const clsName = String(cls?.name || "当前班级").slice(0, 24);
    const month = String(src?.month || "").slice(0, 16);
    const parts: string[] = [`离线缓存（免扫码）· 月份 ${month || "近期"}`];
    if (typeof cls?.avg_score === "number" && Number.isFinite(cls.avg_score)) {
      parts.push(`均分 ${cls.avg_score}`);
    }
    if (typeof cls?.submit_rate === "number" && Number.isFinite(cls.submit_rate)) {
      const rate = cls.submit_rate;
      const pct = rate <= 1 ? `${(rate * 100).toFixed(1)}%` : `${rate.toFixed(1)}%`;
      let delta = "";
      if (typeof cls.submit_rate_prev === "number" && Number.isFinite(cls.submit_rate_prev)) {
        const diff = (rate - cls.submit_rate_prev) * (rate <= 1 && cls.submit_rate_prev <= 1 ? 100 : 1);
        delta = `（较上月 ${diff >= 0 ? "+" : ""}${diff.toFixed(1)}pp）`;
      }
      parts.push(`提交率 ${pct}${delta}`);
    }
    if (typeof cls?.fail_count === "number" && Number.isInteger(cls.fail_count)) {
      parts.push(`不及格 ${cls.fail_count} 人`);
    }
    if (typeof hwr?.gap_count === "number" && Number.isInteger(hwr.gap_count) && hwr.gap_count > 0) {
      parts.push(`共性薄弱题 ${hwr.gap_count} 项`);
    }
    const weakTopics: string[] = [];
    const pushWeakTopic = (raw: unknown) => {
      if (weakTopics.length >= 5) return;
      if (Array.isArray(raw)) {
        for (const sub of raw) pushWeakTopic(sub);
        return;
      }
      let label = "";
      if (typeof raw === "string") {
        label = raw.trim();
      } else {
        const obj = asPlainObject(raw);
        if (obj) {
          if (Array.isArray(obj.knowledge) || Array.isArray(obj.knowledge_points)) {
            pushWeakTopic(obj.knowledge ?? obj.knowledge_points);
            return;
          }
          label = String(obj.topic || obj.knowledge_point || obj.knowledge || obj.concept || obj.tag || obj.name || "").trim();
        }
      }
      if (label && label.length <= 32 && !weakTopics.includes(label)) {
        weakTopics.push(label);
      }
    };
    if (Array.isArray(cls?.weak_topics)) {
      for (const item of cls.weak_topics) pushWeakTopic(item);
    }
    if (Array.isArray(cls?.gap_questions)) {
      for (const item of cls.gap_questions) pushWeakTopic(item);
    }
    if (Array.isArray(hwr?.weak_topics)) {
      for (const item of hwr.weak_topics) pushWeakTopic(item);
    }
    if (Array.isArray(hwr?.gap_questions)) {
      for (const item of hwr.gap_questions) pushWeakTopic(item);
    }
    if (weakTopics.length > 0) {
      parts.push(`薄弱知识点：${weakTopics.join("、")}`);
    }
    const refKey = createHash("sha256").update(`${month}:${builtAt}:${clsName}`).digest("hex").slice(0, 16);
    signals.push({
      source_kind: "zhixue",
      source_ref: `zx_store:${refKey}`,
      title: `智学网学情缓存：${clsName}（${month || "最近同步"}）`.slice(0, 96),
      summary: parts.join(" · ").slice(0, 300),
      due_date: null,
      due_time: null,
      priority: 77,
      action_kind: "exam_review",
      deliverable_format: "latex_pdf",
      raw_context: {
        provider: "zhixue_cache",
        kind: "zhixue_store",
        month,
        built_at: builtAt,
        as_of_date: asOf,
        offline_cache: true,
        ...(weakTopics.length > 0 ? { weak_topics: weakTopics } : {}),
      },
    });
  }

  const ins = readJsonNoFollow(path.join(root, ".edupi", "memory", "zhixue_insights.json"));
  if (ins && Array.isArray(ins.insights)) {
    const count = ins.insights.length;
    stats.insightsCount = count;
    if (count > 0 && signals.length < maxItems) {
      const builtAt = String(ins.built_at || "");
      const asOf = formatBeijingDateTime(builtAt).date;
      const month = String(ins.month || "").slice(0, 16);
      // Extract strictly de-identified aggregate topic/category tags (never student names or free text)
      const topicTags: string[] = [];
      for (const rawItem of ins.insights) {
        if (topicTags.length >= 4) break;
        const obj = asPlainObject(rawItem);
        if (!obj) continue;
        const tag = String(obj.topic || obj.knowledge_point || obj.category || obj.dimension || obj.tag || "").trim();
        if (tag && tag.length <= 24 && !topicTags.includes(tag)) {
          topicTags.push(tag);
        }
      }
      const refKey = createHash("sha256").update(`ins:${month}:${builtAt}:${count}`).digest("hex").slice(0, 16);
      signals.push({
        source_kind: "zhixue",
        source_ref: `zx_insights:${refKey}`,
        title: `智学网缓存洞察：${count} 条学情观察（${month || "最近同步"}）`.slice(0, 96),
        summary: `来源：本地 zhixue_insights.json（免扫码离线聚合，不含明细姓名）· 共 ${count} 条待 L5 巡航结合教情处理${topicTags.length > 0 ? ` · 聚焦主题：${topicTags.join("、")}` : ""}`.slice(0, 300),
        due_date: null,
        due_time: null,
        priority: 75,
        action_kind: "exam_review",
        deliverable_format: "latex_pdf",
        raw_context: {
          provider: "zhixue_cache",
          kind: "zhixue_insights",
          month,
          built_at: builtAt,
          as_of_date: asOf,
          count,
          offline_cache: true,
          ...(topicTags.length > 0 ? { topic_tags: topicTags } : {}),
        },
      });
    }
  }

  const snap = readJsonNoFollow(path.join(root, ".edupi", "zhixue", "sync-snapshot.json"));
  if (snap && signals.length < maxItems) {
    stats.snapshotLoaded = true;
    const snapCfg = asPlainObject(snap.config);
    const syncedAt = String(snap.syncedAt || snap.synced_at || snap.updatedAt || "");
    const asOf = formatBeijingDateTime(syncedAt).date;
    const month = String(snap.month || snapCfg?.month || "").slice(0, 16);
    const className = String(
      snapCfg?.className || snapCfg?.class_name || snap.className || snap.class_name || "当前班级"
    ).slice(0, 24);
    const reportCount = Array.isArray(snap.reports)
      ? snap.reports.length
      : typeof snap.reportCount === "number"
        ? snap.reportCount
        : undefined;
    const studentCount = Array.isArray(snap.students)
      ? snap.students.length
      : typeof snap.studentCount === "number"
        ? snap.studentCount
        : undefined;
    const parts = [`智学网同步快照（离线）：${className}`];
    if (month) parts.push(`月份 ${month}`);
    if (reportCount !== undefined) parts.push(`报告 ${reportCount} 份`);
    if (studentCount !== undefined) parts.push(`学生 ${studentCount} 人`);
    const refKey = createHash("sha256").update(`snap:${month}:${syncedAt}:${className}`).digest("hex").slice(0, 16);
    signals.push({
      source_kind: "zhixue",
      source_ref: `zx_snap:${refKey}`,
      title: `智学网同步快照：${className}（${month || "最近同步"}）`.slice(0, 96),
      summary: parts.join(" · ").slice(0, 300),
      due_date: null,
      due_time: null,
      priority: 74,
      action_kind: "exam_review",
      deliverable_format: "latex_pdf",
      raw_context: {
        provider: "zhixue_cache",
        kind: "zhixue_sync_snapshot",
        month,
        synced_at: syncedAt,
        as_of_date: asOf,
        offline_cache: true,
      },
    });
  }

  return { signals: signals.slice(0, maxItems), stats };
}

/**
 * Maps local signal kinds to the locked Supabase `edupi.l5_signal_inbox.source_kind` CHECK constraint
 * (`'dingtalk' | 'timetable' | 'zhixue' | 'desktop_folder' | 'manual_clip'`).
 */
export function toCloudL5Signal(signal: L5CollectedSignal): L5CloudSignal {
  if (signal.source_kind === "feishu") {
    return {
      ...signal,
      source_kind: "manual_clip",
      raw_context: {
        ...signal.raw_context,
        provider: "feishu",
        original_source_kind: "feishu",
      },
    };
  }
  if (signal.source_kind === "desktop_folder") {
    const rawCtx = asPlainObject(signal.raw_context) ?? {};
    const safeCtx: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawCtx)) {
      if (k === "local_preview" || k === "preview" || k === "local_path") continue;
      safeCtx[k] = v;
    }
    return {
      ...signal,
      source_kind: "desktop_folder",
      raw_context: safeCtx,
    };
  }
  return {
    ...signal,
    source_kind: signal.source_kind,
  };
}

export function mapL5BridgeSignalToLocalPerceptionEvent(
  signal: L5CollectedSignal
): L5ExternalPerceptionEventInput | null {
  const title = redactL5PerceptionText(signal.title, 200);
  const summary = redactL5PerceptionText(signal.summary, 600);
  const rawCtx = asPlainObject(signal.raw_context);
  const rawDocUrl = typeof rawCtx?.doc_url === "string" ? rawCtx.doc_url.trim() : "";
  const safeDocUrl = /^https:\/\/[^\s]{4,240}$/iu.test(rawDocUrl) ? rawDocUrl : "";
  const localPreview =
    signal.source_kind === "desktop_folder" && typeof rawCtx?.local_preview === "string"
      ? redactL5PerceptionText(rawCtx.local_preview, 220)
      : "";
  const baseBody = summary ? `${title} — ${summary}` : title;
  const withPreview = localPreview && !baseBody.includes(localPreview) ? `${baseBody}；内容预览：${localPreview}` : baseBody;
  const content = redactL5PerceptionText(
    safeDocUrl ? `${withPreview}（文档链接：${safeDocUrl}）` : withPreview,
    800
  );
  if (!content) return null;
  const isDingTalkAuthExpired = rawCtx?.kind === "dingtalk_auth_expired";
  const isFeishuAuthExpired = rawCtx?.kind === "feishu_auth_expired";
  const mtimeSec = typeof rawCtx?.mtime_sec === "number" && Number.isFinite(rawCtx.mtime_sec) ? rawCtx.mtime_sec : null;
  const receivedAt = mtimeSec && mtimeSec > 0 ? new Date(mtimeSec * 1000).toISOString() : undefined;
  const source: L5ExternalPerceptionEventInput["source"] =
    isFeishuAuthExpired
      ? "academic_portal_notice"
      : signal.source_kind === "zhixue"
        ? "zhixue_score_alert"
        : signal.source_kind === "feishu"
          ? "im_message"
          : "academic_portal_notice";
  const sender =
    isDingTalkAuthExpired
      ? "desktop:dingtalk-auth"
      : isFeishuAuthExpired
        ? "desktop:feishu-auth"
        : signal.source_kind === "zhixue"
          ? "desktop:l5-desk:zhixue-cache"
          : signal.source_kind === "feishu"
            ? "desktop:l5-desk:feishu"
            : signal.source_kind === "desktop_folder"
              ? "desktop:l5-desk:desktop-folder"
              : "desktop:l5-desk:dingtalk";
  const dueDate = signal.due_date && /^\d{4}-\d{2}-\d{2}$/u.test(signal.due_date) ? signal.due_date : undefined;
  const dueTime = signal.due_time && /^\d{2}:\d{2}$/u.test(signal.due_time) ? signal.due_time : undefined;
  return {
    eventId: computeL5PerceptionEventId("l5desk", `${signal.source_kind}:${signal.source_ref}`),
    source,
    ...(receivedAt ? { receivedAt } : {}),
    sender,
    channel: "admin_group",
    title,
    content,
    ...(dueDate ? { dueDate } : {}),
    ...(dueTime ? { dueTime } : {}),
  };
}

function sanitizeSafeFileName(rawName: string): string {
  const cleaned = path.basename(rawName || "EduPi_今日成品.pdf").replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, "_").trim();
  return cleaned || "EduPi_今日成品.pdf";
}

export async function downloadDeliverableToLocal(params: {
  downloadUrl: string;
  fileName: string;
  briefDate: string;
  outputFolder?: string;
  openAfterSave?: boolean;
  revealInFinder?: boolean;
}): Promise<{ ok: boolean; savedPath: string; sizeBytes: number }> {
  const url = new URL(params.downloadUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("无效的成品下载地址");
  }
  const baseFolder = path.resolve(params.outputFolder || readL5BridgeConfig().outputFolder);
  const safeDate = /^\d{4}-\d{2}-\d{2}$/u.test(params.briefDate)
    ? params.briefDate
    : new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const dayDir = path.join(baseFolder, safeDate);
  fs.mkdirSync(dayDir, { recursive: true });
  const targetPath = path.join(dayDir, sanitizeSafeFileName(params.fileName));
  if (!targetPath.startsWith(`${dayDir}${path.sep}`)) {
    throw new Error("非法文件名路径");
  }

  const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(45_000) });
  if (!resp.ok) {
    throw new Error(`云端成品下载失败 (HTTP ${resp.status})`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.byteLength === 0) {
    throw new Error("下载的成品文件为空");
  }
  const tmpPath = `${targetPath}.tmp-${Date.now()}`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, targetPath);

  if (process.platform === "darwin") {
    try {
      if (params.revealInFinder) {
        await execFileAsync("open", ["-R", targetPath], { timeout: 5_000 });
      } else if (params.openAfterSave) {
        await execFileAsync("open", [targetPath], { timeout: 5_000 });
      }
    } catch {
      // non-fatal if headless
    }
  }

  return { ok: true, savedPath: targetPath, sizeBytes: buf.byteLength };
}

export async function callCloudL5MobileChat(params: {
  method: "GET" | "POST";
  query?: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ connected: boolean; workspaceId: string | null; status: number; data: Record<string, unknown> }> {
  const cloud = await readCloudState().catch(() => null);
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";
  const baseUrl = (
    cloud?.issuer ||
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    DEFAULT_CLOUD_URL
  ).replace(/\/+$/u, "");

  if (!cloud?.session?.accessToken || !cloud.workspaceId) {
    return {
      connected: false,
      workspaceId: null,
      status: 401,
      data: { ok: false, code: "cloud_login_required", error: "请先在桌面端设置中登录云端账号以同步手机与云端今日交付台。" },
    };
  }

  const targetUrl = `${baseUrl}/functions/v1/edupi-mobile-chat${params.query ? `?${params.query}` : ""}`;
  const resp = await fetch(targetUrl, {
    method: params.method,
    headers: {
      Accept: "application/json",
      ...(anonKey ? { apikey: anonKey } : {}),
      Authorization: `Bearer ${cloud.session.accessToken}`,
      "x-edupi-workspace-id": cloud.workspaceId,
      ...(params.method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    ...(params.method === "POST" ? { body: JSON.stringify(params.body || {}) } : {}),
    signal: AbortSignal.timeout(params.timeoutMs ?? 120_000),
  });
  const parsed = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    connected: true,
    workspaceId: cloud.workspaceId,
    status: resp.status,
    data: parsed,
  };
}
