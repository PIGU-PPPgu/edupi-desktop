import * as SecureStore from 'expo-secure-store';

/**
 * Per-scope draft persistence so leaving and returning to a reminder/task chat
 * preserves the unsent draft without leaking drafts across tasks or sessions.
 */
const memoryDrafts = new Map<string, string>();

function storageKey(scopeKey: string): string {
  const safe = scopeKey.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return `edupi_chat_draft_${safe}`;
}

export function getDraftSync(scopeKey: string): string {
  return memoryDrafts.get(scopeKey) ?? '';
}

export async function loadDraft(scopeKey: string): Promise<string> {
  if (memoryDrafts.has(scopeKey)) {
    return memoryDrafts.get(scopeKey) ?? '';
  }
  try {
    const saved = await SecureStore.getItemAsync(storageKey(scopeKey));
    const value = saved ?? '';
    memoryDrafts.set(scopeKey, value);
    return value;
  } catch {
    return '';
  }
}

export function saveDraft(scopeKey: string, value: string): void {
  const trimmed = value;
  if (trimmed.length === 0) {
    memoryDrafts.delete(scopeKey);
    void SecureStore.deleteItemAsync(storageKey(scopeKey)).catch(() => {});
  } else {
    memoryDrafts.set(scopeKey, trimmed);
    void SecureStore.setItemAsync(storageKey(scopeKey), trimmed.slice(0, 1600)).catch(() => {});
  }
}
