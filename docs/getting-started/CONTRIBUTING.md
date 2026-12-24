# Run Meshwork locally and make a first change

This guide starts a local copy of Meshwork with Docker Compose. It does not
connect to or deploy the live site. You need Git, Node.js 22.12 or later, npm,
and Docker with the Compose plugin. Start Docker before running the commands.
Go is needed for native identity-service development, but the Docker path builds
that service in a container.

## 1. Get the code and local configuration

In a terminal on your computer:

```bash
git clone https://github.com/Andiewitz/Meshwork-Studio.git
cd Meshwork-Studio
npm ci
npm run setup
```

`npm ci` installs the versions in the lockfile. Setup creates an ignored `.env`
file containing local development credentials. Do not commit it or use it for
production. If an existing `.env` is incomplete, setup leaves it untouched and
reports missing settings. Back up any custom values before considering its
`--force` option, which replaces the file.

## 2. Start and check the application

```bash
docker compose up --build
```

The first build downloads images and may take time. Leave this terminal open;
Compose displays logs there. Open `http://localhost:5000` in your browser once
the services have started. In another terminal in the same repository, check:

```bash
docker compose ps
```

The frontend, backend, identity, PostgreSQL, Redis, and DynamoDB Local services
should be running. The one-time `canvas-volume-init` container may have exited
successfully. If the page is unavailable, read the logs in the first terminal or
run `docker compose logs --tail=100` in the second. Check Docker is running and
that local ports 5000, 5434, 6379, and 8000 are available. Do not stop an
unrelated service to free a port without understanding its use.

### Verify a local account

Create an account at `http://localhost:5000/register`. With the configuration
created by `npm run setup` and no SMTP host, the identity service writes the
verification email to its local log. In a second terminal, run:

```bash
docker compose logs --tail=100 meshwork-auth
```

Find the `email (dev console transport)` entry for the address you registered
and open its verification link in your browser. The link contains a private,
short-lived token. Do not share the log. If SMTP is configured, check that
mailbox instead. Once signed in, try [your first project](USING-MESHWORK.md).

## 3. Make a visible change and run a check

The dashboard calls a saved diagram a project. In the code and API, a project
is called a workspace. Its canvas is the diagram itself. A collaborator is a
person granted access, and a collection is a private folder. The Go identity
service owns accounts and sign-in.

Create a branch with your normal Git workflow. Open `client/src/pages/Home.tsx`
and find `Recently updated`. Change the two occurrences to `Updated recently`.
The second occurrence controls sorting, so both must match. Inspect the change:

```bash
git diff
npm run test:client -- client/src/components/ui/shell-sketch.test.tsx
npm run check
```

A passing test reports a test file and its test count. Compose serves a built
frontend, so rebuild it to see the change:

```bash
docker compose up -d --build meshwork-frontend
```

Refresh `http://localhost:5000/home`. The project list tab should now say
**Updated recently**. If it does not, check `docker compose ps` and the build
output. A browser refresh alone cannot rebuild the image. See the README for
native development with hot reload.

## Where do I change something?

For a request-by-request tour of the backend services, start with the
[backend service map](../../server/services/README.md).

| Task                         | Start here                                                         |
| ---------------------------- | ------------------------------------------------------------------ |
| Dashboard and project list   | `client/src/pages/Home.tsx`                                        |
| Project creation and sharing | `client/src/features/projects/`                                    |
| Canvas editor                | `client/src/pages/Workspace.tsx`                                   |
| Canvas saving and recovery   | `client/src/features/canvas/persistence/use-canvas-persistence.ts` |
| Project API and access       | `server/services/workspace/routes/workspace-routes.ts`             |
| Account and sign-in          | `server/services/auth/`                                            |
| Service migrations           | `server/services/<service>/db/migrations/`                         |

The product calls a saved diagram a **project**. Older code, database tables,
and API routes call the same record a **workspace**; for example,
`/api/v1/workspaces` is the project API. The `features/projects` directory
handles the dashboard, project actions and sharing. `features/workspace`
contains the editor interface, while `features/canvas` contains the diagram's
nodes, editing and persistence. The internal name `jenkos` refers to Cleo, the AI assistant.
These terms appear in persisted data and API contracts, so changing a label
does not mean those contracts can be renamed without a migration.

In the workspace and canvas feature directories, React component files use
PascalCase (`WorkspaceHeader.tsx`), and hooks and other modules use kebab-case
(`use-canvas-persistence.ts`, `node-registry.ts`). Keep a test next to the
module it exercises when there is already a colocated test; broader integration
and system tests live under `tests/`.

Run `npm run test:fast` for client, unit and integration tests. The
[testing guide](../development/TESTING.md) covers focused commands and the
additional services needed for system tests. See
[Contributing](../../CONTRIBUTING.md) for the pull request process. One passing
test does not verify the entire application.

## Stop the local stack

Press Ctrl+C in the terminal running Compose, then run `docker compose down`
from the repository root. This removes the containers and retains their data
volumes. `docker compose down -v` also deletes those volumes and the local data
in them; use it only if you intend to erase that data.

For native Node and Go development with hot reload, see the alternative setup
in the [README](../../README.md#option-2-native-nodego-development).
