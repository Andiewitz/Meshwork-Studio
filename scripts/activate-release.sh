#!/usr/bin/env bash
# Activate a previously uploaded release while holding the backup lock.
set -euo pipefail
TARGET_DIR="$1"
STAGED_DIR="$2"
test -f "$STAGED_DIR/dist/index.cjs"
test -f "$STAGED_DIR/scripts/deploy-remote.sh"
test -f "$STAGED_DIR/scripts/check-release.sh"
test -f "$STAGED_DIR/server/services/auth/meshwork-auth"
mkdir -p "$TARGET_DIR"
exec 9>"$TARGET_DIR/.backup.lock"
flock -n 9 || { echo "Backup or deployment is running" >&2; exit 1; }
cd "$TARGET_DIR"
if [[ -d dist ]]; then
  tar -czf previous-release.tar.gz.new dist package.json package-lock.json
  mv previous-release.tar.gz.new previous-release.tar.gz
fi
cp -a "$STAGED_DIR/." "$TARGET_DIR/"
DEPLOY_LOCK_HELD=1 DEFER_RELEASE_CHECK=1 bash scripts/deploy-remote.sh
set -a
source .env
set +a
chmod +x server/services/auth/meshwork-auth
if [[ -f meshwork-auth ]]; then cp -p meshwork-auth meshwork-auth.old; fi
mv server/services/auth/meshwork-auth meshwork-auth
if pm2 describe meshwork-auth >/dev/null 2>&1; then
  pm2 restart meshwork-auth --update-env
else
  pm2 start "$TARGET_DIR/meshwork-auth" --name meshwork-auth --cwd "$TARGET_DIR"
fi
pm2 save
bash scripts/check-release.sh
