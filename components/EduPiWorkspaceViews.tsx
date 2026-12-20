"use client";
import { EduPiClassroomWorkspace } from "./EduPiClassroomWorkspace";
import { briefPreview } from "@/lib/edupi-brief-preview";

import type { CalendarFact, EducationContract, EducationEntityDeleteKind, TeacherTask } from "@/lib/edupi-education-contract";
import type { CalendarItemSelection } from "@/lib/edupi-calendar-model";
import { calendarReferenceDate, calendarSortDate, compareForegroundDates, isForegroundDate, shanghaiDate, taskReferenceDate } from "@/lib/edupi-foreground";
import { projectTaskBoard } from "@/lib/edupi-task-board";
import { EduPiListPreview, EduPiPagedRows, useEduPiForegroundPolicy } from "./EduPiForeground";
import type { TeacherContextSnapshot } from "@/lib/edupi-onboarding-types";
import {
  taskArtifacts,
  taskDisplayTitle,
  taskKey,
  type TaskStage,
  type WorkbenchView,
} from "@/lib/edupi-workbench";
import { EduPiCalendarWorkspace } from "./EduPiCalendarWorkspace";
import { EduPiInsightDatabase } from "./EduPiInsightDatabase";
import { EduPiGrowthWorkspace } from "./EduPiGrowthWorkspace";
import { EduPiMaterialsWorkspace } from "./EduPiMaterialsWorkspace";
import { EduPiMemoryDatabase } from "./EduPiMemoryDatabase";
import { EduPiStudentWorkspace } from "./EduPiStudentWorkspace";
import { EduPiStudentEvents } from "./EduPiStudentEvents";
import { EduPiTeachingWorkspace } from "./EduPiTeachingWorkspace";
import { EduPiTodayWork } from "./EduPiTodayWork";
import { EduPiSurfaceIcon } from "./EduPiSurfaceIcon";
import { EduPiHomeLaunchpad } from "./EduPiHomeLaunchpad";
import { EduPiHomeCommandCenter } from "./EduPiHomeCommandCenter";
import { EduPiL5MorningDesk } from "./EduPiL5MorningDesk";
import { EduPiL5ReadyInbox } from "./EduPiL5ReadyInbox";
import { EduPiWeeklyDigestCard } from "./EduPiWeeklyDigestCard";
import { EduPiWorkspaceBoard } from "./EduPiWorkspaceBoard";
import { EduPiPlanMergeSuggestions } from "./EduPiPlanMergeSuggestions";
import type { MaterialStagingDescriptor } from "@/lib/edupi-material-staging-client";
import type { CoreTaskBoardStage } from "@/lib/edupi-task-board";
import type { EducationMemoryScopeProjection } from "@/lib/edupi-memory-scopes";
import type { EduPiTeachingSkillLifecycle } from "@/lib/edupi-platform-client";
import type { CreateTeacherTaskInput, CreateTeacherTaskOutcome } from "@/lib/edupi-task-board-command";
import type { CalendarIntakeInput, CalendarIntakeOutcome } from "@/lib/edupi-education-intake";
import type { EduPiKernelState } from "@/lib/edupi-kernel-client";
import type { MaterialIntakeMetadata } from "@/lib/edupi-material-rows";

type Props = {
  view: Exclude<WorkbenchView, "chat" | "tasks" | "review">;
  data: EducationContract;
  context: TeacherContextSnapshot | null;
  memoryScopes: EducationMemoryScopeProjection | null;
  teachingSkills: EduPiTeachingSkillLifecycle;
  kernelState: EduPiKernelState;
  query: string;
  selectedStudentId: string | null;
  selectedObjectId: string | null;
  runningAgentCount: number;
  stagedMaterials: MaterialStagingDescriptor[];
  stagingBusy: boolean;
  intakeBusy: boolean;
  stagingMessage: { text: string; tone: "success" | "error" } | null;
  calendarSelection: CalendarItemSelection | null;
  onTask: (task: TeacherTask, stage?: TaskStage) => void;
  onTaskDetail: (task: TeacherTask) => void;
  onEducation: (data: EducationContract) => void;
  onStudent: (student: Record<string, unknown> | null) => void;
  onObject: (id: string) => void;
  onNavigate: (view: WorkbenchView, objectId?: string) => void;
  onUpload: () => void;
  onIntakeMaterial: (item: MaterialStagingDescriptor, metadata: MaterialIntakeMetadata) => Promise<unknown>;
  onRemoveStagedMaterial: (item: MaterialStagingDescriptor) => Promise<void>;
  onCalendarSelection: (selection: CalendarItemSelection | null) => void;
  onImportCalendar: (event: CalendarIntakeInput) => Promise<CalendarIntakeOutcome | void>;
  onImportTimetable: (slot: { slotId: string | null; dayOfWeek: number; period: number; subject: string; classId: string | null; className: string | null; startTime: string | null; timeZone: string | null; kind: "class" | "routine"; notes: string | null }) => Promise<void>;
  onOpenContext: () => void;
  onOpenQuickEntry: () => void;
  onNewConversation: () => void;
  onOpenAdmin: () => void;
  onOpenFile: (path: string) => void;
  onStartAgent: (prompt: string, mode?: "insert" | "replace") => void;
  onSendAgent?: (prompt: string) => void;
  onTeachingSkills: (lifecycle: EduPiTeachingSkillLifecycle) => void;
  onCreateTask: (input: CreateTeacherTaskInput) => Promise<CreateTeacherTaskOutcome>;
  onMoveTask: (task: TeacherTask, stage: CoreTaskBoardStage) => Promise<void>;
  onDeleteEntity: (kind: EducationEntityDeleteKind, id: string, label: string) => Promise<boolean>;
  onReviewTarget?: (target: { kind: "observation" | "memory_candidate"; id: string }) => void;
};

function includesQuery(value: string, query: string): boolean {
  return !query || value.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

function workspaceFile(workspace: string, relativePath: string): string {
  const separator = workspace.includes("\\") ? "\\" : "/";
  return `${workspace.replace(/[\\/]$/, "")}${separator}${relativePath.replace(/[\\/]/g, separator)}`;
}

function calendarFactSelection(event: CalendarFact): CalendarItemSelection {
  return {
    kind: "calendar",
    sourceId: event.id || `calendar:${event.date || "pending"}:${event.name}`,
    date: event.date,
    title: event.name,
    detail: event.notes,
    sourceLabel: event.source === "official_school_calendar" ? "学校校历" : event.source === "teacher" ? "教师" : event.source === "inferred" ? "材料识别" : "校历",
    statusLabel: event.preparationStatus === "read_only" ? "已确认" : "待确认",
  };
}

function calendarDateLabel(event: CalendarFact): string {
  if (!event.date) return "日期待确认";
  return event.endDate ? `${event.date} — ${event.endDate.slice(5)}` : event.date;
}

function calendarSourceLabel(source: string | null): string {
  if (source === "teacher") return "教师确认";
  if (source === "official_school_calendar") return "学校校历";
  if (source === "inferred") return "待核对";
  return source || "来源待补";
}

function SectionHeader({ title, meta, action, onAction, icon }: { title: string; meta?: string; action?: string; onAction?: () => void; icon?: "brief" | "calendar" }) {
  return <header className="edupi-page-section__header"><div>{icon ? <EduPiSurfaceIcon kind={icon} /> : null}<h2>{title}</h2>{meta ? <span>{meta}</span> : null}</div>{action && onAction ? <button type="button" onClick={onAction}>{action}</button> : null}</header>;
}

export function DashboardView({ data, context, kernelState, runningAgentCount, onEducation, onTaskDetail, onNavigate, onNewConversation, onOpenContext, onOpenQuickEntry, onOpenFile, onStartAgent, onSendAgent, onCalendarSelection, selectedObjectId, onObject }: Pick<Props, "data" | "context" | "kernelState" | "runningAgentCount" | "onEducation" | "onTaskDetail" | "onNavigate" | "onNewConversation" | "onOpenContext" | "onOpenQuickEntry" | "onOpenFile" | "onStartAgent" | "onSendAgent" | "onCalendarSelection" | "selectedObjectId" | "onObject">) {
  const policy = useEduPiForegroundPolicy();
  const today = policy.today;
  const homeTasks = projectTaskBoard(data.tasks, data.taskSessions, data.workCandidates, "", { ...policy, ...data })
    .filter(column => column.id !== "done" && column.id !== "paused").flatMap(column => column.tasks)
    .sort((left, right) => compareForegroundDates(taskReferenceDate(left, data), taskReferenceDate(right, data), today) || taskKey(left).localeCompare(taskKey(right)));
  const currentWeek = data.calendar.find((event) => Boolean(event.date && event.date <= today && (event.endDate || event.date) >= today && /第\d+周/.test(event.name)));
  const upcoming = data.calendar.filter(event => event !== currentWeek && isForegroundDate(calendarReferenceDate(event), policy))
    .sort((left, right) => compareForegroundDates(calendarSortDate(left, today), calendarSortDate(right, today), today) || left.name.localeCompare(right.name));
  const briefs = data.continuity.documents.filter(document => document.kind === "daily").sort((left, right) => String(right.date || "").localeCompare(String(left.date || "")));
  const latestBrief = briefs[0];
  const latestBriefDate = latestBrief?.date ? shanghaiDate(latestBrief.date) : null;
  const latestBriefRun = kernelState.runs.filter((run) => run.triggerId === "morning_brief" && (shanghaiDate(run.updatedAt) === today || run.status === "running" || run.status === "awaiting_delivery")).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  const briefIsFresh = latestBriefDate === today;
  const briefStatus = briefIsFresh
    ? "今日已生成"
    : latestBriefRun?.status === "running" || latestBriefRun?.status === "awaiting_delivery"
      ? "正在生成"
      : latestBriefRun?.status === "failed"
        ? "生成失败"
        : latestBrief
          ? `上次生成 ${latestBriefDate || "日期未知"}`
          : kernelState.status === "unavailable" ? "自动运行未接入" : "今日尚未生成";
  const sendCommand = (prompt: string) => {
    if (onSendAgent) onSendAgent(prompt);
    else onStartAgent(prompt, "replace");
  };
  if (selectedObjectId === "today:briefs") return <main className="edupi-module-workspace"><header className="edupi-module-heading"><div><button type="button" className="edupi-back-link" onClick={() => onObject("today:home")}>← 首页</button><h1>简报历史</h1></div></header><EduPiPagedRows rows={briefs} memoryKey="today:briefs" renderRow={document => <div className="edupi-task-history-row" key={document.path}><button type="button" onClick={() => onOpenFile(workspaceFile(data.workspace, document.path))}><strong>{document.title}</strong><time>{document.date ? shanghaiDate(document.date) || "日期待确认" : "日期待确认"}</time></button></div>} /></main>;
  if (selectedObjectId?.startsWith("today:list:")) return <main className="edupi-module-workspace"><EduPiTodayWork data={data} onEducation={onEducation} onTaskDetail={onTaskDetail} onOpenFile={onOpenFile} selectedObjectId={selectedObjectId} onObject={onObject} onCalendarSelection={onCalendarSelection} /></main>;

  return <main className="edupi-module-workspace edupi-dashboard-workspace">
    <header className="edupi-dashboard-heading">
      <div className="edupi-dashboard-heading__identity"><h1>首页</h1><time dateTime={today}>{new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long", timeZone: "Asia/Shanghai" }).format(new Date(`${today}T12:00:00+08:00`))}</time></div>
      <div className="edupi-dashboard-heading__actions"><button type="button" className="native-button edupi-command-trigger" onClick={onOpenQuickEntry} aria-label="搜索任务与日程" title="搜索任务与日程 (⌘K)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><span>搜索任务与日程</span><kbd className="edupi-command-trigger__kbd" aria-hidden="true">⌘K</kbd></button><button type="button" className="edupi-home-context-trigger" onClick={onOpenContext} aria-label="教学上下文" title="教学上下文">{context?.name?.trim().slice(0, 1) || "师"}</button><button type="button" className="native-button native-button-primary is-primary" onClick={onNewConversation}><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>新建对话</button></div>
    </header>
    <EduPiHomeCommandCenter
      data={data}
      context={context}
      kernelState={kernelState}
      today={today}
      runningAgentCount={runningAgentCount}
      onSendAgent={sendCommand}
      onOpenFile={onOpenFile}
      onTaskDetail={onTaskDetail}
      onOpenWorkspace={() => onNavigate("workspace")}
    />
    <EduPiL5ReadyInbox
      variant="dashboard"
      open={true}
      inbox={null}
      defaultClassName={context?.classes?.[0] || null}
      defaultClassNames={Array.isArray(context?.classes) ? context.classes : null}
      defaultSubject={context?.subject || null}
      onContinueInChat={(prompt) => onStartAgent(prompt, "replace")}
      onOpenTask={(taskId) => {
        const found = data.tasks.find((item) => item.id === taskId);
        if (found) onTaskDetail(found);
        else onNavigate("workspace");
      }}
    />
    <EduPiL5MorningDesk onStartAgent={onStartAgent} onNavigate={onNavigate} />
    <EduPiWeeklyDigestCard />
    <EduPiHomeLaunchpad tasks={homeTasks} tasksAvailable={data.dataSources.tasks.status !== "unavailable"} scopeLabel={[context?.grade, context?.subject].filter(Boolean).join(" · ")} onNavigate={onNavigate} onOpenTask={onTaskDetail} />
    <div className="edupi-today-layout">
      <div className="edupi-today-main">
        <section className={`edupi-page-section edupi-daily-brief${briefIsFresh ? " is-fresh" : latestBriefRun?.status === "failed" ? " is-failed" : " is-stale"}`}>
          <SectionHeader title="简报" icon="brief" meta={briefStatus} action={latestBrief ? briefIsFresh ? "打开简报" : "简报历史" : undefined} onAction={latestBrief ? () => briefIsFresh ? onOpenFile(workspaceFile(data.workspace, latestBrief.path)) : onObject("today:briefs") : undefined} />
          {briefIsFresh && latestBrief ? <p>{briefPreview(latestBrief.excerpt)}</p> : null}
          <footer><span>自动运行</span><strong>{latestBriefRun ? ({ running: "正在生成", awaiting_delivery: "等待交付", failed: "生成失败", needs_review: "待确认", succeeded: "已生成", skipped: "已跳过" })[latestBriefRun.status] : kernelState.status === "unavailable" ? "状态不可用" : "尚无运行记录"}</strong></footer>
        </section>
        <EduPiTodayWork data={data} onEducation={onEducation} onTaskDetail={onTaskDetail} onOpenFile={onOpenFile} selectedObjectId={selectedObjectId} onObject={onObject} onCalendarSelection={onCalendarSelection} />
      </div>
      <aside className="edupi-today-side">
        <section className="edupi-page-section edupi-today-dock">
          <SectionHeader title="接下来" icon="calendar" action="日程" onAction={() => onNavigate("calendar")} />
          {currentWeek ? <div className="edupi-today-dock__week"><span>当前</span><strong>{currentWeek.name}</strong><small>{calendarDateLabel(currentWeek)}</small></div> : null}
          <div className="edupi-today-dock__events"><EduPiListPreview rows={upcoming} onShowAll={() => onNavigate("calendar", "calendar:list:upcoming")} renderRow={event => <button type="button" key={event.id || `${event.date}:${event.name}`} onClick={() => onCalendarSelection(calendarFactSelection(event))}><time>{event.date?.slice(5).replace("-", "/") || "日期待确认"}</time><span><strong>{event.name}</strong><small>{event.endDate ? `至 ${event.endDate.slice(5).replace("-", "/")}` : calendarSourceLabel(event.source)}</small></span></button>} /></div>
          {!currentWeek && upcoming.length === 0 ? <button type="button" className="edupi-today-dock__empty" onClick={() => onNavigate("calendar")}>导入校历</button> : null}
        </section>
      </aside>
    </div>
  </main>;
}

function CalendarView({ data, query, onUpload, intakeBusy, calendarSelection, onCalendarSelection, onTaskDetail, onOpenFile, onImportCalendar, onImportTimetable, onDeleteEntity, selectedObjectId, onObject }: Pick<Props, "data" | "query" | "onUpload" | "intakeBusy" | "calendarSelection" | "onCalendarSelection" | "onTaskDetail" | "onOpenFile" | "onImportCalendar" | "onImportTimetable" | "onDeleteEntity" | "selectedObjectId" | "onObject">) {
  return <EduPiCalendarWorkspace data={data} query={query} onUpload={onUpload} intakeBusy={intakeBusy} selection={calendarSelection} onSelect={onCalendarSelection} onTaskDetail={onTaskDetail} onOpenFile={onOpenFile} onImportCalendar={onImportCalendar} onImportTimetable={onImportTimetable} onDeleteEntity={onDeleteEntity} selectedObjectId={selectedObjectId} onObject={onObject} />;
}

function ArtifactsView({ data, query, onTask }: Pick<Props, "data" | "query" | "onTask">) {
  const rows = data.tasks.flatMap((task) => taskArtifacts(task).map((artifact) => ({ task, artifact }))).filter(({ artifact }) => includesQuery(`${artifact.title} ${artifact.summary}`, query));
  return <main className="edupi-module-workspace"><header className="edupi-module-heading"><div><h1>教学产物</h1><p>{rows.length} 项</p></div></header><section className="edupi-artifact-table"><div className="edupi-artifact-table__head"><span>产物</span><span>来源任务</span><span>状态</span></div>{rows.map(({ task, artifact }) => <button type="button" key={artifact.id} onClick={() => onTask(task, "artifact")}><span><strong>{artifact.title}</strong></span><span>{taskDisplayTitle(task)}</span><span className={`is-${artifact.state}`}>{artifact.state === "confirmed" ? "已确认" : "候选"}</span></button>)}{rows.length === 0 ? <div className="edupi-module-empty">暂无教学产物</div> : null}</section></main>;
}

export function EduPiWorkspaceViews(props: Props) {
  if (props.view === "dashboard") return <DashboardView data={props.data} context={props.context} kernelState={props.kernelState} runningAgentCount={props.runningAgentCount} onEducation={props.onEducation} onTaskDetail={props.onTaskDetail} onNavigate={props.onNavigate} onNewConversation={props.onNewConversation} onOpenContext={props.onOpenContext} onOpenQuickEntry={props.onOpenQuickEntry} onOpenFile={props.onOpenFile} onStartAgent={props.onStartAgent} onSendAgent={props.onSendAgent} onCalendarSelection={props.onCalendarSelection} selectedObjectId={props.selectedObjectId} onObject={props.onObject} />;
  if (props.view === "workspace") return <EduPiWorkspaceBoard data={props.data} query={props.query} onTaskDetail={props.onTaskDetail} onCreateTask={props.onCreateTask} onMoveTask={props.onMoveTask} selectedObjectId={props.selectedObjectId} onObject={props.onObject} mergeSuggestions={<EduPiPlanMergeSuggestions calendar={props.data.calendar} />} />;
  if (props.view === "teaching") return <EduPiTeachingWorkspace data={props.data} context={props.context} query={props.query} selectedObjectId={props.selectedObjectId} onObject={props.onObject} onTask={(task) => props.onTask(task, "brief")} onNavigate={props.onNavigate} onStartAgent={props.onStartAgent} onCalendarSelection={props.onCalendarSelection} onEducation={props.onEducation} onDeleteEntity={props.onDeleteEntity} />;
  if (props.view === "homeroom") return <EduPiClassroomWorkspace rosterView={<EduPiStudentWorkspace mode={props.view} data={props.data} context={props.context} query={props.query} selectedStudentId={props.selectedStudentId} onStudent={props.onStudent} onEducation={props.onEducation} onTask={(task) => props.onTask(task, "brief")} onStartAgent={props.onStartAgent} onDeleteEntity={props.onDeleteEntity} />} />;
  if (props.view === "students") return <EduPiStudentWorkspace mode={props.view} data={props.data} context={props.context} query={props.query} selectedStudentId={props.selectedStudentId} onStudent={props.onStudent} onEducation={props.onEducation} onTask={(task) => props.onTask(task, "brief")} onStartAgent={props.onStartAgent} onDeleteEntity={props.onDeleteEntity} />;
  if (props.view === "calendar") return <CalendarView data={props.data} query={props.query} onUpload={props.onUpload} intakeBusy={props.intakeBusy} calendarSelection={props.calendarSelection} onCalendarSelection={props.onCalendarSelection} onTaskDetail={props.onTaskDetail} onOpenFile={props.onOpenFile} onImportCalendar={props.onImportCalendar} onImportTimetable={props.onImportTimetable} onDeleteEntity={props.onDeleteEntity} selectedObjectId={props.selectedObjectId} onObject={props.onObject} />;
  if (props.view === "memory") return <EduPiMemoryDatabase data={props.data} memoryScopes={props.memoryScopes} query={props.query} selectedObjectId={props.selectedObjectId} onEducation={props.onEducation} onStartAgent={props.onStartAgent} onDeleteEntity={props.onDeleteEntity} />;
  if (props.view === "insights" && props.selectedObjectId?.startsWith("insights:student_records")) return <main className="edupi-module-workspace"><header className="edupi-module-heading" style={{ minHeight: 0 }}><div><h1>学生学习与互动</h1></div></header><EduPiStudentEvents student={null} query={props.query} onAgent={props.onStartAgent} /></main>;
  if (props.view === "insights") return <EduPiInsightDatabase data={props.data} query={props.query} selectedObjectId={props.selectedObjectId} onReviewTarget={props.onReviewTarget} onEducation={props.onEducation} reviewer={props.context?.name || "teacher"} />;
  if (props.view === "growth") return <EduPiGrowthWorkspace onStartAgent={props.onStartAgent} data={props.data} teachingSkills={props.teachingSkills} query={props.query} selectedObjectId={props.selectedObjectId} onOpenFile={props.onOpenFile} onTask={(task) => props.onTask(task, "artifact")} onTeachingSkills={props.onTeachingSkills} />;
  if (props.view === "materials") return <EduPiMaterialsWorkspace data={props.data} context={props.context} query={props.query} selectedObjectId={props.selectedObjectId} onObject={props.onObject} stagedMaterials={props.stagedMaterials} stagingBusy={props.stagingBusy} stagingMessage={props.stagingMessage} onTask={(task) => props.onTask(task, "evidence")} onUpload={props.onUpload} onIntakeMaterial={props.onIntakeMaterial} onRemoveStagedMaterial={props.onRemoveStagedMaterial} onOpenFile={props.onOpenFile} onStartAgent={props.onStartAgent} onEducation={props.onEducation} onDeleteEntity={props.onDeleteEntity} />;
  return <ArtifactsView data={props.data} query={props.query} onTask={props.onTask} />;
}
