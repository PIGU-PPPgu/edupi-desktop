// EduPi Cloud Zhixue (智学网) Dual-Path Engine
// Scheme A: Pure-HTTP cloud fetch using teacher-authenticated Zhixue token/cookies (<5MB RAM, zero Chromium!)
// Scheme B: Canonical ingestion of Desktop `desktop/zhixue-sync-worker.mjs` `sync-snapshot.json` uploads
// Zero secrets leaked to clients or LLM prompts.

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const ZHIXUE_SUBJECTS: readonly { code: string; name: string }[] = [
  { code: "01", name: "语文" },
  { code: "02", name: "数学" },
  { code: "03", name: "英语" },
  { code: "04", name: "物理" },
  { code: "05", name: "化学" },
  { code: "06", name: "生物" },
  { code: "07", name: "政治/道法" },
  { code: "08", name: "历史" },
  { code: "09", name: "地理" },
  { code: "10", name: "科学" },
] as const;

export const ZHIXUE_PHASES: readonly { code: string; name: string }[] = [
  { code: "03", name: "小学" },
  { code: "04", name: "初中" },
  { code: "05", name: "高中" },
] as const;

export function getZhixueSubjectName(code: string | null | undefined): string {
  const clean = (code || "").trim();
  return ZHIXUE_SUBJECTS.find((s) => s.code === clean)?.name || (clean ? `学科(${clean})` : "数学");
}

export interface ZhixueStoredCredentials {
  token?: string;
  cookieHeader?: string;
  className?: string;
  classId?: string;
  schoolId?: string;
  subjectCode?: string;
  phaseCode?: string;
  gradeCode?: string;
}

export interface ZhixueStudentRecordEntry {
  homeworkId: string;
  title: string;
  deployedAt: string | null;
  score: number | null;
  scoreRate: number | null;
  classRank: number | null;
}

export interface ZhixueStudentSummary {
  studentId: string;
  name: string;
  averageScoreRate: number | null;
  records: ZhixueStudentRecordEntry[];
}

export interface ZhixueReportSummary {
  homeworkId: string;
  title: string;
  deployedAt: string | null;
  classReport: {
    submitNum: number | null;
    totalNum: number | null;
    score: number | null;
  };
  students: Array<{
    studentId: string;
    name: string | null;
    score: number | null;
    scoreRate: number | null;
    classRank: number | null;
  }>;
}

export interface ZhixueWeakPointItem {
  title: string;
  topic: string;
  avgScoreRate: number | null;
  errorRate: number | null;
  lowCount: number;
  sampleStudents: string[];
}

export interface ZhixueCanonicalSnapshot {
  version: number;
  syncedAt: string;
  month: string;
  source: "cloud" | "desktop" | "manual";
  completeness: string;
  config: {
    className: string;
    subjectCode: string;
    phaseCode: string;
    gradeCode?: string | null;
    schoolId?: string | null;
    classId?: string | null;
  };
  reports: ZhixueReportSummary[];
  students: ZhixueStudentSummary[];
  weakPoints: ZhixueWeakPointItem[];
}

export interface ZhixueSnapshotRow {
  id: string;
  snapshot_key: string;
  source: "cloud" | "desktop" | "manual";
  class_name: string;
  class_id: string | null;
  school_id: string | null;
  subject_code: string;
  subject_name: string | null;
  phase_code: string;
  grade_code: string | null;
  month: string;
  completeness: string;
  reports_count: number;
  students_count: number;
  avg_score_rate: number | null;
  reports_json: ZhixueReportSummary[];
  students_json: ZhixueStudentSummary[];
  weak_points_json: ZhixueWeakPointItem[];
  synced_at: string;
  updated_at: string;
}

const ZHIXUE_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function extractTokenDeep(value: unknown): string {
  const seen = new Set<unknown>();
  const visit = (cur: unknown): string => {
    if (typeof cur === "string" && cur.trim().length > 20) return cur.trim();
    if (!cur || typeof cur !== "object" || seen.has(cur)) return "";
    seen.add(cur);
    for (const child of Object.values(cur as Record<string, unknown>)) {
      const found = visit(child);
      if (found) return found;
    }
    return "";
  };
  return visit(value);
}

function toNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Normalize scoreRate to 0..100 percentage scale cleanly (Zhixue may return 0..1 or 0..100). */
export function normalizeScoreRatePct(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  if (raw > 0 && raw <= 1.0001) return Math.round(raw * 10000) / 100;
  return Math.round(raw * 100) / 100;
}

export function buildZhixueSnapshotKey(className: string, subjectCode: string, month: string): string {
  return `${className.trim()}::${subjectCode.trim() || "02"}::${month.trim()}`;
}

export function computeWeakPointsFromReports(reports: ZhixueReportSummary[]): ZhixueWeakPointItem[] {
  const items: ZhixueWeakPointItem[] = [];
  for (const rep of reports) {
    const validRates = rep.students
      .map((s) => ({
        name: s.name || s.studentId,
        rate: normalizeScoreRatePct(s.scoreRate),
      }))
      .filter((s): s is { name: string; rate: number } => s.rate !== null);
    if (validRates.length === 0) continue;
    const avg = Math.round((validRates.reduce((acc, s) => acc + s.rate, 0) / validRates.length) * 10) / 10;
    const lowStudents = validRates
      .filter((s) => s.rate < 65)
      .sort((a, b) => a.rate - b.rate);
    items.push({
      title: rep.title || "未命名作业",
      topic: rep.title || "综合练习",
      avgScoreRate: avg,
      errorRate: Math.round(Math.max(0, 100 - avg) * 10) / 10,
      lowCount: lowStudents.length,
      sampleStudents: lowStudents.slice(0, 6).map((s) => `${s.name}(${s.rate}%)`),
    });
  }
  return items
    .sort((a, b) => (a.avgScoreRate ?? 100) - (b.avgScoreRate ?? 100))
    .slice(0, 10);
}

export function normalizeExternalZhixueSnapshot(
  raw: Record<string, unknown>,
  source: "cloud" | "desktop" | "manual",
): ZhixueCanonicalSnapshot {
  const cfg = raw.config && typeof raw.config === "object" ? (raw.config as Record<string, unknown>) : {};
  const className = String(cfg.className || raw.className || raw.class_name || "").trim();
  const month = String(raw.month || "").trim();
  const subjectCode = String(cfg.subjectCode || raw.subjectCode || raw.subject_code || "02").trim();
  const phaseCode = String(cfg.phaseCode || raw.phaseCode || raw.phase_code || "04").trim();

  if (!className) throw new Error("智学网快照缺少 className");
  if (!isValidZhixueMonthScope(month)) throw new Error("智学网快照月份格式需为 YYYY-MM、recent 或 term");

  const rawReports = Array.isArray(raw.reports) ? raw.reports : [];
  const reports: ZhixueReportSummary[] = rawReports.slice(0, 120).map((item) => {
    const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const cr = r.classReport && typeof r.classReport === "object" ? (r.classReport as Record<string, unknown>) : {};
    const stList = Array.isArray(r.students)
      ? r.students
      : Array.isArray(r.studentList)
        ? r.studentList
        : [];
    return {
      homeworkId: String(r.homeworkId || r.hwId || ""),
      title: String(r.title || "作业报告").slice(0, 160),
      deployedAt: typeof r.deployedAt === "string" ? r.deployedAt : null,
      classReport: {
        submitNum: toNumeric(cr.submitNum ?? r.submitNum),
        totalNum: toNumeric(cr.totalNum ?? r.totalNum),
        score: toNumeric(cr.score ?? r.avgScore),
      },
      students: stList.slice(0, 150).map((sObj, idx) => {
        const s = (sObj && typeof sObj === "object" ? sObj : {}) as Record<string, unknown>;
        const rawName = typeof s.name === "string" && s.name.trim()
          ? s.name.trim()
          : typeof s.studentName === "string" && s.studentName.trim()
            ? s.studentName.trim()
            : null;
        return {
          studentId: String(s.studentId || s.id || `s-${idx}`),
          name: rawName,
          score: toNumeric(s.score),
          scoreRate: toNumeric(s.scoreRate),
          classRank: toNumeric(s.classRank),
        };
      }),
    };
  });

  const rawStudents = Array.isArray(raw.students) ? raw.students : [];
  let students: ZhixueStudentSummary[] = rawStudents.slice(0, 160).map((item, idx) => {
    const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const recs = Array.isArray(s.records) ? s.records : [];
    return {
      studentId: String(s.studentId || `s-${idx}`),
      name: String(s.name || s.studentName || "未命名").slice(0, 40),
      averageScoreRate: toNumeric(s.averageScoreRate),
      records: recs.slice(0, 120).map((rc) => {
        const rr = (rc && typeof rc === "object" ? rc : {}) as Record<string, unknown>;
        return {
          homeworkId: String(rr.homeworkId || rr.hwId || ""),
          title: String(rr.title || "").slice(0, 140),
          deployedAt: typeof rr.deployedAt === "string" ? rr.deployedAt : null,
          score: toNumeric(rr.score),
          scoreRate: toNumeric(rr.scoreRate),
          classRank: toNumeric(rr.classRank),
        };
      }),
    };
  });

  // Auto-aggregate student summaries from reports if caller supplied reports[] without pre-grouped students[]
  if (students.length === 0 && reports.length > 0) {
    const byId = new Map<string, ZhixueStudentSummary>();
    for (const rep of reports) {
      for (const st of rep.students) {
        const key = st.studentId || st.name || "";
        if (!key) continue;
        const entry = byId.get(key) || {
          studentId: st.studentId,
          name: st.name || st.studentId,
          averageScoreRate: null,
          records: [],
        };
        if (st.name && (!entry.name || entry.name === entry.studentId)) entry.name = st.name;
        entry.records.push({
          homeworkId: rep.homeworkId,
          title: rep.title,
          deployedAt: rep.deployedAt,
          score: st.score,
          scoreRate: st.scoreRate,
          classRank: st.classRank,
        });
        byId.set(key, entry);
      }
    }
    students = Array.from(byId.values()).map((entry) => {
      const rates = entry.records
        .map((r) => normalizeScoreRatePct(r.scoreRate))
        .filter((v): v is number => v !== null);
      return {
        ...entry,
        averageScoreRate: rates.length > 0
          ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10
          : null,
      };
    });
  }

  const weakPoints = Array.isArray(raw.weakPoints) && raw.weakPoints.length > 0
    ? (raw.weakPoints as ZhixueWeakPointItem[]).slice(0, 12)
    : computeWeakPointsFromReports(reports);

  return {
    version: 1,
    syncedAt: typeof raw.syncedAt === "string" && raw.syncedAt ? raw.syncedAt : new Date().toISOString(),
    month,
    source,
    completeness: typeof raw.completeness === "string" ? raw.completeness : reports.length ? "base_performance" : "empty",
    config: {
      className,
      subjectCode,
      phaseCode,
      gradeCode: cfg.gradeCode || raw.gradeCode ? String(cfg.gradeCode || raw.gradeCode) : null,
      schoolId: cfg.schoolId || raw.schoolId ? String(cfg.schoolId || raw.schoolId) : null,
      classId: cfg.classId || raw.classId ? String(cfg.classId || raw.classId) : null,
    },
    reports,
    students,
    weakPoints,
  };
}

export async function verifyZhixueCredentialsHttp(
  creds: { token?: string; cookieHeader?: string },
): Promise<{
  ok: boolean;
  token: string;
  schoolId: string | null;
  schoolName: string | null;
  teacherName: string | null;
  error?: string;
}> {
  let activeToken = (creds.token || "").trim();
  const cookieHeader = (creds.cookieHeader || "").trim();

  // 1. If cookies are provided, refresh/obtain token from Zhixue official getToken endpoints (multi-path fallback)
  if (cookieHeader) {
    const tokenEndpoints: Array<{ url: string; method: "POST" | "GET" }> = [
      { url: "https://www.zhixue.com/container/app/token/getToken", method: "POST" },
      { url: "https://www.zhixue.com/zxbReport/base/common/getToken", method: "GET" },
      { url: "https://www.zhixue.com/addon/error/book/index", method: "GET" },
    ];
    for (const ep of tokenEndpoints) {
      if (activeToken) break;
      try {
        const tokRes = await fetch(ep.url, {
          method: ep.method,
          headers: {
            ...(ep.method === "POST" ? { "Content-Type": "application/json" } : {}),
            "User-Agent": ZHIXUE_UA,
            Referer: "https://www.zhixue.com/",
            Cookie: cookieHeader,
          },
          ...(ep.method === "POST" ? { body: "{}" } : {}),
          signal: AbortSignal.timeout(10_000),
        });
        if (!tokRes.ok) continue;
        const ct = (tokRes.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("json")) {
          const tokJson = await tokRes.json().catch(() => null);
          const extracted = extractTokenDeep(tokJson);
          if (extracted) activeToken = extracted;
        } else {
          const html = await tokRes.text().catch(() => "");
          const m = html.match(/["']token["']\s*[:=]\s*["']([A-Za-z0-9._-]{24,})["']/u);
          if (m?.[1]) activeToken = m[1];
        }
      } catch {
        // try next endpoint
      }
    }
  }

  if (!activeToken) {
    return {
      ok: false,
      token: "",
      schoolId: null,
      schoolName: null,
      teacherName: null,
      error: "未能获取到有效智学网登录令牌，请确认已完成登录后再点确认。",
    };
  }

  // 2. Verify token against Zhixue teacher userInfo endpoint
  try {
    const infoRes = await fetch("https://gece.zhixue.com/api-supervise-ali/common/getUserInfo", {
      method: "GET",
      headers: {
        token: activeToken,
        currentrole: "teacher",
        isxb: "true",
        "User-Agent": ZHIXUE_UA,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      signal: AbortSignal.timeout(12_000),
    });
    const tokenStatus = (infoRes.headers.get("tokenstatus") || "").toLowerCase();
    const infoJson = await infoRes.json().catch(() => ({})) as Record<string, unknown>;
    const rawCode = infoJson.code !== undefined && infoJson.code !== null ? String(infoJson.code) : "";
    const rawErrCode = infoJson.errorCode !== undefined && infoJson.errorCode !== null ? Number(infoJson.errorCode) : 0;
    const isAuthRejected =
      infoRes.status === 401 ||
      infoRes.status === 403 ||
      tokenStatus === "timeout" ||
      tokenStatus === "invalid" ||
      rawErrCode !== 0 ||
      (rawCode !== "" && rawCode !== "000000" && rawCode !== "0" && rawCode !== "200");
    if (isAuthRejected) {
      const serverMsg = typeof infoJson.info === "string" && infoJson.info.trim()
        ? infoJson.info.trim()
        : "智学网登录态已失效，请重新登录智学网。";
      return {
        ok: false,
        token: "",
        schoolId: null,
        schoolName: null,
        teacherName: null,
        error: serverMsg,
      };
    }
    const outer = (infoJson.result && typeof infoJson.result === "object" ? infoJson.result : infoJson) as Record<string, unknown>;
    const inner = (outer.result && typeof outer.result === "object" ? outer.result : outer) as Record<string, unknown>;
    const schoolId = typeof inner.areaId === "string" && inner.areaId.trim()
      ? inner.areaId.trim()
      : typeof inner.schoolId === "string" && inner.schoolId.trim()
        ? inner.schoolId.trim()
        : null;
    const schoolName = typeof inner.schoolName === "string" ? inner.schoolName.trim() : null;
    const teacherName =
      typeof inner.name === "string" && inner.name.trim()
        ? inner.name.trim()
        : typeof inner.userName === "string" && inner.userName.trim()
          ? inner.userName.trim()
          : null;
    const hasIdentity = Boolean(
      schoolId ||
      teacherName ||
      (typeof inner.id === "string" && inner.id.trim()) ||
      (typeof inner.userId === "string" && inner.userId.trim()) ||
      (typeof inner.loginName === "string" && inner.loginName.trim()),
    );
    if (!hasIdentity) {
      return {
        ok: false,
        token: "",
        schoolId: null,
        schoolName: null,
        teacherName: null,
        error: "智学网未返回有效教师身份信息，请确认已完成登录后重试。",
      };
    }

    return {
      ok: true,
      token: activeToken,
      schoolId,
      schoolName,
      teacherName,
    };
  } catch (err) {
    return {
      ok: false,
      token: activeToken,
      schoolId: null,
      schoolName: null,
      teacherName: null,
      error: err instanceof Error ? `智学网接口连接异常：${err.message}` : "智学网接口连接异常",
    };
  }
}

async function zhixuePostJson(
  url: string,
  body: Record<string, unknown>,
  token: string,
  cookieHeader: string,
): Promise<Record<string, unknown>> {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": ZHIXUE_UA,
      token,
      currentrole: "teacher",
      isxb: "true",
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(22_000),
  });
  const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  const tokStatus = (resp.headers.get("tokenstatus") || "").toLowerCase();
  if (resp.status === 401 || resp.status === 403 || tokStatus === "timeout" || tokStatus === "invalid") {
    throw new Error("NEEDS_LOGIN:智学网登录态已失效，请在连接器中重新登录。");
  }
  if (!resp.ok) {
    throw new Error(`智学网接口 HTTP ${resp.status} @ ${url.split("/").pop()}`);
  }
  if (payload.errorCode !== undefined && payload.errorCode !== 0) {
    const codeNum = Number(payload.errorCode);
    if (codeNum === 401 || codeNum === 403 || codeNum === 10001) {
      throw new Error("NEEDS_LOGIN:智学网登录态已失效，请重新登录。");
    }
    throw new Error(`智学网返回错误(${payload.errorCode}) @ ${url.split("/").pop()}`);
  }
  if (payload.code !== undefined && payload.code !== "000000" && payload.code !== "0") {
    if (String(payload.code) === "0001" || String(payload.code) === "401") {
      throw new Error("NEEDS_LOGIN:智学网登录态已失效，请重新登录。");
    }
    throw new Error(`智学网返回错误(${payload.code}) @ ${url.split("/").pop()}`);
  }
  return (payload.result && typeof payload.result === "object"
    ? (payload.result as Record<string, unknown>)
    : payload);
}

export interface ZhixueDiscoveredClass {
  classId: string;
  className: string;
  gradeCode?: string | null;
}

export class ZhixueClassMismatchError extends Error {
  discoveredClasses: ZhixueDiscoveredClass[];
  availableMonths: string[];
  schoolId: string;
  refreshedToken: string;

  constructor(
    message: string,
    opts: {
      discoveredClasses: ZhixueDiscoveredClass[];
      availableMonths: string[];
      schoolId: string;
      refreshedToken: string;
    },
  ) {
    super(message);
    this.name = "ZhixueClassMismatchError";
    this.discoveredClasses = opts.discoveredClasses;
    this.availableMonths = opts.availableMonths;
    this.schoolId = opts.schoolId;
    this.refreshedToken = opts.refreshedToken;
  }
}

const ZHIXUE_REPORT_PAGE_SIZE = 20;

export function isValidZhixueMonthScope(month: string): boolean {
  const m = String(month || "").trim();
  return m === "recent" || m === "term" || /^\d{4}-\d{2}$/u.test(m);
}

export function computeZhixueAcademicTerm(month: string): {
  academicYear: number;
  termName: string;
  fallbackYears: number[];
} {
  const effectiveMonth = /^\d{4}-\d{2}$/u.test(month)
    ? month
    : new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);
  const [year, monthNum] = effectiveMonth.split("-").map(Number);
  const safeYear = Number.isFinite(year) ? year : new Date().getUTCFullYear();
  const safeMonth = Number.isFinite(monthNum) ? monthNum : 9;
  const termName = safeMonth >= 9 || safeMonth <= 2 ? "第一学期" : "第二学期";
  // China school year: Sep-Dec belongs to `year` (第一学期), Jan-Feb belongs to `year - 1` (第一学期), Mar-Aug belongs to `year - 1` (第二学期)
  const academicYear = safeMonth >= 9 ? safeYear : safeYear - 1;
  const fallbackYears = academicYear === safeYear ? [safeYear - 1] : [safeYear];
  return { academicYear, termName, fallbackYears };
}

export function parseZhixueTimestampMs(rawValue: unknown): number {
  if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
    if (rawValue > 1e11) return rawValue;
    if (rawValue > 1e9) return rawValue * 1000;
    return 0;
  }
  const raw = String(rawValue || "").trim();
  if (!raw) return 0;
  if (/^\d{10,13}$/u.test(raw)) {
    const n = Number(raw);
    return raw.length === 10 ? n * 1000 : n;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/u.test(raw)
    ? raw.replace(/\s+/u, "T") + "+08:00"
    : raw;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

export function toZhixueBeijingMonth(rawDeployTime: unknown): string {
  const ms = parseZhixueTimestampMs(rawDeployTime);
  if (ms > 0) {
    return new Date(ms + 8 * 3600_000).toISOString().slice(0, 7);
  }
  const raw = String(rawDeployTime || "").trim();
  if (!raw) return "";
  const m = raw.match(/^(\d{4}-\d{2})/u);
  return m ? m[1] : "";
}

const ZHIXUE_ACTIVITY_TIME_KEYS = [
  "lastScanTime",
  "scanTime",
  "lastSubmitTime",
  "latestSubmitTime",
  "markingTime",
  "lastMarkingTime",
  "correctTime",
  "reportTime",
  "finishTime",
  "updateTime",
  "modifyTime",
  "homeworkUpdateTime",
  "endTime",
  "homeworkDeployTime",
  "createTime",
] as const;

export function extractZhixueReportActivity(
  rep: Record<string, unknown>,
  classRep?: Record<string, unknown>,
): {
  deployMs: number;
  deployMonth: string;
  activityMs: number;
  activityMonth: string;
  activityIso: string | null;
} {
  const deployMs = parseZhixueTimestampMs(rep.homeworkDeployTime ?? rep.createTime);
  const deployMonth = toZhixueBeijingMonth(rep.homeworkDeployTime ?? rep.createTime);
  let bestMs = deployMs;
  const sources = classRep ? [classRep, rep] : [rep];
  for (const src of sources) {
    for (const k of ZHIXUE_ACTIVITY_TIME_KEYS) {
      const ms = parseZhixueTimestampMs(src[k]);
      if (ms > bestMs) bestMs = ms;
    }
  }
  const activityMonth = bestMs > 0
    ? new Date(bestMs + 8 * 3600_000).toISOString().slice(0, 7)
    : deployMonth;
  const activityIso = bestMs > 0 ? new Date(bestMs).toISOString() : null;
  return { deployMs, deployMonth, activityMs: bestMs, activityMonth, activityIso };
}

export function computeZhixueTotalPages(
  first: Record<string, unknown>,
  pageSize = ZHIXUE_REPORT_PAGE_SIZE,
  maxPages = 10,
): number {
  const reportedPages = Number(first.totalPages || 0);
  const totalElements = Number(first.totalElements || 0);
  const derivedPages = totalElements > 0 ? Math.ceil(totalElements / pageSize) : 0;
  return Math.min(maxPages, Math.max(1, Number.isFinite(reportedPages) ? reportedPages : 0, derivedPages));
}

function parseChineseSmallInt(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/u.test(s)) return Number.parseInt(s, 10);
  const digits: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  if (s === "十") return 10;
  if (s.startsWith("十")) {
    const ones = digits[s.slice(1)] ?? NaN;
    return Number.isFinite(ones) ? 10 + ones : null;
  }
  if (s.endsWith("十")) {
    const tens = digits[s.slice(0, -1)] ?? NaN;
    return Number.isFinite(tens) ? tens * 10 : null;
  }
  if (s.includes("十")) {
    const [a, b] = s.split("十");
    const tens = digits[a] ?? NaN;
    const ones = digits[b] ?? NaN;
    return Number.isFinite(tens) && Number.isFinite(ones) ? tens * 10 + ones : null;
  }
  return digits[s] ?? null;
}

export function parseZhixueClassHint(raw: string): {
  compact: string;
  gradeNum: number | null;
  classNum: number | null;
} {
  const ascii = String(raw || "")
    .replace(/[０-９]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[（）()【】\[\]\s·\-—_]+/gu, "")
    .trim();
  if (!ascii) return { compact: "", gradeNum: null, classNum: null };

  // 1. 3-digit grade+class code: e.g. "703班" / "703" / "812班"
  const threeDigit = ascii.match(/^([1-9])(\d{2})班?$/u);
  if (threeDigit) {
    const g = Number.parseInt(threeDigit[1], 10);
    const c = Number.parseInt(threeDigit[2], 10);
    if (c > 0 && c <= 99) {
      return { compact: ascii, gradeNum: g, classNum: c };
    }
  }

  let gradeNum: number | null = null;
  let rest = ascii;

  const jrMap: Record<string, number> = { 初一: 7, 初二: 8, 初三: 9, 高一: 10, 高二: 11, 高三: 12 };
  for (const [prefix, gNum] of Object.entries(jrMap)) {
    if (rest.startsWith(prefix)) {
      gradeNum = gNum;
      rest = rest.slice(prefix.length);
      break;
    }
  }
  if (gradeNum === null) {
    const gradeMatch = rest.match(/^([一二三四五六七八九十\d]+)年级/u);
    if (gradeMatch) {
      gradeNum = parseChineseSmallInt(gradeMatch[1]);
      rest = rest.slice(gradeMatch[0].length);
    } else {
      const shortGrade = rest.match(/^([七八九])([一二三四五六七八九十\d]+)班$/u);
      if (shortGrade) {
        gradeNum = parseChineseSmallInt(shortGrade[1]);
        rest = `${shortGrade[2]}班`;
      }
    }
  }

  let classNum: number | null = null;
  const clsMatch = rest.match(/^([一二三四五六七八九十两\d]+)班?$/u);
  if (clsMatch) {
    const parsed = parseChineseSmallInt(clsMatch[1]);
    if (parsed !== null && parsed > 0 && parsed <= 99) {
      classNum = parsed;
    }
  }
  return { compact: ascii, gradeNum, classNum };
}

export function matchZhixueClass(
  targetClassName: string,
  discoveredClasses: ZhixueDiscoveredClass[],
  targetClassId?: string,
): ZhixueDiscoveredClass | null {
  if (!discoveredClasses.length) return null;
  const cleanName = (targetClassName || "").trim();
  const cleanId = (targetClassId || "").trim();

  if (!cleanName) {
    if (cleanId) {
      const byId = discoveredClasses.find((c) => c.classId === cleanId);
      if (byId) return byId;
    }
    return discoveredClasses[0];
  }

  // 1. Exact trimmed match
  const exact = discoveredClasses.find((c) => c.className.trim() === cleanName);
  if (exact) return exact;

  // 2. Compact (whitespace/punctuation stripped) match
  const targetHint = parseZhixueClassHint(cleanName);
  const compactMatch = discoveredClasses.find(
    (c) => parseZhixueClassHint(c.className).compact === targetHint.compact,
  );
  if (compactMatch) return compactMatch;

  // 3. Semantic class number (+ optional grade) match: "703 班" / "七年级 3 班" / "3" -> "3班"
  if (targetHint.classNum !== null) {
    const sameClassNum = discoveredClasses.filter((c) => {
      const ch = parseZhixueClassHint(c.className);
      return ch.classNum === targetHint.classNum;
    });
    if (sameClassNum.length === 1) {
      const candidate = sameClassNum[0];
      const candGrade = candidate.gradeCode ? Number.parseInt(candidate.gradeCode, 10) : parseZhixueClassHint(candidate.className).gradeNum;
      if (targetHint.gradeNum === null || !Number.isFinite(candGrade) || candGrade === targetHint.gradeNum) {
        return candidate;
      }
    } else if (sameClassNum.length > 1 && targetHint.gradeNum !== null) {
      const gradeFiltered = sameClassNum.filter((c) => {
        const gCode = c.gradeCode ? Number.parseInt(c.gradeCode, 10) : parseZhixueClassHint(c.className).gradeNum;
        return Number.isFinite(gCode) && gCode === targetHint.gradeNum;
      });
      if (gradeFiltered.length === 1) return gradeFiltered[0];
    }
  }

  return null;
}

async function runBatched<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const chunk = await Promise.all(slice.map(worker));
    out.push(...chunk);
  }
  return out;
}

function collectDiscoveredClassesAndMonths(reports: Array<Record<string, unknown>>): {
  discoveredClasses: ZhixueDiscoveredClass[];
  availableMonths: string[];
} {
  const classMap = new Map<string, ZhixueDiscoveredClass>();
  const monthSet = new Set<string>();
  for (const rep of reports) {
    const act = extractZhixueReportActivity(rep);
    if (/^\d{4}-\d{2}$/u.test(act.deployMonth)) monthSet.add(act.deployMonth);
    if (/^\d{4}-\d{2}$/u.test(act.activityMonth)) monthSet.add(act.activityMonth);
    const repGrade = typeof rep.gradeCode === "string" && rep.gradeCode.trim() ? rep.gradeCode.trim() : null;
    const list = Array.isArray(rep.classReportList) ? rep.classReportList : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const c = item as Record<string, unknown>;
      const clsAct = extractZhixueReportActivity(rep, c);
      if (/^\d{4}-\d{2}$/u.test(clsAct.activityMonth)) monthSet.add(clsAct.activityMonth);
      const cid = String(c.classId || "").trim();
      const cname = String(c.className || "").trim();
      if (cid && cname && !classMap.has(cid)) {
        classMap.set(cid, { classId: cid, className: cname, gradeCode: repGrade });
      }
    }
  }
  const discoveredClasses = [...classMap.values()].sort((a, b) => {
    const na = parseZhixueClassHint(a.className).classNum ?? 999;
    const nb = parseZhixueClassHint(b.className).classNum ?? 999;
    if (na !== nb) return na - nb;
    return a.className.localeCompare(b.className, "zh-CN");
  });
  const availableMonths = [...monthSet].sort((a, b) => b.localeCompare(a));
  return { discoveredClasses, availableMonths };
}

async function fetchZhixueTeacherReportList(opts: {
  token: string;
  cookieHeader: string;
  schoolId: string;
  phaseCode: string;
  subjectCode: string;
  gradeCode: string;
  month: string;
  maxPages?: number;
}): Promise<{
  reports: Array<Record<string, unknown>>;
  discoveredClasses: ZhixueDiscoveredClass[];
  availableMonths: string[];
  resolvedSchoolId: string;
  resolvedGradeCode: string;
}> {
  const listUrl = "https://gece.zhixue.com/api-platform-report/report/list/teacher";
  const { academicYear, termName, fallbackYears } = computeZhixueAcademicTerm(opts.month);
  const maxPages = opts.maxPages ?? 15;

  const basePayload = {
    title: "",
    phaseCode: opts.phaseCode,
    subjectCode: opts.subjectCode,
    gradeCode: opts.gradeCode,
    fromSource: "web",
    page: 1,
    size: ZHIXUE_REPORT_PAGE_SIZE,
    orderBy: 2,
    order: "desc",
    hwTag: "",
    hwQueryType: null,
    classId: null,
    token: opts.token,
  };

  // Probe cascade: screenClassType "" covers both 行政班(1) & 教学班(2); fallback cleanly across schoolId / year / term
  const candidates: Array<Record<string, unknown>> = [
    { schoolId: opts.schoolId, academicYear, termName, screenClassType: "" },
    ...(opts.schoolId ? [{ schoolId: "", academicYear, termName, screenClassType: "" }] : []),
    { schoolId: opts.schoolId, academicYear, termName, screenClassType: "1" },
    { schoolId: opts.schoolId, academicYear, termName, screenClassType: "2" },
    ...fallbackYears.map((fy) => ({ schoolId: "", academicYear: fy, termName, screenClassType: "" })),
    { schoolId: "", academicYear, termName: "", screenClassType: "" },
  ];

  let winningQuery: Record<string, unknown> = { ...basePayload, ...candidates[0] };
  let first: Record<string, unknown> = {};
  let reports: Array<Record<string, unknown>> = [];

  for (const overrides of candidates) {
    const query = { ...basePayload, ...overrides };
    const res = await zhixuePostJson(listUrl, query, opts.token, opts.cookieHeader);
    const content = Array.isArray(res.content) ? (res.content as Array<Record<string, unknown>>) : [];
    if (content.length > 0) {
      winningQuery = query;
      first = res;
      reports = [...content];
      break;
    }
  }

  if (reports.length > 0 && maxPages > 1) {
    const totalPages = computeZhixueTotalPages(first, ZHIXUE_REPORT_PAGE_SIZE, maxPages);
    for (let p = 2; p <= totalPages; p += 1) {
      if (reports.length < (p - 1) * ZHIXUE_REPORT_PAGE_SIZE) break;
      const pageRes = await zhixuePostJson(listUrl, { ...winningQuery, page: p }, opts.token, opts.cookieHeader);
      const pageContent = Array.isArray(pageRes.content) ? (pageRes.content as Array<Record<string, unknown>>) : [];
      if (pageContent.length === 0) break;
      reports.push(...pageContent);
      if (pageContent.length < ZHIXUE_REPORT_PAGE_SIZE) break;
    }
  }

  // Secondary sort pass (orderBy: 1 = recent update/scan activity on Zhixue) so homework created
  // in September/October but newly scanned in December is always captured even on very large lists.
  if (reports.length > 0 && maxPages >= 3) {
    const byHwId = new Map<string, Record<string, unknown>>();
    for (const r of reports) {
      const hid = String(r.homeworkId || "").trim();
      if (hid) byHwId.set(hid, r);
    }
    try {
      for (let p = 1; p <= 3; p += 1) {
        const altRes = await zhixuePostJson(
          listUrl,
          { ...winningQuery, orderBy: 1, order: "desc", page: p },
          opts.token,
          opts.cookieHeader,
        );
        const altContent = Array.isArray(altRes.content) ? (altRes.content as Array<Record<string, unknown>>) : [];
        if (altContent.length === 0) break;
        for (const item of altContent) {
          const hid = String(item.homeworkId || "").trim();
          if (hid && !byHwId.has(hid)) {
            byHwId.set(hid, item);
            reports.push(item);
          }
        }
        if (altContent.length < ZHIXUE_REPORT_PAGE_SIZE) break;
      }
    } catch {
      // Non-fatal: primary orderBy=2 list already covers up to 300 reports in this term
    }
  }

  const { discoveredClasses, availableMonths } = collectDiscoveredClassesAndMonths(reports);
  const sample0 = reports[0] || {};
  const resolvedSchoolId = String(sample0.schoolId || opts.schoolId || "").trim();
  const resolvedGradeCode = String(sample0.gradeCode || opts.gradeCode || "").trim();

  return {
    reports,
    discoveredClasses,
    availableMonths,
    resolvedSchoolId,
    resolvedGradeCode,
  };
}

export async function probeZhixueClassesHttp(params: {
  token: string;
  cookieHeader?: string;
  schoolId?: string;
  subjectCode?: string;
  phaseCode?: string;
  month?: string;
}): Promise<{
  discoveredClasses: ZhixueDiscoveredClass[];
  availableMonths: string[];
  schoolId: string;
  gradeCode: string;
}> {
  const bjMonth = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);
  const res = await fetchZhixueTeacherReportList({
    token: params.token,
    cookieHeader: (params.cookieHeader || "").trim(),
    schoolId: (params.schoolId || "").trim(),
    phaseCode: (params.phaseCode || "04").trim(),
    subjectCode: (params.subjectCode || "02").trim(),
    gradeCode: "",
    month: params.month || bjMonth,
    maxPages: 6,
  });
  return {
    discoveredClasses: res.discoveredClasses,
    availableMonths: res.availableMonths,
    schoolId: res.resolvedSchoolId,
    gradeCode: res.resolvedGradeCode,
  };
}

export async function syncZhixueMonthFromCloud(params: {
  creds: ZhixueStoredCredentials;
  month: string;
  className?: string;
  subjectCode?: string;
  phaseCode?: string;
  gradeCode?: string;
  schoolId?: string;
  classId?: string;
}): Promise<{
  snapshot: ZhixueCanonicalSnapshot;
  refreshedToken: string;
  discoveredClasses: ZhixueDiscoveredClass[];
  availableMonths: string[];
  schoolId: string;
  gradeCode: string;
}> {
  const { creds, month } = params;
  if (!isValidZhixueMonthScope(month)) {
    throw new Error("同步范围需为 recent（最新扫描）、term（本学期全部）或 YYYY-MM（例如 2026-10）");
  }
  const verify = await verifyZhixueCredentialsHttp({
    token: creds.token,
    cookieHeader: creds.cookieHeader,
  });
  if (!verify.ok || !verify.token) {
    throw new Error(`NEEDS_LOGIN:${verify.error || "智学网登录态已过期，请重新登录。"}`);
  }

  const token = verify.token;
  const cookieHeader = (creds.cookieHeader || "").trim();
  const initialSchoolId = (params.schoolId || creds.schoolId || verify.schoolId || "").trim();
  const subjectCode = (params.subjectCode || creds.subjectCode || "02").trim();
  const phaseCode = (params.phaseCode || creds.phaseCode || "04").trim();
  const gradeCode = (params.gradeCode || creds.gradeCode || "").trim();
  const targetClassName = (params.className ?? creds.className ?? "").trim();
  const targetClassId = (params.classId ?? "").trim();

  const fetched = await fetchZhixueTeacherReportList({
    token,
    cookieHeader,
    schoolId: initialSchoolId,
    phaseCode,
    subjectCode,
    gradeCode,
    month,
    maxPages: 15,
  });

  const { reports, discoveredClasses, availableMonths } = fetched;
  const schoolId = fetched.resolvedSchoolId || initialSchoolId;
  const effectiveGradeCode = fetched.resolvedGradeCode || gradeCode;

  if (discoveredClasses.length === 0) {
    throw new Error("智学网本学期暂未查到班级作业记录，请确认学段/学科选择是否正确。");
  }

  const matchedClass = matchZhixueClass(targetClassName, discoveredClasses, targetClassId || creds.classId);
  if (!matchedClass) {
    const classListLabel = discoveredClasses.map((c) => c.className).join("、");
    throw new ZhixueClassMismatchError(
      `智学网未找到「${targetClassName}」，当前查到你的执教班级为：${classListLabel}。请直接点选班级标签后重试。`,
      {
        discoveredClasses,
        availableMonths,
        schoolId,
        refreshedToken: token,
      },
    );
  }

  const effectiveClassName = matchedClass.className;
  const resolvedClassId = matchedClass.classId;

  const findClassRep = (rep: Record<string, unknown>): Record<string, unknown> | undefined => {
    const list = Array.isArray(rep.classReportList) ? rep.classReportList : [];
    return list.find((item) => {
      if (!item || typeof item !== "object") return false;
      const c = item as Record<string, unknown>;
      const cid = String(c.classId || "").trim();
      const cname = String(c.className || "").trim();
      return (resolvedClassId && cid === resolvedClassId) || cname === effectiveClassName;
    }) as Record<string, unknown> | undefined;
  };

  const classMatchedReports = reports
    .map((rep) => {
      const classRep = findClassRep(rep);
      if (!classRep) return null;
      const activity = extractZhixueReportActivity(rep, classRep);
      const submitNum = toNumeric(classRep.submitNum) ?? 0;
      return { rep, classRep, activity, submitNum };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  let targetEntries: typeof classMatchedReports;
  if (month === "recent") {
    // Capture ALL recently scanned/submitted homework across the entire semester — including papers
    // deployed back in Sep/Oct that were only taken & scanned recently!
    const withSubmissions = classMatchedReports.filter((x) => x.submitNum > 0);
    const pool = withSubmissions.length > 0 ? withSubmissions : classMatchedReports;
    targetEntries = [...pool]
      .sort((a, b) => (b.activity.activityMs || b.activity.deployMs) - (a.activity.activityMs || a.activity.deployMs))
      .slice(0, 25);
  } else if (month === "term") {
    targetEntries = [...classMatchedReports]
      .sort((a, b) => {
        const aHas = a.submitNum > 0 ? 1 : 0;
        const bHas = b.submitNum > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return (b.activity.activityMs || b.activity.deployMs) - (a.activity.activityMs || a.activity.deployMs);
      })
      .slice(0, 35);
  } else {
    // Match by EITHER deploy month OR recent scan/update activity month!
    targetEntries = classMatchedReports
      .filter((x) => x.activity.deployMonth === month || x.activity.activityMonth === month)
      .sort((a, b) => (b.activity.activityMs || b.activity.deployMs) - (a.activity.activityMs || a.activity.deployMs));
  }

  const targetReports = targetEntries.map((x) => x.rep);

  if (targetReports.length === 0) {
    const classMonths = [...new Set(
      classMatchedReports.flatMap((x) => [x.activity.deployMonth, x.activity.activityMonth])
        .filter((m) => /^\d{4}-\d{2}$/u.test(m)),
    )].sort((a, b) => b.localeCompare(a));
    return {
      refreshedToken: token,
      discoveredClasses,
      availableMonths: classMonths.length ? classMonths : availableMonths,
      schoolId,
      gradeCode: effectiveGradeCode,
      snapshot: {
        version: 1,
        syncedAt: new Date().toISOString(),
        month,
        source: "cloud",
        completeness: "empty",
        config: {
          className: effectiveClassName,
          subjectCode,
          phaseCode,
          gradeCode: effectiveGradeCode || null,
          schoolId,
          classId: resolvedClassId || null,
        },
        reports: [],
        students: [],
        weakPoints: [],
      },
    };
  }

  const studentsById = new Map<string, ZhixueStudentSummary>();
  const kpAgg = new Map<
    string,
    { name: string; rates: number[]; gradeRates: number[]; unMasterSum: number; hwCount: number }
  >();

  const boundedReports = targetReports.slice(0, 35);
  const reportSummaries = await runBatched(boundedReports, 4, async (rep): Promise<ZhixueReportSummary> => {
    const classRep = findClassRep(rep) || {};
    const hwId = String(rep.homeworkId || "");
    const title = String(rep.title || "未命名作业");
    const deployedAt = typeof rep.homeworkDeployTime === "string" ? rep.homeworkDeployTime : null;

    const studentRows: Array<Record<string, unknown>> = [];
    let pageIndex = 1;
    while (pageIndex <= 10) {
      const stuRes = await zhixuePostJson(
        "https://gece.zhixue.com/api-platform-report/report/teacherStudent/getStudentListV4",
        {
          homeworkId: hwId,
          classId: resolvedClassId,
          pageIndex,
          pageSize: 100,
          orderBy: "scoreRate",
          orderDirection: "DESC",
          userInfo: "",
          isPyj: false,
          isThird: false,
          scoreType: 1,
          token,
        },
        token,
        cookieHeader,
      );
      const list = Array.isArray(stuRes.list) ? (stuRes.list as Array<Record<string, unknown>>) : [];
      studentRows.push(...list);
      const total = Number(stuRes.total ?? stuRes.totalCount ?? stuRes.totalNum);
      if (list.length < 100 || (Number.isFinite(total) && studentRows.length >= total)) break;
      pageIndex += 1;
    }

    const mappedRows = studentRows.map((st, idx) => {
      const name = typeof st.studentName === "string" ? st.studentName.trim() : "";
      const info = st.studentInfo && typeof st.studentInfo === "object"
        ? (st.studentInfo as Record<string, unknown>)
        : {};
      const studentId = String(st.studentId ?? st.id ?? info.studentId ?? `${name || "stu"}#${idx}`);
      const scoreRate = toNumeric(st.scoreRate);
      const score = toNumeric(st.score);
      const classRank = toNumeric(st.classRank);
      if (name) {
        const cur = studentsById.get(studentId) || {
          studentId,
          name,
          averageScoreRate: null,
          records: [],
        };
        cur.records.push({
          homeworkId: hwId,
          title,
          deployedAt,
          score,
          scoreRate,
          classRank,
        });
        studentsById.set(studentId, cur);
      }
      return { studentId, name: name || null, score, scoreRate, classRank };
    });

    return {
      homeworkId: hwId,
      title,
      deployedAt,
      classReport: {
        submitNum: toNumeric(classRep.submitNum),
        totalNum: toNumeric(classRep.totalStuNum ?? classRep.totalNum),
        score: toNumeric(classRep.scoreRate ?? classRep.score),
      },
      students: mappedRows,
    };
  });

  // Enrich real classroom knowledge-point weaknesses from up to 12 most recent reports (fast parallel batches)
  await runBatched(boundedReports.slice(0, 12), 4, async (rep) => {
    const hwId = String(rep.homeworkId || "");
    if (!hwId || !resolvedClassId) return;
    try {
      const kpRes = await zhixuePostJson(
        "https://gece.zhixue.com/api-platform-report/report/class/getClasKnowledgeAndHistoryAnalysis",
        {
          homeworkId: hwId,
          classId: resolvedClassId,
          isPyj: false,
          isThird: false,
          scoreType: 1,
          hwType: 1,
          istId: "",
          token,
        },
        token,
        cookieHeader,
      );
      const kList = Array.isArray(kpRes.knowledgeList) ? (kpRes.knowledgeList as Array<Record<string, unknown>>) : [];
      for (const kp of kList) {
        const name = String(kp.knowledgeName || "").trim();
        if (!name) continue;
        const views = Array.isArray(kp.classKnowledgeViewDTOList)
          ? (kp.classKnowledgeViewDTOList as Array<Record<string, unknown>>)
          : [];
        const clsView = views.find((v) => String(v.classId || "") === resolvedClassId) || views[0];
        const clsRate = normalizeScoreRatePct(toNumeric(clsView?.knowledgeScoreRate ?? kp.knowledgeScoreRate));
        if (clsRate === null) continue;
        const gRate = normalizeScoreRatePct(toNumeric(kp.gradeScoreRate));
        const unMaster = toNumeric(clsView?.unMasterNum ?? kp.unMasterNum) ?? 0;
        const entry = kpAgg.get(name) || { name, rates: [], gradeRates: [], unMasterSum: 0, hwCount: 0 };
        entry.rates.push(clsRate);
        if (gRate !== null) entry.gradeRates.push(gRate);
        entry.unMasterSum += Math.max(0, Math.round(unMaster));
        entry.hwCount += 1;
        kpAgg.set(name, entry);
      }
    } catch {
      // Non-fatal: report summary still succeeds without knowledge enrichment
    }
  });

  let studentsSummary: ZhixueStudentSummary[] = [...studentsById.values()].map((s) => {
    const rates = s.records
      .map((r) => normalizeScoreRatePct(r.scoreRate))
      .filter((v): v is number => v !== null);
    const avg = rates.length ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10 : null;
    return { ...s, averageScoreRate: avg };
  });

  let knowledgeWeakPoints: ZhixueWeakPointItem[] = [...kpAgg.values()]
    .map((k) => {
      const avg = Math.round((k.rates.reduce((a, b) => a + b, 0) / k.rates.length) * 10) / 10;
      const gAvg = k.gradeRates.length
        ? Math.round((k.gradeRates.reduce((a, b) => a + b, 0) / k.gradeRates.length) * 10) / 10
        : null;
      return {
        title: k.name,
        topic: gAvg !== null ? `年级均分率 ${gAvg}% · 涉及 ${k.hwCount} 次作业` : `涉及 ${k.hwCount} 次作业`,
        avgScoreRate: avg,
        errorRate: Math.round(Math.max(0, 100 - avg) * 10) / 10,
        lowCount: Math.round(k.unMasterSum / Math.max(1, k.hwCount)),
        sampleStudents: [],
      };
    })
    .sort((a, b) => (a.avgScoreRate ?? 100) - (b.avgScoreRate ?? 100))
    .slice(0, 12);

  // If homework papers in this month are unscanned (0 students) or lack knowledge stats, enrich from api-supervise-ali (covers monthly exams + precision teaching!)
  if ((studentsSummary.length === 0 || knowledgeWeakPoints.length === 0) && resolvedClassId && schoolId) {
    try {
      const prec = await fetchZhixuePrecisionMonthData({
        token,
        cookieHeader,
        month,
        schoolId,
        gradeCode: effectiveGradeCode || "07",
        classId: resolvedClassId,
        subjectCode,
        phaseCode,
        includePerStudentMap: false,
        sampleClassKnowledge: knowledgeWeakPoints.length === 0,
      });
      if (studentsSummary.length === 0 && prec.students.length > 0) {
        studentsSummary = prec.students.map((st) => ({
          studentId: st.studentId,
          name: st.studentName,
          averageScoreRate: st.scoreRate,
          records: prec.practices.slice(0, 4).map((p) => ({
            homeworkId: p.hwId,
            title: p.hwTitle,
            deployedAt: p.hwCreateTime,
            score: null,
            scoreRate: st.scoreRate,
            classRank: null,
          })),
        }));
      }
      if (knowledgeWeakPoints.length === 0 && prec.classWeakPoints.length > 0) {
        knowledgeWeakPoints = prec.classWeakPoints;
      }
    } catch {
      // Non-fatal: keep base homework reports
    }
  }

  const weakPoints = knowledgeWeakPoints.length > 0
    ? knowledgeWeakPoints
    : computeWeakPointsFromReports(reportSummaries);

  return {
    refreshedToken: token,
    discoveredClasses,
    availableMonths,
    schoolId,
    gradeCode: effectiveGradeCode,
    snapshot: {
      version: 1,
      syncedAt: new Date().toISOString(),
      month,
      source: "cloud",
      completeness: knowledgeWeakPoints.length > 0 ? "knowledge_enriched" : "base_performance",
      config: {
        className: effectiveClassName,
        subjectCode,
        phaseCode,
        gradeCode: effectiveGradeCode || null,
        schoolId,
        classId: resolvedClassId || null,
      },
      reports: reportSummaries,
      students: studentsSummary,
      weakPoints,
    },
  };
}

export interface ZhixueKnowledgeNode {
  name: string;
  code: string;
  level: string;
  scoreRate: number;
  answerCount: number;
  classScoreRate: number | null;
  parentName: string | null;
}

export interface ZhixueStudentKnowledgeProfile {
  studentId: string;
  studentName: string;
  scoreRate: number | null;
  submissionRate: number | null;
  unsubmittedCount: number | null;
  weakNodes: ZhixueKnowledgeNode[];
  strongNodes: ZhixueKnowledgeNode[];
  totalTestedNodes: number;
}

export interface ZhixuePrecisionMonthResult {
  month: string;
  practices: Array<{ hwId: string; hwTitle: string; hwCreateTime: string | null; type: string }>;
  students: ZhixueStudentKnowledgeProfile[];
  classWeakPoints: ZhixueWeakPointItem[];
}

function walkKnowledgeTree(node: unknown, parentName: string | null, out: ZhixueKnowledgeNode[]): void {
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  const srObj = n.knowledgeScoreRate && typeof n.knowledgeScoreRate === "object"
    ? (n.knowledgeScoreRate as Record<string, unknown>)
    : null;
  const scoreVal = normalizeScoreRatePct(toNumeric(srObj?.value));
  const ansObj = n.answerTopicNum && typeof n.answerTopicNum === "object"
    ? (n.answerTopicNum as Record<string, unknown>)
    : null;
  const ansCount = Math.max(0, Math.round(toNumeric(ansObj?.value) ?? 0));
  const clsObj = n.classScoreRate && typeof n.classScoreRate === "object"
    ? (n.classScoreRate as Record<string, unknown>)
    : null;
  const clsRate = normalizeScoreRatePct(toNumeric(clsObj?.value));
  const name = String(n.knowledgeName || "").trim();
  const code = String(n.knowledgeCode || "").trim();
  const level = String(n.knowledgeLevel || "").trim();

  if (name && scoreVal !== null) {
    out.push({
      name,
      code,
      level,
      scoreRate: scoreVal,
      answerCount: ansCount,
      classScoreRate: clsRate,
      parentName,
    });
  }
  const children = Array.isArray(n.childList) ? n.childList : [];
  for (const ch of children) {
    walkKnowledgeTree(ch, name || parentName, out);
  }
}

export async function fetchZhixuePrecisionMonthData(params: {
  token: string;
  cookieHeader?: string;
  month: string;
  schoolId: string;
  gradeCode: string;
  classId: string;
  subjectCode: string;
  phaseCode: string;
  includePerStudentMap?: boolean;
  sampleClassKnowledge?: boolean;
  maxStudents?: number;
}): Promise<ZhixuePrecisionMonthResult> {
  const [y, m] = params.month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const pbase = {
    year: String(y),
    dateValue: `${params.month}-01,${params.month}-${String(lastDay).padStart(2, "0")}`,
    dateType: "month",
    schoolId: params.schoolId,
    startDate: "",
    endDate: "",
    gradeCode: params.gradeCode || "07",
    classId: params.classId,
    subjectCode: params.subjectCode || "02",
    phaseCode: params.phaseCode || "04",
  };
  const cookieHeader = (params.cookieHeader || "").trim();

  const practiceRaw = await zhixuePostJson(
    "https://gece.zhixue.com/api-supervise-ali/v3/common/getPractice",
    pbase,
    params.token,
    cookieHeader,
  );
  const practiceArr = Array.isArray(practiceRaw)
    ? (practiceRaw as Array<Record<string, unknown>>)
    : Array.isArray(practiceRaw.result)
      ? (practiceRaw.result as Array<Record<string, unknown>>)
      : [];
  const practices = practiceArr
    .map((t) => ({
      hwId: String(t.hwId || "").trim(),
      hwTitle: String(t.hwTitle || "练习/考试").trim(),
      hwCreateTime: typeof t.hwCreateTime === "string" ? t.hwCreateTime : null,
      type: String(t.type || "homework").trim(),
    }))
    .filter((p) => Boolean(p.hwId));

  if (practices.length === 0) {
    return { month: params.month, practices: [], students: [], classWeakPoints: [] };
  }

  const businessReqList = practices.map((p) => ({ resourceType: p.type, businessId: p.hwId }));
  const stuRes = await zhixuePostJson(
    "https://gece.zhixue.com/api-supervise-ali/v3/student/performance/getStudentList",
    { ...pbase, businessReqList, pageIndex: 1, pageSize: 200 },
    params.token,
    cookieHeader,
  );
  const pageData = stuRes.pageData && typeof stuRes.pageData === "object"
    ? (stuRes.pageData as Record<string, unknown>)
    : stuRes;
  const rawList = Array.isArray(pageData.list) ? (pageData.list as Array<Record<string, unknown>>) : [];

  const baseStudents: ZhixueStudentKnowledgeProfile[] = rawList
    .map((item) => {
      const sInfo = item.studentInfo && typeof item.studentInfo === "object"
        ? (item.studentInfo as Record<string, unknown>)
        : {};
      const hwInfo = item.homeworkInfo && typeof item.homeworkInfo === "object"
        ? (item.homeworkInfo as Record<string, unknown>)
        : {};
      const exInfo = item.examInfo && typeof item.examInfo === "object"
        ? (item.examInfo as Record<string, unknown>)
        : {};
      const studentId = String(sInfo.studentId || "").trim();
      const studentName = String(sInfo.studentName || "").trim();
      const rateCandidates = [
        normalizeScoreRatePct(toNumeric(hwInfo.scoreRate ?? hwInfo.avgScoreRate)),
        normalizeScoreRatePct(toNumeric(exInfo.scoreRate ?? exInfo.avgScoreRate)),
      ].filter((v): v is number => v !== null);
      const scoreRate = rateCandidates.length > 0
        ? Math.round((rateCandidates.reduce((a, b) => a + b, 0) / rateCandidates.length) * 10) / 10
        : null;
      return {
        studentId,
        studentName,
        scoreRate,
        submissionRate: normalizeScoreRatePct(toNumeric(hwInfo.submissionRate)),
        unsubmittedCount: toNumeric(hwInfo.unsubmittedCount),
        weakNodes: [],
        strongNodes: [],
        totalTestedNodes: 0,
      };
    })
    .filter((s) => Boolean(s.studentId && s.studentName));

  const classKpMap = new Map<string, { name: string; parent: string | null; classRate: number; lowCount: number }>();

  const targets = params.includePerStudentMap
    ? baseStudents.slice(0, params.maxStudents ?? 60)
    : params.sampleClassKnowledge
      ? baseStudents.slice(0, 1)
      : [];

  if (targets.length > 0) {
    await runBatched(targets, 8, async (st) => {
      try {
        const tree = await zhixuePostJson(
          "https://gece.zhixue.com/api-supervise-ali/student/learning/queryKnowledgeMap",
          { ...pbase, businessReqList, studentId: st.studentId },
          params.token,
          cookieHeader,
        );
        const allNodes: ZhixueKnowledgeNode[] = [];
        walkKnowledgeTree(tree, null, allNodes);
        const concrete = allNodes.filter((n) => (n.level === "3" || n.level === "4") && n.answerCount >= 1);
        const effective = concrete.length > 0 ? concrete : allNodes.filter((n) => n.level === "2" && n.answerCount >= 1);
        st.totalTestedNodes = effective.length;
        const sortedAsc = [...effective].sort((a, b) => a.scoreRate - b.scoreRate);
        st.weakNodes = sortedAsc.filter((n) => n.scoreRate < 75).slice(0, 5);
        if (st.weakNodes.length === 0) st.weakNodes = sortedAsc.slice(0, 3);
        st.strongNodes = [...effective].sort((a, b) => b.scoreRate - a.scoreRate).filter((n) => n.scoreRate >= 85).slice(0, 3);

        // If student overall scoreRate wasn't in summary row, derive from tested nodes cleanly
        if (st.scoreRate === null && effective.length > 0) {
          st.scoreRate = Math.round(
            (effective.reduce((acc, n) => acc + n.scoreRate, 0) / effective.length) * 10,
          ) / 10;
        }

        for (const n of effective) {
          const cRate = n.classScoreRate ?? n.scoreRate;
          const prev = classKpMap.get(n.name);
          if (!prev) {
            classKpMap.set(n.name, {
              name: n.name,
              parent: n.parentName,
              classRate: cRate,
              lowCount: n.scoreRate < 65 ? 1 : 0,
            });
          } else if (n.scoreRate < 65) {
            prev.lowCount += 1;
          }
        }
      } catch {
        // Non-fatal for individual student timeout
      }
    });
  }

  const classWeakPoints: ZhixueWeakPointItem[] = [...classKpMap.values()]
    .map((k) => ({
      title: k.name,
      topic: k.parent ? `所属模块：${k.parent}` : "精准教学知识图谱",
      avgScoreRate: Math.round(k.classRate * 10) / 10,
      errorRate: Math.round(Math.max(0, 100 - k.classRate) * 10) / 10,
      lowCount: k.lowCount,
      sampleStudents: [],
    }))
    .sort((a, b) => (a.avgScoreRate ?? 100) - (b.avgScoreRate ?? 100))
    .slice(0, 12);

  return {
    month: params.month,
    practices,
    students: baseStudents,
    classWeakPoints,
  };
}

export function buildZhixueMonthlyReportMarkdown(params: {
  className: string;
  subjectName: string;
  month: string;
  analytics: ReturnType<typeof buildZhixueClassAnalytics>;
  precision?: ZhixuePrecisionMonthResult | null;
}): string {
  const { className, subjectName, month, analytics, precision } = params;
  const totalStudents = analytics.students_count || precision?.students.length || 0;
  const avgStr = analytics.avg_score_rate !== null && analytics.avg_score_rate !== undefined
    ? `${analytics.avg_score_rate}%`
    : "—";
  const practiceCount = precision?.practices.length ?? 0;

  const lines: string[] = [
    `# ${className} ${month} ${subjectName}月度学情总报`,
    "",
    `> 数据来源：智学网云端直连 · 统计作业 ${analytics.reports_count} 份${practiceCount > 0 ? ` · 精准教学作业/考试任务 ${practiceCount} 项` : ""} · 覆盖学生 ${totalStudents} 人`,
    "",
    "## 一、班级整体表现与四分层分布",
    "",
    "| 指标 | 数值 | 说明 |",
    "| --- | --- | --- |",
    `| 班级月均得分率 | **${avgStr}** | 综合本月已批阅作业/测验 |`,
    `| 优秀（≥85%） | ${analytics.tiers.excellent_85_plus} 人 | 可推进拓展拔高与变式压轴 |`,
    `| 良好（70%–84%） | ${analytics.tiers.good_70_84} 人 | 重点消除中档题审题与步骤丢分 |`,
    `| 及格（60%–69%） | ${analytics.tiers.pass_60_69} 人 | 需强化基础题型通法过关 |`,
    `| 重点关注（<60%） | ${analytics.tiers.attention_under_60} 人 | 建议优先面批与基础概念补漏 |`,
    "",
  ];

  const mergedWeak = (analytics.weak_points && analytics.weak_points.length > 0)
    ? analytics.weak_points
    : (precision?.classWeakPoints ?? []);
  if (mergedWeak.length > 0) {
    lines.push("## 二、全班高频薄弱知识点排行", "");
    lines.push("| 排名 | 薄弱知识点 | 班级掌握率 | 参考/来源 |");
    lines.push("| --- | --- | --- | --- |");
    mergedWeak.slice(0, 10).forEach((w, idx) => {
      lines.push(
        `| ${idx + 1} | ${w.title} | ${w.avgScoreRate !== null ? `${w.avgScoreRate}%` : "—"} | ${w.topic || "本月统计"} |`,
      );
    });
    lines.push("");
  }

  if (analytics.recent_reports.length > 0) {
    lines.push("## 三、本月作业与测验记录", "");
    lines.push("| 作业/测验标题 | 发布日期 | 提交情况 |");
    lines.push("| --- | --- | --- |");
    for (const rep of analytics.recent_reports.slice(0, 12)) {
      const dateStr = rep.deployed_at ? String(rep.deployed_at).slice(0, 10) : month;
      const subStr = rep.submit_num !== null && rep.total_num !== null
        ? `${rep.submit_num}/${rep.total_num}`
        : rep.submit_num !== null
          ? `${rep.submit_num} 人`
          : "已发布";
      lines.push(`| ${rep.title} | ${dateStr} | ${subStr} |`);
    }
    lines.push("");
  }

  if (analytics.focus_students.length > 0 || analytics.top_students.length > 0) {
    lines.push("## 四、分层辅导参考名单", "");
    if (analytics.top_students.length > 0) {
      lines.push(
        `- **表现优异（建议拓展拔高）**：${analytics.top_students.map((s) => `${s.name}（${s.rate}%）`).join("、")}`,
      );
    }
    if (analytics.focus_students.length > 0) {
      lines.push(
        `- **重点关注（建议优先过关与面批）**：${analytics.focus_students.map((s) => `${s.name}（${s.rate}%）`).join("、")}`,
      );
    }
    lines.push("");
  }

  const topWeakNames = mergedWeak.slice(0, 3).map((w) => `「${w.title}」`).join("、");
  lines.push("## 五、下阶段课堂讲评与分层巩固建议", "");
  lines.push(
    topWeakNames
      ? `1. **共性难点集中讲评**：下周微专题优先围绕 ${topWeakNames} 安排 10 分钟变式精讲与当堂小测。`
      : "1. **共性难点集中讲评**：结合本月错题频次安排 10 分钟变式精讲。",
  );
  lines.push("2. **分层作业落点**：基础层过关核心概念与例题复现，提升层加练一道跨知识点综合变式。");
  lines.push("3. **面批闭环**：对重点关注学生优先核查审题步骤与基础公式记忆，下周复测同型题确认真正掌握。");

  return lines.join("\n");
}

export function buildZhixueStudentKnowledgePackMarkdown(params: {
  className: string;
  subjectName: string;
  month: string;
  precision: ZhixuePrecisionMonthResult;
  snapshotStudents?: ZhixueStudentSummary[];
}): string {
  const { className, subjectName, month, precision, snapshotStudents } = params;
  const snapRateMap = new Map<string, number | null>();
  for (const s of snapshotStudents || []) {
    snapRateMap.set(s.name, normalizeScoreRatePct(s.averageScoreRate));
  }

  const sortedStudents = [...precision.students].sort((a, b) => {
    const ra = a.scoreRate ?? snapRateMap.get(a.studentName) ?? 101;
    const rb = b.scoreRate ?? snapRateMap.get(b.studentName) ?? 101;
    return ra - rb;
  });

  const lines: string[] = [
    `# ${className} ${month} ${subjectName}每生薄弱知识图谱诊断手册`,
    "",
    `> 共覆盖 ${sortedStudents.length} 名学生 · 按待提升优先顺序排列，可直接打印裁切发给学生或供家长会一对一沟通。`,
    "",
  ];

  for (const st of sortedStudents) {
    const rate = st.scoreRate ?? snapRateMap.get(st.studentName) ?? null;
    const rateLabel = rate !== null ? `${rate}%` : "待统计";
    const subLabel = st.unsubmittedCount && st.unsubmittedCount > 0
      ? ` · 缺交 ${st.unsubmittedCount} 次`
      : st.submissionRate !== null
        ? ` · 提交率 ${st.submissionRate}%`
        : "";
    lines.push(`## ${st.studentName}（月均得分率 ${rateLabel}${subLabel}）`, "");
    if (st.weakNodes.length > 0) {
      lines.push("| 优先补弱知识点 | 个人得分率 | 班级参考 | 所属模块 |");
      lines.push("| --- | --- | --- | --- |");
      for (const n of st.weakNodes.slice(0, 5)) {
        lines.push(
          `| ${n.name} | **${n.scoreRate}%** | ${n.classScoreRate !== null ? `${n.classScoreRate}%` : "—"} | ${n.parentName || "—"} |`,
        );
      }
      lines.push("");
    } else {
      lines.push("- 本月已测知识点整体掌握较均衡，建议保持日常错题复盘。", "");
    }
    if (st.strongNodes.length > 0) {
      lines.push(
        `- **优势巩固项**：${st.strongNodes.map((n) => `${n.name}（${n.scoreRate}%）`).join("、")}`,
        "",
      );
    }
    lines.push("---", "");
  }

  return lines.join("\n");
}

export async function upsertZhixueSnapshotToDb(
  adminDb: AdminDb,
  workspaceId: string,
  snapshot: ZhixueCanonicalSnapshot,
): Promise<ZhixueSnapshotRow> {
  const snapshotKey = buildZhixueSnapshotKey(
    snapshot.config.className,
    snapshot.config.subjectCode,
    snapshot.month,
  );
  const allRates = snapshot.students
    .map((s) => normalizeScoreRatePct(s.averageScoreRate))
    .filter((v): v is number => v !== null);
  const avgScoreRate = allRates.length
    ? Math.round((allRates.reduce((a, b) => a + b, 0) / allRates.length) * 100) / 100
    : null;
  const nowIso = new Date().toISOString();

  const { data, error } = await adminDb
    .from("zhixue_snapshots")
    .upsert(
      {
        workspace_id: workspaceId,
        snapshot_key: snapshotKey,
        source: snapshot.source,
        class_name: snapshot.config.className,
        class_id: snapshot.config.classId || null,
        school_id: snapshot.config.schoolId || null,
        subject_code: snapshot.config.subjectCode || "02",
        subject_name: getZhixueSubjectName(snapshot.config.subjectCode),
        phase_code: snapshot.config.phaseCode || "04",
        grade_code: snapshot.config.gradeCode || null,
        month: snapshot.month,
        completeness: snapshot.completeness,
        reports_count: snapshot.reports.length,
        students_count: snapshot.students.length,
        avg_score_rate: avgScoreRate,
        reports_json: snapshot.reports,
        students_json: snapshot.students,
        weak_points_json: snapshot.weakPoints,
        synced_at: snapshot.syncedAt || nowIso,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,snapshot_key" },
    )
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(`智学网快照入库失败：${error?.message || "unknown"}`);
  }
  return data as ZhixueSnapshotRow;
}

export async function listZhixueSnapshots(
  adminDb: AdminDb,
  workspaceId: string,
  opts: { className?: string; month?: string; limit?: number } = {},
): Promise<ZhixueSnapshotRow[]> {
  let query = adminDb
    .from("zhixue_snapshots")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("month", { ascending: false })
    .order("synced_at", { ascending: false })
    .limit(opts.limit ?? 12);
  if (opts.className?.trim()) {
    query = query.eq("class_name", opts.className.trim());
  }
  if (opts.month?.trim()) {
    query = query.eq("month", opts.month.trim());
  }
  const { data } = await query;
  return Array.isArray(data) ? (data as ZhixueSnapshotRow[]) : [];
}

export function buildZhixueClassAnalytics(row: ZhixueSnapshotRow) {
  const students = Array.isArray(row.students_json) ? row.students_json : [];
  const reports = Array.isArray(row.reports_json) ? row.reports_json : [];
  const rates = students
    .map((s) => ({ name: s.name, rate: normalizeScoreRatePct(s.averageScoreRate), count: s.records?.length ?? 0 }))
    .filter((s): s is { name: string; rate: number; count: number } => s.rate !== null);

  const tiers = {
    excellent_85_plus: rates.filter((r) => r.rate >= 85).length,
    good_70_84: rates.filter((r) => r.rate >= 70 && r.rate < 85).length,
    pass_60_69: rates.filter((r) => r.rate >= 60 && r.rate < 70).length,
    attention_under_60: rates.filter((r) => r.rate < 60).length,
  };
  const topStudents = [...rates].sort((a, b) => b.rate - a.rate).slice(0, 5);
  const focusStudents = [...rates].sort((a, b) => a.rate - b.rate).slice(0, 8);

  return {
    snapshot_key: row.snapshot_key,
    source: row.source,
    class_name: row.class_name,
    subject_name: row.subject_name || getZhixueSubjectName(row.subject_code),
    month: row.month,
    synced_at: row.synced_at,
    reports_count: row.reports_count,
    students_count: row.students_count,
    avg_score_rate: row.avg_score_rate,
    tiers,
    top_students: topStudents,
    focus_students: focusStudents,
    weak_points: Array.isArray(row.weak_points_json) ? row.weak_points_json.slice(0, 8) : [],
    recent_reports: reports.slice(0, 12).map((r) => ({
      title: r.title,
      deployed_at: r.deployedAt,
      submit_num: r.classReport?.submitNum ?? null,
      total_num: r.classReport?.totalNum ?? null,
      avg_score: r.classReport?.score ?? null,
    })),
  };
}

export function buildZhixueStudentTrend(snapshots: ZhixueSnapshotRow[], studentName: string) {
  const needle = studentName.trim();
  const records: Array<{
    month: string;
    class_name: string;
    subject: string;
    title: string;
    deployed_at: string | null;
    score: number | null;
    score_rate_pct: number | null;
    class_rank: number | null;
  }> = [];

  for (const snap of snapshots) {
    const students = Array.isArray(snap.students_json) ? snap.students_json : [];
    const matched = students.find(
      (s) => s.name === needle || (needle.length >= 2 && s.name.includes(needle)),
    );
    if (!matched) continue;
    for (const r of matched.records || []) {
      records.push({
        month: snap.month,
        class_name: snap.class_name,
        subject: snap.subject_name || getZhixueSubjectName(snap.subject_code),
        title: r.title,
        deployed_at: r.deployedAt,
        score: r.score,
        score_rate_pct: normalizeScoreRatePct(r.scoreRate),
        class_rank: r.classRank,
      });
    }
  }

  records.sort((a, b) => String(a.deployed_at || a.month).localeCompare(String(b.deployed_at || b.month)));
  const validRates = records.map((r) => r.score_rate_pct).filter((v): v is number => v !== null);
  const avg = validRates.length
    ? Math.round((validRates.reduce((a, b) => a + b, 0) / validRates.length) * 10) / 10
    : null;
  const delta =
    validRates.length >= 2
      ? Math.round((validRates[validRates.length - 1] - validRates[0]) * 10) / 10
      : null;

  return {
    student_name: needle,
    matched_records: records.length,
    average_score_rate_pct: avg,
    trend_delta_pct: delta,
    trend_label:
      delta === null
        ? "样本不足"
        : delta >= 5
          ? "明显进步"
          : delta <= -5
            ? "明显下滑（需关注）"
            : "总体平稳",
    records: records.slice(-24),
  };
}
