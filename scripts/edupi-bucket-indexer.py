#!/usr/bin/env python3
"""EduPi Agent Bucket Space Initializer, Dedupe & Full-Text/Formula Indexer (M73).

Runs directly on WorkClaw server (or invoked remotely via SSH).
Responsibilities:
  1. Ensures top-level COS Space directories (`edupi-ws-<id>/{materials,deliverables,recordings,studios,zhixue,trash}/` + `backups/postgres/`).
  2. Indexes all `storage.objects` in `edupi-materials` into `edupi.bucket_file_index`:
     - Computes exact SHA-256 hash & flags duplicate objects (saving metrics).
     - Extracts clean searchable text (using OMML->LaTeX extractor for `.docx`, `pypdf`/`pdftotext` for `.pdf`).
     - Splits long documents into overlapping searchable chunks + extracts teaching topic tags.
  3. Archives versioned snapshots of `edupi.classroom_studios` JSONs into `edupi-ws-<id>/studios/<YYYY-MM-DD>/` in Agent Bucket.
  4. Never prints real student names or secrets to stdout/stderr.

Usage:
  python3 /srv/edupi-doc-studio/edupi-bucket-indexer.py [--workspace <uuid>] [--snapshot-studios]
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

COS_ENV_PATH = "/srv/edupi-supabase/.cos.env"
STORAGE_BASE = "http://127.0.0.1:55321"
DOC_STUDIO_DIR = "/srv/edupi-doc-studio"
DEFAULT_OWNER_WS = "03993cf6-eb11-4039-a161-09060a5a2d85"

TOPIC_KEYWORDS = [
    "一元一次方程", "去分母", "去括号", "移项", "合并同类项", "二元一次方程", "不等式",
    "有理数", "绝对值", "相反数", "科学记数法", "整式", "多项式", "因式分解", "分式",
    "二次根式", "几何", "三视图", "展开图", "线段", "角", "相交线", "平行线", "三角形",
    "全等", "相似", "勾股定理", "四边形", "圆", "函数", "一次函数", "二次函数", "反比例函数",
    "概率", "统计", "应用题", "行程问题", "工程问题", "利润问题", "动点问题", "数轴",
    "随堂小练", "导学案", "同步练习", "单元测试", "期中", "期末", "月考", "错题", "分层作业",
    "家长会", "教案", "学情", "智学网", "座位", "值日", "评语", "积分",
]


def load_cos_env() -> dict[str, str]:
    cfg: dict[str, str] = {}
    if not os.path.exists(COS_ENV_PATH):
        return cfg
    with open(COS_ENV_PATH, encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if "=" in s and not s.startswith("#"):
                k, v = s.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    return cfg


def load_edge_env() -> dict[str, str]:
    out = subprocess.check_output(
        [
            "docker", "inspect", "supabase_edge_runtime_edupi-desktop",
            "--format", "{{range .Config.Env}}{{println .}}{{end}}",
        ],
        text=True,
        timeout=15,
    )
    res: dict[str, str] = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            res[k] = v
    return res


def psql(sql: str, input_sql: str | None = None) -> str:
    cmd = [
        "docker", "exec",
        *(["-i"] if input_sql is not None else []),
        "supabase_db_edupi-desktop",
        "psql", "-U", "postgres", "-d", "postgres",
        "-v", "ON_ERROR_STOP=1", "-At",
    ]
    if input_sql is None:
        cmd.extend(["-c", sql])
    p = subprocess.run(cmd, input=input_sql, text=True, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"psql failed: {p.stderr.strip()[:400]}")
    return p.stdout.strip()


def cos_put(cos_cfg: dict[str, str], object_path: str, body: bytes, ctype: str = "application/octet-stream") -> int:
    bucket = cos_cfg["GLOBAL_S3_BUCKET"]
    region = cos_cfg.get("REGION", "ap-shanghai")
    host = f"{bucket}.cos.{region}.myqcloud.com"
    ak = cos_cfg["AWS_ACCESS_KEY_ID"]
    sk = cos_cfg["AWS_SECRET_ACCESS_KEY"]
    path = "/" + object_path.lstrip("/")
    now = int(time.time())
    kt = f"{now};{now + 180}"
    sign_key = hmac.new(sk.encode(), kt.encode(), hashlib.sha1).hexdigest()
    http_str = f"put\n{path}\n\nhost={urllib.parse.quote(host, safe='')}\n"
    str_to_sign = f"sha1\n{kt}\n{hashlib.sha1(http_str.encode()).hexdigest()}\n"
    sig = hmac.new(sign_key.encode(), str_to_sign.encode(), hashlib.sha1).hexdigest()
    auth = (
        f"q-sign-algorithm=sha1&q-ak={ak}&q-sign-time={kt}&q-key-time={kt}"
        f"&q-header-list=host&q-url-param-list=&q-signature={sig}"
    )
    req = urllib.request.Request(
        f"https://{host}{path}",
        data=body,
        method="PUT",
        headers={"Authorization": auth, "Host": host, "Content-Type": ctype},
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def workspace_space_id(ws_id: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9]", "", ws_id).lower()
    return f"edupi-ws-{clean[:8] or 'default'}"


def infer_folder(storage_key: str, mime: str, title: str) -> str:
    kl = storage_key.lower()
    ml = mime.lower()
    tl = title.lower()
    if "/trash/" in kl:
        return "trash"
    if "/studios/" in kl:
        return "studios"
    if "/zhixue/" in kl or "智学网" in tl:
        return "zhixue"
    if ml.startswith("audio/") or kl.endswith((".m4a", ".mp3", ".wav")) or "recording" in kl:
        return "recordings"
    if "/mat-gen-" in kl or "/generated/" in kl or "/deliverables/" in kl:
        return "deliverables"
    return "materials"


def _load_latex_wf():
    if DOC_STUDIO_DIR not in sys.path:
        sys.path.insert(0, DOC_STUDIO_DIR)
    try:
        import edupi_latex_workflow  # type: ignore
        return edupi_latex_workflow
    except Exception:
        return None


def extract_text_and_formulas(raw: bytes, ext: str, mime: str, latex_wf: Any) -> tuple[str, int, int | None]:
    el = ext.lower().lstrip(".")
    formula_count = 0
    page_count: int | None = None

    if el == "docx" or "wordprocessingml" in mime:
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                doc_xml = zf.read("word/document.xml")
            from lxml import etree  # type: ignore
            root = etree.fromstring(doc_xml)
            m_ns = "http://schemas.openxmlformats.org/officeDocument/2006/math"
            w_ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            mc_ns = "http://schemas.openxmlformats.org/markup-compatibility/2006"
            formula_count = len(root.xpath(".//m:oMath[not(ancestor::mc:Fallback)]", namespaces={"m": m_ns, "mc": mc_ns}))
            lines: list[str] = []
            for p_el in root.iter(f"{{{w_ns}}}p"):
                if latex_wf is not None and hasattr(latex_wf, "extract_paragraph_text_with_latex"):
                    txt = str(latex_wf.extract_paragraph_text_with_latex(p_el) or "").strip()
                else:
                    # Fallback safe XML text skipping mc:Fallback
                    buf: list[str] = []
                    for node in p_el.iter():
                        tag = etree.QName(node).localname if isinstance(node.tag, str) else ""
                        if tag in ("t",) and node.text:
                            anc = [etree.QName(a).localname for a in node.iterancestors() if isinstance(a.tag, str)]
                            if "Fallback" not in anc:
                                buf.append(node.text)
                    txt = "".join(buf).strip()
                if txt:
                    lines.append(txt)
            return "\n".join(lines)[:40000], formula_count, page_count
        except Exception:
            return "", 0, None

    if el == "pdf" or "application/pdf" in mime:
        # Try pypdf first, then pdftotext
        try:
            from pypdf import PdfReader  # type: ignore
            reader = PdfReader(io.BytesIO(raw))
            page_count = len(reader.pages)
            txts = [(pg.extract_text() or "").strip() for pg in reader.pages[:25]]
            combined = "\n".join(t for t in txts if t)
            if combined:
                return combined[:40000], formula_count, page_count
        except Exception:
            pass
        try:
            p = subprocess.run(["pdftotext", "-", "-"], input=raw, capture_output=True, timeout=15)
            if p.returncode == 0 and p.stdout:
                return p.stdout.decode("utf-8", errors="replace").strip()[:40000], formula_count, page_count
        except Exception:
            pass
        return "", 0, page_count

    if el in ("txt", "md", "csv", "json", "tex") or mime.startswith("text/"):
        return raw.decode("utf-8", errors="replace").strip()[:40000], 0, None

    return "", 0, None


def make_chunks(text: str, max_len: int = 420, max_chunks: int = 18) -> list[dict[str, Any]]:
    clean = re.sub(r"\n{3,}", "\n\n", text.strip())
    if not clean:
        return []
    paras = [p.strip() for p in re.split(r"\n+", clean) if p.strip()]
    chunks: list[dict[str, Any]] = []
    cur = ""
    for p in paras:
        if len(cur) + len(p) + 1 <= max_len:
            cur = f"{cur}\n{p}" if cur else p
        else:
            if cur:
                chunks.append({"idx": len(chunks), "text": cur})
                if len(chunks) >= max_chunks:
                    break
            cur = p[:max_len]
    if cur and len(chunks) < max_chunks:
        chunks.append({"idx": len(chunks), "text": cur})
    return chunks


def extract_tags(title: str, file_name: str, text: str) -> list[str]:
    hay = f"{title} {file_name} {text[:3500]}"
    found = [kw for kw in TOPIC_KEYWORDS if kw in hay]
    return found[:10]


def sanitize_pg_text(v: str) -> str:
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]", "", v or "")


def sql_s(v: str) -> str:
    return "'" + sanitize_pg_text(v).replace("'", "''") + "'"


def sql_dollar_text(v: str) -> str:
    clean = sanitize_pg_text(v)
    while True:
        tag = f"$t_{secrets.token_hex(5)}$"
        if tag not in clean:
            return f"{tag}{clean}{tag}"


def sql_dollar_json(v: Any) -> str:
    raw = sanitize_pg_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    raw = raw.replace("\\u0000", "")
    while True:
        tag = f"$j_{secrets.token_hex(5)}$"
        if tag not in raw:
            return f"{tag}{raw}{tag}::jsonb"


_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def list_all_workspace_ids() -> list[str]:
    raw = psql(
        "SELECT coalesce(json_agg(id::text ORDER BY created_at ASC), '[]'::json)::text "
        "FROM edupi.workspaces;"
    )
    rows = json.loads(raw or "[]")
    return [str(r).strip() for r in rows if _UUID_RE.match(str(r or "").strip())]


def index_one_workspace(
    ws_id: str,
    cos_cfg: dict[str, str],
    svc_key: str,
    *,
    snapshot_studios: bool = False,
    force: bool = False,
    init_shared_backups: bool = False,
    latex_wf: Any = None,
) -> dict[str, Any]:
    if not _UUID_RE.match(ws_id):
        raise ValueError(f"invalid workspace uuid: {ws_id!r}")
    space_id = workspace_space_id(ws_id)

    # 1. Initialize native top-level COS Space directory tree (strictly per-workspace prefix)
    space_dir_ok = False
    if cos_cfg.get("GLOBAL_S3_BUCKET") and cos_cfg.get("AWS_ACCESS_KEY_ID"):
        dirs = [
            f"{space_id}/",
            f"{space_id}/materials/",
            f"{space_id}/deliverables/",
            f"{space_id}/recordings/",
            f"{space_id}/studios/",
            f"{space_id}/zhixue/",
            f"{space_id}/trash/",
        ]
        if init_shared_backups:
            dirs.extend(["backups/", "backups/postgres/"])
        statuses = [cos_put(cos_cfg, d, b"", "application/x-directory") for d in dirs]
        space_dir_ok = all(200 <= s < 300 for s in statuses)
        print(f"[SPACE] {space_id} dirs={len(dirs)} ok={space_dir_ok}", flush=True)

    # 2. Load artifact/material titles mapped by storage_object_key
    art_json = psql(
        f"SELECT coalesce(json_agg(json_build_object('key', storage_object_key, 'title', title, 'path', relative_path)), '[]'::json)::text "
        f"FROM edupi.artifacts WHERE workspace_id = {sql_s(ws_id)}::uuid AND storage_object_key IS NOT NULL;"
    )
    title_by_key: dict[str, tuple[str, str]] = {}
    for row in json.loads(art_json or "[]"):
        k = str(row.get("key") or "")
        if k:
            title_by_key[k] = (str(row.get("title") or ""), os.path.basename(str(row.get("path") or k)))

    # 3. Load all storage.objects belonging to this workspace
    objs_json = psql(
        f"SELECT coalesce(json_agg(json_build_object("
        f"'name', name, "
        f"'mime', coalesce(metadata->>'mimetype','application/octet-stream'), "
        f"'size', coalesce((metadata->>'size')::bigint, 0), "
        f"'updated_at', updated_at::text"
        f") ORDER BY created_at ASC), '[]'::json)::text "
        f"FROM storage.objects WHERE bucket_id = 'edupi-materials' AND name LIKE {sql_s(ws_id + '/%')};"
    )
    objs = json.loads(objs_json or "[]")

    # Fetch existing indexed keys to avoid redundant downloads unless --force
    existing_json = psql(
        f"SELECT coalesce(json_object_agg(storage_key, json_build_object('sha256', sha256, 'size', size_bytes, 'formula_count', formula_count)), '{{}}'::json)::text "
        f"FROM edupi.bucket_file_index WHERE workspace_id = {sql_s(ws_id)}::uuid;"
    )
    existing_map = json.loads(existing_json or "{}")

    seen_sha_first_key: dict[str, str] = {}
    indexed_cnt = 0
    skipped_cnt = 0
    total_formulas = 0

    to_fetch: list[tuple[int, dict[str, Any], str, str, str, str, str, str, int]] = []
    prepared_meta: list[tuple[dict[str, Any], str, str, str, str, str, str, int, bool]] = []
    for idx, obj in enumerate(objs):
        key = str(obj["name"])
        mime = str(obj["mime"])
        size_b = int(obj["size"] or 0)
        ttl_hint, fname_hint = title_by_key.get(key, ("", os.path.basename(key)))
        fname = fname_hint or os.path.basename(key)
        ext = os.path.splitext(fname)[1].lstrip(".").lower() or os.path.splitext(key)[1].lstrip(".").lower()
        title = ttl_hint or fname
        folder = infer_folder(key, mime, title)
        obj_id = "bfi_" + hashlib.sha1(f"{ws_id}:{key}".encode()).hexdigest()[:16]
        prev = existing_map.get(key)
        skip = bool(not force and prev and prev.get("sha256") and int(prev.get("size") or 0) == size_b)
        prepared_meta.append((obj, key, mime, fname, ext, title, folder, size_b, skip))
        if not skip and 0 < size_b <= 15 * 1024 * 1024:
            to_fetch.append((idx, obj, key, mime, fname, ext, title, obj_id, size_b))

    print(f"[INDEX] ws={ws_id[:8]} total={len(objs)} to_fetch={len(to_fetch)} workers=6", flush=True)

    def _fetch_one(item: tuple[int, dict[str, Any], str, str, str, str, str, str, int]) -> tuple[int, str, str, int, int | None]:
        idx, _obj, key, mime, _fname, ext, _title, _obj_id, _size_b = item
        try:
            enc_key = urllib.parse.quote(key, safe="/")
            req = urllib.request.Request(
                f"{STORAGE_BASE}/storage/v1/object/authenticated/edupi-materials/{enc_key}",
                headers={"apikey": svc_key, "Authorization": f"Bearer {svc_key}"},
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = resp.read()
            sha = hashlib.sha256(raw).hexdigest()
            text, f_cnt, p_cnt = "", 0, None
            if not mime.startswith(("audio/", "image/", "video/")):
                text, f_cnt, p_cnt = extract_text_and_formulas(raw, ext, mime, latex_wf)
            return idx, sha, text, f_cnt, p_cnt
        except Exception:
            return idx, "", "", 0, None

    fetched_map: dict[int, tuple[str, str, int, int | None]] = {}
    if to_fetch:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(_fetch_one, it) for it in to_fetch]
            done_n = 0
            for fut in as_completed(futs):
                idx, sha, text, f_cnt, p_cnt = fut.result()
                fetched_map[idx] = (sha, text, f_cnt, p_cnt)
                done_n += 1
                if done_n % 20 == 0 or done_n == len(to_fetch):
                    print(f"[INDEX] fetched {done_n}/{len(to_fetch)}", flush=True)

    stmts = ["BEGIN;"]
    for idx, (_obj, key, mime, fname, ext, title, folder, size_b, skip) in enumerate(prepared_meta):
        obj_id = "bfi_" + hashlib.sha1(f"{ws_id}:{key}".encode()).hexdigest()[:16]
        prev = existing_map.get(key)
        if skip and prev:
            sha = str(prev["sha256"])
            is_dup = sha in seen_sha_first_key
            if not is_dup:
                seen_sha_first_key[sha] = key
            skipped_cnt += 1
            continue

        sha, text, f_cnt, p_cnt = fetched_map.get(idx, ("", "", 0, None))

        is_dup = bool(sha and sha in seen_sha_first_key)
        dup_of = seen_sha_first_key.get(sha) if is_dup else None
        if sha and not is_dup:
            seen_sha_first_key[sha] = key

        chunks = make_chunks(text)
        tags = extract_tags(title, fname, text)
        snippet = re.sub(r"\s+", " ", text).strip()[:220]
        total_formulas += f_cnt
        indexed_cnt += 1

        stmts.append(
            f"""
INSERT INTO edupi.bucket_file_index (
  object_id, workspace_id, space_id, folder, title, file_name, storage_key, ext, mime_type,
  size_bytes, sha256, is_duplicate, duplicate_of_key, formula_count, page_count, status,
  tags_json, preview_snippet, extracted_text, chunk_count, chunks_json, indexed_at, updated_at
) VALUES (
  {sql_s(obj_id)}, {sql_s(ws_id)}::uuid, {sql_s(space_id)}, {sql_s(folder)},
  {sql_dollar_text(title[:160])}, {sql_dollar_text(fname[:160])}, {sql_dollar_text(key)},
  {sql_s(ext[:16])}, {sql_s(mime[:100])}, {size_b}, {sql_s(sha)},
  {'true' if is_dup else 'false'}, {sql_dollar_text(dup_of) if dup_of else 'NULL'},
  {f_cnt}, {str(p_cnt) if p_cnt is not None else 'NULL'}, 'active',
  {sql_dollar_json(tags)}, {sql_dollar_text(snippet)}, {sql_dollar_text(text)},
  {len(chunks)}, {sql_dollar_json(chunks)}, now(), now()
)
ON CONFLICT (workspace_id, storage_key) DO UPDATE SET
  title = EXCLUDED.title,
  file_name = EXCLUDED.file_name,
  ext = EXCLUDED.ext,
  mime_type = EXCLUDED.mime_type,
  size_bytes = EXCLUDED.size_bytes,
  sha256 = CASE WHEN EXCLUDED.sha256 <> '' THEN EXCLUDED.sha256 ELSE edupi.bucket_file_index.sha256 END,
  is_duplicate = EXCLUDED.is_duplicate,
  duplicate_of_key = EXCLUDED.duplicate_of_key,
  formula_count = EXCLUDED.formula_count,
  page_count = EXCLUDED.page_count,
  tags_json = EXCLUDED.tags_json,
  preview_snippet = EXCLUDED.preview_snippet,
  extracted_text = EXCLUDED.extracted_text,
  chunk_count = EXCLUDED.chunk_count,
  chunks_json = EXCLUDED.chunks_json,
  indexed_at = now(),
  updated_at = now();
""".strip()
        )

    # 4. Snapshot classroom_studios JSONs into COS Space (zero names printed!)
    snap_ok_cnt = 0
    if snapshot_studios and space_dir_ok:
        today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d")
        st_rows = json.loads(
            psql(
                f"SELECT coalesce(json_agg(json_build_object('class_name', class_name, 'kind', kind, 'revision', revision, 'state_json', state_json)), '[]'::json)::text "
                f"FROM edupi.classroom_studios WHERE workspace_id = {sql_s(ws_id)}::uuid;"
            )
            or "[]"
        )
        for sr in st_rows:
            kind = re.sub(r"[^a-z0-9_]", "", str(sr.get("kind") or "studio"))
            rev = int(sr.get("revision") or 1)
            cls_hash = hashlib.sha1(str(sr.get("class_name") or "").encode()).hexdigest()[:6]
            cos_key = f"{space_id}/studios/{today}/{cls_hash}-{kind}-r{rev}.json"
            payload = json.dumps(sr.get("state_json") or {}, ensure_ascii=False).encode("utf-8")
            st_code = cos_put(cos_cfg, cos_key, payload, "application/json")
            if 200 <= st_code < 300:
                snap_ok_cnt += 1

    # 5. Recompute bucket_spaces summary counters directly in SQL
    stmts.append(
        f"""
INSERT INTO edupi.bucket_spaces (
  workspace_id, space_id, bucket_name, region, native_space_dir_ready, native_quota_api_supported,
  last_indexed_at, last_studio_snapshot_at, updated_at
) VALUES (
  {sql_s(ws_id)}::uuid,
  {sql_s(space_id)},
  {sql_s(cos_cfg.get('GLOBAL_S3_BUCKET', '6564-edupi-d8geoqfscac30a9f4-1304959796'))},
  {sql_s(cos_cfg.get('REGION', 'ap-shanghai'))},
  {'true' if space_dir_ok else 'false'},
  false,
  now(),
  {'now()' if snap_ok_cnt > 0 else 'NULL'},
  now()
)
ON CONFLICT (workspace_id) DO UPDATE SET
  native_space_dir_ready = EXCLUDED.native_space_dir_ready,
  last_indexed_at = now(),
  last_studio_snapshot_at = COALESCE(EXCLUDED.last_studio_snapshot_at, edupi.bucket_spaces.last_studio_snapshot_at),
  updated_at = now();

WITH agg AS (
  SELECT
    coalesce(sum(size_bytes), 0) AS used_b,
    count(*) FILTER (WHERE status = 'active') AS active_c,
    count(*) FILTER (WHERE status = 'trashed') AS trashed_c,
    count(*) FILTER (WHERE is_duplicate) AS dup_c
  FROM edupi.bucket_file_index
  WHERE workspace_id = {sql_s(ws_id)}::uuid
),
uniq AS (
  SELECT coalesce(sum(max_sz), 0) AS uniq_b
  FROM (
    SELECT CASE WHEN sha256 <> '' THEN sha256 ELSE object_id END AS dk, max(size_bytes) AS max_sz
    FROM edupi.bucket_file_index
    WHERE workspace_id = {sql_s(ws_id)}::uuid
    GROUP BY 1
  ) sub
)
UPDATE edupi.bucket_spaces bs SET
  used_bytes = agg.used_b,
  unique_bytes = uniq.uniq_b,
  dedupe_saved_bytes = GREATEST(0, agg.used_b - uniq.uniq_b),
  active_file_count = agg.active_c,
  trashed_file_count = agg.trashed_c,
  duplicate_file_count = agg.dup_c,
  updated_at = now()
FROM agg, uniq
WHERE bs.workspace_id = {sql_s(ws_id)}::uuid;
""".strip()
    )
    stmts.append("COMMIT;")
    psql("", input_sql="\n".join(stmts) + "\n")

    summary = psql(
        f"SELECT space_id || '|active=' || active_file_count || '|trashed=' || trashed_file_count "
        f"|| '|dups=' || duplicate_file_count || '|used=' || used_bytes || '|saved=' || dedupe_saved_bytes "
        f"FROM edupi.bucket_spaces WHERE workspace_id = {sql_s(ws_id)}::uuid;"
    )
    print(f"BUCKET_INDEX_OK | ws={ws_id} | indexed={indexed_cnt} skipped={skipped_cnt} formulas={total_formulas} studio_snaps={snap_ok_cnt} | {summary}", flush=True)
    return {
        "workspace_id": ws_id,
        "indexed": indexed_cnt,
        "skipped": skipped_cnt,
        "formulas": total_formulas,
        "studio_snaps": snap_ok_cnt,
        "summary": summary,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Index Agent Bucket Space objects into Postgres.")
    parser.add_argument("--workspace", default=DEFAULT_OWNER_WS)
    parser.add_argument("--all-workspaces", action="store_true", help="Iterate all rows in edupi.workspaces with strict isolation")
    parser.add_argument("--snapshot-studios", action="store_true")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    cos_cfg = load_cos_env()
    edge_env = load_edge_env()
    svc_key = edge_env.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not svc_key:
        print("ERROR: missing SUPABASE_SERVICE_ROLE_KEY", file=sys.stderr)
        return 1

    latex_wf = _load_latex_wf()
    if args.all_workspaces:
        ws_ids = list_all_workspace_ids()
        ok_cnt = 0
        fail_cnt = 0
        for i, ws_id in enumerate(ws_ids):
            try:
                index_one_workspace(
                    ws_id,
                    cos_cfg,
                    svc_key,
                    snapshot_studios=args.snapshot_studios,
                    force=args.force,
                    init_shared_backups=(i == 0),
                    latex_wf=latex_wf,
                )
                ok_cnt += 1
            except Exception as exc:
                fail_cnt += 1
                print(f"BUCKET_INDEX_ERR | ws={ws_id} | err={exc}", file=sys.stderr, flush=True)
        print(f"BUCKET_INDEX_ALL_DONE | total={len(ws_ids)} ok={ok_cnt} failed={fail_cnt}", flush=True)
        return 0 if fail_cnt == 0 else 1

    index_one_workspace(
        args.workspace,
        cos_cfg,
        svc_key,
        snapshot_studios=args.snapshot_studios,
        force=args.force,
        init_shared_backups=True,
        latex_wf=latex_wf,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
