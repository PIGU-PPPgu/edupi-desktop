// EduPi Smart Calendar Import, AI Interpretation & 3-Layer Cross-Time Dedup/Merge Pipeline
// Also provides Deliverable Lead-Time Classification for L4 Advance Pre-Delivery.

export type CalendarEventType =
  | "exam"
  | "meeting"
  | "activity"
  | "deadline"
  | "holiday"
  | "teaching"
  | "custom";

export type DeliverableTier = "heavy" | "medium" | "light" | "none";

export interface DeliverableLeadProfile {
  is_deliverable: boolean;
  deliverable_tier: DeliverableTier;
  lead_time_days: number;
  deliverable_artifact_hint: string | null;
  prep_checklist: string[];
}

export interface ParsedCalendarCandidate {
  name: string;
  date: string; // YYYY-MM-DD
  end_date: string | null;
  week_number: number | null;
  type: CalendarEventType;
  location: string | null;
  notes: string | null;
  relevance: "high" | "normal" | "low";
  relevance_reason: string | null;
  is_deliverable: boolean;
  deliverable_tier: DeliverableTier;
  lead_time_days: number;
  deliverable_artifact_hint: string | null;
  prep_checklist: string[];
  source_tag: string;
}

export interface ExistingCalendarRecord {
  input_id: string;
  payload: Record<string, unknown>;
}

export type CalendarMergeAction = "create_new" | "update_existing" | "skip_duplicate";
export type CalendarChangeKind = "new" | "rescheduled" | "enriched" | "duplicate";

export interface CalendarDiffItem {
  temp_id: string;
  action: CalendarMergeAction;
  change_kind: CalendarChangeKind;
  selected: boolean;
  candidate: ParsedCalendarCandidate;
  dedupe_key: string;
  matched_input_id: string | null;
  matched_existing_name: string | null;
  previous_date: string | null;
  similarity: number;
  reason: string;
  merged_payload: Record<string, unknown>;
}

export interface CalendarDiffSummary {
  total: number;
  create_count: number;
  update_count: number;
  skip_count: number;
  deliverable_count: number;
  items: CalendarDiffItem[];
}

const VALID_TYPES = new Set<CalendarEventType>([
  "exam",
  "meeting",
  "activity",
  "deadline",
  "holiday",
  "teaching",
  "custom",
]);

export function normalizeCalendarType(raw: unknown): CalendarEventType {
  const s = String(raw || "").trim().toLowerCase();
  if (VALID_TYPES.has(s as CalendarEventType)) return s as CalendarEventType;
  if (/考|测|评|摸底|联考|月考|期中|期末/u.test(s)) return "exam";
  if (/会|教研|座谈|家长会|班会|培训|例会/u.test(s)) return "meeting";
  if (/交|截止|申报|上报|检查|提交|归档|填报|评语/u.test(s)) return "deadline";
  if (/假|休|节|放假|调休/u.test(s)) return "holiday";
  if (/运动|研学|艺术|社团|比赛|竞赛|典礼|仪式|军训/u.test(s)) return "activity";
  if (/课|公开课|示范课|听课|教学/u.test(s)) return "teaching";
  return "custom";
}

export function normalizeEventTitleForDedupe(raw: string): string {
  return String(raw || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/【[^】]{0,24}】|\[[^\]]{0,24}\]|（[^）]{0,16}）/gu, " ")
    .replace(/第\s*[0-9一二三四五六七八九十两]+\s*周/gu, " ")
    .replace(/周[一二三四五六日天]|星期[一二三四五六日天]/gu, " ")
    .replace(/(?:关于|通知|提醒|开展|召开|举行|组织|进行|完成|上报|提交)(?=.{2,})/gu, "")
    .replace(/[\s\-_—·.,，。、:：;；!！?？"'“”‘’()（）\[\]【】/\\|]+/gu, "")
    .trim();
}

export function computeCalendarDedupeKey(date: string, name: string): string {
  const cleanDate = String(date || "").slice(0, 10);
  const norm = normalizeEventTitleForDedupe(name);
  return `${cleanDate}::${norm}`;
}

function charBigrams(s: string): Set<string> {
  const out = new Set<string>();
  if (s.length <= 1) {
    if (s) out.add(s);
    return out;
  }
  for (let i = 0; i < s.length - 1; i += 1) {
    out.add(s.slice(i, i + 2));
  }
  return out;
}

export function titleSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeEventTitleForDedupe(aRaw);
  const b = normalizeEventTitleForDedupe(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if ((a.length >= 3 && b.includes(a)) || (b.length >= 3 && a.includes(b))) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return Math.max(0.78, ratio);
  }
  const ba = charBigrams(a);
  const bb = charBigrams(b);
  let inter = 0;
  for (const g of ba) {
    if (bb.has(g)) inter += 1;
  }
  return (2 * inter) / Math.max(1, ba.size + bb.size);
}

function daysBetweenIso(d1: string, d2: string): number {
  const t1 = Date.parse(`${d1.slice(0, 10)}T00:00:00Z`);
  const t2 = Date.parse(`${d2.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
  return Math.round(Math.abs(t1 - t2) / 86_400_000);
}

export function classifyDeliverableLeadTime(
  name: string,
  notes?: string | null,
  eventType?: string | null,
): DeliverableLeadProfile {
  const combined = `${name || ""} ${notes || ""}`.trim();
  const type = normalizeCalendarType(eventType || combined);

  // Pure holidays / non-deliverable breaks
  if (
    type === "holiday" ||
    /(?:放假|调休|清明节|劳动节|端午节|中秋节|国庆节|元旦|寒假开始|暑假开始|返校日)/u.test(name) &&
      !/(?:作业|安排|通知|计划|总结|检查|上交|提交)/u.test(combined)
  ) {
    return {
      is_deliverable: false,
      deliverable_tier: "none",
      lead_time_days: 0,
      deliverable_artifact_hint: null,
      prep_checklist: [],
    };
  }

  // Heavy deliverables: 7–14 days advance preparation
  if (/(?:命题|出卷|期中试卷|期末试卷|模拟卷|公开课|示范课|展示课|优质课|教研课|学期总结|工作总结|工作计划|期末评语|操行评语|综合素质评价|论文|课题|教学设计大赛)/u.test(combined)) {
    const isPaper = /(?:命题|出卷|试卷|模拟卷)/u.test(combined);
    const isOpenClass = /(?:公开课|示范课|展示课|优质课|教研课)/u.test(combined);
    const isSummary = /(?:总结|计划|评语|评价)/u.test(combined);
    return {
      is_deliverable: true,
      deliverable_tier: "heavy",
      lead_time_days: isPaper || isOpenClass ? 10 : 8,
      deliverable_artifact_hint: isPaper
        ? `《${name}》双向细目表与分层样题初稿（含答案核对）`
        : isOpenClass
          ? `《${name}》40分钟教学设计、板书结构与随堂测初稿`
          : isSummary
            ? `《${name}》结合本学期真实班级数据与学情的 80% 初稿`
            : `《${name}》结构化交付初稿与核对清单`,
      prep_checklist: isPaper
        ? ["确定考查知识点与难度比例", "生成样题与分步标准答案", "人工复核题干与答案并定稿排版"]
        : isOpenClass
          ? ["锁定教学目标与导入情境", "准备分层随堂练与互动提问", "试讲微调时间节奏并备好课件"]
          : ["汇总近期班级学情与典型案例", "生成 80% 成品初稿", "逐项核对真实数据后定稿提交"],
    };
  }

  // Medium deliverables: 3–5 days advance preparation
  if (/(?:家长会|主题班会|班会课|教案检查|作业检查|备课检查|听课|成绩分析|质量分析|月考分析|期中分析|期中考试|期末考试|月考|联考|运动会|汇报|述职|德育考核|材料上交|提交材料|上交|截止)/u.test(combined)) {
    const isParentMeeting = /家长会/u.test(combined);
    const isExam = /(?:期中考试|期末考试|月考|联考)/u.test(combined);
    const isCheck = /(?:教案检查|作业检查|备课检查|材料上交|提交材料|上交|截止)/u.test(combined);
    return {
      is_deliverable: true,
      deliverable_tier: "medium",
      lead_time_days: isParentMeeting || isExam ? 5 : 4,
      deliverable_artifact_hint: isParentMeeting
        ? `《${name}》发言稿大纲、班级亮点汇报与家校协同建议初稿`
        : isExam
          ? `《${name}》考前复习提纲、易错题清单与考前提醒`
          : isCheck
            ? `《${name}》自查核对清单与待补材料摘要`
            : `《${name}》提前准备方案与执行初稿`,
      prep_checklist: isParentMeeting
        ? ["梳理班级阶段性亮点与共性提醒", "拟定家长会发言提纲与PPT要点", "提前准备重点关注学生的一对一沟通要点"]
        : isExam
          ? ["整理高频薄弱知识点与错题", "安排考前复习与限时练", "发布考前规范与物品准备提醒"]
          : ["核对提交格式与截止时间要求", "基于已有积累生成 80% 初稿", "老师复核签字/定稿提交"],
    };
  }

  // Light deliverables: 1–2 days advance preparation
  if (
    type === "deadline" ||
    type === "meeting" ||
    /(?:通知|回执|统计|填报|报名|汇总|催交|班会|教研|例会|检查|打卡|核对)/u.test(combined)
  ) {
    return {
      is_deliverable: true,
      deliverable_tier: "light",
      lead_time_days: 2,
      deliverable_artifact_hint: `《${name}》通知文案 / 事项核对清单初稿`,
      prep_checklist: ["确认时间地点与参与对象", "提前备好通知文案或核对表", "截止前完成确认与归档"],
    };
  }

  return {
    is_deliverable: false,
    deliverable_tier: "none",
    lead_time_days: 0,
    deliverable_artifact_hint: null,
    prep_checklist: [],
  };
}

/**
 * 3-Layer Cross-Time Deduplication & Diff-Merge Engine:
 * Layer 1: Exact normalized (date + title) match -> skip_duplicate OR update_existing (enriched)
 * Layer 2: Same/similar event across different import times with changed date (within +/-45d) -> update_existing (rescheduled)
 * Layer 3: Truly new event -> create_new
 */
export function diffMergeCalendarEvents(
  incomingRaw: ParsedCalendarCandidate[],
  existingRecords: ExistingCalendarRecord[],
): CalendarDiffSummary {
  const existingPool = existingRecords
    .map((r) => {
      const p = (r.payload || {}) as Record<string, unknown>;
      const name = String(p.name || p.title || "").trim();
      const date = String(p.date || "").slice(0, 10);
      return {
        input_id: r.input_id,
        name,
        date,
        end_date: typeof p.end_date === "string" ? p.end_date.slice(0, 10) : null,
        notes: typeof p.notes === "string" ? p.notes.trim() : "",
        location: typeof p.location === "string" ? p.location.trim() : "",
        payload: p,
        normTitle: normalizeEventTitleForDedupe(name),
        dedupeKey: computeCalendarDedupeKey(date, name),
      };
    })
    .filter((x) => x.name && /^\d{4}-\d{2}-\d{2}$/u.test(x.date));

  // Also deduplicate inside the incoming batch itself (same file/text mentioning same event twice)
  const seenBatchKeys = new Set<string>();
  const matchedExistingIds = new Set<string>();
  const items: CalendarDiffItem[] = [];

  for (let idx = 0; idx < incomingRaw.length; idx += 1) {
    const raw = incomingRaw[idx];
    const cleanDate = String(raw.date || "").slice(0, 10);
    const cleanName = String(raw.name || "").trim();
    if (!cleanName || !/^\d{4}-\d{2}-\d{2}$/u.test(cleanDate)) continue;

    const lead = raw.is_deliverable
      ? {
          is_deliverable: true,
          deliverable_tier: raw.deliverable_tier !== "none" ? raw.deliverable_tier : classifyDeliverableLeadTime(cleanName, raw.notes, raw.type).deliverable_tier,
          lead_time_days: raw.lead_time_days > 0 ? raw.lead_time_days : classifyDeliverableLeadTime(cleanName, raw.notes, raw.type).lead_time_days,
          deliverable_artifact_hint: raw.deliverable_artifact_hint || classifyDeliverableLeadTime(cleanName, raw.notes, raw.type).deliverable_artifact_hint,
          prep_checklist: raw.prep_checklist.length > 0 ? raw.prep_checklist : classifyDeliverableLeadTime(cleanName, raw.notes, raw.type).prep_checklist,
        }
      : classifyDeliverableLeadTime(cleanName, raw.notes, raw.type);

    const candidate: ParsedCalendarCandidate = {
      ...raw,
      name: cleanName.slice(0, 160),
      date: cleanDate,
      end_date: raw.end_date && /^\d{4}-\d{2}-\d{2}$/u.test(raw.end_date.slice(0, 10)) ? raw.end_date.slice(0, 10) : null,
      type: normalizeCalendarType(raw.type || cleanName),
      location: raw.location?.trim() || null,
      notes: raw.notes?.trim() || null,
      source_tag: raw.source_tag?.trim() || "行事历导入",
      is_deliverable: lead.is_deliverable,
      deliverable_tier: lead.deliverable_tier,
      lead_time_days: lead.lead_time_days,
      deliverable_artifact_hint: lead.deliverable_artifact_hint,
      prep_checklist: lead.prep_checklist,
    };

    const dedupeKey = computeCalendarDedupeKey(candidate.date, candidate.name);
    const tempId = `imp-${idx + 1}-${dedupeKey.slice(0, 24)}`;

    if (seenBatchKeys.has(dedupeKey)) {
      items.push({
        temp_id: tempId,
        action: "skip_duplicate",
        change_kind: "duplicate",
        selected: false,
        candidate,
        dedupe_key: dedupeKey,
        matched_input_id: null,
        matched_existing_name: candidate.name,
        previous_date: null,
        similarity: 1,
        reason: "本次导入内容中重复出现，已自动去重",
        merged_payload: {},
      });
      continue;
    }
    seenBatchKeys.add(dedupeKey);

    // Search existing pool for Layer 1 (same date / exact fingerprint) and Layer 2 (rescheduled / semantic)
    let bestSameDate: { rec: (typeof existingPool)[number]; sim: number } | null = null;
    let bestReschedule: { rec: (typeof existingPool)[number]; sim: number; dayDiff: number } | null = null;

    for (const ex of existingPool) {
      const sim = ex.dedupeKey === dedupeKey ? 1 : titleSimilarity(candidate.name, ex.name);
      const dayDiff = daysBetweenIso(candidate.date, ex.date);

      if (dayDiff <= 1 && sim >= 0.72) {
        if (!bestSameDate || sim > bestSameDate.sim) {
          bestSameDate = { rec: ex, sim };
        }
      } else if (dayDiff > 1 && dayDiff <= 45 && sim >= 0.66 && !matchedExistingIds.has(ex.input_id)) {
        // Guard against collapsing numbered weekly recurring items like "第3周例会" vs "第4周例会"
        const rawWeekA = candidate.name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*[周次月]/u)?.[1];
        const rawWeekB = ex.name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*[周次月]/u)?.[1];
        if (rawWeekA && rawWeekB && rawWeekA !== rawWeekB) continue;

        if (!bestReschedule || sim > bestReschedule.sim || (sim === bestReschedule.sim && dayDiff < bestReschedule.dayDiff)) {
          bestReschedule = { rec: ex, sim, dayDiff };
        }
      }
    }

    if (bestSameDate) {
      const ex = bestSameDate.rec;
      matchedExistingIds.add(ex.input_id);
      const oldNotes = ex.notes;
      const newNotes = candidate.notes || "";
      const notesEnriched = Boolean(newNotes && !oldNotes.includes(newNotes) && newNotes.length > oldNotes.length + 4);
      const locationEnriched = Boolean(candidate.location && candidate.location !== ex.location);
      const endDateChanged = Boolean(candidate.end_date && candidate.end_date !== ex.end_date);
      const deliverableUpgraded = candidate.is_deliverable && !ex.payload.is_deliverable;
      const dateShiftedOneDay = candidate.date !== ex.date;

      const prevSources = Array.isArray(ex.payload.source_history)
        ? (ex.payload.source_history as string[])
        : ex.payload.source_tag
          ? [String(ex.payload.source_tag)]
          : [];
      const sourceHistory = Array.from(new Set([...prevSources, candidate.source_tag]));

      const mergedNotes = notesEnriched
        ? oldNotes
          ? `${oldNotes}\n[${candidate.source_tag}] ${newNotes}`
          : newNotes
        : oldNotes || newNotes || null;

      const mergedPayload: Record<string, unknown> = {
        ...ex.payload,
        id: ex.input_id,
        name: candidate.name.length >= ex.name.length ? candidate.name : ex.name,
        date: candidate.date,
        end_date: candidate.end_date || ex.end_date,
        type: candidate.type || ex.payload.type || "custom",
        location: candidate.location || ex.location || null,
        notes: mergedNotes,
        dedupe_key: computeCalendarDedupeKey(candidate.date, candidate.name),
        source_tag: candidate.source_tag,
        source_history: sourceHistory,
        ...(dateShiftedOneDay ? { previous_date: ex.date } : {}),
        is_deliverable: candidate.is_deliverable || Boolean(ex.payload.is_deliverable),
        deliverable_tier: candidate.is_deliverable ? candidate.deliverable_tier : (ex.payload.deliverable_tier || "none"),
        lead_time_days: candidate.is_deliverable
          ? candidate.lead_time_days
          : Number(ex.payload.lead_time_days || 0),
        deliverable_artifact_hint: candidate.deliverable_artifact_hint || ex.payload.deliverable_artifact_hint || null,
        prep_checklist: candidate.prep_checklist.length > 0
          ? candidate.prep_checklist
          : (Array.isArray(ex.payload.prep_checklist) ? ex.payload.prep_checklist : []),
      };

      if (notesEnriched || locationEnriched || endDateChanged || deliverableUpgraded || dateShiftedOneDay) {
        const reasons: string[] = [];
        if (dateShiftedOneDay) reasons.push(`日期微调 ${ex.date} → ${candidate.date}`);
        if (locationEnriched) reasons.push(`补充地点「${candidate.location}」`);
        if (notesEnriched) reasons.push("补充新说明细节");
        if (deliverableUpgraded) reasons.push(`识别为提前 ${candidate.lead_time_days} 天交付事项`);
        if (endDateChanged) reasons.push(`更新结束日期 ${candidate.end_date}`);
        items.push({
          temp_id: tempId,
          action: "update_existing",
          change_kind: dateShiftedOneDay ? "rescheduled" : "enriched",
          selected: true,
          candidate,
          dedupe_key: dedupeKey,
          matched_input_id: ex.input_id,
          matched_existing_name: ex.name,
          previous_date: dateShiftedOneDay ? ex.date : null,
          similarity: Number(bestSameDate.sim.toFixed(2)),
          reason: reasons.join(" · "),
          merged_payload: mergedPayload,
        });
      } else {
        items.push({
          temp_id: tempId,
          action: "skip_duplicate",
          change_kind: "duplicate",
          selected: false,
          candidate,
          dedupe_key: dedupeKey,
          matched_input_id: ex.input_id,
          matched_existing_name: ex.name,
          previous_date: null,
          similarity: Number(bestSameDate.sim.toFixed(2)),
          reason: `已有相同日程「${ex.name}」（${ex.date}），自动跳过防重复`,
          merged_payload: mergedPayload,
        });
      }
      continue;
    }

    if (bestReschedule) {
      const ex = bestReschedule.rec;
      matchedExistingIds.add(ex.input_id);
      const prevSources = Array.isArray(ex.payload.source_history)
        ? (ex.payload.source_history as string[])
        : ex.payload.source_tag
          ? [String(ex.payload.source_tag)]
          : [];
      const sourceHistory = Array.from(new Set([...prevSources, candidate.source_tag]));
      const mergedNotes = [
        ex.notes,
        candidate.notes && (!ex.notes || !ex.notes.includes(candidate.notes)) ? `[${candidate.source_tag}] ${candidate.notes}` : "",
        `[改期记录] 原定 ${ex.date} → 调整为 ${candidate.date}`,
      ]
        .filter(Boolean)
        .join("\n");

      const mergedPayload: Record<string, unknown> = {
        ...ex.payload,
        id: ex.input_id,
        name: candidate.name,
        date: candidate.date,
        end_date: candidate.end_date || ex.end_date,
        type: candidate.type,
        location: candidate.location || ex.location || null,
        notes: mergedNotes,
        previous_date: ex.date,
        dedupe_key: dedupeKey,
        source_tag: candidate.source_tag,
        source_history: sourceHistory,
        is_deliverable: candidate.is_deliverable || Boolean(ex.payload.is_deliverable),
        deliverable_tier: candidate.is_deliverable ? candidate.deliverable_tier : (ex.payload.deliverable_tier || "none"),
        lead_time_days: candidate.is_deliverable ? candidate.lead_time_days : Number(ex.payload.lead_time_days || 0),
        deliverable_artifact_hint: candidate.deliverable_artifact_hint || ex.payload.deliverable_artifact_hint || null,
        prep_checklist: candidate.prep_checklist.length > 0
          ? candidate.prep_checklist
          : (Array.isArray(ex.payload.prep_checklist) ? ex.payload.prep_checklist : []),
      };

      items.push({
        temp_id: tempId,
        action: "update_existing",
        change_kind: "rescheduled",
        selected: true,
        candidate,
        dedupe_key: dedupeKey,
        matched_input_id: ex.input_id,
        matched_existing_name: ex.name,
        previous_date: ex.date,
        similarity: Number(bestReschedule.sim.toFixed(2)),
        reason: `识别为同一事项改期：${ex.date} → ${candidate.date}（将更新原日程而非重复新建）`,
        merged_payload: mergedPayload,
      });
      continue;
    }

    // Layer 3: Truly new event
    const newPayload: Record<string, unknown> = {
      name: candidate.name,
      date: candidate.date,
      end_date: candidate.end_date,
      week_number: candidate.week_number,
      type: candidate.type,
      location: candidate.location,
      notes: candidate.notes,
      dedupe_key: dedupeKey,
      source_tag: candidate.source_tag,
      source_history: [candidate.source_tag],
      relevance: candidate.relevance,
      relevance_reason: candidate.relevance_reason,
      is_deliverable: candidate.is_deliverable,
      deliverable_tier: candidate.deliverable_tier,
      lead_time_days: candidate.lead_time_days,
      deliverable_artifact_hint: candidate.deliverable_artifact_hint,
      prep_checklist: candidate.prep_checklist,
    };

    items.push({
      temp_id: tempId,
      action: "create_new",
      change_kind: "new",
      selected: candidate.relevance !== "low",
      candidate,
      dedupe_key: dedupeKey,
      matched_input_id: null,
      matched_existing_name: null,
      previous_date: null,
      similarity: 0,
      reason: candidate.is_deliverable
        ? `新日程 · 建议提前 ${candidate.lead_time_days} 天启动交付`
        : candidate.relevance === "low"
          ? candidate.relevance_reason || "可能与当前任教角色无关（默认不勾选，可手动勾选）"
          : "新校历节点",
      merged_payload: newPayload,
    });
  }

  return {
    total: items.length,
    create_count: items.filter((i) => i.action === "create_new").length,
    update_count: items.filter((i) => i.action === "update_existing").length,
    skip_count: items.filter((i) => i.action === "skip_duplicate").length,
    deliverable_count: items.filter((i) => i.action !== "skip_duplicate" && i.candidate.is_deliverable).length,
    items,
  };
}

/**
 * Deterministic ICS (iCalendar) parser for .ics exports from school systems / Apple / DingTalk / Feishu calendars.
 */
export function parseIcsCalendarText(icsText: string, sourceTag: string): ParsedCalendarCandidate[] {
  const unfolded = icsText.replace(/\r\n[ \t]/g, "").replace(/\r/g, "\n");
  const blocks = unfolded.split("BEGIN:VEVENT").slice(1);
  const out: ParsedCalendarCandidate[] = [];
  for (const block of blocks) {
    const endIdx = block.indexOf("END:VEVENT");
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const pick = (key: string) => {
      const m = body.match(new RegExp(`^${key}(?:;[^:]*)?:(.+)$`, "mi"));
      return m ? m[1].replace(/\\n/g, " ").replace(/\\,/g, ",").trim() : "";
    };
    const summary = pick("SUMMARY");
    const dtStart = pick("DTSTART");
    const dtEnd = pick("DTEND");
    const location = pick("LOCATION") || null;
    const desc = pick("DESCRIPTION") || null;
    const dm = dtStart.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!summary || !dm) continue;
    const date = `${dm[1]}-${dm[2]}-${dm[3]}`;
    const em = dtEnd.match(/^(\d{4})(\d{2})(\d{2})/);
    const endDate = em ? `${em[1]}-${em[2]}-${em[3]}` : null;
    const type = normalizeCalendarType(`${summary} ${desc || ""}`);
    const lead = classifyDeliverableLeadTime(summary, desc, type);
    out.push({
      name: summary.slice(0, 160),
      date,
      end_date: endDate && endDate !== date ? endDate : null,
      week_number: null,
      type,
      location,
      notes: desc ? desc.slice(0, 400) : null,
      relevance: "normal",
      relevance_reason: null,
      ...lead,
      source_tag: sourceTag,
    });
  }
  return out;
}

/**
 * Lightweight zero-dep ZIP XML text extractor for .docx and .xlsx files uploaded as base64.
 * Extracts UTF-8 XML entries stored (method 0) or deflated (method 8 via DecompressionStream).
 */
export async function extractTextFromOfficeBase64(
  base64Data: string,
  fileName: string,
): Promise<string> {
  const lower = fileName.toLowerCase();
  const rawBin = Uint8Array.from(atob(base64Data.replace(/^data:[^;]+;base64,/, "")), (c) => c.charCodeAt(0));

  if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".ics") || lower.endsWith(".json")) {
    return new TextDecoder("utf-8", { fatal: false }).decode(rawBin).slice(0, 32_000);
  }

  if (lower.endsWith(".docx") || lower.endsWith(".xlsx")) {
    try {
      const view = new DataView(rawBin.buffer, rawBin.byteOffset, rawBin.byteLength);
      const texts: string[] = [];
      let offset = 0;
      while (offset + 30 < rawBin.length) {
        if (view.getUint32(offset, true) !== 0x04034b50) break;
        const method = view.getUint16(offset + 8, true);
        const compSize = view.getUint32(offset + 18, true);
        const nameLen = view.getUint16(offset + 26, true);
        const extraLen = view.getUint16(offset + 28, true);
        const nameStart = offset + 30;
        const entryName = new TextDecoder().decode(rawBin.subarray(nameStart, nameStart + nameLen));
        const dataStart = nameStart + nameLen + extraLen;
        const dataEnd = dataStart + compSize;
        if (compSize === 0 || dataEnd > rawBin.length) {
          // Handle data descriptor case by scanning for next local file header
          let nextSig = dataStart;
          while (nextSig + 4 < rawBin.length && view.getUint32(nextSig, true) !== 0x04034b50) {
            nextSig += 1;
          }
          offset = nextSig;
          continue;
        }
        const wantEntry =
          entryName === "word/document.xml" ||
          entryName === "xl/sharedStrings.xml" ||
          /^xl\/worksheets\/sheet[1-3]\.xml$/i.test(entryName);

        if (wantEntry) {
          let xmlBytes: Uint8Array | null = null;
          const slice = rawBin.subarray(dataStart, dataEnd);
          if (method === 0) {
            xmlBytes = slice;
          } else if (method === 8 && typeof DecompressionStream !== "undefined") {
            try {
              const ds = new DecompressionStream("deflate-raw");
              const writer = ds.writable.getWriter();
              writer.write(slice);
              writer.close();
              const chunks: Uint8Array[] = [];
              const reader = ds.readable.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) chunks.push(value);
              }
              const totalLen = chunks.reduce((s, c) => s + c.length, 0);
              xmlBytes = new Uint8Array(totalLen);
              let pos = 0;
              for (const c of chunks) {
                xmlBytes.set(c, pos);
                pos += c.length;
              }
            } catch {
              xmlBytes = null;
            }
          }
          if (xmlBytes) {
            const xml = new TextDecoder("utf-8", { fatal: false }).decode(xmlBytes);
            const stripped = xml
              .replace(/<\/(?:w:p|w:tr|row|si|t)>/gi, "\n")
              .replace(/<[^>]+>/g, " ")
              .replace(/&amp;/g, "&")
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/[ \t]+/g, " ")
              .replace(/\n{2,}/g, "\n")
              .trim();
            if (stripped) texts.push(`[${entryName}]\n${stripped}`);
          }
        }
        offset = dataEnd;
      }
      if (texts.length > 0) return texts.join("\n\n").slice(0, 32_000);
    } catch {
      // Fallback below
    }
  }

  // PDF basic text stream extraction (best-effort for digital PDFs)
  if (lower.endsWith(".pdf")) {
    const rawStr = new TextDecoder("latin1").decode(rawBin);
    const pieces = [...rawStr.matchAll(/\(([^()\\]{2,200})\)\s*Tj/g)].map((m) => m[1]);
    if (pieces.length > 0) return pieces.join(" ").slice(0, 24_000);
  }

  return "";
}

/**
 * AI Deep Interpretation of School Calendar (supports text, Office files, AND photos/screenshots via Qwen Vision).
 */
export async function extractCalendarEventsWithAi(params: {
  rawText?: string | null;
  imageDataUrl?: string | null;
  semesterStartDate?: string | null;
  sourceTag: string;
  teacherRoleHint: string;
  todayIso: string;
  llmConfig: { baseUrl: string; apiKey: string; modelId: string; fallbackModelId?: string | null };
  qwenVisionConfig?: { baseUrl: string; apiKey: string; modelId: string } | null;
}): Promise<{
  events: ParsedCalendarCandidate[];
  detected_semester_start: string | null;
  ai_summary: string;
  model_used: string;
}> {
  const { rawText, imageDataUrl, semesterStartDate, sourceTag, teacherRoleHint, todayIso, llmConfig, qwenVisionConfig } = params;

  // Fast-path for valid .ics file text
  if (rawText && rawText.includes("BEGIN:VCALENDAR") && rawText.includes("BEGIN:VEVENT")) {
    const icsEvents = parseIcsCalendarText(rawText, sourceTag);
    if (icsEvents.length > 0) {
      return {
        events: icsEvents,
        detected_semester_start: semesterStartDate || null,
        ai_summary: `已从 ICS 日历精确解析 ${icsEvents.length} 条事项并完成交付周期评估。`,
        model_used: "ics-parser",
      };
    }
  }

  const systemPrompt = [
    "你是 EduPi 教师智能行事历解读与交付排期引擎。",
    "你的任务是从学校行事历文本、微信通知、表格或图片中，精准提取每一条日程事项，并做好三件事：",
    `1. 日期换算：当前北京时间 ${todayIso}。${semesterStartDate ? `已知本学期第1周周一为 ${semesterStartDate}，` : ""}若原文写「第X周 周Y」「下周三」「11月中旬」等，请换算成精确 YYYY-MM-DD（无法确定年份时默认取离 ${todayIso} 最近的合理学年日期）。`,
    `2. 结合教师身份过滤相关性：${teacherRoleHint}。直接相关的标 relevance="high"，全校通用标 "normal"，明显无关年级/岗位（如非毕业班的高三誓师、非班主任的纯行政考核等）标 "low" 并写明 relevance_reason。`,
    "3. 提前交付识别：判断哪些事项是『规定时间必须做好/上交的交付型事项』（is_deliverable=true，例如上交试卷/命题、公开课、家长会、主题班会、学期总结、工作计划、期末评语、教案检查、成绩分析、家长通知回执等），给出 deliverable_tier（heavy 提前7-14天 / medium 提前3-5天 / light 提前1-2天 / none）、lead_time_days（整数）、deliverable_artifact_hint（EduPi 后台可提前起草的 80% 初稿名）和 2-3 条 prep_checklist。",
    "严格只输出合法 JSON，格式如下：",
    `{"detected_semester_start":"YYYY-MM-DD或null","summary":"一句话概括提取结果与重点提前交付提醒","events":[{"name":"事项名称","date":"YYYY-MM-DD","end_date":"YYYY-MM-DD或null","week_number":数字或null,"type":"exam|meeting|activity|deadline|holiday|teaching|custom","location":"地点或null","notes":"关键要求/提交格式/对象或null","relevance":"high|normal|low","relevance_reason":"相关性说明或null","is_deliverable":true/false,"deliverable_tier":"heavy|medium|light|none","lead_time_days":0,"deliverable_artifact_hint":"可提前生成的初稿名或null","prep_checklist":["步骤1","步骤2"]}]}`,
  ].join("\n");

  const useVision = Boolean(imageDataUrl && qwenVisionConfig?.apiKey);
  const endpointsToTry: Array<{ baseUrl: string; apiKey: string; model: string; vision: boolean }> = [];
  if (useVision && qwenVisionConfig) {
    endpointsToTry.push({
      baseUrl: qwenVisionConfig.baseUrl,
      apiKey: qwenVisionConfig.apiKey,
      model: qwenVisionConfig.modelId,
      vision: true,
    });
  } else if (!imageDataUrl && qwenVisionConfig?.apiKey) {
    // Fast structured JSON extraction (~2s) via Qwen3.8-flash before slower reasoning fallback
    endpointsToTry.push({
      baseUrl: qwenVisionConfig.baseUrl,
      apiKey: qwenVisionConfig.apiKey,
      model: "qwen3.8-flash",
      vision: false,
    });
  }
  endpointsToTry.push({
    baseUrl: llmConfig.baseUrl,
    apiKey: llmConfig.apiKey,
    model: llmConfig.modelId,
    vision: Boolean(imageDataUrl),
  });
  if (llmConfig.fallbackModelId && llmConfig.fallbackModelId !== llmConfig.modelId) {
    endpointsToTry.push({
      baseUrl: llmConfig.baseUrl,
      apiKey: llmConfig.apiKey,
      model: llmConfig.fallbackModelId,
      vision: Boolean(imageDataUrl),
    });
  }

  let lastError = "行事历 AI 解析失败";
  for (const target of endpointsToTry) {
    const userContent = target.vision && imageDataUrl
      ? [
          {
            type: "text",
            text: `请完整识图并提取这份学校行事历/通知中的全部日程事项（来源标签：${sourceTag}）。${rawText ? `\n补充文字说明：\n${rawText.slice(0, 6000)}` : ""}`,
          },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ]
      : `请解析以下学校行事历/教务通知文本（来源标签：${sourceTag}），提取全部日程与交付截止事项：\n\n${(rawText || "").slice(0, 18_000)}`;

    try {
      const resp = await fetch(`${target.baseUrl.replace(/\/+$/g, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "EduPi-Calendar-Pipeline/1.0",
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
          temperature: 0.15,
          max_tokens: 4000,
        }),
        signal: AbortSignal.timeout(48_000),
      });
      if (!resp.ok) {
        lastError = `HTTP ${resp.status} (${target.model})`;
        continue;
      }
      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content?.trim() || "";
      const jsonMatch = content.match(/\{[\s\S]*\}/u);
      if (!jsonMatch) {
        lastError = "模型未返回有效 JSON";
        continue;
      }
      const parsed = JSON.parse(jsonMatch[0]) as {
        detected_semester_start?: string | null;
        summary?: string;
        events?: Array<Record<string, unknown>>;
      };
      const rawEvents = Array.isArray(parsed.events) ? parsed.events : [];
      const events: ParsedCalendarCandidate[] = [];
      for (const item of rawEvents.slice(0, 120)) {
        const name = String(item.name || "").trim();
        const date = String(item.date || "").slice(0, 10);
        if (!name || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) continue;
        const type = normalizeCalendarType(item.type || name);
        const notes = typeof item.notes === "string" && item.notes.trim() ? item.notes.trim().slice(0, 500) : null;
        const fallbackLead = classifyDeliverableLeadTime(name, notes, type);
        const isDeliv = typeof item.is_deliverable === "boolean" ? item.is_deliverable : fallbackLead.is_deliverable;
        const tierRaw = String(item.deliverable_tier || "");
        const tier: DeliverableTier =
          tierRaw === "heavy" || tierRaw === "medium" || tierRaw === "light" || tierRaw === "none"
            ? tierRaw
            : fallbackLead.deliverable_tier;
        const leadDays =
          typeof item.lead_time_days === "number" && Number.isFinite(item.lead_time_days) && item.lead_time_days >= 0
            ? Math.min(21, Math.round(item.lead_time_days))
            : fallbackLead.lead_time_days;
        const checklist = Array.isArray(item.prep_checklist)
          ? item.prep_checklist.map((x) => String(x).trim()).filter(Boolean).slice(0, 5)
          : fallbackLead.prep_checklist;
        const relRaw = String(item.relevance || "normal");
        const relevance: "high" | "normal" | "low" =
          relRaw === "high" || relRaw === "low" ? relRaw : "normal";

        events.push({
          name: name.slice(0, 160),
          date,
          end_date: typeof item.end_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(item.end_date.slice(0, 10))
            ? item.end_date.slice(0, 10)
            : null,
          week_number: typeof item.week_number === "number" && Number.isFinite(item.week_number)
            ? Math.round(item.week_number)
            : null,
          type,
          location: typeof item.location === "string" && item.location.trim() ? item.location.trim().slice(0, 120) : null,
          notes,
          relevance,
          relevance_reason: typeof item.relevance_reason === "string" && item.relevance_reason.trim()
            ? item.relevance_reason.trim().slice(0, 120)
            : null,
          is_deliverable: isDeliv,
          deliverable_tier: isDeliv ? (tier === "none" ? "light" : tier) : "none",
          lead_time_days: isDeliv ? Math.max(1, leadDays || fallbackLead.lead_time_days || 2) : 0,
          deliverable_artifact_hint: isDeliv
            ? (typeof item.deliverable_artifact_hint === "string" && item.deliverable_artifact_hint.trim()
                ? item.deliverable_artifact_hint.trim().slice(0, 140)
                : fallbackLead.deliverable_artifact_hint)
            : null,
          prep_checklist: isDeliv ? checklist : [],
          source_tag: sourceTag,
        });
      }

      return {
        events,
        detected_semester_start:
          typeof parsed.detected_semester_start === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(parsed.detected_semester_start)
            ? parsed.detected_semester_start
            : semesterStartDate || null,
        ai_summary:
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 260)
            : `已提取 ${events.length} 条校历安排，其中 ${events.filter((e) => e.is_deliverable).length} 条支持提前交付准备。`,
        model_used: target.model,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastError);
}
