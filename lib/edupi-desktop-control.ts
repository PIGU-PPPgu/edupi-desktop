import { workbenchViews, type TaskStage, type WorkbenchView } from "./edupi-workbench";

export type DesktopControlInput =
  | { action: "navigate"; view: WorkbenchView }
  | { action: "open_task"; taskId: string; stage?: TaskStage }
  | { action: "open_document"; documentId: string }
  | { action: "open_file"; relativePath: string }
  | { action: "open_student"; student: string }
  | { action: "open_proactive" }
  | { action: "open_reminders" }
  | { action: "open_context" }
  | { action: "open_settings" }
  | { action: "set_inspector"; open: boolean }
  | { action: "close_panel" }
  | { action: "show_window" };

const VIEWS = new Set<WorkbenchView>(["chat", "dashboard", "workspace", "teaching", "homeroom", "calendar", "memory", "insights", "growth", "students", "materials", "review", "tasks", "artifacts"]);
const STAGES = new Set<TaskStage>(["brief", "run", "evidence", "artifact", "review"]);
const VIEW_LABELS = new Map<WorkbenchView, string>(workbenchViews.map((entry) => [entry.id, entry.label]));

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function exactKeys(value: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error("不支持的 desktop 控制参数");
}

function identifier(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} 不能为空`);
  const result = value.trim();
  if (result.length > 240 || !/^[A-Za-z0-9._:-]+$/.test(result)) throw new Error(`${field} 无效`);
  return result;
}

function safeWorkspaceRelativePath(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("relativePath 不能为空");
  const normalized = value.trim().replace(/^\.\//, "");
  if (
    normalized.length > 400
    || normalized.startsWith("/")
    || normalized.includes("\\")
    || /[\u0000-\u001f\u007f]/.test(normalized)
    || !normalized.startsWith(".edupi/")
  ) {
    throw new Error("relativePath 无效");
  }
  const segments = normalized.split("/");
  if (segments.length < 2 || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("relativePath 无效");
  }
  return normalized;
}

function safeStudentQuery(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("student 不能为空");
  const normalized = value.trim();
  if (
    normalized.length > 120
    || /[\u0000-\u001f\u007f<>\\/]/u.test(normalized)
  ) {
    throw new Error("student 无效");
  }
  return normalized;
}

export function desktopControlLabel(action: DesktopControlInput): string {
  if (action.action === "navigate") {
    const label = VIEW_LABELS.get(action.view) ?? action.view;
    return `已打开「${label}」`;
  }
  if (action.action === "open_task") return `已打开教学任务 ${action.taskId}`;
  if (action.action === "open_document") return "已打开简报文档";
  if (action.action === "open_file") {
    const fileName = action.relativePath.split("/").pop() || action.relativePath;
    return `已打开文件「${fileName}」`;
  }
  if (action.action === "open_student") return `已打开学生档案「${action.student}」`;
  if (action.action === "open_proactive") return "已打开主动协作";
  if (action.action === "open_reminders") return "已打开提醒中心";
  if (action.action === "open_context") return "已打开教学上下文";
  if (action.action === "open_settings") return "已打开应用设置";
  if (action.action === "set_inspector") return action.open ? "已打开任务检查" : "已收起任务检查";
  if (action.action === "show_window") return "已显示 EduPi 窗口";
  return "已关闭当前面板";
}

export function validateDesktopCommand(value: unknown): DesktopControlInput {
  const input = record(value);
  if (input.action === "navigate") {
    exactKeys(input, ["action", "view"]);
    if (typeof input.view !== "string" || !VIEWS.has(input.view as WorkbenchView)) throw new Error("不支持的工作台视图");
    return { action: "navigate", view: input.view as WorkbenchView };
  }
  if (input.action === "open_task") {
    exactKeys(input, ["action", "taskId", "stage"]);
    const taskId = identifier(input.taskId, "taskId");
    if (input.stage !== undefined && (typeof input.stage !== "string" || !STAGES.has(input.stage as TaskStage))) throw new Error("不支持的任务阶段");
    return { action: "open_task", taskId, ...(input.stage ? { stage: input.stage as TaskStage } : {}) };
  }
  if (input.action === "open_document") {
    exactKeys(input, ["action", "documentId"]);
    return { action: "open_document", documentId: identifier(input.documentId, "documentId") };
  }
  if (input.action === "open_file") {
    exactKeys(input, ["action", "relativePath"]);
    return { action: "open_file", relativePath: safeWorkspaceRelativePath(input.relativePath) };
  }
  if (input.action === "open_student") {
    exactKeys(input, ["action", "student"]);
    return { action: "open_student", student: safeStudentQuery(input.student) };
  }
  if (
    input.action === "open_proactive"
    || input.action === "open_reminders"
    || input.action === "open_context"
    || input.action === "open_settings"
    || input.action === "close_panel"
    || input.action === "show_window"
  ) {
    exactKeys(input, ["action"]);
    return { action: input.action };
  }
  if (input.action === "set_inspector") {
    exactKeys(input, ["action", "open"]);
    if (typeof input.open !== "boolean") throw new Error("open 必须是布尔值");
    return { action: "set_inspector", open: input.open };
  }
  throw new Error("不支持的 desktop 控制动作");
}
