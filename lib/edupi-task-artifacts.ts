import type { EducationContract, EducationWorkCase, TeacherTask } from "./edupi-education-contract";
import type { GeneratedArtifact } from "./edupi-generated-artifacts";
import { taskArtifactFile, taskContentReady } from "./edupi-workbench.ts";

export type PreparedTaskArtifact = {
  id: string;
  title: string;
  path: string;
  available: boolean;
  readOnly: boolean;
  revision?: number;
};

function relativeFilePath(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) return null;
  const path = value.trim().replaceAll("\\", "/");
  if (path.startsWith("/") || /^[a-z][a-z\d+.-]*:/i.test(path) || path.endsWith("/")) return null;
  const parts = path.split("/");
  if (parts.includes("..")) return null;
  return parts.filter(part => part && part !== ".").join("/") || null;
}

function fileTitle(title: unknown, path: string): string {
  return typeof title === "string" && title.trim() ? title.trim() : path.split("/").at(-1) || "文件";
}

/** Project file references only; task deliverables and execution state are not files. */
export function taskPreparedArtifacts(
  task: TeacherTask,
  workCase: EducationWorkCase | null | undefined,
  generatedArtifacts: readonly GeneratedArtifact[] | null | undefined,
  workspace: string,
): PreparedTaskArtifact[] {
  const root = workspace.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  if (!root || root.includes("\0")) return [];
  const artifacts: PreparedTaskArtifact[] = [];
  const byId = new Map<string, PreparedTaskArtifact>();
  const byPath = new Map<string, PreparedTaskArtifact>();
  const add = (artifact: PreparedTaskArtifact, current: boolean) => {
    const existing = byId.get(artifact.id) || byPath.get(artifact.path);
    if (existing) {
      // Current resource restrictions cannot be replaced by a work-case fallback.
      if (current) {
        existing.available = existing.available && artifact.available;
        existing.readOnly = existing.readOnly || artifact.readOnly;
      }
      if (existing.id === artifact.id && existing.path === artifact.path && artifact.revision !== undefined) existing.revision = artifact.revision;
      byId.set(artifact.id, existing);
      byPath.set(artifact.path, existing);
      return;
    }
    artifacts.push(artifact);
    byId.set(artifact.id, artifact);
    byPath.set(artifact.path, artifact);
  };

  for (const file of generatedArtifacts || []) {
    if (!task.id || file.task_id !== task.id) continue;
    const relativePath = relativeFilePath(file.relative_path);
    if (!relativePath) continue;
    const path = `${root}/${relativePath}`;
    add({ id: file.artifact_id || path, title: fileTitle(file.title, path), path, available: file.available !== false, readOnly: file.access === "read_only" }, true);
  }

  if (task.id && workCase?.taskId === task.id) {
    for (const file of workCase.artifacts) {
      const relativePath = relativeFilePath(file.relativePath);
      if (!relativePath) continue;
      const path = `${root}/${relativePath}`;
      const revision = Number.isSafeInteger(file.revision) && file.revision > 0 ? file.revision : undefined;
      add({ id: file.id || path, title: fileTitle(file.title, path), path, available: true,
        readOnly: workCase.kind === "capability_package", ...(revision !== undefined ? { revision } : {}) }, false);
    }
  }

  const legacy = taskContentReady(task) ? taskArtifactFile(task, root) : null;
  if (legacy) {
    const path = legacy.path.replaceAll("\\", "/");
    const relativePath = path.startsWith(`${root}/`) ? relativeFilePath(path.slice(root.length + 1)) : null;
    if (relativePath) {
      const normalizedPath = `${root}/${relativePath}`;
      add({ id: normalizedPath, title: fileTitle(null, normalizedPath), path: normalizedPath, available: true, readOnly: false }, false);
    }
  }
  return artifacts;
}

/** Resolve verified artifacts belonging directly to a calendar event or its linked preparation tasks. */
export function calendarPreparedArtifacts(
  event: { id: string | null; name?: string | null; date?: string | null },
  data: Pick<EducationContract, "workspace" | "tasks" | "workCases" | "generatedArtifacts" | "calendarPreparedArtifacts">,
): PreparedTaskArtifact[] {
  const root = (data.workspace || "").trim().replaceAll("\\", "/").replace(/\/+$/, "");
  if (!root || root.includes("\0")) return [];
  const artifacts: PreparedTaskArtifact[] = [];
  const byId = new Map<string, PreparedTaskArtifact>();
  const byPath = new Map<string, PreparedTaskArtifact>();
  const add = (artifact: PreparedTaskArtifact) => {
    const existing = byId.get(artifact.id) || byPath.get(artifact.path);
    if (existing) {
      existing.available = existing.available && artifact.available;
      existing.readOnly = existing.readOnly || artifact.readOnly;
      byId.set(artifact.id, existing);
      byPath.set(artifact.path, existing);
      return;
    }
    artifacts.push(artifact);
    byId.set(artifact.id, artifact);
    byPath.set(artifact.path, artifact);
  };

  const isSyntheticCalendarId = (value: string | null | undefined): boolean =>
    Boolean(value && /^cal-\d{4}-\d{2}-\d{2}-(?:\d+|[a-f0-9]{12})$/.test(value));

  for (const file of data.calendarPreparedArtifacts || []) {
    const hasStableSourceId = Boolean(file.source_event_id && !isSyntheticCalendarId(file.source_event_id));
    const matchesById = Boolean(event.id && hasStableSourceId && file.source_event_id === event.id);
    const eventTitle = file.source_event_name || file.title;
    const matchesByNameDate = Boolean(!event.id && !hasStableSourceId && event.name && event.date && eventTitle === event.name && file.due_date === event.date);
    if (!matchesById && !matchesByNameDate) continue;
    const relativePath = relativeFilePath(file.relative_path);
    if (!relativePath) continue;
    const fullPath = `${root}/${relativePath}`;
    add({
      id: file.artifact_id || fullPath,
      title: fileTitle(file.title, fullPath),
      path: fullPath,
      available: file.available !== false,
      readOnly: false,
    });
  }

  const normalizedEventName = (event.name || "").trim();
  const workCaseByTaskId = new Map((data.workCases || []).map((wc) => [wc.taskId, wc]));
  for (const task of data.tasks || []) {
    const linkedById = Boolean(event.id && task.sourceEventId === event.id);
    const taskLinkedDate = task.sourceEventDate || task.dueDate;
    const taskLinkedName = (task.sourceEventName || "").trim();
    const linkedByNameDate = Boolean(
      !event.id
      && !task.sourceEventId
      && normalizedEventName
      && event.date
      && taskLinkedName === normalizedEventName
      && taskLinkedDate === event.date,
    );
    if (!linkedById && !linkedByNameDate) continue;
    for (const item of taskPreparedArtifacts(task, task.id ? workCaseByTaskId.get(task.id) : null, data.generatedArtifacts, root)) {
      add(item);
    }
  }
  return artifacts;
}
