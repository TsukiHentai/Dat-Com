#!/usr/bin/env bash
set -Eeuo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"
git fetch --prune origin
git reset --hard origin/main
npm ci
npm run build
pm2 startOrReload ecosystem.config.cjs --only dat-com --update-env
pm2 save
echo "[Dat-Com] Deployment complete on port 3020"
