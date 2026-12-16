// M108: Zero-dependency pub-sub for native iOS active-tab Scroll-to-Top & restrained tab badges.

type ScrollListener = () => void;
type BadgeListener = (counts: Record<string, number>) => void;

const scrollListeners = new Map<string, Set<ScrollListener>>();
const badgeCounts: Record<string, number> = {};
const badgeListeners = new Set<BadgeListener>();

export function subscribeTabScrollToTop(tabName: string, listener: ScrollListener): () => void {
  const key = tabName.trim();
  if (!key) return () => {};
  let bucket = scrollListeners.get(key);
  if (!bucket) {
    bucket = new Set();
    scrollListeners.set(key, bucket);
  }
  bucket.add(listener);
  return () => {
    bucket?.delete(listener);
    if (bucket && bucket.size === 0) {
      scrollListeners.delete(key);
    }
  };
}

export function emitTabScrollToTop(tabName: string): void {
  const bucket = scrollListeners.get(tabName.trim());
  if (!bucket) return;
  for (const fn of bucket) {
    try {
      fn();
    } catch {
      // ignore listener error
    }
  }
}

export function setTabBadgeCount(tabName: string, count: number): void {
  const key = tabName.trim();
  if (!key) return;
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if ((badgeCounts[key] ?? 0) === safe) return;
  badgeCounts[key] = safe;
  const snapshot = { ...badgeCounts };
  for (const fn of badgeListeners) {
    try {
      fn(snapshot);
    } catch {
      // ignore listener error
    }
  }
}

export function getTabBadgeSnapshot(): Record<string, number> {
  return { ...badgeCounts };
}

export function subscribeTabBadgeCounts(listener: BadgeListener): () => void {
  badgeListeners.add(listener);
  return () => {
    badgeListeners.delete(listener);
  };
}
