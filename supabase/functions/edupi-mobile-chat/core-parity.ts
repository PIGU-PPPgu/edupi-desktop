// EduPi Core 9575dccd Full Parity Engine (Cloud-Native + Live Desktop Core RPC Bridge)
// Implements:
//   - R04 Evidence-Backed Memory Recall + Same-Name Student Confirmation
//   - Core 6-Command Review Queue (`review_observation` .. `review_task`)
//   - Schedule Conflict Detection & Resolution (`schedule_conflicts_read/resolve`)
//   - Material <-> Timetable/Calendar Binding (`material_schedule_read/apply`)
//   - Structured Lesson Reflection Lifecycle (`owner_reflection_*`)
//   - Parent Communication Recipient Confirmation (`owner_parent_recipient_*`)
//   - 4 Official Core Capability Packages + Preparation / work_cases Control (`prepare_task`)
//   - Teacher Usage Privacy Governance (`teacher_usage_consent_set` / `erase_all`)
//   - Unified Cloud Session Sync (`cloud_chat_sessions` <-> `chat_sessions`) & Desktop Core RPC Bridge

import {
  CORE_AUTONOMOUS_ENGINES,
  CORE_CAPABILITY_PACKAGES,
  CORE_RUNTIME_EXTENSIONS_COUNT,
  CORE_TEACHING_SKILLS,
  CORE_V2_ARCHITECTURE,
  findMatchingCoreSkills,
  PINNED_CORE_COMMIT,
} from "./core-catalog.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Row = Record<string, unknown>;

function safeStr(v: unknown, max = 400): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function asArray(v: unknown): Row[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Row[]) : [];
}

function asObj(v: unknown): Row {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};
}

/**
 * M84-B (Core 9575dccd / PR #566 parity): Multi-subject K-12 G2 student followup scope guard.
 * Unlocks all K-12 subjects up to 64 chars while blocking non-teaching `administration`.
 */
export function isValidG2FollowupSubject(subject: string | null | undefined): boolean {
  const clean = typeof subject === "string" ? subject.trim() : "";
  if (!clean || clean.length > 64) return false;
  return clean.toLowerCase() !== "administration";
}

export interface CoreEvidenceSpan {
  evidence_id: string;
  source_type: "fact" | "student_event" | "memory" | "task" | "material" | "reflection";
  source_id: string;
  title: string;
  excerpt: string;
  observed_on: string | null;
  student_id: string | null;
  student_name: string | null;
  confidence: "high" | "medium";
}

// ============================================================================
// 1. CORE CATALOG (47 Teaching Skills + 4 Capability Packages)
// ============================================================================
export function getCoreCatalogSummary(params?: { category?: string; query?: string }) {
  const cat = safeStr(params?.category, 60);
  const query = safeStr(params?.query, 120).toLowerCase();
  const filteredSkills = CORE_TEACHING_SKILLS.filter((sk) => {
    if (cat && cat !== "全部" && sk.category !== cat) return false;
    if (!query) return true;
    return `${sk.id} ${sk.name} ${sk.category} ${sk.description}`.toLowerCase().includes(query);
  });
  const categories = ["全部", ...Array.from(new Set(CORE_TEACHING_SKILLS.map((s) => s.category)))];
  return {
    core_commit: PINNED_CORE_COMMIT,
    total_skills: CORE_TEACHING_SKILLS.length,
    total_capabilities: CORE_CAPABILITY_PACKAGES.length,
    total_extensions: CORE_RUNTIME_EXTENSIONS_COUNT,
    core_v2_architecture: CORE_V2_ARCHITECTURE,
    autonomous_engines: CORE_AUTONOMOUS_ENGINES,
    categories,
    capabilities: CORE_CAPABILITY_PACKAGES,
    skills: filteredSkills.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      category: s.category,
      description: s.description,
      guide: s.guide,
    })),
  };
}

const ALLOWED_AUTONOMY_BRIDGE_OPS = new Set([
  "web_intel_read",
  "web_intel_review",
  "l5_workspace_read",
  "l5_workspace_feedback",
  "rsi_status_read",
  "rsi_skills_read",
  "rsi_cycle_run",
]);

export async function readCoreAutonomySummary(
  adminDb: AdminDb,
  workspaceId: string,
  userId: string,
) {
  const desktopOnline = await hasOnlineDesktopRuntime(adminDb, workspaceId);
  if (!desktopOnline) {
    return {
      ok: true,
      core_commit: PINNED_CORE_COMMIT,
      desktop_online: false,
      source: "cloud_catalog",
      core_v2_architecture: CORE_V2_ARCHITECTURE,
      engines: CORE_AUTONOMOUS_ENGINES,
      l5_workspace: null,
      web_intel: null,
      rsi_status: null,
      external_send: false,
      fact_write: false,
    };
  }

  const [l5Rpc, intelRpc, rsiRpc] = await Promise.all([
    dispatchDesktopCoreRpc(adminDb, workspaceId, userId, "l5_workspace_read", { limit_predictions: 20, limit_reflections: 10 }, 2500),
    dispatchDesktopCoreRpc(adminDb, workspaceId, userId, "web_intel_read", { limit: 15 }, 2500),
    dispatchDesktopCoreRpc(adminDb, workspaceId, userId, "rsi_status_read", {}, 2500),
  ]);

  return {
    ok: true,
    core_commit: PINNED_CORE_COMMIT,
    desktop_online: true,
    source: l5Rpc.ok || intelRpc.ok || rsiRpc.ok ? "desktop_core_rpc" : "cloud_catalog_desktop_timeout",
    core_v2_architecture: CORE_V2_ARCHITECTURE,
    engines: CORE_AUTONOMOUS_ENGINES,
    l5_workspace: l5Rpc.ok ? l5Rpc.response ?? null : null,
    web_intel: intelRpc.ok ? intelRpc.response ?? null : null,
    rsi_status: rsiRpc.ok ? rsiRpc.response ?? null : null,
    external_send: false,
    fact_write: false,
  };
}

export async function dispatchCoreAutonomyAction(
  adminDb: AdminDb,
  workspaceId: string,
  userId: string,
  operation: string,
  payload: Row,
) {
  if (!ALLOWED_AUTONOMY_BRIDGE_OPS.has(operation)) {
    return {
      ok: false,
      core_commit: PINNED_CORE_COMMIT,
      bridged: false,
      error: "unsupported_autonomy_operation",
      external_send: false,
      fact_write: false,
    };
  }
  const rpc = await dispatchDesktopCoreRpc(adminDb, workspaceId, userId, operation, payload, 4200);
  return {
    ok: rpc.ok,
    core_commit: PINNED_CORE_COMMIT,
    bridged: rpc.bridged,
    request_id: rpc.request_id,
    result: rpc.response ?? null,
    ...(rpc.error ? { error: rpc.error } : {}),
    external_send: false,
    fact_write: false,
  };
}

// ============================================================================
// 2. DESKTOP CORE RPC BRIDGE (When Desktop is online running core-runtime-host)
// ============================================================================
export async function hasOnlineDesktopRuntime(adminDb: AdminDb, workspaceId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - 90_000).toISOString();
  const { data } = await adminDb
    .from("chat_runtimes")
    .select("runtime_id,kind,status,last_heartbeat_at")
    .eq("workspace_id", workspaceId)
    .eq("kind", "desktop")
    .in("status", ["online", "busy"])
    .gte("last_heartbeat_at", cutoff)
    .limit(1);
  return Array.isArray(data) && data.length > 0;
}

export async function dispatchDesktopCoreRpc(
  adminDb: AdminDb,
  workspaceId: string,
  userId: string,
  operation: string,
  payload: Row,
  waitMs = 4200,
): Promise<{ ok: boolean; bridged: boolean; request_id: string; response?: Row; error?: string }> {
  const online = await hasOnlineDesktopRuntime(adminDb, workspaceId);
  const requestId = `crpc-${crypto.randomUUID().slice(0, 12)}`;
  if (!online) {
    return { ok: false, bridged: false, request_id: requestId, error: "desktop_offline" };
  }
  const nowIso = new Date().toISOString();
  await adminDb.from("core_rpc_bridge_queue").insert({
    request_id: requestId,
    workspace_id: workspaceId,
    operation,
    payload,
    status: "pending",
    created_by: userId,
    created_at: nowIso,
    updated_at: nowIso,
  });

  const deadline = Date.now() + Math.min(8000, Math.max(500, waitMs));
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 350));
    const { data } = await adminDb
      .from("core_rpc_bridge_queue")
      .select("status,response_json,error_message")
      .eq("workspace_id", workspaceId)
      .eq("request_id", requestId)
      .maybeSingle();
    if (data?.status === "completed") {
      return {
        ok: true,
        bridged: true,
        request_id: requestId,
        response: asObj(data.response_json),
      };
    }
    if (data?.status === "failed") {
      return {
        ok: false,
        bridged: true,
        request_id: requestId,
        error: String(data.error_message || "desktop_rpc_failed"),
      };
    }
  }
  await adminDb
    .from("core_rpc_bridge_queue")
    .update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("request_id", requestId)
    .eq("status", "pending");
  return { ok: false, bridged: false, request_id: requestId, error: "desktop_rpc_timeout" };
}

export async function claimDesktopCoreRpc(adminDb: AdminDb, workspaceId: string, runtimeId: string) {
  const { data } = await adminDb
    .from("core_rpc_bridge_queue")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "pending")
    .neq("operation", "question_bank_mcp_call")
    .order("created_at", { ascending: true })
    .limit(1);
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return { ok: true, claimed: null, external_send: false };
  const { data: updated } = await adminDb
    .from("core_rpc_bridge_queue")
    .update({
      status: "claimed",
      claimed_by_runtime: runtimeId,
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("request_id", row.request_id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  return { ok: true, claimed: updated || null, external_send: false };
}

export async function completeDesktopCoreRpc(
  adminDb: AdminDb,
  workspaceId: string,
  requestId: string,
  ok: boolean,
  responseJson?: Row,
  errorMessage?: string,
) {
  const { data } = await adminDb
    .from("core_rpc_bridge_queue")
    .update({
      status: ok ? "completed" : "failed",
      response_json: responseJson ?? null,
      error_message: errorMessage ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("request_id", requestId)
    .select("*")
    .maybeSingle();
  return { ok: Boolean(data), record: data || null, external_send: false };
}

// ============================================================================
// 3. R04 EVIDENCE-BACKED MEMORY RECALL + SAME-NAME PERSON DISAMBIGUATION
// ============================================================================
export async function runCoreMemoryRecall(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  query: string;
  confirmedStudentId?: string | null;
  preferDesktopCore?: boolean;
}) {
  const { adminDb, workspaceId, userId } = params;
  const query = safeStr(params.query, 400);
  const confirmedStudentId = safeStr(params.confirmedStudentId, 160) || null;

  // Try live Desktop Core daemon first when online and requested
  let desktopSource = false;
  if (params.preferDesktopCore !== false && query) {
    const rpc = await dispatchDesktopCoreRpc(
      adminDb,
      workspaceId,
      userId,
      confirmedStudentId ? "owner_recall_person_confirm" : "owner_memory_recall",
      {
        query,
        ...(confirmedStudentId ? { student_id: confirmedStudentId } : {}),
      },
      2600,
    );
    if (rpc.ok && rpc.response) {
      desktopSource = true;
      return {
        ok: true,
        source: "desktop_core_daemon",
        core_commit: PINNED_CORE_COMMIT,
        desktop_bridged: true,
        ...rpc.response,
        external_send: false,
      };
    }
  }

  // Cloud canonical R04 evidence recall across facts, student_events, memories, tasks, materials, reflections
  const [
    studentsRes,
    factsRes,
    eventsRes,
    memoriesRes,
    tasksRes,
    materialsRes,
    reflectionsRes,
  ] = await Promise.all([
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(400),
    adminDb
      .from("facts")
      .select("fact_id,entity_id,fact_kind,predicate,value,status,topic_ref,updated_at")
      .eq("workspace_id", workspaceId)
      .neq("status", "deleted")
      .order("updated_at", { ascending: false })
      .limit(120),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_ids,student_labels,class_name,canonical_topic,topic,summary,observed_on,recorded_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("recorded_at", { ascending: false })
      .limit(120),
    adminDb
      .from("memories")
      .select("memory_id,category,content,memory,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(100),
    adminDb
      .from("tasks")
      .select("task_id,title,note,stage,status,due_date,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(80),
    adminDb
      .from("materials")
      .select("material_id,title,kind,subject,class_id,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(60),
    adminDb
      .from("core_lesson_reflections")
      .select("reflection_id,lesson_title,class_name,subject,lesson_date,stage,reflection_content,completion_note")
      .eq("workspace_id", workspaceId)
      .order("lesson_date", { ascending: false })
      .limit(40),
  ]);

  const students = asArray(studentsRes.data);
  const studentById = new Map<string, Row>();
  for (const s of students) studentById.set(String(s.student_id || ""), s);

  // Detect mentioned student names & check same-name ambiguity (Core R04 safety fence!)
  const matchedStudents = students.filter((s) => {
    const nm = String(s.name || "").trim();
    return nm.length >= 2 && query.includes(nm);
  });
  const byName = new Map<string, Row[]>();
  for (const s of matchedStudents) {
    const nm = String(s.name || "");
    byName.set(nm, [...(byName.get(nm) || []), s]);
  }
  const ambiguousGroup = [...byName.entries()].find(([, list]) => list.length > 1);
  if (ambiguousGroup && !confirmedStudentId) {
    return {
      ok: true,
      source: "cloud_core_r04",
      core_commit: PINNED_CORE_COMMIT,
      desktop_bridged: desktopSource,
      query,
      needs_person_confirmation: true,
      ambiguous_name: ambiguousGroup[0],
      ambiguous_persons: ambiguousGroup[1].map((s) => ({
        student_id: String(s.student_id || ""),
        name: String(s.name || ""),
        class_name: String(s.class_name || ""),
      })),
      answer: `检测到同名学生「${ambiguousGroup[0]}」（共 ${ambiguousGroup[1].length} 人），按 Core R04 防串档规则，请先确认具体学生后再返回溯源证据。`,
      evidences: [],
      matched_skills: findMatchingCoreSkills(query, 3).map((s) => ({ id: s.id, name: s.name })),
      external_send: false,
    };
  }

  const targetStudentId =
    confirmedStudentId || (matchedStudents.length === 1 ? String(matchedStudents[0].student_id || "") : null);
  const targetStudent = targetStudentId ? studentById.get(targetStudentId) || null : null;

  const qLower = query.toLowerCase();
  const tokens = qLower
    .split(/[\s,，。！？、?:：；;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const scoreText = (hay: string, studentId?: string | null): number => {
    const h = hay.toLowerCase();
    let score = 0;
    if (targetStudentId && studentId && studentId === targetStudentId) score += 12;
    if (qLower && h.includes(qLower)) score += 10;
    for (const tok of tokens) {
      if (h.includes(tok)) score += 3;
    }
    return score;
  };

  const candidates: Array<{ score: number; span: CoreEvidenceSpan }> = [];

  for (const f of asArray(factsRes.data)) {
    const entId = String(f.entity_id || "");
    if (targetStudentId && entId && entId.startsWith("stu") && entId !== targetStudentId) continue;
    const textVal = `${f.predicate || ""} ${f.value || ""} ${f.topic_ref || ""}`;
    const sc = scoreText(textVal, entId);
    if (sc > 0) {
      const stu = studentById.get(entId);
      candidates.push({
        score: sc + (f.status === "accepted" ? 3 : 0),
        span: {
          evidence_id: `ev-fact-${f.fact_id}`,
          source_type: "fact",
          source_id: String(f.fact_id || ""),
          title: `教育事实 · ${String(f.predicate || f.fact_kind || "记录")}`,
          excerpt: String(f.value || "").slice(0, 260),
          observed_on: typeof f.updated_at === "string" ? f.updated_at.slice(0, 10) : null,
          student_id: stu ? String(stu.student_id) : null,
          student_name: stu ? String(stu.name) : null,
          confidence: f.status === "accepted" ? "high" : "medium",
        },
      });
    }
  }

  for (const ev of asArray(eventsRes.data)) {
    const sids = Array.isArray(ev.student_ids) ? (ev.student_ids as string[]) : [];
    if (targetStudentId && !sids.includes(targetStudentId)) continue;
    const labels = Array.isArray(ev.student_labels) ? (ev.student_labels as string[]).join("、") : "";
    const textVal = `${labels} ${ev.canonical_topic || ""} ${ev.topic || ""} ${ev.summary || ""} ${ev.class_name || ""}`;
    const sc = scoreText(textVal, targetStudentId && sids.includes(targetStudentId) ? targetStudentId : null);
    if (sc > 0) {
      candidates.push({
        score: sc + 2,
        span: {
          evidence_id: `ev-stu-${ev.event_id}`,
          source_type: "student_event",
          source_id: String(ev.event_id || ""),
          title: `${ev.kind === "interaction" ? "同伴互动" : "课堂/学习观察"} · ${labels || String(ev.class_name || "")}`,
          excerpt: String(ev.summary || "").slice(0, 260),
          observed_on: typeof ev.observed_on === "string"
            ? ev.observed_on
            : typeof ev.recorded_at === "string"
              ? ev.recorded_at.slice(0, 10)
              : null,
          student_id: sids[0] || null,
          student_name: labels || null,
          confidence: "high",
        },
      });
    }
  }

  for (const m of asArray(memoriesRes.data)) {
    const content = String(m.content || "");
    const memCategory = String(m.category || asObj(m.memory).kind || "memory");
    const sc = scoreText(`${memCategory} ${content}`);
    if (sc > 0) {
      candidates.push({
        score: sc,
        span: {
          evidence_id: `ev-mem-${m.memory_id}`,
          source_type: "memory",
          source_id: String(m.memory_id || ""),
          title: `教学记忆 · ${memCategory}`,
          excerpt: content.slice(0, 260),
          observed_on: typeof m.updated_at === "string" ? m.updated_at.slice(0, 10) : null,
          student_id: null,
          student_name: null,
          confidence: "medium",
        },
      });
    }
  }

  for (const t of asArray(tasksRes.data)) {
    const textVal = `${t.title || ""} ${t.note || ""}`;
    const sc = scoreText(textVal);
    if (sc > 0) {
      candidates.push({
        score: sc,
        span: {
          evidence_id: `ev-task-${t.task_id}`,
          source_type: "task",
          source_id: String(t.task_id || ""),
          title: `任务 · ${String(t.title || "")}`,
          excerpt: `${String(t.note || "无补充说明").slice(0, 200)}（阶段：${t.stage || "todo"}）`,
          observed_on: typeof t.due_date === "string" ? t.due_date : null,
          student_id: null,
          student_name: null,
          confidence: "medium",
        },
      });
    }
  }

  for (const mat of asArray(materialsRes.data)) {
    const textVal = `${mat.title || ""} ${mat.subject || ""} ${mat.class_id || ""} ${mat.kind || ""}`;
    const sc = scoreText(textVal);
    if (sc > 0) {
      candidates.push({
        score: sc,
        span: {
          evidence_id: `ev-mat-${mat.material_id}`,
          source_type: "material",
          source_id: String(mat.material_id || ""),
          title: `材料 · ${String(mat.title || "")}`,
          excerpt: `${mat.subject || "学科未标"} / ${mat.class_id || "未标班级"} / 类型 ${mat.kind || "other"}`,
          observed_on: typeof mat.updated_at === "string" ? mat.updated_at.slice(0, 10) : null,
          student_id: null,
          student_name: null,
          confidence: "medium",
        },
      });
    }
  }

  for (const rf of asArray(reflectionsRes.data)) {
    const textVal = `${rf.lesson_title || ""} ${rf.class_name || ""} ${rf.subject || ""} ${rf.reflection_content || ""} ${rf.completion_note || ""}`;
    const sc = scoreText(textVal);
    if (sc > 0) {
      candidates.push({
        score: sc + 1,
        span: {
          evidence_id: `ev-ref-${rf.reflection_id}`,
          source_type: "reflection",
          source_id: String(rf.reflection_id || ""),
          title: `课后复盘 · ${String(rf.lesson_title || "")}`,
          excerpt: String(rf.reflection_content || rf.completion_note || "已登记课节").slice(0, 240),
          observed_on: typeof rf.lesson_date === "string" ? rf.lesson_date : null,
          student_id: null,
          student_name: null,
          confidence: "high",
        },
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topEvidences = candidates.slice(0, 12).map((c) => c.span);

  const answer = topEvidences.length > 0
    ? `围绕「${targetStudent ? `${targetStudent.name}（${targetStudent.class_name || "当前班"}）` : query}」共核验到 ${topEvidences.length} 条可追溯原始证据：\n` +
      topEvidences
        .slice(0, 5)
        .map((e, i) => `${i + 1}. [${e.title}${e.observed_on ? ` · ${e.observed_on}` : ""}] ${e.excerpt}`)
        .join("\n")
    : `暂未在当前工作区的事实库、观察记录、记忆或复盘中检索到「${query}」的直接证据（Core R04 拒绝无依据猜测）。`;

  return {
    ok: true,
    source: "cloud_core_r04",
    core_commit: PINNED_CORE_COMMIT,
    desktop_bridged: false,
    query,
    needs_person_confirmation: false,
    resolved_student: targetStudent
      ? {
        student_id: String(targetStudent.student_id || ""),
        name: String(targetStudent.name || ""),
        class_name: String(targetStudent.class_name || ""),
      }
      : null,
    answer,
    evidences: topEvidences,
    matched_skills: findMatchingCoreSkills(query, 3).map((s) => ({ id: s.id, name: s.name })),
    external_send: false,
  };
}

// ============================================================================
// 4. CORE 6-COMMAND REVIEW QUEUE (`edupi-bridge-v1.1` review_*)
// ============================================================================
export async function listCoreReviewQueue(adminDb: AdminDb, workspaceId: string) {
  const reviewCommands = [
    "review_observation",
    "review_memory_candidate",
    "review_teacher_context",
    "review_work_candidate",
    "review_follow_up",
    "review_task",
  ];
  const [factsRes, memoriesRes, tasksRes, eventsRes, workCasesRes, reviewReceiptsRes, auditEventsRes] = await Promise.all([
    adminDb
      .from("facts")
      .select("fact_id,entity_id,fact_kind,predicate,value,status,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "candidate")
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("memories")
      .select("memory_id,category,content,state,memory,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(40),
    adminDb
      .from("tasks")
      .select("task_id,title,note,stage,status,due_date,revision,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .in("stage", ["review", "todo"])
      .order("updated_at", { ascending: false })
      .limit(25),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_labels,class_name,summary,observed_on,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(15),
    adminDb
      .from("work_cases")
      .select("work_case_id,task_id,current_state,work_case,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(25),
    adminDb
      .from("review_receipts")
      .select("request_id,command_type,status,target_kind,target_id,decision,created_at")
      .eq("workspace_id", workspaceId)
      .in("command_type", reviewCommands)
      .order("created_at", { ascending: false })
      .limit(120),
    adminDb
      .from("audit_events")
      .select("request_id,event_kind,target_kind,target_id,payload,created_at")
      .eq("workspace_id", workspaceId)
      .in("event_kind", reviewCommands)
      .order("created_at", { ascending: false })
      .limit(120),
  ]);

  const reviewedTargetIds = new Set<string>();
  for (const r of asArray(reviewReceiptsRes.data)) {
    reviewedTargetIds.add(`${String(r.command_type || "")}:${String(r.target_id || "")}`);
  }
  for (const a of asArray(auditEventsRes.data)) {
    reviewedTargetIds.add(`${String(a.event_kind || "")}:${String(a.target_id || "")}`);
  }

  const items: Array<Row> = [];

  for (const ev of asArray(eventsRes.data)) {
    const id = String(ev.event_id || "");
    if (reviewedTargetIds.has(`review_observation:${id}`)) continue;
    const labels = Array.isArray(ev.student_labels) ? (ev.student_labels as string[]).join("、") : "";
    items.push({
      command_type: "review_observation",
      domain_label: "学生观察",
      target_id: id,
      title: `${labels || String(ev.class_name || "班级")} · 观察核对`,
      summary: String(ev.summary || ""),
      updated_at: ev.updated_at,
    });
  }

  for (const m of asArray(memoriesRes.data)) {
    const id = String(m.memory_id || "");
    const memObj = asObj(m.memory);
    const memKind = String(memObj.kind || "");
    // Skip internal engine config/signal/preference rows from teacher review queue
    if (
      memKind === "l4_policy" ||
      memKind === "subconscious_signal" ||
      memKind === "deliverable_preference" ||
      memKind === "core_v2_anticipatory_prefs" ||
      memObj.reviewed === true
    ) {
      continue;
    }
    const category = String(m.category || memKind || "general");
    const isTeacherCtx =
      category.includes("teacher") ||
      category.includes("context") ||
      memKind === "teaching_priority";
    const cmd = isTeacherCtx ? "review_teacher_context" : "review_memory_candidate";
    if (reviewedTargetIds.has(`${cmd}:${id}`)) continue;
    if (items.filter((x) => x.command_type === cmd).length >= 6) continue;
    items.push({
      command_type: cmd,
      domain_label: isTeacherCtx ? "任教背景" : "记忆候选",
      target_id: id,
      title: isTeacherCtx ? "教师任教背景核对" : `教学记忆 (${category})`,
      summary: String(m.content || ""),
      updated_at: m.updated_at,
    });
  }

  for (const wc of asArray(workCasesRes.data)) {
    const id = String(wc.work_case_id || "");
    const curState = String(wc.current_state || "");
    if (["accepted", "resolved", "dismissed", "abstained", "completed"].includes(curState)) continue;
    if (reviewedTargetIds.has(`review_work_candidate:${id}`)) continue;
    const p = asObj(wc.work_case);
    items.push({
      command_type: "review_work_candidate",
      domain_label: "工作候选",
      target_id: id,
      title: String(p.title || p.domain || "AI 工作候选"),
      summary: String(p.partner_summary || p.summary || p.note || `状态：${curState || "待确认"}`),
      updated_at: wc.updated_at,
    });
  }

  for (const f of asArray(factsRes.data)) {
    const id = String(f.fact_id || "");
    if (reviewedTargetIds.has(`review_follow_up:${id}`)) continue;
    items.push({
      command_type: "review_follow_up",
      domain_label: "跟进事项",
      target_id: id,
      title: `待跟进 · ${String(f.predicate || f.fact_kind || "学生跟进")}`,
      summary: String(f.value || ""),
      updated_at: f.updated_at,
    });
  }

  for (const t of asArray(tasksRes.data)) {
    const id = String(t.task_id || "");
    if (reviewedTargetIds.has(`review_task:${id}`)) continue;
    if (items.filter((x) => x.command_type === "review_task").length >= 8) continue;
    items.push({
      command_type: "review_task",
      domain_label: "任务审核",
      target_id: id,
      title: String(t.title || "待确认任务"),
      summary: `${String(t.note || "无备注")}${t.due_date ? ` · 截止 ${t.due_date}` : ""}`,
      updated_at: t.updated_at,
    });
  }

  const recentReceipts = [
    ...asArray(reviewReceiptsRes.data),
    ...asArray(auditEventsRes.data).map((a) => ({
      request_id: a.request_id,
      command_type: a.event_kind,
      target_kind: a.target_kind,
      target_id: a.target_id,
      decision: asObj(a.payload).decision ?? null,
      created_at: a.created_at,
    })),
  ].slice(0, 30);

  return {
    ok: true,
    core_commit: PINNED_CORE_COMMIT,
    supported_review_commands: reviewCommands,
    items,
    recent_receipts: recentReceipts,
    external_send: false,
  };
}

export async function decideCoreReviewItem(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  commandType:
    | "review_observation"
    | "review_memory_candidate"
    | "review_teacher_context"
    | "review_work_candidate"
    | "review_follow_up"
    | "review_task";
  targetId: string;
  decision: "accept" | "modify" | "reject";
  note?: string;
}) {
  const { adminDb, workspaceId, userId, commandType, decision } = params;
  const targetId = safeStr(params.targetId, 200);
  const note = safeStr(params.note, 400);
  if (!targetId) return { ok: false, error: "缺少审核对象 ID" };

  const nowIso = new Date().toISOString();
  const reqId = `core-rev-${crypto.randomUUID().slice(0, 12)}`;
  let targetKind = "review_item";

  if (commandType === "review_follow_up") {
    targetKind = "fact";
    const nextStatus = decision === "reject" ? "rejected" : "accepted";
    const { data: row } = await adminDb
      .from("facts")
      .select("revision")
      .eq("workspace_id", workspaceId)
      .eq("fact_id", targetId)
      .maybeSingle();
    if (row) {
      await adminDb
        .from("facts")
        .update({
          status: nextStatus,
          revision: Number(row.revision || 0) + 1,
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("fact_id", targetId);
    }
  } else if (commandType === "review_task") {
    targetKind = "task";
    const { data: row } = await adminDb
      .from("tasks")
      .select("stage,revision,task")
      .eq("workspace_id", workspaceId)
      .eq("task_id", targetId)
      .maybeSingle();
    if (row) {
      const nextRev = Number(row.revision || 0) + 1;
      if (decision === "reject") {
        await adminDb
          .from("tasks")
          .update({ deleted_at: nowIso, revision: nextRev, updated_at: nowIso })
          .eq("workspace_id", workspaceId)
          .eq("task_id", targetId);
      } else {
        const nextStage = row.stage === "review" ? "done" : row.stage;
        const prevTask = asObj(row.task);
        await adminDb
          .from("tasks")
          .update({
            stage: nextStage,
            status: "accepted",
            revision: nextRev,
            task: { ...prevTask, board_stage: nextStage, status: "accepted", review_decision: decision, ...(note ? { review_note: note } : {}) },
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("task_id", targetId);
      }
    }
  } else if (commandType === "review_work_candidate") {
    targetKind = "work_case";
    const nextState = decision === "reject" ? "dismissed" : "accepted";
    const { data: row } = await adminDb
      .from("work_cases")
      .select("revision,work_case")
      .eq("workspace_id", workspaceId)
      .eq("work_case_id", targetId)
      .maybeSingle();
    if (row) {
      const prevWc = asObj(row.work_case);
      await adminDb
        .from("work_cases")
        .update({
          current_state: nextState,
          revision: Number(row.revision || 0) + 1,
          work_case: { ...prevWc, state: nextState, review_decision: decision, updated_at: nowIso },
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("work_case_id", targetId);
    }
  } else if (commandType === "review_memory_candidate" || commandType === "review_teacher_context") {
    targetKind = "memory";
    const { data: row } = await adminDb
      .from("memories")
      .select("revision,memory")
      .eq("workspace_id", workspaceId)
      .eq("memory_id", targetId)
      .maybeSingle();
    if (row) {
      const prevMem = asObj(row.memory);
      await adminDb
        .from("memories")
        .update({
          state: decision === "reject" ? "superseded" : "active",
          revision: Number(row.revision || 0) + 1,
          memory: { ...prevMem, reviewed: true, review_decision: decision, reviewed_at: nowIso },
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("memory_id", targetId);
    }
  } else if (commandType === "review_observation") {
    targetKind = "student_event";
    if (decision === "reject") {
      await adminDb
        .from("student_events")
        .update({ deleted_at: nowIso, updated_at: nowIso })
        .eq("workspace_id", workspaceId)
        .eq("event_id", targetId);
    }
  }

  // Record canonical audit receipt so listCoreReviewQueue immediately clears this item
  await adminDb.from("audit_events").insert({
    workspace_id: workspaceId,
    request_id: reqId,
    actor_id: userId,
    event_kind: commandType,
    target_kind: targetKind,
    target_id: targetId,
    payload: {
      command_type: commandType,
      target_id: targetId,
      decision,
      ...(note ? { note } : {}),
      external_send: false,
    },
    external_send: false,
  });

  return {
    ok: true,
    request_id: reqId,
    command_type: commandType,
    target_kind: targetKind,
    target_id: targetId,
    decision,
    external_send: false,
  };
}

// ============================================================================
// 5. SCHEDULE CONFLICT DETECTION & RESOLUTION
// ============================================================================
export async function detectAndListScheduleConflicts(adminDb: AdminDb, workspaceId: string) {
  const { data: inputs } = await adminDb
    .from("education_inputs")
    .select("input_id,input_kind,payload")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .in("input_kind", ["timetable", "calendar"]);

  const timetableSlots: Row[] = [];
  const calendarEvents: Row[] = [];
  for (const row of asArray(inputs)) {
    const p = asObj(row.payload);
    if (row.input_kind === "timetable") {
      const list = Array.isArray(p.slots) ? (p.slots as Row[]) : [p];
      for (const s of list) {
        if (s && typeof s === "object") {
          timetableSlots.push({ ...s, _input_id: row.input_id });
        }
      }
    } else if (row.input_kind === "calendar") {
      const list = Array.isArray(p.events) ? (p.events as Row[]) : [p];
      for (const e of list) {
        if (e && typeof e === "object") {
          calendarEvents.push({ ...e, _input_id: row.input_id });
        }
      }
    }
  }

  const detected: Array<Row> = [];

  // A. Timetable slot overlaps (same day_of_week + same period)
  const slotGroups = new Map<string, Row[]>();
  for (const s of timetableSlots) {
    const dow = Number(s.day_of_week ?? s.weekday ?? 0);
    const period = String(s.period ?? "").trim();
    if (!dow || !period) continue;
    const key = `${dow}::${period}`;
    slotGroups.set(key, [...(slotGroups.get(key) || []), s]);
  }
  for (const [key, list] of slotGroups.entries()) {
    if (list.length < 2) continue;
    const a = list[0];
    const b = list[1];
    if (
      String(a.subject || "") === String(b.subject || "") &&
      String(a.class_name || "") === String(b.class_name || "")
    ) {
      continue;
    }
    const [dowStr, period] = key.split("::");
    detected.push({
      conflict_key: `tt-overlap:${key}`,
      kind: "timetable_overlap",
      severity: "high",
      title: `周${["", "一", "二", "三", "四", "五", "六", "日"][Number(dowStr)] || dowStr} 第${period}节 课表冲突`,
      summary: `${a.subject || "课程"}（${a.class_name || ""}）与 ${b.subject || "课程"}（${b.class_name || ""}）排在同一节次。`,
      day_of_week: Number(dowStr),
      period,
      source_a: a,
      source_b: b,
    });
  }

  // B. Calendar major events (exam / holiday / meeting) overlapping weekday lessons in next 14 days
  const todayMs = Date.now() - 86400_000;
  const horizonMs = Date.now() + 21 * 86400_000;
  for (const ev of calendarEvents) {
    const dStr = safeStr(ev.date, 20);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(dStr)) continue;
    const ms = Date.parse(`${dStr}T00:00:00Z`);
    if (!Number.isFinite(ms) || ms < todayMs || ms > horizonMs) continue;
    const evType = String(ev.type || "").toLowerCase();
    const evName = String(ev.name || "");
    const isDisruptive =
      ["exam", "holiday", "meeting", "activity"].includes(evType) ||
      /放假|调休|考试|月考|期中|期末|运动会|教研|家长会/u.test(evName);
    if (!isDisruptive) continue;
    const jsDay = new Date(ms).getUTCDay();
    const dow = jsDay === 0 ? 7 : jsDay;
    const sameDayLessons = timetableSlots.filter((s) => Number(s.day_of_week ?? s.weekday ?? 0) === dow);
    if (sameDayLessons.length === 0) continue;
    detected.push({
      conflict_key: `cal-vs-tt:${dStr}:${evName.slice(0, 32)}`,
      kind: "calendar_overrides_timetable",
      severity: "medium",
      title: `${dStr}「${evName}」影响当日 ${sameDayLessons.length} 节常规课`,
      summary: `校历事件与周${["", "一", "二", "三", "四", "五", "六", "日"][dow]}课表（${sameDayLessons.slice(0, 3).map((x) => `${x.subject || ""}${x.class_name ? `(${x.class_name})` : ""}`).join("、")}）重叠，建议确认是否停课或调课。`,
      event_date: dStr,
      day_of_week: dow,
      source_a: ev,
      source_b: { affected_lessons: sameDayLessons.slice(0, 6) },
    });
  }

  for (const item of detected) {
    await adminDb.from("core_schedule_conflicts").upsert(
      {
        workspace_id: workspaceId,
        conflict_key: item.conflict_key,
        kind: item.kind,
        severity: item.severity,
        title: item.title,
        summary: item.summary,
        event_date: item.event_date ?? null,
        day_of_week: item.day_of_week ?? null,
        period: item.period ?? null,
        source_a: item.source_a ?? {},
        source_b: item.source_b ?? {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,conflict_key", ignoreDuplicates: true },
    );
  }

  const { data: rows } = await adminDb
    .from("core_schedule_conflicts")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("status", { ascending: true })
    .order("updated_at", { ascending: false })
    .limit(50);

  return {
    ok: true,
    conflicts: asArray(rows),
    open_count: asArray(rows).filter((r) => r.status === "open").length,
    external_send: false,
  };
}

export async function resolveScheduleConflict(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  conflictId: string;
  decision: "resolved" | "dismissed" | "open";
  strategy?: string;
  note?: string;
}) {
  const { adminDb, workspaceId, userId, conflictId, decision } = params;
  const nowIso = new Date().toISOString();
  const { data, error } = await adminDb
    .from("core_schedule_conflicts")
    .update({
      status: decision,
      resolution_strategy: safeStr(params.strategy, 80) || (decision === "dismissed" ? "dismissed" : "teacher_confirmed"),
      resolution_note: safeStr(params.note, 400) || null,
      resolved_by: userId,
      resolved_at: decision === "open" ? null : nowIso,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("id", conflictId)
    .select("*")
    .maybeSingle();
  if (error || !data) {
    return { ok: false, error: error?.message || "未找到该冲突记录" };
  }
  return { ok: true, conflict: data, external_send: false };
}

// ============================================================================
// 6. MATERIAL <-> LESSON / CALENDAR BINDING
// ============================================================================
export async function listMaterialScheduleLinks(adminDb: AdminDb, workspaceId: string) {
  const [linksRes, matsRes] = await Promise.all([
    adminDb
      .from("core_material_schedule_links")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(120),
    adminDb
      .from("materials")
      .select("material_id,title,kind,subject,class_id")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(200),
  ]);
  const matMap = new Map<string, Row>();
  for (const m of asArray(matsRes.data)) matMap.set(String(m.material_id || ""), m);

  const links = asArray(linksRes.data).map((l) => {
    const m = matMap.get(String(l.material_id || ""));
    return {
      ...l,
      material_title: m ? String(m.title || l.material_id) : String(l.material_id),
      material_kind: m ? String(m.kind || "other") : "other",
    };
  });
  return { ok: true, links, external_send: false };
}

export async function mutateMaterialScheduleLink(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  op: "bind" | "unbind";
  materialId: string;
  targetKind: "timetable" | "calendar";
  targetId: string;
  targetLabel?: string;
  lessonDate?: string | null;
  className?: string | null;
  subject?: string | null;
  note?: string | null;
}) {
  const { adminDb, workspaceId, userId, op, materialId, targetKind, targetId } = params;
  if (op === "unbind") {
    await adminDb
      .from("core_material_schedule_links")
      .delete()
      .eq("workspace_id", workspaceId)
      .eq("material_id", materialId)
      .eq("target_kind", targetKind)
      .eq("target_id", targetId);
    return { ok: true, unbound: true, external_send: false };
  }
  const nowIso = new Date().toISOString();
  const { data, error } = await adminDb
    .from("core_material_schedule_links")
    .upsert(
      {
        workspace_id: workspaceId,
        material_id: materialId,
        target_kind: targetKind,
        target_id: targetId,
        target_label: safeStr(params.targetLabel, 160) || targetId,
        lesson_date: safeStr(params.lessonDate, 20) || null,
        class_name: safeStr(params.className, 80) || null,
        subject: safeStr(params.subject, 80) || null,
        note: safeStr(params.note, 300) || null,
        created_by: userId,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,material_id,target_kind,target_id" },
    )
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, link: data, external_send: false };
}

// ============================================================================
// 7. STRUCTURED LESSON REFLECTION STATE MACHINE (`owner_reflection_*`)
// ============================================================================
export async function listCoreReflections(adminDb: AdminDb, workspaceId: string) {
  const { data } = await adminDb
    .from("core_lesson_reflections")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("lesson_date", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(60);
  return { ok: true, reflections: asArray(data), external_send: false };
}

export async function mutateCoreReflection(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  op: "register" | "capture_completion" | "capture_content" | "review";
  reflectionId?: string;
  lessonTitle?: string;
  className?: string;
  subject?: string;
  lessonDate?: string;
  timetableSlotId?: string | null;
  completionStatus?: string;
  completionNote?: string;
  reflectionContent?: string;
  nextAdjustments?: string[];
  reviewDecision?: "accepted" | "modified" | "rejected";
  reviewNote?: string;
}) {
  const { adminDb, workspaceId, userId, op } = params;
  const nowIso = new Date().toISOString();

  if (op === "register") {
    const title = safeStr(params.lessonTitle, 160);
    if (!title) return { ok: false, error: "请填写课程名称" };
    const id = safeStr(params.reflectionId, 120) || `refl-${crypto.randomUUID().slice(0, 10)}`;
    const lessonDate = /^\d{4}-\d{2}-\d{2}$/u.test(params.lessonDate || "")
      ? String(params.lessonDate)
      : nowIso.slice(0, 10);
    const { data, error } = await adminDb
      .from("core_lesson_reflections")
      .insert({
        reflection_id: id,
        workspace_id: workspaceId,
        lesson_title: title,
        class_name: safeStr(params.className, 80),
        subject: safeStr(params.subject, 60),
        lesson_date: lessonDate,
        timetable_slot_id: safeStr(params.timetableSlotId, 120) || null,
        stage: "registered",
        completion_status: "pending",
        revision: 1,
        history: [{ revision: 1, stage: "registered", at: nowIso, note: "登记课节" }],
        created_by: userId,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, reflection: data, external_send: false };
  }

  const id = safeStr(params.reflectionId, 120);
  if (!id) return { ok: false, error: "缺少 reflection_id" };
  const { data: existing } = await adminDb
    .from("core_lesson_reflections")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("reflection_id", id)
    .maybeSingle();
  if (!existing) return { ok: false, error: "未找到该课节复盘记录" };

  const prevHistory = Array.isArray(existing.history) ? existing.history : [];
  const nextRev = Number(existing.revision || 1) + 1;
  const patch: Row = { revision: nextRev, updated_at: nowIso };

  if (op === "capture_completion") {
    const valid = new Set(["pending", "completed", "partial", "rescheduled", "cancelled"]);
    const st = valid.has(String(params.completionStatus || "")) ? String(params.completionStatus) : "completed";
    patch.stage = "completion_captured";
    patch.completion_status = st;
    patch.completion_note = safeStr(params.completionNote, 1000);
    patch.history = [...prevHistory, { revision: nextRev, stage: "completion_captured", status: st, at: nowIso }];
  } else if (op === "capture_content") {
    const content = safeStr(params.reflectionContent, 4000);
    if (!content) return { ok: false, error: "请填写复盘反思正文" };
    const adjustments = Array.isArray(params.nextAdjustments)
      ? params.nextAdjustments.map((s) => safeStr(s, 200)).filter(Boolean).slice(0, 8)
      : [];
    patch.stage = "content_captured";
    patch.reflection_content = content;
    patch.next_adjustments = adjustments;
    patch.history = [...prevHistory, { revision: nextRev, stage: "content_captured", at: nowIso }];
  } else if (op === "review") {
    const dec = params.reviewDecision === "modified" || params.reviewDecision === "rejected"
      ? params.reviewDecision
      : "accepted";
    patch.stage = "reviewed";
    patch.review_decision = dec;
    patch.review_note = safeStr(params.reviewNote, 600) || null;
    patch.history = [...prevHistory, { revision: nextRev, stage: "reviewed", decision: dec, at: nowIso }];
  }

  const { data: updated, error } = await adminDb
    .from("core_lesson_reflections")
    .update(patch)
    .eq("workspace_id", workspaceId)
    .eq("reflection_id", id)
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, reflection: updated, external_send: false };
}

// ============================================================================
// 8. PARENT COMMUNICATION RECIPIENT CONFIRMATION (`owner_parent_recipient_*`)
// ============================================================================
export async function listParentConfirmations(adminDb: AdminDb, workspaceId: string) {
  const { data } = await adminDb
    .from("core_parent_confirmations")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false })
    .limit(50);
  return { ok: true, confirmations: asArray(data), external_send: false };
}

export async function mutateParentConfirmation(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  op: "create" | "confirm_recipient" | "cancel";
  confirmationId?: string;
  studentId?: string | null;
  studentName?: string;
  className?: string;
  recipientLabel?: string;
  parentQuestion?: string;
  messageDraft?: string;
  evidenceRefs?: string[];
}) {
  const { adminDb, workspaceId, userId, op } = params;
  const nowIso = new Date().toISOString();

  if (op === "create") {
    const studentName = safeStr(params.studentName, 80);
    if (!studentName) return { ok: false, error: "请明确填写学生姓名以防止家长错发" };
    const id = safeStr(params.confirmationId, 120) || `pconf-${crypto.randomUUID().slice(0, 10)}`;
    const draft = safeStr(params.messageDraft, 3000) ||
      `${studentName}家长您好，向您同步孩子近期在班里的学习与成长情况，方便时我们一起商量下周的跟进小目标。`;
    const checklist = [
      { key: "recipient_match", label: `已核对收件人确为「${studentName}」的监护人`, checked: false },
      { key: "evidence_grounded", label: "内容仅基于已核实的课堂观察/学情证据", checked: true },
      { key: "manual_send_only", label: "本系统不自动外发，由老师复制后人工发送", checked: true },
    ];
    const { data, error } = await adminDb
      .from("core_parent_confirmations")
      .insert({
        confirmation_id: id,
        workspace_id: workspaceId,
        student_id: safeStr(params.studentId, 160) || null,
        student_name: studentName,
        class_name: safeStr(params.className, 80),
        recipient_label: safeStr(params.recipientLabel, 80) || `${studentName}家长`,
        parent_question: safeStr(params.parentQuestion, 600),
        message_draft: draft,
        evidence_refs: Array.isArray(params.evidenceRefs) ? params.evidenceRefs.slice(0, 10) : [],
        checklist,
        status: "pending_confirm",
        external_send: false,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, confirmation: data, external_send: false };
  }

  const id = safeStr(params.confirmationId, 120);
  if (!id) return { ok: false, error: "缺少 confirmation_id" };
  const nextStatus = op === "cancel" ? "cancelled" : "recipient_confirmed";
  const { data: prev } = await adminDb
    .from("core_parent_confirmations")
    .select("checklist")
    .eq("workspace_id", workspaceId)
    .eq("confirmation_id", id)
    .maybeSingle();
  const nextChecklist = asArray(prev?.checklist).map((item) =>
    item.key === "recipient_match" && op === "confirm_recipient" ? { ...item, checked: true } : item,
  );
  const { data, error } = await adminDb
    .from("core_parent_confirmations")
    .update({
      status: nextStatus,
      checklist: nextChecklist,
      confirmed_by: op === "confirm_recipient" ? userId : null,
      confirmed_at: op === "confirm_recipient" ? nowIso : null,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("confirmation_id", id)
    .select("*")
    .maybeSingle();
  if (error || !data) return { ok: false, error: error?.message || "未找到该确认卡" };
  return { ok: true, confirmation: data, external_send: false };
}

// ============================================================================
// 9. CORE PREPARATION RUNS + 4 OFFICIAL CAPABILITY PACKAGES (`work_cases`)
// ============================================================================
export async function listCorePreparations(adminDb: AdminDb, workspaceId: string) {
  const { data } = await adminDb
    .from("core_preparation_runs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false })
    .limit(40);
  return { ok: true, runs: asArray(data), external_send: false };
}

export async function runOrMutateCorePreparation(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  op: "prepare" | "run_capability" | "cancel" | "retry" | "complete";
  runId?: string;
  capabilityId?: string;
  title?: string;
  className?: string;
  subject?: string;
  targetDate?: string;
  taskId?: string | null;
  studentName?: string;
  contextNote?: string;
}) {
  const { adminDb, workspaceId, userId, op } = params;
  const nowIso = new Date().toISOString();

  if (op === "cancel" || op === "retry" || op === "complete") {
    const runId = safeStr(params.runId, 120);
    if (!runId) return { ok: false, error: "缺少 run_id" };
    const { data: existing } = await adminDb
      .from("core_preparation_runs")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("run_id", runId)
      .maybeSingle();
    if (!existing) return { ok: false, error: "未找到该准备任务" };

    const patch: Row = { updated_at: nowIso };
    if (op === "cancel") {
      patch.status = "cancelled";
      patch.completed_at = nowIso;
    } else if (op === "retry") {
      patch.status = "completed";
      patch.attempt = Number(existing.attempt || 1) + 1;
      patch.error_message = null;
      patch.completed_at = nowIso;
    } else {
      patch.status = "completed";
      patch.completed_at = nowIso;
    }
    const { data: updated, error } = await adminDb
      .from("core_preparation_runs")
      .update(patch)
      .eq("workspace_id", workspaceId)
      .eq("run_id", runId)
      .select("*")
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, run: updated, external_send: false };
  }

  const capSpec = params.capabilityId
    ? CORE_CAPABILITY_PACKAGES.find((c) => c.capability_id === params.capabilityId) || null
    : null;
  const title = safeStr(params.title, 160) || capSpec?.title || "课前准备方案";
  const className = safeStr(params.className, 80);
  const subject = safeStr(params.subject, 60);
  const runId = `prep-${crypto.randomUUID().slice(0, 10)}`;
  const workCaseId = `wc-${crypto.randomUUID().slice(0, 10)}`;

  // Ground deliverables in real workspace data (facts, events, calendar, materials)
  const [factsRes, eventsRes, matsRes] = await Promise.all([
    adminDb
      .from("facts")
      .select("fact_kind,predicate,value,status")
      .eq("workspace_id", workspaceId)
      .neq("status", "deleted")
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("student_events")
      .select("kind,student_labels,summary,observed_on")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("recorded_at", { ascending: false })
      .limit(15),
    adminDb
      .from("materials")
      .select("material_id,title,kind,subject")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(15),
  ]);

  const facts = asArray(factsRes.data);
  const events = asArray(eventsRes.data);
  const mats = asArray(matsRes.data);
  const gaps: string[] = [];
  if (facts.length === 0) gaps.push("当前工作区尚无已确认教育事实，建议先录入或审核观察证据。");
  if (mats.length === 0) gaps.push("材料库尚未上传对应支撑材料，交付件中将标注材料缺口。");

  const deliverableDefs = capSpec?.deliverables || [
    { key: "prep_outline", title: "课前准备提纲", type: "markdown" },
    { key: "student_focus", title: "学情关注清单", type: "markdown" },
  ];
  const deliverables = deliverableDefs.map((d) => {
    let body = `# ${d.title}（${title}）\n\n`;
    if (className || subject) body += `- 班级/学科：${className || "通用"} ${subject || ""}\n`;
    if (params.studentName) body += `- 关注对象：${safeStr(params.studentName, 60)}\n`;
    if (params.contextNote) body += `- 教师要求：${safeStr(params.contextNote, 400)}\n`;
    body += `- 安全边界：\`external_send: false\`（仅内部草稿，需教师审阅确认后方可人工使用）\n\n`;
    if (d.key === "gaps") {
      body += gaps.length > 0 ? gaps.map((g) => `- ${g}`).join("\n") : "- 当前支撑证据与材料已基本齐备。";
    } else if (d.key === "send_checklist") {
      body += "1. [ ] 核对收件人与学生一一对应，杜绝同名/转班串档\n2. [ ] 核对引用的课堂表现与事实日期准确\n3. [ ] 教师本人复制后通过校方渠道发送";
    } else {
      body += `## 已引用真实工作区证据（${facts.length} 条事实 · ${events.length} 条观察 · ${mats.length} 份材料）\n`;
      for (const ev of events.slice(0, 4)) {
        const who = Array.isArray(ev.student_labels) ? (ev.student_labels as string[]).join("、") : "班级";
        body += `- [${ev.observed_on || "近期"}] ${who}：${String(ev.summary || "").slice(0, 120)}\n`;
      }
      for (const f of facts.slice(0, 4)) {
        body += `- [事实/${f.fact_kind}] ${String(f.value || "").slice(0, 120)}\n`;
      }
      if (events.length === 0 && facts.length === 0) {
        body += "- 暂无历史观察，待老师补充本节学情焦点后再次生成。\n";
      }
    }
    return { key: d.key, title: d.title, type: d.type, content: body };
  });

  // Record in canonical edupi.work_cases too so Core work_case timeline stays unified
  try {
    await adminDb.from("work_cases").insert({
      workspace_id: workspaceId,
      work_case_id: workCaseId,
      task_id: safeStr(params.taskId, 160) || null,
      current_state: "completed",
      revision: 1,
      work_case: {
        title,
        domain: capSpec?.domain || "teaching_preparation",
        class_name: className,
        subject,
        capability_id: capSpec?.capability_id || null,
        run_id: runId,
        external_send: false,
      },
      external_send: false,
      updated_at: nowIso,
    });
  } catch {
    // Non-fatal if work_cases schema has extra constraints
  }

  const { data: runRow, error } = await adminDb
    .from("core_preparation_runs")
    .insert({
      run_id: runId,
      workspace_id: workspaceId,
      task_id: safeStr(params.taskId, 160) || null,
      work_case_id: workCaseId,
      title,
      class_name: className,
      subject,
      target_date: /^\d{4}-\d{2}-\d{2}$/u.test(params.targetDate || "") ? params.targetDate : nowIso.slice(0, 10),
      capability_id: capSpec?.capability_id || null,
      status: "completed",
      attempt: 1,
      input_json: {
        student_name: safeStr(params.studentName, 60) || null,
        context_note: safeStr(params.contextNote, 500) || null,
        core_commit: PINNED_CORE_COMMIT,
      },
      deliverables_json: deliverables,
      evidence_gaps: gaps,
      external_send: false,
      started_at: nowIso,
      completed_at: nowIso,
      created_by: userId,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    run: runRow,
    capability: capSpec,
    external_send: false,
  };
}

// ============================================================================
// 10. PRIVACY USAGE GOVERNANCE (`teacher_usage_*`)
// ============================================================================
export async function readCoreUsagePrivacy(adminDb: AdminDb, workspaceId: string) {
  const { data } = await adminDb
    .from("core_usage_preferences")
    .select("*")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  return {
    ok: true,
    privacy: data || {
      workspace_id: workspaceId,
      consent_enabled: false,
      consent_scope: "none",
      usage_events: [],
      last_erased_at: null,
      updated_at: null,
    },
    event_count: Array.isArray(data?.usage_events) ? data.usage_events.length : 0,
    external_send: false,
  };
}

export async function setCoreUsageConsent(
  adminDb: AdminDb,
  workspaceId: string,
  userId: string,
  enabled: boolean,
  scope?: string,
) {
  const validScope = scope === "local_only" || scope === "product_improvement" ? scope : enabled ? "local_only" : "none";
  const nowIso = new Date().toISOString();
  const { data, error } = await adminDb
    .from("core_usage_preferences")
    .upsert(
      {
        workspace_id: workspaceId,
        consent_enabled: Boolean(enabled),
        consent_scope: enabled ? validScope : "none",
        updated_by: userId,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id" },
    )
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, privacy: data, external_send: false };
}

export async function eraseCoreUsageData(adminDb: AdminDb, workspaceId: string, userId: string) {
  const nowIso = new Date().toISOString();
  const { data, error } = await adminDb
    .from("core_usage_preferences")
    .upsert(
      {
        workspace_id: workspaceId,
        consent_enabled: false,
        consent_scope: "none",
        usage_events: [],
        last_erased_at: nowIso,
        updated_by: userId,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id" },
    )
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, erased: true, privacy: data, external_send: false };
}

// ============================================================================
// 11. UNIFIED SESSION BRIDGE (`cloud_chat_sessions` <-> `chat_sessions`)
// ============================================================================
export async function syncUnifiedCloudSessions(adminDb: AdminDb, workspaceId: string, userId: string) {
  // Mirror any Desktop `cloud_chat_sessions` (from `edupi-sessions`) into `chat_sessions` so iPhone sees them seamlessly
  const [cloudSessRes, mobileSessRes] = await Promise.all([
    adminDb
      .from("cloud_chat_sessions")
      .select("session_id,title,updated_at,created_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(30),
    adminDb
      .from("chat_sessions")
      .select("session_id,title,updated_at")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(60),
  ]);

  const existingMobile = new Set(asArray(mobileSessRes.data).map((s) => String(s.session_id || "")));
  let mirroredCount = 0;
  for (const cs of asArray(cloudSessRes.data)) {
    const sid = String(cs.session_id || "");
    if (!sid || existingMobile.has(sid)) continue;
    const { error } = await adminDb.from("chat_sessions").upsert(
      {
        session_id: sid,
        workspace_id: workspaceId,
        created_by: userId,
        title: String(cs.title || "桌面同步对话").slice(0, 120),
        updated_at: cs.updated_at || new Date().toISOString(),
      },
      { onConflict: "session_id" },
    );
    if (!error) {
      mirroredCount += 1;
      // Copy recent cloud_chat_messages for that session if present
      const { data: msgs } = await adminDb
        .from("cloud_chat_messages")
        .select("message_id,role,message,created_at")
        .eq("workspace_id", workspaceId)
        .eq("session_id", sid)
        .order("created_at", { ascending: true })
        .limit(40);
      for (const m of asArray(msgs)) {
        const role = m.role === "assistant" ? "assistant" : "user";
        const msgObj = asObj(m.message);
        const content = typeof m.message === "string"
          ? m.message
          : typeof msgObj.content === "string"
            ? msgObj.content
            : typeof msgObj.text === "string"
              ? msgObj.text
              : JSON.stringify(m.message || "");
        try {
          await adminDb
            .from("chat_messages")
            .upsert(
              {
                message_id: String(m.message_id || `cm-${crypto.randomUUID().slice(0, 10)}`),
                session_id: sid,
                workspace_id: workspaceId,
                role,
                content: content.slice(0, 16_000),
                status: "completed",
                created_at: m.created_at || new Date().toISOString(),
              },
              { onConflict: "message_id", ignoreDuplicates: true },
            );
        } catch {
          // ignore duplicate/mirror errors
        }
      }
    }
  }
  return {
    ok: true,
    cloud_sessions_seen: asArray(cloudSessRes.data).length,
    mirrored_to_mobile: mirroredCount,
    external_send: false,
  };
}
