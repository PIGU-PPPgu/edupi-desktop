import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { wslhApi } from '@/api/wslh';
import type { WslhAttendanceStatus, WslhPraiseCategory } from '@/api/wslh/types';

const QUEUE_KEY = 'edupi_wslh_offline_queue_v1';

export type OfflineHomeroomAction =
  | {
      id: string;
      kind: 'attendance_submit';
      label: string;
      createdAt: number;
      payload: {
        classId?: string;
        date: string;
        slot: 'am' | 'pm';
        statusMap: Record<string, WslhAttendanceStatus>;
        remarkMap?: Record<string, string>;
      };
    }
  | {
      id: string;
      kind: 'behavior_create';
      label: string;
      createdAt: number;
      payload: {
        classId?: string;
        studentIds: string[];
        behaviorKey: string;
        behaviorLabel: string;
        points: number;
        fact?: string;
        occurredAt: string;
        requestToken: string;
      };
    }
  | {
      id: string;
      kind: 'praise_create';
      label: string;
      createdAt: number;
      payload: {
        classId?: string;
        studentIds: string[];
        category: WslhPraiseCategory;
        fact: string;
        occurredAt: string;
        requestToken: string;
      };
    }
  | {
      id: string;
      kind: 'moment_add';
      label: string;
      createdAt: number;
      payload: {
        classId?: string;
        content: string;
        tag?: string;
        studentId?: string;
        studentName?: string;
        requestToken: string;
      };
    };

const listeners = new Set<() => void>();
let cachedQueue: OfflineHomeroomAction[] | null = null;
let flushing = false;

function notify() {
  listeners.forEach((fn) => fn());
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('abort') ||
    msg.includes('offline') ||
    msg.includes('连接') ||
    msg.includes('超时')
  );
}

export async function clearOfflineHomeroomQueue(): Promise<void> {
  cachedQueue = [];
  try {
    await SecureStore.deleteItemAsync(QUEUE_KEY);
  } catch {
    // ignore
  }
  notify();
}

export async function loadOfflineHomeroomQueue(): Promise<OfflineHomeroomAction[]> {
  if (cachedQueue !== null) return cachedQueue;
  try {
    const raw = await SecureStore.getItemAsync(QUEUE_KEY);
    if (!raw) {
      cachedQueue = [];
      return cachedQueue;
    }
    const parsed = JSON.parse(raw) as OfflineHomeroomAction[];
    cachedQueue = Array.isArray(parsed) ? parsed : [];
    return cachedQueue;
  } catch {
    cachedQueue = [];
    return [];
  }
}

async function persistQueue(items: OfflineHomeroomAction[]): Promise<void> {
  cachedQueue = items.slice(-30);
  try {
    await SecureStore.setItemAsync(QUEUE_KEY, JSON.stringify(cachedQueue));
  } catch {
    // Non-fatal in constrained storage
  }
  notify();
}

export async function enqueueOfflineHomeroomAction(
  item: OfflineHomeroomAction,
): Promise<void> {
  const cur = await loadOfflineHomeroomQueue();
  if (cur.some((x) => x.id === item.id)) return;
  await persistQueue([...cur, item]);
}

export async function removeOfflineHomeroomAction(id: string): Promise<void> {
  const cur = await loadOfflineHomeroomQueue();
  await persistQueue(cur.filter((x) => x.id !== id));
}

async function replayAction(item: OfflineHomeroomAction): Promise<void> {
  if (item.kind === 'attendance_submit') {
    await wslhApi.attendance.submit(item.payload);
  } else if (item.kind === 'behavior_create') {
    await wslhApi.behavior.create(item.payload);
  } else if (item.kind === 'praise_create') {
    await wslhApi.praise.create(item.payload);
  } else if (item.kind === 'moment_add') {
    await wslhApi.moments.add(item.payload);
  }
}

export async function flushOfflineHomeroomQueue(): Promise<{
  synced: number;
  remaining: number;
}> {
  if (flushing) {
    const cur = await loadOfflineHomeroomQueue();
    return { synced: 0, remaining: cur.length };
  }
  flushing = true;
  let synced = 0;
  try {
    const cur = await loadOfflineHomeroomQueue();
    if (cur.length === 0) return { synced: 0, remaining: 0 };
    const failed: OfflineHomeroomAction[] = [];
    for (const item of cur) {
      try {
        await replayAction(item);
        synced += 1;
      } catch (err) {
        // Keep in queue if still a network error; drop malformed/rejected 4xx items so queue never wedges
        if (isLikelyNetworkError(err)) {
          failed.push(item);
        }
      }
    }
    await persistQueue(failed);
    return { synced, remaining: failed.length };
  } finally {
    flushing = false;
  }
}

export function useOfflineHomeroomQueue(enabled = true) {
  const [items, setItems] = useState<OfflineHomeroomAction[]>(() => cachedQueue ?? []);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadOfflineHomeroomQueue().then((q) => {
      if (alive) setItems(q);
    });
    const onChange = () => {
      if (alive && cachedQueue) setItems([...cachedQueue]);
    };
    listeners.add(onChange);
    return () => {
      alive = false;
      listeners.delete(onChange);
    };
  }, []);

  const flushNow = useCallback(async () => {
    if (!enabled) return { synced: 0, remaining: items.length };
    setSyncing(true);
    try {
      return await flushOfflineHomeroomQueue();
    } finally {
      setSyncing(false);
    }
  }, [enabled, items.length]);

  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && (cachedQueue?.length ?? 0) > 0) {
        void flushOfflineHomeroomQueue();
      }
    });
    return () => sub.remove();
  }, [enabled]);

  return { items, count: items.length, syncing, flushNow };
}
