// M121: Pure helpers for proactive reminder rationale ("此刻提醒理由") & domain labels
// Zero React Native imports so Node unit tests can import directly.

export interface ParsedProactiveReminderBody {
  mainBody: string;
  whyNow: string | null;
}

const WHY_NOW_MARKER = '【此刻提醒】';

export function splitProactiveReminderBody(rawBody: string | null | undefined): ParsedProactiveReminderBody {
  const text = String(rawBody || '').trim();
  if (!text) return { mainBody: '', whyNow: null };
  const idx = text.indexOf(WHY_NOW_MARKER);
  if (idx < 0) {
    return { mainBody: text, whyNow: null };
  }
  const mainBody = text.slice(0, idx).trim();
  const whyNow = text.slice(idx + WHY_NOW_MARKER.length).replace(/^[:：\s]+/u, '').trim() || null;
  return {
    mainBody: mainBody || text,
    whyNow,
  };
}

export function isAgentProactiveReminder(dedupeKey: string | null | undefined): boolean {
  const key = String(dedupeKey || '').trim().toLowerCase();
  if (!key) return false;
  return (
    key.startsWith('agent-proactive:') ||
    key.startsWith('l4-v2:') ||
    key.startsWith('l5-') ||
    key.startsWith('proactive:')
  );
}

const DOMAIN_LABELS: Record<string, string> = {
  g1_prep: '课前备课',
  g2_followup: '学生跟进',
  g3_admin: '日常教务',
  g4_reflection: '课后复盘',
  g5_parent: '家校沟通',
  safety: '安全预警',
};

export function getProactiveDomainLabel(domain: string | null | undefined): string {
  const key = String(domain || '').trim();
  return DOMAIN_LABELS[key] || '日常提醒';
}
