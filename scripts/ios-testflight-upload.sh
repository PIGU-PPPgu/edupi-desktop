#!/usr/bin/env bash
# M123: Sanctioned iOS Release Archive, 3-Target Verification & Unattended TestFlight Upload Script
# Supports official Apple App Store Connect API Key (.p8) so unattended / lock-screen uploads
# work cleanly via `xcodebuild -exportArchive -authenticationKeyPath ...` without touching macOS Keychain.
#
# Usage:
#   ./scripts/ios-testflight-upload.sh --check-auth
#   ./scripts/ios-testflight-upload.sh --dry-run
#   ./scripts/ios-testflight-upload.sh --archive-only
#   ./scripts/ios-testflight-upload.sh                # full archive + verify + upload to TestFlight
#   ./scripts/ios-testflight-upload.sh --init-template

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
MOBILE_DIR="${ROOT_DIR}/mobile"
APP_JSON="${MOBILE_DIR}/app.json"

MODE="upload"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --check-auth) MODE="check-auth" ;;
    --dry-run) MODE="dry-run" ;;
    --archive-only) MODE="archive-only" ;;
    --init-template) MODE="init-template" ;;
    -h|--help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
  shift
done

if [ ! -f "$APP_JSON" ]; then
  echo "ERROR: mobile/app.json not found at $APP_JSON" >&2
  exit 1
fi

# Parse version, buildNumber and appleTeamId from mobile/app.json
eval "$(node -e '
const fs = require("fs");
const app = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const ver = String(app?.expo?.version || "1.0.0").trim();
const bld = String(app?.expo?.ios?.buildNumber || "").trim();
const team = String(app?.expo?.ios?.appleTeamId || "").trim();
console.log(`APP_VERSION=${JSON.stringify(ver)}`);
console.log(`APP_BUILD=${JSON.stringify(bld)}`);
console.log(`APPLE_TEAM_ID=${JSON.stringify(team)}`);
' "$APP_JSON")"

if [ -z "$APP_BUILD" ]; then
  echo "ERROR: expo.ios.buildNumber is missing in $APP_JSON" >&2
  exit 1
fi

# Load optional local chmod-600 ASC config if present (NEVER stored in repo!)
ASC_CONFIG_FILE="${ASC_CONFIG_FILE:-${HOME}/.config/edupi/asc-api.env}"
if [ -f "$ASC_CONFIG_FILE" ]; then
  FILE_PERM="$(stat -f '%Lp' "$ASC_CONFIG_FILE" 2>/dev/null || stat -c '%a' "$ASC_CONFIG_FILE" 2>/dev/null || echo '')"
  if [ -n "$FILE_PERM" ] && [ "$FILE_PERM" != "600" ] && [ "$FILE_PERM" != "400" ]; then
    echo "WARN: $ASC_CONFIG_FILE permissions are $FILE_PERM (recommend: chmod 600 $ASC_CONFIG_FILE)" >&2
  fi
  # Parse strictly key=value lines for ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_PATH (no arbitrary shell exec)
  while IFS='=' read -r raw_k raw_v || [ -n "$raw_k" ]; do
    k="$(printf '%s' "$raw_k" | tr -d '[:space:]')"
    case "$k" in
      ASC_KEY_ID|ASC_ISSUER_ID|ASC_KEY_PATH)
        v="$(printf '%s' "$raw_v" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
        v="${v/#\~/$HOME}"
        if [ -z "${!k:-}" ] && [ -n "$v" ]; then
          printf -v "$k" '%s' "$v"
        fi
        ;;
    esac
  done < "$ASC_CONFIG_FILE"
fi

# Auto-discover AuthKey_<KEYID>.p8 in Apple's standard private_keys folders if ASC_KEY_PATH unset
if [ -z "${ASC_KEY_PATH:-}" ]; then
  for dir in "${HOME}/.appstoreconnect/private_keys" "${HOME}/.private_keys"; do
    if [ -d "$dir" ]; then
      if [ -n "${ASC_KEY_ID:-}" ] && [ -f "${dir}/AuthKey_${ASC_KEY_ID}.p8" ]; then
        ASC_KEY_PATH="${dir}/AuthKey_${ASC_KEY_ID}.p8"
        break
      fi
      first_p8="$(find "$dir" -maxdepth 1 -type f -name 'AuthKey_*.p8' 2>/dev/null | sort | head -n 1 || true)"
      if [ -n "$first_p8" ]; then
        ASC_KEY_PATH="$first_p8"
        break
      fi
    fi
  done
fi

# Derive ASC_KEY_ID from AuthKey_<KEYID>.p8 filename if not explicitly provided
if [ -z "${ASC_KEY_ID:-}" ] && [ -n "${ASC_KEY_PATH:-}" ]; then
  base_p8="$(basename "$ASC_KEY_PATH")"
  if [[ "$base_p8" =~ ^AuthKey_([A-Za-z0-9]+)\.p8$ ]]; then
    ASC_KEY_ID="${BASH_REMATCH[1]}"
  fi
fi

AUTH_MODE="xcode_account_fallback"
AUTH_ISSUES=()
if [ -n "${ASC_KEY_PATH:-}" ] || [ -n "${ASC_KEY_ID:-}" ] || [ -n "${ASC_ISSUER_ID:-}" ]; then
  if [ -z "${ASC_KEY_PATH:-}" ] || [ ! -f "${ASC_KEY_PATH}" ]; then
    AUTH_ISSUES+=("missing_p8_file")
  fi
  if [ -z "${ASC_KEY_ID:-}" ]; then
    AUTH_ISSUES+=("missing_key_id")
  fi
  if [ -z "${ASC_ISSUER_ID:-}" ]; then
    AUTH_ISSUES+=("missing_issuer_id")
  fi
  if [ "${#AUTH_ISSUES[@]}" -eq 0 ]; then
    AUTH_MODE="asc_api_key"
  fi
fi

mask_id() {
  local raw="$1"
  local len="${#raw}"
  if [ "$len" -le 4 ]; then
    printf '%s' "****"
  else
    printf '%s***%s' "${raw:0:2}" "${raw:len-2:2}"
  fi
}

print_setup_guide() {
  cat <<'GUIDE'
=== Apple App Store Connect API Key (.p8) 一次性配置指引 ===
1. 登录 App Store Connect -> 用户和访问 -> 集成 -> App Store Connect API -> 生成 API 密钥
   - 名称：EduPi Release Bot
   - 权限：App 管理（App Manager）或 管理员（Admin）
   - 下载 AuthKey_<KEYID>.p8，并记下页面顶部的 Issuer ID（UUID 格式）与 Key ID。
2. 在本机执行以下命令（仅保存在您的本机用户目录，绝不入库）：
   mkdir -p ~/.appstoreconnect/private_keys ~/.config/edupi
   chmod 700 ~/.appstoreconnect/private_keys ~/.config/edupi
   mv ~/Downloads/AuthKey_<KEYID>.p8 ~/.appstoreconnect/private_keys/
   chmod 600 ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8
   cat > ~/.config/edupi/asc-api.env <<'EOF'
   ASC_KEY_ID=<您的KEYID>
   ASC_ISSUER_ID=<您的ISSUER_UUID>
   EOF
   chmod 600 ~/.config/edupi/asc-api.env
3. 预检验证：
   ./scripts/ios-testflight-upload.sh --check-auth
GUIDE
}

if [ "$MODE" = "init-template" ]; then
  print_setup_guide
  exit 0
fi

echo "APP_VERSION=${APP_VERSION}"
echo "APP_BUILD=${APP_BUILD}"
echo "APPLE_TEAM_ID=${APPLE_TEAM_ID}"
echo "AUTH_MODE=${AUTH_MODE}"
if [ "$AUTH_MODE" = "asc_api_key" ]; then
  echo "ASC_KEY_ID_MASKED=$(mask_id "$ASC_KEY_ID")"
  echo "ASC_ISSUER_ID_MASKED=$(mask_id "$ASC_ISSUER_ID")"
  echo "ASC_KEY_BASENAME=$(basename "$ASC_KEY_PATH")"
elif [ "${#AUTH_ISSUES[@]}" -gt 0 ]; then
  echo "AUTH_PARTIAL_ISSUES=${AUTH_ISSUES[*]}"
fi

if [ "$MODE" = "check-auth" ]; then
  if [ "$AUTH_MODE" != "asc_api_key" ]; then
    echo ""
    print_setup_guide
  else
    echo "UNATTENDED_TESTFLIGHT_READY=true"
  fi
  exit 0
fi

AUTH_ARGS=()
if [ "$AUTH_MODE" = "asc_api_key" ]; then
  AUTH_ARGS=(
    -authenticationKeyPath "$ASC_KEY_PATH"
    -authenticationKeyID "$ASC_KEY_ID"
    -authenticationKeyIssuerID "$ASC_ISSUER_ID"
  )
fi

if [ "$MODE" = "dry-run" ]; then
  echo "DRY_RUN_ARCHIVE_SCHEME=EduPi"
  echo "DRY_RUN_CONFIGURATION=Release"
  if [ "$AUTH_MODE" = "asc_api_key" ]; then
    echo "DRY_RUN_EXPORT_AUTH=api_key_flags_enabled"
  else
    echo "DRY_RUN_EXPORT_AUTH=xcode_account_fallback"
  fi
  exit 0
fi

OUT_DIR="/tmp/edupi-tf-archive-b${APP_BUILD}"
cleanup() {
  rm -rf "${MOBILE_DIR}/ios" "${OUT_DIR}"
}
trap cleanup EXIT

rm -rf "${OUT_DIR}" "${MOBILE_DIR}/ios"
mkdir -p "${OUT_DIR}"

cd "${MOBILE_DIR}"
npx expo prebuild --platform ios --clean --no-install
cd "${MOBILE_DIR}/ios"
pod install --no-repo-update || pod install

xcodebuild \
  -workspace EduPi.xcworkspace \
  -scheme EduPi \
  -configuration Release \
  -destination generic/platform=iOS \
  -archivePath "${OUT_DIR}/EduPi.xcarchive" \
  -derivedDataPath "${OUT_DIR}/dd" \
  -allowProvisioningUpdates \
  ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"} \
  archive

APP_BUNDLE="${OUT_DIR}/EduPi.xcarchive/Products/Applications/EduPi.app"
for PLIST_PATH in \
  "${APP_BUNDLE}/Info.plist" \
  "${APP_BUNDLE}/PlugIns/EduPiShare.appex/Info.plist" \
  "${APP_BUNDLE}/PlugIns/EduPiWidget.appex/Info.plist"; do
  VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$PLIST_PATH")"
  BLD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$PLIST_PATH")"
  echo "PLIST_CHECK $(basename "$(dirname "$PLIST_PATH")") -> ${VER} (${BLD})"
  test "$VER" = "$APP_VERSION"
  test "$BLD" = "$APP_BUILD"
done

codesign --verify --deep --strict "$APP_BUNDLE"
echo "CODESIGN_OK"

python3 - "$APP_BUNDLE/main.jsbundle" <<'PY'
import sys
data = open(sys.argv[1], 'rb').read()
tokens = [
    'edupi_font_scale_preset_v1',
    'edupi_roster_density_v1',
    'edupi_global_search_history_v1',
    '随手调外观',
    '此刻提醒理由：',
    '少提醒此类',
    'todayRingPercent',
    'homeroomAllClear',
]
missing = [s for s in tokens if not ((s.encode('utf-8') in data) or (s.encode('utf-16-le') in data))]
assert not missing, f'Missing Hermes tokens: {missing}'
print(f'HERMES_BUNDLE_VERIFIED bytes={len(data)} tokens={len(tokens)}/{len(tokens)}')
PY

if [ "$MODE" = "archive-only" ]; then
  echo "ARCHIVE_ONLY_VERIFIED=1.0.0 (${APP_BUILD})"
  exit 0
fi

cat > "${OUT_DIR}/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>destination</key>
  <string>upload</string>
  <key>method</key>
  <string>app-store-connect</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>teamID</key>
  <string>${APPLE_TEAM_ID}</string>
  <key>uploadSymbols</key>
  <true/>
</dict>
</plist>
PLIST

xcodebuild \
  -exportArchive \
  -archivePath "${OUT_DIR}/EduPi.xcarchive" \
  -exportOptionsPlist "${OUT_DIR}/ExportOptions.plist" \
  -exportPath "${OUT_DIR}/export" \
  -allowProvisioningUpdates \
  ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"}

echo "TESTFLIGHT_UPLOAD_SUCCEEDED=${APP_VERSION} (${APP_BUILD})"
