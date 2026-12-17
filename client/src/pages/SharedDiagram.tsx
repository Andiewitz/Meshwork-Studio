import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { LockKeyhole } from "lucide-react";
import type { Node, Edge } from "@xyflow/react";
import { DiagramReader } from "@/features/projects/components/DiagramReader";
import { secureFetch } from "@/lib/secure-fetch";

interface Diagram {
  nodes: Node[];
  edges: Edge[];
  expiresAt: number;
}
export default function SharedDiagram() {
  const [graph, setGraph] = useState<Diagram>();
  const [error, setError] = useState("");
  const [token, setToken] = useState(location.hash.slice(1));
  useEffect(() => {
    const change = () => {
      setGraph(undefined);
      setToken(location.hash.slice(1));
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const expired = "This link has expired or been revoked.";
    async function refresh() {
      try {
        const res = await secureFetch("/api/v1/view-diagram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
        });
        if (!res.ok) throw Error(res.status === 404 ? expired : "");
        const data = (await res.json()) as Diagram;
        if (!live) return;
        if (data.expiresAt <= Date.now()) throw Error(expired);
        setGraph(data);
        setError("");
        timer = setTimeout(() => void refresh(), 30000);
      } catch (e) {
        if (!live) return;
        setGraph(undefined);
        setError(
          e instanceof Error && e.message === expired
            ? expired
            : "Could not open this diagram. Refresh to try again.",
        );
      }
    }
    setError("");
    void refresh();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [token]);
  useEffect(() => {
    if (!graph) return;
    const timer = setTimeout(() => {
      setGraph(undefined);
      setError("This link has expired.");
    }, graph.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [graph]);
  return (
    <main className="board flex h-dvh w-full flex-col text-[var(--ink)]">
      <Helmet>
        <title>Shared diagram · Meshwork Studio</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <header className="paper m-3 flex flex-wrap items-center gap-3 rounded-2xl px-5 py-3 text-sm">
        <strong>Meshwork Studio</strong>
        <span className="flex items-center gap-1">
          <LockKeyhole size={14} />
          View only
        </span>
        {graph && (
          <span className="ml-auto text-xs">
            Expires {new Date(graph.expiresAt).toLocaleString()}
          </span>
        )}
      </header>
      <div className="min-h-0 flex-1">
        {graph?.nodes.length ? (
          <DiagramReader {...graph} />
        ) : (
          <p className="m-10 text-center" role="status">
            {error || (graph ? "This canvas is empty." : "Opening diagram…")}
          </p>
        )}
      </div>
    </main>
  );
}
