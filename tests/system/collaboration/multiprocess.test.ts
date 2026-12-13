import { fork, type ChildProcess } from "node:child_process";
import { createHash, generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { once } from "node:events";
import WebSocket from "ws";
import { expect, it } from "vitest";
import Redis from "ioredis";

it("delivers edits between separate processes and all tabs of the same user", async () => {
  const redis = process.env.REPLAY_TEST_REDIS_URL;
  if (!redis) throw Error("A disposable Redis URL is required");
  const keys = generateKeyPairSync("ed25519");
  const publicKey = keys.publicKey
    .export({ format: "der", type: "spki" })
    .subarray(-32)
    .toString("base64");
  const children: ChildProcess[] = [];
  const sockets: WebSocket[] = [];
  const start = async () => {
    const child = fork("tests/system/collaboration/fixtures/server.ts", [], {
      execArgv: ["--import", "tsx"],
      env: {
        ...process.env,
        REDIS_URL: redis,
        AUTH_ASSERTION_PUBLIC_KEY: publicKey,
      },
      silent: true,
    });
    children.push(child);
    const [message] = (await once(child, "message")) as [{ port: number }];
    return message.port;
  };
  const token = (user: string) => {
    const payload = Buffer.from(
      JSON.stringify({
        sub: user,
        sid: user,
        adm: false,
        exp: Math.floor(Date.now() / 1000) + 240,
      }),
    );
    return `v1.${payload.toString("base64url")}.${sign(null, payload, keys.privateKey).toString("base64url")}`;
  };
  const next = (socket: WebSocket, type: string) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off("message", listener);
        reject(Error("Timed out waiting for " + type));
      }, 5000);
      const listener = (data: WebSocket.RawData) => {
        const message = JSON.parse(data.toString());
        if (message.type === type) {
          clearTimeout(timer);
          socket.off("message", listener);
          resolve(message);
        }
      };
      socket.on("message", listener);
    });
  const join = async (port: number, user: string, room: string) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Cookie: `meshwork_assertion=${token(user)}` },
    });
    sockets.push(socket);
    await once(socket, "open");
    const presence = next(socket, "presence");
    socket.send(JSON.stringify({ type: "join", workspaceId: room }));
    const snapshot = await presence;
    return { socket, snapshot };
  };
  try {
    const [a, b] = await Promise.all([start(), start()]);
    const room = "multiprocess-" + randomUUID();
    const first = (await join(a, "alice", room)).socket;
    const bob = await join(b, "bob", room);
    const other = bob.socket;
    expect(
      (bob.snapshot.users as { userId: string }[]).map((user) => user.userId),
    ).toContain("alice");
    const alice = await join(b, "alice", room);
    const second = alice.socket;
    expect(
      (alice.snapshot.users as { userId: string }[])
        .map((user) => user.userId)
        .sort(),
    ).toEqual(["alice", "bob"]);
    // Allow the Redis subscription acknowledgement to arrive before publishing.
    await new Promise((resolve) => setTimeout(resolve, 250));
    const received = [next(other, "node-move"), next(second, "node-move")];
    first.send(
      JSON.stringify({ type: "node-move", nodeId: "n", nodeX: 17, nodeY: 5 }),
    );
    for (const message of await Promise.all(received))
      expect(message.nodeX).toBe(17);
    const departures: string[] = [];
    other.on("message", (raw) => {
      const event = JSON.parse(raw.toString());
      if (event.type === "left") departures.push(event.userId);
    });
    first.close();
    await once(first, "close");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(departures).not.toContain("alice");
    const stillReceiving = next(second, "node-move");
    other.send(
      JSON.stringify({ type: "node-move", nodeId: "n", nodeX: 18, nodeY: 5 }),
    );
    expect((await stillReceiving).nodeX).toBe(18);
    const left = next(other, "left");
    second.close();
    expect((await left).userId).toBe("alice");
    const joined = next(other, "joined");
    await join(a, "charlie", room);
    expect((await joined).userId).toBe("charlie");
    // Simulate a process crash, then advance only its lease to expiration.
    children[0].kill("SIGKILL");
    await once(children[0], "exit");
    const redisClient = new Redis(redis);
    try {
      const key =
        "presence:room:" + createHash("sha256").update(room).digest("hex");
      const member = (await redisClient.zrange(key, 0, -1)).find(
        (value) => JSON.parse(value).userId === "charlie",
      );
      expect(member).toBeDefined();
      const expired = next(other, "left");
      await redisClient.zadd(key, 0, member!);
      expect((await expired).userId).toBe("charlie");
    } finally {
      await redisClient.quit();
    }
  } finally {
    for (const socket of sockets) socket.terminate();
    for (const child of children) child.kill();
    await Promise.all(
      children.map((child) =>
        child.exitCode === null && child.signalCode === null
          ? once(child, "exit")
          : Promise.resolve(),
      ),
    );
  }
}, 30000);
