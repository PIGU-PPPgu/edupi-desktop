/**
 * M82-B: Deterministic Action Kits for L5 Morning Desk Alerts & Pending Signals.
 *
 * Enriches static DingTalk / desktop_folder / zhixue / timetable / manual_clip
 * reminders with actionable deadline labels, audience classification (avoiding
 * labeling teacher-only forms as parent notices!), concrete 1-3 item checklists,
 * copy-only drafts (external_send ALWAYS false), and task creation presets.
 *
 * Pure module: zero Deno globals, runs identically in Deno Edge and Node 24 tests.
 */

import {
  addDaysIso,
  extractDeliverablesFromText,
  shanghaiTodayIso,
} from "./ingest-reflex.ts";

export type L5ActionKitKind =
  | "school_notice"
  | "file_submit"
  | "class_prep"
  | "exam_review"
  | "overdue_followup";

export type L5ActionKitAudience = "teacher_self" | "parents_group" | "students";

export interface L5ActionKit {
  kind: L5ActionKitKind;
  audience: L5ActionKitAudience;
  audience_label: string;
  deadline_label: string | null;
  is_overdue: boolean;
  deliverables: string[];
  checklist: string[];
  draft_title: string | null;
  draft_text: string | null;
  task_preset: {
    title: string;
    due_date: string;
    note: string;
  };
  external_send: false;
}

export interface L5SignalKitInput {
  signal_id?: string | null;
  source_kind: string;
  title: string;
  summary?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  action_kind?: string | null;
  raw_context_json?: Record<string, unknown> | null;
  todayIso?: string;
}

const PARENT_AUDIENCE_RE =
  /(?:家长|父母|监护人|安全承诺书|回执|签字|体检|疫苗|接种|报名表|研学|秋游|春游|运动会|征集|收费|缴费|保险|告家长书|家长会|放假通知|接送|健康打卡|家访)/u;

const STUDENT_AUDIENCE_RE =
  /(?:学生|全班|同学|订正|默写|听写|背诵|作业|错题|小测|带齐|学具|校服|红领巾|值日|班会)/u;

const TEACHER_SELF_RE =
  /(?:教案|学案|教学计划|教学进度|质量分析|教研|备课|听课|公开课|考核|职称|继续教育|工作总结|汇总表|自查表|统计表|报送|上交教务处|交年级组|本机新文件)/u;

function diffDays(targetIso: string | null | undefined, todayIso: string): number | null {
  const s = String(targetIso || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(s)) return null;
  const a = Date.parse(`${s}T00:00:00Z`);
  const b = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((a - b) / 86_400_000);
}

function cleanDisplayTitle(raw: string): string {
  return String(raw || "")
    .replace(/^(?:本机新文件|钉钉待办|钉钉通知|教务处通知|年级组通知|学校通知)[：:\s]*/u, "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 60);
}

function formatDeadlineLabel(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
  todayIso: string,
  flagOverdue: boolean,
): { label: string | null; isOverdue: boolean; taskDue: string } {
  const days = diffDays(dueDate, todayIso);
  const tm = dueTime && String(dueTime).trim() ? ` ${String(dueTime).trim()}` : "";
  if (days === null) {
    if (flagOverdue) {
      return { label: "已逾期，建议尽快处理", isOverdue: true, taskDue: todayIso };
    }
    return { label: null, isOverdue: false, taskDue: addDaysIso(todayIso, 2) };
  }
  const mmdd = String(dueDate).slice(5);
  if (days < 0) {
    return {
      label: `已逾期 ${Math.abs(days)} 天（${mmdd}）`,
      isOverdue: true,
      taskDue: todayIso,
    };
  }
  if (days === 0) {
    return { label: `今日${tm || "截止"}`, isOverdue: false, taskDue: todayIso };
  }
  if (days === 1) {
    return { label: `明日${tm || "截止"}（${mmdd}）`, isOverdue: false, taskDue: String(dueDate) };
  }
  if (days <= 7) {
    return { label: `${days} 天后（${mmdd}${tm}）`, isOverdue: false, taskDue: String(dueDate) };
  }
  return { label: `${mmdd}${tm} 前`, isOverdue: false, taskDue: String(dueDate) };
}

function detectAudience(hay: string, sourceKind: string): {
  audience: L5ActionKitAudience;
  label: string;
} {
  if (sourceKind === "desktop_folder" && !PARENT_AUDIENCE_RE.test(hay)) {
    return { audience: "teacher_self", label: "教师自办" };
  }
  if (sourceKind === "zhixue" || sourceKind === "timetable") {
    return { audience: "students", label: "课堂/学生" };
  }
  if (PARENT_AUDIENCE_RE.test(hay)) {
    return { audience: "parents_group", label: "需发家长群" };
  }
  if (STUDENT_AUDIENCE_RE.test(hay) && !TEACHER_SELF_RE.test(hay)) {
    return { audience: "students", label: "需通知学生" };
  }
  return { audience: "teacher_self", label: "教师自办" };
}

export function buildL5SignalActionKit(input: L5SignalKitInput): L5ActionKit {
  const todayIso =
    input.todayIso && /^\d{4}-\d{2}-\d{2}$/u.test(input.todayIso)
      ? input.todayIso
      : shanghaiTodayIso();
  const sourceKind = String(input.source_kind || "dingtalk");
  const rawTitle = String(input.title || "").trim();
  const cleanTitle = cleanDisplayTitle(rawTitle) || "待处理事项";
  const summary = String(input.summary || "").trim();
  const rawCtx = input.raw_context_json && typeof input.raw_context_json === "object"
    ? input.raw_context_json
    : null;
  const flagOverdue = rawCtx?.overdue === true || /已逾期|逾期|超期/u.test(`${rawTitle} ${summary}`);
  const hay = `${rawTitle}\n${summary}`;

  const deliverables = extractDeliverablesFromText(hay);
  const delivText = deliverables.length > 0 ? deliverables.join("、") : cleanTitle;
  const deadline = formatDeadlineLabel(input.due_date, input.due_time, todayIso, flagOverdue);
  const { audience, label: audienceLabel } = detectAudience(hay, sourceKind);

  // Determine kit kind
  let kind: L5ActionKitKind = "file_submit";
  if (sourceKind === "zhixue" || input.action_kind === "exam_review") {
    kind = "exam_review";
  } else if (sourceKind === "timetable" || input.action_kind === "class_prep") {
    kind = "class_prep";
  } else if (deadline.isOverdue) {
    kind = "overdue_followup";
  } else if (audience === "parents_group") {
    kind = "school_notice";
  } else {
    kind = "file_submit";
  }

  // Build crisp 1-3 item checklist
  const checklist: string[] = [];
  if (kind === "exam_review") {
    checklist.push(`查看 ${cleanTitle} 的高频错题与薄弱点`);
    checklist.push("挑 2–3 道典型错题安排课前 5 分钟讲评");
    checklist.push("讲评完成后勾选已处理");
  } else if (kind === "class_prep") {
    checklist.push(`打开并核对《${cleanTitle}》关键页码与例题`);
    checklist.push("确认是否需要打印或转为课堂小练");
  } else if (audience === "parents_group") {
    checklist.push(
      deadline.label
        ? `确认截止时间（${deadline.label}）与上交方式`
        : "确认最终上交时间与收取方式",
    );
    checklist.push(
      deliverables.length > 0
        ? `核对需收齐材料：${deliverables.join("、")}`
        : `核对通知要求：${cleanTitle}`,
    );
    checklist.push("复制下方草稿发至家长群，收齐后勾选已处理");
  } else if (audience === "students") {
    checklist.push(`确认面向学生的布置内容：${cleanTitle}`);
    checklist.push("课堂/班群口头提醒并安排课代表收齐");
  } else {
    if (deadline.isOverdue) {
      checklist.push("确认是否已在线下/钉钉提交；若已交直接点「已处理」");
    }
    checklist.push(
      deliverables.length > 0
        ? `准备好材料：${deliverables.join("、")}`
        : `核对并完成「${cleanTitle}」`,
    );
    checklist.push("提交后可复制下方简短回复附言并勾选已处理");
  }

  // Build copy-only draft tailored strictly to the audience
  let draftTitle: string | null = null;
  let draftText: string | null = null;
  const duePhrase = deadline.isOverdue
    ? "今天尽快"
    : input.due_date
      ? `${String(input.due_date).slice(5)}${input.due_time ? ` ${input.due_time}` : ""} 前`
      : "近期尽快";

  if (audience === "parents_group") {
    draftTitle = deadline.isOverdue ? "家长群催交提醒（仅复制）" : "家长群通知草稿（仅复制）";
    draftText = deadline.isOverdue
      ? `各位家长好，提醒一下「${delivText}」尚未交齐，麻烦还没完成的家长${duePhrase}配合提交，已完成的可忽略，谢谢大家支持。`
      : `各位家长好，接学校通知，麻烦大家在 ${duePhrase}配合完成并上交「${delivText}」。如有疑问随时私信联系，谢谢配合。`;
  } else if (audience === "students" && kind !== "exam_review" && kind !== "class_prep") {
    draftTitle = "班级提醒草稿（仅复制）";
    draftText = `同学们注意，「${delivText}」请在 ${duePhrase}交给课代表/组长汇总，请提前检查姓名与学号。`;
  } else if (kind === "exam_review") {
    draftTitle = "课前讲评/家长沟通提示（仅复制）";
    draftText = `本次「${cleanTitle}」已整理出重点错题，请督促孩子结合错题本把对应题型重新演算一遍，明天课前抽查。`;
  } else if (kind === "file_submit" || kind === "overdue_followup") {
    draftTitle = deadline.isOverdue ? "补交回复附言（仅复制）" : "提交回复附言（仅复制）";
    draftText = deadline.isOverdue
      ? `老师您好，「${delivText}」现已整理补交，请查收，不好意思久等，如有需要补充修改的地方请告知。`
      : `老师您好，「${delivText}」已完成并提交，请查收，如有需要调整的地方请随时告知。`;
  }

  const taskPrefix =
    kind === "exam_review"
      ? "复盘："
      : kind === "class_prep"
        ? "备课核对："
        : audience === "parents_group"
          ? "收齐："
          : "完成：";
  const taskTitle = `${taskPrefix}${cleanTitle}`.slice(0, 96);
  const noteParts = [
    sourceKind === "dingtalk"
      ? "来源：钉钉提醒"
      : sourceKind === "desktop_folder"
        ? "来源：电脑文件夹"
        : sourceKind === "zhixue"
          ? "来源：智学网学情"
          : "来源：首页提醒",
    deadline.label ? `时间：${deadline.label}` : "",
    deliverables.length > 0 ? `材料：${deliverables.join("、")}` : "",
    summary ? summary.slice(0, 140) : "",
  ].filter(Boolean);

  return {
    kind,
    audience,
    audience_label: audienceLabel,
    deadline_label: deadline.label,
    is_overdue: deadline.isOverdue,
    deliverables,
    checklist: checklist.slice(0, 3),
    draft_title: draftTitle,
    draft_text: draftText,
    task_preset: {
      title: taskTitle,
      due_date: deadline.taskDue,
      note: noteParts.join(" · ").slice(0, 360),
    },
    external_send: false,
  };
}
