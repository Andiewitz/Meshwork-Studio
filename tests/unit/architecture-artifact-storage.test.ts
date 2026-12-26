import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn(), destroy: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => {
  class Command {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return {
    S3Client: class {
      send = mocks.send;
      destroy = mocks.destroy;
    },
    PutObjectCommand: class PutObjectCommand extends Command {},
    GetObjectCommand: class GetObjectCommand extends Command {},
    ListObjectsV2Command: class ListObjectsV2Command extends Command {},
    DeleteObjectsCommand: class DeleteObjectsCommand extends Command {},
  };
});
import {
  architectureArtifacts,
  closeArchitectureArtifacts,
} from "@services/canvas/db/architecture-artifacts";
const input = {
  prompt: "Plan it",
  baseSnapshot: "{}",
  plan: {
    title: "API",
    summary: "An API",
    assumptions: [],
    risks: [],
    components: [{ id: "api", type: "server", label: "API" }],
    connections: [],
  },
};
afterEach(() => {
  closeArchitectureArtifacts();
  mocks.send.mockReset();
  delete process.env.ARTIFACT_S3_BUCKET;
});
describe("architecture artifact object storage", () => {
  it("writes private project-scoped JSON containing the readable plan", async () => {
    process.env.ARTIFACT_S3_BUCKET = "private-plans";
    mocks.send.mockResolvedValue({});
    const saved = await architectureArtifacts.create("project/a", input);
    const command = mocks.send.mock.calls[0][0];
    expect(command.input.Bucket).toBe("private-plans");
    expect(command.input.Key).toBe(
      `projects/project%2Fa/plans/${saved.id}.json`,
    );
    expect(JSON.parse(command.input.Body).markdown).toContain("# API");
  });
  it("purges only objects in the requested project prefix", async () => {
    process.env.ARTIFACT_S3_BUCKET = "private-plans";
    mocks.send
      .mockResolvedValueOnce({
        Contents: [
          { Key: "projects/a/plans/one.json" },
          { Key: "projects/a/plans/versions-test.json" },
          { Key: "projects/b/plans/other.json" },
        ],
      })
      .mockResolvedValueOnce({});
    await architectureArtifacts.purge("a");
    expect(mocks.send.mock.calls[0][0].input.Prefix).toBe("projects/a/plans/");
    expect(mocks.send.mock.calls[1][0].input.Delete.Objects).toEqual([
      { Key: "projects/a/plans/one.json" },
      { Key: "projects/a/plans/versions-test.json" },
    ]);
  });
});

import {
  appendArtifact,
  artifactPage,
  readArtifact,
  ArtifactConflict,
  listArtifacts,
} from "@services/canvas/db/versioned-artifacts";
import { artifactArchive } from "@shared/artifacts";
it("adapts a legacy plan, retries once and rejects competing heads without exposing prompts", async () => {
  process.env.ARTIFACT_S3_BUCKET = "private-plans";
  const id = Date.now() + "-" + crypto.randomUUID();
  const key = "projects/a/plans/" + id + ".json";
  const objects = new Map([[key, JSON.stringify(input)]]);
  let writes = 0;
  mocks.send.mockImplementation(async ({ input: command }) => {
    if (command.Prefix)
      return { Contents: [...objects.keys()].map((Key) => ({ Key })) };
    const data = objects.get(command.Key);
    if (command.Body) {
      if (
        data ? command.IfMatch !== String(writes) : command.IfNoneMatch !== "*"
      )
        throw Object.assign(Error(), { name: "PreconditionFailed" });
      writes++;
      objects.set(command.Key, command.Body);
      return {};
    }
    if (!data) throw Object.assign(Error(), { name: "NoSuchKey" });
    return {
      ETag: String(writes),
      Body: { transformToString: async () => data },
    };
  });
  const old = (await readArtifact("a", id))!;
  expect(JSON.stringify(old)).not.toMatch(/Plan it|baseSnapshot|prompt/);
  expect(writes).toBe(0);
  expect((await artifactPage("a")).items[0].folder).toBe("plans");
  const save = {
    id,
    expectedHead: id,
    requestKey: crypto.randomUUID(),
    document: {
      ...old.versions[0].document,
      title: "Alternative",
      folder: "documents" as const,
    },
  };
  const reserve = vi.fn(async (write: () => Promise<boolean>) => write());
  const first = await appendArtifact("a", "owner", save, false, reserve);
  expect(await appendArtifact("a", "owner", save, false, reserve)).toEqual(
    first,
  );
  expect(writes).toBe(1);
  expect(first.history.versions[1].parent).toBe(id);
  expect(await listArtifacts("a")).toEqual([id]);
  expect((await artifactPage("a")).items[0].folder).toBe("documents");
  expect(first.history.versions[0].document.folder).toBeUndefined();
  await expect(
    appendArtifact(
      "a",
      "owner",
      { ...save, requestKey: crypto.randomUUID() },
      false,
      reserve,
    ),
  ).rejects.toThrow(ArtifactConflict);
  expect(reserve).toHaveBeenCalledTimes(1);
  const draft = {
    ...save,
    requestKey: crypto.randomUUID(),
    expectedHead: first.version,
  };
  const pending = await appendArtifact("a", "assistant", draft, true);
  expect(pending.history.versions).toHaveLength(2);
  expect(pending.history.drafts).toHaveLength(1);
  expect(await appendArtifact("a", "assistant", draft, true)).toEqual(pending);
  const accepted = await appendArtifact("a", "owner", {
    ...draft,
    acceptDraft: pending.version,
    requestKey: crypto.randomUUID(),
  });
  expect(accepted.history.drafts).toHaveLength(0);
  expect(accepted.history.versions).toHaveLength(3);
  const archive = artifactArchive.parse(
    JSON.parse(objects.get("projects/a/plans/versions-" + id + ".json")!),
  );
  expect(archive.versions).toEqual(accepted.history.versions);
  expect(objects.get(key)).toBe(JSON.stringify(input));
});
