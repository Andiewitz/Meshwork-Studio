# System Design Audit — Meshwork Studio

> Status: active · Updated: 2026-12-08 · Scope: read-only review of the whole
> repository (client, server, CSS, build and deploy config). This page records
> what to fix, refactor or simplify, and why. It is a work list, not a spec.

Measurements below are from the tree at the time of the audit. Re-run the
counts before you start an item; some numbers move as the code changes.

## How to read this page

Items are grouped by priority:

- **P0** — blocks safe change today (one file, no seams).
- **P1** — correctness or deploy risk, or ships dead weight.
- **P2** — duplication and drift that will get worse.
- **P3** — hygiene.

Each item gives evidence (file and line), the effect, and the smallest fix.

---

## P0 — `client/src/pages/Workspace.tsx` is a 3,352-line page

> **Progress 2026-12-09:** 2,970 → 2,304 lines, 44 → 28 `useCallback`. Six
> seams moved to hooks and two blocks lifted to components. The remaining
> length is mostly canvas JSX and the menu/toolbar wiring. See
> `docs/workspace-split-plan.md` and the list of what is left at its end.

| Fact                     | Value                                      |
| ------------------------ | ------------------------------------------ |
| File length              | 3,352 lines                                |
| `WorkspaceView` body     | lines 276–3,280 (about 3,000 lines)        |
| React state in that body | 28 `useState`, 17 `useEffect`, 11 `useRef` |

The page holds canvas state, panel state, dialogs, keyboard handling, export,
and layout at the same level. There is no seam to test or change a part alone.

The intended homes already exist: `client/src/features/workspace/` (20
components, 20 utils) and `client/src/hooks/` (`use-canvas.ts`,
`use-presence.ts`, `use-workspaces.ts`). The page bypasses them.

**Smallest fix:** move state into hooks first (`useWorkspacePanels`,
`useCanvasExport`, `useWorkspaceShortcuts`), then lift the toolbar, side
panels, and dialogs into `features/workspace/`. Change nothing else in the same
commit. Do it in steps: each step must keep the app running.

**Cost:** high, mostly in review time. **Reversible:** yes, per step.

---

## P1 — Canvas storage migration is frozen halfway

`CANVAS_DOC_MODEL=off` is the default (`.env.example:39`) and gates the new
store at `server/services/canvas/db/dynamo.ts:109`. The old path,
`server/services/canvas/db/legacy-dynamo.ts`, is 1,110 lines and is live only
through:

- `scripts/migrate-canvas-docs.ts`
- `tests/system/canvas/dynamodb-parity.test.ts`
- `tests/unit/canvas/dynamo-doc.test.ts`
- `tests/unit/canvas/dynamo-legacy-storage.test.ts`
- it is listed in `scripts/lib/service-boundaries.ts:35`

So it is not dead code, but it is a second storage model that nobody turns on.
Two models mean two sets of semantics for revision, deletion fencing, and
snapshots.

**Fix:** decide. Either finish the migration (turn the model on, keep the
parity test until the cutover is proven, then delete the legacy file) or delete
the new model and the gate. Do not keep both in a "temporarily off" state.

---

## P1 — Nginx had two divergent configs, and the production path was wrong

**Done in this change — see "Resolved" at the end.**

Old state: `deploy/nginx.conf` (140 lines, system nginx on EC2) and
`docker/nginx.conf` (85 lines, frontend image) had drifted apart:

| Area                | deploy/nginx.conf                                | docker/nginx.conf                  |
| ------------------- | ------------------------------------------------ | ---------------------------------- |
| Static root         | `/home/ec2-user/app/meshwork-studio/dist/public` | `/usr/share/nginx/html`            |
| Upstreams           | hardcoded `127.0.0.1:8081`, `127.0.0.1:5000`     | Compose service names + `resolver` |
| `/admin`            | exact-match block to Node                        | missing                            |
| Static cache header | `public, immutable`                              | `public, must-revalidate`          |
| SPA fallback        | `@node`, so Node handles routing                 | `/index.html`                      |
| Health routes       | `/health`, `/healthz`, `/ready` proxied          | missing                            |

The `deploy` root also contradicted the documented app folder
(`docs/operations/EC2_OPERATIONS.md:21`, `docs/infrastructure/INFRASTRUCTURE.md`:
`/home/ubuntu/meshwork-studiov2`). The host runs Ubuntu as user `ubuntu`. An
`/home/ec2-user` path is an Amazon Linux leftover
(`deploy/ec2-user-data.sh`), so the static root was wrong for the deployed box.

---

## P1 — Service `package.json` files are decorative

`package.json` declares workspaces `["client", "server/services/*"]`, and five
service packages re-declare the same dependencies (`drizzle-orm`, `drizzle-zod`,
`express`, `pg`, `zod`, …). But `scripts/build.ts` runs one esbuild pass on
`server/index.ts`. The service packages do not build, publish, or version
anything.

**Fix:** drop the five `package.json` files and the workspace glob, and keep the
directories as plain folders. Or make them real packages. The middle state only
costs `npm ci` time and confuses readers.

---

## P2 — Broken alias, and no duplicate types (corrected 2026-12-09)

- **The duplicate does not exist.** `server/shared/canvas.ts` exports zod
  schemas (`canvasNodeSchema`, `canvasEdgeSchema`, `canvasSyncSchema`, …), not
  `NodeData`, `EdgeData` or `NodeStyle`. `client/src/types/canvas.ts` (66 lines)
  is the only written copy of those three types, so it is the source, not a
  copy. It stays where it is until the server needs the same names.
- `tsconfig.json` mapped `"@shared": ["./server/shared/index.ts"]`, but that
  file does not exist. Nothing imported it, so it was only a trap. **Removed.**

---

## P2 — Dead and contradictory CSS

In `client/src/index.css`:

- `.react-flow__node` appears at lines 378, 417, 485.
- `.react-flow__selection` appears at lines 383 and 498 with different colors
  (`rgba(59,130,246,…)` vs `rgba(26,115,232,…)`).
- `@keyframes node-enter` (365) and `nodeAppear` (489) are identical fades.
- `--radius: 0.5rem` (line 153) has no consumer.

**Fix:** keep one rule per selector, one fade keyframe, and delete `--radius` or
use it.

**Done 2026-12-09:** `--radius` is deleted; nothing read it. The duplicate
selectors are **not** merged yet, because merging them is not a pure move:

- `.react-flow__node` is declared three times. The last one (`nodeAppear`,
  0.35 s) overrides the first (`node-enter`, 0.4 s with a delay), so the first
  rule's animation never runs. Deleting either one changes the timing on
  screen.
- `.react-flow__selection` is declared twice with different colours. The later
  rule wins for background and border, but the earlier one has
  `border-radius: 8px !important` and the later one does not.

Each merge needs a before/after screenshot of a real canvas, so it belongs to
the design pass, not to a cleanup commit.

---

## P2 — Design tokens are not a system

- 380 hex literals, 266 unique, across 7 CSS files.
- `#fff` is used 28 times, `#ffffff` 14 times.
- Arbitrary Tailwind sizes: `[11px]` 109, `[10px]` 44, `[12px]` 43, `[13px]` 22,
  `[9px]` 8; `rounded-[8px]` 3, `rounded-[24px]` 2.
- `tailwind.config.ts` hardcodes radii of 3/6/9px.

**Fix:** define the scale once (one file, named steps), then replace literals in
batches. Hold this until the new `DESIGN.md` lands.

---

## P3 — Repository hygiene

- `server/services/auth/meshwork-auth` is a 24 MB Linux binary in the tree. It
  is a build output. Build it in CI and do not commit it.
- `server/meshwork-auth/` is an untracked stray directory with one file.
- Three auth surfaces exist: `server/auth/*` (7 TS files),
  `server/services/auth` (Go), and `server/shared/auth.ts`, which
  `client/src/pages/AuthPage.tsx:15` imports.
- `server/index.ts:139-145` ships `'unsafe-inline'` and `cdn.jsdelivr.net` in the
  production `script-src` of the CSP.

---

## What is healthy — keep it

- `server/lib/db.ts` — database-per-service, and the boot fails loudly.
- `server/lib/events.ts` — `registerRequired` gives each event one owner.
- `server/lib/drain.ts` — shutdown drains instead of dropping work.
- `server/lib/error-envelope.ts` — one error shape for the API.
- 743 test cases in 147 files; only 4 TODO/FIXME, 3 `as any`/`@ts-ignore`, 3
  `eslint-disable` in `server/`.

---

## Suggested order

1. Nginx consolidation and the app path. **(done)**
2. Split `Workspace.tsx`, one seam at a time.
3. Decide the canvas storage model; remove the loser.
4. One canvas type source; fix the `@shared` alias.
5. Delete the service `package.json` files and the workspace glob.
6. Dead CSS and duplicate rules.
7. Tokens, after the new `DESIGN.md`.
8. Hygiene: binary, stray directory, auth surfaces, CSP.

---

## Resolved — nginx single source of truth (2026-12-08)

`deploy/nginx/meshwork.conf.template` is now the only copy of the routing rules.
The two environments supply only what really differs.

| File                                  | Role                                                            |
| ------------------------------------- | --------------------------------------------------------------- |
| `deploy/nginx/meshwork.conf.template` | All `server { }` rules. One placeholder: `${MESHWORK_WEB_ROOT}` |
| `deploy/nginx/upstreams.host.conf`    | `upstream meshwork_app`/`meshwork_auth` → `127.0.0.1:5000/8081` |
| `deploy/nginx/upstreams.docker.conf`  | Same names → Compose service names                              |

- `scripts/deploy-remote.sh` renders the template with the static root taken
  from the real checkout (`$REPO_DIR/dist/public`) and installs both files. The
  hardcoded `/home/ec2-user/...` path is gone, so the config can no longer point
  at a folder that does not exist.
- `Dockerfile` copies the template to `/etc/nginx/templates/`. The nginx image
  renders it on boot with `NGINX_ENVSUBST_FILTER=MESHWORK_`, so only our
  placeholder is replaced and nginx variables such as `$host` stay intact.
- `deploy/nginx.conf` and `docker/nginx.conf` are removed. Read them from git
  history if you need the old route lists.

Expected effect: one route table to edit, and a static root that always matches
the deployed folder. Not yet verified on the host — the check below only proves
that nginx accepts the rendered config.
