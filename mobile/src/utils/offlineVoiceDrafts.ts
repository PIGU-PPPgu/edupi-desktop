// M101 (#10): Offline Draft Queue for 30-Second Multi-Student Spoken Dispatcher
// Safely stores failed voice recordings (.m4a copied to Document storage) or text transcripts
// when elevator/playground/campus Wi-Fi drops, so teachers NEVER lose spoken observations.

import { Directory, File, Paths } from 'expo-file-system';

export type OfflineVoiceDraftKind = 'text' | 'audio';

export interface OfflineVoiceDraftItem {
  draft_id: string;
  workspace_id: string;
  kind: OfflineVoiceDraftKind;
  text: string;
  audio_uri?: string | null;
  class_name?: string | null;
  created_at: string;
  last_error?: string | null;
}

export const OFFLINE_VOICE_DRAFT_LIMIT = 20;

const DRAFTS_FILE_NAME = 'edupi-offline-voice-drafts-v1.json';
const DRAFTS_AUDIO_DIR = 'edupi-offline-voice-audio';

const draftListeners = new Set<() => void>();

export function subscribeOfflineVoiceDrafts(listener: () => void): () => void {
  draftListeners.add(listener);
  return () => {
    draftListeners.delete(listener);
  };
}

function notifyOfflineVoiceDraftsChanged(): void {
  for (const listener of draftListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function filterOfflineVoiceDraftsByWorkspace(
  items: OfflineVoiceDraftItem[],
  workspaceId: string,
): OfflineVoiceDraftItem[] {
  return items
    .filter((item) => item.workspace_id === workspaceId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function upsertOfflineVoiceDraft(
  items: OfflineVoiceDraftItem[],
  draft: OfflineVoiceDraftItem,
  limit = OFFLINE_VOICE_DRAFT_LIMIT,
): OfflineVoiceDraftItem[] {
  const filtered = items.filter((item) => item.draft_id !== draft.draft_id);
  const next = [draft, ...filtered].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return next.slice(0, Math.max(1, limit));
}

export function removeOfflineVoiceDraft(
  items: OfflineVoiceDraftItem[],
  draftId: string,
): OfflineVoiceDraftItem[] {
  return items.filter((item) => item.draft_id !== draftId);
}

function getDraftsFile(): File {
  return new File(Paths.document, DRAFTS_FILE_NAME);
}

function getDraftsAudioDir(): Directory {
  return new Directory(Paths.document, DRAFTS_AUDIO_DIR);
}

async function readAllDraftsFromDisk(): Promise<OfflineVoiceDraftItem[]> {
  try {
    const file = getDraftsFile();
    if (!file.exists) return [];
    const raw = await file.text();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineVoiceDraftItem[]) : [];
  } catch {
    return [];
  }
}

async function writeAllDraftsToDisk(items: OfflineVoiceDraftItem[]): Promise<void> {
  const file = getDraftsFile();
  file.write(JSON.stringify(items));
  notifyOfflineVoiceDraftsChanged();
}

export async function loadOfflineVoiceDrafts(
  workspaceId: string,
): Promise<OfflineVoiceDraftItem[]> {
  if (!workspaceId) return [];
  const all = await readAllDraftsFromDisk();
  return filterOfflineVoiceDraftsByWorkspace(all, workspaceId);
}

export async function saveOfflineTextVoiceDraft(params: {
  workspaceId: string;
  text: string;
  className?: string | null;
  lastError?: string | null;
}): Promise<OfflineVoiceDraftItem[]> {
  const clean = params.text.trim();
  if (!params.workspaceId || !clean) {
    return loadOfflineVoiceDrafts(params.workspaceId);
  }
  const all = await readAllDraftsFromDisk();
  const item: OfflineVoiceDraftItem = {
    draft_id: `vd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    workspace_id: params.workspaceId,
    kind: 'text',
    text: clean,
    audio_uri: null,
    class_name: params.className || null,
    created_at: new Date().toISOString(),
    last_error: params.lastError ? params.lastError.slice(0, 120) : null,
  };
  const next = upsertOfflineVoiceDraft(all, item);
  await writeAllDraftsToDisk(next);
  return filterOfflineVoiceDraftsByWorkspace(next, params.workspaceId);
}

export async function saveOfflineAudioVoiceDraft(params: {
  workspaceId: string;
  sourceUri: string;
  existingText?: string;
  className?: string | null;
  lastError?: string | null;
}): Promise<OfflineVoiceDraftItem[]> {
  if (!params.workspaceId || !params.sourceUri) {
    return loadOfflineVoiceDrafts(params.workspaceId);
  }
  const dir = getDraftsAudioDir();
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  const draftId = `vda-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const destFile = new File(dir, `${draftId}.m4a`);
  let persistedUri = params.sourceUri;
  try {
    const srcFile = new File(params.sourceUri);
    if (srcFile.exists) {
      srcFile.copy(destFile);
      persistedUri = destFile.uri;
    }
  } catch {
    persistedUri = params.sourceUri;
  }

  const all = await readAllDraftsFromDisk();
  const item: OfflineVoiceDraftItem = {
    draft_id: draftId,
    workspace_id: params.workspaceId,
    kind: 'audio',
    text: (params.existingText || '').trim(),
    audio_uri: persistedUri,
    class_name: params.className || null,
    created_at: new Date().toISOString(),
    last_error: params.lastError ? params.lastError.slice(0, 120) : null,
  };
  const next = upsertOfflineVoiceDraft(all, item);
  await writeAllDraftsToDisk(next);
  return filterOfflineVoiceDraftsByWorkspace(next, params.workspaceId);
}

export async function deleteOfflineVoiceDraftById(
  workspaceId: string,
  draftId: string,
): Promise<OfflineVoiceDraftItem[]> {
  const all = await readAllDraftsFromDisk();
  const target = all.find((i) => i.draft_id === draftId);
  if (target?.audio_uri) {
    try {
      const f = new File(target.audio_uri);
      if (f.exists) f.delete();
    } catch {
      // Ignore already-deleted temp files
    }
  }
  const next = removeOfflineVoiceDraft(all, draftId);
  await writeAllDraftsToDisk(next);
  return filterOfflineVoiceDraftsByWorkspace(next, workspaceId);
}
