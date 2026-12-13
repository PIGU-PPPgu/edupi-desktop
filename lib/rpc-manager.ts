import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { createAgentSessionFromServices, createAgentSessionRuntime, createAgentSessionServices, createBashToolDefinition, defineTool, getAgentDir, initTheme, SessionManager, Theme, type AgentSessionRuntime, type CreateAgentSessionRuntimeFactory } from "@earendil-works/pi-coding-agent";
import { KeybindingsManager as TuiKeybindingsManager, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import { createHash, randomUUID } from "crypto";
import { isDeepStrictEqual } from "node:util";
import { existsSync, realpathSync } from "fs";
import { resolve } from "path";
import { validateAgentImages } from "./image-attachments";
import { invalidateModelsCache } from "./models-cache";
import { resolveVisibleModels, selectInitialModelScope } from "./model-scope";
import { extractTextContent } from "./session-scan";
import { cacheSessionPath, invalidateSessionListCache } from "./session-reader";
import { getProjectTrustStatus, projectTrustReloadOptions } from "./project-trust";
import { persistExplicitStartupPreferences } from "./startup-preferences";
import type { ExtensionFactory, LoadExtensionsResult, SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import { PRODUCT_NAME } from "./branding";
import type { AgentSessionLike, ExtensionUiContextLike, ToolInfo } from "./pi-types";
import type { ExtensionUiRequest, ExtensionUiResponse, ExtensionWidgetItem } from "./types";
import { createHeadlessCustomUiTui, DEFAULT_CUSTOM_UI_COLUMNS } from "./custom-ui-terminal";
import { builtinEducationSkillPaths, EDUPI_CODE_ROOT, EDUPI_ROOT, extensionPaths, prepareEducationResources } from "./edupi-runtime";
import { isSafeModeEnabled, safeModeResourceOptions } from "./safe-mode";
import { recordStartupDiagnostic } from "./desktop-diagnostics";
import { abandonPreparedQueueRecovery, acknowledgeQueueRecovery, clearQueueRecoverably } from "./queue-recovery-server";
import { createEduPiAppControlTool } from "./edupi-desktop-tool";
import { createEduPiTaskTool } from "./edupi-task-tool";
import { createEduPiClassroomTool } from "./edupi-classroom-tool";
import { createEduPiUpdateTaskTool } from "./edupi-update-task-tool";
import { createEduPiPresentationTool } from "./edupi-presentation-tool";
import { createEduPiDocumentTool } from "./edupi-document-tool";
import { createPreparationArtifactTool } from "./edupi-preparation-artifact-tool";
import { generatedArtifactsRequest, nativeToolArtifactPath, snapshotGeneratedFiles, writtenToolArtifactPath } from "./edupi-generated-artifacts";
import { createStudentEventTool } from "./edupi-student-event-tool";
import { createMemoryWriteTool } from "./edupi-memory-write-tool";
import { createEduPiCalendarTools } from "./edupi-calendar-tool";
import { createMemoryForgetTool } from "./edupi-memory-forget-tool";
import { createPrepareTaskTool } from "./edupi-prepare-task-tool";
import type { DesktopControlInput } from "./edupi-desktop-control";
import { createEduPiComputerUseTool } from "./edupi-computer-tool";
import { createEduPiWorkflowTool } from "./edupi-workflow-tool";
import { createEduPiQrTool, createEduPiShowImageTool } from "./edupi-visual-tool";
import { createZhixueLoginGuard } from "./edupi-login-guard";
import { createEduPiMutationGuard } from "./edupi-mutation-guard";
import { createEduPiZhixueTools } from "./edupi-zhixue-bridge";
import { createEduPiQuestionBankTools } from "./edupi-question-bank-tools";
import { createWorkflowReadTools } from "./edupi-workflow-read-tools";
import { matchingCapturedUserEntry, workflowChildPromptAllowed } from "./edupi-workflow-admission";
import { parseComputerUseBridgeResult, type ComputerUseBridgeResult, type ComputerUseInput } from "./edupi-computer-use";
import { createDesktopSafeBashOperations, quarantineUnmanagedOpenConnectorEnvironment, redactDesktopSpawnContext } from "./desktop-shell-security";
import { createEduPiTeacherContextAppendSystemPromptOverride } from "./edupi-teacher-context-prompt";
import {
  applyL5StylePromptBlock,
  getL5SkillResourceEpoch,
  readL5StylePromptSnippetReadOnly,
  resolveL5CrystallizedSkillsDir,
} from "./edupi-l5-daemon-supervisor";
import { withEducationModel } from "./edupi-model-context";
import { ensureLoopbackModelAuth } from "./loopback-model-auth";
import { PRESET_DEFAULT, PRESET_FULL, type PermissionMode } from "./tool-presets";
import { createRpcResourceLoader, rpcResourceOptions, type RpcToolMode } from "./rpc-resource-loader";
import { readSessionToolNames, saveSessionToolNames } from "./session-tool-preferences";
import { persistInitialPiSessionFile } from "./pi-session-first-file";
import { eduPiDirectPromptGate } from "./edupi-direct-prompt-gate";
import { createEduPiMemoryRecallAccess, type EduPiMemoryRecallAccess } from "./edupi-memory-recall-access";
import { inspectEduPiPromptSession } from "./edupi-prompt-reconciliation";
import { CORE_RECALL_ANSWER_MESSAGE } from "./edupi-recall-answer";

const CORE_CAPTURED_PROMPT = Symbol("edupi-core-captured-prompt");
const CORE_CAPTURED_RECALL_PROMPT = Symbol("edupi-core-captured-recall-prompt");
const WORKFLOW_CHILD_PROMPT = Symbol("edupi-workflow-child-prompt");

// The legacy HTTP adapter is intentionally not a production authority. Until
// Core owns one-shot grants and receipts, do not retain connector credentials in
// the server environment where extensions or same-user child processes could
// recover them.
quarantineUnmanagedOpenConnectorEnvironment();

// ============================================================================
// Types
// ============================================================================

export interface AgentEvent {
  type: string;
  [key: string]: unknown;
}

type EventListener = (event: AgentEvent) => void;

type PendingUiResponse = {
  resolve: (response: ExtensionUiResponse) => void;
  cancel: () => void;
};

type CustomUiComponent = {
  render: (width: number) => string[];
  handleInput?: (data: string) => void;
  dispose?: () => void;
  invalidate?: () => void;
};

type ActiveCustomUi = {
  component: CustomUiComponent;
  width: number;
  resolve: (value: unknown) => void;
  settled: boolean;
};

type ExtensionUiRequestBody = Record<string, unknown> & {
  method: ExtensionUiRequest["method"];
  timeout?: number;
  expiresAt?: number;
};

type ExtensionCommandContextActionsLike = {
  waitForIdle: () => Promise<void>;
  newSession: () => Promise<{ cancelled: boolean }>;
  fork: () => Promise<{ cancelled: boolean }>;
  navigateTree: (targetId: string, options?: { summarize?: boolean }) => Promise<{ cancelled: boolean }>;
  switchSession: () => Promise<{ cancelled: boolean }>;
  reload: () => Promise<void>;
};

type ExtensionBindingOptions = {
  forceEmptySystemPrompt?: boolean;
};

const RUNNING_STATE_EVENT_TYPES = new Set([
  "agent_start",
  "agent_end",
  "agent_settled",
  "auto_compaction_start",
  "auto_compaction_end",
  "compaction_start",
  "compaction_end",
]);

const IDLE_RESET_EVENT_TYPES = new Set([
  "agent_end",
  "agent_settled",
  "auto_compaction_end",
  "compaction_end",
]);

export interface RpcSessionStartOptions {
  toolNames?: string[];
  initialModel?: { provider: string; modelId: string };
  thinkingLevel?: ThinkingLevel;
  accessMode?: PermissionMode;
  /** Host-owned child sessions must not inherit unrelated extension tools. */
  strictToolNames?: boolean;
  /** Keep workflow child transcripts out of the normal chat sidebar. */
  isolatedSessionDir?: string;
  /** The active, Core-captured parent turn that authorized an internal child. */
  workflowParent?: { sessionId: string; sourceEntryId: string };
  /** Lease-gated cloud chat executor; remains text-only and tool-free. */
  cloudExecution?: boolean;
}

/**
 * Session-list view of a session that only exists in memory so far. Pi delays
 * the first flush of a new session until an assistant message exists, so a
 * freshly started run has no .jsonl for the disk scan to find.
 */
export interface LiveSessionSnapshot {
  id: string;
  path: string;
  cwd: string;
  name?: string;
  created: string;
  modified: string;
  messageCount: number;
  firstMessage: string;
  parentSessionPath?: string;
}

const CODING_TOOL_NAMES = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls"];

// Extensions require a complete Theme, while the web UI applies its own styling.
class PlainTextTheme extends Theme {
  constructor() {
    super(
      { thinkingXhigh: "", text: "", muted: "" } as ConstructorParameters<typeof Theme>[0],
      // Pi derives scrollbar/search colors even for this colorless facade.
      { selectedBg: "" } as ConstructorParameters<typeof Theme>[1],
      "truecolor",
    );
  }

  override fg(...[, text]: Parameters<Theme["fg"]>): string { return text; }
  override bg(...[, text]: Parameters<Theme["bg"]>): string { return text; }
  override bold(text: string): string { return text; }
  override italic(text: string): string { return text; }
  override underline(text: string): string { return text; }
  override inverse(text: string): string { return text; }
  override strikethrough(text: string): string { return text; }
  override getFgAnsi(): string { return ""; }
  override getBgAnsi(): string { return ""; }
  override getThinkingBorderColor(): (text: string) => string {
    return (text) => text;
  }
  override getBashModeBorderColor(): (text: string) => string { return (text) => text; }
}

const PLAIN_TEXT_THEME = new PlainTextTheme();
const CUSTOM_UI_KEYBINDINGS = new TuiKeybindingsManager(TUI_KEYBINDINGS);

function withExtensionTools(session: AgentSessionLike, toolNames: string[]): string[] {
  if (toolNames.length === 0) return [];

  const codingToolNames = new Set(CODING_TOOL_NAMES);
  const selected = [...toolNames].sort().join(",");
  const standardPreset = selected === [...PRESET_DEFAULT].sort().join(",") || selected === [...PRESET_FULL].sort().join(",");
  const extensionToolNames = session
    .getAllTools()
    .map((t) => t.name)
    // A deliberately narrow tool selection must not acquire an orchestrator.
    .filter((name) => !codingToolNames.has(name) && (name !== "edupi_workflow" || standardPreset));

  return [...new Set([...toolNames, ...extensionToolNames])];
}

// ============================================================================
// AgentSessionWrapper
// Wraps AgentSession with the same interface the rest of the app expects
// ============================================================================

export class AgentSessionWrapper {
  private listeners: EventListener[] = [];
  private pendingUiResponses = new Map<string, PendingUiResponse>();
  private pendingUiRequests = new Map<string, AgentEvent>();
  private activeCustomUis = new Map<string, ActiveCustomUi>();
  private extensionStatuses = new Map<string, string>();
  private extensionWidgets = new Map<string, ExtensionWidgetItem>();
  private promptRunning = false;
  private coreCapturedPromptActive = false;
  private promptRequestId: string | null = null;
  private appliedSkillResourceEpoch = getL5SkillResourceEpoch();
  private acceptedPromptRequestIds = new Set<string>();
  private messageEventIds = new WeakMap<object, string>();
  private extensionsBound = false;
  private extensionBindingPromise: Promise<void> | null = null;
  private extensionBindingError: unknown = null;
  private forceEmptySystemPrompt = false;
  private unsubscribe: (() => void) | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private onDestroyCallback: (() => void) | null = null;
  private shutdownPromise: Promise<void> | null = null;
  private sessionInvalidated = false;
  private _alive = true;
  private artifactWrites = Promise.resolve();
  private artifactBaseline = new Map<string, string>();
  private artifactPendingWrites = new Map<string, string>();
  private artifactOutputDirectory: string | undefined;
  private artifactTaskId: string | null = null;
  private accessMode: PermissionMode = "workspace";

  constructor(public inner: AgentSessionLike, private runtime?: AgentSessionRuntime, private toolMode: RpcToolMode = { disabled: false }, private memoryRecall?: EduPiMemoryRecallAccess, private strictToolNames = false, private privateWorkflowChild = false, private workflowParent?: { sessionId: string; sourceEntryId: string }, private cloudExecution = false) {
    runtime?.setBeforeSessionInvalidate(() => {
      this.memoryRecall?.invalidate(this.inner.sessionManager);
      this.sessionInvalidated = true;
      this.unsubscribe?.();
      this.unsubscribe = null;
      for (const pending of this.pendingUiResponses.values()) pending.cancel();
      for (const id of Array.from(this.activeCustomUis.keys())) this.closeCustomUi(id, undefined);
      this.pendingUiRequests.clear();
      this.extensionStatuses.clear();
      this.extensionWidgets.clear();
    });
    runtime?.setRebindSession(async (session) => {
      this.inner = session;
      this.extensionsBound = false;
      this.extensionBindingPromise = null;
      this.extensionBindingError = null;
      this.start();
      await this.ensureExtensionsBound();
      this.sessionInvalidated = false;
    });
  }

  setAccessMode(mode: PermissionMode): void {
    this.accessMode = mode;
  }

  setArtifactOutputDirectory(directory: string): void {
    this.artifactOutputDirectory = directory;
    this.artifactBaseline = snapshotGeneratedFiles(this.cwd, directory);
  }

  get sessionId(): string {
    return this.inner.sessionId;
  }

  get sessionFile(): string {
    return this.inner.sessionFile ?? "";
  }

  get cwd(): string {
    return this.inner.sessionManager.getCwd();
  }

  isAlive(): boolean {
    return this._alive;
  }

  isPrivateWorkflowChild(): boolean {
    return this.privateWorkflowChild;
  }

  hasActiveCoreCaptureFor(sourceEntryId: string): boolean {
    return this._alive && matchingCapturedUserEntry(this.coreCapturedPromptActive, this.promptRunning,
      sourceEntryId, this.inner.sessionManager.getBranch());
  }

  isRunning(): boolean {
    return this._alive && (this.promptRunning || this.inner.isStreaming || this.inner.isCompacting || this.inner.isBashRunning);
  }

  recordEduPiPromptDispatch(clientRequestId: string, commandHash: string): void {
    if (!this._alive || this.isRunning() || !/^[A-Za-z0-9_.:-]{1,128}$/u.test(clientRequestId)
      || !/^sha256:[a-f0-9]{64}$/u.test(commandHash)) throw new Error("edupi_prompt_dispatch_unavailable");
    // This silent Pi session entry binds the later user message to the
    // durable request identity. It contains no teacher text or image bytes.
    this.inner.sessionManager.appendCustomEntry("edupi_prompt_dispatch_v1", { sessionId: this.sessionId, clientRequestId, commandHash });
  }

  /** Only the server's Core-first route can use this non-JSON dispatch path. */
  sendCoreCapturedPrompt(command: { type: "prompt"; message: string; clientRequestId: string }): Promise<unknown> {
    return this.send({ ...command, [CORE_CAPTURED_PROMPT]: true });
  }

  /** Explicit R04 intent is host-owned and never accepted as a JSON command flag. */
  sendCoreCapturedRecallPrompt(command: { type: "prompt"; message: string; clientRequestId: string }): Promise<unknown> {
    return this.send({ ...command, [CORE_CAPTURED_PROMPT]: true, [CORE_CAPTURED_RECALL_PROMPT]: true });
  }

  /** Internal child dispatch: the parent must still be running its Core-captured turn. */
  sendWorkflowChildPrompt(command: { type: "prompt"; message: string }): Promise<unknown> {
    if (!this.privateWorkflowChild || !this.workflowParent) throw new Error("workflow_child_unavailable");
    return this.send({ ...command, [WORKFLOW_CHILD_PROMPT]: true });
  }

  /**
   * Session-list row built from the in-memory session, for sessions the disk
   * scan cannot see yet. Returns null until a user message exists so an
   * untouched "new chat" runtime never renders a row that later disappears.
   */
  getLiveSnapshot(): LiveSessionSnapshot | null {
    if (!this._alive || this.privateWorkflowChild) return null;

    const manager = this.inner.sessionManager;
    const header = manager.getHeader() as Record<string, unknown> | null;
    if (!header || typeof header.id !== "string") return null;

    let messageCount = 0;
    let firstMessage = "";
    let lastActivityTime = 0;
    for (const raw of manager.getEntries()) {
      const entry = raw as unknown as Record<string, unknown>;
      if (entry.type !== "message") continue;
      messageCount++;

      const message = entry.message as Record<string, unknown> | undefined;
      if (!message || (message.role !== "user" && message.role !== "assistant")) continue;

      const activityTime = typeof message.timestamp === "number"
        ? message.timestamp
        : typeof entry.timestamp === "string"
          ? new Date(entry.timestamp).getTime()
          : NaN;
      if (!Number.isNaN(activityTime)) lastActivityTime = Math.max(lastActivityTime, activityTime);

      if (!firstMessage && message.role === "user") firstMessage = extractTextContent(message.content);
    }
    if (!firstMessage) return null;

    const created = typeof header.timestamp === "string" ? header.timestamp : new Date().toISOString();
    return {
      id: header.id,
      path: manager.getSessionFile() ?? "",
      cwd: manager.getCwd(),
      ...(manager.getSessionName() ? { name: manager.getSessionName() } : {}),
      created,
      modified: lastActivityTime > 0 ? new Date(lastActivityTime).toISOString() : created,
      messageCount,
      firstMessage,
      ...(typeof header.parentSession === "string" ? { parentSessionPath: header.parentSession } : {}),
    };
  }

  start(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.inner.subscribe((event: AgentEvent) => {
      if (normalizeRpcCwd(this.cwd) === EDUPI_ROOT) {
        if (event.type === "agent_start") this.artifactBaseline = snapshotGeneratedFiles(this.cwd, this.artifactOutputDirectory);
        const writtenArtifact = writtenToolArtifactPath(event, this.cwd, this.artifactPendingWrites);
        if (event.type === "tool_execution_end" && !event.isError) {
          if (event.toolName === "edupi_create_task") {
            const result = event.result as { details?: { taskId?: string } } | undefined;
            if (typeof result?.details?.taskId === "string") this.artifactTaskId = result.details.taskId;
          }
          const changed: string[] = [];
          if (event.toolName === "bash") {
            const files = snapshotGeneratedFiles(this.cwd, this.artifactOutputDirectory);
            changed.push(...[...files].filter(([file, stamp]) => this.artifactBaseline.get(file) !== stamp).map(([file]) => file));
            this.artifactBaseline = files;
          }
          if (writtenArtifact) changed.push(writtenArtifact);
          const nativeArtifact = nativeToolArtifactPath(event);
          if (nativeArtifact) changed.push(nativeArtifact);
          const sessionId = this.sessionId;
          const taskId = this.artifactTaskId;
          for (const filePath of new Set(changed)) {
            this.artifactWrites = this.artifactWrites.then(async () => {
              await generatedArtifactsRequest("register", { file_path: filePath, session_id: sessionId, task_id: taskId });
            }).catch(() => {
              this.emit({ type: "artifact_registration_failed", message: "文件已写入，但材料登记失败，请重试。", filePath });
            });
          }
        }
      }
      if (event.type === "agent_end") {
        invalidateSessionListCache();
      }
      if (IDLE_RESET_EVENT_TYPES.has(event.type)) this.resetIdleTimer();
      const clientRequestId = this.promptRequestId;
      const scopedEvent = clientRequestId ? { ...event, clientRequestId } : event;
      if (event.type === "message_end" && event.message && typeof event.message === "object") {
        const message = event.message as Record<string, unknown>;
        const manager = this.inner.sessionManager;
        // Pi 1 publishes message_end just before appending the corresponding
        // entry. Defer only this delivery one microtask to attach the actual
        // persisted identity; the next SDK event still follows it in order.
        queueMicrotask(() => {
          const leaf = manager.getLeafEntry();
          const persisted = leaf?.type === "message" && leaf.message === message ? leaf
            : manager.getBranch().findLast(entry => entry.type === "message" && entry.message === message
              || entry.type === "custom_message" && message.role === "custom"
                && message.customType === CORE_RECALL_ANSWER_MESSAGE && entry.customType === CORE_RECALL_ANSWER_MESSAGE
                && (entry.details as { receiptId?: unknown } | undefined)?.receiptId
                  === (message.details as { receiptId?: unknown } | undefined)?.receiptId
                && entry.content === message.content && isDeepStrictEqual(entry.details, message.details));
          const entryId = persisted?.id;
          const messageId = entryId ?? this.messageEventIds.get(message) ?? `live:${randomUUID()}`;
          this.messageEventIds.set(message, messageId);
          this.emit({ ...scopedEvent, messageId, ...(entryId ? { entryId } : {}) });
        });
      } else {
        this.emit(scopedEvent);
      }
      if (RUNNING_STATE_EVENT_TYPES.has(event.type)) notifyRunningChange();
    });
    this.resetIdleTimer();
    notifyRunningChange();
  }

  isEduPiEducationSession(): boolean {
    return (
      !this.forceEmptySystemPrompt &&
      !this.isPrivateWorkflowChild() &&
      normalizeRpcCwd(this.cwd) === EDUPI_ROOT
    );
  }

  setForceEmptySystemPrompt(force: boolean): void {
    this.forceEmptySystemPrompt = force;
    this.toolMode.disabled = force;
    this.applyForcedEmptySystemPrompt();
  }

  beginExtensionBinding(options: ExtensionBindingOptions = {}): void {
    void this.ensureExtensionsBound(options).catch((err) => {
      console.error("[pi-web] failed to dispatch session_start to extensions:", err instanceof Error ? err.message : err);
    });
  }

  async waitUntilReady(): Promise<void> {
    await this.waitForExtensionsBound();
  }

  private ensureExtensionsBound(options: ExtensionBindingOptions = {}): Promise<void> {
    if (options.forceEmptySystemPrompt) this.forceEmptySystemPrompt = true;
    if (this.extensionsBound) {
      this.applyForcedEmptySystemPrompt();
      this.applyStrictToolScope();
      return Promise.resolve();
    }
    if (this.extensionBindingPromise) return this.extensionBindingPromise;

    this.extensionBindingError = null;
    this.extensionBindingPromise = (async () => {
      if (!this._alive) return;
      const uiContext = this.createExtensionUiContext();
      if (typeof this.inner.bindExtensions === "function") {
        const bindExtensions = this.inner.bindExtensions as (bindings: {
          uiContext?: ExtensionUiContextLike;
          mode?: "rpc";
          commandContextActions?: ExtensionCommandContextActionsLike;
          shutdownHandler?: () => void;
          onError?: (error: { extensionPath: string; event: string; error: string }) => void;
        }) => Promise<void>;
        await bindExtensions.call(this.inner, {
          uiContext,
          mode: "rpc",
          commandContextActions: this.createExtensionCommandContextActions(),
          shutdownHandler: () => this.emit({
            type: "extension_ui_request",
            id: randomUUID(),
            method: "notify",
            notifyType: "warning",
            message: `Extension requested shutdown, but shutdown is not supported in ${PRODUCT_NAME}.`,
          } as ExtensionUiRequest as AgentEvent),
          onError: (error) => this.emit({
            type: "extension_error",
            extensionPath: error.extensionPath,
            event: error.event,
            error: error.error,
          }),
        });
      } else {
        this.inner.extensionRunner.setUIContext?.(uiContext, "rpc");
      }
      this.extensionsBound = true;
      this.applyForcedEmptySystemPrompt();
      this.applyStrictToolScope();
      console.log(`[pi-web] session_start dispatched to extensions for session ${this.inner.sessionId}`);
    })().catch((err) => {
      this.extensionBindingError = err;
      throw err;
    });

    return this.extensionBindingPromise;
  }

  private async waitForExtensionsBound(): Promise<void> {
    try {
      if (this.extensionBindingPromise) await this.extensionBindingPromise;
    } catch (err) {
      throw err instanceof Error ? err : new Error(String(err));
    }
    if (this.extensionBindingError) {
      throw this.extensionBindingError instanceof Error
        ? this.extensionBindingError
        : new Error(String(this.extensionBindingError));
    }
  }

  private shouldWaitForExtensions(type: string): boolean {
    return type === "prompt" || type === "steer" || type === "follow_up" || type === "get_commands";
  }

  private async withFinalRunningNotification<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } finally {
      this.resetIdleTimer();
      notifyRunningChange();
    }
  }

  private applyForcedEmptySystemPrompt(): void {
    // Pi 1 owns Agent state. The host-only before_agent_start hook supplies the
    // empty prompt; the loader policy also keeps reload from restoring resources.
    if (this.forceEmptySystemPrompt) this.inner.setActiveToolsByName([]);
  }

  private applyStrictToolScope(): void {
    if (this.strictToolNames) this.inner.setActiveToolsByName(readSessionToolNames(this.inner.sessionManager) ?? []);
  }

  private expandToolNames(names: string[]): string[] {
    return this.strictToolNames ? names : withExtensionTools(this.inner, names);
  }

  private runPromptWithMemoryRecall<T>(command: Record<string, unknown>, callback: () => Promise<T>): Promise<T> {
    if (!this.memoryRecall) return callback();
    const inner = this.inner;
    return this.memoryRecall.run(this.inner.sessionManager, {
      message: command.message as string,
      ...(typeof command.clientRequestId === "string" ? { clientRequestId: command.clientRequestId } : {}),
    }, Reflect.get(command, CORE_CAPTURED_PROMPT) === true && !command.streamingBehavior, callback,
    typeof inner.sendCustomMessage === "function" ? async details => {
      if (this.inner !== inner || inner.sessionManager.getSessionId() !== details.sessionId) throw new Error("recall_session_changed");
      await inner.sendCustomMessage!({
        customType: CORE_RECALL_ANSWER_MESSAGE,
        content: details.answer?.text ?? "当前资料尚不能核验这个问题。",
        display: true, details,
      }, { triggerTurn: false });
    } : undefined, Reflect.get(command, CORE_CAPTURED_RECALL_PROMPT) === true);
  }

  private emit(event: AgentEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        // A disconnected SSE client must not prevent the remaining listeners
        // or the running-session notification path from receiving this event.
        console.error("Agent session event listener failed:", error);
      }
    }
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.isRunning()) {
        this.resetIdleTimer();
        return;
      }
      void this.shutdown().catch((error) => {
        console.error("[pi-web] failed to shut down idle session:", error instanceof Error ? error.message : error);
      });
    }, 10 * 60 * 1000);
  }

  private persistBashOnlySession(): void {
    const manager = this.inner.sessionManager;
    const sessionFile = manager.getSessionFile();
    if (!sessionFile) throw new Error("session_persist_unavailable");
    if (existsSync(sessionFile) && (manager as unknown as { flushed: boolean }).flushed) return;
    persistInitialPiSessionFile(manager, this.inner.sessionId);

    // Pi normally delays the first flush until an assistant message exists.
    // A leading shell command has no assistant message, so mark this SDK
    // manager as flushed after writing its own generated entries.
    (manager as unknown as { flushed: boolean }).flushed = true;
    cacheSessionPath(this.inner.sessionId, sessionFile);
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.push(listener);
    for (const event of this.pendingUiRequests.values()) listener(event);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i !== -1) this.listeners.splice(i, 1);
    };
  }

  onDestroy(cb: () => void): void {
    this.onDestroyCallback = cb;
  }

  requestEduPiAppAction(action: DesktopControlInput, signal?: AbortSignal): Promise<boolean> {
    return this.requestExtensionUi(
      { method: "edupi_action", action },
      false,
      (response) => "confirmed" in response ? response.confirmed : false,
      15_000,
      signal,
    );
  }

  requestEduPiComputerAction(action: ComputerUseInput, signal?: AbortSignal): Promise<ComputerUseBridgeResult> {
    return this.requestExtensionUi(
      { method: "edupi_computer_action", action },
      { ok: false, error: "桌面控制请求已超时或窗口连接已断开" } as ComputerUseBridgeResult,
      (response) => "value" in response ? parseComputerUseBridgeResult(response.value) : { ok: false, error: "桌面控制未返回结果" },
      action.action === "observe" || action.action === "screenshot" ? 90_000 : 45_000,
      signal,
    );
  }

  ensureSessionPersisted(): void {
    this.persistBashOnlySession();
    invalidateSessionListCache();
  }

  async send(command: Record<string, unknown>): Promise<unknown> {
    this.resetIdleTimer();
    const type = command.type as string;
    if (type === "persist_session") {
      if (!this._alive || this.isRunning()) throw new Error("session_persist_unavailable");
      this.ensureSessionPersisted();
      return null;
    }
    if (this.shouldWaitForExtensions(type)) await this.waitForExtensionsBound();
    if (this.strictToolNames && (type === "prompt" || type === "steer" || type === "follow_up")) this.applyStrictToolScope();

    if (type === "prompt" || type === "steer" || type === "follow_up") {
      const parentCapture = Reflect.get(command, WORKFLOW_CHILD_PROMPT) === true && this.privateWorkflowChild && this.workflowParent
        && getRegistry().get(this.workflowParent.sessionId)?.hasActiveCoreCaptureFor(this.workflowParent.sourceEntryId);
      if (Reflect.get(command, CORE_CAPTURED_PROMPT) !== true && !workflowChildPromptAllowed(eduPiDirectPromptGate(),
        Reflect.get(command, WORKFLOW_CHILD_PROMPT) === true && this.privateWorkflowChild, Boolean(parentCapture))) {
        throw new Error("core_first_required");
      }
      const imageError = validateAgentImages(command.images);
      if (imageError) throw new Error(imageError);
    }

    switch (type) {
      case "mobile_prompt": {
        if (this.inner.isBashRunning || this.inner.isStreaming || this.promptRunning) {
          throw new Error("Cannot send a mobile prompt while the session is running");
        }
        const message = typeof command.message === "string" ? command.message.trim() : "";
        if (!message) throw new Error("Mobile prompt cannot be empty");
        if (!this.cloudExecution && eduPiDirectPromptGate() !== "allowed") throw new Error("core_first_required");
        const activeTools = this.inner.getActiveToolNames();
        this.inner.setActiveToolsByName([]);
        this.promptRunning = true;
        notifyRunningChange();
        try {
          await this.runPromptWithMemoryRecall(command, () => this.inner.prompt(message, { source: "rpc" }));
          await this.artifactWrites;
          invalidateSessionListCache();
          return null;
        } finally {
          this.inner.setActiveToolsByName(activeTools);
          this.promptRunning = false;
          this.resetIdleTimer();
          notifyRunningChange();
        }
      }
      case "prompt": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot send a prompt while a shell command is running");
        }
        // Fire and forget — events come via subscribe
        const promptImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        const streamingBehavior = command.streamingBehavior as "steer" | "followUp" | undefined;
        const clientRequestId = typeof command.clientRequestId === "string" && command.clientRequestId.length <= 128
          ? command.clientRequestId : undefined;
        const awaitUserPersistence = command.awaitUserPersistence === true;
        if (awaitUserPersistence && (!clientRequestId || streamingBehavior || typeof command.message !== "string")) throw new Error("Invalid prompt persistence request");
        const persistenceCommand = { type: "prompt" as const, message: command.message as string,
          clientRequestId: clientRequestId ?? "", ...(promptImages === undefined ? {} : { images: promptImages }) };
        if (!streamingBehavior) {
          if (clientRequestId && this.acceptedPromptRequestIds.has(clientRequestId)) {
            if (awaitUserPersistence) throw new Error("Prompt request already submitted; verify the session");
            return null;
          }
          if (this.promptRunning || this.inner.isStreaming) throw new Error("Agent is already processing");
          if (awaitUserPersistence && !promptImages?.length) {
            this.recordEduPiPromptDispatch(clientRequestId!,
              `sha256:${createHash("sha256").update(JSON.stringify(persistenceCommand)).digest("hex")}`);
          }
          this.promptRequestId = clientRequestId ?? null;
          this.promptRunning = true;
          this.coreCapturedPromptActive = Reflect.get(command, CORE_CAPTURED_PROMPT) === true;
          if (clientRequestId) {
            this.acceptedPromptRequestIds.add(clientRequestId);
            if (this.acceptedPromptRequestIds.size > 256) this.acceptedPromptRequestIds.delete(this.acceptedPromptRequestIds.values().next().value!);
          }
        }
        let finishPersistence: ((value: boolean) => void) | null = null;
        const persistence = awaitUserPersistence ? new Promise<boolean>(resolve => { finishPersistence = resolve; }) : null;
        let receiptSettled = false;
        const unsubscribePersistence = clientRequestId && !streamingBehavior ? this.onEvent(event => {
          if (receiptSettled || event.clientRequestId !== clientRequestId) return;
          const userMessage = event.message as { role?: unknown } | undefined;
          if (event.type === "message_end" && userMessage?.role === "user" && typeof event.entryId === "string") {
            const file = this.inner.sessionManager.getSessionFile();
            let saved = false;
            try {
              const persisted = file && existsSync(file) ? SessionManager.open(file).getEntries()
                .find(entry => entry.type === "message" && entry.id === event.entryId) : null;
              const exactUser = persisted?.type === "message" && persisted.message.role === "user"
                && (typeof persisted.message.content === "string" && !promptImages?.length
                  ? persisted.message.content === persistenceCommand.message
                  : isDeepStrictEqual(persisted.message.content,
                    [{ type: "text", text: persistenceCommand.message }, ...(promptImages ?? [])]));
              if (exactUser) {
                const receipt = { sessionId: this.sessionId, clientRequestId,
                  commandHash: `sha256:${createHash("sha256").update(JSON.stringify(persistenceCommand)).digest("hex")}`,
                  userEntryId: event.entryId };
                this.inner.sessionManager.appendCustomEntry("edupi_prompt_accepted_v1", receipt);
                // A dispatch marker by itself can borrow a later, unmarked
                // same-text prompt after failure. Persist this exact positive
                // SDK mapping before any HTTP or cold recovery may ACK it.
                saved = promptImages?.length
                  ? SessionManager.open(file!).getEntries().filter(entry => entry.type === "custom"
                    && entry.customType === "edupi_prompt_accepted_v1" && isDeepStrictEqual(entry.data, receipt)).length === 1
                  : inspectEduPiPromptSession({ sessionId: this.sessionId,
                    clientRequestId, command: persistenceCommand }, file!) === "confirmed";
              }
            }
            catch { saved = false; }
            receiptSettled = true;
            finishPersistence?.(saved);
            queueMicrotask(() => unsubscribePersistence?.());
          }
          if (event.type === "prompt_error" || event.type === "prompt_done") queueMicrotask(() => {
            if (!receiptSettled) { receiptSettled = true; finishPersistence?.(false); }
            unsubscribePersistence?.();
          });
        }) : null;
        const persistenceTimer = awaitUserPersistence ? setTimeout(() => finishPersistence?.(false), 20_000) : null;
        notifyRunningChange();
        this.runPromptWithMemoryRecall(command, async () => {
          if (
            !streamingBehavior &&
            !this.forceEmptySystemPrompt &&
            normalizeRpcCwd(this.cwd) === EDUPI_ROOT &&
            this.appliedSkillResourceEpoch !== getL5SkillResourceEpoch()
          ) {
            try {
              await this.waitForExtensionsBound();
              this.syncProjectTrust();
              const targetEpoch = getL5SkillResourceEpoch();
              await this.inner.reload();
              if (typeof this.inner.bindExtensions !== "function") {
                this.inner.extensionRunner.setUIContext?.(this.createExtensionUiContext(), "rpc");
              }
              this.applyForcedEmptySystemPrompt();
              this.appliedSkillResourceEpoch = targetEpoch;
            } catch {
              // Keep prompt flowing even if dynamic skill refresh encounters a transient issue
            }
          }
          return withEducationModel(this.inner, () => this.inner.prompt(command.message as string, {
            ...(promptImages?.length ? { images: promptImages } : {}),
            ...(streamingBehavior ? { streamingBehavior } : {}),
            source: "rpc",
          }));
        }).then(async () => {
          await this.artifactWrites;
          if (!streamingBehavior) {
            this.promptRunning = false;
            this.coreCapturedPromptActive = false;
            this.promptRequestId = null;
          }
          this.resetIdleTimer();
          if (!streamingBehavior) this.emit({ type: "prompt_done", ...(clientRequestId ? { clientRequestId } : {}) });
          notifyRunningChange();
        }).catch((error) => {
          if (!streamingBehavior) {
            this.promptRunning = false;
            this.coreCapturedPromptActive = false;
            this.promptRequestId = null;
          }
          this.resetIdleTimer();
          invalidateSessionListCache();
          this.emit({
            type: "prompt_error",
            errorMessage: error instanceof Error ? error.message : String(error),
            ...(clientRequestId ? { clientRequestId } : {}),
          });
          if (!streamingBehavior) this.emit({ type: "prompt_done", ...(clientRequestId ? { clientRequestId } : {}) });
          notifyRunningChange();
        });
        if (persistence) {
          try { if (!await persistence) throw new Error("Pi user message was not durably recorded"); }
          // A timed-out HTTP wait must not remove the observer: a genuinely
          // late SDK user may still acquire a positive receipt for recovery.
          finally { if (persistenceTimer) clearTimeout(persistenceTimer); }
        }
        return null;
      }

      case "abort":
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        await this.withFinalRunningNotification(() => this.inner.abort());
        return null;

      case "get_state": {
        const model = this.inner.model;
        const contextUsage = this.inner.getContextUsage();
        return {
          sessionId: this.inner.sessionId,
          sessionFile: this.inner.sessionFile ?? "",
          isStreaming: this.inner.isStreaming,
          streamingMessage: this.inner.agent.state?.streamingMessage,
          isPromptRunning: this.promptRunning,
          clientRequestId: this.promptRequestId,
          isBashRunning: this.inner.isBashRunning,
          isCompacting: this.inner.isCompacting,
          autoCompactionEnabled: this.inner.autoCompactionEnabled,
          autoRetryEnabled: this.inner.autoRetryEnabled,
          model: model ? { id: model.id, provider: model.provider } : undefined,
          messageCount: 0,
          pendingMessageCount: this.inner.pendingMessageCount,
          queuedMessages: {
            steering: [...this.inner.getSteeringMessages()],
            followUp: [...this.inner.getFollowUpMessages()],
          },
          contextUsage: contextUsage
            ? { percent: contextUsage.percent, contextWindow: contextUsage.contextWindow, tokens: contextUsage.tokens }
            : null,
          systemPrompt: this.forceEmptySystemPrompt ? "" : this.inner.agent.state?.systemPrompt ?? "",
          thinkingLevel: this.inner.agent.state?.thinkingLevel ?? "off",
          accessMode: this.accessMode,
          extensionStatuses: this.getExtensionStatuses(),
          extensionWidgets: this.getExtensionWidgets(),
        };
      }

      case "set_model": {
        const { provider, modelId } = command as { provider: string; modelId: string };
        let model = this.inner.modelRuntime.getModel(provider, modelId);
        if (!model) {
          await this.inner.modelRuntime.refresh({ allowNetwork: false });
          model = this.inner.modelRuntime.getModel(provider, modelId);
        }
        if (!model) throw new Error(`Model not found: ${provider}/${modelId}`);
        await this.inner.setModel(model);
        invalidateModelsCache();
        invalidateSessionListCache();
        return { id: model.id, provider: model.provider };
      }

      case "fork": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot fork while a shell command is running");
        }
        const entryId = command.entryId as string;
        if (!this.runtime) throw new Error("Session runtime is unavailable");
        await this.waitForExtensionsBound();
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        const previousSession = this.inner;
        try {
          const result = await this.runtime.fork(entryId, { position: "before" });
          if (result.cancelled) return result;
          const newSessionId = this.inner.sessionId;
          this.ensureSessionPersisted();
          invalidateSessionListCache();
          await this.shutdown();
          return { cancelled: false, newSessionId };
        } catch (error) {
          // Neither a failed replacement nor a failed first flush may leave the
          // old registry key pointing at a disposed or different session.
          if (this.sessionInvalidated || this.inner !== previousSession) this.destroy();
          throw error;
        }
      }

      case "navigate_tree": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot navigate while a shell command is running");
        }
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        const result = await this.inner.navigateTree(command.targetId as string, {});
        const toolNames = readSessionToolNames(this.inner.sessionManager);
        if (!result.cancelled && toolNames !== undefined) {
          this.setForceEmptySystemPrompt(toolNames.length === 0);
          this.inner.setActiveToolsByName(this.expandToolNames(toolNames));
        }
        return { cancelled: result.cancelled };
      }

      case "set_thinking_level": {
        const level = command.level as string;
        this.inner.setThinkingLevel(level);
        invalidateSessionListCache();
        return null;
      }

      case "compact": {
        try {
          return await this.withFinalRunningNotification(() =>
            this.inner.compact(command.customInstructions as string | undefined)
          );
        } finally {
          invalidateSessionListCache();
        }
      }

      case "set_session_name": {
        const name = (command.name as string | undefined)?.trim();
        if (!name) throw new Error("Session name cannot be empty");
        this.inner.setSessionName(name);
        invalidateSessionListCache();
        return null;
      }

      case "get_session_stats": {
        return {
          ...this.inner.getSessionStats(),
          sessionName: this.inner.sessionManager.getSessionName(),
        };
      }

      case "get_last_assistant_text": {
        return { text: this.inner.getLastAssistantText() ?? "" };
      }

      case "set_auto_compaction": {
        this.inner.setAutoCompactionEnabled(command.enabled as boolean);
        return null;
      }

      case "clear_queue": {
        // Older clients have no ACK contract; preserve their old behavior
        // instead of leaving sensitive recovery files indefinitely.
        if (typeof command.recoveryId !== "string") return this.inner.clearQueue();
        return clearQueueRecoverably(this.inner.sessionId, command.recoveryId, this.inner);
      }

      case "ack_queue_recovery": {
        return acknowledgeQueueRecovery(this.inner.sessionId, command.recoveryId as string);
      }

      case "abandon_prepared_queue_recovery": {
        return abandonPreparedQueueRecovery(this.inner.sessionId, command.recoveryId as string);
      }

      case "steer": {
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        const steerImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        const disposition = await this.inner.steer(command.message as string, steerImages?.length ? steerImages : undefined, { source: "rpc" });
        return { disposition };
      }

      case "follow_up": {
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        const followImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        const disposition = await this.inner.followUp(command.message as string, followImages?.length ? followImages : undefined, { source: "rpc" });
        return { disposition };
      }

      case "get_tools": {
        const all: ToolInfo[] = this.inner.getAllTools();
        const active = new Set<string>(this.inner.getActiveToolNames());
        return all.map((t) => ({
          name: t.name,
          description: t.description,
          active: active.has(t.name),
        }));
      }

      case "get_commands": {
        const commands: SlashCommandInfo[] = [];
        for (const registered of this.inner.extensionRunner.getRegisteredCommands()) {
          commands.push({
            name: registered.invocationName,
            description: registered.description,
            source: "extension",
            sourceInfo: registered.sourceInfo,
          });
        }
        for (const template of this.inner.promptTemplates) {
          commands.push({
            name: template.name,
            description: template.description,
            source: "prompt",
            sourceInfo: template.sourceInfo,
          });
        }
        for (const skill of this.inner.resourceLoader.getSkills().skills) {
          commands.push({
            name: `skill:${skill.name}`,
            description: skill.description,
            source: "skill",
            sourceInfo: skill.sourceInfo,
          });
        }
        return { commands };
      }

      case "set_tools": {
        if (this.isRunning()) throw new Error("Cannot change tools while the session is running");
        await this.waitForExtensionsBound();
        let toolNames: string[];
        try { toolNames = saveSessionToolNames(this.inner.sessionManager, command.toolNames); }
        catch {
          this.destroy();
          throw new Error("工具设置未保存，会话已停止，请重试。");
        }
        const changedMode = this.forceEmptySystemPrompt !== (toolNames.length === 0);
        this.setForceEmptySystemPrompt(toolNames.length === 0);
        if (changedMode) {
          try { await this.inner.reload(); }
          catch (error) { this.destroy(); throw error; }
        }
        this.inner.setActiveToolsByName(this.expandToolNames(toolNames));
        this.applyForcedEmptySystemPrompt();
        return null;
      }

      case "set_access_mode": {
        const mode = command.mode;
        if (mode !== "approval" && mode !== "workspace" && mode !== "full") {
          throw new Error("Invalid access mode");
        }
        this.accessMode = mode;
        return { accessMode: mode };
      }

      case "reload": {
        await this.waitForExtensionsBound();
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        this.extensionStatuses.clear();
        this.extensionWidgets.clear();
        this.syncProjectTrust();
        await this.inner.reload();
        if (typeof this.inner.bindExtensions !== "function") {
          this.inner.extensionRunner.setUIContext?.(this.createExtensionUiContext(), "rpc");
        }
        this.applyForcedEmptySystemPrompt();
        invalidateModelsCache();
        this.appliedSkillResourceEpoch = getL5SkillResourceEpoch();
        return { success: true };
      }

      case "abort_compaction": {
        this.inner.abortCompaction();
        return null;
      }

      case "extension_ui_response": {
        this.resolveExtensionUiResponse(command as ExtensionUiResponse);
        return null;
      }

      case "extension_ui_input": {
        this.handleExtensionUiInput(command.id as string, command.data as string);
        return null;
      }

      case "set_auto_retry": {
        this.inner.setAutoRetryEnabled(command.enabled as boolean);
        return null;
      }

      case "bash": {
        if (this.promptRunning || this.inner.isStreaming || this.inner.isCompacting || this.inner.isBashRunning) {
          throw new Error("Cannot run a shell command while the session is busy");
        }
        const execution = this.inner.executeBash(
          command.command as string,
          undefined,
          {
            excludeFromContext: command.excludeFromContext as boolean | undefined,
            operations: createDesktopSafeBashOperations(this.inner.settingsManager.getShellPath()),
          },
        );
        notifyRunningChange();
        try {
          const result = await execution;
          this.persistBashOnlySession();
          return result;
        } finally {
          this.resetIdleTimer();
          invalidateSessionListCache();
          notifyRunningChange();
        }
      }

      case "abort_bash": {
        this.inner.abortBash();
        return null;
      }

      default:
        throw new Error(`Unsupported command: ${type}`);
    }
  }

  destroy(): void {
    if (!this._alive) return;
    this.memoryRecall?.invalidate(this.inner.sessionManager);
    this._alive = false;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.inner.isBashRunning) this.inner.abortBash();
    this.unsubscribe?.();
    for (const pending of this.pendingUiResponses.values()) pending.cancel();
    for (const id of Array.from(this.activeCustomUis.keys())) this.closeCustomUi(id, undefined);
    this.pendingUiResponses.clear();
    this.pendingUiRequests.clear();
    // Release SSE event listeners so destroyed wrappers don't keep response
    // controllers (and their buffered output) alive until GC.
    this.listeners.length = 0;
    try {
      this.inner.dispose();
    } finally {
      try {
        this.onDestroyCallback?.();
      } finally {
        notifyRunningChange();
      }
    }
  }

  async shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    if (!this._alive) return;
    this.memoryRecall?.invalidate(this.inner.sessionManager);

    this.shutdownPromise = (async () => {
      try {
        try {
          await this.waitForExtensionsBound();
        } catch (error) {
          console.error(
            "[pi-web] extension binding failed before session shutdown:",
            error instanceof Error ? error.message : error,
          );
        }
        await this.inner.extensionRunner.emit?.({ type: "session_shutdown", reason: "quit" });
      } finally {
        this.destroy();
      }
    })();
    return this.shutdownPromise;
  }

  private resolveExtensionUiResponse(response: ExtensionUiResponse): void {
    const pending = this.pendingUiResponses.get(response.id);
    if (!pending) return;
    pending.resolve(response);
  }

  private getExtensionStatuses(): Array<{ key: string; text: string }> {
    return Array.from(this.extensionStatuses, ([key, text]) => ({ key, text }));
  }

  private getExtensionWidgets(): ExtensionWidgetItem[] {
    return Array.from(this.extensionWidgets.values());
  }

  private getCustomUiWidth(options: unknown): number {
    if (!options || typeof options !== "object") return DEFAULT_CUSTOM_UI_COLUMNS;
    const overlayOptions = (options as { overlayOptions?: unknown }).overlayOptions;
    const resolved = typeof overlayOptions === "function" ? overlayOptions() : overlayOptions;
    if (!resolved || typeof resolved !== "object") return DEFAULT_CUSTOM_UI_COLUMNS;
    const width = (resolved as { width?: unknown }).width;
    return typeof width === "number" && Number.isFinite(width)
      ? Math.max(40, Math.min(140, Math.round(width)))
      : 92;
  }

  private emitCustomUiRender(id: string, custom: ActiveCustomUi): void {
    let lines: string[];
    try {
      lines = custom.component.render(custom.width);
    } catch (error) {
      lines = [`Extension custom UI render failed: ${error instanceof Error ? error.message : String(error)}`];
    }
    const event = {
      type: "extension_ui_request",
      id,
      method: "custom",
      lines,
    } as ExtensionUiRequest as AgentEvent;
    this.pendingUiRequests.set(id, event);
    this.emit(event);
  }

  private closeCustomUi(id: string, value: unknown): void {
    const custom = this.activeCustomUis.get(id);
    if (!custom || custom.settled) return;
    custom.settled = true;
    this.activeCustomUis.delete(id);
    this.pendingUiRequests.delete(id);
    try {
      custom.component.dispose?.();
    } catch {
      // Ignore dispose errors from extension UI components.
    }
    this.emit({
      type: "extension_ui_request",
      id,
      method: "custom",
      lines: [],
      closed: true,
    } as ExtensionUiRequest as AgentEvent);
    custom.resolve(value);
  }

  private handleExtensionUiInput(id: string, data: string): void {
    const custom = this.activeCustomUis.get(id);
    if (!custom || typeof data !== "string") return;
    try {
      custom.component.handleInput?.(data);
      if (this.activeCustomUis.has(id)) this.emitCustomUiRender(id, custom);
    } catch (error) {
      this.closeCustomUi(id, undefined);
      this.emit({
        type: "extension_error",
        extensionPath: `custom-ui:${id}`,
        event: "custom_ui_input",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private requestExtensionCustomUi<T>(
    factory: unknown,
    options?: unknown,
  ): Promise<T> {
    if (typeof factory !== "function") return Promise.resolve(undefined as T);

    const id = randomUUID();
    const width = this.getCustomUiWidth(options);

    return new Promise<T>((resolve) => {
      let completed = false;
      const tui = createHeadlessCustomUiTui(
        () => {
          const custom = this.activeCustomUis.get(id);
          if (custom) this.emitCustomUiRender(id, custom);
        },
        width,
      );
      const finish = (value: T) => {
        if (completed) return;
        completed = true;
        resolve(value);
      };
      const done = (value: T) => {
        if (this.activeCustomUis.has(id)) {
          this.closeCustomUi(id, value);
        } else {
          finish(value);
        }
      };

      Promise.resolve()
        .then(() => factory(tui, PLAIN_TEXT_THEME, CUSTOM_UI_KEYBINDINGS, done))
        .then((component) => {
          if (completed) {
            try {
              (component as CustomUiComponent | undefined)?.dispose?.();
            } catch {
              // Ignore dispose errors from a component completed before mounting.
            }
            return;
          }
          if (!component || typeof component !== "object" || typeof (component as CustomUiComponent).render !== "function") {
            finish(undefined as T);
            return;
          }
          const custom: ActiveCustomUi = {
            component: component as CustomUiComponent,
            width,
            resolve: (value) => finish(value as T),
            settled: false,
          };
          this.activeCustomUis.set(id, custom);
          this.emitCustomUiRender(id, custom);
        })
        .catch((error) => {
          if (completed) return;
          this.emit({
            type: "extension_error",
            extensionPath: `custom-ui:${id}`,
            event: "custom_ui",
            error: error instanceof Error ? error.message : String(error),
          });
          finish(undefined as T);
        });
    });
  }

  private requestExtensionUi<T>(
    request: ExtensionUiRequestBody,
    defaultValue: T,
    parseResponse: (response: ExtensionUiResponse) => T,
    timeout?: number,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) return Promise.resolve(defaultValue);

    const id = randomUUID();
    const fullRequest = {
      type: "extension_ui_request",
      id,
      ...request,
      ...(timeout ? { timeout, expiresAt: Date.now() + timeout } : {}),
    };

    return new Promise((resolve) => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (timeoutId) clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onAbort);
        this.pendingUiRequests.delete(id);
        this.pendingUiResponses.delete(id);
      };
      const settle = (value: T) => {
        cleanup();
        resolve(value);
      };
      const onAbort = () => settle(defaultValue);

      if (timeout) timeoutId = setTimeout(() => settle(defaultValue), timeout);
      signal?.addEventListener("abort", onAbort, { once: true });

      this.pendingUiRequests.set(id, fullRequest as AgentEvent);
      this.pendingUiResponses.set(id, {
        resolve: (response) => settle(parseResponse(response)),
        cancel: () => settle(defaultValue),
      });
      this.emit(fullRequest as AgentEvent);
    });
  }

  private createExtensionUiContext(): ExtensionUiContextLike {
    return {
      select: (title, options, opts) => this.requestExtensionUi(
        { method: "select", title, options, ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      confirm: (title, message, opts) => this.requestExtensionUi(
        { method: "confirm", title, message, ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        false,
        (response) => "confirmed" in response ? response.confirmed : false,
        opts?.timeout,
        opts?.signal,
      ),
      input: (title, placeholder, opts) => this.requestExtensionUi(
        { method: "input", title, ...(placeholder !== undefined ? { placeholder } : {}), ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      editor: (title, prefill, opts) => this.requestExtensionUi(
        { method: "editor", title, ...(prefill !== undefined ? { prefill } : {}), ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      notify: (message, type) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "notify",
          message,
          notifyType: type,
        } as ExtensionUiRequest as AgentEvent);
      },
      onTerminalInput: () => () => {},
      setStatus: (key, text) => {
        if (text === undefined) this.extensionStatuses.delete(key);
        else this.extensionStatuses.set(key, text);
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setStatus",
          statusKey: key,
          statusText: text,
        } as ExtensionUiRequest as AgentEvent);
      },
      setWorkingMessage: () => {},
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: (key, content, options) => {
        if (content !== undefined && !Array.isArray(content)) return;
        if (content === undefined) {
          this.extensionWidgets.delete(key);
        } else {
          this.extensionWidgets.set(key, {
            key,
            lines: content,
            placement: options?.placement ?? "aboveEditor",
          });
        }
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setWidget",
          widgetKey: key,
          widgetLines: content,
          widgetPlacement: options?.placement,
        } as ExtensionUiRequest as AgentEvent);
      },
      setFooter: () => {},
      setHeader: () => {},
      setTitle: (title) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setTitle",
          title,
        } as ExtensionUiRequest as AgentEvent);
      },
      custom: <T = unknown>(factory: unknown, options?: unknown) => this.requestExtensionCustomUi<T>(factory, options),
      pasteToEditor: (text) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "set_editor_text",
          text,
        } as ExtensionUiRequest as AgentEvent);
      },
      setEditorText: (text) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "set_editor_text",
          text,
        } as ExtensionUiRequest as AgentEvent);
      },
      getEditorText: () => "",
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      get theme() { return PLAIN_TEXT_THEME; },
      getAllThemes: () => [],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: `Theme switching is not supported in ${PRODUCT_NAME} extension UI yet` }),
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
    };
  }

  private createExtensionCommandContextActions(): ExtensionCommandContextActionsLike {
    return {
      waitForIdle: async () => {
        await this.inner.waitForIdle();
      },
      newSession: async () => ({ cancelled: true }),
      fork: async () => ({ cancelled: true }),
      navigateTree: async (targetId, options) => {
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        const result = await this.inner.navigateTree(targetId, { summarize: options?.summarize });
        const toolNames = readSessionToolNames(this.inner.sessionManager);
        if (!result.cancelled && toolNames !== undefined) {
          this.setForceEmptySystemPrompt(toolNames.length === 0);
          this.inner.setActiveToolsByName(this.expandToolNames(toolNames));
        }
        return { cancelled: result.cancelled };
      },
      switchSession: async () => ({ cancelled: true }),
      reload: async () => {
        this.memoryRecall?.invalidate(this.inner.sessionManager);
        this.extensionStatuses.clear();
        this.extensionWidgets.clear();
        this.syncProjectTrust();
        await this.inner.reload({
          beforeSessionStart: () => {
            this.inner.extensionRunner.setUIContext?.(this.createExtensionUiContext(), "rpc");
          },
        });
        this.applyForcedEmptySystemPrompt();
        this.appliedSkillResourceEpoch = getL5SkillResourceEpoch();
      },
    };
  }

  private syncProjectTrust(): void {
    const status = getProjectTrustStatus(this.cwd, getAgentDir());
    this.inner.settingsManager.setProjectTrusted(status.trusted);
  }
}

// ============================================================================
// Session registry
// ============================================================================

declare global {
  var __piSessions: Map<string, AgentSessionWrapper> | undefined;
  var __piStartLocks: Map<string, Promise<{ session: AgentSessionWrapper; realSessionId: string }>> | undefined;
  var __piStartingSessionCwds: Map<string, number> | undefined;
  var __piRunningListeners: Set<(ids: string[]) => void> | undefined;
}

function getRegistry(): Map<string, AgentSessionWrapper> {
  if (!globalThis.__piSessions) {
    globalThis.__piSessions = new Map();
    const cleanup = () => globalThis.__piSessions?.forEach((s) => s.destroy());
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }
  return globalThis.__piSessions;
}

function getLocks(): Map<string, Promise<{ session: AgentSessionWrapper; realSessionId: string }>> {
  if (!globalThis.__piStartLocks) globalThis.__piStartLocks = new Map();
  return globalThis.__piStartLocks;
}

function normalizeRpcCwd(cwd: string): string {
  const resolvedCwd = resolve(cwd);
  try {
    return realpathSync(resolvedCwd);
  } catch {
    return resolvedCwd;
  }
}

function getStartingSessionCwds(): Map<string, number> {
  if (!globalThis.__piStartingSessionCwds) globalThis.__piStartingSessionCwds = new Map();
  return globalThis.__piStartingSessionCwds;
}

function trackStartingSession(cwd: string): () => void {
  const startingCwds = getStartingSessionCwds();
  const key = normalizeRpcCwd(cwd);
  startingCwds.set(key, (startingCwds.get(key) ?? 0) + 1);
  return () => {
    const remaining = (startingCwds.get(key) ?? 1) - 1;
    if (remaining > 0) startingCwds.set(key, remaining);
    else startingCwds.delete(key);
  };
}

export function getRpcSession(sessionId: string): AgentSessionWrapper | undefined {
  return getRegistry().get(sessionId);
}

export function hasBusyRpcSessionForCwd(cwd: string): boolean {
  const targetCwd = normalizeRpcCwd(cwd);
  if (getStartingSessionCwds().has(targetCwd)) return true;
  return Array.from(getRegistry().values()).some(
    (session) => normalizeRpcCwd(session.cwd) === targetCwd && session.isRunning(),
  );
}

export async function destroyRpcSessionsForCwd(cwd: string): Promise<number> {
  const targetCwd = normalizeRpcCwd(cwd);
  const sessions = Array.from(getRegistry().values()).filter(
    (session) => normalizeRpcCwd(session.cwd) === targetCwd,
  );
  await Promise.all(sessions.map((session) => session.shutdown()));
  return sessions.length;
}

/**
 * Rows for live sessions the caller does not already know about from disk.
 * Callers pass the ids they scanned so an already-flushed session is never
 * walked twice (the disk row wins) — a live session can hold thousands of
 * entries and this runs on every session-list request.
 */
export function getLiveSessionSnapshots(knownSessionIds: ReadonlySet<string>): LiveSessionSnapshot[] {
  const snapshots: LiveSessionSnapshot[] = [];
  for (const [sessionId, session] of getRegistry()) {
    if (knownSessionIds.has(session.sessionId || sessionId)) continue;
    const snapshot = session.getLiveSnapshot();
    if (snapshot && !knownSessionIds.has(snapshot.id)) snapshots.push(snapshot);
  }
  return snapshots;
}

export function getRunningRpcSessionIds(): string[] {
  const ids = new Set<string>();
  for (const [sessionId, session] of getRegistry()) {
    if (!session.isPrivateWorkflowChild() && session.isRunning()) ids.add(session.sessionId || sessionId);
  }
  return [...ids];
}

// ----------------------------------------------------------------------------
// Running-status broadcaster
//
// Pushes the current set of running session ids to subscribers whenever any
// session's running state may have changed. This lets the sidebar receive live
// updates over SSE instead of polling. Listeners live on globalThis so they
// survive Next.js hot-reload.
// ----------------------------------------------------------------------------

function getRunningListeners(): Set<(ids: string[]) => void> {
  if (!globalThis.__piRunningListeners) globalThis.__piRunningListeners = new Set();
  return globalThis.__piRunningListeners;
}

/** Subscribe to running-session-id changes. Returns an unsubscribe function. */
export function subscribeRunningSessions(listener: (ids: string[]) => void): () => void {
  const listeners = getRunningListeners();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let lastRunningSnapshot = "";

/**
 * Recompute the running-session-id set and, if it changed since the last
 * notification, broadcast it to subscribers.
 */
export function notifyRunningChange(): void {
  const listeners = getRunningListeners();
  if (listeners.size === 0) {
    // A future subscriber receives its own initial snapshot. Clear this one so
    // its first state transition cannot match stale state from an old listener.
    lastRunningSnapshot = "";
    return;
  }
  const ids = getRunningRpcSessionIds();
  const snapshot = JSON.stringify([...ids].sort());
  if (snapshot === lastRunningSnapshot) return;
  lastRunningSnapshot = snapshot;
  for (const listener of listeners) {
    try { listener(ids); } catch { /* ignore listener errors */ }
  }
}

/**
 * Get or create an AgentSession for the given session.
 * For new sessions (sessionFile === ""), pi generates its own id.
 * New sessions resolve enabledModels before construction so the initial model,
 * thinking pin, and SDK scopedModels share one settings snapshot.
 * Pass options.toolNames to pre-configure active tools (empty = all disabled).
 */
export async function startRpcSession(
  sessionId: string,
  sessionFile: string,
  cwd: string | undefined,
  options: RpcSessionStartOptions = {},
): Promise<{ session: AgentSessionWrapper; realSessionId: string }> {
  const { toolNames, initialModel, thinkingLevel, accessMode, strictToolNames, isolatedSessionDir, workflowParent, cloudExecution } = options;
  if (cloudExecution && (!strictToolNames || !isolatedSessionDir || toolNames?.length !== 0 || accessMode !== "approval")) {
    throw new Error("invalid_cloud_executor_scope");
  }
  const registry = getRegistry();
  const locks = getLocks();

  const existing = registry.get(sessionId);
  if (existing?.isAlive()) return { session: existing, realSessionId: sessionId };

  const inflight = locks.get(sessionId);
  if (inflight) return inflight;

  let sessionManager: SessionManager;
  if (sessionFile) {
    sessionManager = SessionManager.open(sessionFile, undefined);
  } else {
    if (!cwd) throw new Error("cwd is required for a new session");
    sessionManager = SessionManager.create(cwd, isolatedSessionDir);
  }
  const sessionCwd = sessionManager.getCwd();
  const finishStartingSession = trackStartingSession(sessionCwd);
  const starting = (async () => {
    let requestEduPiAppAction: (action: DesktopControlInput, signal?: AbortSignal) => Promise<boolean> = async () => false;
    let requestEduPiComputerAction: (action: ComputerUseInput, signal?: AbortSignal) => Promise<ComputerUseBridgeResult> = async () => ({ ok: false, error: "EduPi 桌面窗口未连接" });
    // Some extensions access the SDK's global theme even outside the terminal UI.
    initTheme();
    const agentDir = getAgentDir();
    const toolMode: RpcToolMode = { disabled: toolNames?.length === 0,
      ...(strictToolNames ? { exactToolNames: toolNames ?? [] } : {}) };
    const memoryRecall = createEduPiMemoryRecallAccess(EDUPI_ROOT, { disabled: () => toolMode.disabled });
    const l5StylePromptExtension: ExtensionFactory = (pi) => {
      pi.on("before_agent_start", (event, ctx) => {
        if (toolMode.disabled) return undefined;
        if (normalizeRpcCwd(ctx.sessionManager.getCwd()) !== EDUPI_ROOT) return undefined;
        const freshSnippet = readL5StylePromptSnippetReadOnly();
        const updated = applyL5StylePromptBlock(event.systemPrompt, freshSnippet);
        return updated !== event.systemPrompt ? { systemPrompt: updated } : undefined;
      });
    };
    const hostExtensions = [
      memoryRecall.extension,
      createZhixueLoginGuard(),
      createEduPiMutationGuard(),
      l5StylePromptExtension,
    ];
    const host: { wrapper?: AgentSessionWrapper } = {};
    const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd: sessionCwd, sessionManager, sessionStartEvent }) => {
      const explicitTools = sessionStartEvent?.reason === "fork" ? host.wrapper?.inner.getActiveToolNames() : toolNames;
      const requestedTools = explicitTools === undefined ? readSessionToolNames(sessionManager)
        : saveSessionToolNames(sessionManager, explicitTools);
      toolMode.disabled = requestedTools?.length === 0;
      if (strictToolNames) toolMode.exactToolNames = requestedTools ?? [];
      const normalizedSessionCwd = normalizeRpcCwd(sessionCwd);
      const sessionIsEduPiDataRoot = normalizedSessionCwd === EDUPI_ROOT;
      const sessionIsEduPiCoreRoot = normalizedSessionCwd === EDUPI_CODE_ROOT;

      // Build services first so extension-registered providers are available
      // before the SDK restores the saved model from the session file.
      // Gate untrusted project extensions so opening a repository does not run
      // its .pi/extensions code automatically (see lib/project-trust.ts, #236).
      const trustReloadOptions = projectTrustReloadOptions(sessionCwd, agentDir);
      let teacherContextAppendSystemPromptOverride:
        | ((base: string[]) => string[])
        | undefined;
      try {
        teacherContextAppendSystemPromptOverride = await createEduPiTeacherContextAppendSystemPromptOverride(sessionCwd);
      } catch {
        console.warn("EduPi teacher context is unavailable for this session");
      }
      const safeMode = isSafeModeEnabled();
      if (!process.env.EDUPI_DESKTOP_RSI_URL?.trim()) {
        const port = process.env.PORT?.trim() || "30141";
        process.env.EDUPI_DESKTOP_RSI_URL = `http://127.0.0.1:${port}/api/edupi/rsi`;
      }
      const educationSkillPath = sessionIsEduPiDataRoot ? prepareEducationResources(EDUPI_ROOT, EDUPI_CODE_ROOT, { copySkills: !safeMode }) : undefined;
      const builtinSkillPaths = safeMode && educationSkillPath ? builtinEducationSkillPaths() : [];
      const buildResourceOptions = () => {
        const crystallizedSkillDir =
          sessionIsEduPiDataRoot && !safeMode ? resolveL5CrystallizedSkillsDir() : null;
        const normalSkillPaths = [
          ...(educationSkillPath ? [educationSkillPath] : []),
          ...(crystallizedSkillDir ? [crystallizedSkillDir] : []),
        ];
        return {
          cwd: sessionCwd,
          agentDir,
          // Desktop's owner-controlled broker replaces Core's in-process recall
          // extension; its opaque capabilities cannot cross the daemon boundary.
          additionalExtensionPaths: extensionPaths.filter(file => file !== resolve(EDUPI_CODE_ROOT, "extensions/memory.ts")),
          extensionsOverride: (result: LoadExtensionsResult) => ({ ...result, extensions: result.extensions.filter(extension =>
            normalizeRpcCwd(extension.resolvedPath) !== normalizeRpcCwd(resolve(EDUPI_CODE_ROOT, "extensions/memory.ts"))) }),
          additionalSkillPaths: safeMode ? builtinSkillPaths : normalSkillPaths,
          ...safeModeResourceOptions(safeMode, {
            coreExtensionRoot: EDUPI_CODE_ROOT,
            builtinSkillPaths,
          }),
          ...(teacherContextAppendSystemPromptOverride
            ? { appendSystemPromptOverride: teacherContextAppendSystemPromptOverride }
            : {}),
        };
      };
      const initialResourceOptions = buildResourceOptions();
      const services = await createAgentSessionServices({
        cwd: sessionCwd,
        agentDir,
        resourceLoaderOptions: rpcResourceOptions(initialResourceOptions, toolMode, hostExtensions),
        ...(trustReloadOptions ? { resourceLoaderReloadOptions: trustReloadOptions } : {}),
      });
      services.resourceLoader = createRpcResourceLoader(
        services.resourceLoader,
        () => ({ ...buildResourceOptions(), settingsManager: services.settingsManager }),
        toolMode,
        hostExtensions,
      );
      memoryRecall.bindSummarization(services, sessionManager);
      const defaultProvider = services.settingsManager.getDefaultProvider();
      const defaultModelId = services.settingsManager.getDefaultModel();
      const authModel = initialModel
        ? services.modelRuntime.getModel(initialModel.provider, initialModel.modelId)
        : defaultProvider && defaultModelId
          ? services.modelRuntime.getModel(defaultProvider, defaultModelId)
          : undefined;
      if (authModel) await ensureLoopbackModelAuth(
        authModel,
        () => services.modelRuntime.getAuth(authModel),
        (provider, key) => services.modelRuntime.setRuntimeApiKey(provider, key),
      );
      const scope = await resolveVisibleModels(
        services.modelRuntime,
        services.settingsManager.getEnabledModels(),
      );
      const hasExistingMessages = sessionManager.getBranch().some((entry) => entry.type === "message");
      const initial = hasExistingMessages
        ? { scopedModels: [...scope.scopedModels] }
        : selectInitialModelScope(scope, {
          ...(initialModel ? { requestedModel: initialModel } : {}),
          ...(defaultProvider && defaultModelId
            ? { defaultModel: { provider: defaultProvider, modelId: defaultModelId } }
            : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
        });
      const result = await createAgentSessionFromServices({
        services,
        sessionManager,
        sessionStartEvent,
        ...(initial.model ? { model: initial.model } : {}),
        ...(initial.thinkingLevel ? { thinkingLevel: initial.thinkingLevel } : {}),
        ...(initial.scopedModels.length > 0 ? { scopedModels: initial.scopedModels } : {}),
        // Keep the registry available for a later explicit tool selection. The
        // restricted loader and empty active set make this session tool-free.
        ...(toolMode.disabled || strictToolNames ? { noTools: "builtin" as const } : {}),
        customTools: strictToolNames ? createWorkflowReadTools(sessionCwd) : [
          ...(sessionIsEduPiDataRoot && !safeMode ? [memoryRecall.tool] : []),
          defineTool(createBashToolDefinition(sessionCwd, { shellPath: services.settingsManager.getShellPath(), spawnHook: redactDesktopSpawnContext })),
          ...(!safeMode && !strictToolNames ? [createEduPiWorkflowTool()] : []),
          ...(sessionIsEduPiDataRoot ? [...createEduPiCalendarTools({ projectRoot: EDUPI_ROOT }), createPreparationArtifactTool(EDUPI_ROOT), createEduPiDocumentTool(EDUPI_ROOT), createEduPiPresentationTool(EDUPI_ROOT), createEduPiQrTool(), createEduPiShowImageTool(EDUPI_ROOT), createPrepareTaskTool(EDUPI_ROOT), createStudentEventTool(EDUPI_ROOT), createMemoryWriteTool(EDUPI_ROOT), createMemoryForgetTool(EDUPI_ROOT), createEduPiTaskTool({ projectRoot: EDUPI_ROOT }), createEduPiClassroomTool({ projectRoot: EDUPI_ROOT }), createEduPiUpdateTaskTool({ projectRoot: EDUPI_ROOT }), createEduPiAppControlTool({
            projectRoot: EDUPI_ROOT,
            requestAction: (action, signal) => requestEduPiAppAction(action, signal),
          }), createEduPiComputerUseTool({
            projectRoot: EDUPI_ROOT,
            requestAction: (action, signal) => requestEduPiComputerAction(action, signal),
          }), ...createEduPiZhixueTools(
            EDUPI_ROOT,
            process.env.EDUPI_ZHIXUE_WORKER_PATH
              || (existsSync(resolve(EDUPI_CODE_ROOT, "desktop", "zhixue-login-worker.mjs"))
                ? resolve(EDUPI_CODE_ROOT, "desktop", "zhixue-login-worker.mjs")
                : resolve(process.cwd(), "desktop", "zhixue-login-worker.mjs")),
            process.env.EDUPI_ZHIXUE_SYNC_WORKER_PATH
              || (existsSync(resolve(EDUPI_CODE_ROOT, "desktop", "zhixue-sync-worker.mjs"))
                ? resolve(EDUPI_CODE_ROOT, "desktop", "zhixue-sync-worker.mjs")
                : resolve(process.cwd(), "desktop", "zhixue-sync-worker.mjs")),
          ), ...createEduPiQuestionBankTools(EDUPI_ROOT)] : []),
          ...(sessionIsEduPiCoreRoot && !sessionIsEduPiDataRoot ? [...createEduPiCalendarTools({ projectRoot: EDUPI_CODE_ROOT }), createStudentEventTool(EDUPI_CODE_ROOT), createMemoryWriteTool(EDUPI_CODE_ROOT), createMemoryForgetTool(EDUPI_CODE_ROOT), createEduPiTaskTool({ projectRoot: EDUPI_CODE_ROOT }), createEduPiClassroomTool({ projectRoot: EDUPI_CODE_ROOT }), createEduPiUpdateTaskTool({ projectRoot: EDUPI_CODE_ROOT })] : []),
        ],
      });
      const { session: inner } = result;

      if (inner.model) await ensureLoopbackModelAuth(
        inner.model,
        () => services.modelRuntime.getAuth(inner.model!),
        (provider, key) => services.modelRuntime.setRuntimeApiKey(provider, key),
      );

      const persistedPreferences = await persistExplicitStartupPreferences(
        services.settingsManager,
        sessionStartEvent || cloudExecution ? {} : {
          ...(initialModel ? { model: initialModel } : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
        },
        {
          ...(inner.model
            ? { model: { provider: inner.model.provider, modelId: inner.model.id } }
            : {}),
          thinkingLevel: inner.thinkingLevel,
          supportsThinking: inner.supportsThinking(),
        },
      );
      if (persistedPreferences.modelDefaultChanged) invalidateModelsCache();

      // If specific tool names were requested (non-empty), set the active tools to the
      // requested builtin coding tools PLUS all extension/package tools, so installed
      // extensions stay usable in Pi Web just like in the `pi` CLI.
      if (toolMode.disabled) inner.setActiveToolsByName([]);
      else if (requestedTools) {
        inner.setActiveToolsByName(strictToolNames ? requestedTools : withExtensionTools(inner, requestedTools));
      }
      return { ...result, services, diagnostics: services.diagnostics };
    };

    const runtime = await createAgentSessionRuntime(createRuntime, { cwd: sessionCwd, agentDir, sessionManager });
    const inner = runtime.session;
    const wrapper = new AgentSessionWrapper(inner, runtime, toolMode, memoryRecall, Boolean(strictToolNames), Boolean(isolatedSessionDir),
      strictToolNames && isolatedSessionDir ? workflowParent : undefined, Boolean(cloudExecution));
    host.wrapper = wrapper;
    if (accessMode) wrapper.setAccessMode(accessMode);
    requestEduPiAppAction = (action, signal) => wrapper.requestEduPiAppAction(action, signal);
    requestEduPiComputerAction = (action, signal) => wrapper.requestEduPiComputerAction(action, signal);
    // When all tools are disabled, clear the system prompt entirely.
    // pi's buildSystemPrompt always produces a non-empty prompt even with no tools;
    // keep this forced after extension resource discovery and reloads as well.
    if (toolMode.disabled) {
      wrapper.setForceEmptySystemPrompt(true);
    }
    wrapper.start();

    const realSessionId = inner.sessionId as string;
    const realSessionFile = inner.sessionFile as string | undefined;
    if (realSessionFile) cacheSessionPath(realSessionId, realSessionFile);

    wrapper.onDestroy(() => registry.delete(realSessionId));
    registry.set(realSessionId, wrapper);
    wrapper.beginExtensionBinding({ forceEmptySystemPrompt: toolMode.disabled });

    return { session: wrapper, realSessionId };
  })().catch((error) => {
    recordStartupDiagnostic({
      stage: "session_start",
      component: "pi-agent-session",
      error,
    });
    throw error;
  }).finally(() => {
    locks.delete(sessionId);
    finishStartingSession();
  });

  locks.set(sessionId, starting);
  return starting;
}
