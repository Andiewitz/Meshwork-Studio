# deploy/ — Infrastructure Artifacts Only

Scripts live in [`/scripts`](../scripts). The **deployment runbook** is
[`docs/operations/DEPLOYMENT.md`](../docs/operations/DEPLOYMENT.md); the secrets inventory is
[`docs/operations/SECRETS.md`](../docs/operations/SECRETS.md).

## Files in this folder

| File               | Purpose                                                                 |
| ------------------ | ----------------------------------------------------------------------- |
| `nginx/`           | The one reverse proxy route table and its two upstream sets. See below. |
| `ec2-user-data.sh` | First-boot provisioning: Docker, NGINX, base tooling                    |
| `rds-setup.md`     | AWS CLI commands for managed RDS if you outgrow on-instance Postgres    |

Quick links:

- Deploy: `./scripts/deploy.sh` (local dist-swap) or push to `main` (GitHub Actions)
- Start/restart host services: `meshwork-start` (or `./scripts/start.sh`); it does not build or upload
- Architecture of the auth split: [`docs/AUTH_ARCHITECTURE.md`](../docs/AUTH_ARCHITECTURE.md)

## NGINX: one route table, two upstream sets

`nginx/meshwork.conf.template` holds every routing rule. It has one placeholder,
`${MESHWORK_WEB_ROOT}`, for the static file root. The `upstream` blocks live in
separate files because the addresses differ per environment:

| File                           | Used by        | Upstreams                          |
| ------------------------------ | -------------- | ---------------------------------- |
| `nginx/meshwork.conf.template` | both           | —                                  |
| `nginx/upstreams.host.conf`    | EC2 host       | `127.0.0.1:5000`, `127.0.0.1:8081` |
| `nginx/upstreams.docker.conf`  | frontend image | Compose service names              |

Both consumers name the targets `meshwork_app` and `meshwork_auth`, so a route
change is one edit in one file.

- Host: `scripts/deploy-remote.sh` fills the placeholder with the real checkout
  path (`<repo>/dist/public`), installs both files, then runs `sudo nginx -t`
  before the reload. No path is hardcoded, so it cannot point at a folder that
  does not exist.
- Image: `Dockerfile` copies the template to `/etc/nginx/templates/`; the nginx
  entrypoint renders it on boot with `NGINX_ENVSUBST_FILTER=MESHWORK_`.

Validate a change with `sudo nginx -t` on the host. The canonical deployment
directory is in [`DEPLOYMENT.md`](../docs/operations/DEPLOYMENT.md).
