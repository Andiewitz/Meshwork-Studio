# Scripts for operators

Run commands below from the repository root unless you installed the optional
shortcuts. Confirm the target host and coordinate with anyone running a backup
or deployment before changing a live service.

## Choose a command

| Task                                  | Command                         | Effect                                                            |
| ------------------------------------- | ------------------------------- | ----------------------------------------------------------------- |
| Develop locally                       | `npm run dev`                   | Starts the development server.                                    |
| Build locally                         | `npm run build`                 | Produces `dist/`; does not deploy it.                             |
| Inspect configuration                 | `npm run diagnose`              | Checks local configuration.                                       |
| Deploy a tested release               | See [Deployment](DEPLOYMENT.md) | GitHub Actions deploys successful CI runs on `main` or `develop`. |
| Restart an existing host installation | `./scripts/start.sh --no-push`  | Starts or restarts services without uploading a local build.      |
| Run a manual deployment               | `./scripts/deploy.sh`           | Builds locally and changes the remote installation.               |
| Back up or rehearse recovery          | See [Recovery](RECOVERY.md)     | Requires a maintenance window and appropriate targets.            |

## Starting a host

`./scripts/start.sh` does **not** build. Without `--no-push`, it uploads your
local `dist/` and replaces the host's `dist/`, keeping the former directory as
`dist.old`. This can put older code live. The upload and swap do not acquire the
backup lock, so do not run them during an offline backup. `--no-push` avoids the
upload but still restarts services; do not use it during backup maintenance.

The script attempts to start the instance, Docker containers, NGINX and PM2
processes, then reports health responses. Some service start failures and failed
health responses are warnings, so its completion message does not establish
readiness. Check `pm2 list` and run `bash scripts/check-release.sh` on the host;
see [Deployment](DEPLOYMENT.md#check-a-deployment).

Use `--ssh` to open a shell afterward, and `--help` for the script's options.

## Manual deployment

`./scripts/deploy.sh` builds the Node bundle and a Linux amd64 Go auth binary,
uploads them, then swaps and restarts under `.backup.lock`. It checks release
readiness afterwards. `--skip-build` uses the existing local `dist/`;
`--skip-auth` leaves the existing auth binary in place. Either option can
produce a mixed or stale release, so verify compatibility before using it.

The script compares file modification times and asks before overwriting a newer
remote bundle. Timestamps are only a warning, not proof of which commit is
newer. It keeps `dist.old` and, when replaced, `meshwork-auth.old`; see the
[deployment failure guidance](DEPLOYMENT.md#if-activation-fails) before rollback.
The manual path and the GitHub Actions path stage and activate releases
differently; do not run them concurrently.

## Host connection settings

| Variable                   | Purpose                                              | Default                                        |
| -------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| `MESHWORK_DOMAIN`          | Hostname used to connect.                            | None                                           |
| `MESHWORK_EC2_INSTANCE_ID` | Instance to start or discover through the AWS CLI.   | None                                           |
| `MESHWORK_SSH_USER`        | SSH user.                                            | `ubuntu`                                       |
| `MESHWORK_SSH_KEY`         | SSH private key path.                                | First existing key in the script's search list |
| `AWS_REGION`               | Region for EC2 commands.                             | `us-east-1`                                    |
| `REMOTE_APP_DIR`           | Remote application directory override, if it exists. | Auto-detected                                  |

See `scripts/lib/ec2-common.sh` for host and key resolution. An instance ID
requires AWS CLI access. Verify the selected host and directory in the script
output before proceeding.

## Optional shortcuts

`./scripts/install-global.sh` creates `meshwork-start` and `meshwork-deploy`
symlinks in `~/.local/bin`. The commands run the scripts in this checkout; the
same cautions apply. Add that directory to `PATH` if needed. Run
`./scripts/install-global.sh --uninstall` to remove the shortcuts.

## Other operational scripts

| Script                            | Use                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `scripts/offline-backup.sh`       | Coordinates stopped writers and invokes the backup; see [Recovery](RECOVERY.md). |
| `scripts/install-backup-timer.sh` | Installs the systemd backup timer.                                               |
| `scripts/provision-dynamodb.mjs`  | Creates the Canvas table; verify the endpoint and account first.                 |
| `scripts/activate-release.sh`     | Host-side activation used by the GitHub deployment workflows.                    |
| `scripts/deploy-remote.sh`        | Host-side deployment component, called during activation.                        |
| `scripts/no-auth-bypass.sh`       | Checks runtime code for the forbidden auth bypass.                               |
