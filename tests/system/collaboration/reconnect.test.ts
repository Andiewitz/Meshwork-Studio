import { it, expect, vi } from "vitest";
import { createServer, connect, type Socket } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import {
  getRedis,
  createRedisClient,
  isRedisAvailable,
  disconnectRedis,
} from "@server/lib/redis";

it("recovers Redis and an active subscription after late startup and a long gap", async () => {
  const source = new URL(process.env.REPLAY_TEST_REDIS_URL!);
  const sockets = new Set<Socket>();
  let online = false;
  const proxy = createServer((socket) => {
    if (!online) {
      socket.destroy();
      return;
    }
    const target = connect(Number(source.port) || 6379, source.hostname);
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      target.destroy();
    });
    target.on("close", () => socket.destroy());
    target.on("error", () => socket.destroy());
    socket.on("error", () => target.destroy());
    socket.pipe(target).pipe(socket);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string")
    throw Error("Missing proxy port");
  const url = new URL(source);
  url.hostname = "127.0.0.1";
  url.port = String(address.port);
  vi.stubEnv("REDIS_URL", url.href);
  try {
    const pub = getRedis()!,
      sub = createRedisClient()!;
    await pause(200);
    expect(await isRedisAvailable()).toBe(false);
    online = true;
    await vi.waitFor(
      () => expect([pub.status, sub.status]).toEqual(["ready", "ready"]),
      { timeout: 10000 },
    );
    const channel = "fixture:" + randomUUID();
    await sub.subscribe(channel);
    online = false;
    for (const socket of sockets) socket.destroy();
    await pause(4200);
    expect(await isRedisAvailable()).toBe(false);
    online = true;
    await vi.waitFor(
      () => expect([pub.status, sub.status]).toEqual(["ready", "ready"]),
      { timeout: 12000 },
    );
    expect(await isRedisAvailable()).toBe(true);
    const messages: string[] = [];
    sub.on("message", (_, message) => messages.push(message));
    await vi.waitFor(async () =>
      expect(await pub.pubsub("NUMSUB", channel)).toEqual([channel, 1]),
    );
    await pub.publish(channel, "restored");
    await vi.waitFor(() => expect(messages).toEqual(["restored"]));
  } finally {
    await disconnectRedis();
    for (const socket of sockets) socket.destroy();
    proxy.close();
    vi.unstubAllEnvs();
  }
}, 40000);
