import type { CalendarFact, EducationContract } from "./edupi-education-contract";
import { studentRecordKey } from "./edupi-student-roster-model";
import { taskArtifacts, taskDisplayTitle, taskKey, type WorkbenchView } from "./edupi-workbench";

export type EduPiQuickEntryKind = "chat" | "task" | "artifact" | "calendar" | "student" | "document" | "view" | "agent";

export type EduPiQuickEntryItem = {
  id: string;
  kind: EduPiQuickEntryKind;
  title: string;
  subtitle: string;
  targetKey: string;
  keywords?: string;
};

type QuickViewEntry = {
  targetKey: WorkbenchView | "proactive" | "reminders" | "settings" | "context";
  title: string;
  subtitle: string;
  keywords: string;
};

const QUICK_VIEWS: QuickViewEntry[] = [
  { targetKey: "teaching", title: "课前准备与教学", subtitle: "查看下节课准备与教学重点", keywords: "教学 备课 教案 课件 下节课 teaching" },
  { targetKey: "homeroom", title: "班级与学生档案", subtitle: "查看班级名单与学生画像", keywords: "班级 班主任 学生 档案 homeroom students" },
  { targetKey: "calendar", title: "课程表与校历日程", subtitle: "查看每周课表与学校节点", keywords: "日程 课表 校历 日历 calendar timetable" },
  { targetKey: "workspace", title: "任务工作区", subtitle: "管理全部教学任务看板", keywords: "工作区 任务板 看板 workspace tasks" },
  { targetKey: "materials", title: "教学材料", subtitle: "上传并整理作业、课件与通知", keywords: "材料 作业 错题 课件 上传 materials" },
  { targetKey: "review", title: "待我确认", subtitle: "统一审核待确认事项与记录", keywords: "确认 审核 待办 review" },
  { targetKey: "proactive", title: "主动协作动态", subtitle: "查看后台自动备课与提醒动态", keywords: "主动 协作 自动 后台 proactive" },
  { targetKey: "reminders", title: "提醒中心", subtitle: "处理全部待处理与稍后提醒", keywords: "提醒 通知 铃铛 reminders" },
  { targetKey: "context", title: "教学上下文", subtitle: "更新称呼、学科与年级背景", keywords: "上下文 学科 年级 身份 context" },
  { targetKey: "settings", title: "应用设置", subtitle: "模型、云同步与桌面连接设置", keywords: "设置 模型 账号 同步 手机 settings" },
];

export function calendarQuickEntryKey(event: CalendarFact, index: number): string {
  return event.id || `${event.date || "undated"}:${event.name}:${index}`;
}

export function calendarQuickEntryStatusLabel(event: CalendarFact): "已确认" | "待确认" {
  if (event.confidence === "inferred" || event.preparationStatus === "hold") return "待确认";
  return event.preparationStatus === "read_only" || event.confidence === "confirmed" || event.confidence === "teacher_confirmed"
    ? "已确认"
    : "待确认";
}

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function matchRank(item: EduPiQuickEntryItem, query: string): number | null {
  if (!query) return 0;
  const title = normalized(item.title);
  const subtitle = normalized(item.subtitle);
  const keywords = item.keywords ? normalized(item.keywords) : "";
  if (title.startsWith(query)) return 0;
  if (title.includes(query)) return 1;
  if (subtitle.startsWith(query)) return 2;
  if (subtitle.includes(query)) return 3;
  if (keywords && keywords.includes(query)) return 4;
  return null;
}

const KIND_PRIORITY: Record<EduPiQuickEntryKind, number> = {
  chat: 0,
  task: 1,
  artifact: 2,
  calendar: 3,
  document: 4,
  student: 5,
  view: 6,
  agent: 7,
};

export function buildEduPiAgentCommandItem(query: string): EduPiQuickEntryItem | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  return {
    id: `agent:${trimmed}`,
    kind: "agent",
    title: `让 EduPi 执行：${trimmed}`,
    subtitle: "直接发给 AI 助手处理并自动带你到结果",
    targetKey: trimmed,
  };
}

export function buildEduPiQuickEntryItems(
  education: EducationContract,
  query = "",
  limit = 12,
): EduPiQuickEntryItem[] {
  const normalizedQuery = normalized(query);
  const items: EduPiQuickEntryItem[] = [{ id: "chat", kind: "chat", title: "AI 协作", subtitle: "打开 Chat", targetKey: "chat" }];
  for (const task of education.tasks ?? []) {
    const key = taskKey(task);
    items.push({ id: `task:${key}`, kind: "task", title: taskDisplayTitle(task), subtitle: task.dueDate || "日期待确认", targetKey: key });
    for (const artifact of taskArtifacts(task)) {
      items.push({ id: `artifact:${artifact.id}`, kind: "artifact", title: artifact.title, subtitle: taskDisplayTitle(task), targetKey: key });
    }
  }
  (education.calendar ?? []).forEach((event, index) => {
    const key = calendarQuickEntryKey(event, index);
    items.push({ id: `calendar:${key}`, kind: "calendar", title: event.name, subtitle: event.date || "日期待确认", targetKey: key });
  });
  for (const document of education.continuity?.documents ?? []) {
    if (!document?.id || !document?.title) continue;
    items.push({
      id: `document:${document.id}`,
      kind: "document",
      title: document.title,
      subtitle: document.date ? `简报 · ${document.date}` : "简报文档",
      targetKey: document.id,
    });
  }
  (education.students ?? []).forEach((student, index) => {
    const name = typeof student?.name === "string" ? student.name.trim() : "";
    if (!name) return;
    const className = typeof student.class_name === "string" ? student.class_name.trim()
      : typeof student.className === "string" ? student.className.trim() : "";
    const key = studentRecordKey(student, index);
    items.push({
      id: `student:${key}`,
      kind: "student",
      title: name,
      subtitle: className ? `${className} · 学生档案` : "学生档案",
      targetKey: key,
    });
  });
  if (normalizedQuery) {
    for (const view of QUICK_VIEWS) {
      items.push({
        id: `view:${view.targetKey}`,
        kind: "view",
        title: view.title,
        subtitle: view.subtitle,
        targetKey: view.targetKey,
        keywords: view.keywords,
      });
    }
  }
  return items.flatMap((item) => {
    const rank = matchRank(item, normalizedQuery);
    return rank === null ? [] : [{ item, rank }];
  }).sort((left, right) => left.rank - right.rank
    || KIND_PRIORITY[left.item.kind] - KIND_PRIORITY[right.item.kind]
    || left.item.title.localeCompare(right.item.title)
    || left.item.id.localeCompare(right.item.id))
    .slice(0, Math.max(1, Math.min(limit, 50)))
    .map(({ item }) => item);
}
