# Deploy Meshwork

New to operating Meshwork? Start with [operator orientation](../getting-started/OPERATING.md).

This guide describes the repository's host deployment scripts. Confirm the actual host, credentials, and deployment configuration before using them. A successful local build or a workflow file in Git does not prove that a particular environment is deployed or healthy.

## How the GitHub deployment works

The production workflow runs after the CI workflow succeeds on `main`. The staging workflow is configured for `develop`. Each builds the Node bundle and Go identity binary, uploads them to a separate staging directory on the host, and runs `scripts/activate-release.sh`.

Activation takes the same `.backup.lock` used by the offline backup wrapper. It saves a `previous-release.tar.gz` archive of the previous `dist` and package files, copies the staged release into place, restarts Node and Go, and runs `scripts/check-release.sh`. The check requires Node `/ready`, Go `/readyz`, and a valid provider response through local NGINX. A failure stops the workflow. It does not automatically roll back the release.

The production and staging workflows use different GitHub secrets. See [CI/CD](CI_CD.md) for their names. A push to another branch does not by itself satisfy the deployment workflows’ `main` or `develop` branch conditions. See [CI/CD](CI_CD.md#how-deployment-is-triggered) for the exact conditions.

## Check a deployment

Connect to the target host and change to its application directory. The workflows use `~/meshwork-studiov2`; confirm the actual path with the environment owner. Run the following on the host, replacing the path if needed. PM2 is the process manager that runs the Node application and Go identity service:

```bash
cd ~/meshwork-studiov2
pm2 list
bash scripts/check-release.sh
```

The check prints `Node, identity and ingress are ready` when all three local probes succeed; otherwise inspect its output and the service logs. Then test the public URL and sign in with an existing test account. Open a workspace, save an edit, and check that a second authorized client receives it. Do not create production accounts as a routine smoke test.

## If activation fails

Read the workflow output and service logs first. `previous-release.tar.gz` contains the previous Node bundle and package files. `meshwork-auth.old` holds the previous Go binary when one existed. The manual `scripts/deploy.sh` path retains `dist.old` and `meshwork-auth.old` instead.

Choose a rollback with the incident owner. Check database migration compatibility before restoring old code. Restore the appropriate saved artifacts, restart both services, rerun `scripts/check-release.sh`, and repeat the public smoke test. A code rollback does not undo database migrations or guarantee that active sessions remain valid.

## Manual deployment

`scripts/deploy.sh` builds and uploads from the operator's machine, then swaps the release under the backup lock. Read its `--help` and verify its target before running it. `scripts/deploy-remote.sh` is the host-side component used by the automated path. Running it directly operates on files already on the host.

For backup and recovery instructions, use [Recovery](RECOVERY.md). For credentials and rotation, use [Secrets](SECRETS.md).
