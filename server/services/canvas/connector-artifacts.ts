import type { ArtifactCommand, ArtifactVersion } from "@shared/artifacts";
import {
  artifactPage,
  appendArtifact,
  readArtifact,
  ArtifactConflict,
} from "./db/versioned-artifacts";
import { canvasStorage } from "./db/storage";

function projectVersion(version: ArtifactVersion) {
  const { references: _references, ...document } = version.document;
  return {
    version: version.id,
    parent: version.parent,
    createdAt: version.createdAt,
    document,
  };
}
export async function connectorArtifact(
  input: ArtifactCommand,
  assistant: string,
  owner: string,
) {
  const { action, args } = input;
  const project = args.projectId;
  if (action === "list_artifacts") {
    const page = await artifactPage(project, args.cursor);
    return {
      items: page.items.map(({ drafts: _drafts, ...item }) => item),
      next: page.next,
    };
  }
  if (action === "propose_artifact_revision") {
    const { version } = await canvasStorage.withPlanUpload(project, () =>
      appendArtifact(
        project,
        "MCP " + assistant + " · " + owner,
        {
          id: args.id,
          requestKey: args.requestKey,
          expectedHead: args.expectedHead,
          document: { ...args.document, references: [] },
        },
        true,
      ),
    );
    return {
      id: args.id,
      version,
      pending: true,
      message:
        "Draft submitted. Review it in Project research → Artifacts. No version published or canvas modified.",
    };
  }
  const history = await readArtifact(project, args.id);
  const find = (id: string) => {
    const version = history?.versions.find((v) => v.id === id);
    if (!version) throw new ArtifactConflict();
    return projectVersion(version);
  };
  if (action === "read_artifact") return { id: args.id, ...find(args.version) };
  const before = find(args.from),
    after = find(args.to);
  const left = before.document.source.split("\n"),
    right = after.document.source.split("\n");
  const lines = [];
  let count = 0;
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    if (left[index] === right[index]) continue;
    count++;
    if (lines.length < 100)
      lines.push({
        line: index + 1,
        before: left[index]?.slice(0, 500),
        after: right[index]?.slice(0, 500),
      });
  }
  return {
    id: args.id,
    from: args.from,
    to: args.to,
    titles: [before.document.title, after.document.title],
    kinds: [before.document.kind, after.document.kind],
    lines,
    count,
    truncated:
      count > lines.length ||
      [...left, ...right].some((line) => line.length > 500),
  };
}
