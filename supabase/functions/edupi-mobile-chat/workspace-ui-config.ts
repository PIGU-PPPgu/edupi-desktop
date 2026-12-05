// Per-workspace sandbox UI configuration (M77)
// Pure TypeScript, zero Deno globals — directly importable in Edge Functions and Node.js tests.

export type HomeroomQuickTileId =
  | "checkin"
  | "points"
  | "praise"
  | "duty"
  | "homework"
  | "mentor_pair"
  | "comments"
  | "parent_meeting"
  | "seating"
  | "observation"
  | "notice"
  | "pe_attendance";

export type ClassesQuickTileId = "seating" | "graph" | "grades" | "observation";

export type SandboxModuleKey = "mentor_pair" | "parent_meeting" | "homework_action";

export type MentorRubricActor = "mentor" | "apprentice" | "both";

export interface MentorRubricItem {
  id: string;
  label: string;
  actor: MentorRubricActor;
  delta: number;
  needNote?: boolean;
}

export interface SeatingDefaultPrefs {
  layoutMode: "group" | "desk";
  colsPerRow: number;
  groupSize: 1 | 2 | 4 | 5 | 6 | 8;
  podiumPos: "top" | "bottom";
}

export interface WorkspaceUiConfig {
  version: 1;
  homeroom_quick_tiles: HomeroomQuickTileId[];
  homeroom_quick_limit: number;
  classes_quick_tiles: ClassesQuickTileId[];
  enabled_modules: Record<SandboxModuleKey, boolean>;
  hidden_sections: string[];
  mentor_rubric: MentorRubricItem[];
  seating_defaults: SeatingDefaultPrefs;
}

export const OWNER_WORKSPACE_ID = "03993cf6-eb11-4039-a161-09060a5a2d85";

export const VALID_HOMEROOM_TILE_IDS: readonly HomeroomQuickTileId[] = [
  "checkin",
  "points",
  "praise",
  "duty",
  "homework",
  "mentor_pair",
  "comments",
  "parent_meeting",
  "seating",
  "observation",
  "notice",
  "pe_attendance",
];

export const VALID_CLASSES_TILE_IDS: readonly ClassesQuickTileId[] = [
  "seating",
  "graph",
  "grades",
  "observation",
];

export const VALID_GROUP_SIZES = [1, 2, 4, 5, 6, 8] as const;

export const DEFAULT_MENTOR_RUBRIC: readonly MentorRubricItem[] = [
  { id: "help", label: "师傅帮扶", actor: "mentor", delta: 1, needNote: false },
  { id: "ask", label: "徒弟提问", actor: "apprentice", delta: 1, needNote: true },
  { id: "check_hw", label: "师傅查作业", actor: "mentor", delta: 1, needNote: false },
];

const VALID_HIDDEN_SECTIONS = new Set([
  "homeroom_daily_quick",
  "homeroom_core_list",
  "homeroom_more_tools",
  "homeroom_status_banner",
  "classes_quick_tiles",
  "classes_roster",
  "workbench_zhixue",
  "workbench_assets",
  "workbench_notes",
]);

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeGroupSize(raw: unknown, fallback: 1 | 2 | 4 | 5 | 6 | 8): 1 | 2 | 4 | 5 | 6 | 8 {
  const n = Math.round(Number(raw));
  if (n === 1 || n === 2 || n === 4 || n === 5 || n === 6 || n === 8) return n;
  return fallback;
}

export function normalizeMentorRubric(raw: unknown): MentorRubricItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_MENTOR_RUBRIC.map((item) => ({ ...item }));
  }
  const seen = new Set<string>();
  const out: MentorRubricItem[] = [];
  for (const entry of raw.slice(0, 12)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const label = String(rec.label || "").trim().slice(0, 20);
    if (!label) continue;
    const rawId = String(rec.id || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 24);
    const id = rawId || `item_${out.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const actorRaw = String(rec.actor || "both").trim();
    const actor: MentorRubricActor =
      actorRaw === "mentor" || actorRaw === "apprentice" ? actorRaw : "both";
    const delta = clampInt(rec.delta, 1, -20, 20);
    out.push({
      id,
      label,
      actor,
      delta,
      needNote: rec.needNote === true,
    });
  }
  return out.length > 0 ? out : DEFAULT_MENTOR_RUBRIC.map((item) => ({ ...item }));
}

export function buildDefaultWorkspaceUiConfig(opts?: {
  workspaceId?: string;
  isOwner?: boolean;
}): WorkspaceUiConfig {
  const isOwner = opts?.isOwner === true || opts?.workspaceId === OWNER_WORKSPACE_ID;
  return {
    version: 1,
    homeroom_quick_tiles: isOwner
      ? ["checkin", "points", "praise", "duty", "homework", "mentor_pair"]
      : ["checkin", "points", "praise", "duty", "homework", "comments"],
    homeroom_quick_limit: 6,
    classes_quick_tiles: ["seating", "graph", "grades", "observation"],
    enabled_modules: {
      mentor_pair: isOwner,
      parent_meeting: true,
      homework_action: true,
    },
    hidden_sections: [],
    mentor_rubric: DEFAULT_MENTOR_RUBRIC.map((item) => ({ ...item })),
    seating_defaults: {
      layoutMode: "group",
      colsPerRow: 4,
      groupSize: 4,
      podiumPos: "bottom",
    },
  };
}

export function normalizeWorkspaceUiConfig(
  raw: unknown,
  opts?: { workspaceId?: string; isOwner?: boolean },
): WorkspaceUiConfig {
  const base = buildDefaultWorkspaceUiConfig(opts);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;

  const validHomeroomSet = new Set<string>(VALID_HOMEROOM_TILE_IDS);
  let homeroomTiles = base.homeroom_quick_tiles;
  if (Array.isArray(obj.homeroom_quick_tiles)) {
    const deduped: HomeroomQuickTileId[] = [];
    for (const item of obj.homeroom_quick_tiles) {
      const id = String(item || "").trim();
      if (validHomeroomSet.has(id) && !deduped.includes(id as HomeroomQuickTileId)) {
        deduped.push(id as HomeroomQuickTileId);
      }
      if (deduped.length >= 12) break;
    }
    if (deduped.length >= 2) {
      homeroomTiles = deduped;
    }
  }

  const validClassesSet = new Set<string>(VALID_CLASSES_TILE_IDS);
  let classesTiles = base.classes_quick_tiles;
  if (Array.isArray(obj.classes_quick_tiles)) {
    const deduped: ClassesQuickTileId[] = [];
    for (const item of obj.classes_quick_tiles) {
      const id = String(item || "").trim();
      if (validClassesSet.has(id) && !deduped.includes(id as ClassesQuickTileId)) {
        deduped.push(id as ClassesQuickTileId);
      }
    }
    if (deduped.length >= 1) {
      classesTiles = deduped;
    }
  }

  const rawMod =
    obj.enabled_modules && typeof obj.enabled_modules === "object" && !Array.isArray(obj.enabled_modules)
      ? (obj.enabled_modules as Record<string, unknown>)
      : {};
  const enabledModules: Record<SandboxModuleKey, boolean> = {
    mentor_pair: typeof rawMod.mentor_pair === "boolean" ? rawMod.mentor_pair : base.enabled_modules.mentor_pair,
    parent_meeting:
      typeof rawMod.parent_meeting === "boolean" ? rawMod.parent_meeting : base.enabled_modules.parent_meeting,
    homework_action:
      typeof rawMod.homework_action === "boolean" ? rawMod.homework_action : base.enabled_modules.homework_action,
  };

  const hiddenSections: string[] = [];
  if (Array.isArray(obj.hidden_sections)) {
    for (const s of obj.hidden_sections.slice(0, 16)) {
      const key = String(s || "").trim();
      if (VALID_HIDDEN_SECTIONS.has(key) && !hiddenSections.includes(key)) {
        hiddenSections.push(key);
      }
    }
  }

  const rawSeat =
    obj.seating_defaults && typeof obj.seating_defaults === "object" && !Array.isArray(obj.seating_defaults)
      ? (obj.seating_defaults as Record<string, unknown>)
      : {};

  return {
    version: 1,
    homeroom_quick_tiles: homeroomTiles,
    homeroom_quick_limit: clampInt(obj.homeroom_quick_limit, base.homeroom_quick_limit, 2, 8),
    classes_quick_tiles: classesTiles,
    enabled_modules: enabledModules,
    hidden_sections: hiddenSections,
    mentor_rubric: obj.mentor_rubric !== undefined ? normalizeMentorRubric(obj.mentor_rubric) : base.mentor_rubric,
    seating_defaults: {
      layoutMode: rawSeat.layoutMode === "desk" ? "desk" : "group",
      colsPerRow: clampInt(rawSeat.colsPerRow, base.seating_defaults.colsPerRow, 2, 6),
      groupSize: normalizeGroupSize(rawSeat.groupSize, base.seating_defaults.groupSize),
      podiumPos: rawSeat.podiumPos === "top" ? "top" : "bottom",
    },
  };
}

export function mergeWorkspaceUiConfig(
  currentRaw: unknown,
  patchRaw: unknown,
  opts?: { workspaceId?: string; isOwner?: boolean; reset?: boolean },
): WorkspaceUiConfig {
  if (opts?.reset === true) {
    return buildDefaultWorkspaceUiConfig(opts);
  }
  const current = normalizeWorkspaceUiConfig(currentRaw, opts);
  if (!patchRaw || typeof patchRaw !== "object" || Array.isArray(patchRaw)) {
    return current;
  }
  const patch = patchRaw as Record<string, unknown>;
  const mergedRaw: Record<string, unknown> = {
    ...current,
    ...(patch.homeroom_quick_tiles !== undefined ? { homeroom_quick_tiles: patch.homeroom_quick_tiles } : {}),
    ...(patch.homeroom_quick_limit !== undefined ? { homeroom_quick_limit: patch.homeroom_quick_limit } : {}),
    ...(patch.classes_quick_tiles !== undefined ? { classes_quick_tiles: patch.classes_quick_tiles } : {}),
    ...(patch.hidden_sections !== undefined ? { hidden_sections: patch.hidden_sections } : {}),
    ...(patch.mentor_rubric !== undefined ? { mentor_rubric: patch.mentor_rubric } : {}),
    enabled_modules: {
      ...current.enabled_modules,
      ...(patch.enabled_modules && typeof patch.enabled_modules === "object" && !Array.isArray(patch.enabled_modules)
        ? (patch.enabled_modules as Record<string, unknown>)
        : {}),
    },
    seating_defaults: {
      ...current.seating_defaults,
      ...(patch.seating_defaults && typeof patch.seating_defaults === "object" && !Array.isArray(patch.seating_defaults)
        ? (patch.seating_defaults as Record<string, unknown>)
        : {}),
    },
  };
  return normalizeWorkspaceUiConfig(mergedRaw, opts);
}
