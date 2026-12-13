# Operating the EC2 host

Use this page to inspect or restart an existing host. For a release, use
[Deployment](DEPLOYMENT.md); for a backup or restore, use
[Recovery](RECOVERY.md). Confirm the AWS account, region, instance, SSH host,
and app directory against your current infrastructure before acting. Repository
files cannot establish the live host's state.

## Inspect the host

Connect using the SSH host, user, and private key supplied by your environment.
On the host, from the application directory:

```bash
pm2 list
pm2 logs meshwork --lines 100
pm2 logs meshwork-auth --lines 100
sudo docker ps -a
sudo systemctl status nginx --no-pager
bash scripts/check-release.sh
```

The release check probes Node and auth readiness and the local NGINX auth
provider route. A passing check does not replace testing the public site and an
authenticated workspace. See [Deployment: check a deployment](DEPLOYMENT.md#check-a-deployment).
The repository's Compose file names the dependency containers
`meshwork-postgres`, `meshwork-redis`, and `meshwork-dynamodb-local`; the host
may use different services. Check its actual configuration before restarting
anything. To inspect a container's logs, use `sudo docker logs --tail 100 NAME`.

## Restart services

Investigate failed checks and logs first. Coordinate restarts with backup and
deployment work: starting writers during an offline backup invalidates its
maintenance window. If the host uses the repository's PM2 process names, an
operator can restart the affected process with `pm2 restart meshwork` or
`pm2 restart meshwork-auth`. Check readiness and the public site afterwards.
Restart dependencies only after identifying the affected dependency and its
impact on users.

From a configured operator checkout, `./scripts/start.sh --no-push` attempts to
start the host and restart services without uploading a build. Its health
warnings are not a readiness guarantee. **Omitting `--no-push` uploads and
swaps your local build.** See [Scripts](SCRIPTS.md#starting-a-host) before use.

For an NGINX configuration change, check `sudo nginx -t` before
`sudo systemctl reload nginx`. A failed syntax check means the reload should
not proceed.

## DNS and instance state

If the site stops resolving after an instance restart, compare `dig +short
YOUR_HOSTNAME` with the address currently associated with the intended instance
in AWS. The Terraform configuration declares an Elastic IP, but the repository
alone does not prove its current association or DNS record. Make changes through
the infrastructure owner's normal process; do not paste DNS provider tokens
into shell commands or incident logs.

Stopping an instance interrupts the application and may affect scheduled
backups. Coordinate the maintenance window, identify the correct instance and
region in AWS, and confirm the restart and recovery procedure before stopping
it. AWS billing can continue for attached storage and allocated addresses.
