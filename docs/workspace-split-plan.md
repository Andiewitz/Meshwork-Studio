# Workspace split — the plan

> Status: active · Updated: 2026-12-09 · Follows the P0 item in
> `docs/system-design-audit.md`. This page says how we cut
> `client/src/pages/Workspace.tsx` into pieces, in which order, and how we
> check each cut.

## Where we are

| Fact                                     | Value                           |
| ---------------------------------------- | ------------------------------- |
| Page length (was 2,970)                  | 2,304 lines                     |
| `WorkspaceView` starts at                | line 278                        |
| `useCallback` / `useState` / `useEffect` | 28 / 20 / 7 (was 44 / 19 / 9)   |
| Hooks lifted                             | 13 files in `client/src/hooks/` |
| Client tests                             | 41, in `npm run test:client`    |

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

### 1. Starter choice → `use-diagram-starter.ts` (done)

Moves: `starterKey`, `starterPreference`, the `sessionStorage` load effect,
`saveStarterPreference`, `starterReadyWorkspaceId`. It returns the same names,
so the JSX does not change.

Why it is a seam: this is one idea — "has this user seen the starter on this
workspace?" — stored in one place, for one dialog.

Risk: low. Nothing else reads it.

### 2. Workspace actions → `use-workspace-actions.ts` (done)

Moves: `handleDuplicate`, the delete handler with its `confirm()`, and the
mutations they call. The hook takes `{ workspaceId, title, onDeleted }`.

Why: three buttons in the header share one job: change the workspace itself,
not its canvas.

Risk: low. `confirm()` stays as it is; this step does not add a dialog.

### 3. Nested canvas → `use-nested-canvas.ts` (done)

Moves: `canvasStack`, `canvasTransition`, `enterNode`, `exitNode`, the
transition timers, and the materialise step that flattens the stack.

Why: going into a node and coming back out is one behaviour with one piece of
state. Today it is spread from line 700 to line 1,200 and mixed with node
editing.

Risk: medium. The save effect reads `canvasStack` and `canvasTransition`, so
the hook must return values with the same names and the same identity per
render. Check by entering and leaving a node, then reloading the page.

### 4. Node and edge edits → `use-canvas-node-edits.ts` + `use-canvas-edge-edits.ts` (done, in two commits)

Moves: `addNode`, `updateNodeData`, `updateNodeStyle`, `updateNodeType`,
`updateNodePin`, the delete helpers, `onConnect`, `updateSelectedConnections`,
`focusNode`.

Why: each of these is "change the graph, then take a snapshot". They all read
`nodes`, `edges`, `setNodes`, `setEdges`, `takeSnapshot`, `canEdit`. That is
the contract of the hook; the page stops holding fourteen callbacks.

Risk: medium-high. Split it if the move does not fit in one reading: nodes
first, then edges, in two commits.

### 5. Settings dialog JSX → `WorkspaceSettingsDialog.tsx` (done)

Moves: the `Dialog` block at the bottom of the page and its fields. The page
keeps one line: `<WorkspaceSettingsDialog open={...} onOpenChange={...} />`.

Why: the dialog is a screen of its own. The page should not lay out its tags.

Risk: low. No behaviour changes.

### 6. Right pane frame → `WorkspacePropertiesPane.tsx` (done)

Moves: the animated `motion.div` wrapper, the scroll container and the
`PropertiesSidebar` call. The page keeps the selection and passes it down.

Why: the pane's width, animation and scroll rules are visual detail, not page
logic.

Risk: low, but check the narrow screen: the wrapper sets `max-md:absolute`.

## Progress — 2026-12-09

Steps 1–6 are done, one commit each, with `tsc`, `eslint`, `prettier`,
`npm run build` and the 41 client tests green after every step. Two commits
carry a reason worth keeping:

- Step 3 also removed `setStack`/`setTransition` from the persistence options,
  then put them back: the load effect really does close every open level. They
  are not dead, so they stay, with a comment that says why.
- Step 5 needed `WorkspaceSettingsForm` exported from the settings hook, so the
  dialog can take the form as one prop instead of fifteen.

**The page is 2,304 lines, not the 600 in "Done means".** The plan assumed the
markup was about 1,080 lines. It is about 1,450: the canvas element, the
right-click menu with its catalog, the header wiring and the dialogs. Cutting
that needs its own seams, and none of them is free:

1. The pane context menu (catalog search, quick add, suggestions) is a screen.
   It should be `WorkspaceContextMenu.tsx` with `menu`, `onClose` and callbacks.
2. The header call site passes 30 props. `WorkspaceHeader` should read the
   panels hook and the save state itself, or take three grouped objects.
3. The canvas area wiring (`onNodesChange`, `onEdgesChange`, `onDrop`,
   `onNodeDragStop`, the presence handlers) is the last logic block. It is
   riskier than the others because live collaboration reads it.

Those three are the next steps, in that order, each still one commit.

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
