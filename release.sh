#!/usr/bin/env bash
# Jevski release pipeline: verify → tag → push → npm publish → poll registry.
# Usage: ./release.sh            # uses manifest.json version
#        ./release.sh 0.2.49     # asserts manifest is at this version
set -euo pipefail
cd "$(dirname "$0")"

V=$(node -e "console.log(JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version)")
[ $# -eq 0 ] || [ "$1" = "$V" ] || { echo "manifest.json is $V, you asked for $1 — bump first"; exit 1; }
PKG_V=$(node -e "console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)")
[ "$PKG_V" = "$V" ] || { echo "package.json ($PKG_V) != manifest.json ($V) — sync first"; exit 1; }

echo "→ syntax checks (v$V)"
node --check background.js && node --check sidepanel.js && node --check jev-mcp.js && node --check jev-snapshot.js

DIRTY=$(git status --porcelain || true)
[ -z "$DIRTY" ] || { echo "working tree not clean:"; echo "$DIRTY"; exit 1; }

git tag "v$V" 2>/dev/null || echo "tag v$V already exists"
git push origin main --tags

echo "→ npm publish (approve in the browser tab npm opens)"
npm publish

echo "→ polling registry for jevski-mcp@$V (propagation usually 2–5 min, recently up to ~15)"
LIVE=""
for _ in $(seq 1 40); do
  LIVE=$(npm_config_prefer_online=true npm view jevski-mcp version 2>/dev/null || true)
  if [ "$LIVE" = "$V" ]; then echo "✓ jevski-mcp@$V is latest on npm"; exit 0; fi
  echo "  registry: ${LIVE:-pending} — retry in 30s"
  sleep 30
done
echo "✗ registry still at '${LIVE:-unknown}' after ~20min — publish was accepted, staging is just slow; re-check with: npm view jevski-mcp version"
exit 1
