// M81: Pure, runtime-agnostic (Deno + Node 24) filtering & headline recomputation
// for L5 Morning Brief reminders, ready files, alerts, and deadline timeline pills.

export type BriefDeliverableStatusLike =
  | "ready"
  | "downloaded"
  | "tweaking"
  | "submitted"
  | "skipped"
  | string;

export type BriefSignalStatusLike =
  | "pending"
  | "producing"
  | "ready"
  | "dismissed"
  | "done"
  | string;

export interface BriefDeliverableLike {
  item_id: string;
  dedupe_key?: string;
  signal_id?: string | null;
  status: BriefDeliverableStatusLike;
  updated_at?: string;
}

export interface BriefAlertLike {
  id: string;
  signal_id?: string | null;
  dedupe_key?: string;
  status?: "open" | "done" | "dismissed" | string;
  source_kind?: string;
  title?: string;
}

export interface BriefTimelineLike {
  id: string;
  kind: "class" | "deadline" | "meeting" | string;
  source_kind?: string;
}

export interface BriefSignalLite {
  signal_id: string;
  source_kind: string;
  status: BriefSignalStatusLike;
}

export interface DismissedBriefState {
  dismissedAlertIds: string[];
  dismissedTimelineIds: string[];
  dismissedDedupeKeys: string[];
}

const MAX_DISMISSED_KEYS = 240;

export function stableBriefHash(input: string): string {
  // Exact mirror of stableKeyHash in l5-morning-desk.ts so legacy alerts without signal_id
  // can be matched back to `sig:${signal_id}` with zero false positives.
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function isHandledDeliverableStatus(status?: string | null): boolean {
  return status === "submitted" || status === "skipped";
}

export function isHandledSignalStatus(status?: string | null): boolean {
  return status === "done" || status === "dismissed";
}

export function extractTimelineSignalId(timelineId: string): string | null {
  if (typeof timelineId !== "string") return null;
  if (!timelineId.startsWith("sig-tl-")) return null;
  const sid = timelineId.slice("sig-tl-".length).trim();
  return sid.length > 0 ? sid : null;
}

function dedupeTrimList(raw: unknown, maxLen = MAX_DISMISSED_KEYS): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const s = String(item || "").trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxLen) break;
  }
  return out;
}

export function appendUniqueStrings(
  existing: readonly string[],
  additions: readonly (string | null | undefined)[],
  maxLen = MAX_DISMISSED_KEYS,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...additions, ...existing]) {
    const s = String(raw || "").trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxLen) break;
  }
  return out;
}

export function extractDismissedBriefState(sourcesJson: unknown): DismissedBriefState {
  const src =
    sourcesJson && typeof sourcesJson === "object" && !Array.isArray(sourcesJson)
      ? (sourcesJson as Record<string, unknown>)
      : {};
  return {
    dismissedAlertIds: dedupeTrimList(src.dismissed_alert_ids),
    dismissedTimelineIds: dedupeTrimList(src.dismissed_timeline_ids),
    dismissedDedupeKeys: dedupeTrimList(src.dismissed_dedupe_keys),
  };
}

export function resolveLegacyAlertSignalId(
  alertId: string,
  candidateSignals: readonly { signal_id: string }[],
): string | null {
  const clean = String(alertId || "").trim();
  if (!clean.startsWith("l5alert-")) return null;
  for (const sig of candidateSignals) {
    const sid = String(sig?.signal_id || "").trim();
    if (!sid) continue;
    if (`l5alert-${stableBriefHash(`sig:${sid}`)}` === clean) {
      return sid;
    }
  }
  return null;
}

export function buildL5BriefHeadline(params: {
  classCount: number;
  urgentCount: number;
  activeDeliverableCount: number;
}): string {
  const parts: string[] = [];
  if (params.classCount > 0) parts.push(`${params.classCount} 节课`);
  if (params.urgentCount > 0) parts.push(`${params.urgentCount} 项待交`);
  if (params.activeDeliverableCount > 0) parts.push(`${params.activeDeliverableCount} 份文件`);
  return parts.length > 0 ? parts.join(" · ") : "今日无待交";
}

export function reconcileL5BriefView<
  D extends BriefDeliverableLike,
  A extends BriefAlertLike,
  T extends BriefTimelineLike,
>(params: {
  rawDeliverables: readonly D[];
  rawAlerts: readonly A[];
  rawTimeline: readonly T[];
  rawSources: Record<string, unknown>;
  handledSignalIds?: ReadonlySet<string>;
  activeSignals?: readonly BriefSignalLite[];
}): {
  visibleDeliverables: D[];
  visibleAlerts: A[];
  visibleTimeline: T[];
  headline: string;
  dingtalkSignalsCount: number;
  desktopFolderSignalsCount: number;
  dismissed: DismissedBriefState;
} {
  const dismissed = extractDismissedBriefState(params.rawSources);
  const dismissedAlertSet = new Set(dismissed.dismissedAlertIds);
  const dismissedTimelineSet = new Set(dismissed.dismissedTimelineIds);
  const dismissedDedupeSet = new Set(dismissed.dismissedDedupeKeys);
  const handledSigSet = new Set<string>(params.handledSignalIds ? Array.from(params.handledSignalIds) : []);

  for (const d of params.rawDeliverables) {
    if (isHandledDeliverableStatus(d.status)) {
      if (d.signal_id) handledSigSet.add(String(d.signal_id));
      if (d.dedupe_key) dismissedDedupeSet.add(String(d.dedupe_key));
    }
  }

  // Also precompute legacy hash alert IDs for handled signals so pre-M81 alerts (signal_id=null) disappear cleanly.
  const handledAlertHashSet = new Set<string>();
  for (const sid of handledSigSet) {
    handledAlertHashSet.add(`l5alert-${stableBriefHash(`sig:${sid}`)}`);
  }

  const visibleDeliverables = params.rawDeliverables.filter((d) => {
    if (isHandledDeliverableStatus(d.status)) return false;
    if (d.signal_id && handledSigSet.has(String(d.signal_id))) return false;
    if (d.dedupe_key && dismissedDedupeSet.has(String(d.dedupe_key))) return false;
    return true;
  });

  const visibleAlerts = params.rawAlerts.filter((a) => {
    if (a.status === "done" || a.status === "dismissed") return false;
    if (dismissedAlertSet.has(a.id)) return false;
    if (handledAlertHashSet.has(a.id)) return false;
    if (a.signal_id && handledSigSet.has(String(a.signal_id))) return false;
    if (a.dedupe_key && dismissedDedupeSet.has(String(a.dedupe_key))) return false;
    return true;
  });

  const visibleTimeline = params.rawTimeline.filter((slot) => {
    if (dismissedTimelineSet.has(slot.id)) return false;
    const sid = extractTimelineSignalId(slot.id);
    if (sid && handledSigSet.has(sid)) return false;
    return true;
  });

  const classCountFromTimeline = visibleTimeline.filter((t) => t.kind === "class").length;
  const rawClassCount = Number(params.rawSources.timetable_today_slots || 0);
  const classCount = classCountFromTimeline > 0
    ? classCountFromTimeline
    : (params.rawTimeline.some((t) => t.kind === "class") ? 0 : rawClassCount);
  const urgentCount = visibleTimeline.filter((t) => t.kind === "deadline").length;

  const headline = buildL5BriefHeadline({
    classCount,
    urgentCount,
    activeDeliverableCount: visibleDeliverables.length,
  });

  const activeOnly = Array.isArray(params.activeSignals)
    ? params.activeSignals.filter((s) => !isHandledSignalStatus(s.status) && !handledSigSet.has(s.signal_id))
    : null;

  const dingtalkSignalsCount = activeOnly
    ? activeOnly.filter((s) => s.source_kind === "dingtalk").length
    : Number(params.rawSources.dingtalk_signals || 0);
  const desktopFolderSignalsCount = activeOnly
    ? activeOnly.filter((s) => s.source_kind === "desktop_folder").length
    : Number(params.rawSources.desktop_folder_signals || 0);

  return {
    visibleDeliverables,
    visibleAlerts,
    visibleTimeline,
    headline,
    dingtalkSignalsCount,
    desktopFolderSignalsCount,
    dismissed: {
      dismissedAlertIds: Array.from(dismissedAlertSet).slice(0, MAX_DISMISSED_KEYS),
      dismissedTimelineIds: Array.from(dismissedTimelineSet).slice(0, MAX_DISMISSED_KEYS),
      dismissedDedupeKeys: Array.from(dismissedDedupeSet).slice(0, MAX_DISMISSED_KEYS),
    },
  };
}

export function mergePreservedDeliverablesForBuild<D extends BriefDeliverableLike>(params: {
  existingDeliverables: readonly D[];
  forceRebuild: boolean;
  handledSignalIds?: ReadonlySet<string>;
}): D[] {
  const handled = params.handledSignalIds ?? new Set<string>();
  if (!params.forceRebuild) {
    return params.existingDeliverables.map((d) => {
      if (!isHandledDeliverableStatus(d.status) && d.signal_id && handled.has(String(d.signal_id))) {
        return { ...d, status: "skipped" };
      }
      return d;
    });
  }
  // Even on forceRebuild=true, NEVER drop already submitted/skipped deliverables
  // so they cannot be re-produced or resurrected as alerts!
  return params.existingDeliverables.filter(
    (d) => isHandledDeliverableStatus(d.status) || (Boolean(d.signal_id) && handled.has(String(d.signal_id))),
  );
}
