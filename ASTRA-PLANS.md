# Astra’s wishlist for Meshwork Studio

Meshwork is a design tool for people drawing software. The same canvas should
be good for a messy first thought, a design conversation and a finished figure
in a README.

**The moment I want to get right** — Someone asks, “Where does the order get
saved?” Open Checkout in place. Point to the database. Fold it away and keep
talking. Nobody loses their place, and there’s still only one drawing to maintain.

Keep the paper, ink, soft shadows and small touches of color. Put tools near
the selection and let them disappear when the work is done. A diagram can show
what its author drew. It can’t tell us how fast a service runs or whether it
will fail. Leave simulation, health scores and operational dashboards out.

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

## 2. Fold a selection · first release

- [x] Select Gateway, Orders API and Postgres. Choose **Fold** and name the
      stack **Checkout**. Leave Storefront and the rest of the drawing in place.
- [x] Keep the incoming HTTPS arrow and outgoing OrderPlaced arrow visible.
      Each remembers its real endpoint. Keep parallel arrows distinct.
- [x] Click the stack to open it inline. Restore the exact positions and bends
      the author drew. If space is tight, preview the extra room needed.
- [x] Offer the same action from the keyboard. Undo creating the fold in one
      step. Opening it during a presentation only changes the presenter’s view.

**Acceptance test** — [Fold Checkout](docs/getting-started/USING-MESHWORK.md#fold-a-selection),
drag the stack, save, reload and open it. The original layout should move as
a unit. The event should still come from Orders API. The first release
supports one level of grouping on the current canvas.

## 3. Save views of one drawing

- [ ] Save **Overview**, **Checkout** and **Fulfillment**. Each view remembers
      the framing, open folds and which annotations to show.
- [ ] Rename a service once and see it change everywhere. Let the author
      reorder views and step through them in Presentation Mode.
- [ ] Export the current view with its caption and margins. Preview exactly
      what a reader will see. Keep private notes out of shared files.

## 4. Make editing a line as easy as drawing it

- [ ] Drag a component over an arrow to preview inserting it. Show where
      the label will go and allow a side to be chosen before dropping.
- [ ] Drag a label along its line. Move a bend by hand. Preserve both choices
      when nearby components move.
- [ ] Show temporary alignment and equal-spacing guides. Make room in the
      selected row without rearranging the rest of the page.
- [ ] Escape cancels each gesture. Undo restores the original drawing in one step.

## 5. Sketch alternatives side by side

- [ ] Select the delivery path and make a second version beside it. Try a
      direct call in one and a queue in the other.
- [ ] Attach a short handwritten-style note to the arrow that changed. Keep
      the note attached when the arrow moves.
- [ ] Let a teammate comment on that choice. Keep the preferred version and
      archive the other with the reason for the decision.

## 6. Give a team its own drawing kit

- [ ] Save a selection such as a worker and its queue as a reusable piece.
      Drag it into another project with fresh IDs and editable labels.
- [ ] Pick up the appearance of a card or line and apply it elsewhere without
      changing its meaning. Save a small project palette.
- [ ] Let **See Your Project** offer editable pieces with links to the source.
      Let Jenkos suggest a layout for a selection on request. Preview changes
      on the canvas and keep the author’s work intact on cancel.

## Release checklist for every milestone

- [ ] Test editing, autosave, reload, undo and permissions with a real project.
- [ ] Exercise keyboard-only use, phone layouts, dark mode and large graphs.
- [ ] Verify live integrations separately from fixture tests. Keep the
      existing diagram usable when a provider is unavailable.
- [ ] Add a short, reproducible demo and document known limits.
