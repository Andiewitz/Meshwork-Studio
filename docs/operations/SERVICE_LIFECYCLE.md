# Service startup, readiness, and shutdown

This page describes the Node server. The Go identity service has its own
`/readyz` endpoint. To check a deployed release, use
[Deployment](DEPLOYMENT.md#check-a-deployment), which checks both services and
local NGINX.

## The pieces involved

The Node server handles workspace and document requests. The Go identity service
handles sign-in. PostgreSQL stores application data; Redis supports features
such as presence and rate limits; DynamoDB stores Canvas data, with S3 used for
larger overflow objects. NGINX is the web proxy in front of the services.

A migration changes a database schema (its tables or other structure) so a
version of the application can use it. A readiness check asks whether a service
is ready to accept work; a liveness check only asks whether its process responds.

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

## Check Node from the host

In a terminal connected to the application host, run:

```bash
curl -i http://127.0.0.1:5000/live
curl -i http://127.0.0.1:5000/ready
```

`127.0.0.1` means the machine where you run the command. These examples use
the repository's default Node port, 5000; check the host configuration if it
uses a different port. `-i` shows the HTTP status line as well as the response.
A ready Node server returns HTTP 200 with `"status":"ready"`; HTTP 503 means
it is not ready. A connection error means no response was received, so check
that the process is running and that you used its configured port.

These two commands do not check Go identity or NGINX. For the combined release
check and public-site follow-up, use [Deployment](DEPLOYMENT.md#check-a-deployment).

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

SIGTERM and SIGINT are operating-system signals requesting that a process
stop. Draining means letting work already in progress finish while declining
new work. On either signal, Node marks itself unready, rejects new application work,
closes WebSockets, stops outbox claims, and drains active requests and outbox
work before closing its resources. The process exits unsuccessfully if it has
not finished within 15 seconds. Callers or durable queues must retry unfinished
work. The automated checks use mocks and a local HTTP server; concurrent
PostgreSQL migration runners, real DynamoDB/S3, and deployment-time SIGTERM
still need infrastructure-backed verification.

## Jenkos database

Jenkos is the AI service's database configuration. At runtime Jenkos uses `JENKOS_DATABASE_URL` when set, otherwise
`AI_DATABASE_URL`. Backup tooling uses the same precedence. Compose provisions
both database names, but runtime does not merge their data. Before removing a URL
or database, inventory the actual data and backups and test restoration. When
rolling back, restore a compatible application version and its configuration
together; an older migration runner may not honor the advisory lock.
