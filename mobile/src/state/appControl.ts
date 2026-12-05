// Unified Full-App Agent Control Plane (M60)
// Powers BOTH Text Chat (`edupi-app-action`) and Full-Duplex Voice (WS `app_control`)
// with a single strongly-typed command schema, live state snapshot collector,
// reactive screen/modal dispatcher, undo stack, and persisted replay-protection guard.

import * as SecureStore from 'expo-secure-store';

import {
  getBotPrefsSync,
  hydrateBotPrefs,
  updateBotPrefsGlobal,
  type BotVoicePreferences,
} from '@/state/botPrefs';
import {
  clearClassRoleOverride,
  saveClassRoleOverride,
  type TeacherClassRole,
} from '@/state/classRole';
import {
  getProactivePrefsSync,
  readProactivePrefs,
  updateProactivePrefsGlobal,
  type ProactiveAutonomyPrefs,
  type ProactiveDomain,
} from '@/state/proactivePulse';
import {
  getThemePrefsSnapshot,
  hydrateThemePrefs,
  isValidAccentPreset,
  setAccentPresetGlobal,
  setAppearancePreferenceGlobal,
  type EduPiAccentPreset,
  type EduPiAppearancePreference,
} from '@/theme';
import {
  getThinkingDisplayModeSync,
  loadThinkingDisplayMode,
  saveThinkingDisplayMode,
  type ThinkingDisplayMode,
} from '@/ui/ThinkingMorphCard';
import type { BotAvatarAppearance, RealtimeProviderId } from '@/utils/botCallState';

export type AppNavTarget =
  | 'home'
  | 'classes'
  | 'homeroom'
  | 'tasks'
  | 'workbench'
  | 'chat'
  | 'classroom_live'
  | 'schedule'
  | 'settings'
  | 'zhixue'
  | 'question_bank'
  | 'student'
  | 'templates'
  | 'classroom_studio'
  | 'homework_action'
  | 'cloud_space'
  | 'mentor_pair';

export type AppSheetTarget =
  | 'quick_snap'
  | 'global_search'
  | 'classroom_standards'
  | 'ai_config'
  | 'delivery_policy'
  | 'harness_skills'
  | 'core_capabilities'
  | 'connectors'
  | 'reminders'
  | 'urgent_call'
  | 'account'
  | 'wslh_connect'
  | 'changelog'
  | 'onboarding'
  | 'realtime_call'
  | 'calendar_import'
  | 'task_create'
  | 'observation_create'
  | 'class_role'
  | 'homeroom_customize';

export type AppControlCommand =
  | { op: 'set_appearance'; mode: EduPiAppearancePreference }
  | { op: 'set_accent_color'; preset: EduPiAccentPreset }
  | {
      op: 'set_proactive_pref';
      patch: Partial<Omit<ProactiveAutonomyPrefs, 'domains'>> & {
        domains?: Partial<Record<ProactiveDomain, boolean>>;
      };
    }
  | { op: 'set_thinking_display'; mode: ThinkingDisplayMode }
  | { op: 'set_bot_appearance'; patch: Partial<BotAvatarAppearance> }
  | {
      op: 'set_voice_prefs';
      patch: {
        provider?: RealtimeProviderId;
        voice?: string;
        autoGreeting?: boolean;
      };
    }
  | {
      op: 'set_call_controls';
      patch: {
        muted?: boolean;
        showCaptions?: boolean;
        poke?: boolean;
        settingsOpen?: boolean;
        textInputOpen?: boolean;
        endCall?: boolean;
      };
    }
  | {
      op: 'set_class_role';
      classKey?: string;
      role?: TeacherClassRole;
      subjectLabel?: string;
      resetAuto?: boolean;
    }
  | { op: 'switch_workspace'; workspaceId: string }
  | { op: 'switch_wslh_class'; classIdOrName: string }
  | { op: 'navigate'; target: AppNavTarget; params?: Record<string, string> }
  | { op: 'go_back' }
  | { op: 'open_sheet'; sheet: AppSheetTarget; params?: Record<string, string> }
  | { op: 'close_sheet'; sheet?: AppSheetTarget | 'current' | 'all' }
  | {
      op: 'classroom_live_control';
      action:
        | 'start_recording'
        | 'stop_recording'
        | 'open_recording'
        | 'open_export'
        | 'close_export'
        | 'play'
        | 'pause'
        | 'seek_sec'
        | 'set_rate'
        | 'switch_tab';
      recordingId?: string;
      lessonTitle?: string;
      seconds?: number;
      rate?: number;
      tab?: 'summary' | 'analytics' | 'mindmap' | 'transcript';
    }
  | {
      op: 'chat_control';
      action: 'new_session' | 'open_history' | 'close_history' | 'cancel_turn';
    }
  | { op: 'trigger_demo'; demo: 'live_activity' | 'urgent_call_instant' }
  | { op: 'invalidate_queries'; scopes?: string[] };

export interface AppControlActionEnvelope {
  action_id: string;
  summary: string;
  commands: AppControlCommand[];
}

export interface ClientAppStateSnapshot {
  appearance: {
    mode: EduPiAppearancePreference;
    is_dark: boolean;
    accent_preset: EduPiAccentPreset;
  };
  proactive: {
    enabled: boolean;
    local_alerts_enabled: boolean;
    quiet_hours_enabled: boolean;
    show_quick_close_card: boolean;
    sound_mode: ProactiveAutonomyPrefs['soundMode'];
    domains: Record<ProactiveDomain, boolean>;
  };
  chat: {
    thinking_display: ThinkingDisplayMode;
  };
  bot: BotVoicePreferences;
  navigation: {
    current_route: string;
    open_sheet: AppSheetTarget | null;
  };
  workspace: {
    workspace_id: string | null;
    workspaces: { id: string; mode: string }[];
    wslh_linked: boolean;
    wslh_active_class_id: string;
    wslh_active_class_name: string;
    wslh_classes: { classId: string; className: string }[];
  };
  call: {
    active: boolean;
    muted: boolean;
    show_captions: boolean;
    settings_open: boolean;
    text_input_open: boolean;
  };
}

export interface AppControlRuntimeBridge {
  navigate: (target: AppNavTarget, params?: Record<string, string>) => void;
  goBack: () => void;
  openSheet: (sheet: AppSheetTarget, params?: Record<string, string>) => void;
  closeSheet: (sheet?: AppSheetTarget | 'current' | 'all') => void;
  switchWorkspace: (workspaceId: string) => Promise<boolean>;
  switchWslhClass: (classIdOrName: string) => Promise<boolean>;
  triggerDemo: (demo: 'live_activity' | 'urgent_call_instant') => Promise<boolean>;
  invalidateQueries: (scopes?: string[]) => void;
  getNavAndWorkspaceState: () => {
    currentRoute: string;
    openSheet: AppSheetTarget | null;
    workspaceId: string | null;
    workspaces: { id: string; mode: string }[];
    wslhLinked: boolean;
    wslhActiveClassId: string;
    wslhActiveClassName: string;
    wslhClasses: { classId: string; className: string }[];
  };
  showActionToast?: (summary: string, undoToken?: string | null) => void;
}

export interface InAppBrowserFilePayload {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
}

export type AppControlScreenEvent =
  | { type: 'call_controls'; patch: Extract<AppControlCommand, { op: 'set_call_controls' }>['patch'] }
  | { type: 'classroom_live'; command: Extract<AppControlCommand, { op: 'classroom_live_control' }> }
  | { type: 'chat'; command: Extract<AppControlCommand, { op: 'chat_control' }> }
  | { type: 'chat_attach_file'; file: InAppBrowserFilePayload }
  | { type: 'close_sheet'; sheet: AppSheetTarget | 'current' | 'all' };

type ScreenEventListener = (ev: AppControlScreenEvent) => void;
type InAppBrowserHandler = (url: string, title?: string) => void;

const EXECUTED_ACTIONS_KEY = 'edupi_executed_app_actions_v1';
const MAX_EXECUTED_ACTIONS = 80;
const IN_APP_BROWSER_DOMAIN_SUFFIXES = ['jyeoo.com', '21cnjy.com'];

let runtimeBridge: AppControlRuntimeBridge | null = null;
let inAppBrowserHandler: InAppBrowserHandler | null = null;
let pendingChatAttachFile: InAppBrowserFilePayload | null = null;
const screenListeners = new Set<ScreenEventListener>();
const executedActionIds = new Set<string>();
let executedLoaded = false;

export function shouldOpenInInAppBrowser(rawUrl: string): boolean {
  const clean = rawUrl.trim();
  if (!/^https?:\/\//i.test(clean)) return false;
  try {
    const host = new URL(clean).hostname.toLowerCase();
    return IN_APP_BROWSER_DOMAIN_SUFFIXES.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

export function registerInAppBrowserHandler(handler: InAppBrowserHandler): () => void {
  inAppBrowserHandler = handler;
  return () => {
    if (inAppBrowserHandler === handler) {
      inAppBrowserHandler = null;
    }
  };
}

export function openInAppBrowserGlobal(url: string, title?: string): boolean {
  const clean = url.trim();
  if (!/^https?:\/\//i.test(clean) || !inAppBrowserHandler) return false;
  inAppBrowserHandler(clean, title?.trim() || undefined);
  return true;
}

export function emitChatAttachFile(file: InAppBrowserFilePayload): void {
  pendingChatAttachFile = file;
  emitScreenEvent({ type: 'chat_attach_file', file });
}

export function consumePendingChatAttachFile(): InAppBrowserFilePayload | null {
  const next = pendingChatAttachFile;
  pendingChatAttachFile = null;
  return next;
}

type ClassroomLiveCmd = Extract<AppControlCommand, { op: 'classroom_live_control' }>;
let pendingClassroomCommands: ClassroomLiveCmd[] = [];

export function queuePendingClassroomCommand(cmd: ClassroomLiveCmd): void {
  pendingClassroomCommands = [...pendingClassroomCommands.slice(-7), cmd];
}

export function drainPendingClassroomCommands(): ClassroomLiveCmd[] {
  if (pendingClassroomCommands.length === 0) return [];
  const items = pendingClassroomCommands;
  pendingClassroomCommands = [];
  return items;
}

export function broadcastCloseLocalSheets(sheet: AppSheetTarget | 'current' | 'all' = 'all'): void {
  emitScreenEvent({ type: 'close_sheet', sheet });
}

let liveCallState = {
  active: false,
  muted: false,
  show_captions: true,
  settings_open: false,
  text_input_open: false,
};

interface UndoEntry {
  token: string;
  label: string;
  inverseCommands: AppControlCommand[];
}

const undoEntries = new Map<string, UndoEntry>();

export function registerAppControlRuntime(bridge: AppControlRuntimeBridge): () => void {
  runtimeBridge = bridge;
  return () => {
    if (runtimeBridge === bridge) {
      runtimeBridge = null;
    }
  };
}

export function subscribeAppControlEvents(listener: ScreenEventListener): () => void {
  screenListeners.add(listener);
  return () => {
    screenListeners.delete(listener);
  };
}

function emitScreenEvent(ev: AppControlScreenEvent) {
  for (const fn of screenListeners) {
    try {
      fn(ev);
    } catch {
      // ignore listener errors
    }
  }
}

export function updateLiveCallControlState(patch: Partial<typeof liveCallState>): void {
  liveCallState = { ...liveCallState, ...patch };
}

export async function hydrateExecutedAppActions(): Promise<void> {
  if (executedLoaded) return;
  executedLoaded = true;
  try {
    const raw = await SecureStore.getItemAsync(EXECUTED_ACTIONS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const id of parsed) {
        if (typeof id === 'string' && id.trim()) executedActionIds.add(id.trim());
      }
    }
  } catch {
    // non-fatal
  }
}

export function hasExecutedAppAction(actionId: string): boolean {
  return executedActionIds.has(actionId);
}

export function markAppActionExecuted(actionId: string): void {
  const clean = actionId.trim();
  if (!clean) return;
  executedActionIds.add(clean);
  const trimmed = Array.from(executedActionIds).slice(-MAX_EXECUTED_ACTIONS);
  executedActionIds.clear();
  for (const id of trimmed) executedActionIds.add(id);
  void SecureStore.setItemAsync(EXECUTED_ACTIONS_KEY, JSON.stringify(trimmed)).catch(() => {});
}

export function collectAppControlSnapshot(): ClientAppStateSnapshot {
  const theme = getThemePrefsSnapshot();
  const proactive = getProactivePrefsSync();
  const bot = getBotPrefsSync();
  const navWs = runtimeBridge?.getNavAndWorkspaceState() ?? {
    currentRoute: '/',
    openSheet: null,
    workspaceId: null,
    workspaces: [],
    wslhLinked: false,
    wslhActiveClassId: '',
    wslhActiveClassName: '',
    wslhClasses: [],
  };
  return {
    appearance: {
      mode: theme.appearancePreference,
      is_dark: theme.isDark,
      accent_preset: theme.accentPreset,
    },
    proactive: {
      enabled: proactive.enabled,
      local_alerts_enabled: proactive.localAlertsEnabled,
      quiet_hours_enabled: proactive.quietHoursEnabled,
      show_quick_close_card: proactive.showQuickCloseCard,
      sound_mode: proactive.soundMode,
      domains: { ...proactive.domains },
    },
    chat: {
      thinking_display: getThinkingDisplayModeSync(),
    },
    bot: { ...bot },
    navigation: {
      current_route: navWs.currentRoute,
      open_sheet: navWs.openSheet,
    },
    workspace: {
      workspace_id: navWs.workspaceId,
      workspaces: navWs.workspaces.slice(0, 8),
      wslh_linked: navWs.wslhLinked,
      wslh_active_class_id: navWs.wslhActiveClassId,
      wslh_active_class_name: navWs.wslhActiveClassName,
      wslh_classes: navWs.wslhClasses.slice(0, 12),
    },
    call: { ...liveCallState },
  };
}

export async function undoAppControlAction(undoToken: string): Promise<boolean> {
  const entry = undoEntries.get(undoToken);
  if (!entry) return false;
  undoEntries.delete(undoToken);
  await executeAppControlCommands(entry.inverseCommands, {
    summary: `已撤销：${entry.label}`,
    silentToast: false,
    recordUndo: false,
  });
  return true;
}

export function canUndoAppControlAction(undoToken: string | null | undefined): boolean {
  return Boolean(undoToken && undoEntries.has(undoToken));
}

export async function executeAppControlCommands(
  commands: readonly AppControlCommand[],
  options?: {
    actionId?: string;
    summary?: string;
    silentToast?: boolean;
    recordUndo?: boolean;
  },
): Promise<{
  appliedCount: number;
  undoToken: string | null;
}> {
  if (!Array.isArray(commands) || commands.length === 0) {
    return { appliedCount: 0, undoToken: null };
  }

  // Ensure local stores are hydrated once (single-flight cached; never clobbers live mutations)
  await Promise.all([
    hydrateThemePrefs(),
    readProactivePrefs(),
    hydrateBotPrefs(),
    loadThinkingDisplayMode(),
  ]);

  const recordUndo = options?.recordUndo !== false;
  const inverse: AppControlCommand[] = [];
  let appliedCount = 0;

  for (const cmd of commands) {
    if (!cmd || typeof cmd !== 'object' || typeof cmd.op !== 'string') continue;

    switch (cmd.op) {
      case 'set_appearance': {
        if (cmd.mode === 'system' || cmd.mode === 'light' || cmd.mode === 'dark') {
          const prev = getThemePrefsSnapshot().appearancePreference;
          if (recordUndo && prev !== cmd.mode) {
            inverse.push({ op: 'set_appearance', mode: prev });
          }
          setAppearancePreferenceGlobal(cmd.mode);
          appliedCount += 1;
        }
        break;
      }

      case 'set_accent_color': {
        if (isValidAccentPreset(cmd.preset)) {
          const prev = getThemePrefsSnapshot().accentPreset;
          if (recordUndo && prev !== cmd.preset) {
            inverse.push({ op: 'set_accent_color', preset: prev });
          }
          setAccentPresetGlobal(cmd.preset);
          appliedCount += 1;
        }
        break;
      }

      case 'set_proactive_pref': {
        const prev = getProactivePrefsSync();
        if (recordUndo) {
          inverse.push({
            op: 'set_proactive_pref',
            patch: {
              enabled: prev.enabled,
              localAlertsEnabled: prev.localAlertsEnabled,
              quietHoursEnabled: prev.quietHoursEnabled,
              showQuickCloseCard: prev.showQuickCloseCard,
              soundMode: prev.soundMode,
              domains: { ...prev.domains },
            },
          });
        }
        await updateProactivePrefsGlobal(cmd.patch || {});
        appliedCount += 1;
        break;
      }

      case 'set_thinking_display': {
        if (cmd.mode === 'show' || cmd.mode === 'hide') {
          const prev = getThinkingDisplayModeSync();
          if (recordUndo && prev !== cmd.mode) {
            inverse.push({ op: 'set_thinking_display', mode: prev });
          }
          saveThinkingDisplayMode(cmd.mode);
          appliedCount += 1;
        }
        break;
      }

      case 'set_bot_appearance': {
        const prev = getBotPrefsSync();
        if (recordUndo) {
          inverse.push({
            op: 'set_bot_appearance',
            patch: {
              shape: prev.shape,
              shading: prev.shading,
              headphones: prev.headphones,
              hat: prev.hat,
              glasses: prev.glasses,
              bowTie: prev.bowTie,
            },
          });
        }
        await updateBotPrefsGlobal(cmd.patch || {});
        appliedCount += 1;
        break;
      }

      case 'set_voice_prefs': {
        const prev = getBotPrefsSync();
        if (recordUndo) {
          inverse.push({
            op: 'set_voice_prefs',
            patch: {
              provider: prev.provider,
              voice: prev.voice,
              autoGreeting: prev.autoGreeting,
            },
          });
        }
        await updateBotPrefsGlobal(cmd.patch || {});
        appliedCount += 1;
        break;
      }

      case 'set_call_controls': {
        emitScreenEvent({ type: 'call_controls', patch: cmd.patch || {} });
        appliedCount += 1;
        break;
      }

      case 'set_class_role': {
        const navWs = runtimeBridge?.getNavAndWorkspaceState();
        const key = (cmd.classKey || navWs?.wslhActiveClassId || 'default').trim();
        if (cmd.resetAuto) {
          await clearClassRoleOverride(key);
          appliedCount += 1;
        } else if (
          cmd.role === 'homeroom_and_subject' ||
          cmd.role === 'homeroom_only' ||
          cmd.role === 'subject_only'
        ) {
          await saveClassRoleOverride(key, {
            role: cmd.role,
            subjectLabel: cmd.subjectLabel,
          });
          appliedCount += 1;
        }
        break;
      }

      case 'switch_workspace': {
        if (cmd.workspaceId && runtimeBridge) {
          const ok = await runtimeBridge.switchWorkspace(cmd.workspaceId);
          if (ok) appliedCount += 1;
        }
        break;
      }

      case 'switch_wslh_class': {
        if (cmd.classIdOrName && runtimeBridge) {
          const ok = await runtimeBridge.switchWslhClass(cmd.classIdOrName);
          if (ok) appliedCount += 1;
        }
        break;
      }

      case 'navigate': {
        if (runtimeBridge) {
          runtimeBridge.navigate(cmd.target, cmd.params);
          appliedCount += 1;
        }
        break;
      }

      case 'go_back': {
        if (runtimeBridge) {
          runtimeBridge.goBack();
          appliedCount += 1;
        }
        break;
      }

      case 'open_sheet': {
        if (runtimeBridge) {
          runtimeBridge.openSheet(cmd.sheet, cmd.params);
          appliedCount += 1;
        }
        break;
      }

      case 'close_sheet': {
        const target = cmd.sheet ?? 'all';
        runtimeBridge?.closeSheet(target);
        emitScreenEvent({ type: 'close_sheet', sheet: target });
        appliedCount += 1;
        break;
      }

      case 'classroom_live_control': {
        const curRoute = runtimeBridge?.getNavAndWorkspaceState().currentRoute ?? '';
        const onClassroomScreen = curRoute.includes('classroom-live');
        if (!onClassroomScreen) {
          queuePendingClassroomCommand(cmd);
          if (
            runtimeBridge &&
            (cmd.action === 'start_recording' ||
              cmd.action === 'open_recording' ||
              cmd.action === 'open_export')
          ) {
            const params: Record<string, string> = {};
            if (cmd.action === 'start_recording') params.autoStart = '1';
            if (cmd.recordingId) params.recordingId = cmd.recordingId;
            if (cmd.lessonTitle) params.lessonTitle = cmd.lessonTitle;
            runtimeBridge.navigate('classroom_live', params);
          }
        } else {
          emitScreenEvent({ type: 'classroom_live', command: cmd });
        }
        appliedCount += 1;
        break;
      }

      case 'chat_control': {
        emitScreenEvent({ type: 'chat', command: cmd });
        appliedCount += 1;
        break;
      }

      case 'trigger_demo': {
        if (runtimeBridge) {
          const ok = await runtimeBridge.triggerDemo(cmd.demo);
          if (ok) appliedCount += 1;
        }
        break;
      }

      case 'invalidate_queries': {
        runtimeBridge?.invalidateQueries(cmd.scopes);
        appliedCount += 1;
        break;
      }
    }
  }

  let undoToken: string | null = null;
  if (recordUndo && inverse.length > 0) {
    undoToken = `undo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    undoEntries.set(undoToken, {
      token: undoToken,
      label: options?.summary || '应用设置变更',
      inverseCommands: inverse.reverse(),
    });
    // Cap undo stack to 12 entries
    if (undoEntries.size > 12) {
      const oldestKey = undoEntries.keys().next().value;
      if (oldestKey) undoEntries.delete(oldestKey);
    }
  }

  if (options?.actionId) {
    markAppActionExecuted(options.actionId);
  }

  if (!options?.silentToast && options?.summary && appliedCount > 0) {
    runtimeBridge?.showActionToast?.(options.summary, undoToken);
  }

  return { appliedCount, undoToken };
}
