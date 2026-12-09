# Workspace split — the plan

> Status: active · Updated: 2026-12-09 · Follows the P0 item in
> `docs/system-design-audit.md`. This page says how we cut
> `client/src/pages/Workspace.tsx` into pieces, in which order, and how we
> check each cut.

## Where we are

| Fact                                     | Value                               |
| ---------------------------------------- | ----------------------------------- |
| Page length                              | 2,970 lines                         |
| `WorkspaceView` body                     | lines 276–2897 (about 2,600 lines)  |
| JSX inside it                            | lines 1815–2897 (about 1,080 lines) |
| Logic above the JSX                      | lines 276–1815 (about 1,540 lines)  |
| `useCallback` / `useState` / `useEffect` | 44 / 19 / 9                         |
| Hooks already lifted                     | 9 files in `client/src/hooks/`      |

The `useCallback` count is the real problem. The page is not too long because
of its markup. It is too long because 44 named behaviours sit in one function
body, and nothing says which state belongs to which behaviour.

## The rule we follow

> The page composes. A hook owns state. A component owns pixels.

Three shapes are not allowed:

1. **A hook that only forwards values.** If `useThing` returns five setters
   that the page passes straight to a component, the hook added a step and no
   meaning. Put the state in the component, or keep it in the page.
2. **A big-bang move.** One commit moves one block. If the block cannot be
   named in one short sentence, it is two blocks.
3. **A silent change.** A move keeps names, dependency lists and effect order.
   If a name must change, that is a second commit with its own reason.

## How to explain a seam to a junior

- **State** is a value that changes and makes the screen redraw.
- **A hook** is a function that holds state and the code that changes it, so the
  page can call it by a plain name: `useCanvasHistory()` instead of "these two
  arrays and these three callbacks".
- **A seam** is a line where the file can be cut without breaking a call. The
  seam is good when everything on one side needs everything on the other side,
  and nothing else.
- **A pure move** changes only where the code lives. Same inputs, same outputs,
  same order of effects. That is why each step is a small commit: if the app
  breaks, the last commit is the only suspect.

## Target shape

```
client/src/pages/Workspace.tsx            ~500 lines: data, layout, JSX order
client/src/hooks/
  use-canvas.ts                           server canvas (exists)
  use-canvas-save-state.ts                save bookkeeping (done)
  use-canvas-persistence.ts               load + debounced save (done)
  use-canvas-history.ts                   undo / redo (done)
  use-canvas-export.ts                    PNG / SVG / JSON (done)
  use-canvas-tool-settings.ts             toolbar settings (done)
  use-canvas-graph-edits.ts               node and edge changes (todo)
  use-nested-canvas.ts                    enter / leave nested canvases (todo)
  use-workspace-actions.ts                duplicate, delete, rename (todo)
  use-diagram-starter.ts                  first-run starter choice (todo)
  use-workspace-panels.ts                 panels and dialogs (done)
  use-workspace-settings-form.ts          settings fields (done)
client/src/features/workspace/components/
  WorkspaceSettingsDialog.tsx             the settings dialog JSX (todo)
  WorkspacePropertiesPane.tsx             the right pane frame (todo)
```

## Steps

Each step is one commit. Each step ends with `npx tsc --noEmit`,
`npx eslint <changed files> --quiet`, `npx prettier --check <changed files>`.
Run `npm run build` at the root after any step that touches the page's JSX.

### 1. Starter choice → `use-diagram-starter.ts` (~60 lines out)

Moves: `starterKey`, `starterPreference`, the `sessionStorage` load effect,
`saveStarterPreference`, `starterReadyWorkspaceId`. It returns the same names,
so the JSX does not change.

Why it is a seam: this is one idea — "has this user seen the starter on this
workspace?" — stored in one place, for one dialog.

Risk: low. Nothing else reads it.

### 2. Workspace actions → `use-workspace-actions.ts` (~60 lines out)

Moves: `handleDuplicate`, the delete handler with its `confirm()`, and the
mutations they call. The hook takes `{ workspaceId, title, onDeleted }`.

Why: three buttons in the header share one job: change the workspace itself,
not its canvas.

Risk: low. `confirm()` stays as it is; this step does not add a dialog.

### 3. Nested canvas → `use-nested-canvas.ts` (~200 lines out)

Moves: `canvasStack`, `canvasTransition`, `enterNode`, `exitNode`, the
transition timers, and the materialise step that flattens the stack.

Why: going into a node and coming back out is one behaviour with one piece of
state. Today it is spread from line 700 to line 1,200 and mixed with node
editing.

Risk: medium. The save effect reads `canvasStack` and `canvasTransition`, so
the hook must return values with the same names and the same identity per
render. Check by entering and leaving a node, then reloading the page.

### 4. Node and edge edits → `use-canvas-graph-edits.ts` (the biggest win)

Moves: `addNode`, `updateNodeData`, `updateNodeStyle`, `updateNodeType`,
`updateNodePin`, the delete helpers, `onConnect`, `updateSelectedConnections`,
`focusNode`.

Why: each of these is "change the graph, then take a snapshot". They all read
`nodes`, `edges`, `setNodes`, `setEdges`, `takeSnapshot`, `canEdit`. That is
the contract of the hook; the page stops holding fourteen callbacks.

Risk: medium-high. Split it if the move does not fit in one reading: nodes
first, then edges, in two commits.

### 5. Settings dialog JSX → `WorkspaceSettingsDialog.tsx` (~190 lines out)

Moves: the `Dialog` block at the bottom of the page and its fields. The page
keeps one line: `<WorkspaceSettingsDialog open={...} onOpenChange={...} />`.

Why: the dialog is a screen of its own. The page should not lay out its tags.

Risk: low. No behaviour changes.

### 6. Right pane frame → `WorkspacePropertiesPane.tsx` (~120 lines out)

Moves: the animated `motion.div` wrapper, the scroll container and the
`PropertiesSidebar` call. The page keeps the selection and passes it down.

Why: the pane's width, animation and scroll rules are visual detail, not page
logic.

Risk: low, but check the narrow screen: the wrapper sets `max-md:absolute`.

## What we will not do

- **No state library, no context for everything.** The page already has one
  owner per concern after these steps. A context would hide the props instead of
  removing them.
- **No barrel files.** They hide the real import graph and slow the build.
- **No new abstraction with one caller.** If a hook has one call site and
  returns values that are used once, it stays inline.
- **No behaviour change in a move commit.** Fixes get their own commit, with a
  test or a stated manual check.

## Done means

- `Workspace.tsx` under 600 lines, and it reads as a list of screens.
- Every remaining `useCallback` in the page is a wiring callback, not a
  behaviour.
- Each hook file has one sentence at the top that says what it owns.
- `npm run build` passes, and the page loads on a real workspace: open a node,
  come back, draw an edge, undo, reload.
