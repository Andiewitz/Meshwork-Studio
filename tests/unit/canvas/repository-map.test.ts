import { expect, it, vi, afterEach } from "vitest";
import { repositorySlug } from "@shared/repository-map";
import {
  detectLibraries,
  inspectRepository,
} from "../../../server/services/canvas/routes/repository-map";
import { repositoryRequest } from "../../../server/services/ai/repository-prompt";

afterEach(() => vi.unstubAllGlobals());
it("accepts only owner/repo or a canonical HTTPS repository URL", () => {
  expect(repositorySlug("https://github.com/Example/app.git/")).toBe(
    "Example/app",
  );
  for (const s of [
    "https://evil.test/org/app",
    "owner/..",
    "x/y/z",
    "x/y?redirect=1",
    "x/a%2Fb",
    "user:pass@github.com/a/b",
  ])
    expect(repositorySlug(s)).toBeNull();
});
it("reports production libraries without exposing values or install scripts", () => {
  expect(
    detectLibraries(
      "package.json",
      JSON.stringify({
        scripts: { secret: "redis" },
        devDependencies: { mongoose: "*" },
        dependencies: { pg: "secret" },
      }),
    ),
  ).toEqual(["PostgreSQL"]);
});
it("reads pinned manifests only and withholds credentials from the model", async () => {
  const sha = "a".repeat(40);
  const stub = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        sha,
        truncated: false,
        tree: [".env", "vendor/go.mod", "app/go.mod"].map((path) => ({
          type: "blob",
          sha,
          size: 60,
          path,
        })),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        encoding: "base64",
        content: Buffer.from("require github.com/redis/go-redis/v9").toString(
          "base64",
        ),
      }),
    );
  vi.stubGlobal("fetch", stub);
  const result = await inspectRepository("test/app", "credential");
  expect(stub).toHaveBeenCalledTimes(2);
  expect(stub.mock.calls[1][0]).toBe(
    "https://api.github.com/repos/test/app/git/blobs/" + sha,
  );
  expect(stub.mock.calls[1][1].redirect).toBe("error");
  expect(result.modules).toEqual([
    { path: "app/go.mod", dependencies: ["Redis"] },
  ]);
  const req = repositoryRequest(result.modules);
  expect(req?.messages[0].role).toBe("system");
  expect(JSON.stringify(req)).not.toMatch(/credential|\.env|go-redis/);
  expect(repositoryRequest([])).toBeNull();
});
it("stops a private GitHub read before fetching paths without user credentials", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ private: true }));
  vi.stubGlobal("fetch", mock);
  await expect(inspectRepository("user/private")).rejects.toMatchObject({
    status: 404,
  });
  expect(mock).toHaveBeenCalledOnce();
});
