import { it, expect, vi } from "vitest";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { captureObjects } from "../../../scripts/recovery-objects";
import { S3Client } from "@aws-sdk/client-s3";
it("captures pending data and multiple plan pages, rejects incomplete listings", async () => {
  vi.stubEnv("ARTIFACT_S3_BUCKET", "plans");
  vi.stubEnv("CANVAS_S3_BUCKET", "canvas");
  try {
    for (const complete of [true, false]) {
      const dir = await mkdtemp(tmpdir() + "/capture-");
      await writeFile(
        dir + "/canvas.ndjson",
        JSON.stringify({
          pk: "ws#x",
          sk: "copy#pending",
          pointer: { objectKey: "obj" },
        }),
      );
      const client = new S3Client({ region: "us-east-1" });
      const body = {
        Body: { transformToByteArray: async () => Buffer.from("bytes") },
      };
      const send = vi
        .fn()
        .mockResolvedValueOnce(body)
        .mockResolvedValueOnce({
          IsTruncated: true,
          NextContinuationToken: complete ? "a" : undefined,
        })
        .mockResolvedValueOnce({
          Contents: [{ Key: "projects/x/plans/y.json" }],
        })
        .mockResolvedValueOnce(body);
      client.send = send;
      const result = captureObjects(dir, client);
      if (!complete) await expect(result).rejects.toThrow("Incomplete");
      else
        expect(
          (await readFile((await result).filePath, "utf8")).trim().split("\n"),
        ).toHaveLength(2);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
