import { ArtifactPreview } from "./ArtifactPreview";
import type { Graph } from "../../../../../diagram/operations";
import { useArtifactEditor } from "./Artifacts";
import { useState, useRef, useEffect } from "react";
import { z } from "zod";
import { BookOpen, FolderOpen, ArrowLeft } from "lucide-react";
import { secureFetch } from "@/lib/secure-fetch";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ChatMarkdown } from "@/components/ui/streaming-text";
import { inputs } from "../../../../../diagram/operations";
import { agentSelection } from "@shared/ai-catalog";

const source = z.object({
  id: z.string(),
  path: z.string(),
  revision: z.string(),
  generation: z.boolean(),
  embedding: z.boolean(),
});
const hit = z.object({
  id: z.string(),
  path: z.string(),
  source: z.string(),
  revision: z.string(),
  first: z.number(),
  last: z.number(),
  excerpt: z.string().optional(),
});
const result = z.object({
  answer: z.string(),
  revision: z.number(),
  sources: z.array(hit),
  possibleConflict: z.boolean().optional(),
  mode: z.string().optional(),
  claims: z.array(
    z.object({
      assertion: z.string(),
      certainty: z.string(),
      citations: z.array(z.object({ id: z.string() })),
    }),
  ),
  components: inputs.update_diagram.shape.components.optional(),
  connections: inputs.update_diagram.shape.connections.optional(),
  assumptions: z.array(z.string()).optional(),
  risks: z.array(z.string()).optional(),
});
export type ResearchResult = z.infer<typeof result>;
export function ProjectResearch({
  workspaceId,
  revisionRef,
  prompt,
  model,
  disabled,
  readOnly = false,
  review,
  graph,
  rootCanvas,
  researchEnabled = true,
}: {
  workspaceId: string;
  revisionRef?: { readonly current: number };
  prompt: string;
  model: string;
  disabled: boolean;
  readOnly?: boolean;
  graph: Graph;
  rootCanvas?: () => Pick<Graph, "nodes" | "edges"> & { title: string };
  researchEnabled?: boolean;
  review: (draft: ResearchResult) => void;
}) {
  const filesHeading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false),
    [owner, setOwner] = useState(false);
  const [items, setItems] = useState<z.infer<typeof source>[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [question, setQuestion] = useState(""),
    [intent, setIntent] = useState("explain");
  const [reply, setReply] = useState<ResearchResult>();
  const [hits, setHits] = useState<z.infer<typeof hit>[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [hybrid, setHybrid] = useState(false);
  const [attached, attach] = useState<{
    id: string;
    revision: string;
    title: string;
  }>();
  function closeAll(): void {
    controller.current?.abort();
    editor.close();
    setOpen(false);
  }
  const editor = useArtifactEditor(
    workspaceId,
    rootCanvas ?? (() => ({ title: "Untitled project", ...graph })),
    readOnly,
    (doc, rebase) => (
      <ArtifactPreview
        doc={doc}
        graph={graph}
        rebase={rebase}
        disabled={disabled || busy || readOnly}
        review={(drawing) => {
          review({
            answer: doc.title,
            claims: [],
            sources: [],
            revision: graph.revision,
            ...drawing,
          });
          closeAll();
        }}
      />
    ),
    researchEnabled
      ? (id, revision, title) => {
          attach({ id, revision, title });
          setSelected((list) => list.slice(0, 7));
          setHits([]);
          setReply(undefined);
          if (!open) {
            setOpen(true);
            setQuestion(prompt);
            void task(refresh);
          }
        }
      : undefined,
    owner && researchEnabled
      ? async (id, revision) => {
          await post(
            "sources/promote",
            {
              expectedRevision:
                items.find((i) => i.id === "decision-" + id)?.revision ?? null,
            },
            [{ id, revision, kind: "artifact" }],
          );
          await refresh();
        }
      : undefined,
  );
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const pins = items
    .filter((item) => selected.includes(item.id))
    .map(({ id, revision }) => ({ id, revision, kind: "evidence" }));
  if (attached)
    pins.push({
      id: attached.id,
      revision: attached.revision,
      kind: "artifact",
    });
  const post = async (path: string, body: object = {}, sources = pins) => {
    const response = await secureFetch(
      "/api/v1/jenkos/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/" +
        path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.current?.signal,
        body: JSON.stringify(
          path === "runs/resolve"
            ? { baseRevision: revisionRef?.current ?? 0, intent, sources }
            : {
                run: {
                  baseRevision: revisionRef?.current ?? 0,
                  intent,
                  sources,
                },
                ...body,
              },
        ),
      },
    );
    const json: unknown = await response.json();
    if (!response.ok)
      throw Error(z.object({ message: z.string() }).parse(json).message);
    return json;
  };
  const task = async (fn: () => Promise<void>) => {
    if (controller.current) return;
    controller.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (!controller.current?.signal.aborted)
        setError(e instanceof Error ? e.message : "Try again.");
    } finally {
      controller.current = null;
      setBusy(false);
    }
  };
  async function refresh() {
    setReply(undefined);
    setSelected([]);
    setHits([]);
    const list = z
      .object({ owner: z.boolean(), sources: z.array(source) })
      .parse(await post("sources/list", {}, []));
    setOwner(list.owner);
    setItems(list.sources);
  }
  async function search(id?: string) {
    const pack = z
      .object({ hits: z.array(hit), mode: z.string() })
      .parse(
        await post(
          id ? "evidence/read" : "evidence/search",
          id ? { id } : { query: question, hybrid },
        ),
      );
    setHits(pack.hits);
    if (!pack.hits.length) setError("No matching passages in these revisions.");
    else if (pack.mode === "lexical-fallback")
      setError("Semantic search unavailable. Showing text matches.");
  }
  async function ask() {
    const choice = agentSelection(model);
    if (choice.provider && choice.provider !== "gemini")
      throw Error("Choose Gemini for project research.");
    setReply(undefined);
    setHits([]);
    const data = z
      .object({ result })
      .parse(await post("runs", { question, funding: choice.funding, hybrid }));
    setReply(data.result);
  }
  const replyDocument:
    import("@shared/artifacts").ArtifactDocument | undefined = reply
    ? {
        title: reply.components ? "Diagram proposal" : "Design notes",
        kind: reply.components ? "diagram" : "markdown",
        source: reply.components
          ? JSON.stringify(
              {
                components: reply.components,
                connections: reply.connections ?? [],
                details: {
                  title: "Diagram proposal",
                  summary: reply.answer,
                  assumptions: reply.assumptions ?? [],
                  risks: reply.risks ?? [],
                },
              },
              null,
              2,
            )
          : reply.answer,
        baseRevision: reply.revision,
        references: reply.sources.map(({ id, revision }) => ({
          id,
          revision,
        })),
      }
    : undefined;
  return (
    <>
      <button
        type="button"
        title="Artifacts"
        aria-label="Artifacts"
        onClick={() => editor.show()}
      >
        <FolderOpen size={15} />
        Artifacts
      </button>
      {researchEnabled && (
        <button
          type="button"
          title="Project sources"
          aria-label="Project sources"
          disabled={disabled}
          onClick={() => {
            setQuestion(prompt);
            setOpen(true);
            void task(refresh);
          }}
        >
          <BookOpen size={15} />
        </button>
      )}
      <Dialog
        open={open || editor.open}
        onOpenChange={(value) => {
          if (!value) closeAll();
        }}
      >
        <DialogContent
          onOpenAutoFocus={(event) => {
            if (editor.open) {
              event.preventDefault();
              filesHeading.current?.focus();
            }
          }}
          className={
            editor.open
              ? "artifact-dialog select-text"
              : "flex max-w-2xl max-h-[90dvh] overflow-hidden gap-0 p-0 select-text"
          }
        >
          {editor.open ? (
            <>
              <header className="files-heading">
                {open && (
                  <button
                    type="button"
                    className="file-action"
                    aria-label="Back to research"
                    title="Back to research"
                    onClick={editor.close}
                  >
                    <ArrowLeft size={18} />
                  </button>
                )}
                <FolderOpen size={21} />
                <DialogTitle ref={filesHeading} tabIndex={-1}>
                  Artifacts
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Browse the current project canvas, plans, important documents
                  and instructions.
                </DialogDescription>
              </header>
              {editor.panel}
            </>
          ) : (
            <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-3">
              <button className="btn" onClick={() => editor.show()}>
                Artifacts
              </button>
              <DialogTitle>Project research</DialogTitle>
              <DialogDescription>
                Choose up to eight revisions. Search stays in Meshwork unless
                you enable semantic search. Asking Cleo sends the question,
                diagram overview, attached artifact and approved excerpts to
                Gemini.
              </DialogDescription>
              <fieldset disabled={busy} className="space-y-2 text-sm">
                {attached && (
                  <p className="break-all">
                    Attached · {attached.title} ·{" "}
                    {attached.revision.slice(0, 12)}{" "}
                    <button
                      className="btn"
                      onClick={() => {
                        attach(undefined);
                        setReply(undefined);
                        setHits([]);
                      }}
                    >
                      Detach
                    </button>
                  </p>
                )}
                {items.map((item) => (
                  <div key={item.id} className="flex gap-2 items-center">
                    <label className="flex-1 break-all">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        disabled={
                          pins.length >= 8 && !selected.includes(item.id)
                        }
                        onChange={(e) => {
                          setSelected(
                            e.target.checked
                              ? [...selected, item.id]
                              : selected.filter((i) => i !== item.id),
                          );
                          setReply(undefined);
                          setHits([]);
                        }}
                      />{" "}
                      {item.path} · {item.revision}{" "}
                      {item.generation ? "" : "· Search only"}
                    </label>
                    {owner && (
                      <button
                        className="btn"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Remove all indexed excerpts for " +
                                item.path +
                                "?",
                            )
                          )
                            void task(async () => {
                              await post(
                                "sources/revoke",
                                { id: item.id, revision: item.revision },
                                [],
                              );
                              await refresh();
                            });
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
                {owner && (
                  <details>
                    <summary className="cursor-pointer">
                      Publish reviewed text
                    </summary>
                    <form
                      className="grid gap-2 pt-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const data = new FormData(form);
                        const previous = items.find(
                          (i) => i.path === data.get("path"),
                        );
                        void task(async () => {
                          await post(
                            "sources/publish",
                            {
                              source: {
                                id: previous?.id ?? crypto.randomUUID(),
                                revision: data.get("revision"),
                                expectedRevision: previous?.revision ?? null,
                                path: data.get("path"),
                                origin: data.get("origin"),
                                text: data.get("text"),
                                generation: data.has("generation"),
                                embedding: data.has("embedding"),
                              },
                            },
                            [],
                          );
                          form.reset();
                          await refresh();
                        });
                      }}
                    >
                      <p>
                        Visible to everyone with project access. Remove
                        credentials and personal information first. Reusing a
                        path replaces its searchable revision.
                      </p>
                      <select name="origin" className="sketch-select">
                        <option value="decision">Decision</option>
                        <option value="handler">Handler</option>
                        <option value="reference">Reference</option>
                        <option value="manifest">Manifest</option>
                      </select>
                      <input
                        className="sketch-select"
                        required
                        name="path"
                        placeholder="Path, e.g. docs/storage.md"
                      />
                      <input
                        className="sketch-select"
                        required
                        name="revision"
                        placeholder="Revision or commit ID"
                      />
                      <textarea
                        className="sketch-select"
                        name="text"
                        required
                        maxLength={64000}
                        rows={5}
                        placeholder="Reviewed excerpt"
                      />
                      <label>
                        <input type="checkbox" name="generation" /> Allow
                        excerpts to be sent to Gemini
                      </label>
                      <label>
                        <input type="checkbox" name="embedding" /> Allow
                        excerpts to be sent to the configured embedding service
                      </label>
                      <button className="btn">Publish source</button>
                    </form>
                  </details>
                )}
                <textarea
                  className="sketch-select w-full"
                  placeholder="Ask about a flow or decision…"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  maxLength={4000}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={hybrid}
                    onChange={(e) => setHybrid(e.target.checked)}
                  />{" "}
                  Send query for semantic search
                </label>
                <div className="flex flex-wrap gap-2">
                  <select
                    className="sketch-select"
                    value={intent}
                    onChange={(e) => setIntent(e.target.value)}
                  >
                    <option value="explain">Explain</option>
                    <option value="review">Review</option>
                    {!readOnly && (
                      <option value="propose">Propose additions</option>
                    )}
                  </select>
                  <button
                    className="btn"
                    disabled={!question.trim() || !pins.length}
                    onClick={() => void task(() => search())}
                  >
                    Search
                  </button>
                  <button
                    className="btn btn--primary"
                    disabled={!question.trim() || disabled}
                    onClick={() => void task(ask)}
                  >
                    Ask Cleo
                  </button>
                </div>
              </fieldset>
              {busy && (
                <button
                  className="btn"
                  onClick={() => controller.current?.abort()}
                >
                  Cancel request
                </button>
              )}
              {error && <p role="alert">{error}</p>}
              {reply && replyDocument && (
                <section className="text-sm space-y-2">
                  <ChatMarkdown content={reply.answer} />
                  <div className="paper flex flex-wrap items-center justify-between p-3 gap-2">
                    <strong>
                      {reply.components ? "Diagram proposal" : "Design notes"} ·
                      Draft
                    </strong>
                    <button
                      className="btn"
                      onClick={() => editor.show(replyDocument)}
                    >
                      Open artifact
                    </button>
                    {attached &&
                      editor.canRevise(
                        attached.id,
                        attached.revision,
                        replyDocument.kind,
                      ) && (
                        <button
                          className="btn"
                          onClick={() => editor.revise(replyDocument)}
                        >
                          Revise attached version
                        </button>
                      )}
                  </div>
                  {reply.possibleConflict && (
                    <p>
                      Sources mention different storage systems. Check the
                      revisions.
                    </p>
                  )}
                  {reply.mode === "lexical-fallback" && (
                    <p>Semantic search unavailable. Using text matches.</p>
                  )}
                  {reply.claims.map((c, i) => (
                    <p key={i}>
                      <strong>{c.certainty}</strong> · {c.assertion}{" "}
                      {c.citations.map(({ id }) => {
                        const ref = reply.sources.find((h) => h.id === id);
                        return (
                          ref && (
                            <button
                              key={id}
                              className="underline"
                              onClick={() => void task(() => search(id))}
                            >
                              {ref.path} L{ref.first}–{ref.last}
                            </button>
                          )
                        );
                      })}
                    </p>
                  ))}
                  {reply.assumptions?.map((t) => (
                    <p key={t}>Assumption · {t}</p>
                  ))}
                  {reply.risks?.map((t) => (
                    <p key={t}>Risk · {t}</p>
                  ))}
                  {reply.components && (
                    <button
                      className="btn btn--primary"
                      disabled={busy || disabled || readOnly}
                      onClick={() =>
                        void task(async () => {
                          await post("runs/resolve");
                          review(reply);
                          setOpen(false);
                        })
                      }
                    >
                      Review canvas changes
                    </button>
                  )}
                </section>
              )}
              {hits.map((h) => (
                <section key={h.id}>
                  <strong>
                    {h.path} · {h.revision} · L{h.first}–{h.last}
                  </strong>
                  <pre className="whitespace-pre-wrap break-all text-xs">
                    {h.excerpt}
                  </pre>
                </section>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
