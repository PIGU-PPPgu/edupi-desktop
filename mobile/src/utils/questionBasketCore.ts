// M131: Pure serialization & validation helpers for the persisted question basket
// Kept dependency-free (no Expo imports) so Node unit tests verify all edge cases directly.

export type PaperPageLayout = 'a4_portrait' | 'a3_two_col';

export interface QuestionBasketItemLike {
  id: string;
  index: number;
  stem: string;
  answer: string;
  difficulty: string;
  question_type: string;
  source_title?: string;
  source_url?: string;
}

export interface PersistedQuestionBasket<T extends QuestionBasketItemLike = QuestionBasketItemLike> {
  version: 1;
  workspaceId: string;
  updatedAtMs: number;
  selectedIds: string[];
  basketById: Record<string, T>;
  includeAnswers: boolean;
  pageLayout: PaperPageLayout;
}

export const MAX_BASKET_ITEMS = 40;
export const MAX_BASKET_AGE_MS = 7 * 24 * 3_600_000;

export function serializeQuestionBasket<T extends QuestionBasketItemLike>(params: {
  workspaceId: string;
  selectedIds: string[];
  basketById: Record<string, T>;
  includeAnswers: boolean;
  pageLayout: PaperPageLayout;
  nowMs?: number;
}): string {
  const dedupedIds: string[] = [];
  const seen = new Set<string>();
  const trimmedMap: Record<string, T> = {};
  for (const rawId of params.selectedIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id)) continue;
    const item = params.basketById[id];
    if (!item) continue;
    seen.add(id);
    dedupedIds.push(id);
    trimmedMap[id] = item;
    if (dedupedIds.length >= MAX_BASKET_ITEMS) break;
  }
  const payload: PersistedQuestionBasket<T> = {
    version: 1,
    workspaceId: params.workspaceId,
    updatedAtMs: params.nowMs ?? Date.now(),
    selectedIds: dedupedIds,
    basketById: trimmedMap,
    includeAnswers: params.includeAnswers !== false,
    pageLayout: params.pageLayout === 'a3_two_col' ? 'a3_two_col' : 'a4_portrait',
  };
  return JSON.stringify(payload);
}

export function parseQuestionBasket<T extends QuestionBasketItemLike = QuestionBasketItemLike>(
  raw: string | null | undefined,
  workspaceId: string,
  nowMs = Date.now(),
): PersistedQuestionBasket<T> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedQuestionBasket<T>>;
    if (parsed.version !== 1 || parsed.workspaceId !== workspaceId) return null;
    if (typeof parsed.updatedAtMs === 'number' && nowMs - parsed.updatedAtMs > MAX_BASKET_AGE_MS) {
      return null;
    }
    const rawMap =
      parsed.basketById && typeof parsed.basketById === 'object' ? parsed.basketById : {};
    const validIds: string[] = [];
    const validMap: Record<string, T> = {};
    const seen = new Set<string>();
    for (const id of Array.isArray(parsed.selectedIds) ? parsed.selectedIds : []) {
      if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue;
      const item = rawMap[id];
      if (!item || typeof item !== 'object' || typeof item.stem !== 'string') continue;
      seen.add(id);
      validIds.push(id);
      validMap[id] = item;
      if (validIds.length >= MAX_BASKET_ITEMS) break;
    }
    return {
      version: 1,
      workspaceId,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : nowMs,
      selectedIds: validIds,
      basketById: validMap,
      includeAnswers: parsed.includeAnswers !== false,
      pageLayout: parsed.pageLayout === 'a3_two_col' ? 'a3_two_col' : 'a4_portrait',
    };
  } catch {
    return null;
  }
}
