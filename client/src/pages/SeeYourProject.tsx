import { useState, useMemo } from "react";
import { Link, useLocation } from "wouter";
import { Helmet } from "react-helmet-async";
import {
  GitFork as Github,
  ArrowRight,
  GitBranch,
  Sparkles,
  FileCode2,
} from "lucide-react";
import { secureFetch } from "@/lib/secure-fetch";
import {
  repositoryMapSchema,
  repositorySlug,
  repositorySource,
  type RepositoryMap,
  type Refinement,
} from "@shared/repository-map";
import {
  repositoryGraph,
  refineMap,
} from "@/features/projects/repository-graph";
import { DiagramReader } from "@/features/projects/components/DiagramReader";
import {
  useCreateWorkspace,
  useWorkspaces,
} from "@/features/projects/api/use-workspaces";
import { saveTemplateCanvas } from "@/features/projects/templates/template-recovery";
import { useAuth } from "@/hooks/use-auth";

export default function SeeYourProject() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const projects = useWorkspaces();
  const create = useCreateWorkspace();
  const [repo, setRepo] = useState(
    () =>
      repositorySlug(
        new URLSearchParams(window.location.search).get("repo") ?? "",
      ) ?? "",
  );
  const [focus, setFocus] = useState(-1);
  const [map, setMap] = useState<RepositoryMap>();
  const [review, setReview] = useState<Refinement>();
  const [personal, setPersonal] = useState(false);
  const [useReview, setUseReview] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const graph = useMemo(
    () => map && repositoryGraph(map, useReview ? review : undefined),
    [map, useReview, review],
  );
  const connected = (projects.data ?? []).flatMap((w) => {
    const source = repositorySource(w.description);
    return source ? [{ ...source, id: w.id, title: w.title }] : [];
  });
  const previous = new Set(connected.map((item) => item.repo));
  const preview = useMemo(() => {
    if (!map || !graph || focus < 0) return graph;
    const component = review?.components.find((c) => c.index === focus);
    return repositoryGraph(
      { ...map, modules: [map.modules[focus]] },
      useReview && review && component
        ? { ...review, components: [{ ...component, index: 0 }] }
        : undefined,
    );
  }, [map, graph, review, useReview, focus]);
  async function run(message: string, task: () => Promise<void>) {
    setError("");
    setStatus(message);
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not complete that step. Try again.",
      );
    } finally {
      setStatus("");
    }
  }
  function inspect(input: string, token?: string) {
    void run("Reading GitHub…", async () => {
      const slug = repositorySlug(input);
      if (!slug) throw Error("Use owner/repository or a GitHub HTTPS URL.");
      setRepo(slug);
      setMap(undefined);
      setFocus(-1);
      setReview(undefined);
      setUseReview(false);
      setPending("");
      const res = await secureFetch("/api/v1/github/map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo: slug,
          token: token === "" ? undefined : token,
        }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok)
        throw Error(body.message ?? "Could not read this repository.");
      setMap(repositoryMapSchema.parse(body));
    });
  }
  async function save() {
    if (!map || !graph || !user) return;
    const title = map.repo
      .split("/")[1]
      .replace(/[^a-z0-9_-]/gi, "-")
      .slice(0, 16);
    const description = ["GitHub", map.repo, map.tree].join(" · ");
    const projectId =
      pending ||
      (
        await create.mutateAsync({
          title,
          description,
          type: "architecture",
          icon: "git",
          groups: [],
          tags: ["GitHub"],
        })
      ).id;
    setPending(projectId);
    await saveTemplateCanvas({
      userId: user.id,
      projectId,
      template: {
        id: map.tree,
        title,
        description,
        category: "Featured",
        ...graph,
      },
    });
    navigate("/workspace/" + projectId);
  }
  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-10">
      <Helmet>
        <title>See Your Project · Meshwork Studio</title>
      </Helmet>
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest dashboard-secondary">
        <GitBranch size={16} /> GitHub import
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">
        See Your Project
      </h1>
      <p className="mt-2 max-w-xl text-sm dashboard-secondary">
        Turn a GitHub repository into an editable map of packages and
        dependencies. Start with the default branch and check the evidence
        before saving.
      </p>
      <form
        className="paper mt-6 rounded-2xl p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const field = e.currentTarget.elements.namedItem(
            "credential",
          ) as HTMLInputElement;
          inspect(repo, field.value.trim());
          field.value = "";
        }}
      >
        <label className="text-sm font-semibold" htmlFor="repo">
          GitHub repository
        </label>
        <div className="mt-2 flex flex-wrap gap-3">
          <div className="field flex min-w-0 flex-[1_1_260px] items-center gap-2 px-3">
            <Github size={19} />
            <input
              id="repo"
              required
              maxLength={200}
              disabled={!!status}
              className="h-11 w-full min-w-0 bg-transparent text-sm outline-none"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/repository or https://github.com/…"
            />
          </div>
          <button disabled={!!status} className="btn btn--primary min-h-11">
            Map repository <ArrowRight size={16} />
          </button>
        </div>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer dashboard-secondary">
            Private repository
          </summary>
          <label className="mt-3 block text-xs">
            Fine-grained GitHub token with read-only Contents access
            <input
              className="field mt-2 block h-10 w-full px-3"
              type="password"
              autoComplete="off"
              name="credential"
              placeholder="github_pat_…"
            />
          </label>
          <p className="mt-2 text-xs dashboard-secondary">
            Used for one scan and never saved. Meshwork reads the file tree and
            up to ten dependency manifests.
          </p>
        </details>
      </form>
      {status && (
        <p className="mt-4 animate-pulse text-sm" role="status">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="paper mt-4 rounded-xl p-4 text-sm">
          {error}{" "}
          {/key|provider|configured/i.test(error) && (
            <Link className="underline" href="/settings">
              Settings
            </Link>
          )}
          {pending && (
            <Link className="ml-3 underline" href={"/workspace/" + pending}>
              Open created project
            </Link>
          )}
        </p>
      )}
      {!map && !status && (
        <div className="mt-7">
          <h2 className="font-semibold">
            {previous.size
              ? "Scan again in a new project"
              : "Try a public project"}
          </h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {[...new Set([...previous, "Andiewitz/Meshwork-Studio"])].map(
              (slug) => (
                <button
                  key={slug}
                  className="btn max-w-full"
                  onClick={() => setRepo(slug)}
                >
                  <Github size={16} />
                  <span className="truncate">{slug}</span>
                </button>
              ),
            )}
          </div>
          <p className="mt-6 text-sm dashboard-secondary">
            Each scan is a snapshot. Future commits won’t change your diagram.
          </p>
        </div>
      )}
      {connected.some(
        (item) => !map || item.repo.toLowerCase() === map.repo.toLowerCase(),
      ) && (
        <section className="mt-5 space-y-2">
          <h2 className="text-sm font-semibold">Connected projects</h2>
          {connected
            .filter(
              (item) =>
                !map || item.repo.toLowerCase() === map.repo.toLowerCase(),
            )
            .map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                <Link
                  href={"/workspace/" + item.id}
                  className="font-semibold underline"
                >
                  {item.title}
                </Link>
                <span className="break-all text-xs dashboard-secondary">
                  {item.repo} · {item.tree.slice(0, 8)}
                </span>
                {map ? (
                  <strong className="text-xs">
                    {map.tree === item.tree
                      ? "Up to date"
                      : "New revision available"}
                  </strong>
                ) : (
                  <button
                    className="ml-auto underline"
                    disabled={!!status}
                    onClick={() => setRepo(item.repo)}
                  >
                    Select repository
                  </button>
                )}
              </div>
            ))}
        </section>
      )}
      {map && graph && preview && (
        <section className="mt-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <a
                className="break-all font-semibold underline"
                href={"https://github.com/" + map.repo}
                target="_blank"
                rel="noreferrer"
              >
                {map.repo}
              </a>
              <p className="mt-1 text-xs dashboard-secondary">
                {map.files} files · {map.modules.length} entries · Tree{" "}
                {map.tree.slice(0, 8)}
              </p>
            </div>
            <button
              disabled={!!status}
              className="btn btn--primary"
              onClick={() => void run("Saving your diagram…", save)}
            >
              {pending ? "Retry save" : "Create editable project"}{" "}
              <ArrowRight size={16} />
            </button>
          </div>
          {map.partial && (
            <p role="status" className="mt-3 text-sm">
              Partial map. GitHub truncated the tree, some manifests were
              unavailable, or the ten-module limit was reached.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="focus-module" className="font-semibold">
              Preview
            </label>
            <select
              id="focus-module"
              className="field h-9 max-w-full px-2"
              value={focus}
              onChange={(e) => setFocus(Number(e.target.value))}
            >
              <option value={-1}>All components</option>
              {map.modules.map((m, i) => (
                <option key={m.path} value={i}>
                  {m.path}
                </option>
              ))}
            </select>
            <span className="dashboard-secondary">
              {focus < 0
                ? `${graph.nodes.length} components · ${graph.edges.length} connections`
                : "The project will include the full map."}
            </span>
          </div>
          <div className="paper mt-3 h-[clamp(360px,53vh,600px)] overflow-hidden rounded-2xl">
            <DiagramReader
              key={map.tree + String(useReview) + String(focus)}
              {...preview}
            />
          </div>
          <div className="mt-4 grid items-start gap-5 lg:grid-cols-2">
            <section className="paper rounded-xl p-5">
              <h2 className="flex items-center gap-2 font-semibold">
                <Sparkles size={18} /> Gemini review
              </h2>
              {review ? (
                <>
                  <p className="my-3 text-sm">{review.summary}</p>
                  <button
                    className="btn"
                    disabled={!!status}
                    onClick={() => setUseReview(!useReview)}
                  >
                    {useReview ? "Show original" : "Use Gemini labels"}
                  </button>
                </>
              ) : (
                <>
                  <p className="my-3 text-sm dashboard-secondary">
                    Suggest component names and responsibilities. Only the paths
                    and detected library names listed here will go to Gemini.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <select
                      className="field h-10 px-2 text-sm"
                      aria-label="Gemini key"
                      value={personal ? "personal" : "app"}
                      onChange={(e) =>
                        setPersonal(e.target.value === "personal")
                      }
                    >
                      <option value="app">Application key</option>
                      <option value="personal">My Gemini key</option>
                    </select>
                    <button
                      className="btn"
                      disabled={!!status}
                      onClick={() =>
                        void run("Reviewing with Gemini…", async () => {
                          setReview(await refineMap(map, personal));
                          setUseReview(true);
                        })
                      }
                    >
                      Review with Gemini
                    </button>
                  </div>
                </>
              )}
            </section>
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 font-semibold">
                <FileCode2 size={18} /> Repository evidence
              </h2>
              <p className="mt-1 text-xs dashboard-secondary">
                Arrows show membership and dependencies. Verify runtime calls
                separately.
              </p>
              {map.modules.map((m, i) => (
                <div className="mt-3 break-all text-sm" key={m.path}>
                  <code>{m.path}</code>
                  <p className="text-xs dashboard-secondary">
                    {m.dependencies.join(" · ") || "No recognized libraries"}
                  </p>
                  {useReview && (
                    <p className="mt-1 break-normal text-xs">
                      {
                        review?.components.find((c) => c.index === i)
                          ?.responsibility
                      }
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
