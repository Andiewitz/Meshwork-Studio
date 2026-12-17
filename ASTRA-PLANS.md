# Astra’s wishlist for Meshwork Studio

**Goal** — Help an engineer explain how a system works, check the design against
the code, and make a defensible change. A useful portfolio demo should show
all three using one project.

## 1. Presentation Mode · first release

Try the [Order processing walkthrough](docs/getting-started/USING-MESHWORK.md#present-a-request).
Select Storefront, follow `POST /orders` to Orders API, and explain why the
Postgres write and the `OrderPlaced` event take different paths.

- [x] Start from a component or a diagram overview. Frame the relevant
      components automatically and highlight the active arrow.
- [x] Show the component roles and connection labels the author wrote. Let
      the presenter choose a branch, step back, replay and return to the map.
- [x] Keep the walkthrough read-only. Exit with the original viewport,
      selection, undo history and diagram intact.
- [x] Support keyboard navigation, reduced motion, small screens and both themes.
- [ ] Later, save named routes with speaker notes and let guest viewers replay
      a route without exposing the notes.

**Acceptance test** — Present a fork, revisit the other branch and traverse
a cycle without getting stuck. Exit and undo the last real edit.

## 2. Architecture debugger

Expand the local diagram check into a review that points to specific nodes
and edges. Start with unreachable services, cycles and single points of
failure. Ask the author to identify entry points and redundancy boundaries
before diagnosing availability risks.

- [ ] Explain each finding with the path that triggered it and a way to
      dismiss intentional exceptions.
- [ ] Check protection, retries and caching only when the relevant policy or
      metadata is available. Mark missing evidence as unknown.
- [ ] Let Jenkos suggest a repair with a before-and-after preview and one undo.

## 3. Architecture simulation

Build a repeatable experiment for the order flow. Start at 100 requests per
second, slow the worker, then take it offline. Watch queue depth rise, restore
the worker and measure how long the backlog takes to drain.

- [ ] Model throughput, latency, concurrency, retry limits and cache hit rate.
- [ ] Animate traffic through load balancers, services, stores and queues.
      Include a text summary and a pause control.
- [ ] Compare baseline and failure scenarios using a fixed seed. Publish
      assumptions, units and limits alongside the results. Keep simulated
      estimates distinct from production measurements.

## 4. GitHub architecture drift

Build on **See Your Project** and its revision check. Show what changed
between two scans and why it matters to this diagram.

- [ ] Distinguish added, removed and changed components with text and color.
      Link every proposed change to repository evidence.
- [ ] Let authors accept changes individually while preserving manual layout,
      names, annotations and unrelated connections.
- [ ] Offer opt-in GitHub App updates with minimal read permissions, verified
      webhook signatures and duplicate delivery protection.

## 5. Time machine and decision records

- [ ] Name a snapshot before a risky edit, compare revisions visually and
      restore a copy without losing later work.
- [ ] Branch a design to compare alternatives. Record the context, trade-offs,
      decision and consequences alongside the components involved.
- [ ] Demonstrate why the order flow moved fulfillment behind a queue.

## 6. Engineering imports and exports

- [ ] Begin with Docker Compose services and declared dependencies. Add
      Kubernetes manifests, Terraform and OpenAPI incrementally. Parse
      untrusted input as data without running repository code.
- [ ] Export Mermaid, PlantUML, PDF, Markdown and architecture decision
      records alongside the existing SVG and editable JSON options.
- [ ] Use fixture projects to check round trips. Report unsupported fields
      before import and flag any loss of detail during export.

## Release checklist for every milestone

- [ ] Test editing, autosave, reload, undo and permissions with a real project.
- [ ] Exercise keyboard-only use, phone layouts, dark mode and large graphs.
- [ ] Verify live integrations separately from fixture tests. Keep the
      existing diagram usable when a provider is unavailable.
- [ ] Add a short, reproducible demo and document known limits.
