import type { Node, Edge } from "@xyflow/react";
import { createConnections } from "@/features/workspace/utils/connection-styles";
import {
  refinement,
  type RepositoryMap,
  type Refinement,
} from "@shared/repository-map";
import { secureFetch } from "@/lib/secure-fetch";

export async function refineMap(map: RepositoryMap, personal: boolean) {
  const res = await secureFetch("/api/v1/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      repositoryModules: map.modules,
      provider: "gemini",
      funding: personal ? "byok" : "app",
    }),
  });
  const data = (await res.json()) as {
    message?: string;
    choices?: {
      message?: {
        tool_calls?: { function: { name: string; arguments: string } }[];
      };
    }[];
  };
  if (!res.ok)
    throw Error(
      data.message ??
        "Gemini is unavailable. You can still use the original map.",
    );
  const call = data.choices?.[0]?.message?.tool_calls?.find(
    (t) => t.function.name === "describe_modules",
  );
  let result: Refinement | undefined;
  try {
    if (call) result = refinement.parse(JSON.parse(call.function.arguments));
  } catch {
    /* invalid suggestions never replace the map */
  }
  if (
    result?.components.length !== map.modules.length ||
    map.modules.some((_, i) => !result.components.some((c) => c.index === i))
  )
    throw Error(
      "Gemini did not describe every module. The original map is still available.",
    );
  return result;
}

export function repositoryGraph(map: RepositoryMap, review?: Refinement) {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  function add(
    id: string,
    type: string,
    label: string,
    description: string,
    col: number,
    row: number,
  ) {
    nodes.push({
      id,
      type,
      width: Math.min(360, Math.max(190, label.length * 9 + 86)),
      height: 86,
      position: { x: col * 485, y: row * 146 },
      data: { label, description, tags: [], category: "Core" },
    });
  }
  function link(source: string, target: string, label: string) {
    const { added } = createConnections(
      edges,
      { source, target, sourceHandle: "right", targetHandle: "left-target" },
      "sync",
      "default",
      "solid",
      true,
      false,
      nodes,
      () => `link-${edges.length}`,
    );
    const edge = added[0];
    edges.push({ ...edge, label, data: { ...edge.data, label } });
  }
  add(
    "repo",
    "app",
    map.repo.split("/")[1].slice(0, 30),
    "https://github.com/" + map.repo + " · Tree " + map.tree,
    0,
    0,
  );
  const deps = [...new Set(map.modules.flatMap((m) => m.dependencies))];
  const types: Record<string, string> = {
    Redis: "cache",
    RabbitMQ: "queue",
    Kafka: "queue",
    "Amazon S3": "storage",
    PostgreSQL: "database",
    MySQL: "database",
    MongoDB: "database",
    SQLite: "database",
    DynamoDB: "database",
  };
  deps.forEach((name, i) =>
    add(
      `dep-${i}`,
      types[name] || "api",
      name,
      "Library detected in a manifest. Verify runtime usage.",
      2,
      i - (deps.length - 1) / 2,
    ),
  );
  map.modules.forEach(({ path, dependencies }, i) => {
    const component = review?.components.find((c) => c.index === i);
    const folder = path.split("/").at(-2);
    const name = folder ?? (path === "package.json" ? "Root package" : path);
    const type = /^(web|client|frontend)$/i.test(name)
      ? "app"
      : path.includes("services/")
        ? "microservice"
        : "server";
    const id = `module-${i}`;
    add(
      id,
      component?.type ?? type,
      component?.name ?? name.slice(0, 30),
      [path, component?.responsibility].filter(Boolean).join(" · "),
      1,
      i - (map.modules.length - 1) / 2,
    );
    link("repo", id, "contains");
    for (const dep of dependencies)
      link(id, `dep-${deps.indexOf(dep)}`, "uses");
  });
  return { nodes, edges };
}
