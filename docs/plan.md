# Sketch Redesign — Plan (tradeoffs, architecture, tasks)

Companion: `docs/requirements.md` (locked), `docs/redesign-plan.md` (stack inventory + commit sequence).
Read in that order. No code until requirements were locked; this file is Phase 2 + Phase 3.

## Decisions

### D1 — Theme signal: `data-theme` is source of truth, `.dark` class synced

Approaches considered:

| Approach                                                                        | Complexity | Performance | Risk                                                                           | Reversible | Dependencies                                               |
| ------------------------------------------------------------------------------- | ---------- | ----------- | ------------------------------------------------------------------------------ | ---------- | ---------------------------------------------------------- |
| A. Keep `data-theme`, sync `.dark` class on `<html>` from it in `ThemeProvider` | Low        | None        | Low: `dark:` utilities keep working; `[data-theme]` CSS also works             | Easy       | Tailwind `darkMode:["class"]` unchanged                    |
| B. Switch Tailwind `darkMode` to `["selector", '[data-theme="dark"]']`          | Low–Med    | None        | Med: every `dark:` variant recompiles; third-party flow CSS may assume `.dark` | Easy       | Tailwind config change; audit all `dark:` uses (few today) |
| C. Keep both independently (current state)                                      | Low        | None        | High: two signals can disagree (current bug source)                            | —          | —                                                          |

**Chosen: A for commits 1–6, re-evaluate B in commit 7/8 cleanup.** Why: zero-risk for the visible commits (board/nodes/chrome), keeps every existing `dark:` class correct, and lets commit 8 delete the class sync once `dark:` uses are gone — at which point B becomes free. Cost: one synced class attribute. Rejected: C (the bug), B-now (churn before the pause gate at commit 3).

Implicit tradeoff surfaced: `ThemeProvider` currently defaults to dark with no OS check. Honouring `prefers-color-scheme` (commit 1) changes first-visit appearance for light-OS users. That is required by the brief ("honour prefers-color-scheme, persist the choice"), so it is accepted and called out in commit 1 notes with screenshots.

### D2 — Keep `sketch.css` verbatim as a global stylesheet; map shadcn/Tailwind onto it

| Approach                                                                                                                                                | Complexity | Performance                                             | Risk                                                            | Reversible           | Dependencies                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------- | --------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A. Import Appendix A verbatim as `client/src/sketch.css`; keep class names (`.paper,.btn,.field,…`); add thin adapters in existing `ui/button.tsx` etc. | Med        | None (one extra sheet, code-split by route CSS already) | Low for look; Med for specificity fights in commits 5–6         | Easy (delete import) | Existing class collisions: check `.sheet` (Radix sheet) vs Sketch `.sheet` — rename Sketch inspector class usage, never rename tokens |
| B. Rewrite tokens/recipes as Tailwind utilities/theme                                                                                                   | High       | None                                                    | High: violates brief, loses `in oklab`/blend recipes, huge diff | Hard                 | tailwind.config rewrite                                                                                                               |
| C. CSS Modules per component                                                                                                                            | High       | None                                                    | Med: duplicates recipes hand() needs globally                   | Hard                 | Build config                                                                                                                          |

**Chosen: A.** Why: brief requires it ("Keep sketch.css as a global stylesheet… Don't rewrite it into utility classes"), Appendix A is already the audited source (224 contrast checks). Cost: specificity management during commits 4–6; mitigated by deleting old theme CSS last (commit 8) and scoping workspace overrides under `.board`/workspace root classes. Rejected: B (forbidden), C (fragments the recipe system).

**Implicit tradeoff surfaced:** Sketch `.sheet` (taped inspector) collides with existing `components/ui/sheet.tsx` (Radix drawer). Resolution: inspector uses `.sheet` only inside the workspace properties pane root selector (`.ws-inspector.sheet`), Radix sheet keeps its own classes; no global rename. Flagged here so the checker can verify no selector bleed.

### D3 — Connectors: custom React Flow edge type using `Sketch.connector`

| Approach                                                                                                                                         | Complexity | Performance                                                  | Risk                                                                                                                                                              | Reversible | Dependencies                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------- |
| A. Custom edge component (§13.4 `layout()` ported): computes anchors from node positions/handles, renders `.ink-layer` paths, ignores RF markers | Med–High   | Recompute on node move only (memo by endpoint geometry+seed) | Med: anchor sides must map RF handles (left/right/top/bottom + `-target` suffixes, junction type) correctly; labels/request-response must still render; `straight | bezier     | smoothstep                                                                               | step` edge types user may have saved — map all to Sketch curve (visual change, behaviour (endpoints) same) | Med (keep old edge renderer behind a flag until commit 3 gate) | RF `EdgeProps`, `getBezierPath` not needed; label edit hooks (`use-canvas-edge-edits`) unchanged |
| B. Style RF markers to look open (custom SVG marker, stroke only)                                                                                | Low        | None                                                         | Low                                                                                                                                                               | Easy       | Cannot do two-pass pencil line, source dot taper, or envelope taper to zero at ends (§1) |
| C. Keep current coloured closed markers                                                                                                          | Low        | None                                                         | Fails R-10 / user "very strict"                                                                                                                                   | —          | —                                                                                        |

**Chosen: A.** Why: only A satisfies R-10 (two passes, taper, open asymmetric head, hot blue). Cost: anchor mapping for 4 sides + target suffix + junction nodes; saved `type` values lose their curve meaning visually (endpoints/label/kind unchanged) — accepted as a pure visual change and listed as deviation D-EDGE1. Rejected: B (cannot meet spec), C (rejected by user).

**Implicit tradeoff surfaced:** React Flow animates `primary` paths (`animated` marching ants) and colours by `connectionKind` today. Sketch has no animated connector. Very-strict choice means the animation and category colours go away visually (data stays). If the user wants either back, that is a post-commit-3 decision, not silent retention.

### D4 — Nodes: React Flow `SystemNode` wrapper + Sketch layers at measured size

| Approach                                                                                                                                                                                                                                                          | Complexity                                                 | Performance                                                                               | Risk                                                                                                                                                             | Reversible | Dependencies                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------- |
| A. Keep `SystemNode` (handles, `NodeResizer`, expand, containment, brands); replace its static div portrait with Sketch layers (`Sketch.box` at measured w/h via hook), category wash behind glyph, selection/focus/drag states from RF `selected`+focus+dragging | High but contained to one component + presentation helpers | `drop-shadow` lists per node (4 layers/node) — profile at commit 3 gate; LOD 2 drops them | Med: seeded path must be memoised by (id,w,h,r,K,cat); database cylinder/queue silhouettes have no Sketch recipe → deviation or ellipse-topped box approximation | Med        | `nodePresentation`, `nodeGeometry` (min sizes), RF store for zoom (LOD) |
| B. Replace RF nodes with demo-style fixed divs                                                                                                                                                                                                                    | Very high                                                  | Unknown                                                                                   | Very high: loses resizer/containment/collab/presence                                                                                                             | Hard       | Rewrite of workspace                                                    |
| C. CSS-only wobble (border-image/SVG filter)                                                                                                                                                                                                                      | Med                                                        | Med                                                                                       | Fails H2/H3 (filters on icons, reseeding)                                                                                                                        | Easy       | —                                                                       |

**Chosen: A.** Why: preserves every behaviour (R-8), meets the look, and "resizable but still keep the same sketch" (user). Cost: one large component rewrite in commit 3, gated by screenshots. Database/queue/pill/external shapes: keep shape silhouette via radius/extra top ellipse path for database where cheap; otherwise deviation D-SHAPE1 recorded with screenshots at the gate. Rejected: B (behaviour change), C (forbidden techniques).

### D5 — Category mapping (node colour)

Current layers (`node-presentation.ts`): client, edge, compute, data, async, external, other.
Sketch categories: compute, data, network, stream, security, external.

| Sketch cat | From current layer/types                                              | Notes                                                                                                                              |
| ---------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| compute    | compute layer minus security types; client (`user`,`app`)             | client has no Sketch cat; compute is closest (user-owned services). Deviation D-CAT1, reversible by token remap                    |
| data       | data layer                                                            | database/cache/storage/search/stores                                                                                               |
| network    | edge layer                                                            | route53/cdn/loadBalancer/gateway/waf/socketio/k8s-ingress/dns/firewall* (*firewall→security if listed; final table in code + plan) |
| stream     | async layer                                                           | queue/bus/nats/k8s-job/cronjob/scheduler/workflow-event                                                                            |
| security   | vault, auth0, okta, identity-provider, secrets-manager, waf, firewall | subset pulled out of compute/edge                                                                                                  |
| external   | external layer + `other` + workflow decision/input/output defaults    | near-zero chroma token, safe default                                                                                               |

User custom colour overrides wash (R-9). Brand glyph colour unchanged. Rejected alternative (keep brand fills): user chose category wash.

### D6 — `hand()` as a React hook + `data-hand` component

`useHandOutline(ref)` mounts `Sketch.hand`, returns redraw; `ResizeObserver` inside `Sketch.hand` already redraws (§5.4) — the hook owns mount/unmount and calls `Sketch.redrawAll(root)` on K change. Alternative (global `handAll` on every render) rejected: leaks observers and reseeds from changing text. Seed = stable `data-hand-seed` prop or element id; text-derived seed only as fallback, computed once.

### D7 — LOD thresholds: plumbing first, numbers after profiling

Commit 2 ships `data-lod` plumbing driven by RF zoom + node count with an explicit placeholder rule and a `console`/test-visible attribute. Commit 3 gate includes a profile run (200/300/500-node synthetic board, Chromium) reported in `docs/redesign-plan.md` §Profiling; thresholds are then set from data, not guessed. Alternative (pick now) rejected: design system §9/§11 says thresholds are undefined and perf is unmeasured.

### D8 — Fonts

Google Fonts `<link>` in `client/index.html` (Plus Jakarta Sans 500–800, Shantell Sans 500–700), matching current font-loading pattern (DM Sans/Geomini/Geist Mono today). Self-hosting rejected for now (licence/axes for Shantell unverified, §11.8); `font-display: swap`. If offline builds matter, revisit in commit 8.

### D9 — What happens to `dark:` utilities and old HSL tokens

Kept through commits 1–7 (D1-A). Commit 8 deletes/replaces them screen by screen only where the Sketch recipe fully covers the element; anything left is listed in the final report, not silently kept. Tailwind `darkMode` selector switch (D1-B) is decided at commit 8 based on remaining `dark:` count.

## Architecture map

```
client/index.html
  └─ fonts (R-3) · theme-color · <html data-theme> set pre-paint by inline script? (see note)
client/src/main.tsx
  └─ App.tsx (ThemeProvider, routes, Toaster, TooltipProvider)
       ├─ components/ThemeProvider.tsx ── data-theme + .dark sync + localStorage + OS (R-1/R-2)
       ├─ lib/sketch/ (NEW, commit 1)
       │    ├─ sketch.css      (Appendix A verbatim, tokens+recipes)
       │    ├─ sketch.ts       (Appendix B ported as module export `Sketch`, unmodified logic)
       │    ├─ useHandOutline.ts / Hand.tsx   (R-14, commit 4)
       │    ├─ sketch-settings.ts (theme/K storage keys, R-18)
       │    └─ SketchDefs.tsx  (R-4, render once in App)
       ├─ components/canvas/nodes/SystemNode.tsx  (R-8/R-9/R-11, commit 3)
       │    ├─ node-presentation.ts (category mapping D5, commit 3)
       │    └─ node-layer-colors.css → DELETED commit 8 (tokens move to sketch.css vars)
       ├─ features/workspace/edges/SketchEdge.tsx (R-10, commit 3) ── registered in Workspace.tsx edgeTypes
       ├─ pages/Workspace.tsx (board .board[data-lod] R-5/R-6, ink layer container, shell R-16)
       ├─ features/workspace/components/* (header, toolbar/dock, PropertiesSidebar/inspector,
       │    dialogs, members, preview) — re-skinned commits 5–6
       ├─ components/ui/* (button/input/dialog/tooltip/toast/avatar/…) — adapters to sketch.css (commit 4–5)
       ├─ components/layout/DashboardLayout.tsx · dashboard-theme.css (commit 5, deleted commit 8)
       └─ pages/* (Home, Landing, Auth, Settings, Templates, Connectors, Dev, legal, 404) — commit 5–6
```

Data flow: `ThemeProvider` → `documentElement[data-theme]` + `.dark` → CSS vars (`sketch.css :root` / `[data-theme="dark"]`) → Tailwind `dark:` + Sketch recipes. `sketchSettings` → `Sketch.setK` → node/edge/hand redraw (same seeds). Workspace state (nodes/edges/selection) unchanged; Sketch layers are pure renderings of RF geometry + `data` fields.

Theme pre-paint note: current `ThemeProvider` sets `data-theme` in `useLayoutEffect` (post-first-paint flash possible). Commit 1 adds a tiny inline script in `index.html` reading the same keys/OS so first paint is correct; `ThemeProvider` remains the owner after mount. Test: storage key constant shared, not duplicated strings (single source in `sketchSettings`/theme module imported by both — inline script uses the literal key `meshwork-theme` with a comment pointing at the constant).

### Failure modes

| Failure                                    | Handling                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| JS off / Sketch fails to load              | Chrome keeps real 1.5px borders (R-14); board/nodes would be absent (demo behaviour, §10) — acceptable, recorded |
| `localStorage` throws (private mode)       | try/catch → OS preference, session-only (existing pattern kept)                                                  |
| ResizeObserver unavailable / loop          | guard `typeof ResizeObserver`; debounce redraw to rAF; disconnect on unmount                                     |
| Node measured 0×0 (hidden/minimap/preview) | skip draw until w,h > 0; WorkspacePreview uses simplified paper cards, not full Sketch nodes (deviation D-PREV1) |
| RF edge with unknown handle/junction       | fall back to straight anchor-to-anchor connector; never throw in render                                          |
| K out of range / corrupt storage value     | clamp 0..3, default 1                                                                                            |
| Out-of-gamut washes on non-Chromium        | accepted (§11.5); audit passes both gamuts; report difference, do not "fix" tokens                               |
| Very large boards                          | LOD 2 flat path (R-6); thresholds from profiling (D7)                                                            |

### Testability boundaries

- `Sketch` generator: pure functions (seed,w,h,K) → unit-testable in Node (determinism, K=0 straightness, zero-length edge no-spike, connector taper endpoints exact).
- Category mapping (D5): pure function type→cat → unit tests per layer.
- `useHandOutline`: mount/unmount/resize with fake `ResizeObserver` (happy-dom, project already depends on it).
- Node/edge components: render with fixed props → assert classes/attrs/paths (no visual pixel asserts in unit tests; screenshots are the visual oracle, per commit gate).
- Contrast: token-pair script (both gamut methods) — commit 7 deliverable, failing-gate.

## Task list

See `docs/tasks.md`. Each task links plan item (D#) + requirement (R-#). No orphan tasks.

## Dashboard fit decisions (2026-12-15)

| #   | Decision                                                                                                                                                                                                                                       | Why                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| D10 | Port the HTML dashboard CSS into `dashboard-theme.css` under `.dash-*` classes; keep the legacy `dashboard-*` utility classes as token aliases so Templates, Connectors, and the create dialog keep working untouched                          | One stylesheet, no breakage outside the shell                                                                                             |
| D11 | No folders. Shared = not owned by the user. Recently viewed = last edited. There is no folder or viewed-at field in the DTO                                                                                                                    | Never fake data (R-29)                                                                                                                    |
| D12 | View/sort persist under `meshwork.home.view` / `meshwork.home.sort`, not the demo's `mw.*` keys                                                                                                                                                | App-owned keys, like `meshwork-theme`                                                                                                     |
| D13 | "Copy link" copies `/workspace/{id}` (the real route); there is no `/view/` route                                                                                                                                                              | Truthful label (R-29)                                                                                                                     |
| D14 | Remove Lenis from DashboardLayout; the main area scrolls natively                                                                                                                                                                              | The HTML app is a fixed grid with its own scroll area                                                                                     |
| D15 | Sidebar pencil edge drawn with `Sketch.connector` (seeds `edge:1`, `edge:2`), redrawn on resize; hand outlines only on the active nav row, fields, buttons, tabs, cards, share box, and the theme dock pill (existing `Hand`/`useHandOutline`) | Same generator as the demo, same seeds                                                                                                    |
| D16 | Keep the real dropdown/context menus (Radix), rename flow, canvas-copy states, multi-select props, and pending-template flow on WorkspaceCard; restyle only                                                                                    | Wire normally; menus get the `.menu` paper material but no hand outline (Radix portal has no ref target in the card) — recorded deviation |
| D17 | The workspace pill and Share gift are display rows, not buttons: the app has no studio switcher and no invite action                                                                                                                           | No fake controls (R-27)                                                                                                                   |
| D18 | Home `/home` still shows the first 20 projects; `/workspaces` shows all                                                                                                                                                                        | Existing route behaviour kept                                                                                                             |

## S3 backup and host fixes (2026-12-15)

Companion requirements: R-B1…R-B6 in `docs/requirements.md`. Tasks: `docs/tasks.md`.

### Decisions

| #    | Decision                                                                                                                                                                                                       | Chosen because                                                                                                                                                    | Cost / rejected alternatives                                                                                                                                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-B1 | Upload to existing bucket `meshwork-prod-499867322589-db-backups` with prefix `daily/` (`BACKUP_S3_URI=s3://meshwork-prod-499867322589-db-backups/daily`).                                                     | The EC2 role already allows `s3:PutObject` and `s3:AbortMultipartUpload` on `daily/*`; bucket is private, versioned, AES256 encrypted, and expires after 14 days. | Rejected new bucket: extra IAM, policy, and lifecycle work. Partial uploads without `manifest.json` are never valid and expire by lifecycle.                                                                                                           |
| D-B2 | Keep local DynamoDB and add explicit `BACKUP_ALLOW_LOCAL_DYNAMODB=1` with a loopback-only endpoint check.                                                                                                      | Matches live setup; one consistent scan while writers are stopped.                                                                                                | Rejected migrating canvas to AWS DynamoDB now: large data/route migration and new cost. Cost: no DynamoDB PITR; only 14-day daily archive copies protect canvas. Flag without loopback check rejected.                                                 |
| D-B3 | Install Ubuntu `postgresql-client` (candidate 18) on the host for `pg_dump`/`pg_dumpall`, then verify a real dump of the PostgreSQL 15 server.                                                                 | The backup service runs as `ubuntu`; the container's `/usr/local/bin/pg_dump` is not on the host and `ubuntu` cannot open the Docker socket.                      | Rejected adding `ubuntu` to the `docker` group: broad host privilege. Rejected running the backup service as root: more blast radius for a network-facing upload path. If client 18 cannot dump server 15, use a pinned 15 client or a narrow wrapper. |
| D-B4 | Build `dist/recovery/backup.cjs` locally and copy only the recovery bundle, needed scripts, and systemd units to the host.                                                                                     | The host checkout is old (`5ee65be`); copying the backup bundle avoids deploying app code or restarting the running Node bundle before the approved backup stop.  | Rejected full `deploy.sh`: would change live app code without a request. Host `node_modules` has `dotenv` and the bundle includes `pg` and the AWS SDK.                                                                                                |
| D-B5 | Put backup configuration in the existing host `.env` (then `chmod 600` it), run the service with `EnvironmentFile=/home/ubuntu/meshwork-studiov2/.env`, and use the EC2 instance role for S3 (no keys in env). | One protected config source for app and service; no long-lived AWS keys on disk; role already scoped to `daily/*`.                                                | Rejected separate env file: another secret file to protect. `BACKUP_PLANS_DISABLED=1` is set because plans bucket has 0 objects and the canvas table has 0 plan-storage rows.                                                                          |
| D-B6 | Run one manual systemd backup now, verify the S3 archive, then enable `meshwork-backup.timer` (03:15 UTC, 15-minute random delay, `Persistent=true`).                                                          | Requirements order verification before scheduling. The timer uses the existing single-host maintenance window flag and `.backup.lock`.                            | Rejected enabling timer before the manual run: a failure would only appear at night.                                                                                                                                                                   |
| D-B7 | Sync fixed `health-watch.sh`, `start.sh`, `offline-backup.sh`, `check-release.sh`, and systemd units; remove stale host `scripts/start-ec2.sh`; chmod `.env` and `.env.bak*` to 600.                           | Closes live drift and secret exposure found in the audit.                                                                                                         | Rejected full repo checkout update on the host: larger unapproved change.                                                                                                                                                                              |

### Architecture map

| Component                                           | Responsibility                                                                                                                                 | Interface                                                    | Failure handling                                                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `meshwork-backup.timer` (systemd)                   | Starts the backup service each night at 03:15 UTC.                                                                                             | systemd timer → service.                                     | `Persistent=true` runs missed jobs after boot; logs go to journal.                                                   |
| `meshwork-backup.service` (systemd)                 | Runs offline wrapper as `ubuntu`, loads `.env`, one-hour timeout.                                                                              | `ExecStart=/bin/bash scripts/offline-backup.sh`.             | Non-zero exit is visible in `systemctl status` and journal; next run is new timestamp.                               |
| `scripts/offline-backup.sh`                         | Requires maintenance flag, holds `.backup.lock`, stops `meshwork` and `meshwork-auth`, runs backup, always restarts PM2 and checks readiness.  | Env flags + PM2 + `dist/recovery/backup.cjs`.                | `EXIT` trap restarts both processes and runs `check-release.sh`; if app fails to return, service exit is non-zero.   |
| `scripts/backup-lib.ts`                             | Validates database targets, S3 URI, restore isolation, and local DynamoDB policy.                                                              | Pure functions over `process.env`.                           | Throws explicit errors before backup work; unit tested.                                                              |
| `scripts/backup-db.ts` / `dist/recovery/backup.cjs` | Dumps five Postgres DBs + globals, scans canvas table, captures S3 objects, checksums files, writes manifest, uploads data then manifest last. | CLI via Node; env config.                                    | Any dump/scan/upload error stops before manifest; local staging `.partial` stays; no valid archive without manifest. |
| Local Postgres (Docker `emnesh-postgres`)           | Five service databases.                                                                                                                        | `127.0.0.1:5434`; pg_dump 18 on host.                        | Connection failure aborts; wrapper restarts apps.                                                                    |
| Local DynamoDB (Docker `emnesh-dynamodb-local`)     | Canvas table `meshwork-canvas` (1 item, inline pointer with no S3 object key at verification time).                                            | `http://127.0.0.1:8000`, local creds.                        | Scan error aborts; flag and loopback guard stop accidental production local or non-loopback use.                     |
| S3 bucket `meshwork-prod-499867322589-db-backups`   | Stores archive under `daily/<timestamp>/` with 14-day lifecycle.                                                                               | EC2 role `s3:PutObject`/`AbortMultipartUpload` on `daily/*`. | Missing permissions or network failure abort; manifest is last, so partial prefixes stay invalid.                    |
| Host `.env`                                         | Holds app and backup config; mode 600.                                                                                                         | systemd EnvironmentFile + app.                               | Read failure stops service; secrets never logged.                                                                    |
| `scripts/health-watch.sh` (cron)                    | Checks `/ready` and `/readyz`, restarts failed PM2 process once per incident.                                                                  | Cron + loopback HTTP + `pm2`.                                | Uses explicit PATH for `/usr/local/bin/pm2`; state file prevents restart loops.                                      |

### Failure modes

- **Backup stops app but container DB is down:** `pg_dump` fails; trap restarts PM2; readiness fails; operator sees journal. No manifest is uploaded.
- **S3 upload denied:** archive fails before manifest; partial objects under `daily/<timestamp>/` are not restorable and expire under lifecycle.
- **Local DynamoDB endpoint missing or non-loopback:** `requiredCanvasBackupTarget` fails before archive creation or refuses non-loopback flag misuse.
- **Deploy races backup:** both use `.backup.lock`; loser exits without changing state.
- **Timer runs during app issue:** `check_processes online` fails before stopping anything; no partial shutdown.
- **Host disk full:** staging mkdir/write fails; trap restarts app; no manifest. Monitor 29 GB free disk; archives are small.
- **S3 objects not configured:** `BACKUP_PLANS_DISABLED=1` confirms no plan-storage rows; any pointer with `objectKey` still fails closed until `CANVAS_S3_BUCKET` is set.
