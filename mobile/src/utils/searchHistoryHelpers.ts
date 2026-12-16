// M118: Pure helpers for Global Search Category Scope, Recent History & Keyword Highlight (zero RN imports)

export type GlobalSearchScope =
  | 'all'
  | 'students'
  | 'tasks'
  | 'skills'
  | 'sessions'
  | 'schedule'
  | 'materials';

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function appendRecentSearch(
  history: readonly string[],
  rawQuery: string,
  limit = 6,
): string[] {
  const clean = rawQuery.trim();
  if (clean.length < 1) return [...history].slice(0, limit);
  const lower = clean.toLowerCase();
  const deduped = history.filter((item) => item.trim().toLowerCase() !== lower);
  return [clean, ...deduped].slice(0, Math.max(1, limit));
}

export function splitHighlightSegments(
  text: string,
  rawQuery: string,
): HighlightSegment[] {
  const source = String(text || '');
  const q = rawQuery.trim();
  if (!source || !q) return [{ text: source, match: false }];

  const lowerSrc = source.toLowerCase();
  const lowerQ = q.toLowerCase();
  const out: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const idx = lowerSrc.indexOf(lowerQ, cursor);
    if (idx === -1) {
      out.push({ text: source.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      out.push({ text: source.slice(cursor, idx), match: false });
    }
    out.push({ text: source.slice(idx, idx + q.length), match: true });
    cursor = idx + q.length;
  }

  return out;
}
