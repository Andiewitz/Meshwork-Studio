# Finding your way around the backend

Start with [server/index.ts](../index.ts), then [server/routes.ts](../routes.ts):
they configure the Node server and connect its services. Most directories here
are modules in that same process, not separately deployed servers. The Go
[identity service](auth/README.md) is separate. NGINX sends `/api/v1/auth/*`
and `/api/v1/user/*` to it; Node verifies its signed assertions.

The [Connector Service](connector/README.md) runs independently. It serves MCP on its own origin and reaches the application through the private connector bridge.

The UI calls a saved diagram a **project**. Backend routes and storage call its
metadata a **workspace**. Its nodes and edges belong to **canvas**. Jenkos is
the AI assistant. These names are also part of existing API and data contracts.

| If you want to…                            | Read in this order                                                                                                                                                                          | Tests to start with                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Change project creation, sharing or access | [workspace startup](workspace/index.ts) → [routes](workspace/routes/workspace-routes.ts) → [storage](workspace/db/storage.ts)                                                               | `tests/integration/workspace/`, `tests/unit/workspace/routes.test.ts`                   |
| Change canvas loading or saving            | [canvas startup](canvas/index.ts) → [routes](canvas/routes/canvas-routes.ts) → [storage](canvas/db/storage.ts) and [snapshots](canvas/db/snapshots.ts)                                      | `tests/integration/canvas/`, `tests/system/canvas/`                                     |
| Change a login or session                  | [identity guide](auth/README.md) → [server entry](auth/cmd/server/main.go) → `auth/internal/httpapi/`                                                                                       | `tests/integration/auth/` and Go tests in `auth/internal/`                              |
| Change AI requests or provider choice      | [AI startup](ai/index.ts) → [routes](ai/routes/ai-routes.ts) → [resolver](ai/resolver/resolver.ts) → `ai/providers/`                                                                        | `tests/integration/ai/`, `tests/unit/ai/`                                               |
| Change live presence or collaboration      | [composition](../routes.ts) → [WebSocket setup](collaboration/websocket/index.ts) → [presence](collaboration/websocket/presence.ts) and [replay log](collaboration/websocket/replay-log.ts) | `tests/system/collaboration/`, `tests/integration/authz/collaborator-websocket.test.ts` |
| Change administrative metrics              | [metrics startup](metrics/index.ts) → [routes](metrics/routes/metrics-routes.ts) → [collector](metrics/collector/collector.ts)                                                              | `tests/integration/metrics/`, `tests/unit/metrics/`                                     |
| Understand legacy team data                | [team startup](team/index.ts) → [storage](team/db/storage.ts) and [internal routes](team/db/internal-routes.ts)                                                                             | `tests/unit/team/`                                                                      |

The public teams API is retired; the team module remains for legacy cleanup
and internal metrics. Do not assume a folder implies a public endpoint.
Folder (collection) endpoints live in [collection-routes.ts](workspace/routes/collection-routes.ts),
separate from project endpoints. Sharing and role endpoints live in
[collaborator-routes.ts](workspace/routes/collaborator-routes.ts).
AI conversation and message endpoints live in [conversation-routes.ts](ai/routes/conversation-routes.ts);
memory endpoints live in [memory-routes.ts](ai/routes/memory-routes.ts).
Provider key management lives in [key-routes.ts](ai/routes/key-routes.ts).
Canvas file imports have their own [route](canvas/routes/canvas-import-routes.ts),
including validation and warnings for rejected items.
Workspace deletion queues cleanup through [the outbox](workspace/outbox.ts);
canvas cleanup is handled by [canvas startup](canvas/index.ts) and
[purge-plans.ts](canvas/purge-plans.ts). Follow both sides when changing delete
behavior. AI and metrics are optional at startup; see `server/routes.ts` for
how unavailable services respond.

For commands and external dependencies, see the [testing guide](../../docs/development/TESTING.md).
