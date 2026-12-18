// M131: Per-workspace persisted question basket + print options (expo-file-system)
// Keeps cross-search selected questions, student/answer mode, and A4/A3 layout across screen exits & app restarts.

import { File, Paths } from 'expo-file-system';

import type { OpenQuestionItem } from '@/api';
import {
  parseQuestionBasket,
  serializeQuestionBasket,
  type PaperPageLayout,
  type PersistedQuestionBasket,
} from './questionBasketCore';

export type { PaperPageLayout, PersistedQuestionBasket };
export { parseQuestionBasket, serializeQuestionBasket };

function sanitizeWorkspaceKey(workspaceId: string): string {
  return workspaceId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'default';
}

function getBasketFile(workspaceId: string): File | null {
  try {
    return new File(Paths.document, `edupi_qbasket_v1_${sanitizeWorkspaceKey(workspaceId)}.json`);
  } catch {
    return null;
  }
}

export function loadPersistedQuestionBasketSync(
  workspaceId: string | null,
): PersistedQuestionBasket<OpenQuestionItem> | null {
  if (!workspaceId) return null;
  const file = getBasketFile(workspaceId);
  if (!file || !file.exists) return null;
  try {
    return parseQuestionBasket<OpenQuestionItem>(file.textSync(), workspaceId);
  } catch {
    return null;
  }
}

export function savePersistedQuestionBasket(params: {
  workspaceId: string | null;
  selectedIds: string[];
  basketById: Record<string, OpenQuestionItem>;
  includeAnswers: boolean;
  pageLayout: PaperPageLayout;
}): void {
  if (!params.workspaceId) return;
  const file = getBasketFile(params.workspaceId);
  if (!file) return;
  try {
    if (params.selectedIds.length === 0) {
      if (file.exists) file.delete();
      return;
    }
    const serialized = serializeQuestionBasket({
      workspaceId: params.workspaceId,
      selectedIds: params.selectedIds,
      basketById: params.basketById,
      includeAnswers: params.includeAnswers,
      pageLayout: params.pageLayout,
    });
    file.write(serialized);
  } catch {
    // non-fatal disk persistence fallback
  }
}
