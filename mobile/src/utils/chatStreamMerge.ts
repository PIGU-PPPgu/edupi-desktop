// Monotonic stream-vs-poll reconciliation for chat messages.
// Prevents end-of-stream flashing/flickering caused by out-of-order HTTP poll responses
// overwriting newer Supabase Realtime completion events (or regressing content/status).

import { type MobileChatMessage } from '@/api';

function statusRank(status: MobileChatMessage['status']): number {
  switch (status) {
    case 'queued':
      return 0;
    case 'streaming':
      return 1;
    case 'completed':
    case 'cancelled':
    case 'error':
      return 2;
    default:
      return 0;
  }
}

function parseTs(ts?: string | null): number {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isSameMessageSnapshot(a: MobileChatMessage, b: MobileChatMessage): boolean {
  return (
    a.message_id === b.message_id &&
    a.status === b.status &&
    a.content === b.content &&
    (a.tool_name ?? null) === (b.tool_name ?? null) &&
    (a.tool_status ?? null) === (b.tool_status ?? null) &&
    (a.error_message ?? null) === (b.error_message ?? null) &&
    (a.runner_kind ?? null) === (b.runner_kind ?? null)
  );
}

/**
 * Picks the strictly newer / non-regressing snapshot between an existing local message and
 * an incoming update from Realtime or HTTP polling.
 */
export function reconcileMessageSnapshot(
  prev: MobileChatMessage,
  incoming: MobileChatMessage,
  opts?: { allowReset?: boolean },
): MobileChatMessage {
  if (opts?.allowReset) return incoming;
  if (isSameMessageSnapshot(prev, incoming)) return prev;

  const prevRank = statusRank(prev.status);
  const nextRank = statusRank(incoming.status);

  // Never regress a terminal state (completed/cancelled/error) back to queued/streaming
  // unless the incoming snapshot is genuinely much newer (>2.5s, e.g. retry from another device).
  if (prevRank > nextRank) {
    const prevTs = parseTs(prev.updated_at);
    const nextTs = parseTs(incoming.updated_at);
    if (nextTs > prevTs + 2500) {
      return incoming;
    }
    return prev;
  }

  // Strictly advancing status (queued -> streaming -> completed) always wins
  if (nextRank > prevRank) {
    return incoming;
  }

  // Same status (both streaming or both completed): compare timestamps & content monotonicity
  const prevTs = parseTs(prev.updated_at);
  const nextTs = parseTs(incoming.updated_at);
  if (prevTs > 0 && nextTs > 0 && nextTs < prevTs) {
    return prev;
  }

  // Within streaming, guard against stale shorter content arriving with equal/missing timestamp,
  // UNLESS a tool call explicitly transitioned (e.g. tool_name changed).
  if (prev.status === 'streaming' && incoming.status === 'streaming') {
    const toolChanged =
      (prev.tool_name ?? null) !== (incoming.tool_name ?? null) ||
      (prev.tool_status ?? null) !== (incoming.tool_status ?? null);
    if (!toolChanged && nextTs <= prevTs && incoming.content.length < prev.content.length) {
      return prev;
    }
  }

  return incoming;
}

/**
 * Merges a full polled message list monotonically into previous state.
 * Returns the exact same `prev` array reference when nothing changed so React skips re-renders.
 */
export function mergeMonotonicMessages(
  prev: MobileChatMessage[],
  incoming: MobileChatMessage[],
): MobileChatMessage[] {
  if (prev.length === 0) return incoming;
  const prevById = new Map(prev.map((m) => [m.message_id, m]));
  let changed = incoming.length !== prev.length;

  const merged = incoming.map((row, idx) => {
    const existing = prevById.get(row.message_id);
    if (!existing) {
      changed = true;
      return row;
    }
    const chosen = reconcileMessageSnapshot(existing, row);
    if (chosen !== existing || prev[idx]?.message_id !== chosen.message_id) {
      changed = true;
    }
    return chosen;
  });

  // Preserve any brand-new optimistic/realtime message appended locally that the slightly-older
  // HTTP poll hadn't seen yet (within the same session).
  const incomingIds = new Set(incoming.map((m) => m.message_id));
  const incomingSession = incoming[0]?.session_id;
  for (const existing of prev) {
    if (
      !incomingIds.has(existing.message_id) &&
      (!incomingSession || existing.session_id === incomingSession)
    ) {
      const createdTs = parseTs(existing.created_at);
      if (Date.now() - createdTs < 15_000) {
        merged.push(existing);
        changed = true;
      }
    }
  }

  return changed ? merged : prev;
}

/**
 * Merges one Realtime `postgres_changes` message row monotonically into previous state.
 */
export function mergeRealtimeMessage(
  prev: MobileChatMessage[],
  row: MobileChatMessage,
): MobileChatMessage[] {
  const idx = prev.findIndex((m) => m.message_id === row.message_id);
  if (idx < 0) {
    return [...prev, row];
  }
  const existing = prev[idx];
  const chosen = reconcileMessageSnapshot(existing, row);
  if (chosen === existing) return prev;
  const next = [...prev];
  next[idx] = chosen;
  return next;
}
