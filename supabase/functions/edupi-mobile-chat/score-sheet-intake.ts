// EduPi M98 (#1): Photo / Pasted Score Sheet Whole-Class Intake + Distribution & Lecture Outline
// Zero DB migrations: writes idempotently to `student_profiles.profile.trajectory` and `student_events`
// so M90 Fused Graph and M94 Longitudinal Trends Radar update immediately.

import { sanitizeSensitiveLabeling, type AdminDb } from "./l4-perception.ts";
import {
  classesRoughlyMatch,
  persistPassiveGraphExtractions,
  stableGraphHash,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";

export interface ScoreSheetRosterStudent {
  student_id: string;
  name: string;
  class_name?: string | null;
  profile?: Record<string, unknown> | null;
}

export interface ScoreSheetParsedEntry {
  entry_id: string;
  raw_name: string;
  student_id: string | null;
  student_name: string;
  class_name: string;
  match_kind: "exact" | "fuzzy" | "unmatched";
  score: number | null;
  score_pct: number | null;
  absent: boolean;
  note: string;
  prev_avg_pct: number | null;
  delta_pct: number | null;
  checked: boolean;
}

export interface ScoreSheetBucket {
  label: string;
  count: number;
  pct: number;
}

export interface ScoreSheetTierPacket {
  tier_id: "foundation" | "steady" | "sprint";
  label: string;
  score_band: string;
  student_count: number;
  sample_names: string[];
  goal: string;
  question_plan: string;
  headless_prompt: string;
}

export interface ScoreSheetRemediationCard {
  student_id: string | null;
  student_name: string;
  score: number;
  score_pct: number;
  delta_pct: number | null;
  reason: string;
  note: string;
  card_prompt: string;
}

export interface ScoreSheetSummaryStats {
  recorded_count: number;
  absent_count: number;
  unmatched_count: number;
  missing_roster_count: number;
  max_score: number;
  avg_score: number | null;
  avg_pct: number | null;
  highest_score: number | null;
  lowest_score: number | null;
  pass_rate_pct: number | null;
  excellent_rate_pct: number | null;
  buckets: ScoreSheetBucket[];
  top_risers: Array<{ name: string; score_pct: number; delta_pct: number }>;
  top_slippers: Array<{ name: string; score_pct: number; delta_pct: number }>;
  focus_students: Array<{ name: string; score: number; score_pct: number }>;
  lecture_outline: string[];
  lecture_prompt: string;
  tiered_packets: ScoreSheetTierPacket[];
  remediation_cards: ScoreSheetRemediationCard[];
}

export interface ScoreSheetParseResult {
  title: string;
  subject: string;
  class_name: string;
  max_score: number;
  observed_on: string;
  entries: ScoreSheetParsedEntry[];
  missing_roster_students: Array<{ student_id: string; name: string }>;
  stats: ScoreSheetSummaryStats;
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function computePrevAvgPct(profile: Record<string, unknown> | null | undefined): number | null {
  if (!profile || !Array.isArray(profile.trajectory)) return null;
  const nums: number[] = [];
  for (const item of profile.trajectory) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const raw = obj.score_rate ?? obj.scoreRate ?? obj.score;
    const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/%$/u, ""));
    if (!Number.isFinite(n)) continue;
    const pct = n > 0 && n <= 1 ? Math.round(n * 100) : Math.max(0, Math.min(100, Math.round(n)));
    nums.push(pct);
  }
  if (nums.length === 0) return null;
  const recent = nums.slice(-3);
  return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
}

function normalizeScorePctValue(score: number, maxScore: number): number {
  const safeMax = maxScore > 0 ? maxScore : 100;
  return Math.max(0, Math.min(100, Math.round((score / safeMax) * 100)));
}

function findRosterMatch(
  rawName: string,
  roster: readonly ScoreSheetRosterStudent[],
): { student: ScoreSheetRosterStudent; kind: "exact" | "fuzzy" } | null {
  const clean = rawName.trim();
  if (clean.length < 2) return null;
  for (const r of roster) {
    if (String(r.name || "").trim() === clean) {
      return { student: r, kind: "exact" };
    }
  }
  // Fuzzy 1-character OCR typo tolerance (e.g. 张明元 -> 张明远); reject ambiguous ties
  let best: ScoreSheetRosterStudent | null = null;
  let bestDist = 99;
  let tieCount = 0;
  for (const r of roster) {
    const target = String(r.name || "").trim();
    if (target.length < 2) continue;
    if (Math.abs(target.length - clean.length) > 1) continue;
    const dist = editDistance(clean, target);
    const maxAllowed = target.length >= 3 ? 1 : clean[0] === target[0] ? 1 : 0;
    if (dist > 0 && dist <= maxAllowed) {
      if (dist < bestDist) {
        bestDist = dist;
        best = r;
        tieCount = 1;
      } else if (dist === bestDist) {
        tieCount += 1;
      }
    }
  }
  if (!best || tieCount > 1) return null;
  return { student: best, kind: "fuzzy" };
}

const HEADER_SKIP_RE = /^(?:序号|学号|编号|姓名|名字|学生|成绩|分数|得分|总分|排名|班级|备注|小测|测验|默写|听写)/u;

/**
 * Pure parser for OCR / pasted score sheets (supports table lines, CSV/TSV, "姓名 分数", "姓名：88分", "姓名 缺考").
 */
export function parseScoreSheetText(params: {
  text: string;
  roster: ScoreSheetRosterStudent[];
  defaultClassName?: string;
  title?: string;
  subject?: string;
  maxScore?: number;
  observedOn: string;
}): ScoreSheetParseResult {
  const maxScore =
    typeof params.maxScore === "number" && Number.isFinite(params.maxScore) && params.maxScore >= 5 && params.maxScore <= 300
      ? Math.round(params.maxScore)
      : 100;
  const title = (params.title || "").trim().slice(0, 60) || `${params.observedOn} 随堂小测`;
  const subject = (params.subject || "").trim().slice(0, 24) || "数学";
  const requestedClass = (params.defaultClassName || "").trim();

  const alignedRoster =
    requestedClass && requestedClass !== "ALL"
      ? params.roster.filter((s) => classesRoughlyMatch(s.class_name, requestedClass))
      : params.roster;
  // Never cross-class fallback when an explicit class was requested and matched 0 students
  const activeRoster =
    requestedClass && requestedClass !== "ALL" ? alignedRoster : params.roster;
  const canonicalClass =
    (activeRoster[0]?.class_name || "").trim() || requestedClass || "本班";

  const lines = String(params.text || "")
    .replace(/\r\n/gu, "\n")
    .split(/[\n;；]+/u)
    .map((l) => l.trim())
    .filter(Boolean);

  const entries: ScoreSheetParsedEntry[] = [];
  const seenStudentIds = new Set<string>();
  const seenRawNames = new Set<string>();

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    // Skip Markdown table divider lines like "| --- | --- |"
    if (/^\|?[\s:|-]+\|?$/u.test(line) && line.includes("-")) continue;
    // Normalize Markdown table rows "| 1 | 张明远 | 88 | 漏负号 |" -> "张明远 88 漏负号"
    if (line.includes("|")) {
      const cells = line
        .replace(/^\|+/u, "")
        .replace(/\|+$/u, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        if (/^\d{1,3}$/u.test(cells[0]) && cells.length >= 3) {
          cells.shift();
        }
        line = cells.join(" ");
      }
    }
    line = line.replace(/^\d{1,3}[.、)\s]+/u, "").trim();
    if (!line || HEADER_SKIP_RE.test(line)) continue;

    // Extract Chinese name + score or absent marker
    const absentMatch = line.match(/^([\u4e00-\u9fff]{2,4})\s*[:：,\t\s|-]+(缺考|请假|未考|缺席|免考)(.*)$/u);
    if (absentMatch) {
      const rawName = absentMatch[1].trim();
      const note = sanitizeSensitiveLabeling(`${absentMatch[2]} ${absentMatch[3] || ""}`.trim()).slice(0, 80);
      const matched = findRosterMatch(rawName, activeRoster);
      const stu = matched?.student ?? null;
      const dedupeKey = stu?.student_id || rawName;
      if (seenStudentIds.has(dedupeKey) || seenRawNames.has(rawName)) continue;
      if (stu?.student_id) seenStudentIds.add(stu.student_id);
      seenRawNames.add(rawName);
      entries.push({
        entry_id: `sc-${stableGraphHash(`${params.observedOn}|${title}|${dedupeKey}`).slice(0, 10)}`,
        raw_name: rawName,
        student_id: stu?.student_id ?? null,
        student_name: stu?.name || rawName,
        class_name: (stu?.class_name || "").trim() || canonicalClass,
        match_kind: matched?.kind ?? "unmatched",
        score: null,
        score_pct: null,
        absent: true,
        note,
        prev_avg_pct: computePrevAvgPct(stu?.profile),
        delta_pct: null,
        checked: Boolean(stu),
      });
      continue;
    }

    // Standard score patterns: "林同学 88", "林同学：92.5分 辅助线错", "林同学, 76, 漏步骤", "林同学\t85"
    const scoreMatch = line.match(
      /^([\u4e00-\u9fff]{2,4})(?:\s*[:：,\t\s|-]+\s*|\s*)(\d{1,3}(?:\.\d{1,2})?)\s*分?(?:\s*[:：,\t\s|-]+(.*))?$/u,
    );
    if (!scoreMatch) {
      // Also support inline multiple "甲 88，乙 92，丙 76" on one line
      const inlinePairs = Array.from(
        line.matchAll(/([\u4e00-\u9fff]{2,4})\s*[:：=\s]*(\d{1,3}(?:\.\d{1,2})?)\s*分?/gu),
      );
      if (inlinePairs.length >= 2) {
        for (const m of inlinePairs) {
          lines.splice(i + 1, 0, `${m[1]} ${m[2]}`);
        }
      }
      continue;
    }

    const rawName = scoreMatch[1].trim();
    const scoreVal = Number(scoreMatch[2]);
    if (!Number.isFinite(scoreVal) || scoreVal < 0 || scoreVal > maxScore * 1.15) continue;
    const clampedScore = Math.min(maxScore, Math.round(scoreVal * 10) / 10);
    const note = sanitizeSensitiveLabeling((scoreMatch[3] || "").trim()).slice(0, 80);

    const matched = findRosterMatch(rawName, activeRoster);
    const stu = matched?.student ?? null;
    const dedupeKey = stu?.student_id || rawName;
    if (seenStudentIds.has(dedupeKey) || seenRawNames.has(rawName)) continue;
    if (stu?.student_id) seenStudentIds.add(stu.student_id);
    seenRawNames.add(rawName);

    const scorePct = normalizeScorePctValue(clampedScore, maxScore);
    const prevAvg = computePrevAvgPct(stu?.profile);
    const deltaPct = prevAvg !== null ? scorePct - prevAvg : null;

    entries.push({
      entry_id: `sc-${stableGraphHash(`${params.observedOn}|${title}|${dedupeKey}`).slice(0, 10)}`,
      raw_name: rawName,
      student_id: stu?.student_id ?? null,
      student_name: stu?.name || rawName,
      class_name: (stu?.class_name || "").trim() || canonicalClass,
      match_kind: matched?.kind ?? "unmatched",
      score: clampedScore,
      score_pct: scorePct,
      absent: false,
      note,
      prev_avg_pct: prevAvg,
      delta_pct: deltaPct,
      checked: Boolean(stu),
    });
  }

  const missingRoster = activeRoster
    .filter((r) => !seenStudentIds.has(r.student_id))
    .map((r) => ({ student_id: r.student_id, name: r.name }));

  const stats = computeScoreSheetStats({
    entries,
    missingRosterCount: missingRoster.length,
    title,
    subject,
    className: canonicalClass,
    maxScore,
  });

  return {
    title,
    subject,
    class_name: canonicalClass,
    max_score: maxScore,
    observed_on: params.observedOn,
    entries: entries.slice(0, 120),
    missing_roster_students: missingRoster.slice(0, 80),
    stats,
  };
}

export function computeScoreSheetStats(params: {
  entries: readonly ScoreSheetParsedEntry[];
  missingRosterCount: number;
  title: string;
  subject: string;
  className: string;
  maxScore: number;
}): ScoreSheetSummaryStats {
  const scored = params.entries.filter((e) => !e.absent && typeof e.score === "number" && typeof e.score_pct === "number");
  const absentCount = params.entries.filter((e) => e.absent).length;
  const unmatchedCount = params.entries.filter((e) => e.match_kind === "unmatched").length;
  const n = scored.length;

  const avgScore =
    n > 0 ? Math.round((scored.reduce((a, b) => a + (b.score || 0), 0) / n) * 10) / 10 : null;
  const avgPct =
    n > 0 ? Math.round(scored.reduce((a, b) => a + (b.score_pct || 0), 0) / n) : null;
  const highestScore = n > 0 ? Math.max(...scored.map((s) => s.score || 0)) : null;
  const lowestScore = n > 0 ? Math.min(...scored.map((s) => s.score || 0)) : null;
  const passCount = scored.filter((s) => (s.score_pct || 0) >= 60).length;
  const excCount = scored.filter((s) => (s.score_pct || 0) >= 85).length;
  const passRatePct = n > 0 ? Math.round((passCount / n) * 100) : null;
  const excellentRatePct = n > 0 ? Math.round((excCount / n) * 100) : null;

  const bucketDefs: Array<{ label: string; min: number; max: number }> = [
    { label: "90–100%", min: 90, max: 101 },
    { label: "80–89%", min: 80, max: 90 },
    { label: "70–79%", min: 70, max: 80 },
    { label: "60–69%", min: 60, max: 70 },
    { label: "60%以下", min: 0, max: 60 },
  ];
  const buckets: ScoreSheetBucket[] = bucketDefs.map((b) => {
    const cnt = scored.filter((s) => (s.score_pct || 0) >= b.min && (s.score_pct || 0) < b.max).length;
    return { label: b.label, count: cnt, pct: n > 0 ? Math.round((cnt / n) * 100) : 0 };
  });

  const topRisers = scored
    .filter((s) => typeof s.delta_pct === "number" && s.delta_pct >= 8)
    .sort((a, b) => (b.delta_pct || 0) - (a.delta_pct || 0))
    .slice(0, 5)
    .map((s) => ({ name: s.student_name, score_pct: s.score_pct || 0, delta_pct: s.delta_pct || 0 }));

  const topSlippers = scored
    .filter((s) => typeof s.delta_pct === "number" && s.delta_pct <= -8)
    .sort((a, b) => (a.delta_pct || 0) - (b.delta_pct || 0))
    .slice(0, 5)
    .map((s) => ({ name: s.student_name, score_pct: s.score_pct || 0, delta_pct: s.delta_pct || 0 }));

  const focusStudents = scored
    .filter((s) => (s.score_pct || 0) < 65)
    .sort((a, b) => (a.score_pct || 0) - (b.score_pct || 0))
    .slice(0, 8)
    .map((s) => ({ name: s.student_name, score: s.score || 0, score_pct: s.score_pct || 0 }));

  const notesJoined = scored.map((s) => s.note).filter(Boolean).slice(0, 6);
  const lectureOutline: string[] = [];
  if (n > 0) {
    lectureOutline.push(
      `整体概况：实考 ${n} 人，均分 ${avgScore}/${params.maxScore}（${avgPct}%），及格率 ${passRatePct}%，优秀率 ${excellentRatePct}%。`,
    );
  }
  if (topRisers.length > 0) {
    lectureOutline.push(
      `开场正向表扬（进步 ≥8%）：${topRisers.map((r) => `${r.name}(+${r.delta_pct}%)`).join("、")}。`,
    );
  }
  if (topSlippers.length > 0) {
    lectureOutline.push(
      `课后面批关注（下滑 ≥8%）：${topSlippers.map((s) => `${s.name}(${s.delta_pct}%)`).join("、")}。`,
    );
  }
  if (focusStudents.length > 0) {
    lectureOutline.push(
      `基础过关补测（<65%，共 ${focusStudents.length} 人）：建议课前 5 分钟先过 2 道原题变式再收订正。`,
    );
  }
  if (notesJoined.length > 0) {
    lectureOutline.push(`卷面备注错因汇总：${notesJoined.join("；")}`);
  }

  const lecturePrompt = [
    `请按我的默认文档格式直接调用 edupi_produce_teaching_doc 为${params.className}【${params.subject}】《${params.title}》生成一份 1–2 页《小测讲评提纲与分层巩固变式》，不要反问确认，直接生成文件。`,
    n > 0
      ? `实测统计（对外脱敏，不含学生姓名）：实考 ${n} 人，均分 ${avgScore}/${params.maxScore}（${avgPct}%），及格率 ${passRatePct}%，优秀率 ${excellentRatePct}%。`
      : "",
    notesJoined.length > 0 ? `高频卷面错因：${notesJoined.join("；")}` : "",
    `结构要求：1）5 分钟讲评重点与错因正反例对比；2）A 组基础还原 3 题 + B 组中档变式 2 题 + C 组拓展 1 题；卷面不出现任何学生姓名。`,
  ]
    .filter(Boolean)
    .join("\n");

  const foundationEntries = scored.filter((s) => (s.score_pct || 0) < 65);
  const steadyEntries = scored.filter((s) => (s.score_pct || 0) >= 65 && (s.score_pct || 0) < 85);
  const sprintEntries = scored.filter((s) => (s.score_pct || 0) >= 85);
  const notesSummary = notesJoined.length > 0 ? `高频卷面错因：${notesJoined.join("；")}。` : "";

  const tieredPackets: ScoreSheetTierPacket[] = [
    {
      tier_id: "foundation",
      label: "A 组 · 基础补漏",
      score_band: "<65%",
      student_count: foundationEntries.length,
      sample_names: foundationEntries.slice(0, 4).map((s) => s.student_name),
      goal: "先守住基础送分题与核心公式步骤，把失分点一次过清。",
      question_plan: "3 道原题同构基础题 + 1 道分步提示纠错题",
      headless_prompt: [
        `请为${params.className}【${params.subject}】《${params.title}》生成「A 组基础补漏巩固单」（1 页可打印，卷面禁止出现任何学生姓名）。`,
        notesSummary,
        `要求：紧扣本测核心基础概念与常见丢分步骤，包含 3 道基础还原题 + 1 道带步骤空缺引导的纠错示范题，文末附简洁核对答案。`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      tier_id: "steady",
      label: "B 组 · 中档稳固",
      score_band: "65–84%",
      student_count: steadyEntries.length,
      sample_names: steadyEntries.slice(0, 4).map((s) => s.student_name),
      goal: "打通中档题易卡壳拐点与审题条件转化，减少非智力失分。",
      question_plan: "2 道中档变式题 + 1 道易错辨析题",
      headless_prompt: [
        `请为${params.className}【${params.subject}】《${params.title}》生成「B 组中档稳固提升单」（1 页可打印，卷面禁止出现任何学生姓名）。`,
        notesSummary,
        `要求：针对中档失分点与隐含条件设计 2 道变式强化题 + 1 道易错辨析题，附关键思路提示与参考答案。`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      tier_id: "sprint",
      label: "C 组 · 拔高拓展",
      score_band: "≥85%",
      student_count: sprintEntries.length,
      sample_names: sprintEntries.slice(0, 4).map((s) => s.student_name),
      goal: "训练压轴综合迁移与多解发散，避免高分段粗心失手。",
      question_plan: "2 道综合压轴迁移题 + 1 道一题多解思考题",
      headless_prompt: [
        `请为${params.className}【${params.subject}】《${params.title}》生成「C 组拔高拓展单」（1 页可打印，卷面禁止出现任何学生姓名）。`,
        notesSummary,
        `要求：围绕本测重点知识设计 2 道综合压轴变式 + 1 道拓展探究题，附完整规范解答与得分点标注。`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
  ];

  const remediationCards: ScoreSheetRemediationCard[] = scored
    .filter(
      (s) =>
        (s.score_pct || 0) < 72 ||
        (typeof s.delta_pct === "number" && s.delta_pct <= -10),
    )
    .sort((a, b) => {
      const aPri = (a.score_pct || 0) < 65 ? 0 : (a.delta_pct ?? 0) <= -10 ? 1 : 2;
      const bPri = (b.score_pct || 0) < 65 ? 0 : (b.delta_pct ?? 0) <= -10 ? 1 : 2;
      if (aPri !== bPri) return aPri - bPri;
      return (a.score_pct || 0) - (b.score_pct || 0);
    })
    .slice(0, 8)
    .map((s) => {
      const pct = s.score_pct || 0;
      const isLow = pct < 72;
      const isDrop = typeof s.delta_pct === "number" && s.delta_pct <= -10;
      const reason =
        isLow && isDrop
          ? `得分 ${pct}% 且较近期下滑 ${Math.abs(s.delta_pct!)}%`
          : isDrop
            ? `较近期下滑 ${Math.abs(s.delta_pct!)}%（本次 ${pct}%）`
            : `本次得分 ${pct}%（待巩固）`;
      const cardPrompt = [
        `请为 ${s.student_name}（${params.className}）针对【${params.subject}】《${params.title}》生成 1 页《个人错题订正与变式巩固卡》。`,
        `本次实测表现：${s.score}/${params.maxScore}（${pct}%，${reason}）。`,
        s.note ? `卷面批注错因：${s.note}。` : notesSummary,
        `要求：1）开头给 2 句温和具体的鼓励与订正提醒；2）安排 3 道由浅入深的同类型变式练习（留答题空白）；3）附家长/课后 5 分钟自检清单与精简答案。`,
      ]
        .filter(Boolean)
        .join("\n");
      return {
        student_id: s.student_id,
        student_name: s.student_name,
        score: s.score || 0,
        score_pct: pct,
        delta_pct: s.delta_pct,
        reason,
        note: s.note,
        card_prompt: cardPrompt,
      };
    });

  return {
    recorded_count: n,
    absent_count: absentCount,
    unmatched_count: unmatchedCount,
    missing_roster_count: params.missingRosterCount,
    max_score: params.maxScore,
    avg_score: avgScore,
    avg_pct: avgPct,
    highest_score: highestScore,
    lowest_score: lowestScore,
    pass_rate_pct: passRatePct,
    excellent_rate_pct: excellentRatePct,
    buckets,
    top_risers: topRisers,
    top_slippers: topSlippers,
    focus_students: focusStudents,
    lecture_outline: lectureOutline,
    lecture_prompt: lecturePrompt,
    tiered_packets: tieredPackets,
    remediation_cards: remediationCards,
  };
}

/**
 * Commits confirmed score-sheet entries idempotently into `student_profiles.profile.trajectory`
 * and `student_events` (zero DB migrations).
 */
export async function commitScoreSheetToGraph(params: {
  adminDb: AdminDb;
  workspaceId: string;
  title: string;
  subject: string;
  className: string;
  maxScore: number;
  observedOn: string;
  entries: ScoreSheetParsedEntry[];
}): Promise<{
  ok: true;
  saved_profiles: number;
  inserted_events: number;
  correction_enrolled_count: number;
  skipped: number;
  stats: ScoreSheetSummaryStats;
  external_send: false;
}> {
  const { adminDb, workspaceId, title, subject, className, maxScore, observedOn } = params;
  const nowIso = new Date().toISOString();
  const activeEntries = (params.entries || []).filter((e) => e && e.checked !== false && e.student_id).slice(0, 120);

  let savedProfiles = 0;
  let skipped = 0;
  let correctionEnrolledCount = 0;
  const graphRecords: PassiveExtractedGraphRecord[] = [];

  const targetIds = Array.from(new Set(activeEntries.map((e) => String(e.student_id))));
  const { data: existingRows } = targetIds.length > 0
    ? await adminDb
        .from("student_profiles")
        .select("student_id,name,class_name,profile,revision")
        .eq("workspace_id", workspaceId)
        .in("student_id", targetIds)
        .is("deleted_at", null)
    : { data: [] };

  const rowById = new Map<string, { student_id: string; name: string; class_name?: string; profile?: Record<string, unknown>; revision?: number }>();
  for (const r of (existingRows || []) as Array<{ student_id: string; name: string; class_name?: string; profile?: Record<string, unknown>; revision?: number }>) {
    rowById.set(r.student_id, r);
  }

  for (const entry of activeEntries) {
    const sid = String(entry.student_id || "");
    const row = rowById.get(sid);
    if (!row) {
      skipped += 1;
      continue;
    }

    if (entry.absent || typeof entry.score !== "number" || !Number.isFinite(entry.score)) {
      graphRecords.push({
        event_id: `ev-sc-${stableGraphHash(`${observedOn}|${title}|${sid}|absent`).slice(0, 12)}`,
        kind: "learning",
        student_ids: [sid],
        student_labels: [row.name],
        class_name: row.class_name || className,
        topic: title.slice(0, 48),
        summary: `${title} 缺考/未测${entry.note ? `（${entry.note}）` : ""}`,
        observed_on: observedOn,
        source_kind: "grade_import",
        source_ref: `scoresheet:${observedOn}:${stableGraphHash(title).slice(0, 8)}`,
        is_weakness: false,
      });
      continue;
    }

    const scorePct = normalizeScorePctValue(entry.score, maxScore);
    const prof =
      row.profile && typeof row.profile === "object" && !Array.isArray(row.profile)
        ? { ...row.profile }
        : {};
    const prevTraj = Array.isArray(prof.trajectory) ? [...(prof.trajectory as Record<string, unknown>[])] : [];
    const trajPoint = {
      date: observedOn,
      label: title,
      event: title,
      subject,
      score: entry.score,
      max_score: maxScore,
      score_rate: scorePct,
    };
    const existingIdx = prevTraj.findIndex(
      (t) =>
        String(t?.date || "") === observedOn &&
        (String(t?.label || "") === title || String(t?.event || "") === title),
    );
    if (existingIdx >= 0) {
      prevTraj[existingIdx] = trajPoint;
    } else {
      prevTraj.push(trajPoint);
    }
    // Remove any historical duplicate entry for the same date+title (e.g. legacy event-only duplicate)
    const dedupedTraj: Record<string, unknown>[] = [];
    let seenThisExam = false;
    for (const t of prevTraj) {
      const sameExam =
        String(t?.date || "") === observedOn &&
        (String(t?.label || "") === title || String(t?.event || "") === title);
      if (sameExam) {
        if (!seenThisExam) {
          dedupedTraj.push(trajPoint);
          seenThisExam = true;
        }
      } else {
        dedupedTraj.push(t);
      }
    }
    prof.trajectory = dedupedTraj.slice(-40);
    prof.updated_at = nowIso;

    const { error } = await adminDb
      .from("student_profiles")
      .update({
        profile: prof,
        revision: Number(row.revision || 0) + 1,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("student_id", sid);
    if (!error) savedProfiles += 1;

    const isSharpDrop = typeof entry.delta_pct === "number" && entry.delta_pct <= -10;
    const needsRemediation = scorePct < 72 || isSharpDrop;
    if (needsRemediation || scorePct >= 90 || entry.note) {
      if (needsRemediation) {
        correctionEnrolledCount += 1;
      }
      const tag =
        scorePct < 72
          ? "待订正巩固"
          : isSharpDrop
            ? `较近期下滑${Math.abs(entry.delta_pct!)}%·待订正`
            : scorePct >= 90
              ? "表现突出"
              : "测验记录";
      graphRecords.push({
        event_id: `ev-sc-${stableGraphHash(`${observedOn}|${title}|${sid}`).slice(0, 12)}`,
        kind: "learning",
        student_ids: [sid],
        student_labels: [row.name],
        class_name: row.class_name || className,
        topic: title.slice(0, 48),
        summary: `${subject}《${title}》得分 ${entry.score}/${maxScore}（${scorePct}%，${tag}）${entry.note ? ` · ${entry.note}` : ""}`,
        observed_on: observedOn,
        source_kind: "grade_import",
        source_ref: `scoresheet:${observedOn}:${stableGraphHash(title).slice(0, 8)}`,
        score: scorePct,
        is_weakness: needsRemediation,
      });
    }
  }

  let insertedEvents = 0;
  if (graphRecords.length > 0) {
    const persisted = await persistPassiveGraphExtractions({
      adminDb,
      workspaceId,
      records: graphRecords,
    });
    insertedEvents = persisted.inserted_events;
  }

  const stats = computeScoreSheetStats({
    entries: activeEntries,
    missingRosterCount: 0,
    title,
    subject,
    className,
    maxScore,
  });

  return {
    ok: true,
    saved_profiles: savedProfiles,
    inserted_events: insertedEvents,
    correction_enrolled_count: correctionEnrolledCount,
    skipped,
    stats,
    external_send: false,
  };
}
