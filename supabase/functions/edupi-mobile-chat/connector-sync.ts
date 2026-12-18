// M124 (P1): External Connectors as Optional Background Helpers ("副手")
// Normalizes Zhixue snapshots & WSLH live homeroom payloads into EduPi's unified
// native tables (`student_profiles`, `student_events`, `memories`) with zero DB migrations,
// AND provides native EduPi homeroom ledger storage so Homeroom works 100% without WSLH.

import { stableProactiveHash } from "./agent-proactive-engine.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = { from: (table: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export const NATIVE_HOMEROOM_LEDGER_MEMORY_ID = "edupi_native_homeroom_ledger_v1";
export const CONNECTOR_SYNC_SUMMARY_MEMORY_ID = "edupi_connector_sync_summary_v1";

export interface ZhixueSnapshotLike {
  snapshot_key: string;
  class_name: string;
  subject_name?: string | null;
  month?: string | null;
  synced_at?: string | null;
  students_json?: unknown;
  weak_points_json?: unknown;
}

export interface NormalizedZhixueStudentEntry {
  studentName: string;
  className: string;
  subjectName: string;
  snapshotKey: string;
  dateIso: string;
  scoreRate: number | null;
  summary: string;
  topic: string;
  eventId: string;
}

export function normalizeNameKey(raw: unknown): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}

export function normalizeZhixueSnapshotToStudentUpdates(
  snap: ZhixueSnapshotLike,
): NormalizedZhixueStudentEntry[] {
  const students = Array.isArray(snap.students_json) ? snap.students_json : [];
  const weakPoints = Array.isArray(snap.weak_points_json) ? snap.weak_points_json : [];
  const topWeakTopic =
    typeof (weakPoints[0] as Record<string, unknown> | undefined)?.title === "string"
      ? String((weakPoints[0] as Record<string, unknown>).title).trim().slice(0, 48)
      : "";
  const className = String(snap.class_name || "").trim();
  const subjectName = String(snap.subject_name || "学科").trim();
  const dateIso = String(snap.synced_at || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  const out: NormalizedZhixueStudentEntry[] = [];
  const seen = new Set<string>();

  for (const raw of students.slice(0, 120)) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    const name = String(rec.student_name || rec.name || "").trim();
    const key = normalizeNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const rawRate = Number(rec.avg_score_rate ?? rec.score_rate ?? rec.rate);
    const scoreRate = Number.isFinite(rawRate) ? Math.round(rawRate * 10) / 10 : null;
    const weakList = Array.isArray(rec.weak_points)
      ? rec.weak_points.map((w) => String(w || "").trim()).filter(Boolean).slice(0, 3)
      : [];
    const topic = weakList[0] || topWeakTopic || `${subjectName}阶段测验`;
    const summaryParts: string[] = [];
    if (scoreRate !== null) summaryParts.push(`${subjectName}得分率 ${scoreRate}%`);
    if (weakList.length > 0) summaryParts.push(`薄弱点：${weakList.join("、")}`);
    const summary = summaryParts.join(" · ") || `${subjectName}学情同步（${snap.month || dateIso}）`;
    const eventId = `evt-zx-${stableProactiveHash(`${snap.snapshot_key}|${key}`).slice(0, 14)}`;

    out.push({
      studentName: name,
      className,
      subjectName,
      snapshotKey: snap.snapshot_key,
      dateIso,
      scoreRate,
      summary: summary.slice(0, 180),
      topic: topic.slice(0, 64),
      eventId,
    });
  }

  return out;
}

export async function syncZhixueSnapshotIntoUnifiedProfiles(
  adminDb: AdminDb,
  workspaceId: string,
  snap: ZhixueSnapshotLike,
): Promise<{ matchedProfiles: number; upsertedEvents: number }> {
  const entries = normalizeZhixueSnapshotToStudentUpdates(snap);
  if (entries.length === 0) return { matchedProfiles: 0, upsertedEvents: 0 };

  const nowIso = new Date().toISOString();
  const { data: profilesRaw } = await adminDb
    .from("student_profiles")
    .select("student_id,name,class_name,profile,revision")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .limit(300);

  const profiles = Array.isArray(profilesRaw) ? (profilesRaw as Record<string, unknown>[]) : [];
  const byName = new Map<string, Record<string, unknown>[]>();
  for (const p of profiles) {
    const k = normalizeNameKey(p.name);
    if (!k) continue;
    const list = byName.get(k) || [];
    list.push(p);
    byName.set(k, list);
  }

  let matchedProfiles = 0;
  let upsertedEvents = 0;

  for (const entry of entries) {
    const candidates = byName.get(normalizeNameKey(entry.studentName)) || [];
    const matched =
      candidates.find((c) => {
        const cn = String(c.class_name || "").replace(/班$/u, "");
        const en = entry.className.replace(/班$/u, "");
        return Boolean(cn && en && (cn === en || cn.includes(en) || en.includes(cn)));
      }) || (candidates.length === 1 ? candidates[0] : null);

    if (matched) {
      const prevProfile =
        matched.profile && typeof matched.profile === "object"
          ? (matched.profile as Record<string, unknown>)
          : {};
      const prevTraj = Array.isArray(prevProfile.trajectory)
        ? (prevProfile.trajectory as Record<string, unknown>[])
        : [];
      const alreadySynced = prevTraj.some(
        (t) =>
          String(t.snapshot_key || "") === entry.snapshotKey ||
          (String(t.source || "") === "zhixue" &&
            String(t.date || "") === entry.dateIso &&
            String(t.event || "").includes(entry.subjectName)),
      );
      if (!alreadySynced && entry.scoreRate !== null) {
        const nextTraj = [
          ...prevTraj,
          {
            date: entry.dateIso,
            event: `${entry.subjectName}阶段均分 ${entry.scoreRate}%`,
            note: entry.summary,
            score_rate: entry.scoreRate,
            source: "zhixue",
            snapshot_key: entry.snapshotKey,
          },
        ].slice(-40);
        await adminDb
          .from("student_profiles")
          .update({
            profile: { ...prevProfile, trajectory: nextTraj },
            revision: Number(matched.revision || 0) + 1,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("student_id", String(matched.student_id));
        matchedProfiles += 1;
      }
    }

    const { error: evErr } = await adminDb.from("student_events").upsert(
      {
        workspace_id: workspaceId,
        event_id: entry.eventId,
        kind: "learning",
        student_labels: [entry.studentName],
        topic: entry.topic,
        summary: entry.summary,
        observed_on: entry.dateIso,
        recorded_at: nowIso,
        revision: 1,
        source: {
          connector: "zhixue",
          snapshot_key: entry.snapshotKey,
          class_name: entry.className,
          score_rate: entry.scoreRate,
        },
        history: [],
        external_send: false,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,event_id" },
    );
    if (!evErr) upsertedEvents += 1;
  }

  return { matchedProfiles, upsertedEvents };
}

export interface WslhSyncPayload {
  class_name?: string;
  date_iso?: string;
  absences?: Array<{ student_name: string; status: string; note?: string; id?: string }>;
  risks?: Array<{ id?: string; student_name: string; title: string; level?: string; status?: string }>;
  behaviors?: Array<{ id?: string; student_name: string; delta?: number; reason: string; date?: string }>;
}

export interface NormalizedWslhEventRow {
  event_id: string;
  kind: "interaction";
  student_labels: string[];
  topic: string;
  summary: string;
  observed_on: string;
  source: Record<string, unknown>;
}

export function normalizeWslhPayloadToUnifiedEvents(
  payload: WslhSyncPayload,
  defaultDateIso = new Date().toISOString().slice(0, 10),
): NormalizedWslhEventRow[] {
  const dateIso = String(payload.date_iso || defaultDateIso).slice(0, 10);
  const className = String(payload.class_name || "").trim();
  const rows: NormalizedWslhEventRow[] = [];

  for (const ab of (payload.absences || []).slice(0, 40)) {
    const name = String(ab.student_name || "").trim();
    if (!name) continue;
    const status = String(ab.status || "缺勤").trim();
    const key = ab.id || `${dateIso}|${normalizeNameKey(name)}|${status}`;
    rows.push({
      event_id: `evt-wslh-att-${stableProactiveHash(key).slice(0, 14)}`,
      kind: "interaction",
      student_labels: [name],
      topic: "考勤记录",
      summary: `${status}${ab.note ? `：${String(ab.note).trim()}` : ""}`.slice(0, 180),
      observed_on: dateIso,
      source: { connector: "wslh", subkind: "attendance", class_name: className, status },
    });
  }

  for (const rk of (payload.risks || []).slice(0, 40)) {
    const name = String(rk.student_name || "").trim();
    const title = String(rk.title || "").trim();
    if (!name || !title) continue;
    const key = rk.id || `${normalizeNameKey(name)}|${title}`;
    rows.push({
      event_id: `evt-wslh-risk-${stableProactiveHash(key).slice(0, 14)}`,
      kind: "interaction",
      student_labels: [name],
      topic: "关注与跟进",
      summary: `${title}${rk.status ? `（${rk.status}）` : ""}`.slice(0, 180),
      observed_on: dateIso,
      source: { connector: "wslh", subkind: "risk", class_name: className, level: rk.level || "normal" },
    });
  }

  for (const bh of (payload.behaviors || []).slice(0, 50)) {
    const name = String(bh.student_name || "").trim();
    const reason = String(bh.reason || "").trim();
    if (!name || !reason) continue;
    const bhDate = String(bh.date || dateIso).slice(0, 10);
    const delta = typeof bh.delta === "number" && Number.isFinite(bh.delta) ? bh.delta : 0;
    const key = bh.id || `${bhDate}|${normalizeNameKey(name)}|${reason}|${delta}`;
    rows.push({
      event_id: `evt-wslh-beh-${stableProactiveHash(key).slice(0, 14)}`,
      kind: "interaction",
      student_labels: [name],
      topic: "课堂表现",
      summary: `${delta !== 0 ? `${delta > 0 ? `+${delta}` : delta}分 · ` : ""}${reason}`.slice(0, 180),
      observed_on: bhDate,
      source: { connector: "wslh", subkind: "behavior", class_name: className, delta },
    });
  }

  return rows;
}

export async function syncWslhSnapshotToEduPiDb(
  adminDb: AdminDb,
  workspaceId: string,
  payload: WslhSyncPayload,
): Promise<{ syncedEvents: number; syncedAt: string }> {
  const nowIso = new Date().toISOString();
  const rows = normalizeWslhPayloadToUnifiedEvents(payload, nowIso.slice(0, 10));
  let syncedEvents = 0;

  for (const row of rows) {
    const { error } = await adminDb.from("student_events").upsert(
      {
        workspace_id: workspaceId,
        event_id: row.event_id,
        kind: row.kind,
        student_labels: row.student_labels,
        topic: row.topic,
        summary: row.summary,
        observed_on: row.observed_on,
        recorded_at: nowIso,
        revision: 1,
        source: row.source,
        history: [],
        external_send: false,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,event_id" },
    );
    if (!error) syncedEvents += 1;
  }

  await adminDb.from("memories").upsert(
    {
      workspace_id: workspaceId,
      memory_id: CONNECTOR_SYNC_SUMMARY_MEMORY_ID,
      category: "class",
      content: `[副手同步状态] 万事留痕已同步 ${syncedEvents} 条班务事实（${payload.class_name || "默认班"}）`,
      state: "active",
      memory: {
        kind: "connector_sync_summary",
        wslh: {
          class_name: payload.class_name || "",
          synced_events: syncedEvents,
          synced_at: nowIso,
        },
      },
      revision: 1,
      external_send: false,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );

  return { syncedEvents, syncedAt: nowIso };
}

export interface NativeHomeroomAttendanceRecord {
  date_iso: string;
  class_name: string;
  submitted_at: string;
  absent_names: string[];
  late_names: string[];
  note?: string;
}

export interface NativeHomeroomRiskRecord {
  risk_id: string;
  student_name: string;
  class_name: string;
  title: string;
  note?: string;
  status: "open" | "resolved";
  created_at: string;
  resolved_at?: string | null;
}

export interface NativeHomeroomLedgerState {
  version: 1;
  attendance_by_date: Record<string, NativeHomeroomAttendanceRecord>;
  risks: NativeHomeroomRiskRecord[];
  updated_at: string;
}

export function normalizeNativeHomeroomLedger(raw: unknown): NativeHomeroomLedgerState {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const attRaw =
    obj.attendance_by_date && typeof obj.attendance_by_date === "object"
      ? (obj.attendance_by_date as Record<string, unknown>)
      : {};
  const attendance_by_date: Record<string, NativeHomeroomAttendanceRecord> = {};
  for (const [k, v] of Object.entries(attRaw).slice(-30)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as Record<string, unknown>;
    attendance_by_date[k] = {
      date_iso: String(rec.date_iso || k).slice(0, 10),
      class_name: String(rec.class_name || ""),
      submitted_at: String(rec.submitted_at || ""),
      absent_names: Array.isArray(rec.absent_names)
        ? rec.absent_names.map((x) => String(x || "").trim()).filter(Boolean)
        : [],
      late_names: Array.isArray(rec.late_names)
        ? rec.late_names.map((x) => String(x || "").trim()).filter(Boolean)
        : [],
      note: typeof rec.note === "string" ? rec.note.slice(0, 200) : undefined,
    };
  }
  const risks: NativeHomeroomRiskRecord[] = Array.isArray(obj.risks)
    ? (obj.risks as Record<string, unknown>[])
        .filter((r) => r && typeof r === "object" && typeof r.student_name === "string" && typeof r.title === "string")
        .slice(0, 60)
        .map((r) => ({
          risk_id: String(r.risk_id || `nr-${stableProactiveHash(`${r.student_name}|${r.title}`).slice(0, 10)}`),
          student_name: String(r.student_name).trim(),
          class_name: String(r.class_name || ""),
          title: String(r.title).trim().slice(0, 120),
          note: typeof r.note === "string" ? r.note.slice(0, 240) : undefined,
          status: r.status === "resolved" ? "resolved" : "open",
          created_at: String(r.created_at || new Date().toISOString()),
          resolved_at: typeof r.resolved_at === "string" ? r.resolved_at : null,
        }))
    : [];
  return {
    version: 1,
    attendance_by_date,
    risks,
    updated_at: typeof obj.updated_at === "string" ? obj.updated_at : new Date().toISOString(),
  };
}

export async function readNativeHomeroomLedger(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<NativeHomeroomLedgerState> {
  const { data } = await adminDb
    .from("memories")
    .select("memory")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", NATIVE_HOMEROOM_LEDGER_MEMORY_ID)
    .is("deleted_at", null)
    .maybeSingle();
  return normalizeNativeHomeroomLedger(data?.memory?.ledger ?? data?.memory);
}

export async function recordNativeHomeroomEntry(params: {
  adminDb: AdminDb;
  workspaceId: string;
  op: "submit_attendance" | "create_risk" | "resolve_risk";
  dateIso?: string;
  className?: string;
  absentNames?: string[];
  lateNames?: string[];
  studentName?: string;
  title?: string;
  note?: string;
  riskId?: string;
}): Promise<NativeHomeroomLedgerState> {
  const nowIso = new Date().toISOString();
  const dateIso = String(params.dateIso || nowIso.slice(0, 10)).slice(0, 10);
  const ledger = await readNativeHomeroomLedger(params.adminDb, params.workspaceId);

  if (params.op === "submit_attendance") {
    const absentNames = (params.absentNames || []).map((x) => String(x || "").trim()).filter(Boolean);
    const lateNames = (params.lateNames || []).map((x) => String(x || "").trim()).filter(Boolean);
    ledger.attendance_by_date[dateIso] = {
      date_iso: dateIso,
      class_name: String(params.className || "").trim(),
      submitted_at: nowIso,
      absent_names: absentNames,
      late_names: lateNames,
      note: params.note ? String(params.note).slice(0, 200) : undefined,
    };
    for (const st of [...absentNames.map((n) => ({ n, tag: "缺勤" })), ...lateNames.map((n) => ({ n, tag: "迟到" }))]) {
      const evId = `evt-nhr-att-${stableProactiveHash(`${dateIso}|${normalizeNameKey(st.n)}|${st.tag}`).slice(0, 14)}`;
      await params.adminDb.from("student_events").upsert(
        {
          workspace_id: params.workspaceId,
          event_id: evId,
          kind: "interaction",
          student_labels: [st.n],
          topic: "考勤记录",
          summary: `${st.tag}${params.note ? ` · ${params.note}` : ""}`.slice(0, 180),
          observed_on: dateIso,
          recorded_at: nowIso,
          revision: 1,
          source: { connector: "edupi_native", subkind: "attendance", status: st.tag },
          history: [],
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,event_id" },
      );
    }
  } else if (params.op === "create_risk") {
    const stName = String(params.studentName || "").trim();
    const title = String(params.title || "").trim().slice(0, 120);
    if (stName && title) {
      const riskId = `nr-${stableProactiveHash(`${dateIso}|${normalizeNameKey(stName)}|${title}`).slice(0, 12)}`;
      ledger.risks = [
        {
          risk_id: riskId,
          student_name: stName,
          class_name: String(params.className || "").trim(),
          title,
          note: params.note ? String(params.note).slice(0, 240) : undefined,
          status: "open",
          created_at: nowIso,
          resolved_at: null,
        },
        ...ledger.risks.filter((r) => r.risk_id !== riskId),
      ].slice(0, 60);
      await params.adminDb.from("student_events").upsert(
        {
          workspace_id: params.workspaceId,
          event_id: `evt-nhr-risk-${riskId}`,
          kind: "interaction",
          student_labels: [stName],
          topic: "关注与跟进",
          summary: `${title}${params.note ? `：${params.note}` : ""}`.slice(0, 180),
          observed_on: dateIso,
          recorded_at: nowIso,
          revision: 1,
          source: { connector: "edupi_native", subkind: "risk", risk_id: riskId },
          history: [],
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,event_id" },
      );
    }
  } else if (params.op === "resolve_risk" && params.riskId) {
    ledger.risks = ledger.risks.map((r) =>
      r.risk_id === params.riskId ? { ...r, status: "resolved", resolved_at: nowIso } : r,
    );
  }

  ledger.updated_at = nowIso;
  const openRisks = ledger.risks.filter((r) => r.status === "open").length;
  await params.adminDb.from("memories").upsert(
    {
      workspace_id: params.workspaceId,
      memory_id: NATIVE_HOMEROOM_LEDGER_MEMORY_ID,
      category: "class",
      content: `[原生班务账本] 考勤记录 ${Object.keys(ledger.attendance_by_date).length} 天 · 待跟进风险 ${openRisks} 项`,
      state: "active",
      memory: { kind: "edupi_native_homeroom_ledger", ledger },
      revision: 1,
      external_send: false,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );

  return ledger;
}
