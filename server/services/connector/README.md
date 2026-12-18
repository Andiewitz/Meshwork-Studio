# Connector Service

The standalone Node process exposes Meshwork over Streamable HTTP at `/mcp`.
It serves the MCP Apps viewer and the OAuth authorization server. A connection
starts with zero project access. The signed-in user grants access in
**Settings → MCP / Connectors**. A project shared by URL conveys no MCP rights.

## Run locally

Use Node 22.12 or later, PostgreSQL and the normal [Meshwork local setup](../../../docs/getting-started/CONTRIBUTING.md).
Install dependencies from the repository root with `npm ci`. Create a separate
database owned by a restricted connector role. Keep credentials outside Git.

Configure the main Node app and Connector Service with the same random
`CONNECTOR_INTERNAL_KEY` (generate once with `openssl rand -hex 32`).
Only the main app needs `CONNECTOR_INTERNAL_URL=http://127.0.0.1:5011`.
Restart it after adding these variables. Pass the following environment to
Connector Service and its migration command using your secret manager.

| Variable                           | Local value or meaning                                                      |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `CONNECTOR_DATABASE_URL`           | Connection string for the dedicated database                                |
| `CONNECTOR_INTERNAL_KEY`           | Shared bridge key, minimum 32 characters                                    |
| `CONNECTOR_APP_URL`                | `http://127.0.0.1:5000` for private API calls                               |
| `STUDIO_ORIGIN`                    | `http://localhost:5000` for consent and editor links                        |
| `CONNECTOR_ORIGIN`                 | `http://localhost:5011` for public discovery                                |
| `CONNECTOR_CALLBACKS`              | `{"Test assistant":["http://127.0.0.1:4911/callback"]}` for Playwright only |
| `CONNECTOR_BIND`, `CONNECTOR_PORT` | Defaults to loopback and 5011 outside Docker                                |
| `CONNECTOR_PROXY`                  | Set to `1` only behind one trusted proxy that overwrites forwarded headers  |

Origins have no trailing slash. The connector uses environment variables
directly. Keep the auth signing key, app database credentials and AI keys
out of its environment.

From the repository root, with PostgreSQL client tools installed, run

```sh
npm run migrate -w @meshwork/connector-service
npm run build -w @meshwork/connector-service
npm start -w @meshwork/connector-service
```

The migration is idempotent. Use `npm run dev -w @meshwork/connector-service`
for development. The SDK serves OAuth discovery at
`/.well-known/oauth-authorization-server` and resource discovery at
`/.well-known/oauth-protected-resource/mcp`. Unauthenticated MCP requests return
401 with the discovery challenge. A successful connection still needs a grant.

## Deploy separately

Build from the repository root with
`docker build -f server/services/connector/Dockerfile -t meshwork-connector:beta .`.
Run the migration as a separate job and launch this image on a private network.
The image runs as the node user and listens on port 5011. Use network-specific
addresses for the main app and database. Inside an isolated container, loopback
belongs to that container.

Give the connector its own HTTPS origin. Route only the public MCP, discovery
and OAuth endpoints to it. Use [the NGINX example](../../../deploy/nginx/connector.locations.conf.example)
inside the TLS virtual host. Keep both directions of the private bridge
inaccessible from public ingress. Restrict private network access and protect
traffic across machines with TLS. Disable logging of request bodies, query
strings and authorization headers. Restrict both OAuth registration and
consent to exact provider redirect URIs verified for this deployment.

`GET /health` checks process liveness. `GET /ready` queries the connector database.
Check the app's own readiness separately. Monitor tool outcome and duration
logs, HTTP 401 and 403 rates, pending reviews and revision conflicts. Do not
export diagram contents, tokens or OAuth parameters. Protect database backups
as private project data. The minute cleanup job expires proposals after 24
hours and removes saved graph payloads after 30 days. Change metadata remains.

To roll back, remove the connector's public route, stop its process and unset
the app bridge configuration. Keep the database for recovery and grant
revocation. Existing Meshwork projects remain in the workspace and canvas stores.

## Test the integration

With the local Test assistant callback above and disposable developer accounts,
run the browser test against the live stack. Use a private path for the Go
auth service's development email log.

```sh
NODE_ENV=test BASE_URL=http://localhost:5000 E2E_CONNECTOR=1 \
  E2E_AUTH_LOG="$IDENTITY_LOG" npm run test:e2e -- --grep 'connects a private MCP'
```

The test uses a real consent page and PKCE exchange, local JSON-RPC requests,
a sandboxed test host for the viewer and a live editor. The local callback is
intercepted by Playwright. It requires no external AI account.

## Tool behavior

- `list_projects`, `get_component_catalog`, `get_diagram`, `inspect_diagram` and
  `preview_diagram` provide context, diagnostics and a read-only interactive view.
- `create_diagram` requires the creation switch. Supply a title, stable request
  key, components and connections. The new project is private and receives
  conservative access for just that assistant.
- `update_diagram` adds graph items and edits component labels and colors.
  `organize_diagram` requires full control. Writes use a stable request key and
  the current base revision. Retry identical requests with the same key.
- `propose_destructive_change` requires full control and creates a pending
  proposal. `get_change_status` retrieves its state. Only a signed-in user with
  current access can approve the reviewed revision through the Meshwork UI.
  There are no sharing, membership, project deletion or approval tools.
