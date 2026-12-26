import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { RunConflict } from "../run-access";

const token = z.string().regex(/^[\w.-]{1,128}$/);
export const publication = z.strictObject({
  id: token,
  revision: token,
  expectedRevision: token.nullable(),
  origin: z.enum(["decision", "handler", "reference", "manifest"]),
  path: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine(
      (path) =>
        !/\p{Cc}/u.test(path) &&
        !/(^\/|\.\.|\\|\.env|\.pem|\.key|\.lock|generated|node_modules|dist\/|credentials|secrets?|chat[-_]?(logs?|history))/i.test(
          path,
        ),
    ),
  text: z
    .string()
    .max(64000)
    .refine((s) => s.trim().length > 0),
  generation: z.boolean().default(false),
  embedding: z.boolean().default(false),
});
export type Publication = z.infer<typeof publication>;
export class UnsafeSource extends Error {}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const identifiers = (s: string) =>
  [...new Set(s.toLowerCase().match(/[a-z_][\w./:-]{1,100}/g) ?? [])].slice(
    0,
    128,
  );

export function parseSource(input: Publication) {
  if (
    input.text.includes(String.fromCharCode(0)) ||
    /-----BEGIN .*PRIVATE KEY|@generated|DO NOT EDIT|sourceMappingURL/i.test(
      input.text,
    )
  )
    throw new UnsafeSource();
  const lines = input.text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      /(?:password|passwd|secret|api[_-]?key|access[_-]?token|authorization|cookie|private[_-]?key|client[_-]?token)["']?\s*[:=]|bearer\s+\S+|:\/\/[^\s/]+:[^\s/]+@|(?:AKIA|ASIA)[0-9A-Z]{16}|(?:gh[pousr]_|github_pat_|sk-|AIza)[\w-]{12,}|eyJ[\w-]+\.[\w-]+\./i.test(
        line,
      )
        ? "[redacted]"
        : line,
    );
  const chunks: {
    heading: string;
    first: number;
    last: number;
    excerpt: string;
    symbols: string[];
  }[] = [];
  let heading = input.path,
    first = 1,
    block: string[] = [];
  function flush() {
    const excerpt = block.join("\n").trim();
    if (excerpt)
      chunks.push({
        heading,
        first,
        last: first + block.length - 1,
        excerpt,
        symbols: identifiers(heading + " " + excerpt),
      });
    block = [];
  }
  for (const [index, line] of lines.entries()) {
    if (line.length > 2400 || chunks.length >= 128) throw new UnsafeSource();
    const anchor =
      /^\s*(?:#{1,6}\s+|(?:export\s+)?(?:async\s+)?(?:function|class)\s+|(?:router|app)\.(?:get|post|delete|put|patch)\()/.test(
        line,
      );
    if (
      anchor ||
      block.length >= 60 ||
      block.join("\n").length + line.length > 2400
    )
      flush();
    if (anchor) heading = line.trim().slice(0, 160);
    if (!block.length) first = index + 1;
    block.push(line);
  }
  flush();
  if (!chunks.length || chunks.length > 128) throw new UnsafeSource();
  return chunks;
}

export async function transaction<T>(
  pool: Pool,
  fn: (sql: PoolClient) => Promise<T>,
) {
  const sql = await pool.connect();
  try {
    await sql.query("BEGIN");
    const value = await fn(sql);
    await sql.query("COMMIT");
    return value;
  } catch (error) {
    await sql.query("ROLLBACK");
    throw error;
  } finally {
    sql.release();
  }
}

export class EvidenceStore {
  constructor(readonly pool: Pool) {}
  async list(workspace: string) {
    return (
      await this.pool.query(
        `SELECT id,revision,path,origin,generation,embedding,published_at FROM cleo_sources WHERE workspace_id=$1 AND NOT revoked ORDER BY path,id LIMIT 100`,
        [workspace],
      )
    ).rows;
  }
  async grant(workspaceId: string, id: string) {
    const row = (
      await this.pool.query(
        "SELECT revision FROM cleo_sources WHERE workspace_id=$1 AND id=$2 AND NOT revoked",
        [workspaceId, id],
      )
    ).rows[0];
    return row
      ? {
          workspaceId,
          id,
          revision: String(row.revision),
          kind: "evidence" as const,
          visibility: "workspace" as const,
        }
      : null;
  }
  async purge(ids: string[]) {
    await this.pool.query(
      "DELETE FROM cleo_sources WHERE workspace_id=ANY($1::text[])",
      [ids],
    );
  }
  async revoke(workspace: string, id: string, revision: string) {
    await transaction(this.pool, async (sql) => {
      const updated = await sql.query(
        "UPDATE cleo_sources SET revoked=true WHERE workspace_id=$1 AND id=$2 AND revision=$3",
        [workspace, id, revision],
      );
      if (!updated.rowCount) throw new RunConflict();
      await sql.query(
        "DELETE FROM cleo_chunks WHERE workspace_id=$1 AND source_id=$2",
        [workspace, id],
      );
    });
  }
  async publish(
    workspace: string,
    user: string,
    input: Publication,
    authorize: () => Promise<void>,
  ) {
    const chunks = parseSource(input);
    const { id, revision, origin, path, generation, embedding } = input;
    const digest = hash(
      JSON.stringify([origin, path, input.text, generation, embedding]),
    );
    const rows = chunks.map((c) => ({
      ...c,
      id: hash(
        JSON.stringify([workspace, id, revision, digest, 1, c.first, c.last]),
      ),
    }));
    for (let attempt = 0; ; attempt++) {
      try {
        return await transaction(this.pool, async (sql) => {
          await sql.query("SET LOCAL lock_timeout='2s'");
          await sql.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
            "cleo:" + workspace,
          ]);
          const current = (
            await sql.query(
              "SELECT * FROM cleo_sources WHERE workspace_id=$1 AND id=$2 FOR UPDATE",
              [workspace, id],
            )
          ).rows[0];
          if (
            current?.revision === revision &&
            current.digest === digest &&
            !current.revoked &&
            current.parser === 1
          )
            return { id, revision, chunks: rows.length };
          if (
            (current?.revision ?? null) !== input.expectedRevision ||
            (
              await sql.query(
                "SELECT 1 FROM cleo_revisions WHERE workspace_id=$1 AND source_id=$2 AND revision=$3",
                [workspace, id, revision],
              )
            ).rowCount
          )
            throw new RunConflict();
          if (
            !current &&
            (
              await sql.query(
                "SELECT count(*)::int AS n FROM cleo_sources WHERE workspace_id=$1",
                [workspace],
              )
            ).rows[0].n >= 100
          )
            throw new UnsafeSource();
          await authorize();
          await sql.query(
            `INSERT INTO cleo_sources(workspace_id,id,owner_id,revision,origin,path,digest,parser,generation,embedding)
            VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9) ON CONFLICT(workspace_id,id) DO UPDATE SET
            owner_id=$3,revision=$4,origin=$5,path=$6,digest=$7,parser=1,generation=$8,embedding=$9,published_at=now(),revoked=false`,
            [
              workspace,
              id,
              user,
              revision,
              origin,
              path,
              digest,
              generation,
              embedding,
            ],
          );
          await sql.query("INSERT INTO cleo_revisions VALUES ($1,$2,$3,$4)", [
            workspace,
            id,
            revision,
            digest,
          ]);
          await sql.query(
            "DELETE FROM cleo_chunks WHERE workspace_id=$1 AND source_id=$2",
            [workspace, id],
          );
          await sql.query(
            `INSERT INTO cleo_chunks(workspace_id,source_id,revision,id,heading,first_line,last_line,excerpt,identifiers)
            SELECT $1,$2,$3,id,heading,first,last,excerpt,symbols FROM jsonb_to_recordset($4::jsonb)
            AS c(id text,heading text,first int,last int,excerpt text,symbols text[])`,
            [workspace, id, revision, JSON.stringify(rows)],
          );
          return { id, revision, chunks: rows.length };
        });
      } catch (error) {
        if (
          attempt >= 2 ||
          !["40001", "40P01", "55P03"].includes(
            (error as { code: string }).code,
          )
        )
          throw error;
      }
    }
  }
  async connectorRead(workspaceId: string, query: string, id?: string) {
    const { searchEvidence } = await import("./search");
    const refs = (await this.list(workspaceId)).map((row) => ({
      kind: "evidence" as const,
      id: String(row.id),
      revision: String(row.revision),
    }));
    return searchEvidence(this, workspaceId, refs, query, { id });
  }
}
