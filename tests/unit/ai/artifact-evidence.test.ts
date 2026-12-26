import { expect, it } from "vitest";
import {
  artifactHits,
  artifactPublication,
} from "@services/ai/evidence/artifact";
import { RunDenied } from "@services/ai/run-access";
import { pack, verifyCitations } from "@services/ai/evidence/search";
import type { ArtifactVersion } from "@shared/artifacts";

it("reauthorizes a historical pin, cites an exact section and distinguishes a draft from deployment", async () => {
  const id = crypto.randomUUID();
  const version: ArtifactVersion = {
    id: crypto.randomUUID(),
    parent: null,
    createdAt: new Date().toISOString(),
    schemaVersion: 1,
    author: "owner",
    contentHash: "a".repeat(64),
    document: {
      kind: "markdown",
      title: "Proposal",
      baseRevision: 1,
      source:
        "# Database\nDynamoDB\n# Alternative\nPostgreSQL\npassword = should-not-leak",
      references: [],
    },
  };
  const refs = [{ id, revision: version.id, kind: "artifact" as const }];
  const read = async () => ({ version, head: "later" });
  const hits = await artifactHits("project", refs, "PostgreSQL", read, 2);
  expect(hits[0].first).toBe(3);
  expect(hits[0].path).toContain("historical");
  expect(hits[0].path).toContain("canvas changed");
  expect(hits[0].excerpt).not.toContain("should-not-leak");
  expect(pack(hits)).toMatchObject({
    possibleConflict: true,
    insufficient: true,
  });
  const resolved = await artifactHits("project", refs, "", read, 2, hits[0].id);
  expect(verifyCitations(resolved, [hits[0]])[0].heading).toContain(
    "Alternative",
  );
  expect(artifactPublication(id, version, null).generation).toBe(false);
  await expect(
    artifactHits("project", refs, "", async () => null, 2, hits[0].id),
  ).rejects.toThrow(RunDenied);
  expect(await artifactHits("other", refs, "", read, 2, hits[0].id)).toEqual(
    [],
  );
});
