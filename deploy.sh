#!/usr/bin/env bash
set -Eeuo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"
DATA_DIR="${COMTRUA_DATA_DIR:-../Dat-Com-data}"
mkdir -p "$DATA_DIR"
export COMTRUA_DATA_DIR="$DATA_DIR"
# Preserve databases created by older deployments before rebuilding standalone.
if [ ! -e "$DATA_DIR/comtrua-365" ] && [ -e "$APP_DIR/.data/comtrua-365" ]; then
  cp -a "$APP_DIR/.data/comtrua-365" "$DATA_DIR/comtrua-365"
fi
if [ ! -e "$DATA_DIR/comtrua-365" ] && [ -e "$APP_DIR/.next/standalone/.data/comtrua-365" ]; then
  cp -a "$APP_DIR/.next/standalone/.data/comtrua-365" "$DATA_DIR/comtrua-365"
fi
git fetch --prune origin
git reset --hard origin/main
npm ci
npm run db:migrate
npm run build
# Next standalone không tự mang theo static assets/public khi chạy ngoài thư mục build.
rm -rf .next/standalone/.next/static .next/standalone/public
mkdir -p .next/standalone/.next
cp -a .next/static .next/standalone/.next/static
cp -a public .next/standalone/public
test -n "$(find .next/standalone/.next/static -type f -name '*.css' -print -quit)"
test -f .next/standalone/public/manifest.webmanifest
pm2 startOrReload ecosystem.config.cjs --only dat-com --update-env
pm2 save
echo "[Dat-Com] Deployment complete on port 3020"
