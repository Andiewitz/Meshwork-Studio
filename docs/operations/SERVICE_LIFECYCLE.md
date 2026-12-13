# Service startup, readiness, and shutdown

This page describes the Node server. The Go identity service has its own
`/readyz` endpoint. To check a deployed release, use
[Deployment](DEPLOYMENT.md#check-a-deployment), which checks both services and
local NGINX.

## Startup and optional services

Node applies Workspace and Team migrations before mounting routes. A failure in
either stops startup. AI and Metrics are optional: a configuration, migration,
or startup failure leaves the document server running and their routes return a
service-unavailable response. Fix the cause in configuration or logs, then
restart Node to retry startup.

Each migration session holds a PostgreSQL advisory lock while inspecting and
applying migrations. This coordinates versions of the runner that acquire that
lock on the same database. Older versions that do not acquire it are not
coordinated; do not run old and new migration runners concurrently. Check
migration compatibility before rolling back code.

## Health endpoints

| Endpoint                    | Meaning                                                                                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/live`                     | The Node process responds; no downstream dependency is checked.                                                                                      |
| `/health` or `/healthz`     | Checks Workspace PostgreSQL and Redis when configured. It does not establish Canvas readiness.                                                       |
| `/ready`                    | Requires completed startup, Workspace PostgreSQL, configured Redis, and an active DynamoDB Canvas table. Returns 503 when not ready.                 |
| `/internal/v1/capabilities` | Reports AI, Metrics, and Canvas state. Requires `X-Internal-Key` matching `INTERNAL_API_KEY`; keep this route inaccessible through the public proxy. |

If `/ready` fails, inspect its `checks` for PostgreSQL and Redis, then the Node
logs for startup or Canvas errors. The response does not include a separate
Canvas result. Canvas readiness needs `dynamodb:DescribeTable`; it does not
verify S3 permissions or existing overflow objects. AI and Metrics report their
startup state and current database probe through the internal endpoint; they do
not test external AI providers. Do not put internal keys into logs or shared
terminal transcripts.

## Shutdown

On SIGTERM or SIGINT, Node marks itself unready, rejects new application work,
closes WebSockets, stops outbox claims, and drains active requests and outbox
work before closing its resources. The process exits unsuccessfully if it has
not finished within 15 seconds. Callers or durable queues must retry unfinished
work. The automated checks use mocks and a local HTTP server; concurrent
PostgreSQL migration runners, real DynamoDB/S3, and deployment-time SIGTERM
still need infrastructure-backed verification.

## Jenkos database

At runtime Jenkos uses `JENKOS_DATABASE_URL` when set, otherwise
`AI_DATABASE_URL`. Backup tooling uses the same precedence. Compose provisions
both database names, but runtime does not merge their data. Before removing a URL
or database, inventory the actual data and backups and test restoration. When
rolling back, restore a compatible application version and its configuration
together; an older migration runner may not honor the advisory lock.
