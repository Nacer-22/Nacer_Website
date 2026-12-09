#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$ROOT_DIR/dist"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

# Main HAX_NON_ROOT client and Cloudflare Pages Advanced Mode files.
# IMPORTANT: _worker.js must stay at the dist root so /api-proxy.php is handled
# by the Pages Worker instead of the static asset server (which returns HTTP 405).
cp "$ROOT_DIR/index.html" "$ROOT_DIR/client.js" "$ROOT_DIR/_worker.js" "$ROOT_DIR/_headers" "$ROOT_DIR/sw.js" "$ROOT_DIR/hax-push.svg" "$OUT_DIR/"

# Subscription and proxy configuration are intentionally NOT copied to Pages.
# They remain in the private subscription repository and are served only by
# the authenticated Railway subscription gateway.

if [ -d "$ROOT_DIR/assets" ]; then
  cp -R "$ROOT_DIR/assets" "$OUT_DIR/assets"
fi

# Deliberately do not copy api-proxy.php or any server-only source.
test -s "$OUT_DIR/index.html"
test -s "$OUT_DIR/client.js"
test -s "$OUT_DIR/_worker.js"
test -s "$OUT_DIR/_headers"
test -s "$OUT_DIR/sw.js"
test -s "$OUT_DIR/hax-push.svg"
test ! -e "$OUT_DIR/config"

echo "Cloudflare Pages output prepared at: $OUT_DIR"
