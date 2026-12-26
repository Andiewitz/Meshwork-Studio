import { graphDiff, DiagramError } from "../../../diagram/patch";
import { traceFlow } from "../../../diagram/trace";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  check,
  Problem,
  db,
  hash,
  required,
  bridgeKey,
  studio,
  resource,
} from "./db";
import { preview } from "./preview";
import { consent } from "./oauth";
import {
  inputs,
  parseCommand,
  effects,
  draw,
  inspect,
  catalog,
  type Action,
  type Graph,
} from "../../../diagram/operations";
const app = new URL("/internal/connector", required("CONNECTOR_APP_URL"));
interface Project {
  id: string;
  title: string;
  editable: boolean;
}
interface Grant {
  id: string;
  assistant: string;
  owner_id: string;
  allow_create: boolean;
  projects: Record<string, string>;
  evidence: string[];
  artifacts: Record<string, "read" | "propose">;
  version: number;
  revoked: boolean;
}
interface Change {
  id: string;
  grant_id: string;
  grant_version: number;
  project: string;
  request_key: string;
  action: string;
  before_doc: Graph;
  after_doc: Graph;
  created: Date;
  revision: number;
  status: string;
  fingerprint: string;
}
async function call<T>(
  owner: string,
  op: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(app, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(9000),
    headers: {
      "content-type": "application/json",
      "x-connector-key": bridgeKey,
    },
    body: JSON.stringify({ owner, op, ...data }),
  });
  check(res.status !== 409, "Canvas changed. Read it again before editing.");
  check(
    res.ok,
    res.status === 403 || res.status === 404
      ? "Project unavailable"
      : "Meshwork could not complete the request. Retry with the same request key.",
  );
  return (await res.json()) as T;
}
const list = (owner: string) => call<Project[]>(owner, "list");
const read = (owner: string, project: string) =>
  call<{ graph: Graph; title: string; editable: boolean }>(owner, "read", {
    project,
  });
const link = (project: string) =>
  studio + "/workspace/" + encodeURIComponent(project);
const review = (id: string) => studio + "/settings?tab=connectors&review=" + id;
async function locked<T>(
  id: string,
  owner: string | undefined,
  run: (sql: PoolClient, g: Grant) => Promise<T>,
) {
  const sql = await db.connect();
  try {
    // Serialize grant changes with private API calls. Persist the recovery record before sending a write.
    await sql.query("select pg_advisory_lock(hashtextextended($1,0))", [id]);
    const {
      rows: [g],
    } = await sql.query<Grant>("select * from connector.grants where id=$1", [
      id,
    ]);
    check(g && (!owner || g.owner_id === owner) && (owner || !g.revoked));
    if (!owner)
      await sql.query(
        "update connector.grants set last_used=now() where id=$1",
        [id],
      );
    const result = await run(sql, g);
    // OAuth revocation can arrive independently of Studio settings changes.
    if (!owner) {
      const active = await sql.query(
        "select 1 from connector.grants where id=$1 and not revoked",
        [id],
      );
      check(active.rowCount === 1);
    }
    return result;
  } finally {
    try {
      await sql.query("select pg_advisory_unlock(hashtextextended($1,0))", [
        id,
      ]);
      sql.release();
    } catch {
      sql.release(true);
    }
  }
}
function receipt(c: Change) {
  return {
    changeId: c.id,
    projectId: c.project,
    status: c.status,
    revision: c.revision,
    url: link(c.project),
    ...(c.status === "pending"
      ? {
          reviewUrl: review(c.id),
          message: "Ask the user to review this change in Meshwork.",
        }
      : {}),
  };
}
async function apply(sql: PoolClient, g: Grant, c: Change, title?: string) {
  const { project, after_doc: next, before_doc: prior } = c;
  const {
    rows: [active],
  } = await sql.query("select revoked from connector.grants where id=$1", [
    g.id,
  ]);
  check(!active.revoked || c.action === "restore");
  check(next && prior, "Recovery period expired");
  const { revision } = await call<{ revision: number }>(g.owner_id, "save", {
    project,
    title,
    assistant: g.assistant,
    graph: {
      nodes: next.nodes,
      edges: next.edges,
      baseRevision: prior.revision,
    },
  });
  return finish(sql, g, c, revision);
}
async function finish(sql: PoolClient, g: Grant, c: Change, revision: number) {
  if (c.action === "create_diagram")
    await sql.query(
      "update connector.grants set projects=projects||$1::jsonb,version=version+1 where id=$2",
      [JSON.stringify({ [c.project]: "conservative" }), g.id],
    );
  await sql.query(
    "update connector.changes set status='applied',revision=$2 where id=$1",
    [c.id, revision],
  );
  return receipt({ ...c, status: "applied", revision });
}
async function record(
  sql: PoolClient,
  g: Grant,
  project: string,
  action: string,
  key: string,
  fingerprint: string,
  prior: Graph,
  next: Graph,
  pending: boolean,
) {
  const {
    rows: [c],
  } = await sql.query<Change>(
    `insert into connector.changes(id,grant_id,project,request_key,fingerprint,action,status,before_doc,after_doc,grant_version)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [
      randomUUID(),
      g.id,
      project,
      key,
      fingerprint,
      action,
      pending ? "pending" : "saving",
      prior,
      next,
      g.version,
    ],
  );
  return c;
}
export function summarize(graph: Graph) {
  return {
    revision: graph.revision,
    components: graph.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      label: String(n.data.label ?? ""),
      parentId: n.parentId,
      position: n.position,
      fold:
        typeof n.data.fold === "object" && n.data.fold
          ? String((n.data.fold as { label?: unknown }).label ?? "")
          : undefined,
    })),
    connections: graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: String(e.label ?? ""),
      kind:
        typeof e.data?.connectionKind === "string"
          ? e.data.connectionKind
          : undefined,
    })),
  };
}
export async function execute(grant: string, name: Action, raw: unknown) {
  const { action, args } = parseCommand(name, raw);
  return locked(grant, undefined, async (sql, g) => {
    if (action === "get_component_catalog") return { catalog };
    if (action === "list_projects")
      return {
        projects: (await list(g.owner_id))
          .filter((p) => g.projects[p.id])
          .map((p) => ({
            ...p,
            access: p.editable ? g.projects[p.id] : "read",
            url: link(p.id),
          })),
        allowCreate: g.allow_create,
      };
    if (action === "get_change_status") {
      const {
        rows: [c],
      } = await sql.query<Change>(
        "select * from connector.changes where id=$1 and grant_id=$2",
        [args.changeId, g.id],
      );
      check(c && g.projects[c.project]);
      const current = await read(g.owner_id, c.project);
      if (
        c.status === "pending" &&
        (Date.now() - c.created.getTime() > 86400000 ||
          current.graph.revision !== c.before_doc.revision)
      ) {
        c.status = "expired";
        await sql.query(
          "update connector.changes set status='expired' where id=$1",
          [c.id],
        );
      }
      return receipt(c);
    }
    const creating = action === "create_diagram";
    const requested = creating ? "" : args.projectId;
    const mode = Object.hasOwn(g.projects, requested)
      ? g.projects[requested]
      : undefined;
    check(
      creating ? g.allow_create : mode,
      "Select this project or enable creation in Settings → MCP / Connectors.",
    );
    if (
      action === "list_artifacts" ||
      action === "read_artifact" ||
      action === "compare_artifact_versions" ||
      action === "propose_artifact_revision"
    ) {
      const permission = g.artifacts?.[requested];
      check(
        permission === "read" || permission === "propose",
        "Grant artifact access in Settings.",
      );
      if (action === "propose_artifact_revision")
        check(
          permission === "propose" && mode !== "read",
          "Artifact proposal permission required.",
        );
      if (action === "read_artifact" && args.grantVersion !== undefined)
        check(args.grantVersion === g.version, "Expired artifact reference.");
      const uri = (id: string, version: string) =>
        `meshwork://artifact/v1/${requested}/${g.version}/${id}/${version}`;
      const cursor = (id: string) =>
        id + "." + hash(JSON.stringify([grant, requested, g.version, id]));
      if (action === "list_artifacts" && args.cursor) {
        const [id] = args.cursor.split(".");
        check(args.cursor === cursor(id), "Expired artifact cursor.");
        args.cursor = id;
      }
      const result = await call<{
        items?: { id: string; head: string }[];
        next?: string;
        version?: string;
        pending?: boolean;
      }>(g.owner_id, "artifact", {
        project: requested,
        assistant: g.assistant,
        artifact: { action, args },
      });
      if (action === "list_artifacts")
        return {
          items: result.items?.map((item) => ({
            ...item,
            uri: uri(item.id, item.head),
          })),
          nextCursor: result.next ? cursor(result.next) : undefined,
        };
      if (action === "read_artifact")
        return { ...result, uri: uri(args.id, args.version) };
      return { ...result, url: link(requested) };
    }
    if (
      action === "search_project_evidence" ||
      action === "read_project_evidence"
    ) {
      check(
        g.evidence?.includes(requested),
        "Grant evidence access in connector settings.",
      );
      if (action === "read_project_evidence" && args.grantVersion !== undefined)
        check(args.grantVersion === g.version, "Expired source reference.");
      const search = action === "search_project_evidence";
      const pack = await call<{ hits: { id: string }[]; truncated: boolean }>(
        g.owner_id,
        "evidence",
        {
          project: requested,
          ...(search ? { query: args.query } : { evidenceId: args.evidenceId }),
        },
      );
      const key = hash(
        JSON.stringify([
          grant,
          g.version,
          requested,
          search ? args.query : null,
          pack.hits.map((h) => h.id),
        ]),
      );
      if (search && args.cursor)
        check(args.cursor === key, "Expired search cursor.");
      const start = search && args.cursor ? 4 : 0;
      const hits = pack.hits.slice(start, start + 4).map((h) => ({
        ...h,
        uri: `meshwork://evidence/v1/${requested}/${g.version}/${h.id}`,
      }));
      return {
        ...pack,
        hits,
        nextCursor: pack.hits.length > start + 4 ? key : undefined,
        grantVersion: g.version,
      };
    }
    const loaded = creating ? undefined : await read(g.owner_id, requested);
    const graph = loaded?.graph ?? { nodes: [], edges: [], revision: 0 };
    if (action === "trace_flow" || action === "get_subgraph") {
      const { baseRevision, projectId, ...walk } = args;
      check(
        baseRevision === graph.revision,
        "Canvas changed. Read it again before tracing.",
      );
      return { projectId, ...traceFlow(graph, walk) };
    }
    if (
      action === "get_diagram" ||
      action === "inspect_diagram" ||
      action === "preview_diagram"
    ) {
      const info = {
        projectId: requested,
        url: link(requested),
        title: loaded?.title,
        revision: graph.revision,
      };
      if (action === "inspect_diagram") return { ...info, ...inspect(graph) };
      if (action === "preview_diagram") return { ...info, graph };
      return { ...info, ...summarize(graph) };
    }
    function compile(input: typeof inputs.preview_patch._output) {
      check(
        process.env.CLEO_MCP_PATCHES === "1",
        "Patch previews are disabled.",
      );
      check(
        input.baseRevision === graph.revision,
        "Canvas changed. Preview again.",
      );
      check(
        !input.components.some((c) => c.fold),
        "Use parentId instead of generating new folds in previews.",
      );
      const next = draw(graph, "propose_destructive_change", {
        ...input,
        requestKey: "preview-only",
      });
      const digest = hash(JSON.stringify([grant, g.version, input]));
      return { next, digest };
    }
    if (action === "validate_patch" || action === "preview_patch") {
      try {
        const { next, digest } = compile(args);
        const diff = graphDiff(graph, next);
        const ids = (items: typeof diff.nodes | typeof diff.edges) =>
          Object.fromEntries(
            Object.entries(items).map(([key, list]) => [
              key,
              list.map((entry: { id: string }) => entry.id),
            ]),
          );
        const info = {
          valid: true,
          requiredAccess:
            args.replaceAll ||
            args.removeNodes.length ||
            args.removeEdges.length
              ? "full"
              : "conservative",
          humanReview: true,
          projectId: requested,
          title: loaded?.title,
          url: link(requested),
          baseRevision: graph.revision,
          digest,
          diff: { nodes: ids(diff.nodes), edges: ids(diff.edges) },
        };
        return action === "preview_patch" ? { ...info, graph: next } : info;
      } catch (error) {
        if (error instanceof DiagramError)
          return { valid: false, diagnostics: [error.diagnostic] };
        throw error;
      }
    }
    check(
      creating || (loaded?.editable && mode !== "read"),
      "Edit access required",
    );
    const pending = effects[action] === "review";
    if (
      action === "propose_destructive_change" ||
      effects[action] === "full" ||
      (action === "propose_patch" &&
        (args.removeNodes.length || args.removeEdges.length || args.replaceAll))
    )
      check(
        mode === "full",
        "Full control is required. Destructive changes also require review.",
      );
    const fingerprint = hash(JSON.stringify([action, args]));
    const {
      rows: [existing],
    } = await sql.query<Change>(
      "select * from connector.changes where grant_id=$1 and request_key=$2",
      [g.id, args.requestKey],
    );
    if (existing) {
      check(
        existing.fingerprint === fingerprint,
        "Use a new request key for different edits.",
      );
      if (existing.status !== "saving") {
        if (creating) {
          check(
            g.projects[existing.project],
            "Access to this project has been removed.",
          );
          await read(g.owner_id, existing.project);
        }
        return receipt(existing);
      }
      check(
        existing.before_doc && existing.after_doc,
        "This operation expired.",
      );
      let current = loaded;
      if (creating)
        try {
          current = await read(g.owner_id, existing.project);
        } catch (e) {
          if (!(e instanceof Problem && e.message === "Project unavailable"))
            throw e;
        }
      if (
        current &&
        current.graph.revision === existing.before_doc.revision + 1 &&
        isDeepStrictEqual(current.graph, {
          ...existing.after_doc,
          revision: current.graph.revision,
        })
      )
        return finish(sql, g, existing, current.graph.revision);
      return apply(sql, g, existing, creating ? args.title : undefined);
    }
    check(
      creating || graph.revision === args.baseRevision,
      "Canvas changed. Read it again before editing.",
    );
    let next: Graph;
    if (action === "propose_patch") {
      const { requestKey: _key, digest, ...input } = args;
      const compiled = compile(input);
      check(
        digest === compiled.digest,
        "Patch or permissions changed. Preview again.",
      );
      next = compiled.next;
    } else next = draw(graph, action, args);
    // Derive safety from the resulting graph as well as the declared operation.
    if (!pending) {
      const nodes = new Map(next.nodes.map((n) => [n.id, n]));
      check(
        graph.nodes.every((n) => {
          const b = nodes.get(n.id);
          if (!b) return false;
          const permitted = {
            ...n,
            position: action === "organize_diagram" ? b.position : n.position,
            data: {
              ...n.data,
              label: b.data.label,
              accentColor: b.data.accentColor,
            },
          };
          return isDeepStrictEqual(permitted, {
            ...b,
            data: {
              ...b.data,
              label: b.data.label,
              accentColor: b.data.accentColor,
            },
          });
        }) &&
          isDeepStrictEqual(
            graph.edges,
            next.edges.slice(0, graph.edges.length),
          ),
        "This change requires review.",
      );
    }
    check(!creating || next.nodes.length, "Add at least one component");
    const c = await record(
      sql,
      g,
      creating ? randomUUID() : requested,
      action,
      args.requestKey,
      fingerprint,
      graph,
      next,
      pending,
    );
    if (pending) {
      await call(g.owner_id, "notify", {
        project: c.project,
        review: c.id,
        assistant: g.assistant,
      }).catch(() => console.warn("Review notification delayed"));
      return receipt(c);
    }
    return apply(sql, g, c, creating ? args.title : undefined);
  });
}

const mode = z.enum(["read", "conservative", "full"]);
const management = z.discriminatedUnion("op", [
  z.object({ op: z.literal("settings") }),
  z.object({
    op: z.literal("consent"),
    request: z.string().min(30).max(100),
    decision: z.enum(["allow", "deny"]).optional(),
  }),
  z.object({
    op: z.literal("configure"),
    grant: z.uuid(),
    projects: z.record(z.uuid(), mode),
    evidence: z.array(z.uuid()).max(100).default([]),
    artifacts: z.record(z.uuid(), z.enum(["read", "propose"])).default({}),
    create: z.boolean(),
    version: z.number().int(),
    acknowledge: z.boolean(),
  }),
  z.object({ op: z.literal("disconnect"), grant: z.uuid() }),
  z.object({
    op: z.literal("change"),
    grant: z.uuid(),
    id: z.uuid(),
    decision: z.enum(["approve", "reject", "restore"]).optional(),
    revision: z.number().int().optional(),
  }),
]);
export async function manage(owner: string, input: unknown) {
  const a = management.parse(input);
  if (a.op === "consent") return consent(owner, a.request, a.decision);
  if (a.op === "settings") {
    const projects = await list(owner);
    const grants = (
      await db.query(
        "select id,assistant,projects,evidence,artifacts,allow_create,last_used,version from connector.grants where owner_id=$1 and not revoked order by last_used desc",
        [owner],
      )
    ).rows;
    const changes = (
      await db.query(
        `select c.id,grant_id,assistant,project,action,status,created,revision from connector.changes c join connector.grants g on c.grant_id=g.id
 where owner_id=$1 and created>now()-interval '30 days' and status in ('pending','applied','rejected','expired') order by (status='pending') desc,created desc`,
        [owner],
      )
    ).rows.filter((c) => projects.some((p) => p.id === c.project));
    return { projects, grants, changes, endpoint: resource.href };
  }
  return locked(a.grant, owner, async (sql, g) => {
    if (a.op === "disconnect") {
      await sql.query(
        "update connector.grants set revoked=true,projects='{}',evidence='{}',artifacts='{}',version=version+1,allow_create=false where id=$1",
        [g.id],
      );
      await sql.query(
        "update connector.changes set status='rejected' where grant_id=$1 and status='pending'",
        [g.id],
      );
      return { ok: true };
    }
    if (a.op === "configure") {
      check(
        !g.revoked && a.version === g.version,
        "Access changed. Reload settings.",
      );
      const available = await list(owner);
      for (const [id, access] of Object.entries(a.projects)) {
        check(
          available.some(
            (p) => p.id === id && (access === "read" || p.editable),
          ),
        );
        check(
          access !== "full" || g.projects[id] === "full" || a.acknowledge,
          "Acknowledge full control first.",
        );
      }
      for (const id of [...a.evidence, ...Object.keys(a.artifacts)]) {
        check(Object.hasOwn(a.projects, id), "Grant project access first.");
        if (a.artifacts[id] === "propose")
          check(a.projects[id] !== "read", "Editing permission required.");
      }
      await sql.query(
        "update connector.grants set projects=$2,allow_create=$3,evidence=$4,artifacts=$5,version=version+1 where id=$1",
        [g.id, a.projects, a.create, a.evidence, a.artifacts],
      );
      await sql.query(
        "update connector.changes set status='rejected' where grant_id=$1 and status='pending' and (action='propose_patch' or not ($2::jsonb @> jsonb_build_object(project,'full'::text)))",
        [g.id, a.projects],
      );
      return { ok: true };
    }
    const {
      rows: [c],
    } = await sql.query<Change>(
      "select * from connector.changes where id=$1 and grant_id=$2 and created>now()-interval '30 days'",
      [a.id, g.id],
    );
    check(c && c.before_doc, "Change unavailable");
    const current = await read(owner, c.project);
    check(current.editable);
    const pending = c.status === "pending";
    check(pending || c.status === "applied", "Change already closed");
    if (pending)
      check(
        !g.revoked &&
          (c.action === "propose_patch"
            ? c.grant_version === g.version &&
              ["full", "conservative"].includes(g.projects[c.project]) &&
              (a.decision !== "approve" || process.env.CLEO_MCP_PATCHES === "1")
            : g.projects[c.project] === "full") &&
          Date.now() - c.created.getTime() < 86400000,
        "Review expired",
      );
    if (!a.decision) {
      const before = pending ? c.before_doc : current.graph,
        after = pending ? c.after_doc : c.before_doc;
      function diff(
        first: Graph["nodes"] | Graph["edges"],
        second: Graph["nodes"] | Graph["edges"],
      ) {
        const map = new Map(second.map((n) => [n.id, n]));
        const previous = new Map(first.map((n) => [n.id, n]));
        return [
          ...first
            .filter((n) => !isDeepStrictEqual(n, map.get(n.id)))
            .map((n) => ({
              kind: map.has(n.id) ? "Changed" : "Removed",
              before: n,
              after: map.get(n.id),
            })),
          ...second
            .filter((n) => !previous.has(n.id))
            .map((n) => ({ kind: "Added", after: n })),
        ];
      }
      return {
        before: { revision: before.revision, image: preview(before).png },
        after: { image: preview(after).png },
        diff: [
          ...diff(before.nodes, after.nodes),
          ...diff(before.edges, after.edges),
        ],
        stale: pending && current.graph.revision !== c.before_doc.revision,
      };
    }
    if (a.decision === "reject" && pending) {
      await sql.query(
        "update connector.changes set status='rejected' where id=$1",
        [a.id],
      );
      return { ok: true };
    }
    check(
      a.revision === current.graph.revision,
      "Diagram changed. Review again.",
    );
    if (a.decision === "restore" && !pending) {
      const restore = await record(
        sql,
        g,
        c.project,
        "restore",
        randomUUID(),
        hash(a.id),
        current.graph,
        c.before_doc,
        false,
      );
      return apply(sql, g, restore);
    }
    check(
      pending &&
        a.decision === "approve" &&
        current.graph.revision === c.before_doc.revision,
      "Review expired. Ask for a new proposal.",
    );
    return apply(sql, g, c);
  });
}
