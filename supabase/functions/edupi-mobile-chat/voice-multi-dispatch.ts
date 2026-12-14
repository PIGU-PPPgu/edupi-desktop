// EduPi M95 (#6): 30-Second Natural Voice Multi-Student Dispatcher
// Splits a single spoken Chinese paragraph into structured, teacher-confirmable action cards
// spanning Student Knowledge/Relationship Graph, Points Studio, Mentor Check-in, and Parent Notes.
// Zero DB migrations; pure parser is 100% unit-testable in Node.

import {
  mutatePointsState,
  recordMentorCheckin,
} from "./classroom-studios.ts";
import {
  evaluateL4SafetyGate,
  matchRosterStudentsInText,
  sanitizeSensitiveLabeling,
  type AdminDb,
} from "./l4-perception.ts";
import {
  classesRoughlyMatch,
  persistPassiveGraphExtractions,
  stableGraphHash,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";

export type VoiceActionCardKind =
  | "graph_event"
  | "points_delta"
  | "mentor_checkin"
  | "parent_note";

export interface VoiceActionCard {
  card_id: string;
  kind: VoiceActionCardKind;
  kind_label: string;
  student_ids: string[];
  student_names: string[];
  class_name: string;
  topic: string;
  summary: string;
  delta?: number | null;
  actor_name?: string | null;
  partner_name?: string | null;
  event_kind?: "learning" | "interaction" | "family";
  is_weakness?: boolean;
  source_clause: string;
  checked: boolean;
}

export interface VoiceRosterItem {
  student_id: string;
  name: string;
  class_name?: string | null;
}

const CN_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
};

function parsePointsDelta(clause: string): number | null {
  // Match "+2分", "加2分", "加两分", "奖励3分", "扣1分", "-2分"
  const addMatch = clause.match(/(?:各?加|奖励?|表扬加|\+)\s*([1-5一二两三四五])\s*分?/u);
  if (addMatch) {
    const raw = addMatch[1];
    const n = CN_NUM_MAP[raw] ?? Number(raw);
    if (Number.isFinite(n) && n >= 1 && n <= 5) return n;
  }
  const subMatch = clause.match(/(?:各?扣|减|-)\s*([1-5一二两三四五])\s*分?/u);
  if (subMatch) {
    const raw = subMatch[1];
    const n = CN_NUM_MAP[raw] ?? Number(raw);
    if (Number.isFinite(n) && n >= 1 && n <= 5) return -n;
  }
  if (/加分|表扬一下加分|加一分/u.test(clause)) return 1;
  return null;
}

function inferTopicFromClause(clause: string, fallback: string): string {
  const m = clause.match(
    /(?:讲通了|讲了|掌握了|不会|卡壳在|错在|订正了|复习了|抽背了|关于)\s*([^\s，。！？；,.;]{2,18})/u,
  );
  if (m && m[1]) {
    const cleaned = m[1].replace(/的?(?:题|步骤|内容|作业)$/u, "").trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 24);
  }
  const subjMatch = clause.match(
    /(一元一次方程|二元一次方程组|全等三角形|一次函数|二次函数|因式分解|分式方程|平行线|勾股定理|几何证明|古诗文|作文|阅读理解|英语语法|单词默写|计算|背诵)/u,
  );
  if (subjMatch && subjMatch[1]) return subjMatch[1];
  return fallback;
}

function stripStudentNames(text: string, names: readonly string[]): string {
  let out = text;
  for (const nm of names) {
    if (nm) out = out.split(nm).join("");
  }
  return out.replace(/[\s，,、。！？；;：:和跟与及]/gu, "");
}

/**
 * Splits spoken ASR paragraphs into per-event clauses.
 * Handles Chinese ASR's common habit of separating multiple students with commas `，`
 * while keeping continuation clauses (e.g. "张三帮李四讲通全等三角形，各加2分") intact.
 */
function splitSpokenClauses(rawText: string, rosterNames: readonly string[] = []): string[] {
  const normalized = String(rawText || "")
    .replace(/\r\n/gu, "\n")
    .replace(/(另外|还有|顺便|再记一下|再记|同时|接着)/gu, "；$1")
    .trim();
  if (!normalized) return [];
  const majorSegments = normalized
    .split(/[。！？；;\n]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);

  if (rosterNames.length === 0) return majorSegments;

  const out: string[] = [];
  for (const seg of majorSegments) {
    const commaParts = seg
      .split(/[，,]+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    if (commaParts.length <= 1) {
      out.push(seg);
      continue;
    }

    let current = commaParts[0];
    let currentNames = new Set(matchRosterStudentsInText(current, rosterNames as string[]));

    for (let i = 1; i < commaParts.length; i += 1) {
      const part = commaParts[i];
      const partNames = matchRosterStudentsInText(part, rosterNames as string[]);
      const hasNewStudent = partNames.some((nm) => !currentNames.has(nm));
      const strippedPred = stripStudentNames(current, Array.from(currentNames));
      const hasShortActionVerb = /迟到|请假|旷课|早退|缺交|未交|满分|全对|加分|扣分|表扬|批评|打闹|睡觉|分心|过关|订正|背诵|默写|板演|提问|回答|出错|没交/u.test(strippedPred);
      const currentHasPredicate = strippedPred.length >= 3 || (strippedPred.length >= 2 && hasShortActionVerb);

      if (currentNames.size > 0 && hasNewStudent && currentHasPredicate) {
        if (current.length >= 3) out.push(current);
        current = part;
        currentNames = new Set(partNames);
      } else {
        current = `${current}，${part}`;
        for (const nm of partNames) currentNames.add(nm);
      }
    }
    if (current.length >= 3) out.push(current);
  }
  return out;
}

/**
 * Pure multi-student spoken note parser.
 * Splits a natural spoken paragraph into previewable, editable action cards.
 */
export function parseMultiStudentVoiceTranscript(params: {
  text: string;
  roster: VoiceRosterItem[];
  defaultClassName?: string;
  observedOn: string;
}): {
  cards: VoiceActionCard[];
  unmatched_clauses: string[];
  clauses_count: number;
} {
  // Prioritize students in the requested defaultClassName so cross-class same-name students never hijack cards
  const preferredClass = (params.defaultClassName || "").trim();
  const orderedRoster = [...(params.roster || [])].sort((a, b) => {
    if (!preferredClass || preferredClass === "ALL") return 0;
    const aHit = classesRoughlyMatch(a.class_name, preferredClass) ? 1 : 0;
    const bHit = classesRoughlyMatch(b.class_name, preferredClass) ? 1 : 0;
    return bHit - aHit;
  });
  const rosterByName = new Map<string, VoiceRosterItem>();
  const rosterNames: string[] = [];
  for (const r of orderedRoster) {
    const nm = String(r.name || "").trim();
    if (nm.length >= 2 && !rosterByName.has(nm)) {
      rosterByName.set(nm, r);
      rosterNames.push(nm);
    }
  }

  const clauses = splitSpokenClauses(params.text, rosterNames);
  const cards: VoiceActionCard[] = [];
  const unmatchedClauses: string[] = [];
  const seenIds = new Set<string>();

  const pushCard = (card: VoiceActionCard) => {
    if (seenIds.has(card.card_id)) return;
    const gate = evaluateL4SafetyGate({ text: card.summary, audience: "teacher_internal" });
    if (gate.decision === "veto") return;
    seenIds.add(card.card_id);
    cards.push(card);
  };

  for (const clause of clauses) {
    const matchedNames = matchRosterStudentsInText(clause, rosterNames)
      .sort((a, b) => clause.indexOf(a) - clause.indexOf(b));
    const matched = matchedNames
      .map((nm) => rosterByName.get(nm))
      .filter((x): x is VoiceRosterItem => Boolean(x));
    if (matched.length === 0) {
      unmatchedClauses.push(clause);
      continue;
    }

    const cleanSummary = sanitizeSensitiveLabeling(clause).slice(0, 220);
    const primaryClass =
      (matched[0].class_name || "").trim() || (params.defaultClassName || "").trim() || "本班";

    const isParent = /妈妈|爸爸|家长|通了?电话|打电话|微信|家访|回家|父母/u.test(clause);
    const isMentor =
      matched.length >= 2 &&
      /帮|讲通|讲题|辅导|师徒|结对|带.*订正|互助|抽背/u.test(clause);
    const delta = parsePointsDelta(clause);
    const isWeak = /薄弱|失分|出错|拖拉|漏|不会|混淆|待补|没交|退步|粗心/u.test(clause);

    // 1. Parent communication note
    if (isParent) {
      for (const stu of matched.slice(0, 2)) {
        const cid = `vc-par-${stableGraphHash(`${params.observedOn}|${stu.student_id}|${cleanSummary}`).slice(0, 10)}`;
        pushCard({
          card_id: cid,
          kind: "parent_note",
          kind_label: "家校沟通",
          student_ids: [stu.student_id],
          student_names: [stu.name],
          class_name: (stu.class_name || "").trim() || primaryClass,
          topic: inferTopicFromClause(clause, "家校沟通"),
          summary: cleanSummary,
          event_kind: "family",
          is_weakness: isWeak,
          source_clause: clause,
          checked: true,
        });
      }
    }

    // 2. Mentor check-in (helper -> partner)
    if (isMentor) {
      const helper = matched[0];
      const partner = matched[1];
      const topic = inferTopicFromClause(clause, "互助讲题");
      const cid = `vc-men-${stableGraphHash(`${params.observedOn}|${helper.student_id}|${partner.student_id}|${topic}`).slice(0, 10)}`;
      pushCard({
        card_id: cid,
        kind: "mentor_checkin",
        kind_label: "师徒互助",
        student_ids: [helper.student_id, partner.student_id],
        student_names: [helper.name, partner.name],
        class_name: (helper.class_name || "").trim() || primaryClass,
        topic,
        summary: `${helper.name} 互助辅导 ${partner.name}（${topic}）：${cleanSummary}`.slice(0, 220),
        actor_name: helper.name,
        partner_name: partner.name,
        event_kind: "interaction",
        source_clause: clause,
        checked: true,
      });
    }

    // 3. Points delta: apply to all matched students when "各/都/两人" OR when multiple students are listed together (non-mentor/non-parent)
    if (delta !== null) {
      const explicitMulti = /各|都|两人|俩人|三位|几人|一起|全员/u.test(clause);
      const targets =
        explicitMulti || (matched.length >= 2 && !isMentor && !isParent)
          ? matched.slice(0, 6)
          : [matched[0]];
      const topic = inferTopicFromClause(clause, delta > 0 ? "课堂表现加分" : "课堂规范提醒");
      for (const stu of targets) {
        const cid = `vc-pts-${stableGraphHash(`${params.observedOn}|${stu.student_id}|${delta}|${cleanSummary}`).slice(0, 10)}`;
        pushCard({
          card_id: cid,
          kind: "points_delta",
          kind_label: delta > 0 ? `积分 +${delta}` : `积分 ${delta}`,
          student_ids: [stu.student_id],
          student_names: [stu.name],
          class_name: (stu.class_name || "").trim() || primaryClass,
          topic,
          summary: cleanSummary,
          delta,
          source_clause: clause,
          checked: true,
        });
      }
    }

    // 4. Knowledge / Classroom observation event (when not purely parent or points-only, or when academic/interaction details exist)
    const hasAcademicOrBehavior =
      !isParent &&
      (!isMentor || isWeak) &&
      (delta === null || /题|方程|函数|几何|作业|背诵|默写|听讲|发言|订正|错|进步|稳固/u.test(clause));

    if (hasAcademicOrBehavior) {
      const topic = inferTopicFromClause(clause, "随堂观察");
      const evKind = matched.length >= 2 && /互助|同桌|一起|合作|冲突|讲话/u.test(clause)
        ? "interaction"
        : "learning";
      const cid = `vc-ev-${stableGraphHash(`${params.observedOn}|${matched.map((m) => m.student_id).join(",")}|${cleanSummary}`).slice(0, 10)}`;
      pushCard({
        card_id: cid,
        kind: "graph_event",
        kind_label: evKind === "interaction" ? "同伴互动" : "学情观察",
        student_ids: matched.slice(0, 4).map((m) => m.student_id),
        student_names: matched.slice(0, 4).map((m) => m.name),
        class_name: primaryClass,
        topic,
        summary: cleanSummary,
        event_kind: evKind,
        is_weakness: isWeak,
        source_clause: clause,
        checked: true,
      });
    }
  }

  return {
    cards: cards.slice(0, 24),
    unmatched_clauses: unmatchedClauses.slice(0, 8),
    clauses_count: clauses.length,
  };
}

/**
 * Commits teacher-confirmed voice action cards across Student Graph (`student_events`),
 * Student Profiles (`parent_notes`), Points Studio, and Mentor Pair Studio in parallel.
 */
export async function commitMultiStudentVoiceActions(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  cards: VoiceActionCard[];
  observedOn: string;
}): Promise<{
  ok: true;
  committed: {
    graph_events: number;
    parent_notes: number;
    points_updates: number;
    mentor_checkins: number;
  };
  skipped: number;
  external_send: false;
}> {
  const { adminDb, workspaceId, actorId, observedOn } = params;
  const activeCards = (params.cards || []).filter((c) => c && c.checked !== false).slice(0, 24);
  const nowIso = new Date().toISOString();

  const graphRecords: PassiveExtractedGraphRecord[] = [];
  const parentNoteCards: VoiceActionCard[] = [];
  const pointsByClass = new Map<string, VoiceActionCard[]>();
  const mentorByClass = new Map<string, VoiceActionCard[]>();
  let skipped = 0;

  for (const c of activeCards) {
    const cleanSummary = sanitizeSensitiveLabeling(String(c.summary || "").trim()).slice(0, 260);
    if (!cleanSummary || !Array.isArray(c.student_ids) || c.student_ids.length === 0) {
      skipped += 1;
      continue;
    }
    const gate = evaluateL4SafetyGate({ text: cleanSummary, audience: "teacher_internal" });
    if (gate.decision === "veto") {
      skipped += 1;
      continue;
    }

    if (c.kind === "graph_event") {
      graphRecords.push({
        event_id: `ev-vc-${stableGraphHash(`${c.card_id}|${observedOn}|${cleanSummary}`).slice(0, 12)}`,
        kind: c.event_kind === "interaction" || c.event_kind === "family" ? c.event_kind : "learning",
        student_ids: c.student_ids,
        student_labels: c.student_names,
        class_name: c.class_name || "",
        topic: String(c.topic || "语音随手记").slice(0, 48),
        summary: cleanSummary,
        observed_on: observedOn,
        source_kind: "quick_note",
        source_ref: `voice-multi-${observedOn}`,
        is_weakness: Boolean(c.is_weakness),
      });
    } else if (c.kind === "parent_note") {
      parentNoteCards.push(c);
      graphRecords.push({
        event_id: `ev-vp-${stableGraphHash(`${c.card_id}|${observedOn}|${cleanSummary}`).slice(0, 12)}`,
        kind: "family",
        student_ids: c.student_ids,
        student_labels: c.student_names,
        class_name: c.class_name || "",
        topic: String(c.topic || "家校沟通").slice(0, 48),
        summary: cleanSummary,
        observed_on: observedOn,
        source_kind: "quick_note",
        source_ref: `voice-parent-${observedOn}`,
      });
    } else if (c.kind === "points_delta") {
      const cls = (c.class_name || "").trim();
      if (cls) {
        if (!pointsByClass.has(cls)) pointsByClass.set(cls, []);
        pointsByClass.get(cls)!.push(c);
      } else {
        skipped += 1;
      }
    } else if (c.kind === "mentor_checkin") {
      const cls = (c.class_name || "").trim();
      if (cls) {
        if (!mentorByClass.has(cls)) mentorByClass.set(cls, []);
        mentorByClass.get(cls)!.push(c);
      }
      graphRecords.push({
        event_id: `ev-vm-${stableGraphHash(`${c.card_id}|${observedOn}|${cleanSummary}`).slice(0, 12)}`,
        kind: "interaction",
        student_ids: c.student_ids,
        student_labels: c.student_names,
        class_name: c.class_name || "",
        topic: String(c.topic || "师徒互助").slice(0, 48),
        summary: cleanSummary,
        observed_on: observedOn,
        source_kind: "quick_note",
        source_ref: `voice-mentor-${observedOn}`,
      });
    }
  }

  // 1. Persist graph_events + family/mentor events idempotently
  let graphEventsCommitted = 0;
  const failedReasons: string[] = [];
  if (graphRecords.length > 0) {
    const persisted = await persistPassiveGraphExtractions({
      adminDb,
      workspaceId,
      records: graphRecords,
    });
    graphEventsCommitted = persisted.inserted_events;
    if (persisted.failed_events > 0) {
      skipped += persisted.failed_events;
      failedReasons.push(...persisted.errors.slice(0, 5));
    }
  }

  // 2. Append parent_notes onto student_profiles.profile.parent_notes
  let parentNotesCommitted = 0;
  for (const pc of parentNoteCards) {
    const sid = pc.student_ids[0];
    if (!sid) continue;
    const { data: stRow } = await adminDb
      .from("student_profiles")
      .select("student_id,profile,revision")
      .eq("workspace_id", workspaceId)
      .eq("student_id", sid)
      .is("deleted_at", null)
      .maybeSingle();
    if (!stRow) {
      skipped += 1;
      failedReasons.push(`未找到学生档案：${pc.student_names.join("、")}`);
      continue;
    }
    const prof =
      stRow.profile && typeof stRow.profile === "object"
        ? { ...(stRow.profile as Record<string, unknown>) }
        : {};
    const existing = Array.isArray(prof.parent_notes) ? [...prof.parent_notes] : [];
    const noteText = sanitizeSensitiveLabeling(pc.summary).slice(0, 220);
    const already = existing.some(
      (n) =>
        (typeof n === "string" && n.includes(noteText.slice(0, 20))) ||
        (n && typeof n === "object" && String((n as { note?: string }).note || "").includes(noteText.slice(0, 20))),
    );
    if (!already) {
      prof.parent_notes = [{ date: observedOn, note: noteText }, ...existing].slice(0, 30);
      prof.updated_at = nowIso;
      const { error } = await adminDb
        .from("student_profiles")
        .update({
          profile: prof,
          revision: Number(stRow.revision || 0) + 1,
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("student_id", sid);
      if (!error) {
        parentNotesCommitted += 1;
      } else {
        skipped += 1;
        failedReasons.push(`家校备注写入失败：${error.message}`);
      }
    }
  }

  // 3. Apply points updates onto classroom_studios (kind = 'points') with strict class alignment (NEVER cross-class fallback)
  let pointsCommitted = 0;
  if (pointsByClass.size > 0) {
    const { data: allPtRows } = await adminDb
      .from("classroom_studios")
      .select("studio_id,class_name,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("kind", "points")
      .limit(24);
    const ptRows = Array.isArray(allPtRows)
      ? (allPtRows as Array<{ studio_id: string; class_name: string; revision?: number; state_json?: Record<string, unknown> }>)
      : [];
    for (const [cls, pCards] of pointsByClass.entries()) {
      const ptRow =
        ptRows.find((r) => String(r.class_name || "").trim() === cls) ||
        (cls ? ptRows.find((r) => classesRoughlyMatch(r.class_name, cls)) : null) ||
        (!cls && ptRows.length === 1 ? ptRows[0] : null);
      if (!ptRow || !ptRow.state_json || typeof ptRow.state_json !== "object") {
        skipped += pCards.length;
        failedReasons.push(`未找到「${cls || "当前班级"}」的积分工作台，无法记分`);
        continue;
      }
      let st = ptRow.state_json as Record<string, unknown>;
      const existingLogs = Array.isArray(st.logs) ? (st.logs as Array<{ reason?: string; targets?: string[] }>) : [];
      let appliedHere = 0;
      for (const pc of pCards) {
        const targetName = pc.student_names[0];
        const delta = typeof pc.delta === "number" && Number.isFinite(pc.delta) ? Math.round(pc.delta) : 1;
        if (!targetName || delta === 0) continue;
        const reasonTag = `语音速记 · ${pc.topic || pc.summary.slice(0, 24)} [${pc.card_id.slice(-6)}]`;
        const alreadyLogged = existingLogs.some(
          (l) => String(l.reason || "").includes(`[${pc.card_id.slice(-6)}]`) && Array.isArray(l.targets) && l.targets.includes(targetName),
        );
        if (alreadyLogged) continue;
        try {
          st = mutatePointsState(st, {
            scope: "student",
            target: targetName,
            delta,
            reason: reasonTag.slice(0, 80),
          });
          appliedHere += 1;
        } catch (err) {
          skipped += 1;
          failedReasons.push(`${targetName} 加分失败：${err instanceof Error ? err.message : "名册未匹配"}`);
        }
      }
      if (appliedHere > 0) {
        const nextRev = Number(ptRow.revision || 1) + 1;
        const { error } = await adminDb
          .from("classroom_studios")
          .update({
            state_json: st,
            revision: nextRev,
            updated_by: actorId,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("studio_id", ptRow.studio_id)
          .eq("revision", Number(ptRow.revision || 1));
        if (!error) {
          ptRow.state_json = st;
          ptRow.revision = nextRev;
          pointsCommitted += appliedHere;
        } else {
          skipped += appliedHere;
          failedReasons.push(`积分工作台保存冲突或失败：${error.message}`);
        }
      }
    }
  }

  // 4. Apply mentor check-ins onto classroom_studios (kind = 'mentor_pair') with strict class match + idempotency by card_id
  let mentorCommitted = 0;
  if (mentorByClass.size > 0) {
    const { data: allMRows } = await adminDb
      .from("classroom_studios")
      .select("studio_id,class_name,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("kind", "mentor_pair")
      .limit(24);
    const mRows = Array.isArray(allMRows)
      ? (allMRows as Array<{ studio_id: string; class_name: string; revision?: number; state_json?: Record<string, unknown> }>)
      : [];
    for (const [cls, mCards] of mentorByClass.entries()) {
      const mRow =
        mRows.find((r) => String(r.class_name || "").trim() === cls) ||
        (cls ? mRows.find((r) => classesRoughlyMatch(r.class_name, cls)) : null) ||
        (!cls && mRows.length === 1 ? mRows[0] : null);
      if (!mRow || !mRow.state_json || typeof mRow.state_json !== "object") {
        skipped += mCards.length;
        failedReasons.push(`未找到「${cls || "当前班级"}」的师徒工作台`);
        continue;
      }
      let st = mRow.state_json as Record<string, unknown>;
      const pairs = Array.isArray(st.pairs) ? (st.pairs as Array<{ groupIndex?: number; members?: string[] }>) : [];
      const existingLogs = Array.isArray(st.logs) ? (st.logs as Array<{ pointsLogId?: string }>) : [];
      let appliedHere = 0;
      for (const mc of mCards) {
        const actorName = mc.actor_name || mc.student_names[0] || "";
        const partnerName = mc.partner_name || mc.student_names[1] || undefined;
        if (!actorName) continue;
        // Idempotency guard by card_id stored in pointsLogId
        if (existingLogs.some((l) => String(l.pointsLogId || "") === mc.card_id)) {
          continue;
        }
        const foundGroup = pairs.find(
          (p) =>
            Array.isArray(p.members) &&
            (p.members.includes(actorName) || (partnerName ? p.members.includes(partnerName) : false)),
        );
        if (!foundGroup || typeof foundGroup.groupIndex !== "number") {
          skipped += 1;
          failedReasons.push(`${actorName} 不在「${mRow.class_name}」师徒分组中`);
          continue;
        }
        try {
          const res = recordMentorCheckin(st, {
            groupIndex: foundGroup.groupIndex,
            rubricId: "help",
            label: "互助讲题",
            actor: "mentor",
            actorName,
            partnerName,
            topic: mc.topic,
            delta: 1,
            pointsLogId: mc.card_id,
          });
          st = res.state;
          existingLogs.unshift({ pointsLogId: mc.card_id });
          appliedHere += 1;
        } catch (err) {
          skipped += 1;
          failedReasons.push(`师徒打卡失败：${err instanceof Error ? err.message : "写入失败"}`);
        }
      }
      if (appliedHere > 0) {
        const nextRev = Number(mRow.revision || 1) + 1;
        const { error } = await adminDb
          .from("classroom_studios")
          .update({
            state_json: st,
            revision: nextRev,
            updated_by: actorId,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("studio_id", mRow.studio_id)
          .eq("revision", Number(mRow.revision || 1));
        if (!error) {
          mRow.state_json = st;
          mRow.revision = nextRev;
          mentorCommitted += appliedHere;
        } else {
          skipped += appliedHere;
          failedReasons.push(`师徒工作台保存失败：${error.message}`);
        }
      }
    }
  }

  return {
    ok: true,
    committed: {
      graph_events: graphEventsCommitted,
      parent_notes: parentNotesCommitted,
      points_updates: pointsCommitted,
      mentor_checkins: mentorCommitted,
    },
    skipped,
    ...(failedReasons.length > 0 ? { failed_reasons: failedReasons.slice(0, 8) } : {}),
    external_send: false,
  };
}
