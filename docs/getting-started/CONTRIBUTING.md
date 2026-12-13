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

Account creation or verification can require email configuration. If sign-in
is blocked, check the identity logs and the configuration of your local email
provider; the generated configuration alone does not establish email delivery.
Once signed in, try [your first project](USING-MESHWORK.md).

## 3. Make a small change and run a check

Create a branch using your normal Git workflow, edit a file, and inspect your
changes with `git diff`. To run one example test from the repository root:

```bash
npm run test:run -- tests/unit/scripts/check-release.test.ts
```

A passing run reports the test file and test counts. Choose tests relevant to
your own change using [Run the tests](../development/TESTING.md). That guide
also explains the additional disposable services needed for system tests.
See [Contributing](../../CONTRIBUTING.md) for project conventions and the pull
request process. Some changes need additional checks; one passing test does not
verify the entire application.

## Stop the local stack

Press Ctrl+C in the terminal running Compose, then run `docker compose down`
from the repository root. This removes the containers and retains their data
volumes. `docker compose down -v` also deletes those volumes and the local data
in them; use it only if you intend to erase that data.

For native Node and Go development with hot reload, see the alternative setup
in the [README](../../README.md#option-2-native-nodego-development).
