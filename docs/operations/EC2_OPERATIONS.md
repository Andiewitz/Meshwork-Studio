# Operating the EC2 host

Use this page to inspect or restart an existing host. For a release, use
[Deployment](DEPLOYMENT.md); for a backup or restore, use
[Recovery](RECOVERY.md). Confirm the AWS account, region, instance, SSH host,
and app directory against your current infrastructure before acting. Repository
files cannot establish the live host's state.

## Connect to the host

An EC2 instance is a virtual machine in AWS. SSH opens a remote terminal on that
machine. You need the host name, SSH user, private key path, and application
directory from the person who manages the environment. Check that they refer to
the intended environment before connecting. For example, on your own computer:

```bash
ssh -i /path/to/private-key USER@HOST
```

Replace the key path, `USER`, and `HOST` with the values supplied to you; do
not share the private key. Once connected, change to the application directory
supplied by the operator, for example `cd /path/to/application`. The rest of
this section runs in that remote terminal, not on your laptop.

## Inspect the host

Start with process and dependency status. PM2 manages the Node application and
Go sign-in processes. Docker runs packaged services; NGINX receives web requests
and routes them to the application. The commands below inspect them without
restarting them:

```bash
pm2 list
pm2 logs meshwork --lines 100 --nostream
pm2 logs meshwork-auth --lines 100 --nostream
sudo docker ps -a
sudo systemctl status nginx --no-pager
bash scripts/check-release.sh
```

`pm2 list` shows process status; the two `pm2 logs` commands print recent
application and sign-in logs and then return to the prompt. `docker ps -a`
shows containers, including stopped ones. `systemctl status` shows whether
NGINX is running. If a process or container is stopped, or a command reports an
error, inspect its logs and identify the cause before restarting it.

The release check probes Node and auth readiness and the local NGINX auth
provider route. It prints `Node, identity and ingress are ready` on success; on
failure it prints `Deployment failed readiness checks` and exits unsuccessfully. A passing check does not replace testing the public site and an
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
start the host and restart services without uploading a build. It fails if either application restart or the release readiness check fails.
A passing check does not establish the public user journey. **Omitting `--no-push` uploads and
swaps your local build.** See [Scripts](SCRIPTS.md#starting-a-host) before use.

For an NGINX configuration change, check `sudo nginx -t` before
`sudo systemctl reload nginx`. A failed syntax check means the reload should
not proceed.

## DNS and instance state

If the site stops resolving after an instance restart, run `dig +short
YOUR_HOSTNAME` on a computer with DNS tools, replacing `YOUR_HOSTNAME` with the
site's hostname. Compare the returned address with the address currently
associated with the intended instance in AWS. DNS translates a hostname into
the address clients connect to. The Terraform configuration declares an Elastic IP, but the repository
alone does not prove its current association or DNS record. Make changes through
the infrastructure owner's normal process; do not paste DNS provider tokens
into shell commands or incident logs.

Stopping an instance interrupts the application and may affect scheduled
backups. Coordinate the maintenance window, identify the correct instance and
region in AWS, and confirm the restart and recovery procedure before stopping
it. AWS billing can continue for attached storage and allocated addresses.
