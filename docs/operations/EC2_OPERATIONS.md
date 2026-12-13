# EC2 Operations — running the live server

> Status: active · Updated: 2026-12-08 · Context: day-to-day care of the
> production EC2 box (start, stop, logs, restarts). Deploying new code lives in
> [`SCRIPTS.md`](./SCRIPTS.md) and [`DEPLOYMENT.md`](./DEPLOYMENT.md).

Think of the EC2 instance as the always-on computer that serves the website.
This guide is about keeping that computer happy. For the full production facts
table (ports, topology, app dir), see
[`DEPLOYMENT.md`](./DEPLOYMENT.md#production-facts).

## Quick reference

| Thing      | Value                                                                               |
| ---------- | ----------------------------------------------------------------------------------- |
| Domain     | `https://meshwork-studio.duckdns.org`                                               |
| AWS region | `us-east-1`                                                                         |
| Instance   | `i-0a96823caafbf35b6` (Ubuntu 22.04, t3.small)                                      |
| Elastic IP | `3.208.238.240` (`eipalloc-0e619a40d6431fd8f`) — DuckDNS must point here            |
| SSH        | `ssh -i ssh-keys/Mesh-EC2.pem ubuntu@meshwork-studio.duckdns.org` (key `chmod 400`) |
| App folder | `/home/ubuntu/meshwork-studiov2`                                                    |

### The static address

The instance's public IPv4 is an **Elastic IP**, `3.208.238.240`. That address is
what `meshwork-studio.duckdns.org` must resolve to; it is the only name the TLS
certificate is issued for. A plain (non-elastic) address is reassigned on every
stop/start, which silently breaks the site until the DNS record is updated — so
if the site stops loading after a restart, check the record before anything else:

```bash
dig +short meshwork-studio.duckdns.org      # must print 3.208.238.240
```

To repoint it, update DuckDNS (`ip=3.208.238.240`) in their dashboard or with your
token: `curl "https://www.duckdns.org/update?domains=meshwork-studio&token=<TOKEN>&ip=3.208.238.240"`.

The Elastic IP is managed by Terraform (`infra/aws/network.tf`, resource
`aws_eip.app`); don't allocate or reassociate it by hand.

## Starting everything

One command wakes the box, starts services, and checks health:

```bash
meshwork-start              # push current dist/, start all, health-check
meshwork-start --no-push    # start services only (no upload)
meshwork-start --ssh        # start all, then open an SSH shell
```

(Without the global install: `./scripts/start.sh` with the same flags.)
Changed code? Run `meshwork-deploy` instead — `start` never builds.
Details: [`SCRIPTS.md`](./SCRIPTS.md).

**What it does behind the scenes:** starts the EC2 instance if stopped → waits
for SSH → starts Docker, nginx, and the PM2 apps → probes `/health`.

## Stopping the box (saves money)

When nobody needs the site, stop the instance so AWS stops billing compute:

```bash
aws ec2 stop-instances --instance-ids i-0a96823caafbf35b6 --region us-east-1
```

Stopping does not change the address — the Elastic IP stays attached to the
instance across restarts. (An allocated Elastic IP that is _not_ attached to a
running instance is billed separately; the association here is intentional.)

Or press Stop in the AWS console. Start again with `meshwork-start`.

## Deploying new code

Don't follow manual build/upload/restart steps — the scripts do it for you:

- New code → live: [`SCRIPTS.md`](./SCRIPTS.md) (`meshwork-deploy`)
- Full runbook (CI path, rollback, fresh box): [`DEPLOYMENT.md`](./DEPLOYMENT.md)

## Looking inside the box

```bash
ssh -i ssh-keys/Mesh-EC2.pem ubuntu@meshwork-studio.duckdns.org
```

Once in:

```bash
pm2 status            # are the apps running?
pm2 logs meshwork     # live backend logs
pm2 restart meshwork  # restart the backend
pm2 save              # remember state across reboots

docker compose ps               # are postgres/redis/dynamodb up?
docker compose logs --tail=100  # dependency logs

sudo nginx -t              # check nginx config syntax
sudo systemctl reload nginx

curl -i http://localhost:5000/health   # health, from inside
curl -i https://meshwork-studio.duckdns.org/health   # health, from outside
```

Restart a dependency only after checking what failed (`docker compose ps`
first). For backups and disaster recovery, see [`RECOVERY.md`](./RECOVERY.md).
