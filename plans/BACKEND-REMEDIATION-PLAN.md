# Backend remediation commit plan

**Proposed · 8 milestones · 34 commits · 17 audit findings**\
Based on [3de1c10](https://github.com/Andiewitz/Meshwork-Studio/commit/3de1c10d24d09f4e5890f55e3309282012ca947b) · 13 December 2026

Start with **01**. In the audit, all three DynamoDB rows restored and the application still failed to open the canvas. The first release should fix that specific failure. Claim complete recovery only after the independent restore in M3.

| Order | Commits | Outcome                                                     | Audit findings in report order                                         |
| ----- | ------- | ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| M1    | 01–03   | Canvas archives preserve bytes and pass a real read         | A01 binary data                                                        |
| M2    | 04–08   | Startup, identity and deployment recover predictably        | A09 health, A10 Redis, A12 session rotation                            |
| M3    | 09–12   | One recovery point covers SQL, DynamoDB and objects         | A02 consistency and missing objects                                    |
| M4    | 13–18   | Workspace writes survive retries and concurrent edits       | A04 retry race, A05 copy semantics, A06 import, A07 cache, A08 folders |
| M5    | 19–21   | Cleanup preserves live data and finishes required deletions | A03 retention and plan cleanup                                         |
| M6    | 22–24   | Operators see accurate traffic and editors can use two tabs | A11 metrics, A13 presence                                              |
| M7    | 25–29   | AI provider, billing, streaming and history behavior agree  | A15 providers, A16 streams, A17 history                                |
| M8    | 30–34   | Measured reductions in save, cursor and outbox work         | A14 capacity, final regression checks                                  |

## How to use this plan

- Work down the list. Each checkbox is one proposed Conventional Commit. Include the regression test with the fix. Record the resulting SHA beside the checkbox and attach evidence to the milestone PR. Keep migrations additive and deploy compatible readers before writers.
- Review one milestone at a time. The order is the recommended delivery sequence. The dependency notes distinguish technical prerequisites from prioritization. An unavailable AWS drill need not block independent code work. Keep M3 operationally open and M5 deletion disabled until recovery is demonstrated.
- Follow [contribution checks](../CONTRIBUTING.md) and [CI](../.github/workflows/ci.yml). Run focused tests per commit and the applicable milestone checks below before merging. Record existing failures separately. The audit passed 506 selected fast tests, 39 system tests and 12 Go packages with race detection. An earlier full run had three UI rendering failures in `tests/unit/workspace/node-rendering.test.ts`.
- The proposed product defaults are copy at request time, reject nonempty folder deletion, preserve the prior session on failed replacement, allow multiple tabs, and require explicit AI funding choices. Confirm these contracts in their respective PRs. No production deployment or data deletion is part of writing this plan.

## M1 — Make a restored canvas readable

**Depends on** the existing v2 format only. Work in [backup](../scripts/backup-db.ts), [restore](../scripts/restore-drill.ts) and [canvas storage](../server/services/canvas/db/snapshots.ts).

- [ ] **01** `fix(restore): decode legacy canvas bytes and read typed archives`\
      Add a shared, versioned record codec and a v3 reader. Decode v2 numeric byte maps and Buffer representations only in known binary fields. Validate lengths and hashes. Report ambiguous or damaged items by workspace and stop. Keep original archives immutable.
- [ ] **02** `fix(backup): preserve dynamodb binary values in canvas exports`\
      Switch the writer to typed, base64-encoded binary records. Retain the manifest-last publication rule. Test inline bytes, multi-page chunks, copy intents and tombstones through the actual writer and reader.
- [ ] **03** `fix(recovery): require application reads in the restore drill`\
      Add a mandatory verification phase to the drill and its CI fixture. Read every live head through the application storage adapter against isolated targets, checking revision, digest and graph. Report missing external objects explicitly. Include equal row counts with corrupted bytes and a large document that previously expanded beyond the item limit.

**Exit check.** Restore a v2 fixture and a fresh v3 archive to empty DynamoDB Local tables. Reopen each live canvas, compare content with the source fixture and save a subsequent revision in the disposable copy. Corruption must return a nonzero status even with matching counts.

**Rollback.** Retain the dual reader. Pause v3 publication on failure and preserve the last verified archive. Never overwrite v2 inputs.

## M2 — Make readiness and identity reliable

**Independent of M1.** Move these fixes forward independently if a release is imminent. Touch [Compose](../docker-compose.yml), [Node startup](../server/index.ts), [Redis](../server/lib/redis.ts), [Go startup](../server/services/auth/cmd/server/main.go) and [deployment](../scripts/deploy.sh).

- [ ] **04** `fix(dev): verify canvas storage and route auth to the configured port`\
      Give the DynamoDB process a writable data directory on a fresh volume. Probe a signed table operation. Derive the development proxy target from the configured auth URL while preserving explicit development overrides. Exercise default and remapped ports.
- [ ] **05** `fix(redis): reconnect node clients and restore room subscriptions`\
      Use bounded backoff with jitter, recreate ended clients, and restore active room subscriptions once. Report degraded delivery during gaps. Preserve the existing draft recovery behavior.
- [ ] **06** `fix(auth): recover redis after startup and report readiness accurately`\
      Keep a reconnectable Go client after an initial ping failure. Include required Redis capability in bounded readiness checks. Keep intentional local Redis disablement distinct from a configured dependency outage.
- [ ] **07** `fix(auth): rotate sessions in a single database transaction`\
      Share a transaction between revocation and creation in [session storage](../server/services/auth/internal/session/store.go). Perform cache effects after commit. Test replacement failure, concurrent rotation, login, OAuth and MFA.
- [ ] **08** `fix(deploy): fail releases when routed readiness checks fail`\
      Align the direct and [Terraform](../infra/aws/templates/deploy.sh.tftpl) activation paths. Replace fixed sleeps and success fallbacks with bounded retries for Node readiness, Go readiness and the providers response through ingress. Preserve the previous release and emit a failing exit code on timeout.

**Exit check.** Boot with an empty volume. Start Redis late, interrupt it beyond the previous retry window, and verify cross-process collaboration returns without restart. Require a valid providers JSON response and both readiness probes. Simulate an unreachable upstream and confirm the deployment script fails. Run the Go race suite against disposable PostgreSQL.

**Rollback.** Revert the affected runtime change as a unit, retaining the stricter release checks. Verify the previous release with the same probes.

## M3 — Recover one consistent project across all stores

**Depends on** M1 for the archive and M2 for reliable restart checks. Follow the [backup and restore plan](BACKUP-AND-RESTORE-PLAN.md) for the existing single-host deployment.

- [ ] **09** `feat(recovery): drain writers before capturing the backup window`\
      Enumerate HTTP, WebSocket, identity, outbox, cleanup and scheduled writers. Block new mutations and drain in-flight work. Abort on an incomplete drain. Record the capture window and test restart after interruption.
- [ ] **10** `feat(backup): archive canvas objects and architecture plans`\
      Capture immutable copies of referenced payloads, pending copy data and saved plans. Add source identifiers, byte counts, hashes and completeness markers to the manifest. Exercise paginated listings, missing objects and failed uploads.
- [ ] **11** `feat(restore): reconcile workspace data in isolated stores`\
      Restore objects and databases to separate destinations. Check SQL metadata, collaborators, head revisions, plans, tombstones and pending work together. Distinguish untouched empty workspaces from missing previously saved data. Prevent fallback reads from source buckets.
- [ ] **12** `chore(recovery): document and monitor verified recovery points`\
      Update [AWS recovery resources](../infra/aws), archive monitoring and the runbook. Separate an uploaded archive from a successful drill. Record recovery duration, write downtime, maximum data loss window and storage cost. Document identity-provider recovery separately.

**Exit check.** Exercise interruption before and after manifest publication. Restore an archive in an isolated environment without source-bucket access. Open, edit and save the restored project, confirm collaborator roles and retrieve its plans. A missing object must fail the drill. Record local and AWS results separately.

**Rollback.** Stop the new scheduler, release maintenance mode only after validating service state, and retain all previously verified archives. Avoid changing active buckets during the drill.

## M4 — Protect workspace and canvas edits

**Depends on** M1 fixtures. Steps 13–14 establish the copy contract before import and cleanup depend on it. Work in [workspace storage](../server/services/workspace/db/storage.ts), [outbox](../server/services/workspace/outbox-store.ts), [canvas routes](../server/services/canvas/routes/canvas-routes.ts) and [cache](../server/services/canvas/cache.ts).

- [ ] **13** `fix(workspace): claim one copy retry per destination`\
      Audit existing duplicate jobs before adding an active-job uniqueness constraint. Use a conditional failed-to-copying update with RETURNING, enqueue only for the winner, and match settlement to the active operation. Exercise two workers and delayed receipts.
- [ ] **14** `fix(canvas): pin copy sources and distinguish fresh copy requests`\
      Capture an immutable source generation before accepting duplication. Protect it from normal snapshot retirement through settlement and include the reservation in backup and restore tests. Record a durable operation ID and target revision. Reuse the ID only for retries. Keep the direct endpoint compatible and define its replacement behavior. Reconcile abandoned reservations.
- [ ] **15** `fix(canvas): validate complete graphs on every replacement write`\
      Share [graph validation](../server/shared/canvas.ts) across full saves, deltas and imports. Reject duplicate edge IDs. In forgiving imports, remove invalid dependents deterministically and report them. Test cycles, missing parents and dropped endpoints.
- [ ] **16** `fix(canvas): guard imports and copies against concurrent edits`\
      Apply pending-copy checks to every destination write and reject incomplete sources. Require the caller's expected revision for replacement or an explicit confirmed overwrite. Update clients and API documentation together. Preserve local drafts on conflict.
- [ ] **17** `fix(cache): prevent stale canvas reads after successful saves`\
      Validate the cached revision against the committed head before serving data or 304 responses. Propagate known revisions from the editor. Repair failed cache updates and test Redis outage, recovery and reordered writes.
- [ ] **18** `fix(workspace): prevent orphaned folders and invalid moves`\
      Inventory orphaned folders and cycles. Provide a reviewed repair migration before validating parent references. Reject nonempty deletion with a clear conflict. Serialize competing moves and deletion. Cover nested folders, contained workspaces and concurrent moves.

**Exit check.** Against real PostgreSQL and DynamoDB Local, two concurrent retries produce one job. A repeated key preserves later destination edits, a fresh copy reflects the new source, and a source edit after acceptance cannot change the queued copy. Commit revision 8 while dropping its cache refresh. The next read must return 8 or newer. Rejected imports and folder operations leave data intact.

**Rollback.** Keep additive columns and readers. Pause copy dispatch before reverting worker behavior. Reconcile pending operations before resuming. Retain repair logs for folder changes.

## M5 — Retire obsolete data without losing live objects

**Depends on** M3 recovery evidence and M4 copy references for deletion. Inventory work can start sooner. Use [snapshot retirement](../server/services/canvas/db/snapshots.ts), [object storage](../server/services/canvas/db/s3-objects.ts) and [plan storage](../server/services/canvas/db/architecture-artifacts.ts).

- [ ] **19** `feat(storage): inventory unreferenced canvas generations`\
      Add a report-only scan with counts, age and bytes. Exclude live heads, pending intents, in-flight uploads and retained recovery references. Treat incomplete listings or unreadable references as blockers for deletion.
- [ ] **20** `fix(storage): reclaim retired objects and chunks safely`\
      Add bounded, retryable cleanup behind an off-by-default switch. Apply a grace period and recheck references immediately before deletion. Test failed publication, interrupted copy, repeated cleanup and concurrent saves.
- [ ] **21** `fix(canvas): require confirmed plan cleanup before acknowledging deletion`\
      Persist whether plan storage was used. Reconcile older workspaces conservatively. Coordinate upload completion with workspace deletion, retry missing required storage, and confirm no late object survived before acknowledging the outbox job.

**Exit check.** Five forced object-backed saves leave the current generation readable after cleanup. All pending copies and retained backups still open. A paused upload racing deletion leaves no orphan. A missing required bucket keeps the job retryable. Compare report-only and actual results on disposable data first.

**Rollback.** Disable deletion and retain inventory reports. Reconcile partial batches before retrying. A code revert cannot restore deleted data.

## M6 — Make metrics accurate and collaboration reliable across tabs

**Depends on** M2 for reconnect tests. Metric fixes can ship separately. Use [registered counters](../server/lib/metrics.ts), [live metrics](../server/services/metrics/routes/metrics-routes.ts), [collector](../server/services/metrics/collector/collector.ts) and [presence](../server/services/collaboration/websocket/presence.ts).

- [ ] **22** `fix(metrics): read registered counters in the admin api`\
      Replace duplicated counter names with registry-backed references. Distinguish unavailable series from measured zero. Exercise status totals, endpoint ranking and AI counts with real counter increments.
- [ ] **23** `fix(metrics): calculate rates using elapsed sample time`\
      Preserve interval counts for hourly totals and weighted latency. Add elapsed time to new samples, expose explicit rates, and update the [dashboard](../server/public/admin/index.html). Handle historical rows, restarts and missed samples without inventing precision.
- [ ] **24** `fix(collaboration): track every connection in workspace presence`\
      Track sockets per user and workspace. Emit presence on first join and last departure. Exclude only the originating connection for edits, deduplicate account presence, and count each socket close once. Preserve the [realtime recovery](REALTIME-RECOVERY-IMPLEMENTATION.md) draft fallback during gaps.

**Exit check.** Sixty requests over 30 seconds display as 2 req/s and contribute 60 to the hourly count. Repeat with unequal intervals. Use two tabs and a second editor across two server processes. Close tabs in both orders and test reconnect, access changes and disconnect during join.

**Rollback.** Retain raw counts and additive fields. Roll back presence changes independently, preserving drafts through reconnect.

## M7 — Align AI behavior with user choices

**Depends on** M6 counters for outcome verification. Coordinate [provider resolution](../server/services/ai/resolver/resolver.ts), [routes](../server/services/ai/routes/ai-routes.ts), [storage](../server/services/ai/db/storage.ts), [settings](../client/src/pages/Settings.tsx) and [the workspace agent](../client/src/features/workspace/agent/jenkos-agent.ts).

- [ ] **25** `fix(ai): use one catalog for provider capabilities and funding`\
      Drive advertised models, supported tools, key selection and client controls from one contract. Separate application defaults from personal-key requests. Keep legacy default calls explicit in the compatibility adapter. Surface unsupported selections and test all four key availability combinations.
- [ ] **26** `fix(ai): apply shared usage limits to app-funded requests`\
      Apply one funding-aware policy to chat and suggestions after resolution. Consolidate duplicate limiter definitions and verify a denied request ends once without contacting a provider. Keep personal-key and application-funded budgets distinct.
- [ ] **27** `fix(ai): propagate provider stream errors and tool events`\
      Normalize text, structured tool deltas, errors and terminal events across adapters. Treat premature EOF as incomplete. Respect response backpressure and cancellation. Record terminal outcomes independently of initial HTTP status. Cover midstream failures, split frames and tool-only responses with fixtures.
- [ ] **28** `fix(ai): page conversation history from the newest messages`\
      Bound page size, add a stable timestamp and ID cursor with a matching index, and return each page in display order. Preserve the existing response array for current clients. Test 101 messages, equal timestamps and concurrent inserts.
- [ ] **29** `fix(ai): save messages and conversation timestamps atomically`\
      Insert and touch the parent in one transaction. Add a client request ID for safe retries. Test rollback on parent update failure and retry after a lost response.

**Exit check.** Test each advertised provider against the catalog with stubbed adapters. Show which funding source was selected without exposing keys. A partial stream followed by an error never ends in success. The default history includes message 101 and paging returns every message exactly once.

**Rollback.** Keep compatibility readers for history and old clients. Disable unsupported capabilities explicitly. Never silently switch a personal-key request to application billing.

## M8 — Measure and reduce backend work

**Depends on** M4 write guarantees and M6 instrumentation. Finish after all prior code milestones. Reuse [the existing load plan](LOAD-TEST-T3-SMALL.md) and [load runbook](../tests/load/README.md).

- [ ] **30** `test(perf): baseline canvas saves cursor traffic and outbox polling`\
      Capture operation counts, payload sizes, query plans, event-loop lag, memory and latency on a fixed dataset. Include inline, chunked and object-backed documents, a busy room, slow clients and a long processed-job history.
- [ ] **31** `perf(canvas): reuse the verified head when committing deltas`\
      Pass the first verified head into the conditional commit. Keep conflict and tombstone guards. Measure compression cost before changing how it runs. Assert one head read for an uncontended inline delta and preserve concurrent-writer tests.
- [ ] **32** `perf(collaboration): coalesce cursor updates and bound queued bytes`\
      Collapse superseded cursor positions while preserving delivery-time access checks and ordered edits. Bound slow-client buffers and preserve the reconnect fallback. Compare checks per second and delivery latency with the baseline.
- [ ] **33** `perf(outbox): separate backlog sampling from job dispatch`\
      Keep dispatch on the indexed pending path. Sample health separately with bounded queries. Verify query plans against a large history and keep completed cleanup receipts available for retries.
- [ ] **34** `ci(backend): run recovery and concurrency regressions in isolation`\
      Add the new recovery, retry, reconnect and provider fixtures to CI using disposable targets. Publish before/after measurements and document the separate AWS drill. Rerun the M3 restore drill against the final schema with a pinned copy and a pending deletion. Keep the full load run outside routine PR checks.

**Exit check.** Repeat the same workload under the same limits. Require fewer redundant reads, cursor checks and historical scans without lost edits or a latency regression. Compare against the existing load plan's p95 ≤ 500 ms, p99 ≤ 2 s, failure rate < 1%, sustained event-loop lag < 250 ms and zero unexpected restarts. Report the highest passing stage, separating legitimate revision conflicts.

**Rollback.** Revert each optimization separately if consistency or latency worsens. Keep the regression tests and measurements.

## Verification checklist for milestone PRs

Cross-process presence uses Redis connection leases with a 30-second expiry
and five-second refresh. The system test checks the initial list, multiple
tabs, last departure, process failure and expired lease cleanup. During a
Redis outage each server falls back to its local view and reconciles after
reconnection. A local two-process test interrupts Redis connections and checks
reconciliation and edit delivery after recovery. Validate the deployment
topology in staging before marking M6 operationally complete.

Run commands from the repository root unless stated otherwise. Use the [CI environment definitions](../.github/workflows/ci.yml) and [Go workflow](../.github/workflows/auth.yml) for isolated dependencies. Never point test or restore commands at live stores.

| Scope                               | Checks to record                                                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node changes                        | `npm run check`, `npm run lint`, `npx tsx scripts/check-service-boundaries.ts`, `npm run test:run` and `npm run build`                                                                  |
| Persistence, Redis or collaboration | `npm run test:system` with dedicated PostgreSQL test databases, Redis test URL, DynamoDB Local and Go on PATH. Record failed, passed and skipped counts.                                |
| Go identity                         | From `server/services/auth`, run `go test ./... -race -count=1` with a disposable `AUTH_TEST_DATABASE_URL`.                                                                             |
| UI or ingress                       | `npm run test:e2e -- --grep "@smoke\|@authenticated"` plus the affected manual or automated scenarios above.                                                                            |
| Recovery                            | Use `npm run db:backup` and `npm run db:restore:drill` with isolated sources and destinations. Attach manifest version, verified reads, corruption cases, duration and unresolved gaps. |
| Final release review                | Link each milestone's PR, commit SHAs, test evidence, migration state and rollback procedure. Distinguish local checks, staging drills and production rollout.                          |

### Replacement API compatibility

Both POST import-canvas and POST duplicate-canvas take a numeric baseRevision for the destination. Omission means revision zero and only permits an initial write. Preserve the local draft and reload on HTTP 409. Direct copies accept an Idempotency-Key header of 1–128 letters, digits, hyphens or underscores. Reuse the key and original revision only for the same request. Workspace duplication already assigns a stable destination and reserves the copy before returning.

### Offline storage maintenance

Run `npx tsx scripts/canvas-cleanup.ts` for a private inventory. Review reservations against SQL jobs. Investigate abandoned reservations separately. The tool preserves pending references indefinitely. Require dedicated canvas storage and independent backups. After a successful isolated drill and at least seven days, stop all writers during an exclusive maintenance window. Set BACKUP_WRITERS_STOPPED=1, VERIFIED_DRILL_ID to the evidence ID, REVIEWED_INVENTORY to the prior report path and CANVAS_CLEANUP=apply for one invocation. The tool trusts the operator's maintenance and drill attestations. It intersects the two scans and rechecks each workspace before deleting up to 100 candidates. Preserve logs and repeat the read drill before resuming writes.

### Performance evidence

The deterministic inline fixture in tests/unit/canvas/delta-cost.test.ts counted 40 head reads for 20 successful edits before the optimization. The regression budget is 20. The outbox test exercises ten consecutive wakes without a health scan. The WebSocket system fixture sends a 200-position cursor burst and checks the final coordinate on another client. These are functional and operation-count tests. Run the separate capacity plan before making a throughput or instance-sizing claim.

### Additional local verification

The recovery fixture checks that a missing pending-copy object and a failed
archive upload cannot publish a completion manifest. It also corrupts the
archive and checks that restoration stops before writing objects, then restores
and edits the unmodified archive.

The application-funded AI limiter uses shared Redis counters. It returns a
service-unavailable response when configured Redis is unavailable. An explicitly
empty REDIS_URL uses local counters for installations with Redis disabled.
