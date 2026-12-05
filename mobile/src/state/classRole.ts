import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  type ClassRoleConfig,
  formatClassRoleBadge,
  getClassRoleCapabilities,
  getClassRoleMeta,
  inferClassRole,
  type TimetableRoleSlotLike,
} from '@/utils/classRoleRules';

export {
  CLASS_ROLE_OPTIONS,
  COMMON_SUBJECT_PRESETS,
  formatClassRoleBadge,
  getClassRoleCapabilities,
  getClassRoleMeta,
  inferClassRole,
  type ClassRoleCapabilities,
  type ClassRoleConfig,
  type ClassRoleOptionMeta,
  type TeacherClassRole,
  type TimetableRoleSlotLike,
} from '@/utils/classRoleRules';

const STORAGE_KEY = 'edupi_teacher_class_roles_v1';

type RoleStoreMap = Record<string, ClassRoleConfig>;

let cachedMap: RoleStoreMap = {};
let hydrated = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

async function hydrateRoleStore(): Promise<RoleStoreMap> {
  if (hydrated) return cachedMap;
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        cachedMap = parsed as RoleStoreMap;
      }
    }
  } catch {
    cachedMap = {};
  }
  hydrated = true;
  notifyListeners();
  return cachedMap;
}

export async function saveClassRoleOverride(
  classKey: string,
  config: Omit<ClassRoleConfig, 'manualOverride' | 'updatedAt'>,
): Promise<void> {
  const key = classKey.trim() || 'default';
  const meta = getClassRoleMeta(config.role);
  cachedMap = {
    ...cachedMap,
    [key]: {
      role: config.role,
      subjectLabel: meta.supportsSubject ? config.subjectLabel?.trim() || undefined : undefined,
      manualOverride: true,
      updatedAt: new Date().toISOString(),
    },
  };
  hydrated = true;
  notifyListeners();
  try {
    await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(cachedMap));
  } catch {
    // Non-fatal in restricted storage environments
  }
}

export async function clearClassRoleOverride(classKey: string): Promise<void> {
  const key = classKey.trim() || 'default';
  if (!(key in cachedMap)) return;
  const next = { ...cachedMap };
  delete next[key];
  cachedMap = next;
  notifyListeners();
  try {
    await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(cachedMap));
  } catch {
    // Non-fatal
  }
}

export function useClassRoleOverrides(): RoleStoreMap {
  const [map, setMap] = useState<RoleStoreMap>(() => cachedMap);

  useEffect(() => {
    const listener = () => setMap(cachedMap);
    listeners.add(listener);
    if (!hydrated) {
      void hydrateRoleStore();
    } else {
      listener();
    }
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return map;
}

export function useResolvedClassRole(params: {
  linked: boolean;
  classId?: string | null;
  className?: string | null;
  isSubjectTeacher: boolean;
  timetable: readonly TimetableRoleSlotLike[];
}) {
  const overrides = useClassRoleOverrides();
  const classKey = params.classId?.trim() || 'default';

  const inferred = useMemo(
    () =>
      inferClassRole({
        linked: params.linked,
        isSubjectTeacher: params.isSubjectTeacher,
        className: params.className,
        timetable: params.timetable,
      }),
    [params.className, params.isSubjectTeacher, params.linked, params.timetable],
  );

  const manual = overrides[classKey] ?? null;

  const config = useMemo<ClassRoleConfig>(() => {
    if (manual) {
      return {
        ...manual,
        subjectLabel:
          manual.subjectLabel ||
          (getClassRoleMeta(manual.role).supportsSubject ? inferred.subjectLabel : undefined),
      };
    }
    return inferred;
  }, [inferred, manual]);

  const capabilities = useMemo(() => getClassRoleCapabilities(config.role), [config.role]);
  const badgeLabel = useMemo(() => formatClassRoleBadge(config), [config]);

  const setRole = useCallback(
    (next: Omit<ClassRoleConfig, 'manualOverride' | 'updatedAt'>) =>
      saveClassRoleOverride(classKey, next),
    [classKey],
  );

  const resetToAuto = useCallback(() => clearClassRoleOverride(classKey), [classKey]);

  return {
    classKey,
    config,
    inferred,
    capabilities,
    badgeLabel,
    isManualOverride: Boolean(manual),
    setRole,
    resetToAuto,
  };
}
