# Run the tests

New to the project? Start with [local setup](../getting-started/CONTRIBUTING.md).

Run commands from the repository root after `npm ci`. Use Node 22.12 or later and Go 1.26 for the identity service. See [Contributing](../../CONTRIBUTING.md) for local setup.

## Choose a test

| What you changed                             | Run                                                              |
| -------------------------------------------- | ---------------------------------------------------------------- |
| TypeScript types                             | `npm run check`                                                  |
| Formatting and static checks                 | `npm run lint` and `npx tsx scripts/check-service-boundaries.ts` |
| A unit or HTTP integration test              | `npm run test:run -- path/to/file.test.ts`                       |
| All fast tests, including client tests       | `npm run test:fast`                                              |
| All unit and integration tests               | `npm run test:run`                                               |
| Identity service                             | `cd server/services/auth && go test ./... -race -count=1`        |
| PostgreSQL, Redis, DynamoDB or collaboration | `npm run test:system` with the disposable services below         |
| Browser interaction                          | `npm run test:e2e` with Playwright and the application running   |

`npm run test:fast` runs both the colocated client tests and the default suite. `npm run test:run` uses the default Vitest configuration and excludes `tests/system`. Passing it does not mean the system, browser, AWS recovery, or load tests passed. `npm run test:coverage` measures the default suite.

## Run the two-person browser journey

CI runs `tests/e2e/project-journey.spec.ts` against disposable Node, identity,
PostgreSQL, Redis, and DynamoDB services. It registers and verifies two test
accounts, creates and edits a project in the browser, then shares it with the
second account and checks both users can see the saved changes. It also changes
the second account to view-only and checks that local controls and server writes
block edits.

The identity service must run with `NODE_ENV=test` and its development email
transport (no SMTP host). Set `E2E_AUTH_LOG` to its local log file and `BASE_URL`
to the local Node server, then run:

```bash
npm run test:e2e -- tests/e2e/project-journey.spec.ts
```

The test reads verification links from that log and only runs against a
localhost URL. Use disposable accounts and data services; the development log
contains test verification links. Without `E2E_AUTH_LOG`, local runs skip this
journey. In CI, missing configuration fails the test. See the Browser Smoke Test
job in [CI](../../.github/workflows/ci.yml) for its setup.

## Run system tests

The system tests create and delete test data and schemas. Use dedicated disposable services, never production URLs. Start PostgreSQL, Redis and DynamoDB Local, then set:

- `OUTBOX_TEST_DATABASE_URL`, `ACCOUNT_CLEANUP_TEST_DATABASE_URL`, `TEAM_TEST_DATABASE_URL`, `AI_TEST_DATABASE_URL`, and `MIGRATION_TEST_DATABASE_URL` to disposable PostgreSQL databases.
- `REPLAY_TEST_REDIS_URL` to a disposable Redis database.
- `DYNAMODB_ENDPOINT` to DynamoDB Local. The default is `http://127.0.0.1:8000`.
- `AUTH_TEST_DATABASE_URL` to a disposable PostgreSQL database for Go tests that need one. The Go revocation test also uses `REPLAY_TEST_REDIS_URL`.

Then run:

```bash
npm run test:system -- --maxWorkers=2 --hookTimeout=90000
```

Go must be on `PATH` for tests that compile or run identity helpers. Tests that cannot find required system dependencies may fail or skip. Record skipped counts when reporting results. The CI job in [.github/workflows/ci.yml](../../.github/workflows/ci.yml) shows its disposable services and environment variables.

## Run the local recovery fixture

The CI fixture creates and deletes databases and DynamoDB tables, and uses a local S3 protocol double. With a disposable PostgreSQL URL in `MIGRATION_TEST_DATABASE_URL`, DynamoDB Local in `DYNAMODB_ENDPOINT`, and `pg_dump` and `pg_restore` on `PATH`, run:

```bash
node --import tsx tests/recovery/drill.ts
```

This tests the backup and restore scripts locally. It does not establish that AWS permissions, retention, a deployed backup, or a production cutover work. Use the [recovery guide](../operations/RECOVERY.md) for an isolated AWS drill.

## When a test fails

Run its file on its own first. Read the failure and check whether it requires a service or environment variable. Report the test name, command, and whether it failed, passed, or skipped. Keep known failures visible rather than suppressing them. For test-writing conventions, see the examples alongside the relevant module and the [test effectiveness audit](TEST-EFFECTIVENESS-AUDIT.md).

## Coverage scope

`npm run test:coverage` uses the default Vitest configuration. It runs
`tests/unit` and `tests/integration`, reports V8 coverage for loaded application
modules, and excludes test files and dependencies. It does not include the
separate client, system, Go, browser, recovery, or load test tiers. CI currently
enforces a 46% aggregate line coverage floor. That aggregate is a baseline
signal and does not prove coverage of a particular security-sensitive branch.
Use the focused tests above to verify behavior at those boundaries.
