// Pure client-side mirror of EduPi Calendar Dedup & Lead-Time Deliverable badges
// Used by CalendarImportSheet, schedule.tsx, notificationScheduler.ts, and Node unit tests.

export type CalendarDeliverableTier = 'heavy' | 'medium' | 'light' | 'none';

export interface DeliverableBadgeInfo {
  isDeliverable: boolean;
  tier: CalendarDeliverableTier;
  leadTimeDays: number;
  label: string;
}

export function normalizeCalendarTitle(raw: string): string {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/【[^】]{0,24}】|\[[^\]]{0,24}\]|（[^）]{0,16}）/gu, ' ')
    .replace(/第\s*[0-9一二三四五六七八九十两]+\s*周/gu, ' ')
    .replace(/周[一二三四五六日天]|星期[一二三四五六日天]/gu, ' ')
    .replace(/(?:关于|通知|提醒|开展|召开|举行|组织|进行|完成|上报|提交)(?=.{2,})/gu, '')
    .replace(/[\s\-_—·.,，。、:：;；!！?？"'“”‘’()（）\[\]【】/\\|]+/gu, '')
    .trim();
}

export function calendarDedupeFingerprint(date: string, name: string): string {
  return `${String(date || '').slice(0, 10)}::${normalizeCalendarTitle(name)}`;
}

export function formatDeliverableBadge(payload: {
  is_deliverable?: unknown;
  deliverable_tier?: unknown;
  lead_time_days?: unknown;
  name?: string;
  notes?: string | null;
}): DeliverableBadgeInfo {
  if (payload.is_deliverable === true) {
    const days = typeof payload.lead_time_days === 'number' && payload.lead_time_days > 0
      ? Math.round(payload.lead_time_days)
      : 3;
    const tier: CalendarDeliverableTier =
      payload.deliverable_tier === 'heavy' || payload.deliverable_tier === 'medium' || payload.deliverable_tier === 'light'
        ? payload.deliverable_tier
        : days >= 7
          ? 'heavy'
          : days >= 3
            ? 'medium'
            : 'light';
    return {
      isDeliverable: true,
      tier,
      leadTimeDays: days,
      label: `提前 ${days} 天交付`,
    };
  }
  const combined = `${payload.name || ''} ${payload.notes || ''}`;
  if (/(?:命题|试卷|公开课|示范课|学期总结|工作计划|期末评语)/u.test(combined)) {
    return { isDeliverable: true, tier: 'heavy', leadTimeDays: 10, label: '提前 10 天交付' };
  }
  if (/(?:家长会|主题班会|教案检查|作业检查|成绩分析|期中考试|期末考试|材料上交|截止)/u.test(combined)) {
    return { isDeliverable: true, tier: 'medium', leadTimeDays: 5, label: '提前 5 天交付' };
  }
  return { isDeliverable: false, tier: 'none', leadTimeDays: 0, label: '' };
}
