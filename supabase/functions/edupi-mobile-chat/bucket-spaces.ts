// Tencent Cloud Agent Bucket Space & Knowledge Search Engine (M73)
// Pure zero-dependency TypeScript — runs in both Deno Edge Runtime and Node.js tests.

export type BucketFolder =
  | "materials"
  | "deliverables"
  | "recordings"
  | "studios"
  | "zhixue"
  | "trash"
  | "backups";

export const VALID_BUCKET_FOLDERS: readonly BucketFolder[] = [
  "materials",
  "deliverables",
  "recordings",
  "studios",
  "zhixue",
  "trash",
  "backups",
];

export interface BucketSpaceSummary {
  workspace_id: string;
  space_id: string;
  bucket_name: string;
  region: string;
  quota_bytes: number;
  used_bytes: number;
  unique_bytes: number;
  dedupe_saved_bytes: number;
  active_file_count: number;
  trashed_file_count: number;
  duplicate_file_count: number;
  native_space_dir_ready: boolean;
  native_quota_api_supported: boolean;
  last_indexed_at: string | null;
  last_backup_at: string | null;
  last_backup_key: string | null;
  last_backup_bytes: number | null;
  last_studio_snapshot_at: string | null;
}

export interface BucketIndexedFile {
  object_id: string;
  workspace_id: string;
  space_id: string;
  folder: BucketFolder;
  title: string;
  file_name: string;
  storage_key: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  is_duplicate: boolean;
  duplicate_of_key: string | null;
  formula_count: number;
  page_count: number | null;
  status: "active" | "trashed";
  previous_folder: string | null;
  trashed_at: string | null;
  version_num: number;
  tags_json: string[];
  preview_snippet: string;
  extracted_text?: string;
  chunk_count: number;
  chunks_json?: Array<{ idx: number; text: string }>;
  indexed_at: string;
  updated_at: string;
}

export interface BucketSearchHit {
  object_id: string;
  title: string;
  file_name: string;
  folder: BucketFolder;
  storage_key: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  formula_count: number;
  tags: string[];
  score: number;
  matched_snippet: string;
  updated_at: string;
  signed_url?: string | null;
}

export function workspaceSpaceId(workspaceId: string): string {
  const clean = String(workspaceId || "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return `edupi-ws-${clean.slice(0, 8) || "default"}`;
}

export function isValidBucketFolder(raw: unknown): raw is BucketFolder {
  return typeof raw === "string" && (VALID_BUCKET_FOLDERS as readonly string[]).includes(raw);
}

export function inferBucketFolder(storageKey: string, mimeType: string, title = ""): BucketFolder {
  const key = String(storageKey || "").toLowerCase();
  const mime = String(mimeType || "").toLowerCase();
  const ttl = String(title || "").toLowerCase();
  if (key.includes("/trash/")) return "trash";
  if (key.includes("/backups/") || key.startsWith("backups/")) return "backups";
  if (key.includes("/studios/") || key.includes("seating_plan") || key.includes("points_state")) {
    return "studios";
  }
  if (key.includes("/zhixue/") || ttl.includes("智学网")) return "zhixue";
  if (
    mime.startsWith("audio/") ||
    key.includes("classroom-rec") ||
    key.includes("recording") ||
    key.endsWith(".m4a") ||
    key.endsWith(".mp3") ||
    key.endsWith(".wav")
  ) {
    return "recordings";
  }
  if (key.includes("/mat-gen-") || key.includes("/generated/") || key.includes("/deliverables/")) {
    return "deliverables";
  }
  return "materials";
}

function tokenizeQuery(query: string): { phrases: string[]; bigrams: string[] } {
  const clean = String(query || "").trim().toLowerCase();
  if (!clean) return { phrases: [], bigrams: [] };
  const phrases = clean
    .split(/[\s,，、；;。！？!?\n/|]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  if (phrases.length === 0 && clean.length >= 1) phrases.push(clean);

  const compact = clean.replace(/[^\u4e00-\u9fff0-9a-z]+/gi, "");
  const bgSet = new Set<string>();
  for (let i = 0; i < compact.length - 1; i += 1) {
    bgSet.add(compact.slice(i, i + 2));
  }
  return { phrases: phrases.slice(0, 8), bigrams: Array.from(bgSet).slice(0, 24) };
}

function extractBestSnippet(text: string, phrases: readonly string[], bigrams: readonly string[]): string {
  const raw = String(text || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  let hitIdx = -1;
  for (const ph of phrases) {
    const i = lower.indexOf(ph);
    if (i >= 0) {
      hitIdx = i;
      break;
    }
  }
  if (hitIdx < 0) {
    for (const bg of bigrams) {
      const i = lower.indexOf(bg);
      if (i >= 0) {
        hitIdx = i;
        break;
      }
    }
  }
  if (hitIdx < 0) return raw.slice(0, 180);
  const start = Math.max(0, hitIdx - 48);
  const end = Math.min(raw.length, hitIdx + 150);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < raw.length ? "…" : "";
  return `${prefix}${raw.slice(start, end)}${suffix}`;
}

/**
 * Deterministic multi-field + CJK bigram search over indexed Agent Bucket documents.
 * Supports Chinese math queries without spaces (e.g. "去分母一元一次方程同步练习").
 */
export function searchBucketIndexRows(
  rows: readonly BucketIndexedFile[],
  query: string,
  options?: { folder?: BucketFolder | "all"; limit?: number; includeTrashed?: boolean },
): BucketSearchHit[] {
  const limit = Math.max(1, Math.min(40, options?.limit ?? 12));
  const folder = options?.folder ?? "all";
  const includeTrashed = Boolean(options?.includeTrashed);
  const { phrases, bigrams } = tokenizeQuery(query);
  if (phrases.length === 0 && bigrams.length === 0) return [];

  const hits: BucketSearchHit[] = [];
  for (const row of rows) {
    if (!includeTrashed && row.status === "trashed") continue;
    if (folder !== "all" && row.folder !== folder) continue;

    const titleLow = `${row.title || ""} ${row.file_name || ""}`.toLowerCase();
    const tags = Array.isArray(row.tags_json) ? row.tags_json.map(String) : [];
    const tagsLow = tags.join(" ").toLowerCase();
    const bodyText = String(row.extracted_text || row.preview_snippet || "");
    const bodyLow = bodyText.toLowerCase();

    let score = 0;
    for (const ph of phrases) {
      if (titleLow.includes(ph)) score += 6.0;
      if (tagsLow.includes(ph)) score += 4.5;
      if (bodyLow.includes(ph)) score += 3.0;
    }
    // CJK bigram overlap handles compound phrases with zero spaces
    if (bigrams.length > 0) {
      let titleBg = 0;
      let bodyBg = 0;
      for (const bg of bigrams) {
        if (titleLow.includes(bg) || tagsLow.includes(bg)) titleBg += 1;
        else if (bodyLow.includes(bg)) bodyBg += 1;
      }
      const ratio = (titleBg * 1.8 + bodyBg * 0.9) / Math.max(1, bigrams.length);
      if (titleBg + bodyBg >= Math.min(2, bigrams.length)) {
        score += Math.round(ratio * 60) / 10;
      }
    }

    if (score < 1.2) continue;

    // Pick best matching chunk if available
    let snippetSource = bodyText || row.preview_snippet || row.title;
    if (Array.isArray(row.chunks_json) && row.chunks_json.length > 0) {
      let bestChunk = row.chunks_json[0].text || "";
      let bestChunkScore = -1;
      for (const ch of row.chunks_json) {
        const cl = String(ch.text || "").toLowerCase();
        let cs = 0;
        for (const ph of phrases) if (cl.includes(ph)) cs += 3;
        for (const bg of bigrams) if (cl.includes(bg)) cs += 0.5;
        if (cs > bestChunkScore) {
          bestChunkScore = cs;
          bestChunk = ch.text || "";
        }
      }
      if (bestChunk) snippetSource = bestChunk;
    }

    hits.push({
      object_id: row.object_id,
      title: row.title || row.file_name,
      file_name: row.file_name,
      folder: row.folder,
      storage_key: row.storage_key,
      ext: row.ext,
      mime_type: row.mime_type,
      size_bytes: Number(row.size_bytes || 0),
      formula_count: Number(row.formula_count || 0),
      tags,
      score: Math.round(score * 10) / 10,
      matched_snippet: extractBestSnippet(snippetSource, phrases, bigrams),
      updated_at: row.updated_at,
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.updated_at).localeCompare(String(a.updated_at));
  });
  return hits.slice(0, limit);
}

export function recomputeSpaceCounters(
  rows: readonly Pick<BucketIndexedFile, "size_bytes" | "sha256" | "status" | "folder">[],
): {
  used_bytes: number;
  unique_bytes: number;
  dedupe_saved_bytes: number;
  active_file_count: number;
  trashed_file_count: number;
  duplicate_file_count: number;
  folder_counts: Record<string, number>;
} {
  let used = 0;
  let unique = 0;
  let active = 0;
  let trashed = 0;
  let dupCount = 0;
  const seenSha = new Set<string>();
  const folderCounts: Record<string, number> = {
    materials: 0,
    deliverables: 0,
    recordings: 0,
    studios: 0,
    zhixue: 0,
    trash: 0,
    backups: 0,
  };

  for (const r of rows) {
    const sz = Math.max(0, Number(r.size_bytes || 0));
    used += sz;
    if (r.status === "trashed" || r.folder === "trash") {
      trashed += 1;
      folderCounts.trash += 1;
    } else {
      active += 1;
      folderCounts[r.folder] = (folderCounts[r.folder] || 0) + 1;
    }
    const sha = String(r.sha256 || "").trim();
    if (sha) {
      if (seenSha.has(sha)) {
        dupCount += 1;
      } else {
        seenSha.add(sha);
        unique += sz;
      }
    } else {
      unique += sz;
    }
  }
  return {
    used_bytes: used,
    unique_bytes: unique,
    dedupe_saved_bytes: Math.max(0, used - unique),
    active_file_count: active,
    trashed_file_count: trashed,
    duplicate_file_count: dupCount,
    folder_counts: folderCounts,
  };
}
