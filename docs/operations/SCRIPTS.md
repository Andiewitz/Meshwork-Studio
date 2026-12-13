# Scripts for operators

New to operating Meshwork? Start with [operator orientation](../getting-started/OPERATING.md).

These commands fall into two groups: local commands run on your own computer;
host commands connect to an EC2 virtual machine and can affect the live site.
An offline backup is a backup taken while the applications that write data are
stopped. Coordinate host changes with the person running a backup or deployment.

Run the commands below in a terminal from the repository root: the directory
containing `package.json` and `scripts/`. If you are unsure where you are, run
`pwd` to print the current directory and `ls package.json` to check for the
project file. The optional shortcuts described below work from any directory.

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

## Before connecting to a host

You need the correct hostname or EC2 instance ID, an SSH user and private key,
and permission to access the host. SSH is the encrypted connection used to run
commands remotely. Ask the infrastructure owner for the correct values; the
repository cannot tell you which machine is live. If using an instance ID to
start or discover a machine, you also need the AWS command-line tool configured
for the right account and region. See [host connection settings](#host-connection-settings).

To see what the scripts accept without connecting or changing anything, run:

```bash
./scripts/start.sh --help
./scripts/deploy.sh --help
```

## Starting a host

`./scripts/start.sh` does **not** build. Without `--no-push`, it uploads your
local `dist/` and replaces the host's `dist/`, keeping the former directory as
`dist.old`. This can put older code live. The upload uses a unique staging directory. The swap and service restarts hold
the backup lock; `--no-push` also holds it while restarting services. If a
backup or another supported activation holds the lock, start fails rather than
interrupting it. A failed or interrupted upload may leave a `.start-stage.*`
directory on the host; inspect it before removing it.

The script attempts to start the instance, Docker containers (packaged services),
NGINX (the web proxy), and PM2 processes (the managed application processes).
Both application processes must already be registered with PM2; a missing or
failed restart stops the command. It then runs the release readiness check for
Node, identity, and local ingress. A passing check does not replace a public
site and workspace test; see [Deployment](DEPLOYMENT.md#check-a-deployment).

Use `--ssh` to open a shell afterward, and `--help` for the script's options.

## Manual deployment

`./scripts/deploy.sh` builds the Node bundle and a Linux amd64 Go auth binary,
uploads them, then swaps and restarts under `.backup.lock`. It checks release
readiness afterwards. `--skip-build` uses the existing local `dist/`;
`--skip-auth` leaves the existing auth binary in place. Either option can
produce a mixed or stale release, so verify compatibility before using it.

A build is a set of files generated from source code. `dist/` holds the Node
application build; the Go auth binary is the executable for sign-in. The backup
lock is a host file used to prevent activation and an offline backup from
running at the same time.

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
