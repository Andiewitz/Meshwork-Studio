# Old script cleanup

Status: implemented in the working tree (not committed or deployed).

## Requirements

- `scripts/start.sh` must not upload or swap a local build. `scripts/deploy.sh`
  owns manual builds and uploads; restart must not duplicate that path.
- Service restarts must still hold `.backup.lock` and must not run without a
  passing release readiness check.
- `scripts/health-watch.sh` must use readiness endpoints (`/ready`, `/readyz`)
  and must find `pm2` when cron runs it with a minimal `PATH`.
- Remove obsolete `SESSION_SECRET` checks/configuration; no runtime code reads
  it, and `docs/operations/SECRETS.md` already lists it as removed.
- Remove the duplicate `start:ec2` npm alias; `meshwork-start` and the script
  itself stay.

## Decisions

- Keep `--no-push` in `start.sh` as a harmless compatibility flag. Reject
  `--push` and tell the operator to use `deploy.sh`.
- Keep `loadtest.sh`, `dashboard.sh`, `review-folder-repair.sql`, and the
  backup/recovery scripts. Folder collections still exist, and the others are
  still referenced or serve a separate purpose.
- Do not change production during this cleanup. The live host still has a stale
  checkout and an old health-watch copy; sync them separately.

## Tasks

- [x] Make `scripts/start.sh` restart-only and update `start-command` and
      `start-lock` tests.
- [x] Fix `scripts/health-watch.sh` endpoints, `PATH`, and stale comments.
- [x] Remove `SESSION_SECRET` from `diagnose-config.ts`, `setup-dev.ts`,
      `docker-compose.yml`, `.env.example`, and CI env; update `SECRETS.md`.
- [x] Remove the `start:ec2` package alias and update operator docs.
- [x] Run shell syntax checks, the script Vitest files, and `npm run check`.
