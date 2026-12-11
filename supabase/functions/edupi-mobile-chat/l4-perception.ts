// EduPi Cloud L4 Unconscious Perception & Subconscious Layer
// Ported and aligned with Desktop Core `extensions/perception_l4.ts`, `extensions/subconscious.ts`,
// `scripts/ambient_safety_policy.mjs`, and `scripts/student_followup_planner.mjs`.

// deno-lint-ignore no-explicit-any
export type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type L4PerceptionRuleKind =
  | "safety_alert"
  | "chronic_error"
  | "progress_noted"
  | "parent_communication"
  | "exam_calendar"
  | "admin_task"
  | "behavior_signal";

export interface L4SafetyEvaluation {
  decision: "allow" | "hold" | "veto";
  reasonCodes: string[];
  hasSensitiveLanguage: boolean;
  hasSafetyRisk: boolean;
}

export interface L4SubconsciousSignal {
  memory_id: string;
  content: string;
  signal_type: string;
  related: string[];
  student_names: string[];
  strength: number;
  evidence_ids: string[];
  first_seen_at: string;
  last_seen_at: string;
}

export interface L4SubconsciousInsight {
  memory_id: string;
  content: string;
  evidence_ids: string[];
  confidence: number;
  status: "brewing" | "surfaced" | "accepted" | "dismissed";
  related: string[];
  created_at: string;
  surfaced_at?: string | null;
}

export interface L4PerceptionHit {
  rule: L4PerceptionRuleKind;
  label: string;
  silent: boolean;
  priority: "safety" | "high" | "normal";
  studentNames: string[];
  dateHint: string | null;
  summary: string;
  immediatePromptHint?: string;
  requiresTeacherReview: boolean;
}

// Aligned with Core `ambient_safety_policy.mjs` & `student_followup_planner.mjs`
export const SENSITIVE_DIAGNOSTIC_RE =
  /(诊断|多动症|自闭|抑郁|焦虑症|智力障碍|品行问题|坏学生|差生|笨|懒|危险分子|暴力倾向|神经病|心理疾病)/u;

export const HIGH_RISK_SAFETY_RE =
  /(受伤|摔倒|摔伤|撞伤|烫伤|过敏|不舒服|肚子痛|头痛|发烧|送医|医院|急诊|欺凌|霸凌|自伤|自残|自杀|虐待|危险|隐患|事故|暴力事件)/u;

export function evaluateL4SafetyGate(params: {
  text: string;
  audience?: "teacher_internal" | "parent" | "external";
  externalSend?: boolean;
  teacherConfirmed?: boolean;
}): L4SafetyEvaluation {
  const raw = String(params.text || "").normalize("NFKC");
  const hasSensitiveLanguage = SENSITIVE_DIAGNOSTIC_RE.test(raw);
  const hasSafetyRisk = HIGH_RISK_SAFETY_RE.test(raw);
  const reasons: string[] = [];

  if (params.externalSend === true || params.audience === "external") {
    reasons.push("external_delivery_forbidden");
    return { decision: "veto", reasonCodes: reasons, hasSensitiveLanguage, hasSafetyRisk };
  }
  if (hasSensitiveLanguage) {
    reasons.push("diagnostic_or_labeling_language_forbidden");
    return { decision: "veto", reasonCodes: reasons, hasSensitiveLanguage, hasSafetyRisk };
  }
  if (hasSafetyRisk && !params.teacherConfirmed) {
    reasons.push("safety_requires_teacher_confirmation");
  }
  if (params.audience === "parent" && !params.teacherConfirmed) {
    reasons.push("parent_recipient_confirmation_required");
  }

  return {
    decision: reasons.length > 0 ? "hold" : "allow",
    reasonCodes: reasons.length > 0 ? reasons : ["policy_satisfied"],
    hasSensitiveLanguage,
    hasSafetyRisk,
  };
}

export function sanitizeSensitiveLabeling(text: string): string {
  const globalRe = new RegExp(SENSITIVE_DIAGNOSTIC_RE.source, "gu");
  return String(text || "")
    .replace(globalRe, "待进一步客观观察的表现")
    .trim();
}

export function matchRosterStudentsInText(text: string, rosterNames: string[]): string[] {
  if (!text || rosterNames.length === 0) return [];
  // Sort longest name first so 3-char names match before 2-char prefixes
  const sorted = [...new Set(rosterNames.map((n) => n.trim()).filter((n) => n.length >= 2))]
    .sort((a, b) => b.length - a.length);
  const matched: string[] = [];
  for (const name of sorted) {
    if (text.includes(name)) {
      matched.push(name);
      if (matched.length >= 6) break;
    }
  }
  return matched;
}

export function extractDateHint(text: string): string | null {
  const md = text.match(/(\d{1,2})月(\d{1,2})日?前?/u);
  if (md) return md[0];
  const wk = text.match(/(?:下|本|这)?周([一二三四五六日天])前?/u);
  if (wk) return wk[0];
  if (/明天|明日/u.test(text)) return "明天";
  if (/后天/u.test(text)) return "后天";
  if (/周五前/u.test(text)) return "周五前";
  if (/月底前?/u.test(text)) return "月底";
  return null;
}

function extractRepeatedCount(text: string): number {
  const m = text.match(/第([二三四五六七八九两2-9])次/u);
  if (!m) return 1;
  const map: Record<string, number> = {
    "二": 2, "两": 2, "2": 2,
    "三": 3, "3": 3,
    "四": 4, "4": 4,
    "五": 5, "5": 5,
    "六": 6, "6": 6,
    "七": 7, "7": 7,
    "八": 8, "8": 8,
    "九": 9, "9": 9,
  };
  return map[m[1]] ?? 1;
}

/**
 * Pure synchronous 7-rule L4 perception analyzer (aligned with Desktop Core `perception_l4.ts`).
 * Identifies implicit teaching signals from everyday teacher utterances without explicit commands.
 */
export function detectImplicitPerceptionHits(
  rawText: string,
  rosterNames: string[],
): L4PerceptionHit[] {
  const text = String(rawText || "").trim();
  if (text.length < 4) return [];

  const matchedStudents = matchRosterStudentsInText(text, rosterNames);
  const dateHint = extractDateHint(text);
  const studentTag = matchedStudents.length > 0 ? matchedStudents.slice(0, 3).join("、") : "";
  const hits: L4PerceptionHit[] = [];

  // 1. Safety alert (never silent — immediate same-turn response required!)
  if (HIGH_RISK_SAFETY_RE.test(text)) {
    hits.push({
      rule: "safety_alert",
      label: "安全与健康预警",
      silent: false,
      priority: "safety",
      studentNames: matchedStudents,
      dateHint,
      summary: `感知到安全/健康信号${studentTag ? `（${studentTag}）` : ""}：${text.slice(0, 72)}`,
      immediatePromptHint:
        `[高优安全感知] 老师提到了可能涉及学生安全或身体不适的情况${studentTag ? `（涉及：${studentTag}）` : ""}。请优先确认安全处置状态与是否已联系校医/家长，绝不做医学诊断或擅自外发消息。`,
      requiresTeacherReview: true,
    });
  }

  // 2. Chronic / repeated error pattern
  if (/(?:又错了|第三次|第[二三四五六七八九2-9]次|老是错|总是错|一直错|又不会|又没掌握|连续.{0,4}错|反复错)/u.test(text)) {
    const cnt = extractRepeatedCount(text);
    hits.push({
      rule: "chronic_error",
      label: "连续错因信号",
      silent: cnt < 3,
      priority: cnt >= 3 ? "high" : "normal",
      studentNames: matchedStudents,
      dateHint,
      summary: `${studentTag || "学生"}出现反复薄弱/错因信号${cnt >= 2 ? `（提及第${cnt}次）` : ""}：${text.slice(0, 68)}`,
      immediatePromptHint: cnt >= 3
        ? `[连续错因感知] ${studentTag || "该生"}已出现第 ${cnt} 次同类薄弱信号，已默默记录至潜意识跟进候选；回复中可自然询问是否需要安排针对性变式巩固。`
        : undefined,
      requiresTeacherReview: true,
    });
  }

  // 3. Progress signal (always silent — accumulates for praise & term reviews)
  if (/(?:终于|这次.{0,4}做对|进步明显|进步了|听懂了|掌握了|考了\d+分|做对了|表现很好|有进步|主动举手)/u.test(text)) {
    if (matchedStudents.length > 0) {
      hits.push({
        rule: "progress_noted",
        label: "学生进步信号",
        silent: true,
        priority: "normal",
        studentNames: matchedStudents,
        dateHint,
        summary: `${studentTag}进步信号：${text.slice(0, 68)}`,
        requiresTeacherReview: false,
      });
    }
  }

  // 4. Parent communication signal (silent draft candidate, zero external send)
  if (/(?:家长|妈妈|爸爸|奶奶|爷爷|监护人).{0,15}(?:说|问|找|投诉|不满|沟通|打电话|微信|发消息|询问|反映|联系)/u.test(text)) {
    hits.push({
      rule: "parent_communication",
      label: "家校沟通信号",
      silent: true,
      priority: "normal",
      studentNames: matchedStudents,
      dateHint,
      summary: `家校沟通信号${studentTag ? `（${studentTag}）` : ""}：${text.slice(0, 68)}`,
      requiresTeacherReview: true,
    });
  }

  // 5. Exam / quiz date capture
  if (/(?:下周|这周|本周|周[一二三四五六日天]|\d{1,2}月\d{1,2}日?|\d{1,2}号|周五前|月底|学期末).{0,10}(?:考试|测验|小测|月考|期中|期末|周测|周练|抽测)/u.test(text)) {
    const examType = /期中/u.test(text)
      ? "期中考试"
      : /期末/u.test(text)
        ? "期末考试"
        : /月考/u.test(text)
          ? "月考"
          : /周测|周练/u.test(text)
            ? "周测"
            : "测验";
    hits.push({
      rule: "exam_calendar",
      label: "考试节点捕捉",
      silent: true,
      priority: "normal",
      studentNames: [],
      dateHint,
      summary: `捕捉到「${examType}」节点${dateHint ? `（${dateHint}）` : ""}：${text.slice(0, 60)}`,
      requiresTeacherReview: true,
    });
  }

  // 6. Administrative / teaching deadline capture
  if (/(?:周五前|本周|下周|月底|月底前|明天前|后天前|\d{1,2}月\d{1,2}日?前).{0,10}(?:交|提交|写|准备|总结|计划|方案|报告|材料|台账|汇报|听课|公开课)/u.test(text)) {
    hits.push({
      rule: "admin_task",
      label: "行政截止信号",
      silent: true,
      priority: "normal",
      studentNames: [],
      dateHint,
      summary: `行政/教研截止信号${dateHint ? `（${dateHint}）` : ""}：${text.slice(0, 64)}`,
      requiresTeacherReview: true,
    });
  }

  // 7. Classroom behavior / focus anomaly (silent weak signal)
  if (/(?:走神|睡觉|打架|迟到|早退|旷课|不交作业|缺交|情绪波动|哭了|发脾气|起冲突|孤立|分心|互相讲话)/u.test(text)) {
    hits.push({
      rule: "behavior_signal",
      label: "课堂行为信号",
      silent: true,
      priority: "normal",
      studentNames: matchedStudents,
      dateHint,
      summary: `${studentTag ? `${studentTag} · ` : ""}课堂/行为弱信号：${text.slice(0, 66)}`,
      requiresTeacherReview: true,
    });
  }

  return hits;
}

function stableShortHash(input: string): string {
  // Fast deterministic FNV-1a 64-bit hex for stable signal/case keys across Deno & Node
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`.slice(0, 12);
}

/**
 * Persists implicit L4 perception hits as subconscious weak signals in `edupi.memories`
 * (category='class', memory.kind='subconscious_signal'), merging strength on recurrence.
 */
export async function recordSubconsciousSignal(params: {
  adminDb: AdminDb;
  workspaceId: string;
  content: string;
  signalType: string;
  studentNames?: string[];
  related?: string[];
  evidenceIds?: string[];
}): Promise<{ memoryId: string; strength: number; merged: boolean }> {
  const { adminDb, workspaceId } = params;
  const cleanContent = sanitizeSensitiveLabeling(params.content).slice(0, 260);
  const studentNames = (params.studentNames || []).map((s) => s.trim()).filter(Boolean).slice(0, 6);
  const related = Array.from(
    new Set([...studentNames, ...(params.related || []).map((r) => r.trim()).filter(Boolean)]),
  ).slice(0, 10);
  const nowIso = new Date().toISOString();

  const { data: existingRows } = await adminDb
    .from("memories")
    .select("memory_id,content,memory,revision")
    .eq("workspace_id", workspaceId)
    .eq("category", "class")
    .eq("state", "active")
    .is("deleted_at", null)
    .limit(80);

  const signals = (Array.isArray(existingRows) ? existingRows : []).filter(
    (r: { memory?: Record<string, unknown> }) => r.memory?.kind === "subconscious_signal",
  );

  // Merge when same signalType + overlapping student OR strong keyword overlap
  const keywords = cleanContent
    .split(/[\s,，。：:；;、|｜]+/u)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .slice(0, 8);

  const matched = signals.find((row: { content?: string; memory?: Record<string, unknown> }) => {
    const mem = row.memory || {};
    const prevType = String(mem.signal_type || "");
    const prevStudents = Array.isArray(mem.student_names) ? mem.student_names.map(String) : [];
    if (studentNames.length > 0 && prevStudents.length > 0) {
      const sameStudent = studentNames.some((s) => prevStudents.includes(s));
      if (sameStudent && (prevType === params.signalType || prevType === "manual_note")) {
        return true;
      }
    }
    const prevText = String(row.content || "");
    const overlap = keywords.filter((k) => prevText.includes(k));
    return prevType === params.signalType && overlap.length >= 2;
  });

  if (matched) {
    const prevMem = (matched.memory || {}) as Record<string, unknown>;
    const nextStrength = Math.min(20, Number(prevMem.strength || 1) + 1);
    const prevEvs = Array.isArray(prevMem.evidence_ids) ? prevMem.evidence_ids.map(String) : [];
    const nextEvs = Array.from(new Set([...prevEvs, ...(params.evidenceIds || [])])).slice(0, 20);
    const prevRel = Array.isArray(prevMem.related) ? prevMem.related.map(String) : [];
    const nextRel = Array.from(new Set([...prevRel, ...related])).slice(0, 12);
    const nextMem = {
      ...prevMem,
      kind: "subconscious_signal",
      signal_type: params.signalType,
      student_names: Array.from(new Set([...(Array.isArray(prevMem.student_names) ? prevMem.student_names.map(String) : []), ...studentNames])).slice(0, 6),
      related: nextRel,
      strength: nextStrength,
      evidence_ids: nextEvs,
      last_seen_at: nowIso,
    };
    await adminDb
      .from("memories")
      .update({
        content: cleanContent,
        memory: nextMem,
        revision: Number(matched.revision || 0) + 1,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("memory_id", matched.memory_id);
    return { memoryId: String(matched.memory_id), strength: nextStrength, merged: true };
  }

  const memId = `l4-sig-${stableShortHash(`${params.signalType}:${studentNames.join(",")}:${cleanContent.slice(0, 48)}`)}`;
  const newMem = {
    kind: "subconscious_signal",
    signal_type: params.signalType,
    student_names: studentNames,
    related,
    strength: 1,
    evidence_ids: (params.evidenceIds || []).slice(0, 20),
    first_seen_at: nowIso,
    last_seen_at: nowIso,
    source: "cloud_l4_perception",
  };
  await adminDb.from("memories").upsert(
    {
      workspace_id: workspaceId,
      memory_id: memId,
      category: "class",
      content: cleanContent,
      state: "active",
      memory: newMem,
      revision: 1,
      external_send: false,
      created_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );
  return { memoryId: memId, strength: 1, merged: false };
}

/**
 * Loads active subconscious signals & surfaced insights from `edupi.memories`.
 */
export async function loadSubconsciousState(adminDb: AdminDb, workspaceId: string): Promise<{
  signals: L4SubconsciousSignal[];
  insights: L4SubconsciousInsight[];
}> {
  const { data } = await adminDb
    .from("memories")
    .select("memory_id,content,memory,created_at,updated_at")
    .eq("workspace_id", workspaceId)
    .eq("category", "class")
    .eq("state", "active")
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(120);

  const rows = Array.isArray(data) ? data : [];
  const signals: L4SubconsciousSignal[] = [];
  const insights: L4SubconsciousInsight[] = [];

  const staleSignalCutoffMs = Date.now() - 21 * 86_400_000;
  for (const row of rows) {
    const mem = row.memory && typeof row.memory === "object" ? (row.memory as Record<string, unknown>) : {};
    if (mem.kind === "subconscious_signal") {
      const lastSeenAt = String(mem.last_seen_at || row.updated_at || "");
      const lastSeenMs = Date.parse(lastSeenAt);
      const signalType = String(mem.signal_type || "note");
      // Let old non-safety weak signals naturally decay after 21 days instead of haunting forever
      if (signalType !== "safety_alert" && Number.isFinite(lastSeenMs) && lastSeenMs < staleSignalCutoffMs) {
        continue;
      }
      signals.push({
        memory_id: String(row.memory_id),
        content: String(row.content || ""),
        signal_type: signalType,
        related: Array.isArray(mem.related) ? mem.related.map(String) : [],
        student_names: Array.isArray(mem.student_names) ? mem.student_names.map(String) : [],
        strength: Math.max(1, Number(mem.strength || 1)),
        evidence_ids: Array.isArray(mem.evidence_ids) ? mem.evidence_ids.map(String) : [],
        first_seen_at: String(mem.first_seen_at || row.created_at || ""),
        last_seen_at: lastSeenAt,
      });
    } else if (mem.kind === "subconscious_insight") {
      const statusRaw = String(mem.status || "brewing");
      const status = (["brewing", "surfaced", "accepted", "dismissed"].includes(statusRaw)
        ? statusRaw
        : "brewing") as L4SubconsciousInsight["status"];
      if (status === "dismissed") continue;
      insights.push({
        memory_id: String(row.memory_id),
        content: String(row.content || ""),
        evidence_ids: Array.isArray(mem.evidence_ids) ? mem.evidence_ids.map(String) : [],
        confidence: Math.max(0, Math.min(1, Number(mem.confidence ?? 0.5))),
        status,
        related: Array.isArray(mem.related) ? mem.related.map(String) : [],
        created_at: String(mem.created_at || row.created_at || ""),
        surfaced_at: typeof mem.surfaced_at === "string" ? mem.surfaced_at : null,
      });
    }
  }

  signals.sort((a, b) => b.strength - a.strength || b.last_seen_at.localeCompare(a.last_seen_at));
  insights.sort((a, b) => b.confidence - a.confidence || b.created_at.localeCompare(a.created_at));
  return { signals, insights };
}

/**
 * Runs same-turn L4 unconscious perception on the teacher's latest utterance and builds
 * a concise context injection block (same-turn hits + surfaced insights + recent weak signals).
 */
export async function runSameTurnPerceptionAndContext(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userText: string;
  rosterNames: string[];
  messageId: string;
}): Promise<{ hits: L4PerceptionHit[]; contextBlock: string | null }> {
  const { adminDb, workspaceId, userText, rosterNames, messageId } = params;
  const hits = detectImplicitPerceptionHits(userText, rosterNames);

  // Persist detected signals silently in background without blocking or polluting chat
  for (const hit of hits) {
    try {
      await recordSubconsciousSignal({
        adminDb,
        workspaceId,
        content: hit.summary,
        signalType: hit.rule,
        studentNames: hit.studentNames,
        related: [hit.label, ...(hit.dateHint ? [hit.dateHint] : [])],
        evidenceIds: [messageId],
      });
    } catch {
      // Perception failure never interrupts teacher conversation
    }
  }

  let subState: { signals: L4SubconsciousSignal[]; insights: L4SubconsciousInsight[] } = {
    signals: [],
    insights: [],
  };
  try {
    subState = await loadSubconsciousState(adminDb, workspaceId);
  } catch {
    // non-fatal
  }

  const lines: string[] = [];
  const immediateHints = hits.map((h) => h.immediatePromptHint).filter((s): s is string => Boolean(s));
  if (immediateHints.length > 0) {
    lines.push(...immediateHints);
  }

  const surfaced = subState.insights
    .filter((i) => i.status === "surfaced" && i.evidence_ids.length > 0 && i.confidence >= 0.7)
    .slice(0, 3);
  if (surfaced.length > 0) {
    lines.push(
      "### 潜意识已浮出洞察（高置信且有证据，对话相关时自然提及，不要生硬罗列）",
      ...surfaced.map(
        (i) => `- [${Math.round(i.confidence * 100)}% · ${i.evidence_ids.length}条证据] ${i.content}`,
      ),
    );
  }

  const recentStrong = subState.signals.filter((s) => s.strength >= 2).slice(0, 3);
  if (recentStrong.length > 0) {
    lines.push(
      "### 近期反复出现的弱信号（供参考，未确证前不直接下结论）",
      ...recentStrong.map((s) => `- [强度${s.strength}] ${s.content}`),
    );
  }

  if (lines.length === 0) return { hits, contextBlock: null };
  return {
    hits,
    contextBlock: `## L4 无感感知与潜意识上下文\n${lines.join("\n")}`,
  };
}
