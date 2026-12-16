// M115: Pure helpers for Student Roster Quick-Jump Buckets & Density Toggle (zero RN imports)

export type RosterDensityMode = 'comfort' | 'compact';

export interface RosterStudentLike {
  name: string;
  no?: number | null;
}

export interface RosterQuickBucket {
  key: string;
  label: string;
  count: number;
}

export function buildRosterQuickBuckets(
  rows: readonly RosterStudentLike[],
): RosterQuickBucket[] {
  const numbered = rows.filter((r) => typeof r.no === 'number' && r.no > 0);
  if (numbered.length >= 12) {
    const ranges: { key: string; label: string; min: number; max: number }[] = [
      { key: 'no:1-15', label: '1–15号', min: 1, max: 15 },
      { key: 'no:16-30', label: '16–30号', min: 16, max: 30 },
      { key: 'no:31-45', label: '31–45号', min: 31, max: 45 },
      { key: 'no:46+', label: '46号+', min: 46, max: 9999 },
    ];
    return ranges
      .map((rg) => ({
        key: rg.key,
        label: rg.label,
        count: rows.filter(
          (r) => typeof r.no === 'number' && r.no >= rg.min && r.no <= rg.max,
        ).length,
      }))
      .filter((b) => b.count > 0);
  }

  // Fallback: top common surname buckets for quick 1-tap narrowing
  const counts = new Map<string, number>();
  for (const r of rows) {
    const ch = (r.name || '').trim().charAt(0);
    if (!ch) continue;
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, cnt]) => cnt >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([ch, cnt]) => ({
      key: `sur:${ch}`,
      label: `${ch}姓 ${cnt}`,
      count: cnt,
    }));
}

export function filterRosterByBucket<T extends RosterStudentLike>(
  rows: readonly T[],
  bucketKey: string,
): T[] {
  if (!bucketKey || bucketKey === 'ALL') return [...rows];
  if (bucketKey === 'no:1-15') {
    return rows.filter((r) => typeof r.no === 'number' && r.no >= 1 && r.no <= 15);
  }
  if (bucketKey === 'no:16-30') {
    return rows.filter((r) => typeof r.no === 'number' && r.no >= 16 && r.no <= 30);
  }
  if (bucketKey === 'no:31-45') {
    return rows.filter((r) => typeof r.no === 'number' && r.no >= 31 && r.no <= 45);
  }
  if (bucketKey === 'no:46+') {
    return rows.filter((r) => typeof r.no === 'number' && r.no >= 46);
  }
  if (bucketKey.startsWith('sur:')) {
    const ch = bucketKey.slice(4);
    return rows.filter((r) => (r.name || '').trim().startsWith(ch));
  }
  return [...rows];
}
