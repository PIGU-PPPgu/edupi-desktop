// EduPi M93: Desktop-side Isomorphic Student Graph Fusion Contract,
// Knowledge Heatmap Matrix Row Builder, and Zero-Name Parent Meeting Digest Verifier.
// Mirrors `supabase/functions/edupi-mobile-chat/student-graph-fusion.ts` with zero server-only dependencies.

export type KnowledgeMasteryLevel = "weak" | "developing" | "solid";

export type FusedGraphSource =
  | "zhixue"
  | "seating"
  | "mentor"
  | "duty"
  | "points"
  | "event"
  | "profile"
  | "recording"
  | "grade_import";

export interface FusedKnowledgeItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string;
  subject: string;
  topic: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  summary: string;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface FusedRelationshipEdge {
  id: string;
  student_a_id: string;
  student_a_name: string;
  student_b_id: string;
  student_b_name: string;
  class_name: string;
  relation_kind: string;
  relation_label: string;
  tone: "supportive" | "tense" | "neutral";
  summary: string;
  group_label?: string | null;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface StudentCoverageEntry {
  student_id: string;
  name: string;
  class_name: string;
  knowledge_count: number;
  relation_count: number;
  observation_count: number;
  family_count: number;
  avg_score_rate: number | null;
  traits: string[];
  last_observed_at: string | null;
  days_since_last_observation: number | null;
  is_quiet_blindspot: boolean;
}

export interface KnowledgeTopicSummary {
  topic: string;
  subject: string;
  weak_students: string[];
  developing_students: string[];
  solid_students: string[];
  avg_score_rate: number | null;
  source_count: number;
  peer_tutor_suggestions: Array<{ tutor: string; learner: string; reason: string }>;
}

export interface ClassCoverageRadar {
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  observation_covered: number;
  family_covered: number;
  blindspot_count: number;
  source_breakdown: Record<string, number>;
  blindspot_students: StudentCoverageEntry[];
}

export interface FusedStudentGraphPayload {
  generated_at: string;
  class_filter: string;
  single_student_id: string | null;
  knowledge_items: FusedKnowledgeItem[];
  relationship_edges: FusedRelationshipEdge[];
  family_items: Array<{
    id: string;
    student_id: string;
    student_name: string;
    class_name: string;
    contact_label: string;
    summary: string;
    date: string | null;
    source: "parent_note" | "event";
  }>;
  topic_summaries: KnowledgeTopicSummary[];
  coverage_radar: ClassCoverageRadar;
  student_summaries: StudentCoverageEntry[];
}

export interface KnowledgeHeatmapRow {
  topic: string;
  subject: string;
  weak_count: number;
  developing_count: number;
  solid_count: number;
  total_tracked: number;
  weak_ratio_pct: number;
  avg_score_pct: number | null;
  weak_students: string[];
  developing_students: string[];
  solid_students: string[];
  peer_tutor_suggestions: Array<{ tutor: string; learner: string; reason: string }>;
}

export interface DesktopZeroNameDigest {
  class_name: string;
  generated_at: string;
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  avg_class_score_rate: number | null;
  top_weak_topics: Array<{
    topic: string;
    subject: string;
    weak_count: number;
    developing_count: number;
    solid_count: number;
    weak_ratio_pct: number;
    avg_score_rate: number | null;
  }>;
  markdown: string;
  zero_name_verified: boolean;
  leaked_count: number;
}

function normalizePct(v: number | null | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const pct = v <= 1 ? Math.round(v * 100) : Math.round(v);
  return Math.min(100, Math.max(0, pct));
}

function scrubNames(text: string, knownStudentNames: readonly string[]): string {
  let out = text;
  const sorted = [...knownStudentNames]
    .map((n) => String(n || "").trim())
    .filter((n) => n.length >= 2)
    .sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    if (out.includes(name)) {
      out = out.split(name).join("部分同学");
    }
  }
  return out;
}

/**
 * Deterministic knowledge heatmap matrix rows sorted by weak student count descending,
 * then average score ascending (most urgent class topics first).
 */
export function buildKnowledgeHeatmapRows(
  graph: Pick<FusedStudentGraphPayload, "topic_summaries">,
): KnowledgeHeatmapRow[] {
  const topics = Array.isArray(graph.topic_summaries) ? graph.topic_summaries : [];
  return [...topics]
    .sort((a, b) => {
      if (b.weak_students.length !== a.weak_students.length) {
        return b.weak_students.length - a.weak_students.length;
      }
      const ra = normalizePct(a.avg_score_rate) ?? 100;
      const rb = normalizePct(b.avg_score_rate) ?? 100;
      return ra - rb;
    })
    .map((t) => {
      const weakCount = t.weak_students.length;
      const devCount = t.developing_students.length;
      const solidCount = t.solid_students.length;
      const totalTracked = weakCount + devCount + solidCount;
      return {
        topic: t.topic,
        subject: t.subject || "学科",
        weak_count: weakCount,
        developing_count: devCount,
        solid_count: solidCount,
        total_tracked: totalTracked,
        weak_ratio_pct: totalTracked > 0 ? Math.round((weakCount / totalTracked) * 100) : 0,
        avg_score_pct: normalizePct(t.avg_score_rate),
        weak_students: [...t.weak_students],
        developing_students: [...t.developing_students],
        solid_students: [...t.solid_students],
        peer_tutor_suggestions: [...(t.peer_tutor_suggestions || [])],
      };
    });
}

/**
 * Isomorphic zero-name leak verifier aligned with cloud `checkZeroNameLeak`.
 */
export function verifyZeroNameDigestSafety(
  payload: unknown,
  knownStudentNames: readonly string[],
): { ok: boolean; leakedCount: number } {
  const serialized = JSON.stringify(payload ?? {});
  let leakedCount = 0;
  const seen = new Set<string>();
  for (const rawName of knownStudentNames) {
    const name = String(rawName || "").trim();
    if (name.length < 2 || seen.has(name)) continue;
    seen.add(name);
    if (serialized.includes(name)) {
      leakedCount += 1;
    }
  }
  return { ok: leakedCount === 0, leakedCount };
}

/**
 * Desktop-local pure zero-name class diagnosis digest builder matching cloud contract.
 */
export function buildDesktopZeroNameClassDigest(
  graph: FusedStudentGraphPayload,
  options?: { className?: string },
): DesktopZeroNameDigest {
  const knownNames = Array.from(
    new Set(
      graph.student_summaries
        .map((s) => String(s.name || "").trim())
        .filter((n) => n.length >= 2),
    ),
  );
  const rawClassName =
    (options?.className && options.className !== "ALL" ? options.className : "") ||
    (graph.class_filter && graph.class_filter !== "ALL" ? graph.class_filter : "") ||
    graph.student_summaries[0]?.class_name ||
    "本班";
  const className = scrubNames(rawClassName, knownNames);

  const scoreSamples: number[] = [];
  for (const s of graph.student_summaries) {
    const pct = normalizePct(s.avg_score_rate);
    if (pct !== null) scoreSamples.push(pct);
  }
  const avgClassScoreRate =
    scoreSamples.length > 0
      ? Math.round(scoreSamples.reduce((a, b) => a + b, 0) / scoreSamples.length)
      : null;

  const rows = buildKnowledgeHeatmapRows(graph).slice(0, 6);
  const topWeakTopics = rows.map((r) => ({
    topic: scrubNames(r.topic, knownNames),
    subject: scrubNames(r.subject, knownNames),
    weak_count: r.weak_count,
    developing_count: r.developing_count,
    solid_count: r.solid_count,
    weak_ratio_pct: r.weak_ratio_pct,
    avg_score_rate: r.avg_score_pct,
  }));

  const topicLines =
    topWeakTopics.length > 0
      ? topWeakTopics
          .map(
            (t, idx) =>
              `${idx + 1}. **${t.subject} · ${t.topic}**：掌握稳固 ${t.solid_count} 人 / 巩固中 ${t.developing_count} 人 / 待补弱 ${t.weak_count} 人${
                t.avg_score_rate !== null ? `（班级均分率约 ${t.avg_score_rate}%）` : ""
              }`,
          )
          .join("\n")
      : "- 近期各主要知识点表现平稳。";

  const markdown = scrubNames(
    [
      `# ${className} 阶段学情诊断简报（零姓名脱敏版）`,
      "",
      `> 统计范围：班级聚合数据（共 ${graph.coverage_radar.total_students} 人，全程不含任何学生姓名）`,
      "",
      "## 重点知识点掌握分布",
      topicLines,
    ].join("\n"),
    knownNames,
  );

  const digest: DesktopZeroNameDigest = {
    class_name: className,
    generated_at: new Date().toISOString(),
    total_students: graph.coverage_radar.total_students,
    knowledge_covered: graph.coverage_radar.knowledge_covered,
    relation_covered: graph.coverage_radar.relation_covered,
    avg_class_score_rate: avgClassScoreRate,
    top_weak_topics: topWeakTopics,
    markdown,
    zero_name_verified: false,
    leaked_count: 0,
  };

  const check = verifyZeroNameDigestSafety(digest, knownNames);
  digest.zero_name_verified = check.ok;
  digest.leaked_count = check.leakedCount;
  return digest;
}
