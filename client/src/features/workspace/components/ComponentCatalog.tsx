import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CircleDot, Search, StickyNote, X } from "lucide-react";
import {
  catalogGroups,
  searchNodeCatalog,
  NODE_DESCRIPTIONS,
} from "@/features/canvas/nodes/node-types";
import { NodeSample } from "@/features/canvas/nodes/NodeSample";
import {
  DIAGRAM_CONTEXTS,
  STARTER_RECOMMENDATIONS,
  type DiagramContext,
} from "../utils/diagram-starters";
import "./component-catalog.css";

interface Props {
  anchor?: { left: number; top: number };
  context: DiagramContext;
  onContext: (value: DiagramContext) => void;
  onChoose: (type: string, label: string) => void;
  onStarter?: () => void;
  onClose: () => void;
}

export function ComponentCatalog({
  anchor,
  context,
  onContext,
  onChoose,
  onClose,
  onStarter,
}: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(anchor ? "suggested" : "all");
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searching = !!query.trim();
  const suggested = filter === "suggested" && !searching;
  const results = searchNodeCatalog(query);
  const groups = searching
    ? [{ group: "Results", entries: results }]
    : suggested
      ? [
          {
            group: "Suggested",
            entries: STARTER_RECOMMENDATIONS[context].flatMap((type) =>
              results.filter((item) => item.type === type),
            ),
          },
        ]
      : catalogGroups.filter(
          (item) => filter === "all" || item.group === filter,
        );
  const first = groups.at(0)?.entries.at(0);

  function move(from: number, delta: number) {
    const buttons =
      scroller.current?.querySelectorAll<HTMLButtonElement>("button");
    if (!buttons?.length) return;
    if (from + delta < 0) search.current?.focus();
    else buttons[Math.min(buttons.length - 1, from + delta)].focus();
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="mw-library-shade" />
        <Dialog.Content
          className="mw-library"
          onClick={(e) => e.stopPropagation()}
          style={
            anchor
              ? {
                  left: `clamp(10px,${anchor.left}px,100vw - var(--library-w) - 10px)`,
                  top: `clamp(10px,${anchor.top}px,100dvh - var(--library-h) - 10px)`,
                }
              : undefined
          }
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            search.current?.focus();
          }}
        >
          <header>
            <Dialog.Title>Components</Dialog.Title>
            <Dialog.Description className="sr-only">
              Choose a component to add to the drawing. Search by name,
              technology or role.
            </Dialog.Description>
            <Dialog.Close aria-label="Close component library">
              <X size={18} />
            </Dialog.Close>
          </header>
          <div className="mw-library-search">
            <Search size={17} />
            <input
              ref={search}
              type="search"
              aria-label="Search node catalog"
              autoComplete="off"
              placeholder="Search components, e.g. Redis"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                scroller.current?.scrollTo(0, 0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter" && first) {
                  event.preventDefault();
                  onChoose(first.type, first.label);
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  move(-1, 1);
                }
              }}
            />
          </div>
          <div className="mw-library-tools">
            <select
              aria-label="Component group"
              value={searching ? "all" : filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setQuery("");
                scroller.current?.scrollTo(0, 0);
              }}
            >
              <option value="all">All components</option>
              <option value="suggested">Suggested</option>
              {catalogGroups.map(({ group }) => (
                <option key={group}>{group}</option>
              ))}
            </select>
            {suggested ? (
              <select
                value={context}
                aria-label="Suggested nodes"
                onChange={(e) => onContext(e.target.value as DiagramContext)}
              >
                {DIAGRAM_CONTEXTS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            ) : (
              <span role="status">
                {groups.reduce((n, g) => n + g.entries.length, 0)} available
              </span>
            )}
          </div>
          <div
            ref={scroller}
            className="mw-library-list"
            onKeyDown={(event) => {
              if (!event.key.startsWith("Arrow")) return;
              const buttons = Array.from(
                event.currentTarget.querySelectorAll("button"),
              );
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              const cols = Number(
                getComputedStyle(event.currentTarget).getPropertyValue(
                  "--library-columns",
                ),
              );
              const delta =
                event.key === "ArrowDown"
                  ? cols
                  : event.key === "ArrowUp"
                    ? -cols
                    : event.key === "ArrowRight"
                      ? 1
                      : -1;
              move(index, delta);
            }}
          >
            {first ? (
              groups.map(({ group, entries }) => (
                <section key={group}>
                  {!searching && filter === "all" && <h3>{group}</h3>}
                  <div className="mw-library-grid">
                    {entries.map((entry) => (
                      <button
                        type="button"
                        key={entry.type}
                        title={NODE_DESCRIPTIONS[entry.type]}
                        data-component={entry.type}
                        onClick={() => onChoose(entry.type, entry.label)}
                      >
                        <NodeSample type={entry.type} />
                        <span>
                          {searching && entry.type.startsWith("k8s-")
                            ? "Kubernetes "
                            : ""}
                          {entry.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            ) : (
              <p>
                No matching components. Try a role like “queue” or “database”.
              </p>
            )}
          </div>
          <footer>
            <button onClick={() => onChoose("note", "Note...")}>
              <StickyNote size={15} />
              Sticky Note
            </button>
            <button onClick={() => onChoose("junction", "Junction")}>
              <CircleDot size={15} />
              Junction
            </button>
            {onStarter ? (
              <button onClick={onStarter}>Choose a starter</button>
            ) : suggested ? (
              <button onClick={() => setFilter("all")}>Browse all nodes</button>
            ) : null}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
