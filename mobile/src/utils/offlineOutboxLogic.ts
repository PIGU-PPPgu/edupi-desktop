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
