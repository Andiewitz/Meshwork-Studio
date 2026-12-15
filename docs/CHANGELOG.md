# Changelog

## 2026-12-15 — S3 backups and host fixes

- Added an explicit, loopback-only `BACKUP_ALLOW_LOCAL_DYNAMODB=1` opt-in so production backups can archive the local canvas table without AWS PITR. Managed DynamoDB still requires PITR. (`scripts/backup-lib.ts`, `scripts/backup-db.ts`)
- Enabled and ran the verified backup service on the live host:
  - Bucket/prefix: `s3://meshwork-prod-499867322589-db-backups/daily/`
  - First archive: `daily/2026-12-15T21-13-48-976Z/` (9 objects; manifest version 3)
  - Nightly timer: `meshwork-backup.timer`, enabled and active (03:15 UTC with 15-minute random delay)
- Installed `postgresql-client` 18 on the host and verified `pg_dump`/`pg_dumpall` against PostgreSQL 15.
- Protected host `.env` and `.env.bak*` files with mode `600`; added a mode-600 pre-change copy.
- Synced fixed scripts to the host (`start.sh`, `health-watch.sh`, `offline-backup.sh`, `check-release.sh`, systemd units) and removed stale `scripts/start-ec2.sh`.
- Repository script cleanup from the same audit: restart-only `start.sh`, readiness-based `health-watch.sh`, removed unused `SESSION_SECRET` checks/config, removed duplicate `start:ec2` alias.

## 2026-12-15 — Sketch design system for menus and UI

- Applied Sketch paper/ink surfaces to shared primitives (dropdown, context menu, dialog, alert dialog, popover, sheet, toast, tooltip) and workspace/dashboard menus, popovers, dialogs, and controls. (`client/src/lib/sketch/sketch-chrome.css`, `client/src/components/ui/*`, workspace and sharing components)
- Fixed `.sketch-select` forced width so it no longer squeezes sibling fields in flex rows (share dialog email input and collaborator email text).
