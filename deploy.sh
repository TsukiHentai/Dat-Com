#!/usr/bin/env bash
set -Eeuo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"
git fetch --prune origin
git reset --hard origin/main
npm ci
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
