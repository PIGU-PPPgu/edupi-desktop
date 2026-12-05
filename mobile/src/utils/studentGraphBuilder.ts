// Pure graph model builder for EduPi Knowledge / Relationship / Family Graphs.
// Zero React Native imports so single-student isolation & multi-student scoping are unit-testable.

import { type MobileStudent, type StudentEventRecord } from '@/api';

export type GraphKind = 'learning' | 'interaction' | 'family';

export interface GraphNode {
  id: string;
  kind: 'student' | 'record' | 'topic';
  label: string;
  studentId?: string;
  recordIds: string[];
}

export interface GraphEdge {
  from: string;
  to: string;
  recordId: string;
  tone?: 'supportive' | 'tense' | 'neutral';
}

export interface GraphRecordItem {
  id: string;
  summary: string;
  fullSummary?: string;
  date?: string | null;
  topic?: string | null;
  students: string[];
  /** Other students mentioned in the same raw multi-student observation (never turned into nodes in single-student learning view). */
  coStudents?: string[];
  kind: GraphKind;
  source: 'event' | 'trajectory' | 'parent_note';
  rawEvent?: StudentEventRecord;
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  records: GraphRecordItem[];
}

const MAX_RECORDS = 56;

export function inferFamilyContact(note: string): string {
  if (/母亲|妈妈|母/.test(note)) return '母亲';
  if (/父亲|爸爸|父/.test(note)) return '父亲';
  if (/爷爷|奶奶|祖父|祖母/.test(note)) return '祖辈';
  if (/外公|外婆|姥姥|姥爷/.test(note)) return '外祖辈';
  if (/家访|面谈/.test(note)) return '家访沟通';
  if (/微信|群/.test(note)) return '微信沟通';
  if (/电话|致电/.test(note)) return '电话沟通';
  return '家长联系';
}

export function inferInteractionTone(summary: string): 'supportive' | 'tense' | 'neutral' {
  if (/合作|互助|帮助|分享|默契|鼓励|带动|积极|配合|友好/.test(summary)) return 'supportive';
  if (/冲突|争吵|分歧|打闹|矛盾|摩擦|紧张|抵触|排斥|受伤/.test(summary)) return 'tense';
  return 'neutral';
}

function resolveEventNames(
  ev: StudentEventRecord,
  students: MobileStudent[],
  singleStudent?: MobileStudent | null,
): string[] {
  if (Array.isArray(ev.student_labels) && ev.student_labels.length > 0) {
    return ev.student_labels.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  }
  if (Array.isArray(ev.student_ids) && ev.student_ids.length > 0) {
    const byId = new Map(students.map((s) => [s.student_id, s.name]));
    return ev.student_ids.map((id) => byId.get(id) || id);
  }
  return singleStudent?.name ? [singleStudent.name] : ['学生'];
}

function eventInvolvesStudent(
  ev: StudentEventRecord,
  singleStudent: MobileStudent,
  students: MobileStudent[],
): boolean {
  const sid = singleStudent.student_id.trim();
  const sname = singleStudent.name.trim();
  if (Array.isArray(ev.student_ids) && ev.student_ids.includes(sid)) {
    return true;
  }
  const names = resolveEventNames(ev, students, singleStudent);
  return names.some((n) => n.trim() === sname);
}

/**
 * When a single multi-student observation packs separate per-student clauses
 * (e.g. "张三：移项符号易错；李四：审题偏慢；王五：全对"), isolates only the clauses
 * belonging to `studentName` so A's learning graph never displays B/C's evaluation text.
 */
export function extractStudentFocusedSummary(
  rawSummary: string,
  studentName: string,
  otherNames: string[],
): string {
  const trimmed = rawSummary.trim();
  if (!trimmed || !studentName || otherNames.length === 0) return trimmed;
  const clauses = trimmed
    .split(/[；;\n]+/u)
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length <= 1) return trimmed;

  const matchingTarget = clauses.filter((c) => c.includes(studentName));
  const exclusivelyOthers = clauses.filter(
    (c) => !c.includes(studentName) && otherNames.some((other) => other && c.includes(other)),
  );
  if (matchingTarget.length > 0 && exclusivelyOthers.length > 0) {
    return matchingTarget.join('；');
  }
  return trimmed;
}

export function buildGraphModel(
  kind: GraphKind,
  events: StudentEventRecord[],
  students: MobileStudent[],
  singleStudent?: MobileStudent | null,
): GraphModel {
  const records: GraphRecordItem[] = [];
  const targetStudents = singleStudent ? [singleStudent] : students;
  const scopedEvents = singleStudent
    ? events.filter((ev) => eventInvolvesStudent(ev, singleStudent, students))
    : events;

  if (kind === 'learning') {
    const learningEvents = scopedEvents.filter((e) => e.kind !== 'interaction');
    for (const ev of learningEvents) {
      const allNames = resolveEventNames(ev, students, singleStudent);
      if (singleStudent) {
        // Strict single-student isolation: in A's personal learning graph, NEVER create nodes for B or C!
        const targetName = singleStudent.name.trim() || '学生';
        const coStudents = Array.from(
          new Set(allNames.map((n) => n.trim()).filter((n) => n && n !== targetName)),
        );
        const focusedSummary = extractStudentFocusedSummary(ev.summary, targetName, coStudents);
        records.push({
          id: `ev:${ev.id}`,
          summary: focusedSummary,
          fullSummary: focusedSummary !== ev.summary.trim() ? ev.summary.trim() : undefined,
          date: ev.observed_on,
          topic: ev.canonical_topic || ev.topic || '课堂观察',
          students: [targetName],
          coStudents: coStudents.length > 0 ? coStudents : undefined,
          kind: 'learning',
          source: 'event',
          rawEvent: ev,
        });
      } else {
        records.push({
          id: `ev:${ev.id}`,
          summary: ev.summary,
          date: ev.observed_on,
          topic: ev.canonical_topic || ev.topic || '课堂观察',
          students: allNames,
          kind: 'learning',
          source: 'event',
          rawEvent: ev,
        });
      }
    }
    for (const st of targetStudents) {
      const traj = Array.isArray(st.profile?.trajectory) ? st.profile.trajectory : [];
      for (let i = traj.length - 1; i >= 0 && records.length < MAX_RECORDS; i -= 1) {
        const item = traj[i];
        const summary = [
          item?.event,
          typeof item?.score === 'number' ? `${item.score}分` : null,
          item?.note,
        ]
          .filter(Boolean)
          .join(' · ')
          .trim();
        if (!summary) continue;
        records.push({
          id: `traj:${st.student_id}:${i}`,
          summary,
          date: item?.date || null,
          topic: item?.event?.trim() || '学业轨迹',
          students: [st.name || '学生'],
          kind: 'learning',
          source: 'trajectory',
        });
      }
    }
  } else if (kind === 'interaction') {
    const interactionEvents = scopedEvents.filter((e) => e.kind === 'interaction');
    for (const ev of interactionEvents) {
      const names = resolveEventNames(ev, students, singleStudent);
      // Put singleStudent first so the focal student always anchors the top of the column
      const orderedNames = singleStudent
        ? [
            singleStudent.name.trim(),
            ...names.filter((n) => n.trim() !== singleStudent.name.trim()),
          ]
        : names;
      records.push({
        id: `ev:${ev.id}`,
        summary: ev.summary,
        date: ev.observed_on,
        topic: ev.canonical_topic || ev.topic || '同伴互动',
        students: Array.from(new Set(orderedNames.filter(Boolean))),
        kind: 'interaction',
        source: 'event',
        rawEvent: ev,
      });
    }
  } else {
    for (const st of targetStudents) {
      const notes = Array.isArray(st.profile?.parent_notes) ? st.profile.parent_notes : [];
      for (let i = notes.length - 1; i >= 0 && records.length < MAX_RECORDS; i -= 1) {
        const item = notes[i];
        const text = item?.note?.trim();
        if (!text) continue;
        records.push({
          id: `fam:${st.student_id}:${i}`,
          summary: text,
          date: item?.date || null,
          topic: inferFamilyContact(text),
          students: [st.name || '学生'],
          kind: 'family',
          source: 'parent_note',
        });
      }
    }
  }

  const selected = records.slice(0, MAX_RECORDS);
  const studentIdByName = new Map<string, string>();
  for (const st of students) {
    if (st.name) studentIdByName.set(st.name.trim(), st.student_id);
  }
  if (singleStudent?.name) {
    studentIdByName.set(singleStudent.name.trim(), singleStudent.student_id);
  }

  const nodeMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeSet = new Set<string>();

  const addNode = (
    id: string,
    nodeKind: GraphNode['kind'],
    label: string,
    recordId: string,
    studentId?: string,
  ) => {
    const existing = nodeMap.get(id);
    if (existing) {
      if (!existing.recordIds.includes(recordId)) existing.recordIds.push(recordId);
      return;
    }
    nodeMap.set(id, { id, kind: nodeKind, label, recordIds: [recordId], studentId });
  };

  const addEdge = (edge: GraphEdge) => {
    const key = `${edge.from}\u0000${edge.to}\u0000${edge.recordId}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push(edge);
  };

  for (const rec of selected) {
    const recNodeId = `record:${rec.id}`;
    addNode(recNodeId, 'record', rec.summary, rec.id);
    const tone = kind === 'interaction' ? inferInteractionTone(rec.summary) : 'neutral';

    for (const rawName of rec.students) {
      const cleanName = rawName.trim() || '学生';
      const sid = studentIdByName.get(cleanName);
      const stNodeId = `student:${sid || cleanName}`;
      addNode(stNodeId, 'student', cleanName, rec.id, sid);
      addEdge({ from: stNodeId, to: recNodeId, recordId: rec.id, tone });
    }

    if (rec.topic) {
      const topicId = `topic:${rec.topic}`;
      addNode(topicId, 'topic', rec.topic, rec.id);
      addEdge({ from: recNodeId, to: topicId, recordId: rec.id, tone });
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
    records: selected,
  };
}
