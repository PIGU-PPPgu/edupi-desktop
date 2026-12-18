/**
 * M85-B: Pure runtime-agnostic logic for the EduPi local-first offline write outbox.
 * Kept free of React Native / Expo imports so Node unit tests verify dedupe,
 * queue capacity, workspace isolation, and retry classification directly.
 */

export const OUTBOX_MAX_ITEMS = 60;

export function extractErrorStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const raw = (err as { status?: unknown; statusCode?: unknown }).status ??
    (err as { statusCode?: unknown }).statusCode;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return null;
}

export function isLikelyNetworkErrorMessage(err: unknown): boolean {
  const status = extractErrorStatus(err);
  if (status !== null) {
    if (status === 408 || status === 502 || status === 503 || status === 504) {
      return true;
    }
    if (status >= 400 && status < 500) {
      return false;
    }
  }
  const msg =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
        ? String((err as { message: string }).message)
        : String(err || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort') ||
    lower.includes('offline') ||
    lower.includes('socket') ||
    lower.includes('econnreset') ||
    lower.includes('连接') ||
    lower.includes('超时') ||
    lower.includes('网络')
  );
}

export function upsertOutboxItem<T extends { id: string }>(
  items: readonly T[],
  item: T,
  maxItems = OUTBOX_MAX_ITEMS,
): T[] {
  if (items.some((x) => x.id === item.id)) {
    return [...items];
  }
  const cap = Math.max(1, Math.trunc(maxItems));
  const next = [...items, item];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function filterOutboxByWorkspace<T extends { workspaceId: string }>(
  items: readonly T[],
  workspaceId: string | null | undefined,
): T[] {
  const cleanWs = String(workspaceId || '').trim();
  if (!cleanWs) return [];
  return items.filter((x) => x.workspaceId === cleanWs);
}

export type OutboxFailureDecision = 'keep_retry' | 'drop_permanent';

/**
 * Decides whether a failed outbox replay should stay queued for future retry
 * or be dropped so permanent 4xx validation/permission errors never wedge the queue.
 */
export function classifyOutboxReplayFailure(
  err: unknown,
  currentRetryCount: number,
  maxNonNetworkRetries = 2,
): OutboxFailureDecision {
  const status = extractErrorStatus(err);
  if (status === 400 || status === 403 || status === 404 || status === 422) {
    return 'drop_permanent';
  }
  if (isLikelyNetworkErrorMessage(err)) {
    return currentRetryCount < 30 ? 'keep_retry' : 'drop_permanent';
  }
  return currentRetryCount < maxNonNetworkRetries ? 'keep_retry' : 'drop_permanent';
}

/**
 * Extracts a clean, human-readable text snapshot of any queued offline item
 * so a teacher can copy the original capture if a sync stays blocked.
 */
export function formatOutboxItemCopyText(item: {
  kind: string;
  label: string;
  payload?: Record<string, unknown>;
}): string {
  const p = (item.payload || {}) as Record<string, unknown>;
  switch (item.kind) {
    case 'parent_talk_log': {
      const name = String(p.studentName || '').trim();
      const cls = String(p.className || '').trim();
      const summary = String(p.summary || '').trim();
      return `【家校沟通】${name}${cls ? `（${cls}）` : ''}：${summary}`;
    }
    case 'batch_intake_commit': {
      const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
      const lines = items
        .filter((x) => x && x.selected !== false)
        .map((x) => `- ${String(x.title || x.source_clause || '').trim()}${x.summary ? `：${String(x.summary).trim()}` : ''}`);
      return lines.length > 0 ? `【批量班务记录】\n${lines.join('\n')}` : item.label;
    }
    case 'weekly_digest_tasks': {
      const tasks = Array.isArray(p.tasks) ? (p.tasks as Record<string, unknown>[]) : [];
      const lines = tasks.map((t) => `- ${String(t.title || '').trim()}${t.due_date ? `（${String(t.due_date)}）` : ''}`);
      return lines.length > 0 ? `【周报下周待办】\n${lines.join('\n')}` : item.label;
    }
    case 'studio_points_mutate': {
      const delta = Number(p.delta || 0);
      const sign = delta > 0 ? `+${delta}` : String(delta);
      return `【班级积分】${String(p.className || '')} ${String(p.target || '')} ${sign} 分：${String(p.reason || '')}`.trim();
    }
    case 'studio_duty_toggle': {
      return `【值日打卡】${String(p.className || '')} #${Number(p.slotIndex ?? 0) + 1} ${p.done === false ? '未完成' : '已完成'}${p.note ? `（${String(p.note)}）` : ''}`.trim();
    }
    case 'create_student_event':
      return `【学生观察】${String(p.summary || item.label).trim()}`;
    case 'create_task':
      return `【待办】${String(p.title || item.label).trim()}${p.note ? `：${String(p.note).trim()}` : ''}`;
    case 'upsert_memory':
      return `【长期记忆】${String(p.content || item.label).trim()}`;
    case 'headless_job': {
      const title = String(p.title || item.label || '后台成稿').trim();
      const body = String(p.contentMarkdown || p.prompt || '').trim();
      return body ? `【后台直出】${title}\n${body.slice(0, 600)}` : `【后台直出】${title}`;
    }
    default:
      return item.label;
  }
}

export interface OfflineHeadlessJobViewLike {
  run_id: string;
  job_kind: string;
  capability_id: string;
  title: string;
  class_name: string;
  subject: string;
  status: 'queued';
  error_message: string | null;
  deliverable: null;
  started_at: string;
  completed_at: null;
  updated_at: string;
  offlineQueued: true;
  offlineOutboxId: string;
}

export function buildOfflineHeadlessJobView(item: {
  id: string;
  createdAt: number;
  lastError?: string;
  payload: {
    jobKind: string;
    title: string;
    className?: string;
    subject?: string;
  };
}): OfflineHeadlessJobViewLike {
  const iso = new Date(item.createdAt || Date.now()).toISOString();
  const jobKind = String(item.payload.jobKind || 'generate_doc');
  return {
    run_id: `offline-${item.id}`,
    job_kind: jobKind,
    capability_id: `headless:${jobKind}`,
    title: String(item.payload.title || '后台直出任务'),
    class_name: String(item.payload.className || ''),
    subject: String(item.payload.subject || ''),
    status: 'queued',
    error_message: item.lastError || null,
    deliverable: null,
    started_at: iso,
    completed_at: null,
    updated_at: iso,
    offlineQueued: true,
    offlineOutboxId: item.id,
  };
}

