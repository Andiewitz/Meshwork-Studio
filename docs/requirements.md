# Sketch Redesign — Requirements (locked)

Status: locked 2026-12-12, after user decisions below. No code before this file.
Source of truth: `Meshwork Studio Sketch Design System.md` v2.1 (Appendix A = `sketch.css`, Appendix B = `sketch.js`, §10 accessibility, §13 implementation).
Visual reference: `Meshwork Studio Sketch Demo.html` (Chromium only in the source; see R-22).

## Locked user decisions (evidence: chat 2026-12-12)

1. **Scope = everything.** All screens get the Sketch redesign: workspace/canvas, dashboard/Home, Landing, Auth, Settings, Templates, Connectors, Dev/docs, legal pages, 404, dialogs, toasts, loading/error/empty states, AI chat/collaboration chrome. Components with no Sketch equivalent map to the nearest `.paper`/`.btn`/`.field`/`.sheet` recipe; no new controls are invented.
2. **No new ops features.** The demo HTML inspector is a visual reference only. Do not add health checks, status, replica counts, or exposure controls that the app does not already have.
3. **Existing ops-like UI is kept and re-skinned only** (deviation D-OP1, see `docs/redesign-plan.md`): the K8s status dot (`SystemNode`, `data.status === healthy|error|…`), the K8s status picker in `PropertiesSidebar` (~line 809: Healthy/Error/…), and replica text in subtitle/accessible label (`node-presentation.ts`, `SystemNode`). No behaviour change; listed in the final report. This resolves the conflict between "no ops UI" (Definition of Done) and "do not change features": features win, visual-only.
4. **Connectors: very strict Sketch.** Custom Sketch edge rendering (see plan D3): open two-stroke arrowheads, graphite/chalk pencil lines, dashed only where current edge data/kind already means async/dashed, blue `--ring` only when the edge touches the selection ("hot"). React Flow closed markers and category-coloured strokes are removed for rendered edges.
5. **Nodes stay resizable.** React Flow `NodeResizer`, handles, containment, expand/collapse, shapes (pill/card/database/queue/external) and brand icons stay. The Sketch paper/pencil/wash/selection layers are drawn at the node's current measured size with a stable seed (seed never changes on resize; geometry is recomputed from the new size).
6. **Node colour = category wash/pen, brand icon only.** Fill/wash and pen come from the 6 Sketch categories (compute/data/network/stream/security/external). The brand glyph keeps its brand colour on the wash (icon contrast still checked at 3:1). An explicit user-picked custom colour (`data.backgroundColor` / style picker) still overrides the wash, as today. Mapping table: `docs/redesign-plan.md`.
7. **Sketchiness (K): inspector + Settings, persisted.** One slider in the inspector sheet and one in Settings, both bound to the same persisted value (local storage). Range follows the demo (0 = ruler-straight, 1 = default, 3 = shaky). Changing it calls `Sketch.setK` and redraws nodes, connectors and `hand()` outlines with the same seeds.
8. **Git:** stage only redesign files per commit. Pre-existing uncommitted deploy/infra changes (`.github/workflows/*`, `Dockerfile`, `deploy/*`, `infra/*`, `README.md`, `docs/operations/*`, `scripts/deploy-remote.sh`) are untouched and never included in redesign commits.

## Hard rules (from brief + design system §0–§13)

- H1 Visual redesign only. No feature or behaviour change except R-6/R-7 (the new K setting, which the brief explicitly requires) and necessary plumbing (`data-lod`, `data-theme`).
- H2 No grain/noise overlay anywhere. No SVG filters on icons. No `backdrop-filter`/glass. The only texture is the §5.1 soft mottle tile (1000px, `feTurbulence` baseFrequency .0030, 2 octaves, `soft-light`). Current `index.css` grain (`feTurbulence 0.65`) and all glass classes must go.
- H3 Text never wobbles. Wobble is seeded, never animated. `Sketch.setK(0)` gives ruler-straight lines.
- H4 Use `sketch.js` exactly as provided in Appendix B (already fixes the zero-length-edge spike on circles/pills). Do not rewrite the generator.
- H5 Keep OKLCH tokens exactly as authored in Appendix A. Do not round or convert to hex. Three light washes outside sRGB (`--wash-compute/stream/security`) stay as authored.
- H6 Dark mode stays deep charcoal (board `0.228 → 0.176`). Do not lighten it to make something fit.
- H7 `sketch.css` stays a global stylesheet of tokens and recipes. Do not rewrite it into Tailwind utilities. Tailwind/shadcn classes are mapped onto it incrementally; old CSS is deleted only in commit 8.
- H8 Icon-size rules must exclude the outline SVG: `.btn svg:not(.hand__svg)` (and equivalents). Outlines sit on the border box, drawn once per seed, never reseeded on resize.
- H9 Focus ≠ selected. Keyboard focus shows only the blue loop + handles. Selected adds the highlighter. They must look different.
- H10 The chosen swatch carries a tick as well as the ring (colour never carries state alone).

## Requirements

Each requirement: Given / When / Then. "Verified" = automated test or a named manual/browser check recorded in the commit/PR notes.

### Foundation

**R-1 Theme switching.** Given no saved choice, When the app loads, Then `data-theme` on `<html>` follows `prefers-color-scheme`; Given a saved choice in `localStorage["meshwork-theme"]`, When the app loads, Then that choice wins and is re-saved. Given the user toggles, Then the choice persists and cross-tab `storage` sync still works.
_Note: today `ThemeProvider.readTheme()` defaults to dark and ignores the OS. This changes._

- G: no saved theme + OS dark → When load → T: `data-theme="dark"`. G: saved "light" + OS dark → T: light and Tailwind `dark:` classes do not fight it (see R-2).

**R-2 One theme signal.** Given Tailwind `darkMode: ["class"]` today, When `data-theme` changes, Then every `dark:` utility and every `[data-theme="dark"]` rule agree. Implementation choice in plan D1 (keep `.dark` class synced from `data-theme`, or switch Tailwind to `[data-theme="dark"]` selector). Automated check: a rendered node/control has the dark token values in dark mode.

- G: theme=dark → When any existing `dark:bg-…` element renders → T: its computed background equals the dark token, not the light one.

**R-3 Fonts.** Given the app loads, When any screen renders, Then Plus Jakarta Sans (500–800) is body/UI and Shantell Sans (500–700) is node titles/meta, group labels, inspector titles and ghost lettering only. Text never uses Shantell for controls, tables or body copy.

- G: open workspace → T: node title computed `font-family` contains Shantell Sans; a button computed font contains Plus Jakarta Sans.

**R-4 Shared defs + no visible change in commit 1.** Given commit 1 lands, When the app is opened, Then there is one hidden SVG defs block with `#g-paper` and `#g-paper-hover` reading `--paper-top/bot` and `--paper-hover-top/bot`, and the UI looks identical to before.

### Canvas

**R-5 Board material.** Given the workspace, When it renders in either theme, Then the canvas shows, top to bottom: 24px pencil dot grid, radial vignette, blotches A/B/C, top-left lamp falloff, vertical `in oklab` board gradient; plus the §5.1 `::before` mottle tile blended `soft-light` (light opacity .8, dark .55). No other texture. React Flow `Background` variants are replaced by this recipe (dot variant only as the grid layer, styled by tokens).

- G: zoom/pan does not change board colours → T: board background layers are in screen space, not world space; corners stay vignette-dark.

**R-6 LOD plumbing.** Given `[data-lod]` on the board container, When zoom/node-count changes, Then lod 0/1/2 is set from measured thresholds. Thresholds are undefined by the design system: commit 2 ships plumbing with a documented default (e.g. zoom ≥0.9 or <300 nodes → 0; mid → 1; far/busy → 2), commit 3+ reports a profile of a few-hundred-node board and adjusts. LOD 1 drops ghosts + mottle and uses `--d-lite`; LOD 2 also drops drop-shadow, gradient fill (flat `--paper-bot`), second pencil pass, icon washes, second connector line and meta line.

- G: `data-lod="2"` → When a node renders → T: no `.pencil2`, no wash blob, shadow token is none/flat; G: `"1"` → T: mottle absent, `.pencil2` present.

**R-7 Ghosts (optional).** Given ghosts are enabled, When the board renders, Then faint erased marks use `--ghost`, blur 1.1px, hand font, decoration only (exempt from contrast). If skipped, say so in the report; omission is acceptable.

### Diagram objects

**R-8 Node rendering (resizable).** Given any current node type/shape, When it renders, Then it draws: paper path via `Sketch.box` sized to the node's measured width/height (radius by shape/corners setting: Square 4 / Soft 16 / Round 30, database/queue/pill shapes keep their silhouette where Sketch has no recipe — see deviation list), fill `url(#g-paper)` (hover: `url(#g-paper-hover)`), two pencil passes (`.pencil` 1.6px light / 1.9px dark + glow; `.pencil2` 1.05/1.3px, opacity .55, offset .55, starting 55% round), icon wash blob offset (−2px,+2.5px, rotate −3°) in the category wash, glyph 26px, title (Shantell 15/20 700, ellipsis), meta (Shantell 12.5/16 500 `--graphite-soft`). Padding `0 14px 0 9px`, gap 8. Handles, resizer, expansion and containment behaviour unchanged.

- G: node id "abc" at 216×68 → When rendered twice → T: identical `d` attributes. G: resize to 300×90 → T: path `d` changes with size, seed inputs unchanged (same id suffixes), outline still on the border box. G: K=0 → T: every point lies on the exact rounded-rect geometry (no noise offset).

**R-9 Node colour mapping.** Given node types mapped in `node-presentation.ts` layers (client/edge/compute/data/async/external/other), When a node renders without a user custom colour, Then: compute→compute, data→data, edge/network+gateway/DNS/CDN/loadBalancer→network, async (queue/bus/nats/scheduler)→stream, security types (vault/auth0/okta/waf/secrets/identity-provider/firewall→security), external (api/stripe/…/pusher)→external, client (user/app)→compute? — exact table in plan; `other`/workflow-* → external (near-zero chroma) unless listed. The glyph keeps its current brand colour; wash/pen never recolour the glyph. Given `data.backgroundColor` set by the user, Then that colour wins over the category wash (current behaviour preserved).

- G: `type:"database"` node → T: `data-cat="data"`, wash uses `--wash-data`; G: same node with custom background `#123456` → T: fill uses the custom colour, category attributes unchanged.

**R-10 Connectors.** Given any edge, When it renders, Then it is drawn by a custom Sketch edge component (plan D3) from handle anchors: `Sketch.connector` geometry, main line 2.3px (dark 2.5) opacity .94 round caps + second line 1.1px opacity .5 offset (.6,−.7), open two-stroke arrowhead (~11px, asymmetric arms) when arrowheads are on, source dot r3.2, dashed `11 9` only when the edge's existing kind/style says dashed/async. Hot (either endpoint selected) → stroke `--ring`, 3.1px (dark 3.3). Edge labels, request/response pairs, click-select, edit, delete and `connectionKind` data behaviour unchanged. Connectors sit under nodes in an `isolation: isolate` ink layer with `mix-blend-mode: var(--ink-blend)`.

- G: edge A→B neither selected → T: stroke is `--graphite`, head path has 2 strokes (no filled marker). G: select B → T: edge stroke is `--ring` and width 3.1. G: edge with `connectionKind:"stream"`/async → T: `stroke-dasharray` is `11 9`. G: arrowheads off → T: no head path, line unchanged.

**R-11 Selection vs focus vs drag.** Given a node, When it has keyboard focus only → Then blue loop (`Sketch.box` W+12/H+12, seed `id+':sel'`) + 4 handle squares, **no** highlighter. When selected → Then additionally the halo blob (offset −7,−5, seed `id+':halo'`), highlighter opacity .9 multiply (light) / alpha (dark). When dragged → Then lift: scale 1.025, rotate −0.8°, `--d-lift` shadow; reduced-motion removes the transform. Hover → `--paper-hover-*` gradient + `--d-hover`.

- G: Tab to a node → T: loop+handles visible, halo absent. G: click-select it → T: halo appears in addition. G: start drag → T: transform is `scale(1.025) rotate(-0.8deg)` (or none under reduced-motion).

**R-12 Groups/containers.** Given a container node (VPC/cluster/lane group), When it renders, Then dashed pencil loop `9 8` 1.7px (`Sketch.loop`), category wash at .55, hand-lettered label, `pointer-events:none` on the loop layer. Containment/drop behaviour unchanged.

- G: container node → T: loop path dasharray `9 8`; inner nodes still draggable into it.

**R-13 Sketchiness setting.** Given the inspector or Settings slider, When the user moves it, Then `Sketch.setK(k)`, all nodes/connectors/`hand()` outlines redraw once with the same seeds, and the value persists (local storage) and restores on reload. G: set K=0 → T: ruler-straight (R-8 check). G: drag slider 1→3 → T: shapes change amplitude but element seeds/ids do not change; no animation during redraw.

### Chrome primitives

**R-14 `hand()` hook.** Given any element with `data-hand`, When it mounts, Then a Sketch React hook/action mounts `.hand__svg` (main + second pencil path) on the border box, radius from `data-r` or computed border-radius capped at half min(w,h), seed from element id/label/text computed once, amplitude `clamp(.35,.9,min(w,h)/70)` × K. A `ResizeObserver` redraws on size change (same seed). On unmount the observer and SVG are removed. `.is-drawn` makes the CSS border transparent; without JS the real 1.5px border shows; forced-colors hides the SVG and restores the border. Segmented pressed button and chosen swatch get outlines/rings per §5.4.

- G: mount a `.btn[data-hand]` → T: one `.hand__svg` child and `.is-drawn`; resize parent → T: svg path updates, seed suffix unchanged; unmount → T: observer disconnected, no leaked nodes (test with fake RO).

**R-15 Primitives.** Given each primitive, When rendered, Then: `.paper`/`.sheet` (paper gradient, `--e-sheet`, optional tape on inspector only), `.btn` 36h r10 + `.btn--primary` (dense fill, `--ink-inverse` label), pressed = translateY 1px + `--e-pressed`, `.field` wrapper (36h, `--well`, bare input inside, ring on `:focus-within`, input itself outline-free), segmented (well track 28h, pressed = raised paper + pencil), toggle 46×26/19px knob, slider (3px groove, 5px `--ring` fill, 20px paper knob, ←/→/↑/↓/Home/End), swatches (28px, `radiogroup`, arrow keys, chosen = `--ring` circle + tick), avatar 30px (pencil ring, hand initials on wash tint), tooltip (inked chip 12/16 700, `kbd` chip), `kbd`. All icon-size rules exclude `.hand__svg`.

- G: primary button → T: background is `--fill-top→--fill-bot` gradient, label `--ink-inverse`. G: field focus → T: ring on wrapper, none on input. G: choose swatch with keyboard → T: `role="radio"` checked moves, tick element present only on chosen.

### Shell and screens

**R-16 Shell.** Given workspace/dashboard/auth/settings/landing/templates/connectors/dev/legal/404, When each renders, Then top bar, tool dock/toolbar, inspector (existing controls only, re-skinned: label, description, W/H, tags, style, connection fields, contents, AI notes, **plus** K slider and existing snap toggle where they already live), minimap, menus, dialogs, empty states use paper + pencil recipes. No `backdrop-filter`, no glass classes. Inspector is a taped `.sheet` (tape removable, §5.7). AI chat panel, collaborators, members/presence avatars, share/export menus are re-skinned with the same primitives; their behaviour, endpoints and copy are unchanged.

- G: render WorkspaceHeader/Dock/dialog in light and dark → T: computed `backdrop-filter` is `none`, element has paper gradient + `--e-sheet` shadow tier.

**R-17 States.** Given loading/empty/error/disabled on every screen, When each occurs, Then it uses Sketch tokens: skeletons are paper-toned blocks (no shimmer animation beyond existing opacity, and none under reduced-motion), empty states are paper sheets with hand-font heading where the demo does so, errors pair icon+text (never colour alone), disabled uses `--ink-off` + `disabled` semantics. Existing loading boundaries (`DefaultLoading`, `RedirectLoading`, error boundaries, toasts) keep their triggers.

### Settings, accessibility, fallbacks

**R-18 Persisted settings.** Given theme, K and snap, When the user changes each, Then the value persists across reload. Theme: `meshwork-theme` (existing key, kept). K: new key `meshwork-sketchiness`. Snap: existing React Flow `snapToGrid` state — persist it in the same local-storage pattern if it is not already persisted; do not change its default (on).

**R-19 Focus visibility.** Given keyboard navigation, When any interactive element receives focus, Then a 2px `--ring` outline + halo is visible on chrome; nodes show loop+handles (R-11). Focus indicator ≥3:1 against its surface in both themes.

**R-20 Contrast.** Given every changed text pair, When audited by the §10 method, Then text ≥4.5:1 and non-text (outlines, connectors, icons on wash, slider/toggle parts, chosen-swatch ring+tick) ≥3:1, under **both** clipping and chroma-reduction gamut mapping, including gradient ends, hover surfaces, highlighter-covered selected cards, group wash over board, wells and dense fills. Board pairs use the worst 0.5% rendered pixel. Asset-by-asset results recorded; informational rows (light swatch pen vs paper 2.27–3.28, highlighter wash 1.17–1.41) stay informational only because ring/tick/name and the blue loop carry the meaning.

- G: run audit script over token pairs → T: 0 gating failures in both themes and both gamut methods. G: screenshot-sample a plain and a selected card → T: sampled RGB within ±3 channels of the model (demo achieved 1–2).

**R-21 Motion & fallbacks.** Given `prefers-reduced-motion` → durations 1ms, lift transform removed. Given `prefers-contrast: more` → board mottle removed, pencil strokes 2.2px full opacity, connectors widened. Given `forced-colors: active` → gradients/shadows stripped, `hand` SVGs hidden, real borders in `CanvasText`, system colours for slider groove/fill, toggle knob/track, tooltip, minimap blocks, selection loop in `Highlight`. Given no JS → chrome keeps real borders (nodes/connectors absent by design, as in demo). Given browser zoom → layouts scroll, no clipped titles.

**R-22 ARIA.** Given a node, When a screen reader/user inspects it → T: `role="button"`, `aria-label` = label + subtitle + (existing status/replicas text if present, per D-OP1) + "Enter to select, arrow keys to move" (existing `nodeAccessibleLabel` format preserved/extended, not weakened). Swatches: `radiogroup`/`radio` with labels. Toggle/slider/segmented use native or Radix roles with keyboard support. Tooltip is not the only carrier of icon meaning (icon buttons keep `aria-label`s).

### Process / definition of done per commit

**R-23 Commits.** Given each commit 1–8, When it lands, Then the app builds, typechecks (`npm run check` / client `tsc --noEmit`), lints, and passes existing tests plus new tests for touched behaviour; the message is Conventional Commits with a body (what + why); visible commits include before/after screenshots (light + dark) in commit/PR notes; only redesign files are staged. **Pause after commit 3 with screenshots before continuing**, unless the user says otherwise.

**R-24 Cleanup & docs.** Given commit 8, When it lands, Then old styles/tokens/dead components/unused assets from the redesign scope are deleted (`index.css` glass/grain/old HSL tokens, `workspace-theme.css`, `dashboard-theme.css`, `settings.css`, `node-layer-colors.css`, `action-searchbar.css`, `security-section.css` are either removed or reduced to Sketch-mapped layers — final state recorded), `DESIGN.md`, README theme section and this plan are updated, and final light/dark screenshots of every screen exist.

**R-25 Honest verification.** Given the final report, When it is written, Then it lists: commit table (hash, summary, files), deviations and why, components with no Sketch equivalent, and what was **not** verified (Safari/Firefox differences for `mix-blend-mode`, `in oklab`, data-URI tile; performance numbers and chosen LOD thresholds; screen-reader pass; touch; browser zoom; low-DPI). Only Chromium results may be claimed as verified.

## Out of scope

- Any server/API/schema change, Go auth, DynamoDB/Postgres, export formats.
- New diagram features (health, replicas, exposure, new node types), new inspector fields beyond K.
- Rewriting Tailwind config wholesale or removing shadcn/Radix primitives.
- Rewriting `sketch.js` or re-deriving tokens (§4 values are copied exact).
- Performance optimisation beyond profiling + LOD thresholds (R-6/R-25).

## Explicitly rejected alternatives (see plan.md Decisions)

- Rewriting the canvas off React Flow to match `renderNode` literally — rejected: breaks resizer/containment/collaboration for zero visual gain.
- Keeping closed markers/category-coloured edges — rejected by user ("very strict").
- Rounding OKLCH to hex or "fixing" out-of-gamut washes — rejected (H5).
- Removing existing status/replica UI — rejected by user (re-skin only, D-OP1).
- Utility-class rewrite of `sketch.css` — rejected (H7).

## Dashboard fit (2026-12-15, `Meshwork Studio Dashboard.html`)

The attached HTML is the design target. It is the Sketch system fitted to
the dashboard only. The workspace editor is out of scope and must not change.

**R-26 Shell.** Given light or dark mode, When DashboardLayout renders, Then
the layout is a fixed full-height grid: a 248px paper sidebar on the left
and a scrolling main area on the right, on the flat board gradient. The
sidebar is a flat sheet (`--paper-bot`, no shadow) with one 1px right edge
(`--line-box`) plus a hand-drawn pencil edge line. All sidebar rows start
at the same left line (x=24). There are no floating rounded panels and no
page padding frame around the shell.

**R-27 Sidebar content.** Given the sidebar, Then it shows, top to bottom:
brand row (dense-fill logo tile + "Meshwork Studio"), the workspace pill
(initial avatar + "{firstName}'s Studio"), a global search field (`.field`,
hand outline, ⌘K keycap) that opens the existing search dialog, Main nav
(Dashboard / Templates / Connectors), Library (Starred, collapsible
Projects), Recents (top 3 by last edited, plus button), then the foot:
Share Meshwork well box and the account row. The active nav row is a raised
paper row with a hand outline. The account row keeps the real Settings /
Log out menu. Starred and Projects link to `/workspaces` (existing route);
there is no starred-only filter in the app today.

**R-28 Home page.** Given Home, Then the page is flat (no hero panel, no
bottom sheet): an `h1` "What should we build, {firstName}?" (800, 28/34),
the sub line, and actions "Browse templates" then "New project" (primary),
both hand-drawn. Below, a bar: the tab segmented control (My projects /
Shared with me / Recently viewed, short labels ≤374px), a sort button
(132px, hand outline), a search field (240px, hand outline), and the
grid/list segmented control. View and sort persist in localStorage
(`meshwork.home.view`, `meshwork.home.sort`). Sort keys: Last edited,
Name, Date created. On the Recently viewed tab the sort button is disabled
and reads "Last viewed".

**R-29 Data mapping (no fake data).**

- My projects = workspaces the user owns (`userId === user.id`, plus legacy
  rows with no owner). Shared with me = workspaces owned by someone else.
  Recently viewed = all workspaces, newest edited first. There is no
  viewed-at field; `updatedAt` is the proxy (recorded deviation).
- Rows have no folder field, so there are no folder tiles, no folder
  breadcrumb, and no "Move to…" menu item. Collections exist server-side
  but are not wired to this list; wiring them is future work, not faked here.
- Cards keep the real actions: open, rename (owners), duplicate, favorite
  star (owners), delete (owners), retry canvas copy (when failed), and
  Copy link (copies the workspace URL). Shared cards show a "Shared" chip
  and have no star, rename, or delete. The sub-line is "Last edited {ago}".
- Search filters by title. The grid ends with a dashed "New project" tile
  (ghost card footprint) on My projects when not searching. List view
  collapses cards and the tile to single rows.
- Loading skeletons, the error + Retry banner, the pending-template flow,
  and the create dialog keep working unchanged.

**R-30 Themes, lines, shadows, responsive.** Given either theme, Then
cards and the sidebar use the soft box line (`--line-box`), controls
(fields, buttons, segmented controls) use the medium control line
(`--line-ctl`), all borders are 1px, fills are flat, and each surface has
at most one soft shadow (no lift, no gloss). `prefers-contrast: more` sets
both lines to `--ink`. At ≤900px the sidebar becomes a drawer behind a
56px top bar, with scrim, Escape to close, and focus moved to the close
button then restored; the theme toggle moves to the top right and hides
while the drawer is open. Touch targets are 44px primary / 40px small and
inputs use 16px text. Breakpoints: 1100px (main padding, search width),
900px (drawer), 640px (phone grid/list), 374px (short tab labels).
Safe-area insets are respected. Existing `data-theme` + `meshwork-theme`
key remain the theme source of truth (the demo's local toggle is not used).

---

# S3 Backup and Host Fixes — Requirements (locked 2026-12-15)

Status: locked 2026-12-15 after four user decisions: use the existing backup
bucket `daily/` prefix; run one backup now and enable the nightly timer; allow a
short app stop now; allow local DynamoDB backup with an explicit flag.

**R-B1 Secret file permissions.** Given the live host has `.env` and old
`.env.bak*` files readable by other local users, When the fix runs, Then each
file is owner-only (`0600`), and Node and auth still pass readiness.

**R-B2 Script cleanup.** Given the old copy-on-start behavior and stale legacy
config, When an operator runs `scripts/start.sh` with no flags, Then it restarts
services without uploading or replacing `dist/`; When the operator passes
`--push`, Then it exits non-zero and points to `deploy.sh`; When health watch
runs, Then it checks `http://127.0.0.1:5000/ready` and
`http://127.0.0.1:8081/readyz` with `/usr/local/bin` on `PATH`; Then no
non-archive runtime script or local config requires `SESSION_SECRET` or the
removed `start:ec2` alias.

**R-B3 Local DynamoDB guard.** Given `NODE_ENV=production` and a loopback
`DYNAMODB_ENDPOINT`, When backup runs without
`BACKUP_ALLOW_LOCAL_DYNAMODB=1`, Then it fails before creating an archive;
When the flag is `1` and the endpoint is loopback, Then it scans the local
canvas table without calling AWS PITR; When the endpoint is not loopback, Then
it fails closed even with the flag.

**R-B4 Verified S3 archive.** Given the live host has stopped writers and backup
config, When the backup runs, Then it uploads `auth.dump`, `workspace.dump`,
`team.dump`, `jenkos.dump`, `metrics.dump`, `postgres-globals.sql`,
`canvas.ndjson`, `objects.ndjson`, and `manifest.json` last under
`s3://meshwork-prod-499867322589-db-backups/daily/<timestamp>/`; Then the
manifest exists, every listed file exists in S3 with the recorded SHA-256 and
byte size, and `canvasItemCount` matches the local table count.

**R-B5 Nightly timer.** Given the manual backup passed, When the timer is
installed, Then `meshwork-backup.timer` is enabled and scheduled daily at
03:15 UTC, the service uses `/home/ubuntu/meshwork-studiov2`, and the next
service start exits 0 with a manifest in S3.

**R-B6 App restored after backup.** Given a backup run succeeds or fails, When
the wrapper exits, Then PM2 has one `meshwork` and one `meshwork-auth` process
online, `scripts/check-release.sh` passes, and public `/ready` returns 200.
