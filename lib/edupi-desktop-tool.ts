import { resolve } from "node:path";
import { Type, type Static } from "typebox";
import { defineTool, type AgentToolResult, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { desktopControlLabel, validateDesktopCommand, type DesktopControlInput } from "./edupi-desktop-control";

const parameters = Type.Object({
  action: Type.Union([
    Type.Literal("navigate"),
    Type.Literal("open_task"),
    Type.Literal("open_document"),
    Type.Literal("open_file"),
    Type.Literal("open_student"),
    Type.Literal("open_proactive"),
    Type.Literal("open_reminders"),
    Type.Literal("open_context"),
    Type.Literal("open_settings"),
    Type.Literal("set_inspector"),
    Type.Literal("close_panel"),
    Type.Literal("show_window"),
  ]),
  view: Type.Optional(Type.String({ description: "目标视图：dashboard/chat/workspace/teaching/homeroom/calendar/memory/insights/growth/students/materials/review/tasks/artifacts" })),
  task_id: Type.Optional(Type.String({ description: "要打开的教学任务 ID" })),
  stage: Type.Optional(Type.String({ description: "任务阶段：brief/run/evidence/artifact/review" })),
  document_id: Type.Optional(Type.String({ description: "简报或连续性文档 ID（用于 open_document）" })),
  relative_path: Type.Optional(Type.String({ description: "工作区内 .edupi/ 开头的产物相对路径（用于 open_file，例如 .edupi/output/教案.docx）" })),
  student: Type.Optional(Type.String({ description: "学生姓名或档案 ID（用于 open_student）" })),
  open: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

type ToolParameters = Static<typeof parameters>;

type ToolOptions = {
  projectRoot: string;
  requestAction: (action: DesktopControlInput, signal?: AbortSignal) => Promise<boolean>;
};

function textResult(text: string, action: DesktopControlInput): AgentToolResult<{ action: DesktopControlInput }> {
  return { content: [{ type: "text", text }], details: { action } };
}

export function createEduPiAppControlTool(options: ToolOptions) {
  const projectRoot = resolve(options.projectRoot);
  return defineTool<typeof parameters, { action: DesktopControlInput }>({
    name: "edupi_app_control",
    label: "控制 EduPi 应用",
    description: "直接控制当前 EduPi 桌面应用界面：切换工作台视图、打开教学任务/简报/刚生成的 .edupi/ 产物文件预览、定位具体学生档案、打开主动协作或提醒、打开上下文或设置、显示窗口。不能执行任意点击、脚本、代教师审核、静默写入正式事实或对外发送。",
    promptSnippet: "edupi_app_control: 直接帮教师切换 EduPi 页面、打开学生档案、任务、简报或刚生成的产物预览",
    promptGuidelines: [
      "EduPi 是 Agent 驱动的教师工作台：当教师说“看看日程/打开某学生档案/打开今日简报/切到课前准备/看看待确认”时，直接调用 edupi_app_control 替教师跳转，不要只让教师自己去点菜单",
      "刚通过 edupi_make_document、edupi_make_ppt 或备课工具在 .edupi/ 下生成可预览产物后，主动调用 edupi_app_control(action='open_file', relative_path=...) 为教师直接打开预览，减少寻找步骤",
      "此工具不能代替教师做审核、写入正式事实或对外发送",
    ],
    parameters,
    executionMode: "sequential",
    execute: async (_toolCallId: string, params: ToolParameters, signal: AbortSignal | undefined, _onUpdate, ctx: ExtensionContext) => {
      if (resolve(ctx.cwd) !== projectRoot) throw new Error("仅允许 EduPi 工作区中的 Agent 控制 EduPi 应用。");
      let action: DesktopControlInput;
      try {
        action = validateDesktopCommand({
          action: params.action,
          ...(params.view !== undefined ? { view: params.view } : {}),
          ...(params.task_id !== undefined ? { taskId: params.task_id } : {}),
          ...(params.stage !== undefined ? { stage: params.stage } : {}),
          ...(params.document_id !== undefined ? { documentId: params.document_id } : {}),
          ...(params.relative_path !== undefined ? { relativePath: params.relative_path } : {}),
          ...(params.student !== undefined ? { student: params.student } : {}),
          ...(params.open !== undefined ? { open: params.open } : {}),
        });
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error));
      }
      const confirmed = await options.requestAction(action, signal);
      if (!confirmed) throw new Error("EduPi 应用未确认该操作；窗口可能未连接或请求已超时。");
      return textResult(desktopControlLabel(action), action);
    },
  });
}
