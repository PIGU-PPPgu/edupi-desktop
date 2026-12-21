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

const EDU_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["勾股定理", "毕达哥拉斯", "直角三角形三边"],
  ["一元一次方程", "一次方程", "移项", "去分母"],
  ["二元一次方程", "方程组", "代入消元", "加减消元"],
  ["全等三角形", "全等", "sss", "sas", "asa", "aas", "hl"],
  ["因式分解", "分解因式", "提公因式", "十字相乘"],
  ["二次函数", "抛物线", "顶点式", "配方法"],
  ["一元二次方程", "韦达定理", "判别式", "求根公式"],
  ["期中", "半期"],
  ["错题", "易错", "失分点", "巩固"],
  ["教案", "教学设计", "导学案", "说课稿"],
  ["小测", "随堂测", "随堂小练", "课堂检测"],
  ["期评", "评语", "期末寄语"],
];

const FORMULA_QUERY_RE = /[=^√△∠π±×÷≤≥≠]|\\frac|\\sqrt|方程|函数|几何|公式|不等式|证明|抛物线|三角形|求值/u;

export function expandChineseEduSynonyms(query: string): string[] {
  const lower = String(query || "").trim().toLowerCase();
  if (!lower) return [];
  const extras = new Set<string>();
  for (const group of EDU_SYNONYM_GROUPS) {
    if (group.some((term) => lower.includes(term))) {
      for (const term of group) {
        if (!lower.includes(term)) extras.add(term);
      }
    }
  }
  return Array.from(extras).slice(0, 8);
}

function tokenizeQuery(query: string): {
  phrases: string[];
  synonyms: string[];
  bigrams: string[];
  isFormulaQuery: boolean;
} {
  const clean = String(query || "").trim().toLowerCase();
  if (!clean) return { phrases: [], synonyms: [], bigrams: [], isFormulaQuery: false };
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
  return {
    phrases: phrases.slice(0, 8),
    synonyms: expandChineseEduSynonyms(clean),
    bigrams: Array.from(bgSet).slice(0, 24),
    isFormulaQuery: FORMULA_QUERY_RE.test(clean),
  };
}

function countTermOccurrences(haystack: string, needle: string, cap = 6): number {
  if (!needle || !haystack) return 0;
  let count = 0;
  let pos = 0;
  while (count < cap) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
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
 * M136: BM25 + Corpus IDF + Chinese K12 Synonym & Formula-Aware Search Engine over Agent Bucket documents.
 * Suppresses high-frequency boilerplate words ("练习/试卷/数学/年级") via IDF so distinctive curriculum
 * topics ("勾股定理", "韦达定理", "因式分解") rank cleanly at the top.
 */
export function searchBucketIndexRows(
  rows: readonly BucketIndexedFile[],
  query: string,
  options?: { folder?: BucketFolder | "all"; limit?: number; includeTrashed?: boolean },
): BucketSearchHit[] {
  const limit = Math.max(1, Math.min(40, options?.limit ?? 12));
  const folder = options?.folder ?? "all";
  const includeTrashed = Boolean(options?.includeTrashed);
  const { phrases, synonyms, bigrams, isFormulaQuery } = tokenizeQuery(query);
  if (phrases.length === 0 && bigrams.length === 0) return [];

  const eligible = rows.filter((row) => {
    if (!includeTrashed && row.status === "trashed") return false;
    if (folder !== "all" && row.folder !== folder) return false;
    return true;
  });
  if (eligible.length === 0) return [];

  // Precompute normalized fields and corpus document frequencies for IDF + BM25 length normalization
  const prepared = eligible.map((row) => {
    const titleLow = `${row.title || ""} ${row.file_name || ""}`.toLowerCase();
    const tags = Array.isArray(row.tags_json) ? row.tags_json.map(String) : [];
    const tagsLow = tags.join(" ").toLowerCase();
    const bodyText = String(row.extracted_text || row.preview_snippet || "");
    const bodyLow = bodyText.toLowerCase();
    const fullLow = `${titleLow}\n${tagsLow}\n${bodyLow}`;
    return { row, titleLow, tags, tagsLow, bodyText, bodyLow, fullLow, docLen: Math.max(20, bodyLow.length) };
  });

  const N = prepared.length;
  const avgDocLen = prepared.reduce((acc, d) => acc + d.docLen, 0) / Math.max(1, N);
  const df = new Map<string, number>();
  const allTerms = Array.from(new Set([...phrases, ...synonyms, ...bigrams]));
  for (const term of allTerms) {
    let count = 0;
    for (const d of prepared) {
      if (d.fullLow.includes(term)) count += 1;
    }
    df.set(term, count);
  }
  const idfOf = (term: string): number => {
    const nHit = df.get(term) ?? 0;
    // Standard Robertson/BM25 smoothed IDF: rare curriculum terms get ~2x-4x higher weight than boilerplate
    return Math.log(1 + (N - nHit + 0.5) / (nHit + 0.5)) + 0.35;
  };

  const k1 = 1.2;
  const b = 0.65;
  const bm25Tf = (tf: number, docLen: number): number => {
    if (tf <= 0) return 0;
    return (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * docLen) / Math.max(20, avgDocLen)));
  };

  const hits: BucketSearchHit[] = [];
  for (const doc of prepared) {
    const { row, titleLow, tags, tagsLow, bodyText, bodyLow, docLen } = doc;

    let score = 0;
    for (const ph of phrases) {
      const idf = idfOf(ph);
      if (titleLow.includes(ph)) score += 4.6 * idf;
      if (tagsLow.includes(ph)) score += 3.4 * idf;
      const tf = countTermOccurrences(bodyLow, ph, 6);
      if (tf > 0) score += 2.3 * idf * bm25Tf(tf, docLen);
    }

    // Synonym expansion (gentler weight so exact query terms always win ties)
    for (const syn of synonyms) {
      const idf = idfOf(syn);
      if (titleLow.includes(syn)) score += 2.4 * idf;
      else if (tagsLow.includes(syn)) score += 1.8 * idf;
      else if (bodyLow.includes(syn)) score += 1.1 * idf;
    }

    // IDF-weighted CJK bigram overlap handles compound unspaced Chinese queries
    if (bigrams.length > 0) {
      let weightedHit = 0;
      let totalIdf = 0;
      let rawHits = 0;
      for (const bg of bigrams) {
        const idf = idfOf(bg);
        totalIdf += idf;
        if (titleLow.includes(bg) || tagsLow.includes(bg)) {
          weightedHit += idf * 1.75;
          rawHits += 1;
        } else if (bodyLow.includes(bg)) {
          weightedHit += idf * 0.9;
          rawHits += 1;
        }
      }
      if (rawHits >= Math.min(2, bigrams.length)) {
        score += (weightedHit / Math.max(0.5, totalIdf)) * 5.2;
      }
    }

    if (score < 1.1) continue;

    // Formula-aware boost when teacher searches math/equation/geometry concepts
    const formulaCount = Number(row.formula_count || 0);
    if (isFormulaQuery && formulaCount > 0) {
      score += 1.2 * Math.min(2.2, Math.log2(1 + formulaCount));
    }

    // Pick best matching chunk if available
    const snippetPhrases = [...phrases, ...synonyms];
    let snippetSource = bodyText || row.preview_snippet || row.title;
    if (Array.isArray(row.chunks_json) && row.chunks_json.length > 0) {
      let bestChunk = row.chunks_json[0].text || "";
      let bestChunkScore = -1;
      for (const ch of row.chunks_json) {
        const cl = String(ch.text || "").toLowerCase();
        let cs = 0;
        for (const ph of phrases) if (cl.includes(ph)) cs += 3 * idfOf(ph);
        for (const syn of synonyms) if (cl.includes(syn)) cs += 1.5 * idfOf(syn);
        for (const bg of bigrams) if (cl.includes(bg)) cs += 0.45 * idfOf(bg);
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
      formula_count: formulaCount,
      tags,
      score: Math.round(score * 10) / 10,
      matched_snippet: extractBestSnippet(snippetSource, snippetPhrases, bigrams),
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
