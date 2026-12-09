/**
 * M86-A: Safe Supabase Realtime channel topic & cleanup helpers.
 *
 * Supabase JS v2 reuses an existing in-memory channel object when `supabase.channel(topic)`
 * is called with the same topic string while an async `removeChannel()` teardown is still
 * in flight (e.g., rapid session switches, React remounts, or foreground reconnects).
 * Calling `.on('postgres_changes', ...)` on that already-subscribed instance throws:
 *   "cannot add `postgres_changes` callbacks for `realtime:...` after `subscribe()` has been called"
 *
 * Generating a monotonically unique per-subscription topic guarantees every `useEffect`
 * mounts on a fresh channel instance, while `safeRemoveRealtimeChannel` tears down cleanly.
 */

let channelSeq = 0;

export function makeUniqueRealtimeTopic(baseTopic: string): string {
  channelSeq += 1;
  const cleanBase = String(baseTopic || 'edupi-rt').trim() || 'edupi-rt';
  const stamp = Date.now().toString(36);
  return `${cleanBase}:sub-${channelSeq}-${stamp}`;
}

export function safeRemoveRealtimeChannel<TChannel>(
  supabase: { removeChannel: (channel: TChannel) => Promise<unknown> },
  channel: TChannel | null | undefined,
): void {
  if (!channel) return;
  try {
    void Promise.resolve(supabase.removeChannel(channel)).catch(() => {});
  } catch {
    // Non-fatal during unmount/teardown
  }
}
