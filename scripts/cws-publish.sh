#!/usr/bin/env bash
# Jevski Chrome Web Store publish script (zero-dependency: bash, node, curl, zip).
#
# Usage:
#   ./scripts/cws-publish.sh --build-only     # Build clean extension .zip only
#   ./scripts/cws-publish.sh --upload-only    # Upload .zip as draft (no publish)
#   ./scripts/cws-publish.sh --status         # Report CWS review/publication status
#   ./scripts/cws-publish.sh --cancel         # Cancel the active submission (unblocks upload)
#   ./scripts/cws-publish.sh                  # Build, upload, and submit for review
#
# Required env vars (unless --build-only):
#   CWS_CLIENT_ID       OAuth 2.0 Client ID (Google Cloud Console)
#   CWS_CLIENT_SECRET   OAuth 2.0 Client Secret
#   CWS_REFRESH_TOKEN   OAuth 2.0 Refresh Token (scope: chromewebstore)
#
# Optional env vars:
#   CWS_EXTENSION_ID    Default: hddikpbagbnnfkkhhiebejbkfoocgpej
#   CWS_PUBLISHER_ID    Default: 48cf712f-21d7-4118-9c06-197450c6a622
#   CWS_ZIP_OUT         Output zip path (default: ./jevski-v<version>.zip)
set -euo pipefail
cd "$(dirname "$0")/.."   # scripts/ → repo root

BUILD_ONLY=false
UPLOAD_ONLY=false
STATUS_ONLY=false
CANCEL_ONLY=false
for arg in "$@"; do
  case "$arg" in
    --build-only)  BUILD_ONLY=true ;;
    --upload-only) UPLOAD_ONLY=true ;;
    --status)      STATUS_ONLY=true ;;
    --cancel)      CANCEL_ONLY=true ;;
    -h|--help)
      sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "✗ Unknown flag: $arg (use --build-only, --upload-only, --status or --cancel)"; exit 1 ;;
  esac
done

EXT_ID="${CWS_EXTENSION_ID:-hddikpbagbnnfkkhhiebejbkfoocgpej}"
VERSION=$(node -e "console.log(JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version)")
ZIP_OUT="${CWS_ZIP_OUT:-$(pwd)/jevski-v${VERSION}.zip}"
PUBLISHER_ID="${CWS_PUBLISHER_ID:-48cf712f-21d7-4118-9c06-197450c6a622}"

# ── shared OAuth exchange for status/cancel modes ──
require_cws_env() {
  for var in CWS_CLIENT_ID CWS_CLIENT_SECRET CWS_REFRESH_TOKEN; do
    if [ -z "${!var:-}" ]; then
      echo "✗ Missing required env var: ${var}"
      exit 1
    fi
  done
}

cws_access_token() {
  local token_resp
  token_resp=$(curl -sS -X POST "https://oauth2.googleapis.com/token" \
    -d "client_id=${CWS_CLIENT_ID}" \
    -d "client_secret=${CWS_CLIENT_SECRET}" \
    -d "refresh_token=${CWS_REFRESH_TOKEN}" \
    -d "grant_type=refresh_token")
  node -e "
    const d = JSON.parse(process.argv[1]);
    if (!d.access_token) { console.error('✗ Failed to get access token:', JSON.stringify(d)); process.exit(1); }
    console.log(d.access_token);
  " "$token_resp"
}

# ── status mode: report review/publication state, no build, no upload ──
if [ "$STATUS_ONLY" = true ]; then
  require_cws_env
  echo "→ exchanging OAuth refresh token"
  ACCESS_TOKEN=$(cws_access_token)
  echo "→ fetching item status for ${EXT_ID} (manifest on disk: ${VERSION})"
  STATUS_RESP=$(curl -sS -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    "https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER_ID}/items/${EXT_ID}:fetchStatus")
  node -e "
    const d = JSON.parse(process.argv[1]);
    if (d.error) { console.error('✗ fetchStatus error:', JSON.stringify(d.error)); process.exit(1); }
    const fmt = (s) => s ? (s.state || 'UNSET') + (s.distributionChannels||[]).map(c => ' (crx ' + c.crxVersion + ', ' + c.deployPercentage + '%)').join('') : 'unset';
    console.log('published: ' + fmt(d.publishedItemRevisionStatus));
    console.log('submitted: ' + fmt(d.submittedItemRevisionStatus));
    console.log('lastAsyncUploadState: ' + (d.lastAsyncUploadState || 'unset'));
    console.log('takenDown: ' + !!d.takenDown + ', warned: ' + !!d.warned);
    const sub = d.submittedItemRevisionStatus && d.submittedItemRevisionStatus.state;
    if (sub === 'PENDING_REVIEW') { console.log('VERDICT: pending review — cannot upload a new version yet'); process.exit(3); }
    if (sub === 'STAGED') { console.log('VERDICT: approved, ready to publish (staged)'); process.exit(0); }
    if (!sub) { console.log('VERDICT: no active submission — item is updatable'); process.exit(0); }
    process.exit(0);
  " "$STATUS_RESP"
  exit $?
fi

# ── cancel mode: cancel the active submission (unblocks upload) ──
if [ "$CANCEL_ONLY" = true ]; then
  require_cws_env
  echo "→ exchanging OAuth refresh token"
  ACCESS_TOKEN=$(cws_access_token)
  echo "→ cancelling active submission for ${EXT_ID}"
  CANCEL_RESP=$(curl -sS -o /tmp/cws-cancel-body -w "%{http_code}" \
    -X POST -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    "https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER_ID}/items/${EXT_ID}:cancelSubmission")
  if [ "$CANCEL_RESP" = "200" ]; then
    echo "✓ submission cancelled (HTTP ${CANCEL_RESP})"
    exit 0
  fi
  # 404 = no active submission; treat as success (nothing to cancel)
  if [ "$CANCEL_RESP" = "404" ]; then
    echo "→ no active submission (HTTP 404) — nothing to cancel"
    exit 0
  fi
  echo "✗ cancelSubmission failed (HTTP ${CANCEL_RESP}):"
  cat /tmp/cws-cancel-body
  echo
  exit 1
fi

echo "→ building Chrome Web Store package for v${VERSION}"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

cp manifest.json LICENSE "$STAGE/"
cp -R src icons skills "$STAGE/"

# Safety: never bundle local secrets or OS/editor junk
find "$STAGE" -name '.DS_Store' -o -name '*.map' -o -name 'shared-keys.json' | xargs rm -f

rm -f "$ZIP_OUT"
if command -v zip >/dev/null 2>&1; then
  (cd "$STAGE" && zip -rq "$ZIP_OUT" manifest.json LICENSE src icons skills)
  FILE_COUNT=$(unzip -Z1 "$ZIP_OUT" | wc -l | tr -d ' ')
else
  FILE_COUNT=$(python3 - "$STAGE" "$ZIP_OUT" <<'PY'
import os, sys, zipfile
stage, out = sys.argv[1], sys.argv[2]
count = 0
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for item in ("manifest.json", "LICENSE", "src", "icons", "skills"):
        full = os.path.join(stage, item)
        if os.path.isfile(full):
            zf.write(full, item)
            count += 1
        elif os.path.isdir(full):
            for root, _, files in os.walk(full):
                for name in sorted(files):
                    p = os.path.join(root, name)
                    zf.write(p, os.path.relpath(p, stage))
                    count += 1
print(count)
PY
)
fi

ZIP_SIZE=$(du -h "$ZIP_OUT" | cut -f1)
echo "✓ built ${ZIP_OUT} (${ZIP_SIZE}, ${FILE_COUNT} files)"

if [ "$BUILD_ONLY" = true ]; then
  exit 0
fi

for var in CWS_CLIENT_ID CWS_CLIENT_SECRET CWS_REFRESH_TOKEN; do
  if [ -z "${!var:-}" ]; then
    echo "✗ Missing required env var: ${var}"
    echo "  See README / Google Cloud Console (Chrome Web Store API, scope: https://www.googleapis.com/auth/chromewebstore)."
    exit 1
  fi
done

echo "→ exchanging OAuth refresh token"
TOKEN_RESP=$(curl -sS -X POST "https://oauth2.googleapis.com/token" \
  -d "client_id=${CWS_CLIENT_ID}" \
  -d "client_secret=${CWS_CLIENT_SECRET}" \
  -d "refresh_token=${CWS_REFRESH_TOKEN}" \
  -d "grant_type=refresh_token")

ACCESS_TOKEN=$(node -e "
  const d = JSON.parse(process.argv[1]);
  if (!d.access_token) {
    console.error('✗ Failed to get access token:', JSON.stringify(d));
    process.exit(1);
  }
  console.log(d.access_token);
" "$TOKEN_RESP")

echo "→ uploading ${ZIP_OUT} to extension ${EXT_ID}"
UPLOAD_RESP=$(curl -sS -X PUT \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-api-version: 2" \
  -T "$ZIP_OUT" \
  "https://www.googleapis.com/upload/chromewebstore/v1.1/items/${EXT_ID}")

node -e "
  const d = JSON.parse(process.argv[1]);
  if (d.uploadState !== 'SUCCESS') {
    console.error('✗ Upload failed:', JSON.stringify(d, null, 2));
    process.exit(1);
  }
  console.log('✓ upload succeeded (state: ' + d.uploadState + ')');
" "$UPLOAD_RESP"

if [ "$UPLOAD_ONLY" = true ]; then
  echo "→ --upload-only set; skipping publish (draft updated in Dev Console)"
  exit 0
fi

echo "→ submitting extension ${EXT_ID} for review"
PUB_RESP=$(curl -sS -X POST \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-api-version: 2" \
  -H "Content-Length: 0" \
  "https://www.googleapis.com/chromewebstore/v1.1/items/${EXT_ID}/publish")

node -e "
  const d = JSON.parse(process.argv[1]);
  const st = d.status || [];
  if (!st.includes('OK')) {
    console.error('✗ Publish returned non-OK:', JSON.stringify(d, null, 2));
    process.exit(1);
  }
  console.log('✓ submitted for review:', JSON.stringify(d));
" "$PUB_RESP"
