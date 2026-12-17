> Archived historical audit. This file describes findings observed at revision `98d4fa6` and is retained as a dated handoff. It is not a current status report and does not certify that its milestones or security alerts have been resolved. Recheck each finding against the current branch and CI before relying on it.

# Important fixes: test reliability and security handoff

Audited revision: `98d4fa6` on `fix/contributor-friction`. This is a targeted source audit of configuration and representative authorization, persistence, browser, metrics, and recovery tests, not a review of every assertion. No tests were executed in this pass. The findings below distinguish observed code from the failures it could miss.

## Start here

This document is a handoff for a coding agent. The aim is to make tests prove
observable behavior, safely and repeatably. Complete the milestones in order,
with separate commits where practical. Do not loosen a check, bypass branch
protection, or claim production coverage to make the suite green. Preserve
existing user changes and inspect the current branch and PR before editing.

The findings below are specific observations and follow-up work, not a claim
that every test or every service was audited. The PR was open against `main`
and required a review at the time of writing. Its latest observed head was
`98d4fa6efda9fd5226905b289f82afadc6a82a43`; recheck before acting.

## Findings, in priority order

1. **The DynamoDB parity test can delete a table it did not create.** `tests/system/canvas/dynamodb-parity.test.ts:13,50-80` uses a fixed name, tolerates `ResourceInUseException`, then sets `tableCreated = true` and deletes the table in teardown. A developer running it against a shared DynamoDB Local instance can destroy a pre-existing table with that name; concurrent test runs can interfere. The endpoint is configurable without a local-host guard. Give each run a unique name, delete only after successful creation, and reject nonlocal endpoints for this local fixture. Treat the endpoint's static `local` credentials as a limiting factor on real AWS exposure, not proof that a shared endpoint is safe.

2. **Rate-limit protection is excluded from test-mode requests.** `server/middleware/rate-limit.ts:31,46,61,73,90` skips the Node middleware in test mode, which CI uses. The AI `allowFunding` unit tests can exercise a supplied limiter, but do not demonstrate real limit configuration, key isolation, expiry, Redis failure behavior, or HTTP 429s through the configured middleware. Test the actual limiters with isolated stores and a controllable clock, and include fail-closed Redis failure. Go identity rate limiting is separate and must be evaluated separately.

3. **The integration label overstates the boundary being tested.** Fourteen of the 16 `tests/integration/*.test.ts` files recursively contain `vi.mock`; this count does not establish whether each mock is inappropriate. A concrete example is `tests/integration/canvas/import.test.ts:9-16,98-137`: it exercises Express validation and response counts, but `syncCanvas` always returns 8 and the clean-file test never checks what was written. A route that sends incorrect nodes or a wrong revision to storage can pass. Add assertions for the actual arguments and a PostgreSQL/DynamoDB-backed round trip where appropriate; retain the quick validation cases. Likewise `tests/integration/authz/matrix.test.ts` stubs identity, CSRF and storage, so it tests route guard decisions for simulated roles, not real identity or permission persistence.

4. **The coverage gate is a weak safety signal.** `.github/workflows/ci.yml:176-179,320-330` collects coverage with the default node Vitest configuration and accepts 46% total line coverage. Client colocated tests run separately and system/E2E tests do not contribute to that report. `vitest.config.ts` sets no per-service or branch thresholds and no explicit coverage include list, so a single aggregate can mask an untested critical branch or module. Report the measured scope and set targeted branch/outcome checks for sensitive operations before raising aggregate thresholds. Coverage is not proof of assertions.

5. **Some browser tests promise much more than they assert and CI selects only tagged tests.** `tests/e2e/canvas.spec.ts` calls a visible body a loaded dashboard even if redirected to login. `tests/e2e/dashboard.spec.ts:76-111` calls a star-toggle test successful after clicking and checking only that the body is visible, not a favorite state or persistence. It also uses older UI labels and CSRF paths; this audit did not execute it to establish whether it currently passes. `.github/workflows/ci.yml:271` only selects `@smoke` or `@authenticated`; these files are not selected. Replace or retire obsolete cases, and test favorite state after reload through the current UI. Avoid claiming that the whole Playwright directory runs in CI.

6. **The real browser journey is useful, but narrower than a production journey.** `tests/e2e/project-journey.spec.ts:12-15,64-71` uses two verified local accounts, actual UI actions, saves, sharing, permission changes, a denied viewer write, copy and deletion; it is meaningful. It also explicitly requires `NODE_ENV=test` and localhost, reads verification from a development log, and skips locally when that log is absent. It cannot verify deployed proxy routing, production credentials, actual email delivery or real provider behavior. The deployed smoke test covers anonymous readiness/auth/login, not this authenticated journey. Keep the local journey; add an opt-in deployed check only with disposable isolated accounts and a controlled provider.

7. **Metrics tests check shape more strongly than correctness.** `tests/integration/metrics/dashboard.test.ts:53-62` accepts any number for totals and error counts and any array for endpoints. A dashboard returning zeros or wrong numbers can pass. Drive controlled, isolated requests and assert exact 2xx/4xx/5xx and endpoint aggregates, with a test for inaccessible data. Existing admin/non-admin and missing dependency assertions remain valuable.

8. **Several storage unit tests verify mocks rather than database outcomes.** `tests/unit/workspace/storage.test.ts` configures a fluent mock to return the desired object and checks `db.update` and `.set`; the `where` mock does not establish that the requested row was selected or that another user's data was untouched. Such tests are useful for formatting and plumbing, not persistence or isolation. Add an isolated PostgreSQL test with two users and assert rows after an update, including rollback/constraint failures where relevant.

## Evidence that is stronger than a mock-only suite

- `tests/system/canvas/` contains DynamoDB Local round trips, revision and snapshot checks; those provide meaningful storage evidence when the explicit system suite runs. Local DynamoDB is not AWS production or S3 permissions.
- `tests/system/collaboration/multiprocess.test.ts` exercises separate processes and Redis disconnection/reconnection, a stronger boundary than an in-memory event mock.
- `tests/integration/auth/login-signup.test.ts` tests actual Node assertion verification, tampering and CSRF behavior, even though it does not itself prove the Go signer/deployment proxy chain.
- `tests/recovery/drill.ts` tests backup/restore against disposable databases, DynamoDB Local and an S3 protocol double. It does not establish a production recovery point or live AWS access.

## Proposed order

1. Make system fixtures safe and isolated; verify concurrent runs do not delete each other's resources.
2. Add real rate-limit HTTP/store tests, including per-user isolation and Redis failure.
3. Strengthen canvas import assertions and add a persisted round trip; add PostgreSQL isolation cases for workspace operations.
4. Repair or remove obsolete browser tests, test favorite persistence, and make CI selection explicit.
5. Add deterministic metrics aggregate tests and report coverage by critical module/branch.
6. Add an opt-in authenticated deployed smoke check and a separate manually authorized provider check.

Before calling any of these complete, make each new regression test fail for the corresponding deliberately broken behavior and pass with the implementation restored. Do not mutate shared resources or live accounts during verification.

## Separate blocker: CodeQL alerts require investigation

The CodeQL check on PR #67 was observed failing at the audited head. Its
[check run](https://github.com/Andiewitz/Meshwork-Studio/runs/152238290126)
reported three high-severity “Missing CSRF middleware” alerts and two unused
import notes. The annotations point to:

- `server/index.ts:305` (cookie middleware), the production-relevant alert.
- `tests/integration/auth/login-signup.test.ts:103` and
  `tests/system/canvas/websocket.test.ts:125` (test app middleware).
- `server/services/canvas/routes/canvas-routes.ts:18` and
  `tests/unit/workspace/routes.test.ts:6` (unused imports; line numbers can move).

These are **alerts**, not verified vulnerabilities. Review each CodeQL data
flow and the actual mutating routes, cookie use, origin checks, CSRF middleware,
internal endpoints, and WebSocket handshake. Demonstrate whether an attacker
can perform a cross-origin state-changing request without the required token.
Add regression tests at the actual boundary for any real gap. If an alert is a
false positive, document evidence and use the project's normal reviewed
security-alert process; do not suppress or dismiss it solely to make CI green.
Remove genuinely unused imports after checking usage. Recheck the current PR
head and check-run results: alerts and positions may have changed.

## Agent implementation milestones and acceptance criteria

### 1. Make infrastructure fixtures safe

- Audit every test that creates and deletes PostgreSQL databases, DynamoDB
  tables, Redis keys, or object-store data. Start with the fixed DynamoDB table
  in finding 1. Require explicitly isolated targets; avoid global flushes and
  never delete a resource that was already present. Generate unique names and
  track ownership only after successful creation. Ensure cleanup also runs on
  failures, without masking the original error.
- Add meaningful checks for collision and cleanup paths. Verify two concurrent
  invocations do not interfere, and verify a pre-existing sentinel resource
  remains intact. Do this against a disposable local service, not a user's
  existing database or table. Validate endpoint restrictions and explain any
  intentionally supported remote test endpoint.
- Existing tests must still exercise real DynamoDB Local behavior; replacing
  them with mocks would not satisfy this milestone.

### 2. Test actual Node rate limits

- Inspect `server/middleware/rate-limit.ts`, the Redis-backed store, AI funding
  selection, the server composition in `server/routes.ts`, and their existing
  tests. Identify which limits are process-local versus shared, and which are
  fail-closed. Identity-service rate limiting is a separate Go concern.
- Make configured middleware testable through explicit injection or an isolated
  test process without introducing a production bypass. Use a controllable
  clock/store where possible, and isolated Redis where its real behavior is
  under test. Assert the allowed boundary, first 429, reset, response body,
  independent users/IPs, fallback versus BYOK, and store failure behavior.
- Demonstrate that at least one regression case fails when the relevant limit,
  user key, or fail-closed behavior is intentionally broken. Never rely on a
  test that only calls a mocked limiter.

### 3. Verify persisted canvas and workspace behavior

- In `tests/integration/canvas/import.test.ts`, assert exact accepted nodes,
  edges, workspace ID and revision passed to storage, plus rejected items and
  response behavior. Add a separate infrastructure-backed round trip that
  imports, reads back and compares the graph; cover stale revision, authorization
  and atomicity using disposable test resources.
- Add a PostgreSQL-backed workspace test using at least two owners, an editor,
  and a viewer as appropriate. Assert database state, not only fluent mock
  calls. Include attempted unauthorized changes and a constraint or rollback
  failure. Preserve quick mock tests where they remain useful.

### 4. Make browser test names match their evidence

- Inventory the tests selected by `--grep "@smoke|@authenticated"` and the
  unselected tests. Reproduce old tests before deciding whether to update,
  replace, or delete them. Remove stale auth-bypass assumptions and selectors.
- A favorite regression must assert the actual project, changed favorite state,
  and persistence after reload; include failure feedback when saving fails.
  A dashboard load assertion must verify authenticated dashboard content, not
  merely `body` visibility or absence of a string.
- Retain and run the existing two-account local journey with its isolated
  identity log. Record skips and prerequisites. Do not silently enable
  destructive browser tests against a deployed environment.

### 5. Assert metrics and make coverage honest

- Generate deterministic isolated traffic with known status codes and endpoint
  paths. Assert exact aggregate counts, endpoint breakdown, access restrictions
  and unavailable-dependency behavior; reset counters between tests.
- Document what files and test tiers contribute to coverage. Inspect Vitest's
  configured include behavior and produce per-service/branch reporting for
  critical paths. Add meaningful targeted checks before raising thresholds;
  never manipulate coverage exclusions or rely on percentages as proof.

### 6. Check deployed behavior deliberately

- Design an opt-in authenticated deployment check using explicitly provisioned,
  disposable accounts and a controlled provider. Define cleanup, target
  restrictions, credentials and cost boundaries first. It should verify the
  deployed proxy, login/session, a small project save/read and a predictable AI
  response. Actual external email delivery, real provider keys, quotas and AWS
  recovery permissions need separately authorized checks and must not be claimed
  from local doubles. Do not execute against production or create live accounts
  until the target and authorization are explicit.

## Verification and reporting

- For quick checks use `npm run check`, relevant `npx vitest run ...` commands,
  and `npm run test:fast`. See `docs/development/TESTING.md` for required
  disposable services and `npm run test:system` prerequisites. CI also runs the
  recovery drill, browser smoke, Go checks, coverage, and image builds; inspect
  the current workflow instead of assuming a previous result still applies.
- Record exact test commands, pass/fail/skip counts, resource isolation and any
  untested deployment boundaries. After each milestone, repeat the original
  failure scenario and inspect the resulting code from a new contributor's
  point of view. Commit coherent batches and push the authorized feature
  branch. Merge only through the existing PR and required review/checks.

## Earlier findings to recheck, not assumed current

The older `docs/development/TEST-EFFECTIVENESS-AUDIT.md` identified two further
risks outside the present spot check: a selected model might differ from the
provider/model actually used after fallback, and a deployment-artifact test
asserted literal Dockerfile strings rather than image behavior. Verify the
current implementation and tests before treating either as an open defect. If
still applicable, add an observable selection/fallback contract and a clean
image build-and-start check, respectively. Do not rely on the old document's
“fixed locally” wording as proof of current production behavior.

The previous contributor walkthrough also identified oversized editor, route,
and storage modules. Route splits improve navigation but do not by themselves
establish beginner comprehension. After the critical test fixes, continue the
service-by-service request walkthrough, make focused changes where confusion
is demonstrated, rerun behavioral checks, and retrace the journey. A newcomer
review would be stronger evidence than the author's own assessment.
