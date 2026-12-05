import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { readCloudState } from "./edupi-cloud-store";

const execFileAsync = promisify(execFile);

export interface L5BridgeConfig {
  watchedFolders: string[];
  outputFolder: string;
  dingtalkEnabled: boolean;
  lookbackHours: number;
  lastSyncedAt: string | null;
}

export interface L5CollectedSignal {
  source_kind: "dingtalk" | "desktop_folder";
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

export interface DingTalkAuthSnapshot {
  available: boolean;
  authenticated: boolean;
  userName: string | null;
  corpName: string | null;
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
    return { auth, signals: [], scanned: { todos: 0, events: 0, recentDocs: 0 } };
  }

  const nowMs = Date.now();
  const bjNow = new Date(nowMs + 8 * 3_600_000);
  const startIso = `${bjNow.toISOString().slice(0, 10)}T00:00:00+08:00`;
  const endIso = `${new Date(nowMs + (8 + 72) * 3_600_000).toISOString().slice(0, 10)}T23:59:59+08:00`;

  const [todoRes, calRes, driveRes] = await Promise.all([
    runDwsJson(["todo", "task", "list"], 8_500),
    runDwsJson(["calendar", "event", "list", "--start", startIso, "--end", endIso], 8_500),
    runDwsJson(["drive", "recent"], 8_500),
  ]);

  const signals: L5CollectedSignal[] = [];
  const cutoffMs = nowMs - lookbackHours * 3_600_000;

  // 1. DingTalk Pending Todos (strictly incomplete & non-noise!)
  const todoCards = Array.isArray((todoRes?.result as Record<string, unknown> | undefined)?.todoCards)
    ? ((todoRes!.result as Record<string, unknown>).todoCards as Array<Record<string, unknown>>)
    : [];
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

export function collectDesktopFolderSignals(config: L5BridgeConfig): {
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
          .update(`${full}:${Math.floor(st.mtimeMs / 1000)}`)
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
