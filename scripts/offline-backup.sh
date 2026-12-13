#!/usr/bin/env bash
# Single host only. Never initiate downtime as a side effect of enabling a timer.
set -euo pipefail
if [[ "${BACKUP_MAINTENANCE_WINDOW:-}" != single-host-pm2 ]]; then
  echo "Schedule an exclusive window and set BACKUP_MAINTENANCE_WINDOW=single-host-pm2" >&2
  exit 1
fi
if [[ -n "${AWS_RUNTIME_PARAMETER_PATH:-}" && "${BACKUP_AWS_ENV_LOADED:-}" != 1 ]]; then
  export BACKUP_AWS_ENV_LOADED=1 AWS_RUNTIME_REQUIRED=backup
  exec node dist/recovery/with-aws-env.cjs "$AWS_RUNTIME_PARAMETER_PATH" /bin/bash "$0"
fi
exec 9>.backup.lock
flock -n 9 || exit 1
check_processes() {
  pm2 jlist | node -e '
    const apps=JSON.parse(require("fs").readFileSync(0,"utf8"))
    for(const name of ["meshwork","meshwork-auth"]){
      const matches=apps.filter(app=>app.name===name)
      if(matches.length!==1 || matches[0].pm2_env.status!==process.argv[1] ||
        (process.argv[1]==="stopped" && (matches[0].pid || matches[0].pm2_env.exit_code!==0))) process.exit(1)
    }' "$1"
}
check_processes online
resume() {
  trap - EXIT
  local failed=0
  pm2 start meshwork-auth || failed=1
  pm2 start meshwork || failed=1
  bash scripts/check-release.sh || failed=1
  return "$failed"
}
trap resume EXIT
trap 'exit 1' INT TERM
pm2 stop meshwork
pm2 stop meshwork-auth
check_processes stopped
BACKUP_WRITERS_STOPPED=1 node dist/recovery/backup.cjs
