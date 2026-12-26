import { useEffect, useState } from "react";
import { secureFetch } from "@/lib/secure-fetch";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import "./connector-settings.css";

interface Project {
  id: string;
  title: string;
  editable: boolean;
}
interface Grant {
  id: string;
  assistant: string;
  projects: Record<string, string>;
  allow_create: boolean;
  evidence?: string[];
  artifacts?: Record<string, string>;
  last_used: string | null;
  version: number;
}
interface Change {
  id: string;
  grant_id: string;
  assistant: string;
  project: string;
  status: string;
  action: string;
  created: string;
  revision: number;
}
interface Settings {
  endpoint: string;
  projects: Project[];
  grants: Grant[];
  changes: Change[];
}
interface ElementInfo {
  id: string;
  data?: { label?: string };
  source?: string;
  target?: string;
}
interface Review {
  before: { revision: number; image: string };
  after: { image: string };
  stale: boolean;
  diff: { kind: string; before?: ElementInfo; after?: ElementInfo }[];
}
async function send<T>(input: object): Promise<T> {
  const res = await secureFetch("/api/v1/connectors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw Error(
      problem?.message ||
        "Connector Service is offline. Your projects are still available.",
    );
  }
  return res.json() as Promise<T>;
}
function Permissions({
  grant,
  projects,
  act,
  busy,
}: {
  grant: Grant;
  projects: Project[];
  act: (a: object) => void;
  busy: boolean;
}) {
  const [create, setCreate] = useState(grant.allow_create);
  const [sources, setSources] = useState(grant.evidence ?? []);
  const [artifacts, setArtifacts] = useState(grant.artifacts ?? {});
  const [modes, setModes] = useState(grant.projects);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<"full" | "disconnect" | null>(null);
  const [ack, setAck] = useState(false);
  const selected = Object.fromEntries(
    projects
      .filter((p) => modes[p.id])
      .map((p) => [p.id, p.editable ? modes[p.id] : "read"]),
  );
  const full = projects.filter(
    (p) => selected[p.id] === "full" && grant.projects[p.id] !== "full",
  );
  const save = () =>
    act({
      op: "configure",
      grant: grant.id,
      projects: selected,
      evidence: sources.filter((id) => selected[id]),
      artifacts: Object.fromEntries(
        Object.entries(artifacts)
          .filter(([id, mode]) => selected[id] && mode)
          .map(([id, mode]) => [id, selected[id] === "read" ? "read" : mode]),
      ),
      create,
      version: grant.version,
      acknowledge: ack,
    });
  return (
    <section className="settings-card mcp-card">
      <div className="mcp-line">
        <div>
          <h2>{grant.assistant}</h2>
          <p>
            {grant.last_used
              ? "Last used " + new Date(grant.last_used).toLocaleString()
              : "Connected · No activity yet"}
          </p>
        </div>
        <button
          className="settings-secondary"
          onClick={() => setDialog("disconnect")}
        >
          Disconnect
        </button>
      </div>
      <label className="mcp-check">
        <input
          type="checkbox"
          checked={create}
          onChange={(e) => setCreate(e.target.checked)}
        />{" "}
        Allow creating new projects
      </label>
      <p>
        New projects are private. This assistant gets conservative editing
        access to each one.
      </p>
      <div className="mcp-line">
        <strong>Project access</strong>
        <span>{Object.keys(selected).length} selected</span>
      </div>
      {projects.length > 5 && (
        <input
          type="search"
          placeholder="Find a project"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="mcp-list">
        {projects
          .filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))
          .map((p) => (
            <div key={p.id}>
              <label className="mcp-line">
                <span>{p.title}</span>
                <select
                  aria-label={p.title}
                  value={selected[p.id] ?? ""}
                  onChange={(e) =>
                    setModes({ ...modes, [p.id]: e.target.value })
                  }
                >
                  <option value="">No access</option>
                  <option value="read">Read only</option>
                  {p.editable && (
                    <>
                      <option value="conservative">Conservative</option>
                      <option value="full">Full control</option>
                    </>
                  )}
                </select>
              </label>
              {selected[p.id] && (
                <div className="flex flex-wrap gap-3 items-center text-xs pb-3">
                  <label>
                    <input
                      type="checkbox"
                      checked={sources.includes(p.id)}
                      onChange={(e) =>
                        setSources(
                          e.target.checked
                            ? [...sources, p.id]
                            : sources.filter((id) => id !== p.id),
                        )
                      }
                    />{" "}
                    Share indexed excerpts
                  </label>
                  <select
                    aria-label={"Artifacts in " + p.title}
                    value={artifacts[p.id] ?? ""}
                    onChange={(e) =>
                      setArtifacts({ ...artifacts, [p.id]: e.target.value })
                    }
                  >
                    <option value="">No artifact access</option>
                    <option value="read">Read artifacts</option>
                    {selected[p.id] !== "read" && (
                      <option value="propose">Read and propose drafts</option>
                    )}
                  </select>
                </div>
              )}
            </div>
          ))}
        {!projects.length && (
          <p>
            No projects yet. Create one in Meshwork or enable creation above.
          </p>
        )}
      </div>
      <p>
        Conservative access allows additions, renaming and colors. Full control
        also allows rearranging the canvas and proposing removals. You approve
        every destructive edit.
      </p>
      <div className="mcp-line">
        <button
          disabled={busy}
          className="settings-primary"
          onClick={() => {
            if (full.length) {
              setAck(false);
              setDialog("full");
            } else save();
          }}
        >
          Save access
        </button>
      </div>
      <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
        <DialogContent>
          <DialogTitle>
            {dialog === "full"
              ? "Give " + grant.assistant + " full control?"
              : "Disconnect " + grant.assistant + "?"}
          </DialogTitle>
          <DialogDescription>
            {dialog === "full"
              ? "This assistant can rearrange the entire diagram and propose deleting or replacing everything on it. Destructive changes always require a separate review in Meshwork."
              : "Access ends immediately. Pending changes are canceled. Saved projects stay in Meshwork."}
          </DialogDescription>
          {dialog === "full" && (
            <>
              <strong>{full.map((p) => p.title).join(", ")}</strong>
              <label>
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />{" "}
                I understand the risks for these projects.
              </label>
            </>
          )}
          <button
            className="btn"
            disabled={busy || (dialog === "full" && !ack)}
            onClick={() => {
              if (dialog === "full") save();
              else act({ op: "disconnect", grant: grant.id });
              setDialog(null);
            }}
          >
            {dialog === "full" ? "Enable full control" : "Confirm disconnect"}
          </button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
export function ConnectorSettings() {
  const params = new URLSearchParams(window.location.search);
  const request = params.get("request");
  const [settings, setSettings] = useState<Settings>();
  const [assistant, setAssistant] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ change: Change; data: Review }>();
  const [copied, setCopied] = useState(false);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to connect");
    } finally {
      setBusy(false);
    }
  }
  async function open(change: Change) {
    const data = await send<Review>({
      op: "change",
      grant: change.grant_id,
      id: change.id,
    });
    setReview({ change, data });
  }
  async function load(initial = false) {
    if (request) {
      const result = await send<{ assistant: string }>({
        op: "consent",
        request,
      });
      setAssistant(result.assistant);
      return;
    }
    const data = await send<Settings>({ op: "settings" });
    setSettings(data);
    const match = data.changes.find((c) => c.id === params.get("review"));
    if (initial && match?.status === "pending") await open(match);
  }
  useEffect(() => {
    void run(() => load(true));
  }, [request]);
  const act = (input: object) =>
    void run(async () => {
      const result = await send<{ redirect?: string }>(input);
      if (result.redirect) {
        window.location.assign(result.redirect);
        return;
      }
      setReview(undefined);
      await load();
      setNote("Changes saved.");
    });
  const pending = review?.change.status === "pending";
  function decide(decision: string) {
    if (review)
      act({
        op: "change",
        id: review.change.id,
        grant: review.change.grant_id,
        decision,
        revision: review.data.before.revision,
      });
  }
  return (
    <div className="mcp-settings">
      <header className="settings-heading">
        <p>Personal settings</p>
        <h1>MCP / Connectors</h1>
        <span>Choose which projects your assistants can see and edit.</span>
      </header>
      {error && (
        <div role="alert">
          {error}{" "}
          <button
            className="settings-secondary"
            onClick={() => void run(() => load())}
          >
            Retry
          </button>
        </div>
      )}
      {note && <p role="status">{note}</p>}
      {busy && <p role="status">Connecting…</p>}
      {request && assistant && (
        <section className="settings-card mcp-card">
          <h2>Connect {assistant} to Meshwork?</h2>
          <p>
            Only continue if you started this request in {assistant}. No
            projects are shared yet. After connecting, return here to select
            projects or allow creation.
          </p>
          <div className="mcp-line">
            {(["deny", "allow"] as const).map((decision) => (
              <button
                key={decision}
                disabled={busy}
                className={
                  decision === "allow"
                    ? "settings-primary"
                    : "settings-secondary"
                }
                onClick={() => act({ op: "consent", request, decision })}
              >
                {decision === "allow" ? "Connect " + assistant : "Cancel"}
              </button>
            ))}
          </div>
        </section>
      )}
      {settings && (
        <>
          {!review && (
            <section className="settings-card mcp-card">
              <h2>Connect Claude or ChatGPT</h2>
              <p>
                {settings.endpoint.startsWith("http:")
                  ? "This development endpoint works on this computer. Hosted assistants need a public HTTPS endpoint."
                  : "Add this URL as a custom MCP connector in your assistant. Sign in to Meshwork, then return here to grant access."}
              </p>
              <div className="mcp-line">
                <code>{settings.endpoint}</code>
                <button
                  className="settings-secondary"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(settings.endpoint)
                      .then(() => setCopied(true))
                      .catch(() => setError("Select the URL to copy it."))
                  }
                >
                  {copied ? "Copied" : "Copy URL"}
                </button>
              </div>
            </section>
          )}
          {review && (
            <section
              className="settings-card mcp-card"
              role="region"
              aria-label="Change review"
            >
              <h2>
                {pending ? "Review changes" : "Restore previous version"} ·{" "}
                {
                  settings.projects.find((p) => p.id === review.change.project)
                    ?.title
                }
              </h2>
              <p>
                {review.change.assistant} · {review.data.diff.length} changes.
                Check the differences below before confirming.
              </p>
              <div className="mcp-compare">
                {(["before", "after"] as const).map((side) => (
                  <figure key={side}>
                    <figcaption>
                      {side === "before" ? "Before" : "After"}
                    </figcaption>
                    <img
                      src={"data:image/png;base64," + review.data[side].image}
                      alt={side + " diagram"}
                    />
                  </figure>
                ))}
              </div>
              <div className="mcp-list">
                {review.data.diff.map((item, index) => {
                  const n = item.before ?? item.after;
                  return (
                    <details key={index} data-change={item.kind}>
                      <summary>
                        {item.kind} ·{" "}
                        {n?.data?.label ||
                          (n?.source && n.source + " → " + n.target) ||
                          n?.id}
                      </summary>
                      <pre>{JSON.stringify(item, null, 2)}</pre>
                    </details>
                  );
                })}
              </div>
              {review.data.stale && (
                <p role="alert">
                  This diagram changed. Request a new proposal.
                </p>
              )}
              <div className="mcp-line">
                <button
                  className="settings-secondary"
                  onClick={() => setReview(undefined)}
                >
                  Close
                </button>
                {pending && (
                  <button
                    disabled={busy}
                    className="settings-secondary"
                    onClick={() => decide("reject")}
                  >
                    Reject
                  </button>
                )}
                <button
                  className="settings-primary"
                  disabled={busy || review.data.stale}
                  onClick={() => decide(pending ? "approve" : "restore")}
                >
                  {pending ? "Approve changes" : "Restore this version"}
                </button>
              </div>
            </section>
          )}
          {settings.grants.map((g) => (
            <Permissions
              key={g.id + ":" + g.version}
              grant={g}
              projects={settings.projects}
              act={act}
              busy={busy}
            />
          ))}
          <section className="settings-card mcp-card">
            <div className="mcp-line">
              <h2>Recent activity</h2>
              <button
                className="settings-secondary"
                disabled={busy}
                onClick={() => void run(() => load())}
              >
                Refresh
              </button>
            </div>
            <p>
              Review requests expire in 24 hours. Previous versions are
              available for 30 days.
            </p>
            {settings.changes.map((c) => (
              <div className="mcp-line" key={c.id}>
                <div>
                  {settings.projects.find((p) => p.id === c.project)?.title} ·{" "}
                  {c.assistant}
                  <p>
                    {c.action.replaceAll("_", " ")} · {c.status} ·{" "}
                    {new Date(c.created).toLocaleString()}
                  </p>
                </div>
                {["pending", "applied"].includes(c.status) && (
                  <button
                    className="settings-secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await open(c);
                        document
                          .querySelector(".settings-main")
                          ?.scrollTo(0, 0);
                        window.scrollTo(0, 0);
                      })
                    }
                  >
                    {c.status === "pending" ? "Review" : "Restore…"}
                  </button>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
