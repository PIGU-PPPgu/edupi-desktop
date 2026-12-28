import type { QueryClient } from '@tanstack/react-query';
import { writeEduPiWidgetSnapshot } from 'edupi-duplex-audio';
import { File, Paths } from 'expo-file-system';

const CACHE_FILE_NAME = 'edupi-query-cache-v1.json';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRY_JSON_BYTES = 280_000;

const PERSISTABLE_ROOT_KEYS = new Set([
  'dashboard',
  'chat-sessions',
  'reminders',
  'facts',
  'l4-cockpit',
  'artifacts',
  'harness',
  'materials',
  'memories',
  'ai-model-config',
  'connectors',
  'zhixue-status',
  'classroom-profile',
  'wslh',
]);

interface PersistedQueryEntry {
  queryKey: readonly unknown[];
  data: unknown;
  dataUpdatedAt: number;
}

interface PersistedCachePayload {
  version: 1;
  savedAt: number;
  userId?: string | null;
  entries: PersistedQueryEntry[];
}

let activeCacheUserId: string | null = null;
let hydratedCacheUserId: string | null = null;

export function setPersistedQueryCacheUserId(userId: string | null): void {
  activeCacheUserId = userId && userId.trim() ? userId.trim() : null;
}

export function getHydratedQueryCacheUserId(): string | null {
  return hydratedCacheUserId;
}

function getCacheFile(): File | null {
  try {
    return new File(Paths.document, CACHE_FILE_NAME);
  } catch {
    return null;
  }
}

export function isPersistableQueryKey(queryKey: readonly unknown[]): boolean {
  if (!Array.isArray(queryKey) || queryKey.length === 0) return false;
  const root = String(queryKey[0] ?? '');
  return PERSISTABLE_ROOT_KEYS.has(root);
}

/**
 * Synchronously hydrates persisted workspace & Wslh queries on app cold start
 * so Home renders live teacher data in 0ms without gray skeleton flashes.
 */
export function hydrateQueryCacheSync(queryClient: QueryClient): number {
  const file = getCacheFile();
  if (!file || !file.exists) return 0;
  try {
    const raw = file.textSync();
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<PersistedCachePayload>;
    if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return 0;
    hydratedCacheUserId = typeof parsed.userId === 'string' && parsed.userId.trim() ? parsed.userId.trim() : null;
    const now = Date.now();
    let restored = 0;
    for (const entry of parsed.entries) {
      if (!entry || !Array.isArray(entry.queryKey) || !isPersistableQueryKey(entry.queryKey)) {
        continue;
      }
      if (typeof entry.dataUpdatedAt !== 'number' || now - entry.dataUpdatedAt > MAX_CACHE_AGE_MS) {
        continue;
      }
      if (entry.data === undefined) continue;
      queryClient.setQueryData(entry.queryKey, entry.data, {
        updatedAt: entry.dataUpdatedAt,
      });
      restored += 1;
    }
    return restored;
  } catch {
    return 0;
  }
}

/**
 * Subscribes to React Query cache updates and debounces compact snapshots to disk.
 */
export function attachQueryCachePersistence(queryClient: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flushNow = () => {
    const file = getCacheFile();
    if (!file) return;
    if (!activeCacheUserId) {
      return;
    }
    try {
      const now = Date.now();
      const entries: PersistedQueryEntry[] = [];
      for (const q of queryClient.getQueryCache().getAll()) {
        if (q.state.status !== 'success' || q.state.data === undefined) continue;
        if (!isPersistableQueryKey(q.queryKey)) continue;
        if (now - q.state.dataUpdatedAt > MAX_CACHE_AGE_MS) continue;
        try {
          const serialized = JSON.stringify(q.state.data);
          if (serialized.length > MAX_ENTRY_JSON_BYTES) continue;
        } catch {
          continue;
        }
        entries.push({
          queryKey: q.queryKey,
          data: q.state.data,
          dataUpdatedAt: q.state.dataUpdatedAt,
        });
      }
      if (entries.length === 0) return;
      const payload: PersistedCachePayload = {
        version: 1,
        savedAt: now,
        userId: activeCacheUserId,
        entries: entries.slice(0, 48),
      };
      file.write(JSON.stringify(payload));
    } catch {
      // Never block UI on background cache write
    }
  };

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated') return;
    if (event.query.state.status !== 'success') return;
    if (!isPersistableQueryKey(event.query.queryKey)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flushNow, 900);
  });

  return () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    unsubscribe();
    flushNow();
  };
}

export function clearPersistedQueryCache(): void {
  hydratedCacheUserId = null;
  try {
    const file = getCacheFile();
    if (file && file.exists) {
      file.delete();
    }
  } catch {
    // ignore
  }
}

export interface EduPiWidgetClassItem {
  time: string;
  title: string;
  subtitle?: string;
  status?: 'done' | 'current' | 'upcoming';
  startMin?: number;
  endMin?: number;
  className?: string;
  subject?: string;
  recordUrl?: string;
  podiumUrl?: string;
}

export interface EduPiWidgetTaskItem {
  id?: string;
  title: string;
  dueLabel?: string;
}

export interface EduPiWidgetSnapshot {
  updatedAt: string;
  snapshotDateIso?: string;
  phaseLabel: string;
  className: string;
  nextClassTitle: string;
  nextClassSub: string;
  topTaskTitle: string;
  pendingTaskCount: number;
  absentToday: number;
  attentionCount: number;
  todayClasses?: EduPiWidgetClassItem[];
  topTasks?: EduPiWidgetTaskItem[];
  zhixueClassName?: string;
  zhixueAvgRate?: number;
  zhixueFocusCount?: number;
  zhixueLatestReport?: string;
  aiRunningTitle?: string;
  aiRunningStep?: string;
  aiRunningSessionId?: string;
  aiLastFileName?: string;
  // M122: Synced Today Progress Ring & Homeroom 4-Item Daily Clearance
  todayRingPercent?: number;
  todayClassesDone?: number;
  todayClassesTotal?: number;
  todaySummaryText?: string;
  homeroomDoneCount?: number;
  homeroomTotalCount?: number;
  homeroomAllClear?: boolean;
  homeroomSummaryText?: string;
  homeroomNextGapLabel?: string;
  homeroomNextGapUrl?: string;
  // M150: Companion greeting, praise spotlight & direct-launch quick URLs
  companionGreeting?: string;
  praiseStudentName?: string;
  praiseStudentReason?: string;
  quickLinks?: {
    podiumRemoteUrl: string;
    sparkCaptureUrl: string;
    parentReplyUrl: string;
  };
  // M154: Lock Screen Classroom Recording & Podium Presentation Widget fields
  nextClassTime?: string;
  nextClassSubject?: string;
  nextClassRoomOrClass?: string;
  classroomRecordUrl?: string;
  podiumRemoteUrl?: string;
  isClassroomRecording?: boolean;
}

let cachedWidgetSnapshot: EduPiWidgetSnapshot = {
  updatedAt: new Date().toISOString(),
  phaseLabel: '今日节奏',
  className: 'EduPi 教学空间',
  nextClassTitle: '打开 EduPi 查看课表',
  nextClassSub: '轻点直达首页或实时语音',
  topTaskTitle: '长按小派随时语音记事',
  pendingTaskCount: 0,
  absentToday: 0,
  attentionCount: 0,
};

export function syncEduPiWidgetSnapshot(snapshot: EduPiWidgetSnapshot): boolean {
  cachedWidgetSnapshot = {
    ...cachedWidgetSnapshot,
    ...snapshot,
    updatedAt: snapshot.updatedAt || new Date().toISOString(),
  };
  return writeEduPiWidgetSnapshot(cachedWidgetSnapshot as unknown as Record<string, unknown>);
}

export function patchEduPiWidgetSnapshot(patch: Partial<EduPiWidgetSnapshot>): boolean {
  cachedWidgetSnapshot = {
    ...cachedWidgetSnapshot,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  return writeEduPiWidgetSnapshot(cachedWidgetSnapshot as unknown as Record<string, unknown>);
}

export function resetEduPiWidgetSnapshot(): boolean {
  cachedWidgetSnapshot = {
    updatedAt: new Date().toISOString(),
    phaseLabel: '今日节奏',
    className: 'EduPi 教学空间',
    nextClassTitle: '打开 EduPi 查看课表',
    nextClassSub: '轻点直达首页或实时语音',
    topTaskTitle: '登录后同步待办与课表',
    pendingTaskCount: 0,
    absentToday: 0,
    attentionCount: 0,
  };
  try {
    return writeEduPiWidgetSnapshot(cachedWidgetSnapshot as unknown as Record<string, unknown>);
  } catch {
    return false;
  }
}
