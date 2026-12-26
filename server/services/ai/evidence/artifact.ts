import { createHash } from "node:crypto";
import type { ArtifactVersion } from "@shared/artifacts";
import { artifactDrawing } from "../../../../diagram/artifact";
import { identifiers, parseSource, publication, UnsafeSource } from "./store";
import type { Hit } from "./search";
import type { RunReaders, SourceRef } from "../dependencies";
import { RunDenied } from "../run-access";

export function artifactPublication(
  id: string,
  version: ArtifactVersion,
  expectedRevision: string | null,
) {
  const { document: doc } = version;
  let text = doc.source;
  if (doc.kind === "diagram") {
    const drawing = artifactDrawing.parse(JSON.parse(doc.source));
    text = [
      ...drawing.components.map(
        (c) => "# Node " + c.id + "\n" + JSON.stringify(c),
      ),
      ...drawing.connections.map(
        (e) => "# Edge " + e.id + "\n" + JSON.stringify(e),
      ),
      ...(drawing.details
        ? ["# Notes", JSON.stringify(drawing.details, null, 2)]
        : []),
    ].join("\n");
  }
  const refs = doc.references.map((r) => r.id + " @ " + r.revision);
  const input = publication.safeParse({
    id: "decision-" + id,
    origin: "decision",
    expectedRevision,
    revision: version.id,
    path: "artifacts/" + id + "/" + version.id,
    text:
      text + (refs.length ? "\n# Evidence references\n" + refs.join("\n") : ""),
  });
  if (!input.success) throw new UnsafeSource();
  return input.data;
}

// Pinned versions are resolved on demand. No private artifact text is persisted
// in the search index or included in an embedding request.
export async function artifactHits(
  workspace: string,
  refs: SourceRef[],
  query: string,
  read?: RunReaders["artifact"],
  revision?: number,
  only?: string,
) {
  const terms = identifiers(query);
  const hits: Hit[] = [];
  for (const ref of refs.filter((r) => r.kind === "artifact")) {
    const pinned = await read?.(workspace, ref.id, ref.revision);
    if (!pinned || pinned.version.id !== ref.revision) throw new RunDenied();
    const { version, head } = pinned;
    const input = artifactPublication(ref.id, version, null);
    const drift =
      version.document.baseRevision !== undefined &&
      version.document.baseRevision !== revision;
    const path =
      input.path +
      (ref.revision !== head ? " (historical)" : "") +
      (drift ? " (canvas changed)" : "");
    for (const chunk of parseSource(input)) {
      const id = createHash("sha256")
        .update(
          JSON.stringify([
            "artifact",
            workspace,
            ref.id,
            ref.revision,
            version.contentHash,
            chunk.first,
            chunk.last,
          ]),
        )
        .digest("hex");
      if (only && id !== only) continue;
      const exact = terms.filter((t) => chunk.symbols.includes(t)).length;
      hits.push({
        id,
        source: ref.id,
        revision: ref.revision,
        origin: "artifact",
        path,
        heading: chunk.heading,
        first: chunk.first,
        last: chunk.last,
        excerpt: chunk.excerpt,
        exact,
        rank: 0,
      });
    }
  }
  return hits.sort((a, b) => b.exact - a.exact);
}
