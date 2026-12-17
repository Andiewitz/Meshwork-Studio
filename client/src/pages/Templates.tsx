import { useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "wouter";
import { PRELOADED_TEMPLATES } from "@/features/workspace/utils/preloaded-templates";
import { PENDING_TEMPLATE_KEY } from "@/features/projects/templates/template-recovery";
import { Squares2X2Icon } from "@heroicons/react/24/outline";

export default function Templates() {
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState("");
  const templates = useMemo(
    () =>
      PRELOADED_TEMPLATES.filter((template) =>
        `${template.title} ${template.description}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    [query],
  );

  const useTemplate = (template: (typeof PRELOADED_TEMPLATES)[number]) => {
    localStorage.setItem(PENDING_TEMPLATE_KEY, JSON.stringify(template));
    setLocation("/home");
  };

  return (
    <main className="min-h-screen px-6 py-12">
      <Helmet>
        <title>Diagram templates</title>
      </Helmet>
      <div className="mx-auto max-w-6xl">
        <Link href="/home" className="text-sm dashboard-secondary">
          Back to projects
        </Link>
        <div className="mt-8 flex items-center gap-3">
          <Squares2X2Icon className="h-7 w-7" aria-hidden="true" />
          <div>
            <h1 className="dashboard-ink text-3xl font-semibold">
              Diagram templates
            </h1>
            <p className="dashboard-secondary mt-1">
              Start with an editable architecture example.
            </p>
          </div>
        </div>
        <label className="mt-8 block max-w-md">
          <span className="sr-only">Search templates</span>
          <input
            className="w-full rounded-lg border px-3 py-2"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates"
          />
        </label>
        {templates.length ? (
          <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <article
                key={template.id}
                className="paper dashboard-border rounded-xl border p-5"
              >
                <h2 className="dashboard-ink text-lg font-semibold capitalize">
                  {template.title}
                </h2>
                <p className="dashboard-secondary mt-2 min-h-16 text-sm leading-6">
                  {template.description}
                </p>
                <p className="mt-3 text-xs dashboard-secondary">
                  {template.nodes.length} components · {template.edges.length}{" "}
                  connections
                </p>
                <button
                  type="button"
                  className="btn mt-4 px-4"
                  onClick={() => useTemplate(template)}
                >
                  Use template
                </button>
              </article>
            ))}
          </section>
        ) : (
          <p className="mt-8 dashboard-secondary">
            No templates match “{query}”.
          </p>
        )}
      </div>
    </main>
  );
}
