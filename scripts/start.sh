#!/usr/bin/env bash
# ==============================================================================
# Meshwork Studio — Start/restart EC2 services (no build, no upload)
# ==============================================================================
# Use after an EC2 reboot or to restart services without changing code.
# To build and deploy code use ./scripts/deploy.sh instead.
#
# Usage:
#   ./scripts/start.sh            # start/restart services, check readiness
#   ./scripts/start.sh --ssh/-s   # ...then open an interactive SSH shell
#   ./scripts/start.sh --help     # this help
#
# Env: MESHWORK_EC2_INSTANCE_ID, MESHWORK_DOMAIN, MESHWORK_SSH_USER (ubuntu),
#      MESHWORK_SSH_KEY, AWS_REGION (us-east-1), REMOTE_APP_DIR (override).
# ==============================================================================
set -euo pipefail

# Resolve symlinks so global installs (~/.local/bin/meshwork-start) still
# find the repo. Works with bash on Linux/macOS.
_SOURCE="${BASH_SOURCE[0]}"
while [[ -L "$_SOURCE" ]]; do
  _DIR="$(cd -P "$(dirname "$_SOURCE")" && pwd)"
  _SOURCE="$(readlink "$_SOURCE")"
  [[ "$_SOURCE" != /* ]] && _SOURCE="$_DIR/$_SOURCE"
done
SCRIPT_DIR="$(cd -P "$(dirname "$_SOURCE")" && pwd)"
unset _SOURCE _DIR
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=lib/ec2-common.sh
source "$SCRIPT_DIR/lib/ec2-common.sh"

WANT_SSH=false
for arg in "$@"; do
  case "$arg" in
    --no-push) ;; # kept for compatibility; this script never uploads a build
    --push)
      echo "start.sh does not upload builds. Use ./scripts/deploy.sh to deploy code." >&2
      exit 1
      ;;
    --ssh|-s) WANT_SSH=true ;;
    --help|-h)
      sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (use --help)" >&2
      exit 1
      ;;
  esac
done

tui_banner "🔌 Meshwork — Start/restart EC2 services (no upload)"

# ── [1/3] EC2 power + SSH ───────────────────────────────────────────────────
tui_step "1/3" "Waking EC2 + connecting..."
SSH_KEY="$(ec2_find_key "$REPO_DIR")" || {
  tui_fail "SSH key not found. Set MESHWORK_SSH_KEY=/path/to/key.pem"
  exit 1
}
tui_ok "SSH key: $SSH_KEY"
ec2_ensure_running
HOST_TARGET="$(ec2_resolve_host)"
if [[ -z "$HOST_TARGET" ]]; then
  ec2_explain_target missing
  exit 1
fi
HOST_TARGET="$(ec2_wait_ssh "$SSH_KEY" "$SSH_USER" "$HOST_TARGET" 30)" || {
  if [[ -n "${MESHWORK_DOMAIN:-}" && "$HOST_TARGET" != "${MESHWORK_DOMAIN}" ]]; then
    tui_warn "Retrying via domain ${MESHWORK_DOMAIN}..."
    HOST_TARGET="$(ec2_wait_ssh "$SSH_KEY" "$SSH_USER" "${MESHWORK_DOMAIN}" 10)" || {
      ec2_explain_target "${MESHWORK_DOMAIN}"
      exit 1
    }
  else
    ec2_explain_target "$HOST_TARGET"
    exit 1
  fi
}
# tail -1: remote login banners (MOTD) must never become the directory.
REMOTE_APP_DIR="$(REMOTE_APP_DIR="${REMOTE_APP_DIR:-}" ec2_remote_dir "$SSH_KEY" "$SSH_USER" "$HOST_TARGET" | tail -n 1)"
tui_ok "Remote app dir: $REMOTE_APP_DIR"

# ── [2/3] Start services ────────────────────────────────────────────────────
tui_step "2/3" "Starting Docker / nginx / PM2..."
ssh -i "$SSH_KEY" "$SSH_USER@$HOST_TARGET" bash -s "$REMOTE_APP_DIR" <<'REMOTE_START'
  set -euo pipefail
  TARGET_DIR="$1"
  exec 9>"$TARGET_DIR/.backup.lock"
  if ! flock -n 9; then
    echo "Backup or deployment is in progress; host start aborted." >&2
    exit 1
  fi
  if systemctl is-active --quiet docker; then echo "  ✓ Docker active";
  else echo "  ⚡ Starting Docker..."; sudo systemctl start docker; fi

  # Canonical compose names (see docker-compose.yml)
  for c in meshwork-postgres meshwork-redis meshwork-dynamodb-local; do
    if sudo docker ps --filter "name=^/${c}$" --filter "status=running" \
        --format '{{.Names}}' | grep -q "$c"; then
      echo "  ✓ $c running"
    else
      echo "  ⚡ Starting $c..."
      sudo docker start "$c" 2>/dev/null || echo "  ⚠ $c not found (ok if using compose)"
    fi
  done

  if systemctl is-active --quiet nginx; then echo "  ✓ nginx active";
  else echo "  ⚡ Starting nginx..."; sudo systemctl start nginx; fi

  for app in meshwork meshwork-auth; do
    if pm2 describe "$app" >/dev/null 2>&1; then
      echo "  ⚡ Restarting PM2 $app..."
      pm2 restart "$app" --update-env >/dev/null
    else
      echo "  ✗ PM2 $app not registered; cannot start the application" >&2
      exit 1
    fi
  done
  pm2 save >/dev/null 2>&1 || true
REMOTE_START
tui_ok "Remote start sequence done."

# ── [3/3] Health ────────────────────────────────────────────────────────────
tui_step "3/3" "Checking Node, identity, and ingress readiness..."
ssh -i "$SSH_KEY" "$SSH_USER@$HOST_TARGET" 'bash -s' < "$SCRIPT_DIR/check-release.sh"
tui_ok "Release readiness checks passed."

echo ""
tui_banner "🎉 EC2 started!"
echo -e "  🌐 Live:      ${TUI_BOLD}https://${MESHWORK_DOMAIN:-$HOST_TARGET}${TUI_NC}"
echo -e "  📡 Host:      $HOST_TARGET"
echo -e "  🔑 SSH:       ssh -i $SSH_KEY $SSH_USER@$HOST_TARGET"
echo ""

if [[ "$WANT_SSH" == true ]]; then
  tui_info "Opening interactive SSH shell..."
  exec ssh -i "$SSH_KEY" "$SSH_USER@$HOST_TARGET"
fi
