import * as SecureStore from 'expo-secure-store';

const MAX_CHUNK_BYTES = 1800;

function splitByUtf8Bytes(input: string, maxBytes: number): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(input).byteLength <= maxBytes) {
    return [input];
  }

  const chunks: string[] = [];
  let start = 0;
  while (start < input.length) {
    let end = Math.min(input.length, start + maxBytes);
    while (end > start && encoder.encode(input.slice(start, end)).byteLength > maxBytes) {
      end = Math.floor(start + (end - start) * 0.75);
    }
    if (end === start) {
      // Surrogate pair or wide character fallback
      end = Math.min(input.length, start + 1);
    }
    chunks.push(input.slice(start, end));
    start = end;
  }
  return chunks;
}

function metaKey(key: string): string {
  return `${key}.__chunks`;
}

function chunkKey(key: string, index: number): string {
  return `${key}.__chunk_${index}`;
}

async function clearChunks(key: string, startIndex = 0): Promise<void> {
  const rawMeta = await SecureStore.getItemAsync(metaKey(key));
  const count = rawMeta ? Number.parseInt(rawMeta, 10) : 0;
  if (Number.isInteger(count) && count > startIndex) {
    await Promise.all(
      Array.from({ length: count - startIndex }, (_, offset) =>
        SecureStore.deleteItemAsync(chunkKey(key, startIndex + offset)),
      ),
    );
  }
  if (startIndex === 0) {
    await SecureStore.deleteItemAsync(metaKey(key));
  }
}

export const largeSecureStore = {
  async getItem(key: string): Promise<string | null> {
    const rawMeta = await SecureStore.getItemAsync(metaKey(key));
    if (rawMeta) {
      const count = Number.parseInt(rawMeta, 10);
      if (!Number.isInteger(count) || count <= 0) return null;
      const parts = await Promise.all(
        Array.from({ length: count }, (_, idx) => SecureStore.getItemAsync(chunkKey(key, idx))),
      );
      if (parts.some((part) => part === null)) {
        return null;
      }
      return parts.join('');
    }
    return SecureStore.getItemAsync(key);
  },

  async setItem(key: string, value: string): Promise<void> {
    const chunks = splitByUtf8Bytes(value, MAX_CHUNK_BYTES);
    if (chunks.length === 1) {
      await clearChunks(key, 0);
      await SecureStore.setItemAsync(key, chunks[0]);
      return;
    }

    await SecureStore.deleteItemAsync(key);
    await clearChunks(key, chunks.length);
    await Promise.all(chunks.map((chunk, idx) => SecureStore.setItemAsync(chunkKey(key, idx), chunk)));
    await SecureStore.setItemAsync(metaKey(key), String(chunks.length));
  },

  async removeItem(key: string): Promise<void> {
    await clearChunks(key, 0);
    await SecureStore.deleteItemAsync(key);
  },
};

export async function getSavedWorkspaceId(userId: string): Promise<string | null> {
  return SecureStore.getItemAsync(`edupi.workspace.${userId}`);
}

export async function setSavedWorkspaceId(userId: string, workspaceId: string | null): Promise<void> {
  const key = `edupi.workspace.${userId}`;
  if (!workspaceId) {
    await SecureStore.deleteItemAsync(key);
  } else {
    await SecureStore.setItemAsync(key, workspaceId);
  }
}
