# Back up and restore Meshwork

New to operating Meshwork? Start with [operator orientation](../getting-started/OPERATING.md).

Use this guide for the current single-host deployment. A successful upload does not prove that a project can be restored. Keep recovery marked unverified until an isolated restore has succeeded with the same storage configuration used in production.

## What an archive contains

A version 3 archive contains five PostgreSQL service dumps, the DynamoDB canvas table, referenced canvas objects, saved architecture plans, and checksums. The `manifest.json` is uploaded last. A prefix without a manifest is incomplete. The backup-age monitor checks archive availability, but it does not restore a project or prove the contents are usable.

The backup stops the Node and Go processes while collecting data. On a single host, check for any additional writers before using it. A second host, a maintenance job, or a deployment writing during the capture can make the stores inconsistent.

## Before a backup

1. Choose an exclusive maintenance window. This interrupts the application. Ensure the host has space for a complete archive and the S3 destination has suitable retention and encryption.
2. On the host, configure `AUTH_DATABASE_URL`, `WORKSPACE_DATABASE_URL`, `TEAM_DATABASE_URL`, `JENKOS_DATABASE_URL` or `AI_DATABASE_URL`, `METRICS_DATABASE_URL`, `BACKUP_POSTGRES_SUPERUSER_URL`, `CANVAS_DDB_TABLE`, and `BACKUP_S3_URI`. PostgreSQL dump tools must be on `PATH` (the supported host installs `postgresql-client`). Enable DynamoDB point-in-time recovery for production managed tables. If the canvas uses local DynamoDB, set `BACKUP_ALLOW_LOCAL_DYNAMODB=1` with a loopback `DYNAMODB_ENDPOINT`; this opts into a backup without PITR. Set `BACKUP_PLANS_DISABLED=1` only when no plans are stored and no plan bucket is configured.
3. Configure `ARTIFACT_S3_BUCKET` and, if canvases use it, `CANVAS_S3_BUCKET`. Set `BACKUP_PLANS_DISABLED=1` only when the installation has never stored plans. If these values come from SSM, set `AWS_RUNTIME_PARAMETER_PATH` in the systemd environment file, for example `/meshwork-prod/runtime`. The instance role needs access to the parameters and source objects as well as the archive destination.
4. Check that PM2 has exactly one `meshwork` and one `meshwork-auth` process, and that both can shut down cleanly. The wrapper holds `.backup.lock` against the supported deployment paths. Stop other writers separately.

## Run a backup

From the application directory on the host, set `BACKUP_MAINTENANCE_WINDOW=single-host-pm2` in the service environment and start the service for the agreed window.

```bash
sudo systemctl start meshwork-backup.service
sudo systemctl status meshwork-backup.service
journalctl -u meshwork-backup.service -n 100 --no-pager
pm2 list
```

The wrapper stops both PM2 applications, runs the backup, restarts them, and checks readiness. If it fails, inspect the logs and confirm both processes are running. A forced host shutdown can prevent the restart. Check service state before reopening traffic. `npm run db:backup` is the lower-level runner. It requires `BACKUP_WRITERS_STOPPED=1` and does not stop or restart writers for you.

The timer installer enables a nightly schedule. Do not enable it until the interruption is acceptable and a manual backup and restore drill have passed. A persistent maintenance-window setting lets the timer stop the application on each run.

## Restore to isolated targets

Create empty PostgreSQL databases, a DynamoDB table, and separate object buckets. Give the drill credentials access to the restored buckets and deny access to source buckets. The names of the databases, DynamoDB table, and restore buckets must contain `restore-` followed by the chosen drill ID. The database targets must be empty. Do not use live targets.

Download one complete archive directory, including `manifest.json`, the database dumps, `canvas.ndjson`, and `objects.ndjson`. Set the following values in a private shell or environment file, using the isolated targets:

- `RESTORE_MODE=drill`, `RESTORE_DRILL_ID`, and `RESTORE_ARCHIVE_DIR`
- `RESTORE_AUTH_DATABASE_URL`, `RESTORE_WORKSPACE_DATABASE_URL`, `RESTORE_TEAM_DATABASE_URL`, `RESTORE_JENKOS_DATABASE_URL` and `RESTORE_METRICS_DATABASE_URL`
- `RESTORE_CANVAS_DDB_TABLE`, `RESTORE_CANVAS_S3_BUCKET`, and `RESTORE_ARTIFACT_S3_BUCKET`
- `RESTORE_DYNAMODB_ENDPOINT` and `RESTORE_S3_ENDPOINT` only when using non-AWS test services

Run `npm run db:restore:drill` with `NODE_ENV` set to a non-production value. The drill checks checksums, restores data, verifies object reads and canvas graphs, and compares workspace metadata and pending operations. It does not perform a production cutover.

Open a restored project with an authorized user, verify collaborator access and saved plans, then make and save an edit. Check pending jobs before starting workers. Record the archive ID, capture time, elapsed restore time, write interruption, checks performed, and any gaps. Test a missing object and a corrupt archive separately. Use fresh isolated targets after a failed or completed attempt.

## Reconcile a stuck reservation

A crash or ambiguous S3 error can leave an upload marker. A rolled-back workspace copy can leave a pending copy reservation. Backup or deletion may stop until an operator resolves these records.

1. Stop all application and background writers. Confirm any S3 requests from the stopped processes have settled. A timeout alone does not prove a remote write cannot still complete.
2. Inspect one workspace without changing it:

   ```bash
   node dist/recovery/reconcile-canvas.cjs WORKSPACE_ID
   ```

3. Review the output. A pending copy is protected if its workspace or an unfinished copy job exists in PostgreSQL. The tool leaves its payloads for the separate storage cleanup process.
4. Only after the stopped-writer and settled-upload checks, apply the reviewed changes:

   ```bash
   BACKUP_WRITERS_STOPPED=1 CANVAS_UPLOADS_SETTLED=1 \
     node dist/recovery/reconcile-canvas.cjs WORKSPACE_ID --apply
   ```

   These flags are operator attestations. The tool cannot independently prove no other host or S3 request is writing. Retry the backup or deletion afterward and inspect the result.

For production recovery, choose an incident owner, validate restored targets separately, and plan the cutover. The drill never overwrites production stores.
