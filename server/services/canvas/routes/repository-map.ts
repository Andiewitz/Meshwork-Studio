import type { Express } from "express";
import { z } from "zod";
import { csrfProtect } from "../../../auth";
import { fail } from "@server/lib/error-envelope";
import { repositorySlug, type RepositoryMap } from "@shared/repository-map";
import type { CanvasRouteDependencies } from "../dependencies";

const treeSchema = z.object({
  sha: z.string().regex(/^[a-f0-9]{40}$/),
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string(),
      type: z.string(),
      sha: z.string().regex(/^[a-f0-9]{40}$/),
      size: z.number().optional(),
    }),
  ),
});
const manifest =
  /(^|\/)(package\.json|go\.mod|Cargo\.toml|pyproject\.toml|requirements\.txt|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|[^/]+\.csproj)$/i;
const ignore =
  /(^|\/)(node_modules|vendor|target|dist|build|fixtures|examples?|tests?|testdata|\.git|\.venv)(\/|$)/i;
const libraries: Record<string, RegExp> = {
  PostgreSQL: /\b(pg|pgx|postgres|postgresql|psycopg2?|lib\/pq|npgsql)\b/i,
  Redis: /\b(ioredis|redis|jedis)\b/i,
  DynamoDB: /\b(dynamodb|client-dynamodb)\b/i,
  MySQL: /\b(mysql2?|mysqlclient)\b/i,
  MongoDB: /\b(mongoose|mongodb|pymongo)\b/i,
  SQLite: /\b(sqlite3?|better-sqlite3)\b/i,
  Kafka: /\b(kafka|kafkajs|kafka-clients|sarama)\b/i,
  RabbitMQ: /\b(amqplib|rabbitmq|amqp091-go|pika)\b/i,
  "Amazon S3": /\b(client-s3|aws-sdk-s3|service\/s3)\b/i,
  React: /\breact\b/i,
  "Next.js": /\bnext\b/i,
  Vue: /\bvue\b/i,
  Express: /\bexpress\b/i,
  FastAPI: /\bfastapi\b/i,
  Django: /\bdjango\b/i,
  Spring: /\bspring-boot\b/i,
};

export function detectLibraries(path: string, text: string) {
  let names = text;
  if (path.endsWith("package.json")) {
    const pkg = JSON.parse(text) as { dependencies?: Record<string, unknown> };
    names = Object.keys(pkg.dependencies ?? {}).join("\n");
  }
  return Object.keys(libraries).filter((name) => libraries[name].test(names));
}

class GitHubError extends Error {
  constructor(readonly status: number) {
    super("GitHub request failed");
  }
}

// Never follow redirects, execute repository code, or forward arbitrary paths or URLs.
export async function inspectRepository(
  repo: string,
  token?: string,
): Promise<RepositoryMap> {
  const signal = AbortSignal.timeout(15000);
  async function read(path: string, limit: number) {
    const response = await fetch(
      "https://api.github.com/repos/" + repo + path,
      {
        signal,
        redirect: "error",
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "Meshwork-Studio",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
      },
    );
    if (!response.ok) throw new GitHubError(response.status);
    const reader = response.body?.getReader();
    if (!reader) throw new GitHubError(502);
    const chunks: Buffer[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new GitHubError(413);
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
  }
  // Don't accidentally use ambient GitHub credentials for a private project.
  if (!token) {
    const metadata = z
      .object({ private: z.boolean() })
      .parse(await read("", 128000));
    if (metadata.private) throw new GitHubError(404);
  }
  const data = treeSchema.parse(
    await read("/git/trees/HEAD?recursive=1", 12 * 1024 * 1024),
  );
  const files = data.tree.filter((f) => f.type === "blob");
  const candidates = files
    .filter((f) => !ignore.test(f.path) && manifest.test(f.path))
    .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
  const selected = candidates.slice(0, 10);
  let partial = data.truncated || candidates.length > selected.length;
  const modules: RepositoryMap["modules"] = [];
  for (let i = 0; i < selected.length; i += 3) {
    modules.push(
      ...(await Promise.all(
        selected.slice(i, i + 3).map(async (file) => {
          const path = file.path;
          if ((file.size ?? Infinity) <= 96000) {
            try {
              const blob = z
                .object({ encoding: z.literal("base64"), content: z.string() })
                .parse(await read("/git/blobs/" + file.sha, 160000));
              return {
                path,
                dependencies: detectLibraries(
                  path,
                  Buffer.from(blob.content, "base64").toString(),
                ),
              };
            } catch {
              partial = true;
            }
          } else partial = true;
          return { path, dependencies: [] };
        }),
      )),
    );
  }
  if (!modules.length) {
    const dirs = [
      ...new Set(
        files
          .filter((f) => !ignore.test(f.path) && !f.path.startsWith("."))
          .map((f) => f.path.split("/")[0]),
      ),
    ];
    partial ||= dirs.length > 10;
    for (const path of dirs.slice(0, 10))
      modules.push({ path, dependencies: [] });
  }
  if (!modules.length) throw new GitHubError(409);
  return { repo, tree: data.sha, files: files.length, partial, modules };
}

export function registerRepositoryMap(
  app: Express,
  { isAuthenticated }: CanvasRouteDependencies,
) {
  app.post(
    "/api/v1/github/map",
    isAuthenticated,
    csrfProtect,
    async (req, res) => {
      res.set("Cache-Control", "no-store");
      const body = z
        .object({
          repo: z.string().max(200),
          token: z
            .string()
            .regex(/^github_pat_[a-zA-Z0-9_]{20,240}$/)
            .optional(),
        })
        .safeParse(req.body);
      const repo = body.success && repositorySlug(body.data.repo);
      if (!repo || !body.success)
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Enter a GitHub repository and, if needed, a fine-grained access token.",
        );
      try {
        return res.json(await inspectRepository(repo, body.data.token));
      } catch (error) {
        const status = error instanceof GitHubError ? error.status : 0;
        if (status === 404 || status === 401)
          return fail(
            req,
            res,
            "NOT_FOUND",
            "Repository unavailable. Check its spelling and read access.",
          );
        if (status === 403 || status === 429)
          return fail(
            req,
            res,
            "RATE_LIMITED",
            "GitHub refused this request. Check token permissions or retry after the rate limit resets.",
          );
        if (status === 409 || status === 413)
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            status === 409
              ? "This repository has no files to map."
              : "This repository tree exceeds the 12 MB preview limit.",
          );
        return fail(
          req,
          res,
          "UPSTREAM_FAILED",
          "Could not reach GitHub. Try again in a moment.",
        );
      }
    },
  );
}
