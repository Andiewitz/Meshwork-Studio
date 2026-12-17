import { describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { MemoryStore } from "express-rate-limit";
import { requestIdMiddleware } from "@server/middleware/request-id";
import { createAiChatLimiter } from "@server/middleware/rate-limit";

describe("configured AI chat limiter", () => {
  it("allows the configured budget, returns a stable 429, and isolates IPs", async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use(requestIdMiddleware);
    app.use(
      createAiChatLimiter({
        max: 2,
        windowMs: 60_000,
        store: new MemoryStore(),
        skipInTest: false,
      }),
    );
    app.get("/chat", (_req, res) => res.sendStatus(200));

    const sameIp = (ip: string) =>
      request(app).get("/chat").set("X-Forwarded-For", ip);
    await sameIp("198.51.100.10").expect(200);
    await sameIp("198.51.100.10").expect(200);
    const limited = await sameIp("198.51.100.10");
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");
    expect(limited.body.requestId).toMatch(/^req-[0-9a-f]{24}$/);
    await sameIp("198.51.100.11").expect(200);
  });
});
