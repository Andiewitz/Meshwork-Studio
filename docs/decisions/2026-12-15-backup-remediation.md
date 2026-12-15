# 2026-12-15 — S3 backup and host remediation

Requirements: R-B1…R-B6 in `docs/requirements.md`.
Plan decisions: D-B1…D-B7 in `docs/plan.md`.
Tasks: 10.1…10.10 in `docs/tasks.md`.

## Decisions recorded

- **Bucket:** Existing private, versioned, AES256-encrypted bucket `meshwork-prod-499867322589-db-backups`; prefix `daily/`; 14-day lifecycle. EC2 role already has `s3:PutObject` and `s3:AbortMultipartUpload` on `daily/*`; no AWS keys were added to the host.
- **Local canvas:** Live `meshwork-canvas` is local DynamoDB (`http://127.0.0.1:8000`). Production backup now requires `BACKUP_ALLOW_LOCAL_DYNAMODB=1` and a loopback endpoint; this skips the AWS PITR check by explicit choice. No PITR exists for local DynamoDB, so the daily archive is the only canvas backup.
- **Host tooling:** Installed `postgresql-client` 18.7 to provide `pg_dump`/`pg_dumpall` for the `ubuntu` service user (container binary is not on host PATH and Docker socket access was not granted).
- **Env/config:** Added to host `.env` (mode 600): `BACKUP_S3_URI`, `BACKUP_POSTGRES_SUPERUSER_URL`, `BACKUP_MAINTENANCE_WINDOW=single-host-pm2`, `BACKUP_ALLOW_LOCAL_DYNAMODB=1`, `BACKUP_PLANS_DISABLED=1`. Plans bucket has 0 objects and canvas table has no plan-storage rows.
- **Verification gate:** Manual systemd backup ran before the timer was enabled.

## Verification evidence (real execution, 2026-12-15 UTC)

- Host `.env` and `.env.bak*`: modes `600`; app `/ready` and `/health` return `200`.
- Manual backup: `systemctl start meshwork-backup.service` completed in 8.763s wall clock with `ExecMainStatus=0`, captured 1 canvas item, all five DB dumps + globals, and restarted both PM2 processes; `scripts/check-release.sh` passed and public `/ready` returned `200`.
- S3 archive `daily/2026-12-15T21-13-48-976Z/`: 9 objects (8 listed files + manifest). Downloaded every listed file and confirmed byte size and SHA-256 match the manifest. Manifest has `version=3`, `canvasItemCount=1`, all five database artifacts. Manifest LastModified is not older than the data objects. Note: S3 `LastModified` has 1-second resolution, so when uploads finish in the same second, “last” is proven by code order and service completion, not by timestamp tie-break.
- Nightly timer: `systemctl is-enabled` = `enabled`; `is-active` = `active`; timezone `Etc/UTC`; first scheduled run was `Wed 2026-12-16 03:19:27 UTC` (03:15 + random delay).
- Health watch cron script ran with exit 0 after sync (`/ready`, `/readyz`, explicit `PATH`).
- Tests: `tests/unit/scripts/backup-lib.test.ts` 18/18, combined script files 26/26, `npm run check` passed, `npm run build` passed.
- Mutation checks on `requiredCanvasBackupTarget`: flipped flag operator, removed loopback check, changed non-production local result, and typoed `localhost` each made tests fail. The earlier IPv4 upper-bound branch was unreachable because `URL` parsing already rejects out-of-range IPv4 hosts; it was simplified after the test exposed the wrong failure path.

## Adversarial review (line-linked)

- `scripts/backup-lib.ts:69-110` — R-B3: production without `BACKUP_ALLOW_LOCAL_DYNAMODB=1` throws before an archive is created; flag with non-loopback host throws; managed DynamoDB keeps PITR path. Side effect: flag accepts any `127.x.x.x`, `localhost`, `[::1]`; URL userinfo/port parsing is handled by `new URL`.
- `scripts/backup-db.ts:302` — R-B3: policy check runs before `mkdir` and before DB dumps. `scripts/backup-db.ts:225` — R-B3: PITR check runs only when the endpoint is not the explicitly opted-in local endpoint.
- `scripts/offline-backup.sh:12-37` — R-B6: lock check, stopped-writer check, EXIT trap restarts both PM2 processes and runs readiness. Failure mode: if restart or readiness fails, service exits non-zero; backup archive may still exist in S3 and is valid.
- `scripts/backup-lib.ts:48-63` — R-B4: S3 URI must be `s3://...`; `scripts/s3-archive.ts` uploads manifest last after data files. Residual gap: partial uploads without manifest are cleanable by lifecycle after 14 days and are not valid archives.
- `scripts/health-watch.sh:15-52` — R-B2: readiness endpoints and explicit `/usr/local/bin` PATH. Verified on host.
- Host config: `.env` mode `600`; backup keys present; no AWS keys added. Residual risk: legacy `JWT_SECRET`/`SESSION_SECRET` values remain in `.env` although unused; remove in a later secret-rotation cleanup.
- **Not verified:** full restore drill from this archive (no isolated restore databases/buckets were created), and waiting for the first automatic 03:15 UTC timer execution. Same unit/service path was verified by the manual systemd run.
