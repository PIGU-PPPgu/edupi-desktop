import { briefPreview } from "./edupi-brief-preview";
import type { EducationContract, TeacherTask } from "./edupi-education-contract";
import { shanghaiDate } from "./edupi-foreground";
import type { TeacherContextSnapshot } from "./edupi-onboarding-types";
import { taskArtifactFile, taskContentReady, taskDisplayTitle, taskKey } from "./edupi-workbench";

export type ReadyDeliverableItem = {
  id: string;
  kind: "brief" | "prepared";
  badge: string;
  title: string;
  subtitle: string;
  filePath: string | null;
  task: TeacherTask | null;
  refinePrompt: string;
};

export type HomeQuickCommand = {
  id: string;
  label: string;
  prompt: string;
};

const READY_WORK_CASE_STATES = new Set(["draft_ready", "accepted", "modified", "completed"]);

function joinWorkspacePath(workspace: string, relativePath: string): string {
  if (!relativePath) return "";
  if (relativePath.startsWith("/")) return relativePath;
  const separator = workspace.includes("\\") ? "\\" : "/";
  return `${workspace.replace(/[\\/]$/, "")}${separator}${relativePath.replace(/^\.\//, "").replace(/[\\/]/g, separator)}`;
}

function normalizedPathKey(filePath: string): string {
  return filePath.replaceAll("\\", "/").toLocaleLowerCase();
}

function plainSummaryText(value: string): string {
  return value
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function collectReadyDeliverables(
  data: EducationContract,
  today: string,
  limit = 4,
): ReadyDeliverableItem[] {
  const results: ReadyDeliverableItem[] = [];
  const seenPaths = new Set<string>();
  const seenTaskIds = new Set<string>();
  const workspace = data.workspace || "";
  const canOpenLocalFiles = Boolean(workspace && !workspace.startsWith("cloud:"));
  const taskById = new Map((data.tasks ?? []).filter((task) => task.id).map((task) => [task.id!, task]));
  const artifactById = new Map((data.generatedArtifacts ?? []).map((artifact) => [artifact.artifact_id, artifact]));

  // 1. Fresh today's daily brief
  const dailyBriefs = (data.continuity?.documents ?? [])
    .filter((doc) => doc.kind === "daily")
    .sort((left, right) => String(right.date || "").localeCompare(String(left.date || "")));
  const latestBrief = dailyBriefs[0];
  if (latestBrief && latestBrief.date && shanghaiDate(latestBrief.date) === today && latestBrief.path) {
    const filePath = canOpenLocalFiles ? joinWorkspacePath(workspace, latestBrief.path) : null;
    if (filePath) seenPaths.add(normalizedPathKey(filePath));
    results.push({
      id: `brief:${latestBrief.id}`,
      kind: "brief",
      badge: "今日简报",
      title: latestBrief.title || "今日教学简报",
      subtitle: plainSummaryText(briefPreview(latestBrief.excerpt)) || "已汇总今日课程、待办与节点",
      filePath,
      task: null,
      refinePrompt: "基于今日简报，帮我提炼今天最优先的 3 项教学安排",
    });
  }

  // 2. Ready prepared work cases with actual generated artifacts
  for (const workCase of data.workCases ?? []) {
    if (!READY_WORK_CASE_STATES.has(workCase.currentState)) continue;
    const task = workCase.taskId ? taskById.get(workCase.taskId) ?? null : null;
    const embeddedArtifact = (workCase.artifacts ?? []).find((entry) => Boolean(entry?.relativePath)) ?? null;
    const generatedArtifact = !embeddedArtifact
      ? (workCase.artifactIds ?? [])
        .map((artifactId) => artifactById.get(artifactId))
        .find((entry): entry is NonNullable<typeof entry> => Boolean(entry?.relative_path))
      : null;
    const relativePath = embeddedArtifact?.relativePath || generatedArtifact?.relative_path || null;
    if (!relativePath && !task) continue;
    const filePath = relativePath && canOpenLocalFiles ? joinWorkspacePath(workspace, relativePath) : null;
    if (filePath) {
      const pathKey = normalizedPathKey(filePath);
      if (seenPaths.has(pathKey)) continue;
      seenPaths.add(pathKey);
    }
    if (task?.id) seenTaskIds.add(task.id);
    const title = embeddedArtifact?.title || generatedArtifact?.title || (task ? taskDisplayTitle(task) : workCase.title);
    const subtitle = task?.dueDate
      ? `${task.dueDate.slice(5).replace("-", "/")} 课前已备好`
      : workCase.currentState === "draft_ready"
        ? "初稿已生成，可直接查看或微调"
        : "已准备完成，可直接使用";
    results.push({
      id: `workcase:${workCase.id}`,
      kind: "prepared",
      badge: "已替你备好",
      title,
      subtitle,
      filePath,
      task,
      refinePrompt: `请帮我查看并微调「${title}」，先给出最值得优化的 2 处建议`,
    });
  }

  // 3. Tasks with ready artifact files not already covered by work cases
  for (const task of data.tasks ?? []) {
    if (task.boardStage === "done" || task.status === "rejected") continue;
    if (task.id && seenTaskIds.has(task.id)) continue;
    if (!taskContentReady(task)) continue;
    const resolved = canOpenLocalFiles ? taskArtifactFile(task, workspace) : null;
    if (!resolved) continue;
    const pathKey = normalizedPathKey(resolved.path);
    if (seenPaths.has(pathKey)) continue;
    seenPaths.add(pathKey);
    const title = taskDisplayTitle(task);
    results.push({
      id: `task-ready:${taskKey(task)}`,
      kind: "prepared",
      badge: "已替你备好",
      title,
      subtitle: task.dueDate ? `${task.dueDate.slice(5).replace("-", "/")} · 产物已就绪` : "产物已就绪，可直接打开",
      filePath: resolved.path,
      task,
      refinePrompt: `请帮我审阅并优化「${title}」的已备产物`,
    });
  }

  return results.slice(0, Math.max(1, limit));
}

export function buildHomeQuickCommands(
  data: EducationContract,
  context: TeacherContextSnapshot | null,
  readyCount: number,
): HomeQuickCommand[] {
  const commands: HomeQuickCommand[] = [];
  const firstSlotSubject = typeof data.timetable?.[0]?.subject === "string" ? data.timetable[0].subject.trim() : "";
  const subject = context?.subject?.trim() || firstSlotSubject || "";
  const pendingReviewCount = (data.workCandidates ?? []).filter((item) => item.status === "pending_review").length;

  if (subject) {
    commands.push({
      id: "prep-next-class",
      label: `备下一节${subject}课`,
      prompt: `帮我准备下一节${subject}课的教案和重难点提示，生成文档后直接打开预览`,
    });
  } else {
    commands.push({
      id: "prep-next-class",
      label: "备下一节课",
      prompt: "帮我根据近期课表和材料准备下一节课，生成教案后直接打开预览",
    });
  }

  if (pendingReviewCount > 0) {
    commands.push({
      id: "triage-pending",
      label: `梳理 ${pendingReviewCount} 项待确认`,
      prompt: "把当前待我确认的事项按紧迫程度排个序，告诉我先拍板哪几条",
    });
  } else if (readyCount > 0) {
    commands.push({
      id: "review-ready",
      label: "汇总已备好成果",
      prompt: "汇总你已经替我准备好的内容，指出今天上课前只需确认的关键点",
    });
  } else {
    commands.push({
      id: "today-plan",
      label: "规划今日教学重点",
      prompt: "结合我的日程与任务，帮我梳理今天最重要的 3 项教学安排",
    });
  }

  if ((data.students ?? []).length > 0) {
    commands.push({
      id: "student-focus",
      label: "重点关注学生",
      prompt: "结合已有记录，列出近期最需要重点关注或跟进的学生与建议动作",
    });
  } else {
    commands.push({
      id: "open-calendar",
      label: "看看近期日程",
      prompt: "帮我打开日程视图，并提醒接下来一周需要注意的学校节点",
    });
  }

  return commands.slice(0, 3);
}
