#!/usr/bin/env bash
# Jevski release pipeline: verify → tag → push → npm publish → poll registry.
# Usage: ./release.sh            # uses manifest.json version
#        ./release.sh 0.2.49     # asserts manifest is at this version
set -euo pipefail
cd "$(dirname "$0")/.."   # scripts/ → repo root

V=$(node -e "console.log(JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version)")
[ $# -eq 0 ] || [ "$1" = "$V" ] || { echo "manifest.json is $V, you asked for $1 — bump first"; exit 1; }
PKG_V=$(node -e "console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)")
[ "$PKG_V" = "$V" ] || { echo "package.json ($PKG_V) != manifest.json ($V) — sync first"; exit 1; }

echo "→ syntax checks (v$V)"
node --check src/background.js && node --check src/sidepanel.js && node --check mcp/jev-mcp.js && node --check src/core/jev-snapshot.js

echo "→ npm tarball gate"
# Publish from a clean stage: the stage mirrors the repo layout so `files`-listed
# docs/* and mcp/* land at the same tarball paths as a real publish. From the repo
# root the tarball would carry whatever untracked junk sits around; the stage keeps
# the tarball limited to exactly the publishable set.
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/docs" "$STAGE/mcp"
cp package.json LICENSE README.md "$STAGE"/
cp docs/MCP_CONFIG.md docs/README.ru.md docs/README.de.md docs/README.zh.md "$STAGE"/docs/
cp mcp/jev-mcp.js "$STAGE"/mcp/
PACK_FILES=$(cd "$STAGE" && npm pack --dry-run --json 2>/dev/null | node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(p[0].files.map(f=>f.path).join("\n"))') || true
[ -n "$PACK_FILES" ] || { echo "✗ npm pack failed"; exit 1; }
for f in $PACK_FILES; do
  case "$f" in package.json|LICENSE|README.md|mcp/jev-mcp.js|docs/MCP_CONFIG.md|docs/README.de.md|docs/README.ru.md|docs/README.zh.md) ;; *) echo "✗ unexpected file in the npm tarball: $f"; exit 1 ;; esac
done
# LC_ALL=C pins byte order: the literal on the right is C-locale sorted, and a
# UTF-8 locale (en_US.UTF-8) reorders docs/ ahead of LICENSE and fails the gate.
[ "$(echo "$PACK_FILES" | LC_ALL=C sort | tr '\n' ' ')" = "LICENSE README.md docs/MCP_CONFIG.md docs/README.de.md docs/README.ru.md docs/README.zh.md mcp/jev-mcp.js package.json " ] || { echo "✗ npm tarball is not exactly the 8 publishable files"; exit 1; }

DIRTY=$(git status --porcelain || true)
[ -z "$DIRTY" ] || { echo "working tree not clean:"; echo "$DIRTY"; exit 1; }

git tag "v$V" 2>/dev/null || echo "tag v$V already exists"
# Push only the release tag: a bare --tags shoves every local tag at origin,
# including private-history v0.2.x tags that the pre-push hook refuses — and
# one refused ref fails the whole push before npm publish ever runs.
git push origin HEAD:main "refs/tags/v$V"   # HEAD:main — `main` is checked out in another worktree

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
