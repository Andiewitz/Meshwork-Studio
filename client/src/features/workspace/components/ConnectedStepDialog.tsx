import { useState } from "react";
import type { Node } from "@xyflow/react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NodeSample } from "@/features/canvas/nodes/NodeSample";
import { catalogGroup } from "@/features/canvas/nodes/catalog-groups";
import { searchNodeCatalog } from "@/features/canvas/nodes/node-types";
import {
  CONNECTION_PRESETS,
  type ConnectionPreset,
} from "../utils/connection-styles";
import type { Step } from "../utils/connected-step";
import { STARTER_RECOMMENDATIONS } from "../utils/diagram-starters";

const next: Record<string, string> = {
  user: "gateway",
  gateway: "microservice",
  microservice: "database",
  queue: "worker",
  worker: "database",
  "workflow-decision": "workflow-task",
  "data-source": "data-transform",
};

function nodeName(node: Node) {
  return typeof node.data.label === "string" && node.data.label.trim()
    ? node.data.label
    : (node.type ?? "Untitled");
}
export function ConnectedStepDialog({
  nodes,
  source,
  initialPreset,
  onApply,
  onClose,
}: {
  nodes: Node[];
  source: Node;
  initialPreset: ConnectionPreset;
  onApply: (step: Step) => boolean;
  onClose: () => void;
}) {
  const peers = nodes.filter((node) => node.id !== source.id);
  const [existing, setExisting] = useState(false);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState(
    source.type === "workflow-decision" ? "Yes" : "",
  );
  const [preset, setPreset] = useState(initialPreset);
  const [error, setError] = useState(false);
  const context = source.type?.startsWith("workflow-")
    ? "workflow"
    : source.type?.startsWith("data-")
      ? "data"
      : "architecture";
  const rank = (type: string) => {
    if (type === next[source.type ?? ""]) return -1;
    const order = STARTER_RECOMMENDATIONS[context].indexOf(type);
    return order < 0 ? 100 : order;
  };
  const options = existing
    ? peers
        .map((node) => ({
          id: node.id,
          title: nodeName(node),
          type: node.type ?? "generic",
          detail: node.type ?? "Component",
        }))
        .filter((o) =>
          (o.title + " " + o.detail)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
    : searchNodeCatalog(query)
        .sort((a, b) => (query.trim() ? 0 : rank(a.type) - rank(b.type)))
        .map((item) => ({
          id: item.type,
          title: item.label,
          type: item.type,
          detail: catalogGroup(item.type),
        }));
  const selected = options.find((o) => o.id === choice) ?? options.at(0);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 select-text">
        <div>
          <DialogTitle>Add connected step</DialogTitle>
          <DialogDescription className="ws-muted mt-1 break-words">
            From {nodeName(source)}
          </DialogDescription>
        </div>
        <form
          className="grid gap-4 text-sm ws-ink min-w-0"
          onChange={() => setError(false)}
          onSubmit={(event) => {
            event.preventDefault();
            if (!selected) return;
            const done = onApply({
              target: existing
                ? { id: selected.id }
                : { type: selected.id, name },
              label,
              preset,
            });
            if (done) onClose();
            else setError(true);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((value) => (
              <button
                type="button"
                key={String(value)}
                className={
                  "btn justify-center " +
                  (existing === value ? "btn--primary" : "")
                }
                aria-pressed={existing === value}
                disabled={value && !peers.length}
                onClick={() => {
                  setExisting(value);
                  setQuery("");
                  setChoice("");
                  setError(false);
                }}
              >
                {value ? "On canvas" : "New component"}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <Field>
              <Input
                type="search"
                aria-label="Search destinations"
                placeholder={
                  existing
                    ? "Find a node by name or role"
                    : "Search roles, e.g. Redis or queue"
                }
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setChoice("");
                }}
              />
            </Field>
            {selected ? (
              <div className="flex items-center gap-2 min-w-0">
                <NodeSample type={selected.type} />
                <select
                  aria-label="Destination"
                  className="sketch-select block min-w-0 flex-1 truncate"
                  value={selected.id}
                  onChange={(event) => setChoice(event.target.value)}
                >
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.title} · {option.detail}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p role="status" className="ws-muted">
                No matches. Try another name or role.
              </p>
            )}
          </div>
          {!existing && (
            <Field label="Display name">
              <Input
                maxLength={120}
                placeholder={selected?.title}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              Connection
              <select
                className="sketch-select w-full"
                value={preset}
                onChange={(event) =>
                  setPreset(event.target.value as ConnectionPreset)
                }
              >
                {CONNECTION_PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={
                preset === "request-response" ? "Request label" : "Arrow label"
              }
            >
              <Input
                maxLength={120}
                placeholder={preset === "async" ? "OrderPlaced" : "GET /orders"}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </Field>
          </div>
          <p className="text-xs ws-muted">
            {CONNECTION_PRESETS.find((item) => item.id === preset)?.description}
          </p>
          {error && (
            <p role="alert">
              Couldn’t connect these nodes. Check for an existing arrow or
              choose another destination.
            </p>
          )}
          <div className="flex justify-end gap-2 border-t ws-border pt-3">
            <button className="btn" type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn--primary"
              type="submit"
              disabled={!selected}
            >
              {existing ? "Connect nodes" : "Add and connect"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
