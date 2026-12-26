import { z } from "zod";
import type { SourceRef } from "../dependencies";
import type { Hit } from "./search";
import type { EvidenceStore } from "./store";

export interface Embedder {
  model: string;
  embed: (texts: string[]) => Promise<number[][]>;
}
export function configuredEmbedder(): Embedder | undefined {
  const endpoint = process.env.CLEO_EMBEDDING_URL;
  const model = process.env.CLEO_EMBEDDING_MODEL;
  if (!endpoint || !model || !endpoint.startsWith("https://")) return;
  return {
    model,
    async embed(input) {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(4000),
        redirect: "error",
        headers: {
          "content-type": "application/json",
          ...(process.env.CLEO_EMBEDDING_KEY
            ? { authorization: "Bearer " + process.env.CLEO_EMBEDDING_KEY }
            : {}),
        },
        body: JSON.stringify({ input, model, dimensions: 768 }),
      });
      if (!response.ok) throw Error("Embedding service unavailable");
      const data = z
        .object({
          model: z.literal(model),
          data: z
            .array(
              z.object({
                index: z.number().int(),
                embedding: z.array(z.number().finite()).length(768),
              }),
            )
            .length(input.length),
        })
        .parse(await response.json());
      return data.data
        .sort((a, b) => a.index - b.index)
        .map((row, i) => {
          if (row.index !== i || !row.embedding.some(Boolean))
            throw Error("Invalid embedding");
          return row.embedding;
        });
    },
  };
}

export function fuse(...lists: Hit[][]) {
  const scores = new Map<string, { hit: Hit; score: number }>();
  for (const list of lists)
    list.forEach((hit, i) => {
      const entry = scores.get(hit.id) ?? { hit, score: 0 };
      entry.score += 1 / (61 + i);
      scores.set(hit.id, entry);
    });
  return Array.from(scores.values())
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.hit.exact - a.hit.exact ||
        a.hit.id.localeCompare(b.hit.id),
    )
    .map((e) => e.hit);
}

// Restrict both backfill and ranking before any excerpt leaves the database.
const allowed = `FROM cleo_chunks c JOIN cleo_sources s ON s.workspace_id=c.workspace_id AND c.source_id=s.id AND c.revision=s.revision
 JOIN jsonb_to_recordset($2::jsonb) p(id text,revision text) ON p.id=s.id AND p.revision=s.revision`;
const where = `WHERE c.workspace_id=$1 AND NOT s.revoked AND s.embedding AND (NOT $4 OR s.generation)`;
export async function semantic(
  store: EvidenceStore,
  workspace: string,
  refs: SourceRef[],
  query: string,
  generation: boolean,
  embedder: Embedder,
) {
  const params = [workspace, JSON.stringify(refs), embedder.model, generation];
  const pending = await store.pool.query<{ id: string; excerpt: string }>(
    `SELECT DISTINCT c.id,c.excerpt ${allowed}
 LEFT JOIN cleo_vectors v ON v.workspace_id=c.workspace_id AND v.id=c.id AND v.model=$3
 ${where} AND v.id IS NULL ORDER BY c.id LIMIT 16`,
    params,
  );
  const vectors = await embedder.embed([
    query,
    ...pending.rows.map((row) => row.excerpt),
  ]);
  if (pending.rows.length)
    await store.pool.query(
      `INSERT INTO cleo_vectors(workspace_id,id,model,embedding)
 SELECT $1,x.id,$2,x.vector::vector FROM jsonb_to_recordset($3::jsonb) x(id text,vector text)
 ON CONFLICT DO NOTHING`,
      [
        workspace,
        embedder.model,
        JSON.stringify(
          pending.rows.map((row, i) => ({
            id: row.id,
            vector: JSON.stringify(vectors[i + 1]),
          })),
        ),
      ],
    );
  const result = await store.pool.query<Hit>(
    `SELECT c.id,c.source_id AS source,c.revision,s.origin,s.path,c.heading,c.first_line AS first,c.last_line AS last,c.excerpt,0 AS exact,0 AS rank
 ${allowed} JOIN cleo_vectors v ON v.workspace_id=c.workspace_id AND v.id=c.id AND v.model=$3
 ${where} ORDER BY v.embedding <=> $5::vector,c.id LIMIT 32`,
    [...params, JSON.stringify(vectors[0])],
  );
  return result.rows;
}
