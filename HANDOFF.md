# Connector Service private beta handoff

**Status** — The service, app bridge, settings, review UI and MCP Apps viewer
work against a local, authenticated Meshwork stack. The next milestone is a
hosted beta with Claude and ChatGPT. Neither provider has been verified on a
real account. Public directory submissions are outside this beta.

Start on `astras-hand-connector`, based on `astras-hand-catalog`. Follow the
[service runbook](server/services/connector/README.md) for startup, the database
migration, environment variables, security boundaries and rollback.

## Evidence already collected

- MCP Inspector 2.19.0 discovered the tools through the authenticated Docker service.
- The Playwright journey exercises all ten tools with a local OAuth client,
  a signed-in Meshwork user, PostgreSQL, DynamoDB, Redis and a real editor.
  The viewer runs inside a sandboxed test host. Local tests cover access limits,
  retrying creation, edit conflicts, rejection, stale review, restoration,
  refresh and disconnect.
- A non-root container rendered the before-and-after images with text. The
  NGINX example passed a syntax check. The cloud Docker builder could not
  resolve the npm registry. Local validation used the lockfile with a prefilled
  npm cache mounted at build time. Run the normal Dockerfile in CI too.

## Next agent with hosting access

1. Obtain a dedicated HTTPS origin, DNS and TLS configuration, a restricted
   PostgreSQL database and private connectivity between the app and connector.
   No deployment destination or provider registration was supplied for this
   session. Keep credentials in the deployment's secret store.
2. Deploy matching Meshwork and Connector Service builds separately. Use the
   [NGINX locations](deploy/nginx/connector.locations.conf.example) on the
   connector host. Verify public requests cannot reach either private bridge.
   Confirm the app remains usable with the connector stopped.
3. Check the public OAuth discovery documents and a 401 challenge at `/mcp`.
   The issuer, resource, consent return URL and editor links must all name
   the intended deployment. Check the DB migration and both readiness probes.
4. Before admitting beta users, exercise a dropped response and a process
   restart during a save. A request key must identify one operation. Inspect
   unfinished `connector.changes` records with status `saving` together with
   the current revision. Never force-write an old snapshot. The project row,
   canvas and connector ledger use separate stores. A crash between commits
   can require reconciliation, especially when the project row is absent.
   Test retention and account-deletion cleanup against the deployment's
   data retention policy.

## Next agent with provider access

The environment's proxy denied access to the official client documentation.
Verify current client setup, account eligibility, redirect URIs, required
scopes, registration and interactive viewer support with each provider.
Start with the [OpenAI Apps SDK](https://developers.openai.com/apps-sdk/)
and [Claude support](https://support.claude.com/). Record the documentation
date and client version in this file.

- Register each assistant against the hosted `/mcp` URL. Populate
  `CONNECTOR_CALLBACKS` with exact verified redirect URIs for each client.
  Remove the local test callback. Never use wildcard matching. The current
  adapter uses dynamic client registration, PKCE S256, resource-bound tokens
  and the diagrams scope. Check any provider differences in
  `server/services/connector/oauth.ts` and `index.ts`.
- Connect both assistants with separate grants. Allow creation only for one.
  Request “Draw Checkout → Orders API → Postgres, then add an asynchronous
  queue for receipts.” Verify one private project appears, its preview opens
  the right editor, and a follow-up edit appears on the open canvas.
  The other assistant must see no project until granted access.
- Test the interactive preview in both hosts, including zoom, folds,
  inspection and the editor link. Verify image and link fallback when a host
  omits the viewer. Record screenshots with non-sensitive test data.
- Try to delete Postgres under conservative access. Expect denial. Enable full
  control with the warning. Expect a pending change, then reject it. Repeat,
  edit the project before approval and verify the old review cannot apply.
  Approve a fresh proposal, restore it and revoke the connection. Confirm a
  previous token gets HTTP 401. Check that demoting a collaborator to viewer
  prevents writes even with a previously full grant.

Record each actual result, outstanding failure and fix in a separate commit.
Only mark an assistant verified after its real account completes this flow.
