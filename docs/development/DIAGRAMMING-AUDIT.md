# Diagramming and JSON audit

Reviewed Meshwork Studio at `ff323f0`. The test task was to draw an order review, split it into **Ship** and **Revise**, then save, export and reopen the result. This is an engineering walkthrough of the editor. Priorities reflect the consequences of each failure and how early it occurs in the task. No user completion rates were measured.

## Implementation status

The audit describes observed behavior at the reviewed revision. Subsequent commits have fixed or changed several of those behaviors. The current branch has passed the complete unit suite and TypeScript check.

| Area                 | Current implementation                                                                                                                                                               | Remaining handoff                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Import safety        | Graph validation, live graph preview for pasted JSON, explicit new/insert/replace choices, undo, ID remapping for Insert, collaborator broadcasts, and Open in new project.          | Show saved/failed state after import and verify stale revisions and collaborator races in browser coverage.                   |
| Diagram creation     | Visible component picker, Select-mode dragging, name focus on double-click, one-step undo for connected next-step creation, and a branching Workflow starter.                        | Fit canvas around open panels; validate editing and dragging with keyboard, pointer and touch browser coverage.               |
| JSON                 | Existing canvas JSON import/export plus semantic import/export, published schema/example, validated split editor, live graph preview, and whole-diagram export from nested canvases. | Run the authenticated browser journey for pasted import, save, undo and reopen; test nested export in an active child canvas. |
| Rendering and export | Selected connector visibility fixed. Saved line types are now passed through. PNG/SVG sizing and PNG download path updated.                                                          | Inspect actual exports in browser across themes, offline font state, labels, large diagrams, and every routing type.          |
| Templates and AI     | Existing templates are listed in the Templates page. AI planning uses component registry types.                                                                                      | Add template previews and validate end-to-end generation for workflow/data diagrams with controlled AI.                       |
| Production           | No production deployment or feature-flag rollout was performed.                                                                                                                      | Run authenticated staging journey, add release-gated smoke, observe errors and save outcomes, then plan rollout.              |

**Protect existing work first. Then make the next step visible.** At the audited revision, import could silently replace a saved diagram. The original walkthrough also found a hidden catalog, tool-dependent dragging, and disappearing connections on selection. The current implementation has addressed these with the changes listed above.

## What to do today

The importer now validates graphs and offers Insert or Replace on nonempty canvases. Replace is recorded in Undo. Keep an export before working with a valuable project until the full save and collaborator path has been validated in staging.

1. To try a working example, download [approval.json](diagramming/approval.json). Create a new project, choose **Start blank**, then **Project menu → Import JSON**. Close the menu and AI panel, choose **Fit View** and check the save indicator. Reopen to verify both branches.
2. To build by hand, choose **Add component** from the canvas toolbar. Search and select a component. Double-click it to edit its name. Drag nodes in Select mode, then drag between connection handles.
3. Click a connection to set **Connection label**. Click empty space to see the line again. Use **Arrange nodes → Preview layout** to check positioning before applying it.

The changes landed through a series of commits. They add import graph checks, confirmed undoable replacement, explicit insertion with ID remapping, a pasted JSON editor with live graph preview, whole-diagram nested export, visible component search, Select-mode dragging, branching Workflow starters, editable semantic JSON, template browsing and a component catalog for AI plan suggestions. The connected next-step action records one undo step and broadcasts its outcome label. TypeScript checking passed, and the complete unit suite passed with 779 tests across 129 files. An authenticated Playwright journey now exercises pasted JSON preview, insert, undo, save and reload. Run it with the disposable identity service before production release.

The example below uses the current file format. Five nodes, four edges and both branch labels survived save and reload. Chat is closed in this view.

![Order flows through Review to Approved, with Yes leading to Ship and No leading to Revise.](diagramming/approval.jpg)

## Where creating a diagram breaks down

### 1. The starting point hides the first step

Choosing Workflow made four nodes and three edges. At 1440 × 900 the open Jenkos panel covered **Request** completely. The arrow looked like it came from the chat. The decision had one outgoing line with no condition.

![Default Workflow starter with Request hidden behind Jenkos and only three visible nodes.](diagramming/workflow.jpg)

[All three starters](../../client/src/features/workspace/utils/diagram-starters.ts) place nodes on a single row and connect consecutive pairs. Architecture and Data pipeline also use this recipe. [Workspace](../../client/src/pages/Workspace.tsx) centers the starter in the window and fits the graph without excluding floating panels.

**Change** the Workflow starter to teach a real fork. Fit to the space between open panels on creation, import and selection. Collapse chat when a manual starter needs more space. Keep **Describe with Jenkos** available beside **Start blank**, **Use example** and **Import**.

### 2. Start blank removes the cues for adding and moving

| Task              | What happened in Chromium                                                                                                                                                                    | Recommended behavior                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a normal node | The toolbar offered a zone, sticky note and annotation. Right-click opened the searchable catalog. Ctrl/⌘ K searched projects, existing canvas items and navigation.                         | Put **+ Add** on the toolbar and blank canvas. Reuse Quick Add for click, touch and a keyboard command. Keep right-click as an accelerator. |
| Choose Decision   | Typing “decision” filtered the list. Enter in the field created nothing. Clicking the result worked.                                                                                         | Focus the first match and support arrow keys, Enter and Escape. Focus the new label immediately.                                            |
| Move a step       | The same drag left the node at its original position in Select and moved it in Pan.                                                                                                          | Drag a node to move in Select. Drag the background to select a region. Space-drag pans. Preserve locks and viewer permissions.              |
| Rename a decision | Double-click opened the inspector. Focus remained on the node in the tested case. Typing did not rename it. Display name worked. Technology, provider and AI metadata compete with the task. | Double-click or F2 edits the label in place. Put the condition and outcomes first for a decision. Keep advanced fields available.           |
| Extend a branch   | Dragging to an existing handle made a fourth edge. Releasing over empty space did nothing.                                                                                                   | Offer **Add next step** on selection and on release. Create the node and labeled edge in one undo step. Escape cancels both.                |

[The registry](../../client/src/features/canvas/nodes/node-registry.ts) has 86 definitions, 77 with palette entries, including six workflow and six data pipeline roles. [Search](../../client/src/features/canvas/nodes/node-types.ts) already matches aliases and descriptions. The problem is reaching it. In [Workspace](../../client/src/pages/Workspace.tsx), see `onPaneContextMenu`, `nodesDraggable`, `onNodeDoubleClick` and the Quick Add block. Quick Add and drop round to 12 even though normal movement reads grid settings. Use one placement rule.

### 3. Selection hides precisely what needs inspection

Select **Approved?** in the example. The incoming line and both branches vanish. Yes and No remain floating. Clicking away restores the lines. Selecting a single edge also hides that edge.

![Selecting Approved hides three connections, leaves the labels visible and opens a properties panel over the destinations.](diagramming/decision.jpg)

**Verified cause.** In both themes the selected paths computed to `stroke: none`. [SketchEdge](../../client/src/features/canvas/edges/SketchEdge.tsx) marks a connection hot when it or an endpoint is selected. [Sketch CSS](../../client/src/lib/sketch/sketch.css#L638) uses `stroke: var(--ring)`. The resolved [global theme value](../../client/src/index.css#L130) was a channel list such as `24 95% 53%`, invalid as a standalone color. Give the editor its own complete color value and test visible contrast, including arrowheads, in both themes.

**Shape controls also mislead.** On the angled Yes branch, Straight, Bent, Rounded and Curved each became pressed. All generated identical SVG path data. The final export recorded `type: "straight"`. The [toolbar](../../client/src/features/workspace/components/WorkspaceToolbar.tsx#L313) updates the stored type, but [displayedEdges](../../client/src/pages/Workspace.tsx#L1070) routes every shape through one sketch geometry. Respect the saved routing choice and apply the pencil effect to that route. Anchor labels to its actual midpoint with legible backing. Also distinguish dashed and dotted patterns, which share one sketch dash rule.

### 4. Useful tools work in isolation

- **Layout** offered a preview of five moves before applying anything. [The dialog](../../client/src/features/workspace/components/CanvasLayoutDialog.tsx) supports flow, hierarchy, grid, swimlanes, selection and pinned nodes. Reuse this review step for imported diagrams. The [layout engine](../../client/src/features/workspace/utils/canvas-layout.ts) caps input at 1,000 nodes, below the save limit.
- **Connections** support a request and response pair, async events and primary paths. [Connection creation](../../client/src/features/workspace/utils/connection-styles.ts) already builds two arrows together. Add a workflow equivalent for Yes and No. In the tested invalid graph, Review connections flagged missing descriptive detail on “Request → missing”. A missing endpoint needs a repair prompt before optional metadata advice.
- **Templates** appear in global search, but [Templates](../../client/src/pages/Templates.tsx) says the library is unavailable. The [landing page](../../client/src/pages/Landing.tsx) and [Home](../../client/src/pages/Home.tsx) already support starting projects from preloaded templates. Surface working examples through one picker with previews.
- **Jenkos** can propose changes to a selection or the canvas. [Change review](../../client/src/features/workspace/agent/tools/canvas-change-preview.ts) covers removals, five or more changes, replacement and reorganization. [The sidebar](../../client/src/features/workspace/components/WorkspaceLeftSidebar.tsx) checks for a changed graph before applying reviewed edits. The [plan prompt](../../client/src/features/workspace/agent/architecture-planner.ts) lists architecture types and omits workflow and pipeline roles. Align suggestions and supported roles with the chosen starter. AI behavior here is based on source inspection.

## JSON and saving

### What the editor actually does

[Project menu → Import JSON](../../client/src/features/workspace/components/WorkspaceHeader.tsx#L411) opens a file picker. [The parser](../../client/src/features/workspace/utils/export-canvas.ts#L194) reads the complete file, reports only the first schema error and returns nodes and edges. [The import handler](../../client/src/features/canvas/editing/use-canvas-export.ts#L67) normalizes dimensions, orders parents before children, replaces both arrays and announces the node count. [Normal autosave](../../client/src/features/canvas/persistence/use-canvas-persistence.ts) runs later. The separate HTTP import endpoint is absent from this flow.

| Experiment in a disposable editor project                                                                                                            | Observed outcome                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export the four-node Workflow, import it again, save, reload and export                                                                              | The four node IDs, node data, positions and three edge IDs survived. The first file was 3,528 bytes and included measured dimensions, styles, handle names and selection state.                                                                                                                   |
| Reload a saved four-node project. Import one node with a different title, `version: 99` and `exportedAt: "anything"`. Close the menu and click Undo. | No warning. The project kept its name. Undo left one node. The save returned 200 and reopening showed one node.                                                                                                                                                                                   |
| Import empty arrays with a timestamp into a five-node project                                                                                        | “Imported 0 nodes”. The server stored zero nodes and zero edges. Reload was blank.                                                                                                                                                                                                                |
| Import four nodes with one edge targeting a nonexistent ID                                                                                           | “Imported 4 nodes”, followed by HTTP 400 and “Could not save canvas”. The tab showed four nodes and zero visible lines. The server retained the prior one-node graph.                                                                                                                             |
| Import while “Saving paused” was visible                                                                                                             | The visible graph changed even though saving remained paused. Loading the saved version discarded the local change.                                                                                                                                                                               |
| Open a Server’s internal project, import Workflow, export there, then export from the root                                                           | The child file held only Workflow under the parent title. The root file held two top-level nodes with the four internal nodes under `Server.data.subCanvas`.                                                                                                                                      |
| Put Yes only in `edge.data.label` and No only in `edge.label`                                                                                        | Both values appeared in their inspectors. Only No rendered on the canvas. [The inspector](../../client/src/features/workspace/components/PropertiesSidebar.tsx#L949) checks both locations. [The renderer](../../client/src/features/canvas/edges/SketchEdge.tsx#L184) reads the top-level label. |

**Why Undo fails.** Import never records a pre-import snapshot. After reload there is no earlier entry to restore. With history present, Undo can target an unrelated edit. The starter already illustrates the missing safeguards in [applyDiagramStarter](../../client/src/pages/Workspace.tsx#L799), including checking readiness and conflicts, taking a snapshot, broadcasting the change and fitting the view. [Nested navigation](../../client/src/features/canvas/navigation/use-nested-canvas.ts) swaps the visible graph. Normal JSON export uses the visible arrays, while draft export reconstructs the root.

### Three different contracts

| Path                                                                           | Accepted input and behavior                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Editor file](../../client/src/features/workspace/utils/export-canvas.ts#L19)  | Requires arrays `nodes` and `edges` plus any string `exportedAt`. Exports version 1. Accepts any numeric version or none. Nodes need a string ID, numeric x/y position and data object. Type is optional. Edges need a string ID, source and target. Extra node and edge fields pass through. |
| [Full save](../../server/shared/canvas.ts#L189)                                | Requires `baseRevision`. Checks nonempty unique IDs, endpoints, parents, containment cycles and limits of 5,000 nodes and 10,000 edges. Export metadata isn't required. The API also supports revisioned deltas.                                                                              |
| [HTTP import](../../server/services/canvas/routes/canvas-import-routes.ts#L50) | Can drop invalid items, report counts and up to ten warnings, reject an unusable graph or refuse a stale revision. The revision defaults to zero. A successful request writes the result. Never call it just to preview.                                                                      |

**Direct schema checks.** The [documented Minimal Canvas](../architecture/CANVAS_SCHEMA.md#minimal-canvas) passed full save with a revision but failed file import on `exportedAt`. Blank IDs, duplicate IDs, a node parenting itself, a missing edge endpoint and 5,001 distinct nodes each passed file parsing and failed full snapshot validation. Both accepted an unknown node type. Both rejected missing positions. These checks compare schemas before normalization, separate from the browser results above.

### A safer file experience

1. Offer **Open in new project** by default on a populated canvas. Also offer **Insert** and explicit **Replace**. Show the target breadcrumb and counts of additions, removals and warnings. Label exports **Whole diagram** and **This level**, and put the level in the filename.
2. Parse file, drop or pasted JSON into a temporary graph. Check supported versions, byte and graph limits, references and nested graphs before changing state. Keep unknown component metadata intact. Show actionable issues such as “Edge broken points to missing. Choose a destination or remove the edge.” Never silently discard invalid items.
3. Recheck edit access, revision, target level, draft state and transition before applying. For Insert, allocate new IDs and rewrite edges, parents and nested references within their scopes. Preserve existing positions. For Replace, require confirmation with the removal count, especially for empty files.
4. Apply one undoable operation using the same collaboration and persistence path as other graph changes. Fit to visible space. Distinguish **Applied locally**, **Saved** and **Could not save**. Keep a recoverable copy on failure. Cancel and validation errors must leave the graph, draft, history and server revision unchanged.

### Separate a faithful backup from an easy way to write a diagram

Keep existing v1 files readable. A backup should preserve layout, containers, nested graphs, handles, styling and user metadata. Exclude transient selection and measurement state from a stable export after checking compatibility. Warn before sharing files that contain internal notes or AI metadata.

For hand-written files, reuse the component and connection fields from [architecture plans](../../server/shared/architecture-plan.ts) without requiring AI-specific assumptions or risks. The following is **a proposed input format**. It will fail the current importer. Use [approval.json](diagramming/approval.json) for a working file today.

```json
{
  "format": "meshwork-diagram",
  "version": 1,
  "components": [
    { "id": "check", "type": "workflow-decision", "label": "Approved?" },
    { "id": "ship", "type": "workflow-output", "label": "Ship" },
    { "id": "revise", "type": "workflow-output", "label": "Revise" }
  ],
  "connections": [
    { "source": "check", "target": "ship", "label": "Yes" },
    { "source": "check", "target": "revise", "label": "No" }
  ]
}
```

Resolve roles through the registry, generate stable edge IDs, normalize labels once, choose handles and lay out missing positions. Preserve deliberate positions when supplied. Preview before applying. Publish a versioned JSON Schema and test every documented example with its intended reader. Separate graph examples from importable files in the [schema reference](../architecture/CANVAS_SCHEMA.md). Teach adding, moving and connecting in the [first project guide](../getting-started/USING-MESHWORK.md), which currently teaches a sticky note.

## Image handoff

- **PNG failed twice** with “Failed to fetch”. The browser blocked [fetching the generated PNG data URL](../../client/src/features/workspace/utils/export-canvas.ts#L148) under the [content security policy](../../server/index.ts#L165). Use direct blob generation and download. Keep the policy intact.
- **SVG downloaded** but rendering it standalone in Chromium showed a roughly 450-pixel-wide graph on a 2,036 × 344 surface, a detached dark strip and low contrast. [The capture code](../../client/src/features/workspace/utils/export-canvas.ts#L105) passes numeric 50 as proportional viewport padding, doubles output dimensions and uses a fixed dark background. The exported transform had scale 0.5. Use pixel padding, size the viewBox to graph bounds and test both themes with fonts offline. Check actual output beyond the download event.

## Recommended delivery order

| Priority | Work                                                            | Acceptance check                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | Protect import and recovery                                     | Replay the destructive, invalid and paused cases above. No mutation before confirmation. Undo restores the exact prior diagram. A stale preview cannot overwrite a collaborator's edit.                  |
| P1       | Fix connector visibility, labels and routing                    | Select an edge and each endpoint in both themes. Visible lines stay attached. The four routing options visibly differ on an angled edge and survive save and reload.                                     |
| P1       | Make the first diagram possible without hidden gestures         | Starting blank, create the example with no right-click, tool switch or assistant. Run the task with pointer and keyboard separately. All five nodes fit beside open panels at 1280 × 720 and 1440 × 900. |
| P1       | Restore usable image exports and label JSON scope               | Download PNG and SVG under the real policy and inspect content, bounds, contrast and labels. Verify root and child backups separately in fresh projects.                                                 |
| P2       | Add paste, insertion, semantic JSON and a shared example picker | Generate the same editable fork from a file, typed text and a starter. Insert it twice without collisions. Preserve unrelated nodes and round-trip nested v1 backups.                                    |

For a usability check, ask first-time users to create and reopen the example without explaining the controls. Track time to first node and first connection, failed drags, help requests, and whether both labeled outcomes survive. Treat any unexpected overwrite as a release blocker.

## Evidence and limits

Local Chromium at 1440 × 900, disposable identity and backing services, real editor, downloads, HTTP responses and reloads. Remote fonts were unavailable. The focused run passed **334 tests across 51 files** using `npx vitest run tests/unit/workspace tests/unit/ai/diagram-design.test.ts tests/unit/ai/jenkos-agent-canvas-flow.test.ts`. Existing [file tests](../../tests/unit/workspace/export-canvas.test.ts) explicitly require an export timestamp and allow empty arrays. Add browser coverage of the complete edit, import, save and undo sequence alongside these tests.

No live AI request, second collaborator, production deployment, mobile device or moderated user study was exercised. The screenshots and JSON sample document the current editor. The proposed changes remain implementation work.
