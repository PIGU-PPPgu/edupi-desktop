"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { EducationContract, EducationEntityDeleteKind, TaskReviewAction, TeacherTask } from "@/lib/edupi-education-contract";
import { calendarSelectionFromLink, calendarSelectionLink, type CalendarItemSelection } from "@/lib/edupi-calendar-model";
import { isEducationModule, type EducationModule } from "@/lib/edupi-education-ui";
import type { TeacherContextSnapshot } from "@/lib/edupi-onboarding-types";
import {
  isTaskStage,
  isTaskActionable,
  isUserFacingMemory,
  isWorkbenchView,
  moduleFromView,
  taskKey,
  taskSourceLabel,
  viewFromModule,
  type TaskStage,
  type WorkbenchView,
} from "@/lib/edupi-workbench";
import { EduPiContextEditor } from "./EduPiContextEditor";
import { EduPiPersistentChatHost } from "./EduPiPersistentChatHost";
import { EduPiChatSidebarFrame } from "./EduPiChatSidebarFrame";
import { EduPiInspector } from "./EduPiInspector";
import { EduPiNavigationRail } from "./EduPiNavigationRail";
import { EduPiObjectSider } from "./EduPiObjectSider";
import { EduPiObjectNavigationRestore, objectNavigationLayout, restoreObjectNavigationFocus, type ObjectNavigationFocusRequest } from "./EduPiObjectNavigationRestore";
import { EduPiTaskDetailDrawer } from "./EduPiTaskDetailDrawer";
import { EduPiTaskRunContext, type EduPiTaskRunInfo } from "./EduPiTaskRunContext";
import { taskPreparedArtifacts } from "@/lib/edupi-task-artifacts";
import { useDockedPanel } from "@/hooks/useDockedPanel";
import { EduPiTaskWorkspace } from "./EduPiTaskWorkspace";
import { EduPiDeleteConfirmation } from "./EduPiDeleteConfirmation";
import type { ReviewPayload } from "./EduPiTaskStage";
import type { CalendarIntakeInput, CalendarIntakeOutcome } from "@/lib/edupi-education-intake";
import { scheduleResolutionMatchesTarget, type ScheduleConflictTarget, type ScheduleResolutionNotice } from "@/lib/edupi-schedule-conflicts";
import { submitTodayWorkReview, TodayWorkReviewError } from "@/lib/edupi-today-work";
import { EduPiWorkspaceDrawer } from "./EduPiWorkspaceDrawer";
import { EduPiWorkspaceViews } from "./EduPiWorkspaceViews";
import { EduPiC1Review } from "./EduPiC1Review";
import { EduPiReviewBoard } from "./EduPiReviewBoard";
import { isTaskForeground } from "@/lib/edupi-foreground";
import { useEduPiForegroundPolicy } from "./EduPiForeground";
import { EduPiQuickEntry } from "./EduPiQuickEntry";
import { useDesktopChrome, WindowControls } from "./desktop";
import { useEduPiContentSiderCollapse } from "@/hooks/useEduPiContentSiderCollapse";
import { useDragDrop } from "@/hooks/useDragDrop";
import { createActivationRequestTracker } from "@/lib/edupi-activation-request";
import { shouldShowBlockingEducationLoad } from "@/lib/edupi-workspace-load-state";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { desktopApiHeaders, listDesktopStagedMaterials, removeDesktopStagedMaterial, selectFilesNative, stageDesktopMaterialFiles, stageDesktopMaterialPaths } from "@/lib/desktop-native";
import { loadStagedMaterials, removeStagedMaterial, stageBrowserMaterialFiles, type MaterialStagingDescriptor } from "@/lib/edupi-material-staging-client";
import type { CoreTaskBoardStage } from "@/lib/edupi-task-board";
import { calendarQuickEntryKey, calendarQuickEntryStatusLabel, type EduPiQuickEntryItem } from "@/lib/edupi-quick-entry";
import { isTaskReviewable, workCaseForTask } from "@/lib/edupi-work-case";
import { studentRecordKey } from "@/lib/edupi-student-roster-model";
import { materialItemRoute, objectItemForView, reviewTargetObjectId, reviewTargetRoute, viewKeepsObjectItem, type ReviewTargetRoute } from "@/lib/edupi-domain-navigation";
import { APP_PREF_KEYS } from "@/lib/app-prefs";
import { educationWriteHeaders, getEduPiEducationScopeVersion, preserveUnavailableWorkspaceResources, readEduPiWorkspace } from "@/lib/edupi-education-client";
import { EDUPI_EDUCATION_SCOPE_CHANGED } from "@/lib/edupi-cloud-events";
import { EduPiPreparationArtifactEditor } from "./EduPiPreparationArtifactEditor";
import { EduPiArtifactUsageContext } from "./EduPiUsageObservation";
import { projectedArtifactUsageTarget } from "@/lib/edupi-usage-observation";
import { deleteEducationEntity } from "@/lib/edupi-entity-delete-client";
import { readEducationMemoryScopes, type EducationMemoryScopeProjection } from "@/lib/edupi-memory-scopes";
import { readEduPiTeachingSkills, type EduPiTeachingSkillLifecycle } from "@/lib/edupi-platform-client";
import type { MaterialIntakeMetadata } from "@/lib/edupi-material-rows";
import { normalizeKernelState, readEduPiKernel, type EduPiKernelState } from "@/lib/edupi-kernel-client";
import { useModalDismiss } from "@/hooks/useModalDismiss";
import type { CreateTeacherTaskInput, CreateTeacherTaskOutcome } from "@/lib/edupi-task-board-command";
import { hasEveryTrackedTask, mergeTaskRefreshRequirement, refreshUntilTaskVisible, type TaskRefreshRequirement } from "@/lib/edupi-task-refresh";
import { isTerminalPreparationRead, workspaceHasReadyPreparation } from "@/lib/edupi-preparation-status";
import type { EduPiMaterialLessonProposal, EduPiMaterialScheduleProposal } from "@/lib/edupi-core-process-client";
import type { ResizablePanel } from "@/hooks/useResizablePanel";
import { DESKTOP_CHAT_MIN_WIDTH, SIDEBAR_DEFAULT_WIDTH, TEACHER_TASK_PANEL_WIDTH } from "@/lib/panel-layout";

function RetryWorkspaceIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>;
}

function InspectorIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16v16H4z" /><path d="M14 4v16M17 8h1M17 12h1" /></svg>;
}

type Props = {
  initialModule?: EducationModule;
  refreshKey?: number;
  activeAgentSessionId: string | null;
  onActivateAgentSession: (input: { taskId: string; sessionId: string | null; cwd: string; view: "tasks" | "review"; stage: TaskStage; signal: AbortSignal }) => Promise<"existing" | "new">;
  chatPanel: ReactNode;
  reminderPanel: ReactNode;
  chatSidebar: ReactNode;
  chatSidebarResizer?: ResizablePanel;
  onChatLayoutChange?: () => void;
  chatSidebarSuspended?: boolean;
  readOnlyRefreshActive?: boolean;
  chatPreviewForeground?: boolean;
  renderFilePreview: (path: string) => ReactNode;
  onOpenAdmin: () => void;
  onOpenSettings: () => void;
  onOpenProactive: () => void;
  onOpenGuide: () => void;
  onOpenPhoneControl: () => void;
  onPrepareAgentPrompt: (prompt: string) => void;
  onReplaceAgentPrompt: (prompt: string) => void;
  onPrepareTeacherDraft: (text: string) => void;
  onSendAgentPrompt?: (prompt: string) => void;
  quickEntryOpen: boolean;
  onOpenQuickEntry: () => void;
  onNewConversation: (cwd: string) => void;
  onCloseQuickEntry: () => void;
  onFocusAgentChat: () => void;
};

const FileWorkspaceDrawer = EduPiWorkspaceDrawer;

type AgentPromptMode = "insert" | "replace" | "teacher";

type EducationIntakeApiResult = {
  error?: string;
  staged?: MaterialStagingDescriptor[];
  queued?: boolean;
  status?: string;
  receipt?: { status?: string; evidence_ids?: string[] };
  materialReceivedOnly?: boolean;
  materialScheduleProposal?: EduPiMaterialScheduleProposal;
  materialLessonProposal?: EduPiMaterialLessonProposal;
};

type BoardPreparationStatus = { taskId?: string | null; state?: "idle" | "running" | "ready" | "error"; error?: string | null; retryable?: boolean };

const reviewLabels: Record<TaskReviewAction, string> = {
  accept: "已接受",
  modify: "已修改并接受",
  reject: "已拒绝",
  hold: "已暂缓",
  rollback: "已回滚",
};
const STATUS_MESSAGE_MS = 4_000;
const ERROR_MESSAGE_MS = 8_000;

function hasDroppedFiles(event: ReactDragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

export function EduPiEducationPanel({ initialModule = "home", refreshKey, activeAgentSessionId, onActivateAgentSession, chatPanel, reminderPanel, chatSidebar, chatSidebarResizer, onChatLayoutChange, chatSidebarSuspended = false, readOnlyRefreshActive = true, chatPreviewForeground = false, renderFilePreview, onOpenAdmin, onOpenSettings, onOpenProactive, onOpenGuide, onOpenPhoneControl, onPrepareAgentPrompt, onReplaceAgentPrompt, onPrepareTeacherDraft, onSendAgentPrompt, quickEntryOpen, onOpenQuickEntry, onNewConversation, onCloseQuickEntry, onFocusAgentChat }: Props) {
  const [workspaceScopeVersion, setWorkspaceScopeVersion] = useState(getEduPiEducationScopeVersion);
  const [pageVisible, setPageVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const changed = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  const projectionReadsActive = readOnlyRefreshActive && pageVisible;
  const foregroundPolicy = useEduPiForegroundPolicy();
  const router = useRouter();
  const searchParams = useSearchParams();
  const desktopChrome = useDesktopChrome();
  const widePanel = useDockedPanel();
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const [chatBodyWidth, setChatBodyWidth] = useState(0);
  const requestedView = searchParams.get("view");
  const requestedModule = searchParams.get("module");
  const requestedStage = searchParams.get("stage");
  const requestedTaskKey = searchParams.get("task");
  const requestedStudentId = searchParams.get("student");
  const requestedObjectId = searchParams.get("item");
  const requestedReviewTarget = reviewTargetRoute(searchParams.get("reviewTarget"));
  const routeView = isWorkbenchView(requestedView) ? requestedView : viewFromModule(isEducationModule(requestedModule) ? requestedModule : initialModule);
  const [activeView, setActiveView] = useState<WorkbenchView>(() => routeView);
  const [activeStage, setActiveStage] = useState<TaskStage>(() => isTaskStage(requestedStage) ? requestedStage : "brief");
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(() => requestedTaskKey);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(() => requestedStudentId);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(() => objectItemForView(routeView, requestedObjectId));
  const [reviewMode, setReviewMode] = useState<"board" | "task" | "c1">(() => searchParams.get("task") && requestedStage === "review" ? "task" : requestedReviewTarget ? "c1" : "board");
  const [selectedC1Target, setSelectedC1Target] = useState<ReviewTargetRoute | null>(() => requestedReviewTarget);
  const [education, setEducation] = useState<EducationContract | null>(null);
  const [context, setContext] = useState<TeacherContextSnapshot | null>(null);
  const [memoryScopes, setMemoryScopes] = useState<EducationMemoryScopeProjection | null>(null);
  const [teachingSkills, setTeachingSkills] = useState<EduPiTeachingSkillLifecycle>({ status: "unavailable", generatedAt: null, mutationEnabled: false, skills: [], teacherGrowth: [], mutationReceipts: [] });
  const [runningSessionCount, setRunningSessionCount] = useState(0);
  const [runningKernelCount, setRunningKernelCount] = useState(0);
  const [kernelState, setKernelState] = useState<EduPiKernelState>({ status: "unavailable", updatedAt: null, running: 0, runs: [] });
  const runningAgentCount = runningSessionCount + runningKernelCount;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const queryRef = useRef(query);
  const [inspectorOpen, setInspectorOpen] = useState(() => searchParams.get("inspector") === "1");
  const [contextOpen, setContextOpen] = useState(false);
  const [contextBusy, setContextBusy] = useState(false);
  const [drawer, setDrawer] = useState<"agent" | "file" | null>(null);
  const [pendingAgentPrompt, setPendingAgentPrompt] = useState<string | null>(null);
  const [pendingAgentPromptMode, setPendingAgentPromptMode] = useState<AgentPromptMode>("teacher");
  const [pendingTaskBinding, setPendingTaskBinding] = useState<{ taskId: string; previousSessionId: string | null } | null>(null);
  const [taskSessionBusy, setTaskSessionBusy] = useState(false);
  const [taskSessionError, setTaskSessionError] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewArtifact, setPreviewArtifact] = useState<{ id: string; title: string } | null>(null);
  const previewArtifactId = previewArtifact?.id ?? null;
  const previewUsageTarget = education && previewPath ? projectedArtifactUsageTarget(education.workspace, previewPath, education.workCases) : null;
  const [fileReturnTaskKey, setFileReturnTaskKey] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState<TaskReviewAction | null>(null);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const [stagedMaterials, setStagedMaterials] = useState<MaterialStagingDescriptor[]>([]);
  const [materialStagingBusy, setMaterialStagingBusy] = useState(false);
  const [educationIntakeBusy, setEducationIntakeBusy] = useState(false);
  const [materialStagingMessage, setMaterialStagingMessage] = useState<{ tone: "success" | "error"; text: string; sticky?: boolean; scheduleReviewTarget?: ScheduleConflictTarget } | null>(null);
  const [calendarSelection, setCalendarSelection] = useState<CalendarItemSelection | null>(null);
  const calendarSelectionRef = useRef(calendarSelection); calendarSelectionRef.current = activeView === "calendar" ? calendarSelection : null;
  const appliedCalendarLink = useRef<{ key: string; education: EducationContract } | null>(null);
  const [taskDetailTask, setTaskDetailTask] = useState<TeacherTask | null>(null);
  const [agentTask, setAgentTask] = useState<TeacherTask | null>(null);
  const [deleteBusy, setDeleteBusy] = useState<string | null>(null);
  const [deleteLabel,setDeleteLabel]=useState<string|null>(null);
  const deleteResolver=useRef<((confirmed:boolean)=>void)|null>(null);
  const resolveDeleteConfirmation=(confirmed:boolean)=>{
    const resolve=deleteResolver.current;
    deleteResolver.current=null;
    setDeleteLabel(null);
    resolve?.(confirmed);
  };
  useEffect(()=>()=>{deleteResolver.current?.(false);deleteResolver.current=null;},[]);
  const taskSessionOpeningRef = useRef(false);
  const contextModalRef = useModalDismiss<HTMLDivElement>(() => { if (!contextBusy) setContextOpen(false); }, contextOpen);
  const materialUploadInputRef = useRef<HTMLInputElement>(null);
  const activationRequestsRef = useRef(createActivationRequestTracker());
  const preparationPollsRef = useRef(new Map<string, AbortController>());
  const taskRefreshesRef = useRef(new Map<string, AbortController>());
  const taskRefreshRequirementsRef = useRef(new Map<string, TaskRefreshRequirement>());
  const durableTaskIdsRef = useRef(new Set<string>());
  const workspaceLoadSequenceRef = useRef(0);
  const workspaceMinimumApplySequenceRef = useRef(0);
  const workspaceRequestsRef = useRef(new Set<AbortController>());
  const isCurrentWorkspace = useCallback(() => workspaceScopeVersion === getEduPiEducationScopeVersion(), [workspaceScopeVersion]);
  const objectSider = useEduPiContentSiderCollapse(false);
  const setObjectSiderCollapsed = objectSider.setCollapsed;
  const navigationRail = useEduPiContentSiderCollapse(false, APP_PREF_KEYS.edupiNavigationRailCollapsed);

  const objectNavigationRef = useRef<HTMLElement | null>(null);
  const objectNavigationMainRef = useRef<HTMLDivElement | null>(null);
  const objectNavigationCollapseRef = useRef<HTMLButtonElement | null>(null);
  const objectNavigationRestoreRef = useRef<HTMLButtonElement | null>(null);
  const objectNavigationScroll = useRef(new Map<WorkbenchView, number>());
  const objectNavigationFocus = useRef<ObjectNavigationFocusRequest | null>(null);
  const [narrowObjectNavigation, setNarrowObjectNavigation] = useState(() => typeof window === "undefined" || window.matchMedia("(max-width: 820px)").matches);
  const studentDetailSelected = (activeView === "homeroom" || activeView === "students") && Boolean(selectedStudentId)
    && Boolean(education?.students.some((student, index) => studentRecordKey(student, index) === selectedStudentId));
  const objectNavigationModalScope = !education ? null
    : drawer === "file" ? JSON.stringify(["file", previewPath, previewArtifactId])
    : drawer === "agent" ? JSON.stringify(["agent", agentTask ? taskKey(agentTask) : null])
    : taskDetailTask ? `task:${taskKey(taskDetailTask)}`
    : calendarSelection ? `calendar:${calendarSelection.kind}:${calendarSelection.sourceId}`
    : studentDetailSelected ? `student:${selectedStudentId}`
    : activeView === "materials" && materialItemRoute(selectedObjectId) ? selectedObjectId : null;
  const objectNavigationContext = useMemo(() => ({ view: activeView, modalOpen: Boolean(objectNavigationModalScope) }), [activeView, objectNavigationModalScope]);
  const objectNavigationContextRef = useRef(objectNavigationContext);
  objectNavigationContextRef.current = objectNavigationContext;
  const objectNavigationDesktopCollapsedRef = useRef(objectSider.collapsed);
  objectNavigationDesktopCollapsedRef.current = objectSider.collapsed;
  const [revealedObjectNavigationContext, setRevealedObjectNavigationContext] = useState<typeof objectNavigationContext | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 820px)");
    const update = () => {
      const context = objectNavigationContextRef.current;
      const navigation = objectNavigationRef.current;
      const from = document.activeElement;
      const navigationFocused = Boolean(navigation?.contains(from));
      const scroll = navigation?.querySelector<HTMLElement>(".edupi-content-sider__scroll");
      objectNavigationScroll.current.set(context.view, scroll?.scrollTop ?? 0);
      if (navigationFocused && (media.matches ? context.modalOpen : objectNavigationDesktopCollapsedRef.current)) {
        objectNavigationFocus.current = { target: "restore", from };
      }
      // A desktop column becomes an overlay only while its own controls are in use.
      setRevealedObjectNavigationContext(media.matches && navigationFocused && !context.modalOpen ? context : null);
      setNarrowObjectNavigation(media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const objectNavigationState = objectNavigationLayout({ collapsed: objectSider.collapsed, narrow: narrowObjectNavigation,
    revealedView: revealedObjectNavigationContext === objectNavigationContext ? activeView : null, view: activeView });
  const effectiveObjectNavigationCollapsed = objectNavigationState.collapsed;
  const objectNavigationForeground = objectNavigationState.foreground
    && activeView !== "dashboard" && activeView !== "chat" && activeView !== "workspace";

  const collapseObjectNavigation = useCallback(() => {
    const scroll = objectNavigationRef.current?.querySelector<HTMLElement>(".edupi-content-sider__scroll");
    objectNavigationScroll.current.set(activeView, scroll?.scrollTop ?? 0);
    objectNavigationFocus.current = { target: "restore", from: document.activeElement };
    setRevealedObjectNavigationContext(null);
    if (!window.matchMedia("(max-width: 820px)").matches) setObjectSiderCollapsed(true);
  }, [activeView, setObjectSiderCollapsed]);
  useModalDismiss<HTMLElement>(collapseObjectNavigation, objectNavigationForeground, objectNavigationRef, false);
  const expandObjectNavigation = useCallback(() => {
    objectNavigationFocus.current = { target: "list", from: document.activeElement };
    setRevealedObjectNavigationContext(objectNavigationContext);
    if (!window.matchMedia("(max-width: 820px)").matches) setObjectSiderCollapsed(false);
  }, [objectNavigationContext, setObjectSiderCollapsed]);
  const focusObjectNavigation = useCallback(() => {
    objectNavigationFocus.current = restoreObjectNavigationFocus(objectNavigationFocus.current, {
      document,
      collapsed: effectiveObjectNavigationCollapsed,
      restoreButton: objectNavigationRestoreRef.current,
      collapseButton: objectNavigationCollapseRef.current,
      scroll: objectNavigationRef.current?.querySelector<HTMLElement>(".edupi-content-sider__scroll") ?? null,
      scrollTop: objectNavigationScroll.current.get(activeView) ?? 0,
    });
  }, [activeView, effectiveObjectNavigationCollapsed]);
  useEffect(() => {
    const frame = requestAnimationFrame(focusObjectNavigation);
    return () => cancelAnimationFrame(frame);
  }, [focusObjectNavigation]);


  const commitEducationSnapshot = useCallback((nextEducation: EducationContract) => {
    if (!isCurrentWorkspace()) return;
    workspaceMinimumApplySequenceRef.current = Math.max(workspaceMinimumApplySequenceRef.current, workspaceLoadSequenceRef.current + 1);
    setEducation(nextEducation);
  }, [isCurrentWorkspace]);

  const cancelActivation = useCallback(() => {
    activationRequestsRef.current.cancel();
    taskSessionOpeningRef.current = false;
    setTaskSessionBusy(false);
  }, []);

  const loadWorkspace = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return null;
    const scopeVersion = getEduPiEducationScopeVersion();
    const sequence = ++workspaceLoadSequenceRef.current;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    workspaceRequestsRef.current.add(controller);
    try {
      const [workspace, scopeResponse, nextTeachingSkills, nextKernelState] = await Promise.all([
        readEduPiWorkspace({ signal: controller.signal }),
        readEducationMemoryScopes({ signal: controller.signal }).then((projection) => ({ projection })).catch(() => null),
        readEduPiTeachingSkills(controller.signal),
        readEduPiKernel(controller.signal),
      ]);
      if (controller.signal.aborted || scopeVersion !== getEduPiEducationScopeVersion()) return null;
      const { context: nextContext, data: nextEducation } = workspace;
      if (sequence < workspaceMinimumApplySequenceRef.current) return null;
      if (!hasEveryTrackedTask(nextEducation, durableTaskIdsRef.current)) return null;
      durableTaskIdsRef.current.clear();
      workspaceMinimumApplySequenceRef.current = Math.max(workspaceMinimumApplySequenceRef.current, sequence);
      setContext(nextContext);
      setEducation((current) => current ? preserveUnavailableWorkspaceResources(current, nextEducation) : nextEducation);
      setMemoryScopes(scopeResponse?.projection?.projection_kind === "scoped_education_memory" ? scopeResponse.projection : null);
      setTeachingSkills(nextTeachingSkills);
      setKernelState(nextKernelState);
      setRunningKernelCount(nextKernelState.running);
      return nextEducation;
    } finally {
      signal?.removeEventListener("abort", abort);
      workspaceRequestsRef.current.delete(controller);
    }
  }, []);

  useEffect(() => {
    const changed = () => {
      for (const controller of workspaceRequestsRef.current) controller.abort();
      workspaceRequestsRef.current.clear();
      for (const controller of preparationPollsRef.current.values()) controller.abort();
      preparationPollsRef.current.clear();
      for (const controller of taskRefreshesRef.current.values()) controller.abort();
      taskRefreshesRef.current.clear();
      taskRefreshRequirementsRef.current.clear();
      durableTaskIdsRef.current.clear();
      workspaceMinimumApplySequenceRef.current = workspaceLoadSequenceRef.current + 1;
      cancelActivation();
      deleteResolver.current?.(false);
      deleteResolver.current = null;
      setDeleteLabel(null);
      setDeleteBusy(null);
      setEducation(null);
      setContext(null);
      setMemoryScopes(null);
      setTeachingSkills({ status: "unavailable", generatedAt: null, mutationEnabled: false, skills: [], teacherGrowth: [], mutationReceipts: [] });
      setKernelState({ status: "unavailable", updatedAt: null, running: 0, runs: [] });
      setRunningKernelCount(0);
      setSelectedTaskKey(null);
      setSelectedStudentId(null);
      setSelectedObjectId(null);
      setSelectedC1Target(null);
      setReviewMode("board");
      setActiveStage("brief");
      setTaskDetailTask(null);
      setAgentTask(null);
      setDrawer(null);
      setPreviewPath(null);
      setPreviewArtifact(null);
      setFileReturnTaskKey(null);
      setPendingTaskBinding(null);
      setPendingAgentPrompt(null);
      setTaskSessionError(null);
      setReviewBusy(null);
      setReviewMessage(null);
      setStagedMaterials([]);
      setMaterialStagingBusy(false);
      setEducationIntakeBusy(false);
      setMaterialStagingMessage(null);
      setContextOpen(false);
      setContextBusy(false);
      setCalendarSelection(null);
      appliedCalendarLink.current = null;
      setInspectorOpen(false);
      setLoadError(null);
      setLoading(true);
      setWorkspaceScopeVersion(getEduPiEducationScopeVersion());
      const params = new URLSearchParams(searchParams.toString());
      for (const key of ["task", "stage", "taskDetail", "student", "item", "reviewTarget", "calendarKind", "calendarItem", "date", "document", "inspector"]) params.delete(key);
      router.replace(`/?${params.toString()}`, { scroll: false });
    };
    window.addEventListener(EDUPI_EDUCATION_SCOPE_CHANGED, changed);
    return () => window.removeEventListener(EDUPI_EDUCATION_SCOPE_CHANGED, changed);
  }, [cancelActivation, router, searchParams]);

  const stopTaskTracking = useCallback((taskId: string) => {
    preparationPollsRef.current.get(taskId)?.abort();
    preparationPollsRef.current.delete(taskId);
    taskRefreshesRef.current.get(taskId)?.abort();
    taskRefreshesRef.current.delete(taskId);
    taskRefreshRequirementsRef.current.delete(taskId);
    durableTaskIdsRef.current.delete(taskId);
  }, []);

  const pollBoardPreparation = useCallback((taskId: string) => {
    if (preparationPollsRef.current.has(taskId)) return;
    const controller = new AbortController();
    preparationPollsRef.current.set(taskId, controller);
    const poll = async () => {
      try {
        while (!controller.signal.aborted) {
          try {
            const response = await fetch(`/api/edupi/preparation?taskId=${encodeURIComponent(taskId)}`, { cache: "no-store", signal: controller.signal });
            if (response.ok) {
              const next = await response.json() as BoardPreparationStatus;
              if (next.taskId === taskId && isTerminalPreparationRead(next)) {
                const refreshed = await loadWorkspace(controller.signal).catch(() => null);
                if (refreshed && (next.state === "error" || workspaceHasReadyPreparation(refreshed, taskId))) return;
              }
              if (next.taskId === taskId && next.state === "idle") {
                const refreshed = await loadWorkspace(controller.signal).catch(() => null);
                if (refreshed && !refreshed.tasks.some((task) => task.id === taskId)) { stopTaskTracking(taskId); return; }
              }
            }
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1_000));
        }
      } finally {
        if (preparationPollsRef.current.get(taskId) === controller) preparationPollsRef.current.delete(taskId);
      }
    };
    void poll();
  }, [loadWorkspace, stopTaskTracking]);

  const refreshCommittedTask = useCallback((taskId: string, minBoardRevision?: number, minTaskRevision?: number) => {
    const previous = taskRefreshRequirementsRef.current.get(taskId) ?? null;
    const next = mergeTaskRefreshRequirement(previous, minBoardRevision, minTaskRevision);
    if (previous && previous.boardRevision === next.boardRevision && previous.taskRevision === next.taskRevision
      && taskRefreshesRef.current.has(taskId)) return;
    taskRefreshesRef.current.get(taskId)?.abort();
    taskRefreshRequirementsRef.current.set(taskId, next);
    const controller = new AbortController();
    taskRefreshesRef.current.set(taskId, controller);
    void refreshUntilTaskVisible({ taskId, minBoardRevision: next.boardRevision, minTaskRevision: next.taskRevision,
      signal: controller.signal, read: async (signal) => await loadWorkspace(signal) ?? { tasks: [] } })
      .finally(() => {
        if (taskRefreshesRef.current.get(taskId) === controller) {
          taskRefreshesRef.current.delete(taskId);
          taskRefreshRequirementsRef.current.delete(taskId);
        }
      });
  }, [loadWorkspace]);

  useEffect(() => () => {
    for (const controller of workspaceRequestsRef.current) controller.abort();
    workspaceRequestsRef.current.clear();
    for (const controller of preparationPollsRef.current.values()) controller.abort();
    preparationPollsRef.current.clear();
    for (const controller of taskRefreshesRef.current.values()) controller.abort();
    taskRefreshesRef.current.clear();
    taskRefreshRequirementsRef.current.clear();
  }, []);

  const retryLoadWorkspace = useCallback(() => {
    const scopeVersion = getEduPiEducationScopeVersion();
    setLoading(true);
    setLoadError(null);
    void loadWorkspace()
      .catch((error) => {
        if (scopeVersion !== getEduPiEducationScopeVersion()) return;
        setLoadError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => { if (scopeVersion === getEduPiEducationScopeVersion()) setLoading(false); });
  }, [loadWorkspace]);

  useEffect(() => {
    if (!projectionReadsActive) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void loadWorkspace(controller.signal).catch((error) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setLoadError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadWorkspace, refreshKey, projectionReadsActive, workspaceScopeVersion]);

  useEffect(() => { if (initialModule !== "context" && !contextBusy) setContextOpen(false); }, [initialModule, contextBusy]);

  useEffect(() => {
    const scopeVersion = getEduPiEducationScopeVersion();
    const controller = new AbortController();
    const refresh = (event: Event) => {
      if (scopeVersion !== getEduPiEducationScopeVersion()) return;
      // Reply completion already advances refreshKey; the same event also
      // refreshes file panels and must not start a second projection batch.
      if (event.type === "edupi-artifacts-updated" && (event as CustomEvent<{ refreshOnly?: boolean }>).detail?.refreshOnly === true) return;
      if (event.type === "edupi-education-refresh") {
        setReviewMessage(null);
        const notice = (event as CustomEvent<{ scheduleResolution?: ScheduleResolutionNotice }>).detail?.scheduleResolution;
        if (notice?.kind === "calendar" && Array.isArray(notice.evidenceIds)) {
          setMaterialStagingMessage(current => current?.scheduleReviewTarget && scheduleResolutionMatchesTarget(current.scheduleReviewTarget, notice)
            ? { tone: "success", text: "日程已核对。" } : current);
        }
      }
      if (!projectionReadsActive) return;
      void loadWorkspace(controller.signal).catch(() => {
        if (controller.signal.aborted) return;
        if (event.type === "edupi-education-refresh") setReviewMessage("任务读取失败，请重试。");
      });
    };
    window.addEventListener("edupi-preparation-updated", refresh);
    window.addEventListener("edupi-artifacts-updated", refresh);
    window.addEventListener("edupi-education-refresh", refresh);
    return () => { controller.abort(); window.removeEventListener("edupi-preparation-updated", refresh); window.removeEventListener("edupi-artifacts-updated", refresh); window.removeEventListener("edupi-education-refresh", refresh); };
  }, [loadWorkspace, projectionReadsActive, workspaceScopeVersion]);

  useEffect(() => {
    if (!materialStagingMessage || materialStagingMessage.sticky || materialStagingMessage.text.endsWith("…")) return;
    const timer = window.setTimeout(() => setMaterialStagingMessage(null), materialStagingMessage.tone === "error" ? ERROR_MESSAGE_MS : STATUS_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [materialStagingMessage]);

  const submitEducationIntake = useCallback(async (body: Record<string, unknown>): Promise<EducationIntakeApiResult> => {
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    if (educationIntakeBusy) throw new Error("材料正在接入 EduPi。");
    setEducationIntakeBusy(true);
    setMaterialStagingMessage(null);
    try {
      const response = await fetch("/api/edupi/intake", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(education?.cloudScope ? { "x-edupi-cloud-scope": education.cloudScope } : {}),
        },
        body: JSON.stringify(body),
      });
      const result = await response.json() as EducationIntakeApiResult;
      if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
      if (!response.ok && response.status !== 202) throw new Error(result.error || `接入失败（HTTP ${response.status}）`);
      if (Array.isArray(result.staged)) setStagedMaterials(result.staged);
      if (result.queued === true) {
        setMaterialStagingMessage({ tone: "success", text: "材料已保留，等待云端同步。" });
        return result;
      }
      await loadWorkspace();
      return result;
    } catch (error) {
      if (!isCurrentWorkspace()) throw error;
      const message = error instanceof Error ? error.message : "教育数据接入失败。";
      setMaterialStagingMessage({ tone: "error", text: message });
      throw error;
    } finally {
      if (isCurrentWorkspace()) setEducationIntakeBusy(false);
    }
  }, [education, educationIntakeBusy, isCurrentWorkspace, loadWorkspace]);

  const intakeStagedMaterial = useCallback(async (item: MaterialStagingDescriptor, metadata: MaterialIntakeMetadata) => {
    const result = await submitEducationIntake({ kind: "material", stagingId: item.staging_id,
      title: metadata.title, materialKind: metadata.materialKind, subject: metadata.subject, classId: metadata.classId });
    const queued = result.queued === true;
    const accepted = result.materialReceivedOnly === true && ["accepted", "modified"].includes(String(result.receipt?.status));
    setMaterialStagingMessage({ tone: queued || accepted ? "success" : "error", text: `${item.original_name} ${queued ? "已保留，等待云端同步" : accepted ? "已接入" : "待核对"}` });
    return result;
  }, [submitEducationIntake]);

  const importCalendarEvent = useCallback(async (event: CalendarIntakeInput): Promise<CalendarIntakeOutcome> => {
    const timeInterval = event.startAt && event.endAt && event.timeZone
      ? { start: event.startAt, end: event.endAt, timeZone: event.timeZone } : undefined;
    const result = await submitEducationIntake({ kind: "calendar", events: [{ eventId: event.eventId, date: event.date,
      endDate: event.endDate, name: event.name, type: event.type, notes: event.notes, confidence: "teacher_confirmed",
      sourceOccurrenceRef: event.sourceOccurrenceRef, timeInterval, location: event.location }] });
    const evidenceIds = Array.isArray(result.receipt?.evidence_ids) ? result.receipt.evidence_ids.filter(id => typeof id === "string") : [];
    setMaterialStagingMessage(result.receipt?.status === "held"
      ? { tone: "error", sticky: true, text: "日程更改待核对。", scheduleReviewTarget: { canonicalId: event.eventId, occurrenceRef: event.sourceOccurrenceRef, evidenceIds } }
      : { tone: "success", text: event.eventId ? "日程更改已保存。" : "日程已写入 EduPi 行事历。" });
    return { status: result.receipt?.status, evidenceIds };
  }, [submitEducationIntake]);

  const importTimetableSlot = useCallback(async (slot: { slotId: string | null; dayOfWeek: number; period: number; subject: string; classId: string | null; className: string | null; startTime: string | null; timeZone: string | null; kind: "class" | "routine"; notes: string | null }) => {
    await submitEducationIntake({ kind: "timetable", slots: [slot] });
    setMaterialStagingMessage({ tone: "success", text: slot.slotId ? "课程更改已保存。" : "课程安排已写入 EduPi 周视图。" });
  }, [submitEducationIntake]);

  useEffect(() => {
    const events = new EventSource("/api/agent/running/events");
    events.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { runningSessionIds?: unknown };
        const runningIds = Array.isArray(payload.runningSessionIds)
          ? payload.runningSessionIds.filter((id): id is string => typeof id === "string")
          : [];
        const running = new Set(runningIds);
        setRunningSessionCount(runningIds.length);
        setEducation((current) => current ? {
          ...current,
          taskSessions: Object.fromEntries(Object.entries(current.taskSessions).map(([taskId, binding]) => [
            taskId,
            { ...binding, status: binding.status === "missing" ? "missing" : running.has(binding.sessionId) ? "running" : "idle" },
          ])),
        } : current);
      } catch {
        // Ignore malformed frames; EventSource will continue with the next snapshot.
      }
    };
    return () => events.close();
  }, []);

  useEffect(() => {
    if (!projectionReadsActive) return;
    const scopeVersion = getEduPiEducationScopeVersion();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch("/api/edupi/kernel", { cache: "no-store", signal: controller.signal });
          const next = response.ok ? normalizeKernelState(await response.json()) : { status: "unavailable" as const, updatedAt: null, running: 0, runs: [] };
          if (!controller.signal.aborted && scopeVersion === getEduPiEducationScopeVersion()) { setKernelState(next); setRunningKernelCount(next.running); }
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "AbortError") && !controller.signal.aborted
            && scopeVersion === getEduPiEducationScopeVersion()) setRunningKernelCount(0);
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 20_000);
    };
    // The workspace batch already reads the initial kernel projection.
    timer = setTimeout(poll, 20_000);
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [projectionReadsActive, workspaceScopeVersion]);

  useEffect(() => {
    setActiveView(routeView);
  }, [routeView]);

  useEffect(() => {
    if (initialModule === "context") setContextOpen(true);
  }, [initialModule]);

  useEffect(() => {
    setActiveStage(isTaskStage(requestedStage) ? requestedStage : "brief");
  }, [requestedStage]);

  useEffect(() => {
    setSelectedTaskKey(routeView === "tasks" || routeView === "review" ? requestedTaskKey : null);
  }, [requestedTaskKey, routeView]);

  useEffect(() => {
    if (!education || !requestedTaskKey || (routeView !== "tasks" && routeView !== "review")) return;
    if (education.tasks.some((task) => taskKey(task) === requestedTaskKey)) return;
    setSelectedTaskKey(null);
    setActiveStage("brief");
    setReviewMode((current) => current === "task" ? "board" : current);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("task");
    params.delete("stage");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [education, requestedTaskKey, routeView, router, searchParams]);

  useEffect(() => {
    setSelectedStudentId(routeView === "homeroom" || routeView === "students" ? requestedStudentId : null);
  }, [requestedStudentId, routeView]);

  useEffect(() => {
    if (!education || !requestedStudentId || (routeView !== "homeroom" && routeView !== "students")) return;
    const exists = education.students.some((student, index) => studentRecordKey(student, index) === requestedStudentId);
    if (exists) return;
    setSelectedStudentId(null);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("student");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [education, requestedStudentId, routeView, router, searchParams]);

  useEffect(() => {
    const nextObjectId = objectItemForView(routeView, requestedObjectId);
    setSelectedObjectId(nextObjectId);
    if (!requestedObjectId || nextObjectId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("item");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [requestedObjectId, routeView, router, searchParams]);

  useEffect(() => {
    const id = searchParams.get("calendarItem");
    const kind = searchParams.get("calendarKind");
    const date = searchParams.get("date");
    const clearCalendarLink = () => {
      setCalendarSelection(null);
      appliedCalendarLink.current = null;
      const params = new URLSearchParams(searchParams.toString());
      params.delete("calendarKind");
      params.delete("calendarItem");
      params.delete("date");
      router.replace(`/?${params.toString()}`, { scroll: false });
    };
    if (!id) {
      if (appliedCalendarLink.current !== null) setCalendarSelection(null);
      appliedCalendarLink.current = null;
      if (kind || date) clearCalendarLink();
      return;
    }
    if (routeView !== "calendar") { clearCalendarLink(); return; }
    const key = JSON.stringify([kind, id, date]);
    if (!education) return;
    const applied = appliedCalendarLink.current;
    if (applied?.key === key && applied.education === education) return;
    const currentSelection = calendarSelectionRef.current;
    // A snapshot can arrive before the URL acknowledges a local close or selection change.
    if (applied?.key === key && applied.education !== education
      && (currentSelection?.kind !== kind || currentSelection?.sourceId !== id || currentSelection?.date !== date)) return;
    const selection = calendarSelectionFromLink(education, { kind, id, date });
    if (selection) { setCalendarSelection(selection); appliedCalendarLink.current = { key, education }; }
    else clearCalendarLink();
  }, [education, routeView, router, searchParams]);

  useEffect(() => {
    const requested = searchParams.get("inspector");
    setInspectorOpen(requested === "1");
  }, [searchParams]);

  useEffect(() => {
    const closeForSession = () => {
      cancelActivation();
      setDrawer(null);
      setFileReturnTaskKey(null);
      setTaskDetailTask(null);
      setAgentTask(null);
      if (!contextBusy) setContextOpen(false);
      setPendingTaskBinding(null);
    };
    const close = () => {
      closeForSession();
      const params = new URLSearchParams(searchParams.toString());
      params.delete("taskDetail");
      router.replace(`/?${params.toString()}`, { scroll: false });
    };
    window.addEventListener("edupi-close-panel", close);
    window.addEventListener("edupi-session-navigated", closeForSession);
    return () => {
      window.removeEventListener("edupi-close-panel", close);
      window.removeEventListener("edupi-session-navigated", closeForSession);
    };
  }, [cancelActivation, contextBusy, router, searchParams]);

  useEffect(() => () => cancelActivation(), [cancelActivation]);

  const tasks = useMemo(() => education?.tasks ?? [], [education]);
  const foregroundTasks = useMemo(() => tasks.filter(task => isTaskForeground(task, foregroundPolicy, education || {})), [tasks, foregroundPolicy, education]);
  const activeTask = useMemo(() => {
    const requested = selectedTaskKey ? tasks.find((task) => taskKey(task) === selectedTaskKey) : undefined;
    if (activeView === "review") {
      const reviewable = (task: TeacherTask) => isTaskActionable(task) && isTaskReviewable(task, education ? workCaseForTask(education, task.id) : null);
      return requested ?? foregroundTasks.find(reviewable);
    }
    return requested ?? foregroundTasks.find((task) => task.boardStage !== "done" && task.status === "planned") ?? foregroundTasks[0];
  }, [activeView, education, selectedTaskKey, tasks, foregroundTasks]);
  const activeWorkReview = Boolean(education?.workCandidates.some(item => item.taskId === activeTask?.id));
  const pendingCount = foregroundTasks.filter((task) => isTaskActionable(task) && isTaskReviewable(task, education ? workCaseForTask(education, task.id) : null)).length;
  const c1PendingCount = (education?.observations ?? []).filter((item) => item.teacherReview.state === "pending_review" || item.teacherReview.state === "held").length
    + (education?.memoryCandidates ?? []).filter((item) => item.teacherReview.state === "pending_review" || item.teacherReview.state === "held").length
    + (education?.followUps ?? []).filter((item) => item.teacherReview.state === "pending_review" || item.teacherReview.state === "held").length;
  const selectedFollowUpCurrent = selectedC1Target?.kind === "follow_up" && Boolean(education?.followUps.some(item => item.followUpId === selectedC1Target.id));
  const factPendingCount = (education?.factSpine?.factCandidates ?? []).filter((item) => item.status === "candidate" || item.status === "pending_review" || item.status === "held").length;
  const teacherContextPendingCount = (education?.teacherContextCandidates ?? []).filter((item) => item.status === "pending_review" || item.status === "held" || item.teacherReview.state === "pending_review" || item.teacherReview.state === "held").length;
  const teacherContextLabel = [context?.name, context?.subject, context?.grade].filter(Boolean).join(" · ") || "教师工作区";

  useEffect(() => {
    if (education && activeView === "review" && reviewMode === "c1" && !selectedFollowUpCurrent
      && (c1PendingCount === 0 || selectedC1Target?.kind === "follow_up")) setReviewMode("board");
  }, [activeView, c1PendingCount, education, reviewMode, selectedC1Target, selectedFollowUpCurrent]);

  const updateLocation = useCallback((view: WorkbenchView, task: TeacherTask | undefined, stage: TaskStage | undefined, nextInspector = inspectorOpen, nextStudentId = selectedStudentId, nextObjectId = selectedObjectId, nextCalendarSelection = calendarSelection, nextReviewTarget: ReviewTargetRoute | null = null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (view !== activeView) { queryRef.current = ""; setQuery(""); }
    if (queryRef.current.trim()) params.set("q", queryRef.current); else params.delete("q");
    params.set("edupi", "1");
    params.set("module", moduleFromView(view));
    params.set("view", view);
    if (task) params.set("task", taskKey(task)); else params.delete("task");
    params.delete("taskDetail");
    if (stage) params.set("stage", stage); else params.delete("stage");
    if (view === "review" && nextReviewTarget) params.set("reviewTarget", reviewTargetObjectId(nextReviewTarget)); else params.delete("reviewTarget");
    if ((view === "homeroom" || view === "students") && nextStudentId) params.set("student", nextStudentId); else params.delete("student");
    if (viewKeepsObjectItem(view) && nextObjectId) params.set("item", nextObjectId); else params.delete("item");
    const calendarLink = view === "calendar" ? calendarSelectionLink(nextCalendarSelection) : null;
    if (calendarLink) {
      params.set("calendarKind", calendarLink.kind);
      params.set("calendarItem", calendarLink.id);
      if (calendarLink.date) params.set("date", calendarLink.date); else params.delete("date");
    } else {
      params.delete("calendarKind");
      params.delete("calendarItem");
      params.delete("date");
    }
    params.set("inspector", nextInspector ? "1" : "0");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [activeView, calendarSelection, inspectorOpen, router, searchParams, selectedObjectId, selectedStudentId]);

  const updateQuery = useCallback((next: string) => {
    queryRef.current = next;
    setQuery(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("edupi", "1");
    params.set("module", moduleFromView(activeView));
    params.set("view", activeView);
    if (viewKeepsObjectItem(activeView) && selectedObjectId) params.set("item", selectedObjectId); else params.delete("item");
    if (next.trim()) params.set("q", next); else params.delete("q");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [activeView, router, searchParams, selectedObjectId]);

  const updateTaskDetailLocation = useCallback((key: string | null, fromChat = false) => {
    const params = new URLSearchParams(searchParams.toString());
    if (fromChat) {
      setActiveView("chat");
      queryRef.current = "";
      setQuery("");
      setInspectorOpen(false);
      params.set("edupi", "1");
      params.set("module", "home");
      params.set("view", "chat");
      params.set("inspector", "0");
      for (const name of ["task", "stage", "reminders", "reviewTarget"]) params.delete(name);
    }
    if (queryRef.current.trim()) params.set("q", queryRef.current); else params.delete("q");
    if (key) {
      params.set("taskDetail", key);
      params.delete("calendarKind");
      params.delete("calendarItem");
      params.delete("date");
    } else {
      params.delete("taskDetail");
    }
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [router, searchParams]);

  useEffect(() => {
    if (drawer === "file" || drawer === "agent") return;
    const requested = searchParams.get("taskDetail");
    if (!requested) { setTaskDetailTask(null); return; }
    const selected = tasks.find((task) => taskKey(task) === requested) || null;
    setTaskDetailTask(selected);
    if (!selected && education) updateTaskDetailLocation(null);
  }, [drawer, education, searchParams, tasks, updateTaskDetailLocation]);

  useEffect(() => {
    const rawTarget = searchParams.get("reviewTarget");
    const requested = reviewTargetRoute(rawTarget);
    if (!rawTarget) {
      setSelectedC1Target(null);
      setReviewMode((current) => current === "c1" ? "board" : current);
      return;
    }
    if (requestedView !== "review" || !requested) {
      setSelectedC1Target(null);
      setReviewMode((current) => current === "c1" ? "board" : current);
      const params = new URLSearchParams(searchParams.toString());
      params.delete("reviewTarget");
      router.replace(`/?${params.toString()}`, { scroll: false });
      return;
    }
    if (!education) return;
    const available = requested.kind === "observation"
      ? education.observations.some((item) => item.observationId === requested.id && (item.teacherReview.state === "pending_review" || item.teacherReview.state === "held"))
      : education.memoryCandidates.some((item) => item.candidateId === requested.id && (item.teacherReview.state === "pending_review" || item.teacherReview.state === "held"));
    if (available) {
      setSelectedC1Target(requested);
      setReviewMode("c1");
      return;
    }
    setSelectedC1Target(null);
    setReviewMode("board");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("reviewTarget");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [education, requestedView, router, searchParams]);

  const selectView = useCallback((view: WorkbenchView, requestedObjectId?: string, requestedStudentId?: string | null, requestedCalendarSelection?: CalendarItemSelection | null) => {
    if (objectNavigationForeground) collapseObjectNavigation();
    const stage = view === "tasks" ? activeStage : undefined;
    const nextObjectId = objectItemForView(view, requestedObjectId ?? selectedObjectId);
    const nextStudentId = requestedStudentId === undefined ? selectedStudentId : requestedStudentId;
    const nextCalendarSelection = requestedCalendarSelection === undefined ? (view === "calendar" ? calendarSelection : null) : requestedCalendarSelection;
    cancelActivation();
    setDrawer(null);
    setFileReturnTaskKey(null);
    setTaskDetailTask(null);
    setAgentTask(null);
    setPendingTaskBinding(null);
    calendarSelectionRef.current = view === "calendar" ? nextCalendarSelection : null;
    setCalendarSelection(nextCalendarSelection);
    if (view === "review") setReviewMode("board");
    setSelectedC1Target(null);
    setActiveView(view);
    setSelectedObjectId(nextObjectId);
    if (requestedStudentId !== undefined) setSelectedStudentId(requestedStudentId);
    if (stage) setActiveStage(stage);
    updateLocation(view, view === "tasks" ? activeTask : undefined, stage, inspectorOpen, nextStudentId, nextObjectId, nextCalendarSelection);
  }, [activeStage, activeTask, calendarSelection, cancelActivation, collapseObjectNavigation, inspectorOpen, objectNavigationForeground, selectedObjectId, selectedStudentId, updateLocation]);

  const selectCalendarItem = useCallback((selection: CalendarItemSelection | null) => {
    calendarSelectionRef.current = selection;
    if (!selection) {
      setCalendarSelection(null);
      const params = new URLSearchParams(searchParams.toString());
      params.delete("calendarKind");
      params.delete("calendarItem");
      params.delete("date");
      router.replace(`/?${params.toString()}`, { scroll: false });
      return;
    }
    if (window.matchMedia("(max-width: 820px)").matches && !effectiveObjectNavigationCollapsed) collapseObjectNavigation();
    if (activeView !== "calendar") {
      selectView("calendar", undefined, undefined, selection);
      return;
    }
    setCalendarSelection(selection);
    updateLocation("calendar", undefined, undefined, inspectorOpen, selectedStudentId, selectedObjectId, selection);
  }, [activeView, collapseObjectNavigation, effectiveObjectNavigationCollapsed, inspectorOpen, router, searchParams, selectView, selectedObjectId, selectedStudentId, updateLocation]);

  const selectTask = useCallback((task: TeacherTask, stage: TaskStage = "brief") => {
    if (objectNavigationForeground) collapseObjectNavigation();
    const view = stage === "review" && activeView === "review" ? "review" : "tasks";
    cancelActivation();
    setSelectedTaskKey(taskKey(task));
    setActiveView(view);
    setActiveStage(stage);
    setReviewMessage(null);
    setSelectedC1Target(null);
    setDrawer(null);
    setFileReturnTaskKey(null);
    setTaskDetailTask(null);
    setAgentTask(null);
    setPendingTaskBinding(null);
    if (view === "review") setReviewMode("task");
    updateLocation(view, task, stage);
    if (stage === "review") void loadWorkspace().catch(() => {});
  }, [activeView, cancelActivation, collapseObjectNavigation, loadWorkspace, objectNavigationForeground, updateLocation]);

  const selectStage = useCallback((stage: TaskStage) => {
    cancelActivation();
    setActiveStage(stage);
    updateLocation(activeView === "review" ? "review" : "tasks", activeTask, stage);
    if (stage === "review") void loadWorkspace().catch(() => {});
  }, [activeTask, activeView, cancelActivation, loadWorkspace, updateLocation]);

  const toggleInspector = useCallback(() => {
    const next = !inspectorOpen;
    setInspectorOpen(next);
    updateLocation(activeView, activeTask, activeView === "tasks" || activeView === "review" ? activeStage : undefined, next, selectedStudentId, selectedObjectId, calendarSelection, activeView === "review" && reviewMode === "c1" ? selectedC1Target : null);
  }, [activeStage, activeTask, activeView, calendarSelection, inspectorOpen, reviewMode, selectedC1Target, selectedObjectId, selectedStudentId, updateLocation]);

  const focusC1Review = useCallback((target: ReviewTargetRoute) => {
    if (objectNavigationForeground) collapseObjectNavigation();
    cancelActivation();
    setActiveView("review");
    setSelectedTaskKey(null);
    setReviewMode("c1");
    setSelectedC1Target(target);
    setDrawer(null);
    setFileReturnTaskKey(null);
    setTaskDetailTask(null);
    setAgentTask(null);
    setPendingTaskBinding(null);
    updateLocation("review", undefined, undefined, inspectorOpen, null, null, null, target);
    requestAnimationFrame(() => {
      document.getElementById(`edupi-c1-review-${target.kind}-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [cancelActivation, collapseObjectNavigation, inspectorOpen, objectNavigationForeground, updateLocation]);

  const selectStudent = useCallback((student: Record<string, unknown> | null) => {
    if (!student) {
      setSelectedStudentId(null);
      updateLocation(activeView, undefined, undefined, inspectorOpen, null);
      return;
    }
    const index = education?.students.indexOf(student) ?? -1;
    const id = studentRecordKey(student, Math.max(0, index));
    setSelectedStudentId(id);
    updateLocation(activeView, undefined, undefined, inspectorOpen, id);
    if (window.matchMedia("(max-width: 820px)").matches && !effectiveObjectNavigationCollapsed) collapseObjectNavigation();
  }, [activeView, collapseObjectNavigation, education?.students, effectiveObjectNavigationCollapsed, inspectorOpen, updateLocation]);

  const selectObject = useCallback((id: string) => {
    if (id === "review:board" || id.startsWith("review:list:")) setReviewMode("board");
    setSelectedObjectId(id);
    updateLocation(activeView, undefined, undefined, inspectorOpen, selectedStudentId, id);
    if (window.matchMedia("(max-width: 820px)").matches && !effectiveObjectNavigationCollapsed) collapseObjectNavigation();
  }, [activeView, collapseObjectNavigation, effectiveObjectNavigationCollapsed, inspectorOpen, selectedStudentId, updateLocation]);

  const reviewTask = useCallback(async (action: TaskReviewAction, payload: ReviewPayload) => {
    if (!isCurrentWorkspace()) return;
    if (!activeTask?.id || !education) return;
    const candidate = education.workCandidates.find(item => item.taskId === activeTask.id);
    if (!(candidate ? education.capabilities.workCandidateReview.enabled : education.capabilities.taskReview.enabled)) return;
    setReviewBusy(action);
    setReviewMessage(null);
    try {
      if (candidate) {
        if (action === "rollback") throw new Error("请使用修改决定调整审核结果");
        const result = await submitTodayWorkReview({ candidate, decision: action, ...(action === "modify" ? {patch:{title:payload.title,dueAt:payload.dueDate ?? null}} : {}), note:payload.note });
        if (!isCurrentWorkspace()) return;
        commitEducationSnapshot(result.data);
        setReviewMessage(reviewLabels[action]);
        return;
      }
      const response = await fetch(`/api/edupi/tasks/${encodeURIComponent(activeTask.id)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: action,
          expectedRevision: activeTask.revision,
          patch: action === "modify" ? {
            title: payload.title,
            dueDate: payload.dueDate ?? null,
            deliverables: payload.deliverables,
          } : null,
          note: payload.note ?? null,
        }),
      });
      const result = await response.json() as { error?: string; data?: EducationContract | null; receipt?: { status?: string }; refreshPending?: boolean };
      if (!isCurrentWorkspace()) return;
      if (!response.ok) throw new Error(result.error || `审核失败（HTTP ${response.status}）`);
      if (result.data) {
        commitEducationSnapshot(result.data);
        const nextTask = result.data.tasks.find((task) => task.id === activeTask.id);
        if (nextTask) setSelectedTaskKey(taskKey(nextTask));
      } else if (result.refreshPending && result.receipt?.status) refreshCommittedTask(activeTask.id, undefined, activeTask.revision + 1);
      else throw new Error(result.error || "审核结果回读未确认。");
      setReviewMessage(reviewLabels[action]);
    } catch (error) {
      if (!isCurrentWorkspace()) return;
      if (error instanceof TodayWorkReviewError && error.data) commitEducationSnapshot(error.data);
      setReviewMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (isCurrentWorkspace()) setReviewBusy(null);
    }
  }, [activeTask, commitEducationSnapshot, education, isCurrentWorkspace, refreshCommittedTask]);

  const rememberStaged = useCallback((items: MaterialStagingDescriptor[]) => {
    setStagedMaterials((current) => {
      const byId = new Map(current.map((item) => [item.staging_id, item]));
      for (const item of items) byId.set(item.staging_id, item);
      return [...byId.values()].sort((left, right) => left.staging_id.localeCompare(right.staging_id));
    });
  }, []);

  const showStagedMaterials = useCallback((items: MaterialStagingDescriptor[]) => {
    rememberStaged(items);
    selectView("materials");
    setMaterialStagingMessage({ tone: "success", text: `${items.length} 份材料已暂存，请确认类型、学科和班级。` });
  }, [rememberStaged, selectView]);

  const stageBrowserFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    if (materialStagingBusy || educationIntakeBusy) {
      setMaterialStagingMessage({ tone: "error", text: "上一批材料正在处理，请稍候。" });
      return;
    }
    setMaterialStagingBusy(true);
    setMaterialStagingMessage(null);
    try {
      const staged = isTauriDesktop()
        ? await stageDesktopMaterialFiles(files)
        : await stageBrowserMaterialFiles(files);
      showStagedMaterials(staged);
    } catch (error) {
      setMaterialStagingMessage({ tone: "error", text: error instanceof Error ? error.message : "材料暂存失败。" });
    } finally {
      setMaterialStagingBusy(false);
    }
  }, [educationIntakeBusy, materialStagingBusy, showStagedMaterials]);

  const { isDragOver: educationFileDragOver, handleDragEnter: handleEducationFileDragEnter, handleDragOver: handleEducationFileDragOver, handleDragLeave: handleEducationFileDragLeave, handleDrop: handleEducationFileDrop } = useDragDrop((files) => { void stageBrowserFiles(files); });
  const onEducationDragEnterCapture = useCallback((event: ReactDragEvent) => {
    if (!hasDroppedFiles(event)) return;
    event.stopPropagation();
    handleEducationFileDragEnter(event);
  }, [handleEducationFileDragEnter]);
  const onEducationDragOverCapture = useCallback((event: ReactDragEvent) => {
    if (!hasDroppedFiles(event)) return;
    event.stopPropagation();
    handleEducationFileDragOver(event);
  }, [handleEducationFileDragOver]);
  const onEducationDragLeaveCapture = useCallback((event: ReactDragEvent) => {
    if (!hasDroppedFiles(event)) return;
    event.stopPropagation();
    handleEducationFileDragLeave();
  }, [handleEducationFileDragLeave]);
  const onEducationDropCapture = useCallback((event: ReactDragEvent) => {
    if (!hasDroppedFiles(event)) return;
    event.stopPropagation();
    handleEducationFileDrop(event);
  }, [handleEducationFileDrop]);

  const openUpload = useCallback(() => {
    if (materialStagingBusy || educationIntakeBusy) return;
    if (!isTauriDesktop()) {
      materialUploadInputRef.current?.click();
      return;
    }
    setMaterialStagingBusy(true);
    setMaterialStagingMessage(null);
    void selectFilesNative({
      multiple: true,
      title: "选择教学材料",
      filters: [{ name: "教学材料", extensions: ["jpg", "jpeg", "png", "webp", "pdf", "doc", "docx", "ics"] }],
    }).then(async (paths) => {
      if (paths.length === 0) return;
      const staged = await stageDesktopMaterialPaths(paths);
      showStagedMaterials(staged);
    }).catch((error) => {
      setMaterialStagingMessage({ tone: "error", text: error instanceof Error ? error.message : "材料暂存失败。" });
    }).finally(() => setMaterialStagingBusy(false));
  }, [educationIntakeBusy, materialStagingBusy, showStagedMaterials]);

  const removeStagedMaterialEntry = useCallback(async (item: MaterialStagingDescriptor) => {
    if (materialStagingBusy || educationIntakeBusy) {
      setMaterialStagingMessage({ tone: "error", text: "上一批材料正在处理，请稍候。" });
      return;
    }
    setMaterialStagingBusy(true);
    setMaterialStagingMessage(null);
    try {
      const next = isTauriDesktop()
        ? await removeDesktopStagedMaterial(item.staging_id)
        : await removeStagedMaterial(item.staging_id);
      setStagedMaterials(next);
      setMaterialStagingMessage({ tone: "success", text: `${item.original_name} 已从待接入列表移除。` });
    } catch (error) {
      setMaterialStagingMessage({ tone: "error", text: error instanceof Error ? error.message : "移除暂存材料失败。" });
    } finally {
      setMaterialStagingBusy(false);
    }
  }, [educationIntakeBusy, materialStagingBusy]);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    const refresh = () => {
      const current = ++sequence;
      const request = isTauriDesktop() ? listDesktopStagedMaterials() : loadStagedMaterials();
      void request.then((items) => { if (active && current === sequence) setStagedMaterials(items); }).catch(() => {});
    };
    refresh();
    window.addEventListener("edupi-material-staging-changed", refresh);
    return () => { active = false; window.removeEventListener("edupi-material-staging-changed", refresh); };
  }, []);

  const openFile = useCallback((path: string) => {
    setFileReturnTaskKey(null);
    setPreviewPath(path);
    const artifact = education?.generatedArtifacts?.find(file => file.origin === "preparation"
      && `${education.workspace.replace(/[\\/]$/, "")}/${file.relative_path}`.replaceAll("\\", "/") === path.replaceAll("\\", "/"));
    setPreviewArtifact(artifact ? { id: artifact.artifact_id, title: artifact.title } : null);
    setDrawer("file");
  }, [education]);

  useEffect(() => {
    const handleOpenFileEvent = (event: Event) => {
      const targetPath = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (typeof targetPath === "string" && targetPath.trim()) openFile(targetPath);
    };
    window.addEventListener("edupi-open-file", handleOpenFileEvent);
    return () => window.removeEventListener("edupi-open-file", handleOpenFileEvent);
  }, [openFile]);

  const reminderDocumentId = searchParams.get("document");
  useEffect(() => {
    if (!reminderDocumentId || !education) return;
    const document = education.continuity.documents.find(item => item.id === reminderDocumentId);
    if (!document) return;
    openFile(`${education.workspace.replace(/[\\/]$/, "")}/${document.path}`);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("document");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [reminderDocumentId, education, openFile, searchParams, router]);

  const openTaskDetail = useCallback((task: TeacherTask, fromChat = false) => {
    cancelActivation();
    setTaskSessionError(null);
    setDrawer(null);
    setFileReturnTaskKey(null);
    setAgentTask(null);
    setPendingTaskBinding(null);
    setCalendarSelection(null);
    setTaskDetailTask(task);
    updateTaskDetailLocation(taskKey(task), fromChat);
  }, [cancelActivation, updateTaskDetailLocation]);

  const selectQuickEntry = useCallback((item: EduPiQuickEntryItem) => {
    onCloseQuickEntry();
    if (item.kind === "chat") {
      selectView("chat");
      requestAnimationFrame(onFocusAgentChat);
      return;
    }
    if (item.kind === "agent") {
      if (onSendAgentPrompt) {
        onSendAgentPrompt(item.targetKey);
      } else {
        setFileReturnTaskKey(null);
        setAgentTask(null);
        setPendingAgentPromptMode("replace");
        setPendingAgentPrompt(item.targetKey.trim());
        selectView("chat");
      }
      return;
    }
    if (item.kind === "view") {
      if (item.targetKey === "proactive") { onOpenProactive(); return; }
      if (item.targetKey === "reminders") { router.replace("/?edupi=1&module=home&view=chat&reminders=1", { scroll: false }); return; }
      if (item.targetKey === "settings") { onOpenSettings(); return; }
      if (item.targetKey === "context") { setContextOpen(true); return; }
      if (isWorkbenchView(item.targetKey)) selectView(item.targetKey);
      return;
    }
    if (item.kind === "student") {
      const student = education?.students.find((entry, index) => studentRecordKey(entry, index) === item.targetKey);
      if (student) {
        setSelectedStudentId(item.targetKey);
        router.replace(`/?edupi=1&module=students&view=homeroom&student=${encodeURIComponent(item.targetKey)}`, { scroll: false });
      }
      return;
    }
    if (item.kind === "document") {
      const document = education?.continuity.documents.find((entry) => entry.id === item.targetKey);
      if (document && education?.workspace) {
        openFile(`${education.workspace.replace(/[\\/]$/, "")}/${document.path}`);
      }
      return;
    }
    if (item.kind === "task" || item.kind === "artifact") {
      const task = tasks.find((value) => taskKey(value) === item.targetKey);
      if (task) selectTask(task, item.kind === "artifact" ? "artifact" : "brief");
      return;
    }
    const index = education?.calendar.findIndex((event, eventIndex) => calendarQuickEntryKey(event, eventIndex) === item.targetKey) ?? -1;
    const event = index >= 0 ? education?.calendar[index] : null;
    if (!event) return;
    selectCalendarItem({
      kind: "calendar",
      sourceId: event.id,
      date: event.date,
      title: event.name,
      detail: event.notes,
      sourceLabel: event.source === "teacher" ? "教师" : event.source === "official_school_calendar" ? "学校校历" : event.type || "校历",
      statusLabel: calendarQuickEntryStatusLabel(event),
    });
  }, [education, onCloseQuickEntry, onFocusAgentChat, onOpenProactive, onOpenSettings, onSendAgentPrompt, openFile, router, selectCalendarItem, selectTask, selectView, tasks]);

  const openTaskFile = useCallback((path: string) => {
    openFile(path);
    setFileReturnTaskKey(taskDetailTask ? taskKey(taskDetailTask) : null);
    setTaskDetailTask(null);
  }, [openFile, taskDetailTask]);

  const closeTaskDetail = useCallback(() => {
    cancelActivation();
    setTaskSessionError(null);
    setFileReturnTaskKey(null);
    setTaskDetailTask(null);
    updateTaskDetailLocation(null);
  }, [cancelActivation, updateTaskDetailLocation]);

  const createBoardTask = useCallback(async (input: CreateTeacherTaskInput): Promise<CreateTeacherTaskOutcome> => {
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    const capturedHeaders = educationWriteHeaders({ "Content-Type": "application/json" }, education?.cloudScope);
    const headers = input.recurrence ? await desktopApiHeaders(capturedHeaders) : capturedHeaders;
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    const response = await fetch("/api/edupi/tasks", { method: "POST",
      headers,
      body: JSON.stringify(input) });
    const result = await response.json() as { error?: string; taskId?: string; data?: EducationContract | null; refreshPending?: boolean; pendingSync?: boolean; preparation?: { state?: string; error?: string; taskId?: string | null } | null };
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    if (!response.ok) throw new Error(result.error || `任务创建失败（HTTP ${response.status}）`);
    if (response.status === 202 && result.pendingSync) {
      setMaterialStagingMessage({ tone: "success", text: "已保存，待同步。" });
      return { preparationState: null, preparationError: null };
    }
    if (!result.taskId) throw new Error(result.error || "任务创建结果未确认。");
    durableTaskIdsRef.current.add(result.taskId);
    workspaceMinimumApplySequenceRef.current = Math.max(workspaceMinimumApplySequenceRef.current, workspaceLoadSequenceRef.current + 1);
    if (result.data && hasEveryTrackedTask(result.data, durableTaskIdsRef.current)) { durableTaskIdsRef.current.clear(); commitEducationSnapshot(result.data); }
    if (!result.data?.tasks.some((task) => task.id === result.taskId)) refreshCommittedTask(result.taskId);
    if (!input.preparationSource) return { preparationState: null, preparationError: null };
    if (!result.taskId || result.preparation?.taskId !== result.taskId || !["running", "ready"].includes(result.preparation?.state || "")) {
      return { preparationState: "error", preparationError: result.preparation?.error || "请打开任务后重试" };
    }
    if (result.preparation.state === "running") pollBoardPreparation(result.taskId);
    else window.dispatchEvent(new Event("edupi-preparation-updated"));
    return { preparationState: result.preparation.state as "running" | "ready", preparationError: null };
  }, [commitEducationSnapshot, education?.cloudScope, isCurrentWorkspace, pollBoardPreparation, refreshCommittedTask]);

  const moveBoardTask = useCallback(async (task: TeacherTask, stage: CoreTaskBoardStage) => {
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    if (!task.id) throw new Error("任务缺少可写标识。");
    const response = await fetch(`/api/edupi/tasks/${encodeURIComponent(task.id)}`, { method: "PATCH",
      headers: educationWriteHeaders({ "Content-Type": "application/json" }, education?.cloudScope),
      body: JSON.stringify({ stage, expectedRevision: task.boardRevision, note: null }) });
    const result = await response.json() as { error?: string; data?: EducationContract | null; receipt?: { status?: string }; refreshPending?: boolean; pendingSync?: boolean };
    if (!isCurrentWorkspace()) return;
    if (!response.ok) throw new Error(result.error || `任务移动失败（HTTP ${response.status}）`);
    if (response.status === 202 && result.pendingSync) {
      setMaterialStagingMessage({ tone: "success", text: "已保存，待同步。" });
    } else if (result.data) commitEducationSnapshot(result.data);
    else if (result.refreshPending && result.receipt?.status === "modified") refreshCommittedTask(task.id, task.boardRevision + 1);
    else throw new Error(result.error || "任务阶段回读未确认。");
  }, [commitEducationSnapshot, education?.cloudScope, isCurrentWorkspace, refreshCommittedTask]);

  const updateRecurringTask = useCallback(async (task: TeacherTask, patch: { title: string; dueDate: string; deliverables: string[] }) => {
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    if (!task.id || !task.recurrence) throw new Error("周期任务不可用。");
    const response = await fetch(`/api/edupi/tasks/${encodeURIComponent(task.id)}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "modify", expectedRevision: task.revision, patch, note: null }),
    });
    const result = await response.json() as { error?: string; data?: EducationContract | null; receipt?: { status?: string }; refreshPending?: boolean };
    if (!isCurrentWorkspace()) return;
    if (!response.ok) throw new Error(result.error || `修改失败（HTTP ${response.status}）`);
    if (result.data) commitEducationSnapshot(result.data);
    else if (result.refreshPending && result.receipt?.status === "modified") refreshCommittedTask(task.id, undefined, task.revision + 1);
    else throw new Error(result.error || "修改结果回读未确认。");
  }, [commitEducationSnapshot, isCurrentWorkspace, refreshCommittedTask]);

  const reactivateRecurringTask = useCallback(async (task: TeacherTask) => {
    if (!isCurrentWorkspace()) throw new DOMException("工作区已改变。", "AbortError");
    if (!task.id || !task.recurrence || (task.status !== "hold" && task.status !== "rejected")) throw new Error("周期任务不可恢复。");
    const response = await fetch(`/api/edupi/tasks/${encodeURIComponent(task.id)}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "accept", expectedRevision: task.revision, note: null }),
    });
    const result = await response.json() as { error?: string; data?: EducationContract | null; receipt?: { status?: string }; refreshPending?: boolean };
    if (!isCurrentWorkspace()) return;
    if (!response.ok) throw new Error(result.error || `重新接受失败（HTTP ${response.status}）`);
    if (result.data) commitEducationSnapshot(result.data);
    else if (result.refreshPending && result.receipt?.status === "accepted") refreshCommittedTask(task.id, undefined, task.revision + 1);
    else throw new Error(result.error || "重新接受结果回读未确认。");
  }, [commitEducationSnapshot, isCurrentWorkspace, refreshCommittedTask]);

  const deleteEntity = useCallback(async (kind: EducationEntityDeleteKind, id: string, label: string): Promise<boolean> => {
    if (!isCurrentWorkspace()) return false;
    const key = `${kind}:${id}`;
    if (deleteBusy || !education?.capabilities.entityDelete.enabled || !education.capabilities.entityDelete.targetKinds.includes(kind)) return false;
    if (deleteResolver.current) return false;
    const confirmed=await new Promise<boolean>(resolve=>{deleteResolver.current=resolve;setDeleteLabel(label);});
    if (!confirmed || !isCurrentWorkspace()) return false;
    setDeleteBusy(key);
    setMaterialStagingMessage({ tone: "success", text: "删除中…" });
    try {
      const result = await deleteEducationEntity(kind, id);
      if (!isCurrentWorkspace()) return false;
      if (kind === "task") { stopTaskTracking(id); closeTaskDetail(); setSelectedTaskKey(null); }
      commitEducationSnapshot(education && result.data.workspaceResourcesUnavailable
        ? preserveUnavailableWorkspaceResources(education, result.data, { removedMaterialId: kind === "material" ? result.target.id : null })
        : result.data);
      if ((kind === "calendar" || kind === "timetable") && calendarSelectionRef.current?.kind === kind && calendarSelectionRef.current.sourceId === id) selectCalendarItem(null);
      if (kind === "student") setSelectedStudentId(null);
      setMaterialStagingMessage({ tone: "success", text: `已删除：${label}` });
      return true;
    } catch (error) {
      if (!isCurrentWorkspace()) return false;
      if (error instanceof Error && "code" in error && error.code === "pending_sync") {
        setMaterialStagingMessage({ tone: "success", text: error.message });
        return false;
      }
      setMaterialStagingMessage({ tone: "error", text: error instanceof Error ? error.message : "删除失败" });
      throw error;
    } finally {
      if (isCurrentWorkspace()) setDeleteBusy(null);
    }
  }, [closeTaskDetail, commitEducationSnapshot, deleteBusy, education, isCurrentWorkspace, selectCalendarItem, stopTaskTracking]);

  const closeDrawer = useCallback((restoreTask = true) => {
    const returnTask = restoreTask && drawer === "file" && fileReturnTaskKey
      ? tasks.find((task) => taskKey(task) === fileReturnTaskKey) || null
      : null;
    cancelActivation();
    setDrawer(null);
    setFileReturnTaskKey(null);
    setTaskDetailTask(returnTask);
    setAgentTask(null);
    setPendingTaskBinding(null);
  }, [cancelActivation, drawer, fileReturnTaskKey, tasks]);

  const activateAgent = useCallback((task: TeacherTask, view: "tasks" | "review", stage: TaskStage) => {
    if (taskSessionOpeningRef.current) return;
    if (!task.id || !education) {
      setFileReturnTaskKey(null);
      setTaskDetailTask(null);
      updateTaskDetailLocation(null);
      setAgentTask(task || null);
      setDrawer("agent");
      return;
    }
    const binding = education.taskSessions[task.id];
    const reusableSessionId = binding && binding.status !== "missing" ? binding.sessionId : null;
    const prompt = [
      `教学任务：${task.title}`,
      `任务 ID：${task.id}`,
      `来源：${taskSourceLabel(task)}`,
      `截止：${task.dueDate || "日期待确认"}`,
    ].join("\n");
    taskSessionOpeningRef.current = true;
    const request = activationRequestsRef.current.begin();
    setTaskSessionBusy(true);
    setTaskSessionError(null);
    void onActivateAgentSession({ taskId: task.id, sessionId: reusableSessionId, cwd: education.workspace, view, stage, signal: request.signal })
      .then((mode) => {
        if (!activationRequestsRef.current.isCurrent(request)) return;
        setTaskDetailTask(null);
        setAgentTask(task);
        setPendingTaskBinding(mode === "new" ? { taskId: task.id!, previousSessionId: activeAgentSessionId } : null);
        setPendingAgentPromptMode("replace");
        setPendingAgentPrompt(prompt);
        setFileReturnTaskKey(null);
        setDrawer("agent");
      })
      .catch((error) => {
        if (!activationRequestsRef.current.isCurrent(request) || (error instanceof DOMException && error.name === "AbortError")) return;
        setTaskSessionError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!activationRequestsRef.current.isCurrent(request)) return;
        taskSessionOpeningRef.current = false;
        setTaskSessionBusy(false);
      });
  }, [activeAgentSessionId, education, onActivateAgentSession, updateTaskDetailLocation]);

  const openAgentForTask = useCallback((task: TeacherTask) => {
    activateAgent(task, "tasks", "run");
  }, [activateAgent]);

  const openAgent = useCallback(() => {
    const task = activeView === "tasks" || activeView === "review" ? activeTask : undefined;
    if (!task) {
      setFileReturnTaskKey(null);
      setAgentTask(null);
      setDrawer("agent");
      return;
    }
    const activation = { view: (activeView === "review" ? "review" : "tasks") as "tasks" | "review", stage: activeStage };
    activateAgent(task, activation.view, activation.stage);
  }, [activeStage, activeTask, activeView, activateAgent]);

  const startAgent = useCallback((prompt: string, mode: AgentPromptMode = "teacher") => {
    setFileReturnTaskKey(null);
    setAgentTask(null);
    setPendingAgentPromptMode(mode);
    setPendingAgentPrompt(mode === "replace" || mode === "teacher" ? prompt.trim() : [
      prompt.trim(),
      "",
      `教学上下文：${teacherContextLabel}`,
      "边界：仅在教师内部处理，保留来源，不外发；写回事实或产物前等待教师确认。",
    ].join("\n"));
    if (mode === "replace") {
      selectView("chat");
      return;
    }
    setDrawer("agent");
  }, [selectView, teacherContextLabel]);

  useEffect(() => {
    if (!pendingTaskBinding || !activeAgentSessionId || activeAgentSessionId === pendingTaskBinding.previousSessionId) return;
    const controller = new AbortController();
    setTaskSessionBusy(true);
    void fetch(`/api/edupi/tasks/${encodeURIComponent(pendingTaskBinding.taskId)}/session`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: activeAgentSessionId }),
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as { error?: string; data?: EducationContract };
      if (controller.signal.aborted || !isCurrentWorkspace()) return;
      if (!response.ok) throw new Error(result.error || `任务会话绑定失败（HTTP ${response.status}）`);
      if (result.data) commitEducationSnapshot(result.data);
      setPendingTaskBinding(null);
    }).catch((error) => {
      if (!isCurrentWorkspace()) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setTaskSessionError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      if (!controller.signal.aborted && isCurrentWorkspace()) setTaskSessionBusy(false);
    });
    return () => controller.abort();
  }, [activeAgentSessionId, commitEducationSnapshot, isCurrentWorkspace, pendingTaskBinding]);

  useEffect(() => {
    if (drawer !== "agent" || (routeView !== "tasks" && routeView !== "review") || pendingTaskBinding || !agentTask?.id || !activeAgentSessionId || !education) return;
    if (requestedTaskKey !== taskKey(agentTask)) return;
    const binding = education.taskSessions[agentTask.id];
    if (binding && binding.sessionId !== activeAgentSessionId) {
      setPendingTaskBinding({ taskId: agentTask.id, previousSessionId: binding.sessionId });
    }
  }, [activeAgentSessionId, agentTask, drawer, education, pendingTaskBinding, requestedTaskKey, routeView]);

  useEffect(() => {
    if (!pendingAgentPrompt || (drawer !== "agent" && activeView !== "chat")) return;
    const mode = pendingAgentPromptMode;
    const frame = requestAnimationFrame(() => {
      if (mode === "teacher") onPrepareTeacherDraft(pendingAgentPrompt);
      else if (mode === "replace") onReplaceAgentPrompt(pendingAgentPrompt);
      else onPrepareAgentPrompt(pendingAgentPrompt);
      setPendingAgentPrompt(null);
      setPendingAgentPromptMode("teacher");
    });
    return () => cancelAnimationFrame(frame);
  }, [activeView, drawer, onPrepareAgentPrompt, onReplaceAgentPrompt, onPrepareTeacherDraft, pendingAgentPrompt, pendingAgentPromptMode]);

  const workspaceReady = !shouldShowBlockingEducationLoad(education);
  const sidebarWidth = chatSidebarResizer?.width ?? SIDEBAR_DEFAULT_WIDTH;
  const chatDetailsFit = chatBodyWidth >= sidebarWidth + DESKTOP_CHAT_MIN_WIDTH + TEACHER_TASK_PANEL_WIDTH;
  useLayoutEffect(() => {
    const body = chatBodyRef.current;
    if (!body || !workspaceReady) return;
    const measure = () => {
      setChatBodyWidth(body.clientWidth);
      onChatLayoutChange?.();
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(body);
    return () => observer?.disconnect();
  }, [activeView, chatDetailsFit, navigationRail.collapsed, onChatLayoutChange, workspaceReady]);

  if (!workspaceReady || !education) {
    return <section className={`edupi-teacher-shell is-loading${desktopChrome.isDesktop ? " has-desktop-drag-region" : ""}`}>{desktopChrome.isDesktop ? <div className="edupi-window-drag-region" {...desktopChrome.dragRegionProps}><WindowControls /></div> : null}<div className="edupi-workbench-loading" role={loadError ? "alert" : "status"}><span>π</span><strong>{loadError || "正在读取教育工作区"}</strong>{loadError ? <div><button type="button" onClick={retryLoadWorkspace}>重试</button><button type="button" onClick={onOpenAdmin}>打开设置</button></div> : null}</div></section>;
  }

  const taskStage = activeStage;
  const inspectorAvailable = (activeView === "tasks" || activeView === "review") && Boolean(activeTask);
  const objectSiderAvailable = activeView !== "dashboard" && activeView !== "chat" && activeView !== "workspace";
  const showObjectSider = objectSiderAvailable && !effectiveObjectNavigationCollapsed;
  const showingReminders = activeView === "chat" && searchParams.get("reminders") === "1";
  const taskDetail = taskDetailTask ? tasks.find((task) => taskKey(task) === taskKey(taskDetailTask)) || taskDetailTask : null;
  const currentAgentTask = agentTask ? tasks.find((task) => taskKey(task) === taskKey(agentTask)) || agentTask : null;
  const sessionTask = activeAgentSessionId ? tasks.find(task => task.id && education.taskSessions[task.id]?.sessionId === activeAgentSessionId) : undefined;
  const chatTask = drawer === "agent" && currentAgentTask && currentAgentTask.id !== sessionTask?.id ? undefined : sessionTask;
  const chatWorkCase = chatTask ? workCaseForTask(education, chatTask.id) : null;
  const chatTaskInfo: EduPiTaskRunInfo | null = chatTask && activeAgentSessionId ? {
    sessionId: activeAgentSessionId,
    task: chatTask,
    workCase: chatWorkCase,
    artifacts: taskPreparedArtifacts(chatTask, chatWorkCase, education.generatedArtifacts, education.workspace),
    unavailable: Boolean(loadError),
    artifactsUnavailable: Boolean(education.workspaceResourcesUnavailable),
    onOpen: () => openTaskDetail(chatTask, true),
  } : null;
  const dockedDetails = widePanel && chatDetailsFit && activeView === "chat" && !showingReminders;
  const hasTaskPane = dockedDetails && Boolean(taskDetail || drawer === "file");
  const detailReviewable = taskDetail && !loadError && isTaskReviewable(taskDetail, workCaseForTask(education, taskDetail.id))
    && (education.workCandidates.some(item => item.taskId === taskDetail.id) ? education.capabilities.workCandidateReview : education.capabilities.taskReview).enabled;
  const bodyControlCount = Number(Boolean(loadError)) + Number(inspectorAvailable);
  const studentDetailOpen = studentDetailSelected;
  const detailSurfaceOpen = Boolean(drawer || taskDetail || calendarSelection || studentDetailOpen || (activeView === "materials" && materialItemRoute(selectedObjectId)));
  const bodyControlsVisible = bodyControlCount > 0 && !detailSurfaceOpen;
  const bodyControlStyle = bodyControlsVisible ? { "--edupi-body-controls-width": `${bodyControlCount * 36}px` } as CSSProperties : undefined;
  return (
    <section
      key={workspaceScopeVersion}
      className={`edupi-teacher-shell${navigationRail.collapsed ? " is-navigation-collapsed" : ""}${desktopChrome.isDesktop ? " has-desktop-drag-region" : ""}`}
      data-view={activeView}
      aria-busy={loading ? true : undefined}
      onDragEnterCapture={onEducationDragEnterCapture}
      onDragOverCapture={onEducationDragOverCapture}
      onDragLeaveCapture={onEducationDragLeaveCapture}
      onDropCapture={onEducationDropCapture}
    >
      {desktopChrome.isDesktop ? <div className="edupi-window-drag-region" {...desktopChrome.dragRegionProps}><WindowControls /></div> : null}
      {educationFileDragOver ? <div className="edupi-global-material-drop" role="status" aria-live="polite"><strong>放入 EduPi</strong><span>松开后识别材料、日程与课表</span></div> : null}
      <EduPiNavigationRail activeView={activeView} pendingReviewCount={pendingCount + c1PendingCount + factPendingCount + teacherContextPendingCount} runningAgentCount={runningAgentCount} memoryCount={education.continuity.memories.filter((memory) => memory.state === "active" && isUserFacingMemory(memory)).length} workspaceLabel={context?.school || context?.name || "教师工作区"} collapsed={navigationRail.collapsed} onSelect={selectView} onOpenAdmin={onOpenAdmin} onOpenSettings={onOpenSettings} onOpenProactive={onOpenProactive} onOpenGuide={onOpenGuide} onOpenPhoneControl={onOpenPhoneControl} onOpenQuickEntry={onOpenQuickEntry} onCollapse={navigationRail.toggle} />
      <div className="edupi-teacher-app">
        <div ref={chatBodyRef} className={`edupi-teacher-body${activeView === "chat" ? " is-chat" : ""}${showingReminders ? " is-reminders" : ""}${bodyControlsVisible ? " has-body-controls" : ""}${detailSurfaceOpen ? " has-detail-surface" : ""}${objectSiderAvailable ? " has-object-sider" : ""}${objectSiderAvailable && effectiveObjectNavigationCollapsed ? " is-object-sider-collapsed" : ""}${inspectorAvailable && inspectorOpen ? " has-inspector" : ""}${hasTaskPane ? " has-task-pane" : ""}`} style={bodyControlStyle}>
          {bodyControlsVisible ? <div className="edupi-teacher-body__controls">{loadError ? <button className="edupi-teacher-body__icon-button" type="button" onClick={retryLoadWorkspace} aria-label="重试读取工作区" title={`重试读取工作区：${loadError}`}><RetryWorkspaceIcon /></button> : null}{inspectorAvailable ? <button className={`edupi-teacher-body__icon-button${inspectorOpen ? " is-open" : ""}`} type="button" onClick={toggleInspector} aria-label={inspectorOpen ? "收起检查" : "打开检查"} title={inspectorOpen ? "收起检查" : "打开检查"} aria-pressed={inspectorOpen}><InspectorIcon /></button> : null}</div> : null}
          {objectSiderAvailable ? <EduPiObjectSider foreground={objectNavigationForeground} hidden={!showObjectSider} containerRef={objectNavigationRef} collapseButtonRef={objectNavigationCollapseRef} view={activeView} data={education} context={context} memoryScopes={memoryScopes} teachingSkills={teachingSkills} query={query} onQuery={updateQuery} selectedStudentId={selectedStudentId} onStudent={selectStudent} selectedObjectId={selectedObjectId} onObject={selectObject} onNavigate={selectView} selectedTaskKey={activeTask ? taskKey(activeTask) : null} onTask={selectTask} onReviewTarget={focusC1Review} selectedCalendarSourceId={calendarSelection?.sourceId ?? null} onCalendarItem={selectCalendarItem} onUpload={openUpload} onCollapse={collapseObjectNavigation} /> : null}
          <EduPiChatSidebarFrame active={activeView === "chat" && !showingReminders} narrow={narrowObjectNavigation} scope={JSON.stringify([education.workspace, objectNavigationModalScope, chatSidebarSuspended])} sidebar={chatSidebar} resizer={chatSidebarResizer} onFocusChat={onFocusAgentChat}>
          <div ref={objectNavigationMainRef} inert={objectNavigationForeground} className={`edupi-teacher-main${activeView === "chat" ? " is-chat" : ""}`}>
            {objectSiderAvailable && effectiveObjectNavigationCollapsed ? <EduPiObjectNavigationRestore rootRef={objectNavigationMainRef} buttonRef={objectNavigationRestoreRef} view={activeView} onExpand={expandObjectNavigation} onReady={focusObjectNavigation} /> : null}
            <EduPiTaskRunContext.Provider value={chatTaskInfo}>
              <EduPiPersistentChatHost mode={showingReminders ? "hidden" : drawer === "agent" ? "drawer" : activeView === "chat" ? "main" : "hidden"} task={drawer === "agent" ? currentAgentTask : null} onClose={closeDrawer} onPreparePrompt={onPrepareAgentPrompt}>{chatPanel}</EduPiPersistentChatHost>
            </EduPiTaskRunContext.Provider>
            {showingReminders ? <div className="edupi-reminder-surface">{reminderPanel}</div> : null}
            {activeView === "review" ? <div className="edupi-review-surface">
            {reviewMode === "board" ? <EduPiReviewBoard data={education} query={query} selectedObjectId={selectedObjectId} onObject={selectObject} onTask={(task) => selectTask(task, "review")} onReviewTarget={focusC1Review} onEducation={commitEducationSnapshot} reviewer={context?.name || "teacher"} /> : null}
            {reviewMode === "task" && activeTask ? <section className="edupi-c1-review-task-bridge"><div className="edupi-c1-review-task-bridge__heading"><h2>任务审核</h2><span>{pendingCount} 项</span></div><EduPiTaskWorkspace workReview={activeWorkReview} workCandidate={education.workCandidates.find(item => item.taskId === activeTask.id) ?? null} files={education.generatedArtifacts} artifactsUnavailable={education.workspaceResourcesUnavailable} task={activeTask} workCase={workCaseForTask(education, activeTask.id)} stage={taskStage} workspace={education.workspace} context={context} reviewEnabled={(activeWorkReview ? education.capabilities.workCandidateReview : education.capabilities.taskReview).enabled} reviewReason={(activeWorkReview ? education.capabilities.workCandidateReview : education.capabilities.taskReview).reason} reviewBusy={reviewBusy} reviewMessage={reviewMessage} agentSession={activeTask.id ? education.taskSessions[activeTask.id] ?? null : null} taskSessionBusy={taskSessionBusy} taskSessionError={taskSessionError} onStage={selectStage} onReview={reviewTask} onOpenAgent={openAgent} onOpenFile={openFile} /></section> : null}
            {reviewMode === "c1" ? <EduPiC1Review data={education} reviewerId={context?.name || "teacher"} onRefresh={async () => { await loadWorkspace(); }} query={query} selectedTarget={selectedC1Target} /> : null}
            {reviewMode === "task" && !activeTask ? <section className="edupi-c1-review-task-empty"><span>任务审核</span><strong>暂无待审核任务</strong></section> : null}
            </div> : null}
            {activeView === "tasks" && activeTask ? <EduPiTaskWorkspace workReview={activeWorkReview} workCandidate={education.workCandidates.find(item => item.taskId === activeTask.id) ?? null} files={education.generatedArtifacts} artifactsUnavailable={education.workspaceResourcesUnavailable} task={activeTask} workCase={workCaseForTask(education, activeTask.id)} stage={taskStage} workspace={education.workspace} context={context} reviewEnabled={(activeWorkReview ? education.capabilities.workCandidateReview : education.capabilities.taskReview).enabled} reviewReason={(activeWorkReview ? education.capabilities.workCandidateReview : education.capabilities.taskReview).reason} reviewBusy={reviewBusy} reviewMessage={reviewMessage} agentSession={activeTask.id ? education.taskSessions[activeTask.id] ?? null : null} taskSessionBusy={taskSessionBusy} taskSessionError={taskSessionError} onStage={selectStage} onReview={reviewTask} onOpenAgent={openAgent} onOpenFile={openFile} /> : null}
            {activeView === "tasks" && !activeTask ? <main className="edupi-module-workspace"><header className="edupi-module-heading"><div><h1>暂无任务</h1></div><button type="button" onClick={openUpload}>上传材料</button></header></main> : null}
            {activeView !== "chat" && activeView !== "tasks" && activeView !== "review" ? <EduPiWorkspaceViews view={activeView} data={education} context={context} memoryScopes={memoryScopes} teachingSkills={teachingSkills} kernelState={kernelState} query={query} selectedStudentId={selectedStudentId} selectedObjectId={selectedObjectId} runningAgentCount={runningAgentCount} stagedMaterials={stagedMaterials} stagingBusy={materialStagingBusy || educationIntakeBusy} intakeBusy={educationIntakeBusy} stagingMessage={materialStagingMessage ? { text: materialStagingMessage.text, tone: materialStagingMessage.tone } : null} calendarSelection={calendarSelection} onCalendarSelection={selectCalendarItem} onTask={selectTask} onTaskDetail={openTaskDetail} onEducation={commitEducationSnapshot} onStudent={selectStudent} onObject={selectObject} onNavigate={selectView} onUpload={openUpload} onIntakeMaterial={intakeStagedMaterial} onRemoveStagedMaterial={removeStagedMaterialEntry} onImportCalendar={importCalendarEvent} onImportTimetable={importTimetableSlot} onOpenContext={() => setContextOpen(true)} onOpenQuickEntry={onOpenQuickEntry} onNewConversation={() => onNewConversation(education.workspace)} onOpenAdmin={onOpenAdmin} onOpenFile={openFile} onStartAgent={(prompt, mode) => startAgent(prompt, mode)} onSendAgent={onSendAgentPrompt} onTeachingSkills={setTeachingSkills} onCreateTask={createBoardTask} onMoveTask={moveBoardTask} onDeleteEntity={deleteEntity} onReviewTarget={focusC1Review} /> : null}
          </div>
          </EduPiChatSidebarFrame>
          {inspectorAvailable ? <EduPiInspector open={inspectorOpen} data={education} task={activeTask} onClose={toggleInspector} onOpenAgent={openAgent} onStage={selectStage} /> : null}
      {taskDetail ? <EduPiTaskDetailDrawer task={taskDetail} workCase={workCaseForTask(education, taskDetail.id)} files={education.generatedArtifacts} workspace={education.workspace} docked={dockedDetails} focusSuspended={chatPreviewForeground} unavailable={Boolean(loadError)} artifactsUnavailable={education.workspaceResourcesUnavailable} onClose={closeTaskDetail} onOpenFile={openTaskFile} onOpenTask={selectTask} onReview={detailReviewable ? () => selectTask(taskDetail, "review") : undefined} onOpenAgent={openAgentForTask} onDelete={(task) => { if (task.id) void deleteEntity("task", task.id, task.title).catch(() => {}); }} onRecurringStage={moveBoardTask} onUpdateRecurring={updateRecurringTask} onReactivateRecurring={reactivateRecurringTask} deleteBusy={deleteBusy === `task:${taskDetail.id}`} agentBusy={taskSessionBusy} agentError={taskSessionError ? "会话暂不可用，请重试" : null} /> : null}
      {drawer === "file" ? <FileWorkspaceDrawer kind="file" docked={dockedDetails} focusSuspended={chatPreviewForeground} onBack={fileReturnTaskKey ? () => closeDrawer(true) : undefined} task={activeView === "tasks" || activeView === "review" ? activeTask : undefined} filePath={previewPath} fileTitle={education?.generatedArtifacts?.find(file => file.artifact_id === previewArtifactId || previewPath?.replaceAll("\\", "/").endsWith(`/${file.relative_path.replaceAll("\\", "/")}`))?.title || previewArtifact?.title || education?.teacherMaterials?.find(file => previewPath?.replaceAll("\\", "/").endsWith(`/${file.relative_path.replaceAll("\\", "/")}`))?.title} filePanel={previewPath ? <EduPiArtifactUsageContext.Provider value={previewUsageTarget ? { target: previewUsageTarget, filePath: previewPath } : null}>{previewArtifactId ? <EduPiPreparationArtifactEditor
        key={previewArtifactId}
        artifactId={previewArtifactId}
        workspace={education.workspace}
        preview={value => renderFilePreview(`${education!.workspace.replace(/[\\/]$/, "")}/${value.relative_path}`)}
        onSaved={value => { setPreviewPath(`${education!.workspace.replace(/[\\/]$/, "")}/${value.relative_path}`); window.dispatchEvent(new Event("edupi-preparation-updated")); }}
        onAgent={prompt => { closeDrawer(false); startAgent(prompt, "replace"); }}
      /> : renderFilePreview(previewPath)}</EduPiArtifactUsageContext.Provider> : null} onClose={() => { closeDrawer(false); closeTaskDetail(); }} onPreparePrompt={onPrepareAgentPrompt} /> : null}
        </div>
      </div>
      <EduPiQuickEntry open={quickEntryOpen} education={education} onClose={onCloseQuickEntry} onSelect={selectQuickEntry} />
      {deleteLabel ? <EduPiDeleteConfirmation label={deleteLabel} onResolve={resolveDeleteConfirmation} /> : null}
      <input ref={materialUploadInputRef} type="file" multiple hidden accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.ics" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void stageBrowserFiles(files); }} />
      {materialStagingMessage && activeView !== "materials" ? <div className={`edupi-material-staging-toast is-${materialStagingMessage.tone}`} role={materialStagingMessage.tone === "error" ? "alert" : "status"} aria-live="polite"><span>{materialStagingMessage.text}</span>{materialStagingMessage.sticky ? <button type="button" onClick={() => setMaterialStagingMessage(null)} aria-label="关闭提示" title="关闭提示">×</button> : null}</div> : null}
      {contextOpen ? <div className="edupi-context-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !contextBusy) setContextOpen(false); }}><div ref={contextModalRef} className="edupi-context-modal__panel" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="edupi-context-editor-title"><button data-autofocus type="button" className="edupi-context-modal__close" disabled={contextBusy} onClick={() => { if (!contextBusy) setContextOpen(false); }} aria-label="关闭教育上下文">×</button><EduPiContextEditor initial={context} candidate={education?.teacherContextCandidates[0] ?? null} capability={education?.capabilities.teacherContextReview ?? null} history={education?.teacherContextReviewHistory ?? []} onBusyChange={setContextBusy} onClose={() => { if (!contextBusy) setContextOpen(false); }} onReviewed={async () => await loadWorkspace() ?? education} onAgentRequest={(prompt) => { if (!contextBusy) { setContextOpen(false); startAgent(prompt, "replace"); } }} /></div></div> : null}
    </section>
  );
}
