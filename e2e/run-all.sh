#!/usr/bin/env bash
# Builds the app, serves it, and runs every browser check. Not part of `npm test` or CI: it needs Playwright (with
# Chromium), poppler-utils (pdfinfo, pdftoppm) and Python with `zxing-cpp` and `pillow` to scan the printed labels back.
#
#   npm i -g playwright && npx playwright install chromium     # once
#   pip install zxing-cpp pillow                              # once
#   e2e/run-all.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-4173}"
export BASE_URL="http://127.0.0.1:${PORT}/"
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
npm run build
npx vite preview --port "$PORT" --host 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do curl -sf "$BASE_URL" >/dev/null && break; sleep 0.5; done
node e2e/make-fixtures.mjs
status=0
for script in shell-and-tabs cutting-sketch parts-and-imports labels-codes-edge-banding arabic-and-mobile calculators offline; do
  echo "== $script"
  node "e2e/${script}.cjs" || status=1
done
exit $status
