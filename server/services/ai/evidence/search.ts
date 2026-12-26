import { artifactHits } from "./artifact";
import { configuredEmbedder, fuse, semantic, type Embedder } from "./semantic";
import { z } from "zod";
import type { SourceRef } from "../dependencies";
import { identifiers, type EvidenceStore } from "./store";
import { RunDenied } from "../run-access";

export const querySchema = z.string().trim().min(1).max(512);
export interface Hit {
  id: string;
  source: string;
  revision: string;
  origin: string;
  path: string;
  heading: string;
  first: number;
  last: number;
  excerpt: string;
  exact: number;
  rank: number;
}

export async function searchEvidence(
  store: EvidenceStore,
  workspace: string,
  refs: SourceRef[],
  query: string,
  options: {
    artifact?: import("../dependencies").RunReaders["artifact"];
    canvasRevision?: number;
    generation?: boolean;
    id?: string;
    hybrid?: boolean;
    embedder?: Embedder;
  } = {},
) {
  const pins = refs.filter((s) => s.kind === "evidence");
  const terms = identifiers(query);
  const { rows } = await store.pool.query<Hit>(
    `
 WITH allowed AS (
   SELECT s.* FROM cleo_sources s JOIN jsonb_to_recordset($2::jsonb) AS ref(id text,revision text)
     ON ref.id=s.id AND ref.revision=s.revision
   WHERE workspace_id=$1 AND NOT revoked AND (NOT $5 OR generation)
 ), candidates AS (
 SELECT c.id,c.source_id AS source,c.revision,s.origin,s.path,c.heading,c.first_line AS first,c.last_line AS last,c.excerpt,
   (SELECT count(*)::int FROM unnest($3::text[]) word WHERE word=ANY(c.identifiers)) AS exact,
   ts_rank_cd(c.document,websearch_to_tsquery('simple',$4)) AS rank
 FROM cleo_chunks c JOIN allowed s ON s.workspace_id=c.workspace_id AND s.id=c.source_id AND s.revision=c.revision
 WHERE ($6::text IS NULL AND (c.identifiers && $3::text[] OR c.document @@ websearch_to_tsquery('simple',$4))) OR c.id=$6)
 SELECT DISTINCT * FROM candidates ORDER BY exact DESC,rank DESC,id LIMIT 64`,
    [
      workspace,
      JSON.stringify(pins),
      terms,
      query,
      !!options.generation,
      options.id ?? null,
    ],
  );
  const artifacts = await artifactHits(
    workspace,
    refs,
    query,
    options.artifact,
    options.canvasRevision,
    options.id,
  );
  function combine(matches: Hit[]) {
    if (!artifacts.length) return matches;
    return [
      ...matches.slice(0, 3),
      ...artifacts.slice(0, 3),
      ...matches.slice(3),
      ...artifacts.slice(3),
    ];
  }
  if (options.id && !rows.length && !artifacts.length) throw new RunDenied();
  if (options.hybrid && pins.length && !options.id) {
    const embedder = options.embedder ?? configuredEmbedder();
    if (embedder)
      try {
        const matches = await semantic(
          store,
          workspace,
          pins,
          query,
          !!options.generation,
          embedder,
        );
        if (matches.length) return pack(combine(fuse(rows, matches)), "hybrid");
      } catch {
        /* Missing pgvector or provider. Keep lexical matches. */
      }
    return pack(combine(rows), "lexical-fallback");
  }
  return pack(combine(rows));
}

export function pack(rows: Hit[], mode = "lexical") {
  const hits: Hit[] = [];
  let chars = 0;
  for (const row of rows) {
    if (hits.length >= 8 || chars + row.excerpt.length > 18000) break;
    if (hits.some((h) => h.id === row.id)) continue;
    hits.push(row);
    chars += row.excerpt.length;
  }
  const stores = new Set(
    hits
      .flatMap(
        (h) =>
          h.excerpt.match(/\b(?:DynamoDB|PostgreSQL|MySQL|MongoDB)\b/gi) ?? [],
      )
      .map((v) => v.toLowerCase()),
  );
  return {
    mode,
    hits,
    truncated: hits.length < rows.length,
    possibleConflict: stores.size > 1,
    insufficient: !hits.some(
      (h) => !["manifest", "artifact", "decision"].includes(h.origin),
    ),
  };
}

export function verifyCitations(
  hits: Hit[],
  citations: { id: string; revision: string }[],
) {
  return citations.map((c) => {
    const hit = hits.find((h) => h.id === c.id && h.revision === c.revision);
    if (!hit) throw new RunDenied();
    return hit;
  });
}
