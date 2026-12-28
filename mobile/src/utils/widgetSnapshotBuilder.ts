// M122: Pure helpers to project Home Today Rhythm Ring & Homeroom 4-Item Clearance
// into the iOS App Group WidgetKit snapshot (zero RN imports for Node unit tests).

import type { HomeroomDailyClearance } from './homeroomCloseoutMetrics';
import type { TodayRhythmMetrics } from './todayRhythmMetrics';

export interface WidgetRhythmProjection {
  todayRingPercent: number;
  todayClassesDone: number;
  todayClassesTotal: number;
  todaySummaryText: string;
}

export interface WidgetHomeroomProjection {
  homeroomDoneCount: number;
  homeroomTotalCount: number;
  homeroomAllClear: boolean;
  homeroomSummaryText: string;
  homeroomNextGapLabel?: string;
  homeroomNextGapUrl?: string;
}

const GAP_DEEP_LINK: Record<string, string> = {
  attendance: 'edupi://homeroom?open=attendance',
  duty: 'edupi://classroom-studio?tab=duty',
  risks: 'edupi://tasks?tab=notices',
  shop: 'edupi://homeroom?open=shop',
};

export function buildWidgetRhythmFields(metrics: TodayRhythmMetrics): WidgetRhythmProjection {
  return {
    todayRingPercent: Math.max(0, Math.min(100, Math.round(metrics.ringPercent))),
    todayClassesDone: Math.max(0, metrics.completedClasses),
    todayClassesTotal: Math.max(0, metrics.totalClasses),
    todaySummaryText: metrics.summaryText,
  };
}

export interface WidgetCompanionProjection {
  companionGreeting: string;
  praiseStudentName?: string;
  praiseStudentReason?: string;
  quickLinks: {
    podiumRemoteUrl: string;
    sparkCaptureUrl: string;
    parentReplyUrl: string;
  };
}

export function buildWidgetCompanionFields(params: {
  greetingLine: string;
  praiseCandidate?: { name: string; reason: string } | null;
  className?: string | null;
}): WidgetCompanionProjection {
  const clsQuery = params.className ? `?className=${encodeURIComponent(params.className)}` : '';
  return {
    companionGreeting: params.greetingLine.trim().slice(0, 48),
    ...(params.praiseCandidate?.name
      ? {
          praiseStudentName: params.praiseCandidate.name.trim(),
          praiseStudentReason: params.praiseCandidate.reason.trim().slice(0, 36),
        }
      : {}),
    quickLinks: {
      podiumRemoteUrl: `edupi://podium-remote${clsQuery}`,
      sparkCaptureUrl: 'edupi://spark-capture',
      parentReplyUrl: 'edupi://parent-reply',
    },
  };
}

export function buildWidgetHomeroomFields(
  clearance: HomeroomDailyClearance,
): WidgetHomeroomProjection {
  const firstGap = clearance.items.find((it) => !it.done);
  const summary = clearance.allClear
    ? `班务 ${clearance.doneCount}/${clearance.totalCount} 已全清`
    : `班务 ${clearance.doneCount}/${clearance.totalCount} · 待${firstGap?.label || '处理'}`;

  return {
    homeroomDoneCount: clearance.doneCount,
    homeroomTotalCount: clearance.totalCount,
    homeroomAllClear: clearance.allClear,
    homeroomSummaryText: summary,
    ...(firstGap
      ? {
          homeroomNextGapLabel: `${firstGap.label}：${firstGap.statusText}`,
          homeroomNextGapUrl: GAP_DEEP_LINK[firstGap.id] || 'edupi://homeroom',
        }
      : {
          homeroomNextGapLabel: undefined,
          homeroomNextGapUrl: 'edupi://homeroom',
        }),
  };
}
