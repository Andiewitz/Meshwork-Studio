import { useMemo, useState } from "react";
import { z } from "zod";
import {
  artifactHistory,
  folderFor,
  type ArtifactFolder,
  artifactId,
  type ArtifactDocument,
  type ArtifactHistory,
} from "@shared/artifacts";
import { secureFetch } from "@/lib/secure-fetch";
import {
  Copy,
  Download,
  Ellipsis,
  Eye,
  Paperclip,
  Pencil,
  PanelLeft,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  FileIcon,
  readLocalFile,
  FileTree,
  TextReader,
  DocumentReader,
  filename,
  fileItem as item,
  folders,
  folderIds,
} from "./ArtifactFiles";
import { canvasFile } from "../utils/export-canvas";
import type { CanvasSnapshot } from "../utils/nested-canvas";
const blank = (): ArtifactDocument => ({
  title: "Design notes",
  kind: "markdown",
  source: "",
  references: [],
});
function download(name: string, source: string) {
  const url = URL.createObjectURL(
    new Blob([source], {
      type: name.endsWith(".json") ? "application/json" : "text/plain",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^a-zA-Z0-9._ -]+/g, "-");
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
            details: z.unknown().optional(),
            components: z.array(z.object({ id: z.string() }).passthrough()),
            connections: z.array(z.object({ id: z.string() }).passthrough()),
          })
          .parse(JSON.parse(d.source));
        return [
          ...(drawing.details
            ? JSON.stringify(drawing.details, null, 2).split("\n")
            : []),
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
  const a = [
      folders[folderFor(other)] + "/" + filename(other),
      ...lines(other),
    ],
    b = [folders[folderFor(doc)] + "/" + filename(doc), ...lines(doc)];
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
  rootCanvas: () => CanvasSnapshot & { title: string },
  readOnly: boolean,
  diagram: (
    doc: ArtifactDocument,
    rebase?: (revision: number) => void,
  ) => React.ReactNode,
  pin: undefined | ((id: string, revision: string, title: string) => void),
  promote?: (id: string, revision: string) => Promise<void>,
) {
  const path =
    "/api/v1/workspaces/" + encodeURIComponent(workspaceId) + "/artifacts";
  const [root, setRoot] = useState(true),
    [started, setStarted] = useState(false),
    [mobileTree, setMobileTree] = useState(true);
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
          ? "File changed. Save a copy or reopen it."
          : res.status === 400
            ? "Check the source and version limits."
            : "Project storage unavailable. Local files can still be downloaded.",
      );
    return (await res.json()) as unknown;
  }
  function edit(changes: Partial<ArtifactDocument>) {
    if (busy) return;
    setDraft((current) => ({ ...current, ...changes }));
    setKey(crypto.randomUUID());
    setNotice("");
  }
  function reset(next: ArtifactDocument, data?: ArtifactHistory) {
    setStarted(true);
    setRoot(false);
    setMobileTree(false);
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
    else setMobileTree(root);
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
        { ...working, drafts: 0 },
        ...list.filter((i) => i.id !== id),
      ]);
      setNotice("File saved.");
    });
  }
  const working = {
    id,
    title: draft.title,
    kind: draft.kind,
    folder: draft.folder,
    language: draft.language,
    drafts: history?.drafts.length ?? 0,
  };
  const files = started
    ? items.some((file) => file.id === id)
      ? items.map((file) => (file.id === id ? working : file))
      : [working, ...items]
    : items;
  function openFile(target: string) {
    setMobileTree(false);
    setNotice("");
    if (target === "root") {
      setRoot(true);
      return;
    }
    if (target === id && (dirty || !head)) {
      setRoot(false);
      return;
    }
    if (!canReplace()) return;
    void task(async () => {
      const data = artifactHistory.parse(await api("/" + target));
      reset(data.versions.at(-1)!.document, data);
    });
  }
  function create(folder: ArtifactFolder) {
    if (!canReplace()) return;
    reset({ ...blank(), folder, title: "" });
  }
  const rootFile = useMemo(() => {
    if (!open || !root) return;
    const { title, nodes, edges } = rootCanvas();
    return {
      title,
      source: JSON.stringify(canvasFile(nodes, edges, title), null, 2),
      nodes: nodes.length,
      edges: edges.length,
    };
  }, [open, root, rootCanvas]);
  const name = root ? "root.json" : filename(doc);
  const content = rootFile?.source ?? doc.source;
  const editing = !root && tab === "Source" && !picked && !readOnly;
  const currentFolder = folderFor(doc);
  const versionLabel = picked
    ? versions.includes(picked)
      ? `v${versions.indexOf(picked) + 1}`
      : "Pending draft"
    : dirty || !head
      ? "Unsaved"
      : `v${versions.length}`;
  const subtitle = rootFile
    ? `${rootFile.title} · ${rootFile.nodes} ${rootFile.nodes === 1 ? "node" : "nodes"} · ${rootFile.edges} ${rootFile.edges === 1 ? "connection" : "connections"}`
    : `${folders[currentFolder]} · ${versionLabel}`;
  const panel = open && (
    <div className="artifact-files" data-browse={mobileTree}>
      <FileTree
        items={files}
        readOnly={readOnly}
        active={root ? "root" : id}
        onFile={openFile}
        onNew={create}
        notice={notice}
        onImport={(file) => {
          if (busy || !canReplace()) return;
          void task(async () => {
            const next = await readLocalFile(file);
            reset(next);
            setNotice("Local draft · Save to share with this project");
          });
        }}
        busy={busy}
        more={nextPage ? () => list(nextPage) : undefined}
        dirty={dirty ? id : undefined}
      />
      <section className="file-reader" aria-label="File contents">
        <div className="file-toolbar">
          <button
            className="file-action file-browse"
            onClick={() => setMobileTree(true)}
            aria-label="Browse files"
            title="Browse files"
          >
            <PanelLeft size={18} />
          </button>
          <FileIcon kind={root ? "diagram" : doc.kind} />
          <div className="file-name">
            <strong title={name}>{name}</strong>
            <span title={subtitle}>{subtitle} </span>
          </div>
          <button
            className="file-action"
            aria-label="Copy contents"
            title="Copy contents"
            onClick={() =>
              void task(async () => {
                await navigator.clipboard.writeText(content);
                setNotice("Copied");
              })
            }
          >
            <Copy size={17} />
          </button>
          <button
            className="file-action"
            aria-label="Download file"
            title="Download file"
            onClick={() => download(name, content)}
          >
            <Download size={17} />
          </button>
          {!root && (
            <>
              {!picked && !readOnly && (
                <button
                  className="file-action"
                  aria-label={editing ? "Preview" : "Edit file"}
                  title={editing ? "Preview" : "Edit file"}
                  onClick={() => setTab(editing ? "Preview" : "Source")}
                >
                  {editing ? <Eye size={17} /> : <Pencil size={16} />}
                </button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="file-action"
                    aria-label="File options"
                    title="File options"
                  >
                    <Ellipsis size={18} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setTab("Preview")}>
                    Preview
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTab("Source")}>
                    Source
                  </DropdownMenuItem>
                  {!!versions.length && (
                    <DropdownMenuItem onSelect={() => setTab("Compare")}>
                      Compare versions
                    </DropdownMenuItem>
                  )}
                  {!readOnly && (
                    <DropdownMenuItem
                      onSelect={() => {
                        if (!busy && (!picked || canReplace()))
                          reset({
                            ...doc,
                            title: doc.title.replace(
                              /(\.[\w-]{1,12})?$/,
                              " copy$1",
                            ),
                          });
                      }}
                    >
                      Make a copy
                    </DropdownMenuItem>
                  )}
                  {saved && saved === head && promote && (
                    <DropdownMenuItem
                      onSelect={() => {
                        if (
                          window.confirm(
                            "Publish the saved file as a searchable project decision? This replaces the previous decision and shares its text with authorized connectors.",
                          )
                        )
                          void task(async () => {
                            await promote(id, saved.id);
                            setNotice("Published for project search.");
                          });
                      }}
                    >
                      Publish decision
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
        {editing && (
          <fieldset disabled={busy} className="file-fields">
            <input
              aria-label="File name"
              placeholder="File name"
              maxLength={200}
              value={draft.title}
              onChange={(e) => edit({ title: e.target.value })}
            />
            <select
              aria-label="Folder"
              value={currentFolder}
              onChange={(e) =>
                edit({ folder: e.target.value as ArtifactFolder })
              }
            >
              {folderIds.map((folder) => (
                <option key={folder} value={folder}>
                  {folders[folder]}
                </option>
              ))}
            </select>
            <select
              aria-label="File type"
              value={doc.kind}
              onChange={(e) =>
                edit({ kind: e.target.value as ArtifactDocument["kind"] })
              }
            >
              <option value="markdown">Markdown</option>
              <option value="diagram">Diagram JSON</option>
              <option value="code">Plain text / code</option>
            </select>
            {doc.kind === "code" && (
              <input
                aria-label="Language"
                placeholder="Language"
                value={doc.language ?? ""}
                onChange={(e) =>
                  edit({ language: e.target.value || undefined })
                }
              />
            )}
          </fieldset>
        )}
        <div className="file-body" key={root ? "root" : id + selected + tab}>
          {rootFile ? (
            <TextReader source={rootFile.source} json />
          ) : editing ? (
            <textarea
              readOnly={busy}
              aria-label="File contents"
              spellCheck={doc.kind === "markdown"}
              placeholder={
                currentFolder === "instructions"
                  ? "Write the project instructions here…"
                  : "Write your file here…"
              }
              maxLength={100000}
              value={doc.source}
              onChange={(e) => edit({ source: e.target.value })}
            />
          ) : tab === "Source" ? (
            <TextReader source={doc.source} json={doc.kind === "diagram"} />
          ) : tab === "Compare" ? (
            <div className="file-diff">
              <select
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
              <button className="file-action" onClick={() => setTab("Preview")}>
                Preview
              </button>
              <pre>
                {comparison(doc, versions.find((v) => v.id === base)?.document)
                  .split("\n")
                  .map((line, i) => (
                    <span key={i} data-change={line[0]}>
                      {line}
                      {"\n"}
                    </span>
                  ))}
              </pre>
            </div>
          ) : doc.kind === "diagram" ? (
            <div className="file-diagram">
              {diagram(
                doc,
                picked
                  ? undefined
                  : (revision) => edit({ baseRevision: revision }),
              )}
            </div>
          ) : (
            <DocumentReader doc={doc} />
          )}
        </div>
        <div className="file-footer">
          <span role="status">
            {busy
              ? "Loading…"
              : notice ||
                (root
                  ? "Read only · Edit on canvas"
                  : editing
                    ? "Shared with this project when saved"
                    : "")}
          </span>
          {!root && (
            <>
              {!!versions.length && (
                <select
                  aria-label="File history"
                  value={selected}
                  onChange={(e) => {
                    select(e.target.value);
                    setTab("Preview");
                    setNotice("");
                  }}
                >
                  <option value="">{dirty ? "Working copy" : "History"}</option>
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
              )}
              {saved && pin && (
                <button
                  className="file-action"
                  onClick={() => {
                    pin(id, saved.id, doc.title);
                    setOpen(false);
                  }}
                >
                  <Paperclip size={15} />
                  Attach to Cleo
                </button>
              )}
              {!readOnly &&
                (picked ? (
                  <button
                    className="file-action"
                    onClick={() => {
                      if (!canReplace()) return;
                      setDraft(picked.document);
                      setKey(crypto.randomUUID());
                      setNotice("");
                      select("");
                      setPending(
                        history?.drafts.includes(picked)
                          ? picked.id
                          : undefined,
                      );
                      setBase(head?.id ?? "");
                    }}
                  >
                    Restore as draft
                  </button>
                ) : (
                  (dirty || !head) && (
                    <button
                      className="file-action file-primary"
                      disabled={
                        busy ||
                        !doc.title.trim() ||
                        !doc.source.trim() ||
                        doc.source.length > 100000
                      }
                      onClick={save}
                    >
                      Save file
                    </button>
                  )
                ))}
            </>
          )}
        </div>
      </section>
    </div>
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
    reset(
      { ...next, title: head.document.title, folder: folderFor(head.document) },
      history,
    );
    setBase(head.id);
    setTab("Compare");
    setOpen(true);
  }
  return { open, show, close: () => setOpen(false), panel, canRevise, revise };
}
