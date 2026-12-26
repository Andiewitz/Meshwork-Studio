import { expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import type { Graph } from "../../../diagram/operations";

it.skipIf(!process.env.CLEO_CONNECTOR_TEST_DATABASE_URL)(
  "renders and retries an MCP proposal with exactly one reviewed save",
  async () => {
    const cwd = "server/services/connector";
    const connectionString = process.env.CLEO_CONNECTOR_TEST_DATABASE_URL!;
    const pool = new pg.Pool({ connectionString });
    const grant = randomUUID(),
      projectId = randomUUID(),
      owner = randomUUID(),
      token = randomUUID(),
      key = randomUUID();
    const artifactId = randomUUID(),
      head = randomUUID();
    let drafts = 0;
    let saves = 0;
    let graph: Graph = { nodes: [], edges: [], revision: 1 };
    const bridge = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      const input = JSON.parse(body);
      if (input.owner !== owner || req.headers["x-connector-key"] !== key) {
        res.writeHead(403).end();
        return;
      }
      if (input.op === "artifact") {
        const { action } = input.artifact;
        if (action === "propose_artifact_revision") drafts++;
        res.end(
          JSON.stringify(
            action === "list_artifacts"
              ? { items: [{ id: artifactId, head }], next: artifactId }
              : action === "read_artifact"
                ? {
                    id: artifactId,
                    version: head,
                    document: { source: "Proposal" },
                  }
                : { pending: true },
          ),
        );
        return;
      }
      if (input.op === "save") {
        if (input.graph.baseRevision !== graph.revision) {
          res.writeHead(409).end();
          return;
        }
        saves++;
        graph = {
          nodes: input.graph.nodes,
          edges: input.graph.edges,
          revision: graph.revision + 1,
        };
      }
      res.end(
        JSON.stringify(
          input.op === "list"
            ? [{ id: projectId, editable: true }]
            : {
                graph,
                title: "Fixture",
                editable: true,
                revision: graph.revision,
              },
        ),
      );
    });
    bridge.listen(0, "127.0.0.1");
    await once(bridge, "listening");
    const address = bridge.address();
    if (!address || typeof address === "string") throw Error();
    const app = "http://127.0.0.1:" + address.port;
    const port = String(30000 + Math.floor(Math.random() * 15000));
    const url = "http://127.0.0.1:" + port;
    await pool.query(readFileSync(cwd + "/schema.sql", "utf8"));
    const worker = spawn(process.execPath, ["dist/index.mjs"], {
      cwd,
      env: {
        ...process.env,
        CONNECTOR_PORT: port,
        CONNECTOR_DATABASE_URL: connectionString,
        CONNECTOR_ORIGIN: url,
        STUDIO_ORIGIN: app,
        CONNECTOR_INTERNAL_KEY: key,
        CONNECTOR_APP_URL: app,
        CONNECTOR_CALLBACKS: "{}",
        CLEO_MCP_PATCHES: "1",
      },
    });
    worker.stderr.pipe(process.stderr);
    try {
      await pool.query(
        "insert into connector.grants(id,owner_id,assistant,projects) values($1,$2,'Fixture',$3)",
        [grant, owner, { [projectId]: "conservative" }],
      );
      await pool.query(
        "insert into connector.tokens(digest,grant_id,kind,expires) values($1,$2,'access',now()+interval '10 minutes')",
        [createHash("sha256").update(token).digest("hex"), grant],
      );
      for (let i = 0; i < 80; i++) {
        if (
          await fetch(url + "/ready")
            .then((r) => r.ok)
            .catch(() => false)
        )
          break;
        await delay(100);
      }
      async function rpc(method: string, params: object) {
        const response = await fetch(url + "/mcp", {
          method: "POST",
          headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.error).toBeUndefined();
        return data.result;
      }
      const tool = (name: string, args: object) =>
        rpc("tools/call", { name, arguments: args });
      const manage = (input: object) =>
        fetch(url + "/internal/manage", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-connector-key": key,
          },
          body: JSON.stringify({ owner, input: { grant, ...input } }),
        });
      const tools = await rpc("tools/list", {});
      expect(
        tools.tools.find((t: { name: string }) => t.name === "preview_patch")
          .annotations.readOnlyHint,
      ).toBe(true);
      const patch = {
        projectId,
        baseRevision: 1,
        components: [{ id: "api", type: "server", label: "Save" }],
        connections: [],
      };
      const preview = await tool("preview_patch", patch);
      expect(preview.structuredContent).toMatchObject({
        humanReview: true,
        requiredAccess: "conservative",
      });
      const invalid = await tool("validate_patch", {
        ...patch,
        connections: [{ id: "missing", source: "api", target: "absent" }],
      });
      expect(invalid.structuredContent.valid).toBe(false);
      expect(invalid.structuredContent.diagnostics).toHaveLength(1);
      expect(preview.content[1].mimeType).toBe("image/png");
      expect(preview.structuredContent.diff.nodes.added).toEqual(["api"]);
      expect(
        (
          await pool.query(
            "select * from connector.changes where grant_id=$1",
            [grant],
          )
        ).rowCount,
      ).toBe(0);
      const proposal = {
        ...patch,
        digest: preview.structuredContent.digest,
        requestKey: randomUUID(),
      };
      expect(
        (await tool("propose_patch", { ...proposal, components: [] })).isError,
      ).toBe(true);
      const [first, retry] = await Promise.all([
        tool("propose_patch", proposal),
        tool("propose_patch", proposal),
      ]);
      expect(first.structuredContent.status).toBe("pending");
      expect(first.structuredContent).toEqual(retry.structuredContent);
      expect(saves).toBe(0);
      const id = first.structuredContent.changeId;
      const approve = () =>
        manage({ op: "change", id, decision: "approve", revision: 1 });
      expect(
        (await Promise.all([approve(), approve()])).filter((r) => r.ok),
      ).toHaveLength(1);
      expect(
        (await tool("propose_patch", proposal)).structuredContent.status,
      ).toBe("applied");
      expect((await tool("preview_patch", patch))._meta.code).toBe("stale");
      expect(
        (await tool("get_diagram", { projectId })).structuredContent.revision,
      ).toBe(2);
      expect(saves).toBe(1);
      expect(
        (await tool("search_project_evidence", { projectId, query: "Save" }))
          .isError,
      ).toBe(true);
      const configure = async (version: number, permission?: string) => {
        const response = await manage({
          op: "configure",
          version,
          projects: { [projectId]: "conservative" },
          artifacts: permission ? { [projectId]: permission } : {},
          create: false,
          acknowledge: false,
        });
        expect(response.status).toBe(200);
      };
      const draft = {
        projectId,
        id: artifactId,
        expectedHead: head,
        requestKey: randomUUID(),
        document: { title: "Review", kind: "markdown", source: "New draft" },
      };
      expect((await tool("list_artifacts", { projectId })).isError).toBe(true);
      await configure(0, "read");
      const listing = (await tool("list_artifacts", { projectId }))
        .structuredContent;
      const uri = listing.items[0].uri;
      const read = await rpc("resources/read", { uri });
      expect(JSON.parse(read.contents[0].text).document.source).toBe(
        "Proposal",
      );
      expect((await tool("propose_artifact_revision", draft)).isError).toBe(
        true,
      );
      expect(drafts).toBe(0);
      await configure(1, "propose");
      expect(
        (
          await tool("list_artifacts", {
            projectId,
            cursor: listing.nextCursor,
          })
        ).isError,
      ).toBe(true);
      expect(
        (
          await tool("read_artifact", {
            projectId,
            id: artifactId,
            version: head,
            grantVersion: 1,
          })
        ).isError,
      ).toBe(true);
      expect(
        (await tool("propose_artifact_revision", draft)).structuredContent
          .pending,
      ).toBe(true);
      expect(drafts).toBe(1);
      await configure(2);
      expect(
        (
          await tool("read_artifact", {
            projectId,
            id: artifactId,
            version: head,
          })
        ).isError,
      ).toBe(true);
      expect((await tool("propose_artifact_revision", draft)).isError).toBe(
        true,
      );
      expect(
        (await tool("get_diagram", { projectId })).structuredContent.revision,
      ).toBe(2);
      expect(saves).toBe(1);
    } finally {
      worker.kill();
      bridge.close();
      bridge.closeAllConnections();
      for (const table of ["changes", "tokens"])
        await pool.query(
          "delete from connector." + table + " where grant_id=$1",
          [grant],
        );
      await pool.query("delete from connector.grants where id=$1", [grant]);
      await pool.end();
    }
  },
  20000,
);
