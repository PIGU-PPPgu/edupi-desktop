// EduPi Cloud Zhixue (智学网) Dual-Path Engine
// Scheme A: Pure-HTTP cloud fetch using teacher-authenticated Zhixue token/cookies (<5MB RAM, zero Chromium!)
// Scheme B: Canonical ingestion of Desktop `desktop/zhixue-sync-worker.mjs` `sync-snapshot.json` uploads
// Zero secrets leaked to clients or LLM prompts.

// deno-lint-ignore no-explicit-any
type AdminDb = any;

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
  if (!/^\d{4}-\d{2}$/u.test(month)) throw new Error("智学网快照月份格式需为 YYYY-MM");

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
  discoveredClasses: Array<{ classId: string; className: string }>;
  schoolId: string;
}> {
  const { creds, month } = params;
  if (!/^\d{4}-\d{2}$/u.test(month)) {
    throw new Error("月份格式需为 YYYY-MM（例如 2026-11）");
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
  const schoolId = (params.schoolId || creds.schoolId || verify.schoolId || "").trim();
  if (!schoolId) {
    throw new Error("未能自动识别学校 ID，请先在智学网网页打开一次教师工作台或手动填写 schoolId。");
  }

  const subjectCode = (params.subjectCode || creds.subjectCode || "02").trim();
  const phaseCode = (params.phaseCode || creds.phaseCode || "04").trim();
  const gradeCode = (params.gradeCode || creds.gradeCode || "").trim();
  const targetClassName = (params.className || creds.className || "").trim();
  const targetClassId = (params.classId || creds.classId || "").trim();

  const [year, monthNum] = month.split("-").map(Number);
  const termName = monthNum >= 9 || monthNum <= 2 ? "第一学期" : "第二学期";
  const listUrl = "https://gece.zhixue.com/api-platform-report/report/list/teacher";
  const reportListBody: Record<string, unknown> = {
    title: "",
    schoolId,
    phaseCode,
    subjectCode,
    gradeCode,
    academicYear: year,
    termName,
    fromSource: "web",
    page: 1,
    size: 50,
    orderBy: 2,
    order: "desc",
    hwTag: "",
    hwQueryType: null,
    screenClassType: "2",
    classId: targetClassId || null,
    token,
  };

  const first = await zhixuePostJson(listUrl, reportListBody, token, cookieHeader);
  const reports: Array<Record<string, unknown>> = Array.isArray(first.content)
    ? [...(first.content as Array<Record<string, unknown>>)]
    : [];
  const totalPages = Math.min(20, Math.max(1, Number(first.totalPages || 1)));
  for (let p = 2; p <= totalPages; p += 1) {
    const pageRes = await zhixuePostJson(listUrl, { ...reportListBody, page: p }, token, cookieHeader);
    if (Array.isArray(pageRes.content)) {
      reports.push(...(pageRes.content as Array<Record<string, unknown>>));
    }
  }

  // Discover all classes visible in teacher reports
  const classMap = new Map<string, string>();
  for (const rep of reports) {
    const list = Array.isArray(rep.classReportList) ? rep.classReportList : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const c = item as Record<string, unknown>;
      const cid = String(c.classId || "").trim();
      const cname = String(c.className || "").trim();
      if (cid && cname && !classMap.has(cid)) {
        classMap.set(cid, cname);
      }
    }
  }
  const discoveredClasses = [...classMap.entries()].map(([classId, className]) => ({ classId, className }));

  const effectiveClassName = targetClassName || discoveredClasses[0]?.className || "";
  if (!effectiveClassName) {
    throw new Error("智学网本学期暂未查到班级作业记录，请确认学段/学科选择或手动填写班级名称。");
  }

  const matchClass = (rep: Record<string, unknown>): Record<string, unknown> | undefined => {
    const list = Array.isArray(rep.classReportList) ? rep.classReportList : [];
    return list.find((item) => {
      if (!item || typeof item !== "object") return false;
      const c = item as Record<string, unknown>;
      const nameOk = String(c.className || "").trim() === effectiveClassName;
      const idOk = !targetClassId || String(c.classId || "") === targetClassId;
      return nameOk && idOk;
    }) as Record<string, unknown> | undefined;
  };

  const firstMatched = reports.map(matchClass).find(Boolean);
  const resolvedClassId = targetClassId || String(firstMatched?.classId || "").trim();
  const targetReports = reports.filter(
    (rep) => String(rep.homeworkDeployTime || "").slice(0, 7) === month && Boolean(matchClass(rep)),
  );

  if (targetReports.length === 0) {
    return {
      refreshedToken: token,
      discoveredClasses,
      schoolId,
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
          gradeCode: gradeCode || null,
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
  const reportSummaries: ZhixueReportSummary[] = [];

  for (const rep of targetReports.slice(0, 35)) {
    const classRep = matchClass(rep) || {};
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

    reportSummaries.push({
      homeworkId: hwId,
      title,
      deployedAt,
      classReport: {
        submitNum: toNumeric(classRep.submitNum),
        totalNum: toNumeric(classRep.totalNum),
        score: toNumeric(classRep.score),
      },
      students: mappedRows,
    });
  }

  const studentsSummary: ZhixueStudentSummary[] = [...studentsById.values()].map((s) => {
    const rates = s.records
      .map((r) => normalizeScoreRatePct(r.scoreRate))
      .filter((v): v is number => v !== null);
    const avg = rates.length ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10 : null;
    return { ...s, averageScoreRate: avg };
  });

  const weakPoints = computeWeakPointsFromReports(reportSummaries);

  return {
    refreshedToken: token,
    discoveredClasses,
    schoolId,
    snapshot: {
      version: 1,
      syncedAt: new Date().toISOString(),
      month,
      source: "cloud",
      completeness: "base_performance",
      config: {
        className: effectiveClassName,
        subjectCode,
        phaseCode,
        gradeCode: gradeCode || null,
        schoolId,
        classId: resolvedClassId || null,
      },
      reports: reportSummaries,
      students: studentsSummary,
      weakPoints,
    },
  };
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
