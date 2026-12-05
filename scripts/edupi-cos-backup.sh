#!/usr/bin/env bash
# Daily automated Postgres (`edupi` schema) gzipped backup to Tencent Cloud Agent Bucket.
# Keeps last 14 daily backups under `backups/postgres/edupi-YYYY-MM-DD.sql.gz`.
# Zero secrets are printed to stdout/logs.
set -euo pipefail

COS_ENV="/srv/edupi-supabase/.cos.env"
test -f "$COS_ENV"
OWNER_WS="${EDUPI_OWNER_WS:-03993cf6-eb11-4039-a161-09060a5a2d85}"
DATE_TAG="$(TZ=Asia/Shanghai date '+%Y-%m-%d')"
TMP_FILE="$(mktemp /tmp/edupi-pg-backup-XXXXXX.sql.gz)"
trap 'rm -f "$TMP_FILE"' EXIT

docker exec supabase_db_edupi-desktop \
  pg_dump -U postgres -d postgres --schema=edupi --no-owner --no-privileges \
  | gzip -9 > "$TMP_FILE"

SIZE_BYTES="$(stat -c%s "$TMP_FILE")"
OBJ_KEY="backups/postgres/edupi-${DATE_TAG}.sql.gz"

python3 - "$COS_ENV" "$TMP_FILE" "$OBJ_KEY" "$SIZE_BYTES" "$OWNER_WS" <<'PY'
import datetime, hashlib, hmac, subprocess, sys, time, urllib.parse, urllib.request, xml.etree.ElementTree as ET

env_path, tmp_file, obj_key, size_b, owner_ws = sys.argv[1:6]
cfg = {}
with open(env_path, encoding="utf-8") as f:
    for ln in f:
        s = ln.strip()
        if "=" in s and not s.startswith("#"):
            k, v = s.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")

bucket = cfg["GLOBAL_S3_BUCKET"]
region = cfg.get("REGION", "ap-shanghai")
host = f"{bucket}.cos.{region}.myqcloud.com"
ak, sk = cfg["AWS_ACCESS_KEY_ID"], cfg["AWS_SECRET_ACCESS_KEY"]

def sign(method: str, path: str, qp: dict | None = None) -> str:
    qp = qp or {}
    now = int(time.time())
    kt = f"{now};{now + 300}"
    sign_key = hmac.new(sk.encode(), kt.encode(), hashlib.sha1).hexdigest()
    url_param_list = ";".join(sorted(k.lower() for k in qp))
    http_params = "&".join(
        f"{urllib.parse.quote(k.lower(), safe='')}={urllib.parse.quote(str(qp[k]), safe='')}"
        for k in sorted(qp, key=str.lower)
    )
    http_str = f"{method.lower()}\n{path}\n{http_params}\nhost={urllib.parse.quote(host, safe='')}\n"
    str_to_sign = f"sha1\n{kt}\n{hashlib.sha1(http_str.encode()).hexdigest()}\n"
    sig = hmac.new(sign_key.encode(), str_to_sign.encode(), hashlib.sha1).hexdigest()
    return (
        f"q-sign-algorithm=sha1&q-ak={ak}&q-sign-time={kt}&q-key-time={kt}"
        f"&q-header-list=host&q-url-param-list={url_param_list}&q-signature={sig}"
    )

with open(tmp_file, "rb") as fh:
    body = fh.read()
sha = hashlib.sha256(body).hexdigest()[:12]

path = "/" + obj_key.lstrip("/")
req = urllib.request.Request(
    f"https://{host}{path}",
    data=body,
    method="PUT",
    headers={
        "Authorization": sign("PUT", path),
        "Host": host,
        "Content-Type": "application/gzip",
    },
)
with urllib.request.urlopen(req, timeout=60) as resp:
    assert 200 <= resp.status < 300, f"COS backup PUT failed: {resp.status}"

# Prune backups older than 14 days
qp = {"prefix": "backups/postgres/edupi-", "max-keys": "100"}
qs = "&".join(f"{k}={urllib.parse.quote(v, safe='')}" for k, v in qp.items())
lreq = urllib.request.Request(
    f"https://{host}/?{qs}",
    method="GET",
    headers={"Authorization": sign("GET", "/", qp), "Host": host},
)
pruned = 0
try:
    lbody = urllib.request.urlopen(lreq, timeout=20).read()
    root = ET.fromstring(lbody)
    ns = ""
    if root.tag.startswith("{"):
        ns = root.tag.split("}")[0] + "}"
    keys = sorted(el.text for el in root.findall(f".//{ns}Key") if el.text)
    if len(keys) > 14:
        for old_k in keys[:-14]:
            dp = "/" + old_k.lstrip("/")
            dreq = urllib.request.Request(
                f"https://{host}{dp}",
                method="DELETE",
                headers={"Authorization": sign("DELETE", dp), "Host": host},
            )
            urllib.request.urlopen(dreq, timeout=15).read()
            pruned += 1
except Exception:
    pass

# Record latest backup metadata in edupi.bucket_spaces
sql = (
    f"UPDATE edupi.bucket_spaces SET "
    f"last_backup_at = now(), "
    f"last_backup_key = '{obj_key}', "
    f"last_backup_bytes = {int(size_b)}, "
    f"updated_at = now() "
    f"WHERE workspace_id = '{owner_ws}'::uuid;"
)
subprocess.run(
    ["docker", "exec", "supabase_db_edupi-desktop", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql],
    check=True,
    capture_output=True,
)
print(f"EDUPI_COS_BACKUP_OK key={obj_key} bytes={size_b} sha12={sha} pruned={pruned}")
PY
