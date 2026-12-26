import { useState } from "react";
import { z } from "zod";
import {
  artifactHistory,
  artifactId,
  type ArtifactDocument,
  type ArtifactHistory,
} from "@shared/artifacts";
import { secureFetch } from "@/lib/secure-fetch";
import { ChatMarkdown } from "@/components/ui/streaming-text";

const item = z.object({
  id: artifactId,
  title: z.string(),
  drafts: z.number(),
});
const blank = (): ArtifactDocument => ({
  title: "Design notes",
  kind: "markdown",
  source: "",
  references: [],
});
function download(doc: ArtifactDocument) {
  const url = URL.createObjectURL(
    new Blob([doc.source], { type: "text/plain" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download =
    doc.title.replace(/[^a-zA-Z0-9_-]+/g, "-") +
    (doc.kind === "diagram"
      ? ".json"
      : doc.kind === "markdown"
        ? ".md"
        : ".txt");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function comparison(doc: ArtifactDocument, other?: ArtifactDocument) {
  if (!other) return "Save a version to compare changes.";
  const lines = (d: ArtifactDocument) => {
    if (d.kind === "diagram") {
      try {
        const drawing = z
          .object({
            components: z.array(z.object({ id: z.string() }).passthrough()),
            connections: z.array(z.object({ id: z.string() }).passthrough()),
          })
          .parse(JSON.parse(d.source));
        return [
          ...drawing.components.map(
            (c) => "Node " + c.id + " " + JSON.stringify(c),
          ),
          ...drawing.connections.map(
            (c) => "Edge " + c.id + " " + JSON.stringify(c),
          ),
        ];
      } catch {
        /* Show the text of an unfinished edit. */
      }
    }
    return d.source.split("\n");
  };
  const a = [other.title, ...lines(other)],
    b = [doc.title, ...lines(doc)];
  return (
    Array.from({ length: Math.max(a.length, b.length) }, (_, i) =>
      a[i] === b[i]
        ? ""
        : [
            a[i] !== undefined ? "− " + a[i] : "",
            b[i] !== undefined ? "+ " + b[i] : "",
          ]
            .filter(Boolean)
            .join("\n"),
    )
      .filter(Boolean)
      .join("\n") || "No changes"
  );
}

export function useArtifactEditor(
  workspaceId: string,
  readOnly: boolean,
  diagram: (
    doc: ArtifactDocument,
    rebase?: (revision: number) => void,
  ) => React.ReactNode,
  pin: (id: string, revision: string, title: string) => void,
  promote?: (id: string, revision: string) => Promise<void>,
) {
  const path =
    "/api/v1/workspaces/" + encodeURIComponent(workspaceId) + "/artifacts";
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const [items, setItems] = useState<z.infer<typeof item>[]>([]);
  const [nextPage, setPage] = useState<string>();
  const [history, setHistory] = useState<ArtifactHistory>();
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [key, setKey] = useState<string>(() => crypto.randomUUID());
  const [draft, setDraft] = useState(blank);
  const [selected, select] = useState(""),
    [base, setBase] = useState("");
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState(""),
    [tab, setTab] = useState("Source");
  const versions = history?.versions ?? [],
    head = versions.at(-1);
  const picked = [...versions, ...(history?.drafts ?? [])].find(
    (v) => v.id === selected,
  );
  const doc = picked?.document ?? draft;
  const dirty = head
    ? JSON.stringify(head.document) !== JSON.stringify(draft)
    : !!draft.source;
  const saved = picked
    ? versions.find((v) => v.id === picked.id)
    : dirty
      ? undefined
      : head;
  const canReplace = () =>
    !dirty || window.confirm("Discard the unsaved draft?");
  async function task(fn: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not complete request.");
    } finally {
      setBusy(false);
    }
  }
  async function api(suffix = "", body?: object) {
    const res = await secureFetch(
      path + suffix,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : { method: "GET" },
    );
    if (!res.ok)
      throw Error(
        res.status === 409
          ? "This artifact changed. Save a copy or reopen it."
          : res.status === 400
            ? "Check the source and version limits."
            : "Storage unavailable. You can still edit, copy and download.",
      );
    return (await res.json()) as unknown;
  }
  function edit(changes: Partial<ArtifactDocument>) {
    setDraft({ ...draft, ...changes });
    setKey(crypto.randomUUID());
    setNotice("");
  }
  function reset(next: ArtifactDocument, data?: ArtifactHistory) {
    setHistory(data);
    setId(data?.id ?? crypto.randomUUID());
    setDraft(next);
    setKey(crypto.randomUUID());
    setNotice("");
    select("");
    setPending(undefined);
    setBase(data?.versions.at(-2)?.id ?? data?.versions.at(-1)?.id ?? "");
    setTab(next.source ? "Preview" : "Source");
  }
  function show(next?: ArtifactDocument) {
    if (busy || (next && !canReplace())) return;
    if (next) reset(next);
    setOpen(true);
    list();
  }
  function list(after?: string) {
    void task(async () => {
      const page = z
        .object({ items: z.array(item), next: artifactId.optional() })
        .parse(await api(after ? "?after=" + after : ""));
      setItems((prev) => (after ? [...prev, ...page.items] : page.items));
      setPage(page.next);
    });
  }
  function save() {
    void task(async () => {
      const result = z.object({ history: artifactHistory }).parse(
        await api("", {
          id,
          expectedHead: head?.id ?? null,
          requestKey: key,
          document: draft,
          acceptDraft: pending,
        }),
      );
      reset(result.history.versions.at(-1)!.document, result.history);
      setItems((list) => [
        { id, title: draft.title, drafts: 0 },
        ...list.filter((i) => i.id !== id),
      ]);
      setNotice("Version saved. The board is unchanged.");
    });
  }
  const panel = open && (
    <aside
      aria-label="Artifact editor"
      className="overflow-auto min-w-0 p-4 pt-10 border-l border-current/15 w-full md:w-[52%] md:min-w-[38%] md:max-w-[66%] md:resize-x text-sm"
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <button className="btn" onClick={() => setOpen(false)}>
            Back to research
          </button>
          <strong>
            {dirty || !head ? "Unsaved" : "Saved · v" + versions.length}
          </strong>
          <button
            className="btn"
            onClick={() => {
              if (canReplace()) reset(blank());
            }}
          >
            New
          </button>
        </div>
        <select
          aria-label="Open saved artifact"
          className="sketch-select w-full"
          value=""
          onChange={(e) => {
            const value = e.target.value;
            if (!value || !canReplace()) return;
            void task(async () => {
              const data = artifactHistory.parse(await api("/" + value));
              reset(data.versions.at(-1)!.document, data);
            });
          }}
        >
          <option value="">Open saved artifact…</option>
          {items.map(({ id: v, title, drafts }) => (
            <option key={v} value={v}>
              {title} {drafts ? " · " + drafts + " pending" : ""}
            </option>
          ))}
        </select>
        {nextPage && (
          <button className="btn" onClick={() => list(nextPage)}>
            Load more
          </button>
        )}
        <input
          aria-label="Artifact title"
          className="sketch-select w-full"
          maxLength={200}
          value={doc.title}
          readOnly={!!picked}
          onChange={(e) => edit({ title: e.target.value })}
        />
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Artifact type"
            className="sketch-select"
            value={doc.kind}
            disabled={!!picked}
            onChange={(e) =>
              edit({ kind: e.target.value as ArtifactDocument["kind"] })
            }
          >
            <option value="markdown">Markdown</option>
            <option value="diagram">Diagram</option>
            <option value="code">Code</option>
          </select>
          {doc.kind === "code" && (
            <input
              className="sketch-select"
              aria-label="Language"
              placeholder="Language"
              value={doc.language ?? ""}
              readOnly={!!picked}
              onChange={(e) => edit({ language: e.target.value || undefined })}
            />
          )}
          <select
            aria-label="Artifact version"
            className="sketch-select"
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              setTab("Preview");
            }}
          >
            <option value="">Working copy</option>
            {versions.map((v, i) => (
              <option key={v.id} value={v.id}>
                v{i + 1} · {new Date(v.createdAt).toLocaleDateString()}
              </option>
            ))}
            {history?.drafts.map((v, i) => (
              <option key={v.id} value={v.id}>
                Connector draft {i + 1}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2 flex-wrap">
          {["Preview", "Source", "Compare"].map((t) => (
            <button
              key={t}
              className="btn"
              aria-pressed={t === tab}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "Source" ? (
          <textarea
            className="sketch-select w-full font-mono text-xs min-h-64"
            aria-label="Artifact source"
            spellCheck={false}
            maxLength={100000}
            rows={16}
            value={doc.source}
            readOnly={!!picked}
            onChange={(e) => edit({ source: e.target.value })}
          />
        ) : tab === "Compare" ? (
          <>
            <select
              className="sketch-select"
              aria-label="Compare against"
              value={base}
              onChange={(e) => setBase(e.target.value)}
            >
              {versions.map((v, i) => (
                <option key={v.id} value={v.id}>
                  Against v{i + 1}
                </option>
              ))}
            </select>
            <pre className="whitespace-pre-wrap break-all text-xs">
              {comparison(doc, versions.find((v) => v.id === base)?.document)}
            </pre>
          </>
        ) : doc.kind === "diagram" ? (
          diagram(
            doc,
            picked ? undefined : (revision) => edit({ baseRevision: revision }),
          )
        ) : doc.kind === "markdown" ? (
          <ChatMarkdown content={doc.source} />
        ) : (
          <pre className="whitespace-pre-wrap break-all text-xs">
            {doc.source}
          </pre>
        )}
        <div className="flex gap-2 flex-wrap">
          {saved && (
            <button
              className="btn"
              onClick={() => {
                pin(id, saved.id, doc.title);
                setOpen(false);
              }}
            >
              Attach v{versions.indexOf(saved) + 1} to research
            </button>
          )}
          {saved && saved === head && promote && (
            <button
              className="btn"
              onClick={() => {
                if (
                  window.confirm(
                    "Publish this version as a project decision? Anyone with evidence access can search the text, including authorized connectors. This replaces the previously promoted version.",
                  )
                )
                  void task(async () => {
                    await promote(id, saved.id);
                    setNotice("Decision published for project search.");
                  });
              }}
            >
              Publish decision
            </button>
          )}
          {picked ? (
            <button
              className="btn"
              onClick={() => {
                if (canReplace()) {
                  setDraft(picked.document);
                  setKey(crypto.randomUUID());
                  setNotice("");
                  select("");
                  setPending(
                    history?.drafts.includes(picked) ? picked.id : undefined,
                  );
                  setBase(head?.id ?? "");
                }
              }}
            >
              Restore as draft
            </button>
          ) : (
            <button
              className="btn btn--primary"
              disabled={
                readOnly || !dirty || !doc.title.trim() || !doc.source.trim()
              }
              onClick={save}
            >
              Save version
            </button>
          )}
          <button className="btn" onClick={() => reset(doc)}>
            Make a copy
          </button>
          <button
            className="btn"
            onClick={() =>
              void task(async () => {
                await navigator.clipboard.writeText(doc.source);
                setNotice("Copied");
              })
            }
          >
            Copy
          </button>
          <button className="btn" onClick={() => download(doc)}>
            Download source
          </button>
        </div>
        <p role="status">{busy ? "Working…" : notice}</p>
        <p className="opacity-75 text-xs">
          Saved versions are shared with this project. Remove secrets before
          saving. Code is shown as text.
        </p>
      </fieldset>
    </aside>
  );
  function canRevise(
    artifact: string,
    version: string,
    kind: ArtifactDocument["kind"],
  ) {
    return (
      !readOnly &&
      artifact === id &&
      head?.id === version &&
      head.document.kind === kind
    );
  }
  function revise(next: ArtifactDocument) {
    if (!head || busy || !canReplace()) return;
    reset({ ...next, title: head.document.title }, history);
    setBase(head.id);
    setTab("Compare");
    setOpen(true);
  }
  return { open, show, panel, canRevise, revise };
}
