// M110: Pure helpers for Classroom Live 1-tap timestamp markers & post-lesson homework extraction
// (zero React Native imports so Node unit tests can run directly)

export type ClassroomLiveMarkerKind = 'keypoint' | 'highlight' | 'homework';

export interface ClassroomLiveMarker {
  id: string;
  sec: number;
  kind: ClassroomLiveMarkerKind;
  label: string;
  note?: string;
}

export const CLASSROOM_MARKER_META: Record<
  ClassroomLiveMarkerKind,
  { label: string; icon: 'bookmark.fill' | 'star.fill' | 'doc.text.fill'; shortLabel: string }
> = {
  keypoint: { label: '重难点', icon: 'bookmark.fill', shortLabel: '重难点' },
  highlight: { label: '学生亮点', icon: 'star.fill', shortLabel: '亮点' },
  homework: { label: '布置作业', icon: 'doc.text.fill', shortLabel: '作业' },
};

export function formatMarkerClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface ExtractedLessonHomeworkDraft {
  items: string[];
  taskTitle: string;
  taskNote: string;
  parentWeChatNotice: string;
}

const HOMEWORK_SENTENCE_RE =
  /(?:课后作业|家庭作业|今日作业|布置作业|作业(?:是|为|布置|如下)?|课后练习|背诵|预习|默写|完成第|练习册|导学案|订正)[^。！？\n；;]{2,64}/gu;

export function extractHomeworkDraftFromLesson(params: {
  title: string;
  className?: string;
  subject?: string;
  summary?: string;
  transcript?: string;
  markers?: readonly ClassroomLiveMarker[];
}): ExtractedLessonHomeworkDraft {
  const safeTitle = (params.title || '本节课程').trim();
  const safeClass = (params.className || '').trim();
  const safeSubject = (params.subject || '').trim();

  const items: string[] = [];
  const seen = new Set<string>();
  const pushItem = (raw: string) => {
    const clean = raw.replace(/\s+/g, ' ').trim().replace(/^[：:，,、-]+/, '');
    if (!clean || clean.length < 3) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push(clean);
  };

  // 1. Live teacher-tapped homework markers take top priority
  const hwMarkers = (params.markers || []).filter((m) => m.kind === 'homework');
  for (const mk of hwMarkers) {
    const clock = formatMarkerClock(mk.sec);
    pushItem(mk.note?.trim() ? `[${clock}] ${mk.note.trim()}` : `[${clock}] 课中标记布置作业（点音频锚点回听原话）`);
  }

  // 2. Scan AI summary & transcript for explicit homework instructions
  const corpus = [params.summary || '', params.transcript || ''].join('\n');
  for (const match of corpus.matchAll(HOMEWORK_SENTENCE_RE)) {
    pushItem(match[0]);
    if (items.length >= 4) break;
  }

  const finalItems =
    items.length > 0
      ? items.slice(0, 4)
      : [`复习《${safeTitle}》核心例题并整理今日课堂错题`];

  const prefix = [safeClass, safeSubject].filter(Boolean).join(' · ');
  const taskTitle = prefix ? `${prefix} 作业收齐与复盘（${safeTitle}）` : `作业收齐与复盘：${safeTitle}`;
  const taskNote = finalItems.map((it, idx) => `${idx + 1}. ${it}`).join('\n');

  const parentWeChatNotice = [
    `各位家长好，今天${safeClass ? ` ${safeClass}` : ''}${safeSubject ? ` ${safeSubject}` : ''}课完成了《${safeTitle}》学习，课后作业如下：`,
    ...finalItems.map((it, idx) => `${idx + 1}. ${it}`),
    '请提醒孩子按时完成并检查书写规范，辛苦各位家长配合！',
  ].join('\n');

  return {
    items: finalItems,
    taskTitle,
    taskNote,
    parentWeChatNotice,
  };
}
