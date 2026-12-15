import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { Options } from "express-rate-limit";
import rateLimit from "express-rate-limit";
import express from "express";
import request from "supertest";
import { RedisRateLimitStore } from "@server/middleware/redis-rate-limit-store";
import { disconnectRedis, getRedis } from "@server/lib/redis";

it("shares an application-funded budget across independent server stores", async () => {
  const url = process.env.REPLAY_TEST_REDIS_URL;
  if (!url) throw Error("A disposable Redis URL is required");
  vi.stubEnv("REDIS_URL", url);
  const prefix = "test:ai-budget:" + randomUUID();
  const first = new RedisRateLimitStore(prefix, { failClosed: true });
  const second = new RedisRateLimitStore(prefix, { failClosed: true });
  first.init({ windowMs: 60000 } as Options);
  second.init({ windowMs: 60000 } as Options);
  try {
    const client = getRedis();
    if (!client) throw Error("Missing Redis client");
    await vi.waitFor(() => expect(client.status).toBe("ready"));
    const results = await Promise.all(
      Array.from({ length: 11 }, (_, i) =>
        (i % 2 ? first : second).increment("same-user"),
      ),
    );
    expect(results.map((row) => row.totalHits).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect((await second.increment("other-user")).totalHits).toBe(1);
    const makeServer = (store: RedisRateLimitStore) => {
      const app = express();
      app.use(
        rateLimit({
          windowMs: 60000,
          limit: 10,
          store,
          keyGenerator: () => "route-user",
        }),
      );
      app.get("/", (_req, res) => res.sendStatus(200));
      return app;
    };
    const servers = [makeServer(first), makeServer(second)];
    for (let i = 0; i < 10; i++)
      await request(servers[i % 2])
        .get("/")
        .expect(200);
    await request(servers[1]).get("/").expect(429);
    await first.resetKey("same-user");
    await second.resetKey("other-user");
    await first.resetKey("route-user");
  } finally {
    await first.shutdown();
    await second.shutdown();
    await disconnectRedis();
    vi.unstubAllEnvs();
  }
});
