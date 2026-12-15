# Meshwork Studio — Sketch Redesign Plan

Status: Phase 1–3 complete (requirements locked, no code changed yet except this plan family).
Requirements: `docs/requirements.md`. Tradeoffs/architecture/tasks: `docs/plan.md`, `docs/tasks.md`.
Inputs read in full: Sketch Design System v2.1 (incl. Appendix A/B, §10, §13) and Sketch Demo HTML.

## Current stack (detected, not assumed)

| Layer             | Finding                                                                                                                                                                                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework         | React 18 + Vite 7 (`client/` workspace, `@meshwork/client`), TypeScript                                                                                                                                                                                                                                                                                 |
| Routing/UI        | wouter (lazy routes), Radix/shadcn primitives in `client/src/components/ui/*` (32 files), Tailwind 3.4 + `tailwindcss-animate`, Framer Motion, lucide + heroicons + react-icons (brand glyphs)                                                                                                                                                          |
| Canvas            | React Flow `@xyflow/react` 12: `SystemNode` (handles, `NodeResizer`, expand/collapse, containment), `MiniMap`, `Controls`, `Background`, custom menus; edges via RF markers/styles (`connection-styles.ts`, `MarkerType.ArrowClosed`), `connectionKind` data (incl. request/response pairs)                                                              |
| Theme             | `data-theme` on `<html>` already (`ThemeProvider`) + localStorage `meshwork-theme`, but **defaults to dark and ignores `prefers-color-scheme`**; Tailwind `darkMode:["class"]` (`.dark` class) — two signals (plan D1)                                                                                                                                  |
| Styling           | Tailwind utilities + 7 CSS files: `index.css` (HSL tokens, glass, grain `feTurbulence 0.65`), `workspace-theme.css` (`ws-*`, heavy `backdrop-filter`), `components/layout/dashboard-theme.css`, `pages/settings.css`, `components/canvas/nodes/node-layer-colors.css`, `components/settings/security-section.css`, `components/ui/action-searchbar.css` |
| Node presentation | `node-presentation.ts`: layers client/edge/compute/data/async/external/other + hex layer colours (light+dark); `SystemNode.tsx` brand map per type (Si*/heroicons, brand colours)                                                                                                                                                                        |
| Inspector         | `PropertiesSidebar.tsx` (~1066 lines): label/provider/technology, description, tags, W/H, style customisation (bg/border/text/shape/icon…), contents, connection fields, AI notes; K8s status picker (existing — keep, D-OP1). No corners/swatch/snap controls today; snap toggle lives in `WorkspaceHeader`, state `snapToGrid` in `Workspace.tsx`     |
| Screens           | `/` Landing, `/login,/register,/forgot-password,/reset-password,/verify-email` Auth, `/home` Home (dashboard), `/settings`, `/templates`, `/connectors`, `/dev`+`/docs`, `/terms,/privacy`, 404, `/workspace/:id` Workspace (canvas + header + left sidebar/palette + properties pane + AI chat/Jenkos + collaborators/members + dialogs)               |
| Tests             | Vitest (unit/integration/client/system), Playwright e2e; client-relevant: `connection-styles.test.ts`, `canvas-layout.test.ts`, `containment.test.ts`, `nested-canvas.test.ts`                                                                                                                                                                             |

Glass/grain present today (must go, H2): `.glass-card/.glass-header` + noise tile in `index.css`; `backdrop-filter: blur(20–22px)` in `workspace-theme.css`, `WorkspaceHeader`, `WorkspaceToolbar`, `Home`, `Landing`, `Dev`, `ui/*` (dialog/popover/menu/sheet/tooltip-adjacent), `ai-chat-input`. Counted surfaces are in commit 5/8 grep gates.

## Component map (existing → Sketch)

| Existing                                                                               | Sketch component                                                 | Commit                                 |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| `Workspace.tsx` canvas pane + RF `Background`                                          | `.board[data-lod]` paper (§5.1) + ink layer                      | 2                                      |
| `SystemNode` (all shapes)                                                              | `.node[data-cat]` (§13.4 layers, measured size)                  | 3                                      |
| Container nodes (VPC/cluster/lane)                                                     | `.tray` group loop (§5.6)                                        | 3                                      |
| RF edges + markers (`connection-styles`)                                                | `.ink-layer` + custom edge (§5.5, D3)                            | 3                                      |
| `WorkspaceHeader` top bar                                                              | `.paper` sheet                                                   | 5                                      |
| `WorkspaceToolbar` / chat tool buttons                                                 | `.dock` + `.tool`                                                | 5                                      |
| `PropertiesSidebar` / `WorkspacePropertiesPane`                                        | `.sheet` inspector (taped) + sketch fields                       | 5 (+K 3/6)                             |
| `MiniMap`, `Controls`                                                                  | `.paper` minimap/dock chips                                      | 5                                      |
| `ui/button.tsx`                                                                        | `.btn` / `.btn--primary` + `hand()`                              | 4                                      |
| `ui/input.tsx`, all bare inputs                                                        | `.field` wrapper + bare input                                    | 4–5                                    |
| `ui/card.tsx`, `WorkspaceCard`, dashboard cards                                        | `.paper`                                                         | 4–5                                    |
| `ui/avatar.tsx`, member/presence stacks                                                | `.avatar`                                                        | 4–5                                    |
| `ui/tooltip.tsx`                                                                       | `.tip` (+`kbd`)                                                  | 4                                      |
| `ui/dialog/alert-dialog/sheet/popover/dropdown/context-menu/toast`                     | `.paper`/`.sheet` + `.btn` (Radix behaviour kept)                | 5                                      |
| segmented/toggle/slider/swatches (today: ad-hoc select/checkbox/range + style pickers) | `.seg/.toggle/.slider/.swatches`                                 | 4                                      |
| `DashboardLayout` + `dashboard-theme.css`                                              | `.paper` shell (layout unchanged)                                | 5                                      |
| Landing/Auth/Templates/Connectors/Dev/legal/404/settings pages                         | nearest `.paper/.btn/.field`                                     | 5–6                                    |
| AI chat (`ai-chat-input`, Jenkos panels)                                               | `.paper` + `.field` + `.btn`; streaming text unchanged           | 5                                      |
| Loading/empty/error (`loading-states`, `ui/error-state`, skeletons)                    | paper-toned states (§7/R-17)                                     | 6                                      |
| `ThemeProvider` + `GlobalThemeToggle`                                                  | `data-theme` + `.paper` icon button                              | 1, 5                                   |
| `CollaboratorCursors`, presence dots                                                   | colours kept (people, not diagram state); frame re-skinned paper | 5 — no Sketch equivalent, listed below |

## Components with no Sketch equivalent (map to nearest, invent nothing)

1. Dashboard sidebar/navigation, project grid + previews (`WorkspacePreview`, `WorkspaceCard` thumbnails) → `.paper` cards; previews draw simplified paper nodes, not full Sketch nodes (D-PREV1).
2. Auth forms, MFA/security settings, account/profile (`Settings`, `SecuritySection`) → `.field`/`.btn`/`.paper`; security copy/behaviour unchanged.
3. Landing marketing sections, Dev/docs long-form, legal text → paper sheets + Jakarta body type; no hand font for body copy.
4. AI chat/agent panels, architecture-plan apply flows, connection-review dialog → sheet + fields + buttons.
5. Collaborators/members/share/export-import menus, presence, remote cursors → avatars + paper menus; cursor colours unchanged.
6. Templates gallery, connectors marketplace pages → paper cards/buttons.
7. Templates/starters chooser, canvas layout dialog, recovery notice → sheet/dialog recipes.
8. Existing K8s status dot + status picker + replica text → re-skinned only (D-OP1 deviation; **not** a Sketch component, **not** new).

## Commit sequence (adapted; each commit builds/typechecks/lints/tests, see `docs/tasks.md`)

1. **Foundation** — fonts, `sketch.css` (verbatim Appendix A), `sketch.ts` (verbatim Appendix B logic), `SketchDefs`, `data-theme` OS+persist+`.dark` sync, this plan. No visible change.
2. **Canvas** — board paper/mottle/vignette/blotches/ghosts?, `data-lod` plumbing (placeholder thresholds, D7).
3. **Diagram objects** — nodes (measured-size Sketch layers, category wash/pen D5, focus≠selected, lift), groups, custom connectors (D3), K setting (inspector slider + store). **Pause gate: screenshots to user.**
4. **Chrome primitives** — `hand()` hook, `.paper/.btn/.field/.seg/.toggle/.slider/.swatches/.avatar/.tip/.kbd` adapters.
5. **Shell** — workspace chrome + dashboard + all pages; glass removed from shell surfaces.
6. **Settings and states** — Settings K/theme/snap persistence; loading/empty/error/disabled sweep.
7. **Accessibility and fallbacks** — focus rings, ARIA, §10 contrast re-audit (both gamuts + pixel check), reduced-motion/contrast/forced-colors verification.
8. **Cleanup** — delete old CSS/tokens/dead components/assets, update `DESIGN.md`/README, final screenshots every screen × both themes.

Git: conventional commits, redesign files only (pre-existing deploy/infra dirty files excluded, user decision 8). Screenshots in commit/PR notes for every visible commit.

## Risks

| #    | Risk                                                                                                                    | Mitigation / gate                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| RK1  | React Flow zoom/scale vs `hand()`/node outlines: CSS transform scale does not fire `ResizeObserver` (§11.4)             | Node layers use measured layout size (memo on w/h), not rendered scale; test at zoom 0.5/1/2 at commit-3 gate; report any drift |
| RK2  | Anchor mapping for custom edges (4 sides × source/target suffixes, junction nodes, self/loop edges, saved edge `type`s) | Pure anchor-map function + unit tests incl. junctions/unknown handles; fallback straight connector, never throw                 |
| RK3  | Selector collisions: Sketch `.sheet/.card/.label` vs shadcn/RF classes; RF stylesheet order                             | Scope workspace recipes; commit 5 grep + screenshot sweep; rename only our usages, never tokens                                 |
| RK4  | Performance: 4 SVG layers + `drop-shadow` lists per node at hundreds of nodes (unmeasured, §9)                          | Commit-3 profile (task 3.7) before thresholds; LOD 2 flat path; memoised paths                                                  |
| RK5  | Cross-browser: `mix-blend-mode` on SVG, `in oklab`, data-URI mottle (§11.1)                                             | Chromium-only claims; Safari/Firefox listed unverified (R-25) unless actually run                                               |
| RK6  | Contrast regressions from token reuse on new surfaces (dashboard/auth/AI have no audited pairs)                         | Commit-7 audit covers every changed pair; no token retuning without re-running full §10 table                                   |
| RK7  | Out-of-gamut washes render differently off-Chromium (§11.5)                                                             | Keep as authored (H5); record, don't fix                                                                                        |
| RK8  | First-visit theme flip (OS light users now get light)                                                                   | Commit-1 screenshots + notes; saved choice always wins                                                                          |
| RK9  | Database/queue/pill silhouettes have no exact Sketch recipe                                                             | D-SHAPE1 decided with screenshots at commit-3 gate (ellipse-top path vs card+radius)                                            |
| RK10 | Huge `SystemNode`/`PropertiesSidebar` files — visual rewrite must not break containment/resize/collab                   | Existing containment/nested/connection tests must stay green every commit; no behaviour edits in style commits                  |

## Deviations (pre-registered; finalise in final report)

- **D-OP1** Existing status dot/picker/replica text kept and re-skinned (user decision; conflicts with design-system "no ops UI" — features win per "do not change features").
- **D-EDGE1** Saved RF edge `type`s (straight/bezier/smoothstep/step) and `animated` marching-ants lose their visual curve/animation; endpoints, labels, kinds, request/response behaviour unchanged. (Very-strict Sketch choice.)
- **D-SHAPE1** Database/queue/external/pill silhouettes: Sketch defines card radii only. Decision at commit-3 gate with screenshots; until then recorded as open, not silently approximated.
  - **Resolution (commit 3):** database = sheet + elliptical top arc + lower straight pass; queue = sheet + two horizontal rail passes; external = dashed pencil pass (Sketch dashed card); pill = Sketch `box` with large radius. All drawn at measured size from stable id seeds. No new shapes invented beyond the generator.
- **D-CAT1** `client` layer maps to `compute`; `other`/workflow defaults map to `external` (plan D5 table is the contract).
- **D-PREV1** Dashboard/preview thumbnails use simplified paper shapes, not full Sketch node layers (performance/simplicity).
- **Ghosts (R-7)** included or omitted decided in commit 2 and recorded here.

## Profiling (to fill at commit 3, task 3.7)

| Board     | Pan (ms/frame)         | Drag 1 node (ms) | Initial render (ms) | LOD chosen |
| --------- | ---------------------- | ---------------- | ------------------- | ---------- |
| 200 nodes | 1.1 ms repaint (probe) | n/a (headless)   | n/a (headless)      | 2 (lite)   |
| 300 nodes | 1.2 ms repaint (probe) | n/a (headless)   | n/a (headless)      | 2 (lite)   |
| 500 nodes | 0.9 ms repaint (probe) | n/a (headless)   | n/a (headless)      | 2 (lite)   |

Probe: Playwright/Chromium headless against `vite preview`, board seeded via
mocked session/workspace/canvas API, full-frame repaint timed after
`requestAnimationFrame` settle. Headless software rendering only — not a
real-device measurement. Thresholds (plan D7): keep placeholders —
lite at ≥150 nodes or zoom ≤0.35, flat at ≥400 nodes or (≥150 nodes and
zoom ≤0.5). Note the probe viewport sat at low fit-zoom, so LOD 2 was
chosen; node counts exclude the one annotation node added per board.
Unverified: real-hardware pan/drag frame times, initial-render cost at
scale, Safari/Firefox behaviour.

## Not verified (until actually run — R-25)

Safari, Firefox, screen readers, touch input, browser zoom, low-DPI, `prefers-contrast: more` in light, forced-colors in dark, performance beyond the commit-3 profile, mottle-tile repetition on very large boards (§5.1).
