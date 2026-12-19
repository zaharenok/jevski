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

echo "→ npm tarball gate"
# Publish from a clean stage: npm packs every root README.* regardless of `files`, so from the
# repo root the tarball would also carry README.de/ru/zh.md and the registry may display one of
# those instead of README.md (@antv/g2 is published with README.zh-CN.md). `package.json#files`
# stays unchanged; only these five files are ever staged.
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
cp package.json LICENSE README.md MCP_CONFIG.md jev-mcp.js "$STAGE"/
PACK_FILES=$(cd "$STAGE" && npm pack --dry-run --json 2>/dev/null | node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(p[0].files.map(f=>f.path).join("\n"))') || true
[ -n "$PACK_FILES" ] || { echo "✗ npm pack failed"; exit 1; }
for f in $PACK_FILES; do
  case "$f" in package.json|LICENSE|README.md|MCP_CONFIG.md|jev-mcp.js) ;; *) echo "✗ unexpected file in the npm tarball: $f"; exit 1 ;; esac
done
[ "$(echo "$PACK_FILES" | sort | tr '\n' ' ')" = "LICENSE MCP_CONFIG.md README.md jev-mcp.js package.json " ] || { echo "✗ npm tarball is not exactly the 5 publishable files"; exit 1; }

DIRTY=$(git status --porcelain || true)
[ -z "$DIRTY" ] || { echo "working tree not clean:"; echo "$DIRTY"; exit 1; }

git tag "v$V" 2>/dev/null || echo "tag v$V already exists"
git push origin HEAD:main --tags   # HEAD:main — `main` is checked out in another worktree

echo "→ npm publish (approve in the browser tab npm opens)"
(cd "$STAGE" && npm publish)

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
