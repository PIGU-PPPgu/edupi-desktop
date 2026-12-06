import * as SecureStore from 'expo-secure-store';
import { type SFSymbol } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  L4Action,
  L4CockpitPayload,
  L4Domain,
  L4OpportunityRecord,
  MobileTask,
  MobileTimetableItem,
  ReminderRecord,
} from '@/api';
import type {
  WslhAttendanceEntry,
  WslhDashboardStats,
  WslhDutyToday,
  WslhHeartbeatItem,
  WslhMobileReminderItem,
  WslhRiskItem,
} from '@/api/wslh/types';
import { formatPeriodLabel, getTodayIso } from '@/utils/date';
import type { NotificationSoundMode } from '@/utils/notificationScheduler';

const PREFS_STORAGE_KEY = 'edupi_l4_proactive_prefs_v1';

export type ProactiveDomain = 'lesson_prep' | 'attendance_duty' | 'risk_followup' | 'fact_review';

export interface ProactiveAutonomyPrefs {
  enabled: boolean;
  domains: Record<ProactiveDomain, boolean>;
  localAlertsEnabled: boolean;
  quietHoursEnabled: boolean; // 21:30 - 07:00
  showQuickCloseCard: boolean;
  soundMode: NotificationSoundMode;
}

export const DEFAULT_PROACTIVE_PREFS: ProactiveAutonomyPrefs = {
  enabled: true,
  domains: {
    lesson_prep: true,
    attendance_duty: true,
    risk_followup: true,
    fact_review: true,
  },
  localAlertsEnabled: true,
  quietHoursEnabled: true,
  showQuickCloseCard: true,
  soundMode: 'edupi',
};

export type ProactiveActionKind =
  | 'open_attendance'
  | 'open_duty'
  | 'open_risk'
  | 'open_tasks'
  | 'open_review'
  | 'open_reminders'
  | 'open_artifact_draft'
  | 'configure_deliverable_style'
  | 'open_chat_prompt';

export interface ProactivePulseItem {
  id: string;
  domain: ProactiveDomain;
  source: 'edupi_l4_cloud' | 'edupi' | 'wslh_heartbeat' | 'wslh_reminder' | 'wslh_live';
  urgency: 'high' | 'medium' | 'calm';
  icon: SFSymbol;
  title: string;
  detail: string;
  actionLabel: string;
  actionKind: ProactiveActionKind;
  targetId?: string;
  chatPrompt?: string;
  wslhHeartbeatId?: string;
  wslhReminderId?: string;
  workCaseId?: string;
  artifactId?: string | null;
  l4Domain?: L4Domain;
  l4Action?: L4Action;
  l4DraftReady?: boolean;
  deliverableType?: L4OpportunityRecord['deliverable_type'];
  outputFormat?: L4OpportunityRecord['output_format'];
  needsStyleInterview?: boolean;
  fileCard?: string | null;
  score?: number;
  evidenceCount?: number;
  nextWakeupAt?: string | null;
}

let cachedProactivePrefs: ProactiveAutonomyPrefs = DEFAULT_PROACTIVE_PREFS;
let proactivePrefsHydrated = false;
let proactiveMutationEpoch = 0;
let proactiveHydratePromise: Promise<ProactiveAutonomyPrefs> | null = null;
const proactiveListeners = new Set<(next: ProactiveAutonomyPrefs) => void>();

function notifyProactiveListeners() {
  for (const fn of proactiveListeners) {
    try {
      fn(cachedProactivePrefs);
    } catch {
      // ignore
    }
  }
}

export function getProactivePrefsSync(): ProactiveAutonomyPrefs {
  return cachedProactivePrefs;
}

export function subscribeProactivePrefs(
  listener: (next: ProactiveAutonomyPrefs) => void,
): () => void {
  proactiveListeners.add(listener);
  return () => {
    proactiveListeners.delete(listener);
  };
}

export async function readProactivePrefs(): Promise<ProactiveAutonomyPrefs> {
  if (proactivePrefsHydrated) return cachedProactivePrefs;
  if (proactiveHydratePromise) return proactiveHydratePromise;
  const startEpoch = proactiveMutationEpoch;
  proactiveHydratePromise = (async () => {
    try {
      const raw = await SecureStore.getItemAsync(PREFS_STORAGE_KEY);
      if (!raw || proactiveMutationEpoch !== startEpoch) {
        proactivePrefsHydrated = true;
        return cachedProactivePrefs;
      }
      const parsed = JSON.parse(raw) as Partial<ProactiveAutonomyPrefs>;
      const resolved: ProactiveAutonomyPrefs = {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        localAlertsEnabled:
          typeof parsed.localAlertsEnabled === 'boolean' ? parsed.localAlertsEnabled : true,
        quietHoursEnabled:
          typeof parsed.quietHoursEnabled === 'boolean' ? parsed.quietHoursEnabled : true,
        showQuickCloseCard:
          typeof parsed.showQuickCloseCard === 'boolean' ? parsed.showQuickCloseCard : true,
        soundMode:
          parsed.soundMode === 'default' || parsed.soundMode === 'silent' || parsed.soundMode === 'edupi'
            ? parsed.soundMode
            : 'edupi',
        domains: {
          lesson_prep: parsed.domains?.lesson_prep ?? true,
          attendance_duty: parsed.domains?.attendance_duty ?? true,
          risk_followup: parsed.domains?.risk_followup ?? true,
          fact_review: parsed.domains?.fact_review ?? true,
        },
      };
      cachedProactivePrefs = resolved;
      proactivePrefsHydrated = true;
      notifyProactiveListeners();
      return resolved;
    } catch {
      proactivePrefsHydrated = true;
      return cachedProactivePrefs;
    } finally {
      proactiveHydratePromise = null;
    }
  })();
  return proactiveHydratePromise;
}

export async function saveProactivePrefs(next: ProactiveAutonomyPrefs): Promise<void> {
  proactiveMutationEpoch += 1;
  cachedProactivePrefs = next;
  proactivePrefsHydrated = true;
  notifyProactiveListeners();
  try {
    await SecureStore.setItemAsync(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal in restricted environments
  }
}

export async function updateProactivePrefsGlobal(
  patch: Partial<Omit<ProactiveAutonomyPrefs, 'domains'>> & {
    domains?: Partial<Record<ProactiveDomain, boolean>>;
  },
): Promise<ProactiveAutonomyPrefs> {
  if (!proactivePrefsHydrated) {
    await readProactivePrefs();
  }
  const base = cachedProactivePrefs;
  const next: ProactiveAutonomyPrefs = {
    ...base,
    ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
    ...(typeof patch.localAlertsEnabled === 'boolean'
      ? { localAlertsEnabled: patch.localAlertsEnabled }
      : {}),
    ...(typeof patch.quietHoursEnabled === 'boolean'
      ? { quietHoursEnabled: patch.quietHoursEnabled }
      : {}),
    ...(typeof patch.showQuickCloseCard === 'boolean'
      ? { showQuickCloseCard: patch.showQuickCloseCard }
      : {}),
    ...(patch.soundMode === 'default' || patch.soundMode === 'silent' || patch.soundMode === 'edupi'
      ? { soundMode: patch.soundMode }
      : {}),
    domains: {
      ...base.domains,
      ...(patch.domains ?? {}),
    },
  };
  await saveProactivePrefs(next);
  return next;
}

const DISMISSED_PULSE_STORAGE_KEY = 'edupi_l4_dismissed_pulse_ids_v1';
const DISMISSED_PULSE_TTL_MS = 14 * 86_400_000;
const DISMISSED_PULSE_MAX = 160;

interface StoredDismissedEntry {
  id: string;
  at: number;
}

let cachedDismissedEntries: StoredDismissedEntry[] = [];
let cachedDismissedIds: string[] = [];
let dismissedHydrated = false;
const dismissedListeners = new Set<(ids: string[]) => void>();

function pruneDismissedEntries(raw: unknown, nowMs = Date.now()): StoredDismissedEntry[] {
  if (!Array.isArray(raw)) return [];
  const cutoff = nowMs - DISMISSED_PULSE_TTL_MS;
  const seen = new Set<string>();
  const out: StoredDismissedEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { id?: unknown; at?: unknown };
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const at = typeof rec.at === 'number' && Number.isFinite(rec.at) ? rec.at : nowMs;
    if (!id || at < cutoff || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, at });
    if (out.length >= DISMISSED_PULSE_MAX) break;
  }
  return out;
}

function notifyDismissedListeners() {
  for (const fn of dismissedListeners) {
    fn(cachedDismissedIds);
  }
}

async function readDismissedPulseIds(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(DISMISSED_PULSE_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const merged = pruneDismissedEntries([...cachedDismissedEntries, ...(Array.isArray(parsed) ? parsed : [])]);
    cachedDismissedEntries = merged;
    cachedDismissedIds = merged.map((e) => e.id);
    dismissedHydrated = true;
    notifyDismissedListeners();
    return cachedDismissedIds;
  } catch {
    dismissedHydrated = true;
    return cachedDismissedIds;
  }
}

async function persistDismissedPulseId(id: string): Promise<void> {
  const clean = id.trim();
  if (!clean) return;
  const next = pruneDismissedEntries([{ id: clean, at: Date.now() }, ...cachedDismissedEntries]);
  cachedDismissedEntries = next;
  cachedDismissedIds = next.map((e) => e.id);
  notifyDismissedListeners();
  try {
    await SecureStore.setItemAsync(DISMISSED_PULSE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal in restricted environments
  }
}

export function resetCachedDismissedPulseIds(): void {
  cachedDismissedEntries = [];
  cachedDismissedIds = [];
  dismissedHydrated = false;
  notifyDismissedListeners();
}

export function useProactivePrefs() {
  const [prefs, setPrefs] = useState<ProactiveAutonomyPrefs>(() => cachedProactivePrefs);
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => cachedDismissedIds);

  useEffect(() => {
    let active = true;
    const unsub = subscribeProactivePrefs((next) => {
      if (active) setPrefs(next);
    });
    const onDismissed = (nextIds: string[]) => {
      if (active) setDismissedIds(nextIds);
    };
    dismissedListeners.add(onDismissed);
    if (!proactivePrefsHydrated) {
      void readProactivePrefs().then((stored) => {
        if (active) setPrefs(stored);
      });
    }
    if (!dismissedHydrated) {
      void readDismissedPulseIds().then((ids) => {
        if (active) setDismissedIds(ids);
      });
    }
    return () => {
      active = false;
      unsub();
      dismissedListeners.delete(onDismissed);
    };
  }, []);

  const updatePrefs = useCallback((updater: (prev: ProactiveAutonomyPrefs) => ProactiveAutonomyPrefs) => {
    const next = updater(cachedProactivePrefs);
    void saveProactivePrefs(next);
  }, []);

  const dismissLocal = useCallback((id: string) => {
    void persistDismissedPulseId(id);
  }, []);

  return { prefs, updatePrefs, dismissedIds, dismissLocal };
}

function mapL4DomainToLocal(domain: L4Domain): ProactiveDomain {
  if (domain === 'g1_prep' || domain === 'g4_reflection') return 'lesson_prep';
  if (domain === 'g3_admin') return 'fact_review';
  return 'risk_followup';
}

function l4DomainIcon(domain: L4Domain, draftReady: boolean): SFSymbol {
  if (domain === 'safety') return 'exclamationmark.shield';
  if (draftReady) return 'doc.text.fill';
  if (domain === 'g1_prep') return 'sparkles';
  if (domain === 'g2_followup') return 'person.crop.circle.badge.exclamationmark';
  if (domain === 'g3_admin') return 'calendar.badge.clock';
  if (domain === 'g4_reflection') return 'note.text';
  return 'bubble.left.and.bubble.right';
}

export function buildProactivePulse(params: {
  prefs: ProactiveAutonomyPrefs;
  dismissedIds: string[];
  todayTimetable: MobileTimetableItem[];
  pendingTasks: MobileTask[];
  reviewTasks: MobileTask[];
  pendingFactsCount: number;
  unackedReminders: ReminderRecord[];
  l4Cockpit?: L4CockpitPayload | null;
  canManageHomeroom?: boolean;
  canTeachSubject?: boolean;
  wslhLinked: boolean;
  wslhClassName?: string;
  wslhDash?: WslhDashboardStats | null;
  wslhAttendance?: WslhAttendanceEntry[];
  wslhDutyToday?: WslhDutyToday | null;
  wslhRisks?: WslhRiskItem[];
  wslhHeartbeats?: WslhHeartbeatItem[];
  wslhMobileReminders?: WslhMobileReminderItem[];
}): ProactivePulseItem[] {
  const { prefs, dismissedIds } = params;
  const cloudEnabled = params.l4Cockpit?.policy ? params.l4Cockpit.policy.enabled : true;
  if (!prefs.enabled || !cloudEnabled) return [];

  const todayIso = getTodayIso();
  const items: ProactivePulseItem[] = [];
  const seenKeys = new Set<string>();
  const push = (item: ProactivePulseItem, bypassDomainGate = false) => {
    if (dismissedIds.includes(item.id)) return;
    if (!bypassDomainGate && !prefs.domains[item.domain]) return;
    if (seenKeys.has(item.id)) return;
    seenKeys.add(item.id);
    items.push(item);
  };

  const canManageHomeroom = params.canManageHomeroom !== false;
  const canTeachSubject = params.canTeachSubject !== false;

  // 0. Real Cloud Core L4 Opportunities (6-dim priority + 5-action decision machine + background drafts)
  let cloudHasPrep = false;
  const cloudTaskIds = new Set<string>();
  if (params.l4Cockpit && Array.isArray(params.l4Cockpit.opportunities)) {
    for (const opp of params.l4Cockpit.opportunities.slice(0, 6)) {
      const isSafety = opp.domain === 'safety';
      if (!canTeachSubject && (opp.domain === 'g1_prep' || opp.domain === 'g4_reflection')) {
        continue;
      }
      const draftReady = opp.state === 'act_draft_ready' && Boolean(opp.artifact_id);
      if (opp.domain === 'g1_prep') cloudHasPrep = true;
      if (opp.task_id) cloudTaskIds.add(opp.task_id);

      const urgency: ProactivePulseItem['urgency'] =
        isSafety || opp.action === 'escalate' || (opp.priority?.score ?? 0) >= 78
          ? 'high'
          : draftReady || (opp.priority?.score ?? 0) >= 56
            ? 'medium'
            : 'calm';

      const needsStyle = opp.needs_style_interview === true;
      push(
        {
          id: `l4-opp:${opp.work_case_id}`,
          domain: mapL4DomainToLocal(opp.domain),
          source: 'edupi_l4_cloud',
          urgency,
          icon: needsStyle ? 'slider.horizontal.3' : l4DomainIcon(opp.domain, draftReady),
          title: opp.title,
          detail: opp.partner_summary || opp.summary,
          actionLabel: needsStyle
            ? '定版式(30秒)'
            : draftReady
              ? opp.output_format === 'pptx'
                ? '查看 PPT'
                : opp.output_format === 'docx'
                  ? '查看 Word'
                  : '审阅成品'
              : isSafety
                ? '立即核查'
                : '与小派处理',
          actionKind: needsStyle
            ? 'configure_deliverable_style'
            : draftReady
              ? 'open_artifact_draft'
              : 'open_chat_prompt',
          chatPrompt:
            opp.question ||
            `请帮我处理「${opp.title}」：${opp.partner_summary || opp.summary}`,
          workCaseId: opp.work_case_id,
          artifactId: opp.artifact_id,
          l4Domain: opp.domain,
          l4Action: opp.action,
          l4DraftReady: draftReady,
          deliverableType: opp.deliverable_type ?? null,
          outputFormat: opp.output_format ?? null,
          needsStyleInterview: needsStyle,
          fileCard: opp.file_card ?? null,
          score: opp.priority?.score ?? undefined,
          evidenceCount: Array.isArray(opp.evidence_ids) ? opp.evidence_ids.length : 0,
          nextWakeupAt: opp.next_wakeup_at,
        },
        isSafety,
      );
    }
  }

  // 1. Live Wslh Heartbeat items (real server-side proactive signals!)
  if (params.wslhLinked && Array.isArray(params.wslhHeartbeats)) {
    for (const hb of params.wslhHeartbeats.slice(0, 3)) {
      if (hb.status && hb.status !== 'active') continue;
      const isRisk = /risk|followup|urgent/i.test(hb.type || '');
      const isAttendance = /attend|duty|pe/i.test(hb.type || '');
      if (isAttendance && !canManageHomeroom) continue;
      push({
        id: `wslh-hb:${hb._id}`,
        domain: isRisk ? 'risk_followup' : isAttendance ? 'attendance_duty' : 'risk_followup',
        source: 'wslh_heartbeat',
        urgency: hb.tone === 'high' || hb.severity === 'high' ? 'high' : 'medium',
        icon: isRisk ? 'exclamationmark.shield' : isAttendance ? 'checkmark.circle' : 'bolt.fill',
        title: hb.title,
        detail: hb.desc || '来自万事留痕今日班务脉搏巡检',
        actionLabel: isAttendance ? '立即处理' : '交给 AI 协助',
        actionKind: isAttendance ? 'open_attendance' : 'open_chat_prompt',
        chatPrompt: `万事留痕主动脉搏提示「${hb.title}」：${hb.desc}。请帮我分析原因并给出下一步处理建议（如涉及写入请出确认卡片）。`,
        wslhHeartbeatId: hb._id,
      });
    }
  }

  // 2. Live Wslh Mobile Reminders
  if (params.wslhLinked && Array.isArray(params.wslhMobileReminders)) {
    for (const rem of params.wslhMobileReminders.slice(0, 2)) {
      const rid = rem._id || rem.id || '';
      if (!rid) continue;
      push({
        id: `wslh-mrem:${rid}`,
        domain: 'risk_followup',
        source: 'wslh_reminder',
        urgency: rem.severity === 'high' ? 'high' : 'medium',
        icon: 'bell.badge',
        title: rem.title,
        detail: rem.desc || rem.body || '万事留痕待办提醒',
        actionLabel: '处理提醒',
        actionKind: 'open_chat_prompt',
        chatPrompt: `请帮我处理万事留痕提醒「${rem.title}」：${rem.desc || rem.body || ''}`,
        wslhReminderId: rid,
      });
    }
  }

  // 3. Today's Wslh attendance gap (active slot not yet submitted — homeroom role ONLY)
  if (
    canManageHomeroom &&
    params.wslhLinked &&
    Array.isArray(params.wslhAttendance) &&
    params.wslhAttendance.length > 0
  ) {
    const submitted = params.wslhAttendance.some((r) => r.submitted === true);
    const slotLabel = new Date().getHours() < 12 ? '上午' : '下午';
    if (!submitted) {
      push({
        id: `wslh-att-gap:${todayIso}:${slotLabel}`,
        domain: 'attendance_duty',
        source: 'wslh_live',
        urgency: 'high',
        icon: 'checkmark.circle',
        title: `${params.wslhClassName || '当前班级'}${slotLabel}考勤尚未打卡`,
        detail: '一键完成全员出勤或标记迟到/请假，小程序实时同步。',
        actionLabel: '立即点名',
        actionKind: 'open_attendance',
      });
    }
  }

  // 4. Urgent / Important active risks
  if (params.wslhLinked) {
    const urgentRisk = (params.wslhRisks ?? []).find(
      (r) => r.status !== 'closed' && (r.level === 'urgent' || r.level === 'important'),
    );
    if (urgentRisk) {
      push({
        id: `wslh-risk:${urgentRisk.id || urgentRisk._id}`,
        domain: 'risk_followup',
        source: 'wslh_live',
        urgency: urgentRisk.level === 'urgent' ? 'high' : 'medium',
        icon: 'exclamationmark.shield',
        title: `${urgentRisk.level === 'urgent' ? '紧急风险' : '重点关注'} · ${urgentRisk.studentName || urgentRisk.title}`,
        detail: urgentRisk.reason || urgentRisk.title,
        actionLabel: '查看台账',
        actionKind: 'open_risk',
        targetId: urgentRisk.id || urgentRisk._id,
      });
    }
  }

  // 5. Today's Duty not yet marked complete (homeroom role ONLY)
  if (
    canManageHomeroom &&
    params.wslhLinked &&
    params.wslhDutyToday?.configured &&
    !params.wslhDutyToday.todayLog
  ) {
    const grp = params.wslhDutyToday.todayGroup?.name || params.wslhDutyToday.todayDuty?.groupName;
    push({
      id: `wslh-duty:${todayIso}`,
      domain: 'attendance_duty',
      source: 'wslh_live',
      urgency: 'calm',
      icon: 'checklist',
      title: `今日值日待验收${grp ? ` · ${grp}` : ''}`,
      detail: '放学前核对值日卫生并一键标记合格或返工。',
      actionLabel: '去验收',
      actionKind: 'open_duty',
    });
  }

  // 6. EduPi Next Lesson Proactive Prep (only when teaching a subject & not already covered by Cloud L4)
  const nextSlot = params.todayTimetable[0];
  if (canTeachSubject && nextSlot && !cloudHasPrep) {
    push({
      id: `edupi-prep:${todayIso}:${nextSlot.id}`,
      domain: 'lesson_prep',
      source: 'edupi',
      urgency: 'medium',
      icon: 'sparkles',
      title: `课前主动准备 · ${nextSlot.subject || '今日课程'}（${formatPeriodLabel(nextSlot.period) || '下一节'}）`,
      detail: `${nextSlot.class_name || '本班'}结合近期薄弱知识点与学情观察，可一键生成 40 分钟教案与随堂测。`,
      actionLabel: '一键备课',
      actionKind: 'open_chat_prompt',
      chatPrompt: `请根据${nextSlot.class_name || '当前班级'}近期学生观察记录与薄弱点，帮我为今天${formatPeriodLabel(nextSlot.period) || ''}「${nextSlot.subject || '本节课'}」准备一份精炼的 40 分钟教案框架和 3 道分层随堂检测题（附答案）。`,
    });
  }

  // 7. EduPi Pending Fact Spine / Task Review / Unacked Reminders
  const totalReview = params.reviewTasks.length + params.pendingFactsCount;
  if (totalReview > 0) {
    push({
      id: `edupi-review:${todayIso}`,
      domain: 'fact_review',
      source: 'edupi',
      urgency: 'medium',
      icon: 'checkmark.seal',
      title: `${totalReview} 项教学事实与任务待确认`,
      detail: `含 ${params.pendingFactsCount} 条候选学生观察与 ${params.reviewTasks.length} 项待审核任务。`,
      actionLabel: '去确认',
      actionKind: 'open_review',
    });
  }

  if (params.unackedReminders.length > 0) {
    const first = params.unackedReminders[0];
    push({
      id: `edupi-rem:${first.reminder_id}`,
      domain: 'fact_review',
      source: 'edupi',
      urgency: 'high',
      icon: 'bell.badge',
      title: first.title || `${params.unackedReminders.length} 条待处理提醒`,
      detail: first.body || '点击打开提醒收件箱并继续任务对话。',
      actionLabel: '打开收件箱',
      actionKind: 'open_reminders',
    });
  }

  // 8. Near-term / Due-today EduPi task (skip ancient overdue > 7 days and tasks already covered by Cloud L4)
  const dueTask = params.pendingTasks.find((t) => {
    if (!t.due_date || cloudTaskIds.has(t.task_id)) return false;
    return t.due_date === todayIso;
  });
  if (dueTask) {
    push({
      id: `edupi-due:${dueTask.task_id}`,
      domain: 'lesson_prep',
      source: 'edupi',
      urgency: 'high',
      icon: 'clock.badge.exclamationmark',
      title: `今日截止 · ${dueTask.title}`,
      detail: dueTask.note || '可在工作区查看进度或让小派直接起草交付内容。',
      actionLabel: '去工作区',
      actionKind: 'open_tasks',
    });
  }

  const weight = { high: 0, medium: 1, calm: 2 };
  return items
    .sort((a, b) => {
      if (weight[a.urgency] !== weight[b.urgency]) return weight[a.urgency] - weight[b.urgency];
      const aCloud = a.source === 'edupi_l4_cloud' ? 0 : 1;
      const bCloud = b.source === 'edupi_l4_cloud' ? 0 : 1;
      if (aCloud !== bCloud) return aCloud - bCloud;
      return (b.score ?? 0) - (a.score ?? 0);
    })
    .slice(0, 6);
}

export function useSynthesizedProactivePulse(
  input: Omit<Parameters<typeof buildProactivePulse>[0], 'prefs' | 'dismissedIds'>,
) {
  const { prefs, updatePrefs, dismissedIds, dismissLocal } = useProactivePrefs();
  const pulseItems = useMemo(
    () =>
      buildProactivePulse({
        ...input,
        prefs,
        dismissedIds,
      }),
    [dismissedIds, input, prefs],
  );
  return { prefs, updatePrefs, pulseItems, dismissLocal };
}
