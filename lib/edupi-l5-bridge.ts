import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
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
}

export interface FeishuAuthSnapshot {
  available: boolean;
  authenticated: boolean;
  botAvailable: boolean;
  userAvailable: boolean;
  error: string | null;
}

const DEFAULT_CLOUD_URL = "https://edupi.intelliclass.online";
const NOISE_RE = /(?:祝您|祝各位|早安|晚安|注意保暖|记得喝水|访客预约|测试|已读|收到|辛苦了)/u;
const ACTIONABLE_DOC_RE = /(?:提交|上交|报送|截稿|截止|汇总|质量分析|分析|计划|总结|教案|学案|导学案|作业|练习|试卷|小测|讲评|错题|教研|方案|表|清单|申请|Proposal|批阅)/iu;
const ALLOWED_EXTS = new Set([".docx", ".doc", ".xlsx", ".xls", ".pdf", ".pptx", ".md", ".txt"]);

function configFilePath(): string {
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
  ];
  const existing = candidates.filter((dir) => {
    try {
      return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
  return existing.length > 0 ? existing.slice(0, 4) : [path.join(home, "Desktop")];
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

async function runDwsJson(args: string[], timeoutMs = 8_500): Promise<Record<string, unknown> | null> {
  const bin = resolveDwsBinary();
  if (!bin) return null;
  try {
    const { stdout } = await execFileAsync(bin, [...args, "--format", "json"], {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, PATH: `${path.join(os.homedir(), ".local", "bin")}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin` },
    });
    const clean = stdout.trim();
    const s = clean.indexOf("{");
    const e = clean.lastIndexOf("}");
    if (s < 0 || e <= s) return null;
    return JSON.parse(clean.slice(s, e + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function probeDingTalkAuth(): Promise<DingTalkAuthSnapshot> {
  const data = await runDwsJson(["auth", "status"], 6_000);
  if (!data) {
    return { available: false, authenticated: false, userName: null, corpName: null, error: "未检测到钉钉 dws CLI" };
  }
  return {
    available: true,
    authenticated: data.authenticated === true && data.token_valid !== false,
    userName: typeof data.user_name === "string" ? data.user_name : null,
    corpName: typeof data.corp_name === "string" ? data.corp_name : null,
    error: data.authenticated === true ? null : "钉钉未登录或令牌已过期",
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
  if (lowExt === ".xlsx" || lowExt === ".xls" || /(?:统计表|汇总表|成绩表|台账|名单)/u.test(title)) return "xlsx";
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
    // Emit a weekly-deduplicated auth-expired signal when dws CLI is installed so L5 surfaces re-login guidance
    const authSignals: L5CollectedSignal[] = [];
    if (auth.available) {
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

  const signals: L5CollectedSignal[] = [];
  const cutoffMs = nowMs - lookbackHours * 3_600_000;

  // 1. DingTalk Pending & Overdue Todos (strictly incomplete & non-noise!)
  for (const card of todoCards) {
    const stage = Number(card.finalStatusStage ?? 0);
    if (stage === 2 || card.isDone === true || card.done === true) continue;
    const subject = String(card.subject || "").trim();
    if (!subject || subject.length < 3 || NOISE_RE.test(subject)) continue;
    const due = formatBeijingDateTime(card.dueTime);
    const id = String(card.taskId || card.id || createHash("sha1").update(subject).digest("hex").slice(0, 10));
    signals.push({
      source_kind: "dingtalk",
      source_ref: `dws-todo:${id}`,
      title: subject.slice(0, 96),
      summary: `钉钉待办${due.date ? ` · 截止 ${due.date}${due.time ? ` ${due.time}` : ""}` : ""}`,
      due_date: due.date,
      due_time: due.time,
      priority: due.date === bjNow.toISOString().slice(0, 10) ? 95 : 84,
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
    signals.push({
      source_kind: "dingtalk",
      source_ref: `dws-cal:${id}`,
      title: title.slice(0, 96),
      summary: `钉钉日程${dt.date ? ` ${dt.date}${dt.time ? ` ${dt.time}` : ""}` : ""}${ev.location ? ` · ${String((ev.location as Record<string, unknown>)?.displayName || ev.location).slice(0, 24)}` : ""}`,
      due_date: dt.date,
      due_time: dt.time,
      priority: dt.date === bjNow.toISOString().slice(0, 10) ? 88 : 76,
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
    signals.push({
      source_kind: "dingtalk",
      source_ref: `dws-doc:${nodeId}`,
      title: `${name}${ext && !name.endsWith(`.${ext}`) ? `.${ext}` : ""}`.slice(0, 96),
      summary: `钉钉近期文档（${upd.date || "近期"} 更新），可自动协同补全或基于此模板出稿`,
      due_date: bjNow.toISOString().slice(0, 10),
      due_time: null,
      priority: 76,
      action_kind: inferActionKind(name),
      deliverable_format: inferFormat(name, ext ? `.${ext}` : ""),
      raw_context: { kind: "dingtalk_drive", node_id: nodeId, doc_url: item.docUrl || null, extension: ext },
    });
  }

  return {
    auth,
    signals: signals.slice(0, 15),
    scanned: { todos: todoCards.length, events: calEvents.length, recentDocs: recentDocs.length },
  };
}

function sniffLocalTextPreview(filePath: string, ext: string): string {
  try {
    if (ext === ".txt" || ext === ".md") {
      return fs.readFileSync(filePath, "utf8").replace(/\s+/gu, " ").trim().slice(0, 320);
    }
  } catch {
    // ignore
  }
  return "";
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
  const bjToday = new Date(nowMs + 8 * 3_600_000).toISOString().slice(0, 10);

  const collected: Array<{ mtimeMs: number; signal: L5CollectedSignal }> = [];
  let scannedFolders = 0;
  let scannedFiles = 0;

  const visit = (dir: string, depth: number) => {
    const abs = path.resolve(dir);
    if (abs === outputAbs || abs.startsWith(`${outputAbs}${path.sep}`)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
      scannedFolders += 1;
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("~$")) continue;
      const full = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        if (depth < 1) visit(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      scannedFiles += 1;
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoffMs || st.size === 0 || st.size > 40 * 1024 * 1024) continue;
        const baseName = path.basename(entry.name, ext).trim();
        if (!baseName || NOISE_RE.test(baseName)) continue;
        if (!ACTIONABLE_DOC_RE.test(baseName) && !/待交|作业|学案|试卷|教案|计划|分析/u.test(abs)) continue;
        const folderLabel = path.basename(abs);
        const fingerprint = createHash("sha1")
          .update(full)
          .digest("hex")
          .slice(0, 14);
        const preview = sniffLocalTextPreview(full, ext);
        collected.push({
          mtimeMs: st.mtimeMs,
          signal: {
            source_kind: "desktop_folder",
            source_ref: `folder:${fingerprint}`,
            title: `${baseName}${ext}`.slice(0, 96),
            summary: `桌面文件夹「${folderLabel}」新增/更新文件${preview ? `：${preview.slice(0, 120)}` : ""}`,
            due_date: bjToday,
            due_time: null,
            priority: /待交|截稿|上交/u.test(`${abs} ${baseName}`) ? 90 : 75,
            action_kind: inferActionKind(baseName),
            deliverable_format: inferFormat(baseName, ext),
            raw_context: {
              kind: "desktop_folder_file",
              local_path: full,
              folder_name: folderLabel,
              size_bytes: st.size,
              preview: preview || undefined,
            },
          },
        });
      } catch {
        // ignore unreadable file
      }
    }
  };

  for (const folder of config.watchedFolders) {
    if (folder) visit(folder, 0);
  }

  collected.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return {
    signals: collected.slice(0, 12).map((x) => x.signal),
    scannedFolders,
    scannedFiles,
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

function resolveLarkBinary(): string | null {
  const candidates = [
    process.env.EDUPI_LARK_BIN?.trim() || "",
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

async function runLarkJson(
  args: string[],
  options: { timeoutMs?: number; appendFormatJson?: boolean } = {}
): Promise<Record<string, unknown> | null> {
  const bin = resolveLarkBinary();
  if (!bin) return null;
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
    const clean = stdout.trim();
    const s = clean.indexOf("{");
    const e = clean.lastIndexOf("}");
    if (s < 0 || e <= s) return null;
    return JSON.parse(clean.slice(s, e + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function probeFeishuAuth(): Promise<FeishuAuthSnapshot> {
  // Note: `lark-cli auth status` natively outputs JSON and rejects `--format json`.
  const data = await runLarkJson(["auth", "status"], { timeoutMs: 6_000, appendFormatJson: false });
  if (!data) {
    return {
      available: false,
      authenticated: false,
      botAvailable: false,
      userAvailable: false,
      error: "未检测到飞书 lark-cli",
    };
  }
  const identities = asPlainObject(data.identities);
  const botAvailable = asPlainObject(identities?.bot)?.available === true;
  const userAvailable = asPlainObject(identities?.user)?.available === true;
  const authenticated = botAvailable || userAvailable;
  return {
    available: true,
    authenticated,
    botAvailable,
    userAvailable,
    error: authenticated ? null : "飞书 lark-cli 未登录（无可用 bot/user 身份）",
  };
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
    const title = String(item.summary || item.title || "").trim();
    if (!tid || title.length < 2 || NOISE_RE.test(title)) continue;
    const dueObj = asPlainObject(item.due);
    const due = formatEpochSecondsOrMs(dueObj?.timestamp ?? item.due_time);
    const actionKind = inferActionKind(title);
    out.push({
      source_kind: "feishu",
      source_ref: `lark_task:${tid.slice(0, 40)}`,
      title: `飞书待办：${title}`.slice(0, 96),
      summary: `来源：飞书任务${due.date ? ` · 截止 ${due.date}${due.time ? ` ${due.time}` : ""}` : ""}`,
      due_date: due.date,
      due_time: due.time,
      priority: due.date ? 82 : 78,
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
    const eid = String(item.event_id || item.id || "").trim();
    const title = String(item.summary || item.title || "").trim();
    if (!eid || !title || NOISE_RE.test(title)) continue;
    const stObj = asPlainObject(item.start_time);
    const dt = formatEpochSecondsOrMs(stObj?.timestamp ?? stObj?.date ?? item.start_time);
    out.push({
      source_kind: "feishu",
      source_ref: `lark_cal:${eid.slice(0, 40)}`,
      title: `飞书日程：${title}`.slice(0, 96),
      summary: `来源：飞书日历${dt.date ? ` · ${dt.date}${dt.time ? ` ${dt.time}` : ""}` : ""}`,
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
    if (!msg) continue;
    const sender = asPlainObject(msg.sender);
    if (sender?.sender_type === "app") continue;
    const mid = String(msg.message_id || msg.id || "").trim();
    if (!mid) continue;
    let bodyText = "";
    const body = asPlainObject(msg.body);
    if (typeof body?.content === "string") {
      const rawContent = body.content.trim();
      try {
        const parsed = JSON.parse(rawContent) as Record<string, unknown>;
        if (typeof parsed.text === "string") bodyText = parsed.text.trim();
      } catch {
        bodyText = rawContent;
      }
    } else if (typeof msg.content === "string") {
      bodyText = msg.content.trim();
    }
    bodyText = bodyText.replace(/@_user_\d+\s*/gu, "").trim();
    if (bodyText.length < 4 || NOISE_RE.test(bodyText)) continue;
    const created = formatEpochSecondsOrMs(msg.create_time);
    const extractedDue = extractL5DueDate(bodyText) ?? null;
    const label = (chatName || "飞书群").slice(0, 24);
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
    return { auth, signals: [], scanned: { chats: 0, messages: 0, tasks: 0, events: 0 } };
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
      const refKey = createHash("sha256").update(`ins:${month}:${builtAt}:${count}`).digest("hex").slice(0, 16);
      signals.push({
        source_kind: "zhixue",
        source_ref: `zx_insights:${refKey}`,
        title: `智学网缓存洞察：${count} 条学情观察（${month || "最近同步"}）`.slice(0, 96),
        summary: `来源：本地 zhixue_insights.json（免扫码离线聚合，不含明细姓名）· 共 ${count} 条待 L5 巡航结合教情处理`,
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
  const content = redactL5PerceptionText(summary ? `${title} — ${summary}` : title, 800);
  if (!content) return null;
  const source: L5ExternalPerceptionEventInput["source"] =
    signal.source_kind === "zhixue"
      ? "zhixue_score_alert"
      : signal.source_kind === "feishu"
        ? "im_message"
        : "academic_portal_notice";
  const sender =
    signal.source_kind === "zhixue"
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
