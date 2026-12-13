import { fork, type ChildProcess } from "node:child_process";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { once } from "node:events";
import WebSocket from "ws";
import { expect, it } from "vitest";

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
    await presence;
    return socket;
  };
  try {
    const [a, b] = await Promise.all([start(), start()]);
    const room = "multiprocess-" + randomUUID();
    const first = await join(a, "alice", room);
    const other = await join(b, "bob", room);
    const second = await join(b, "alice", room);
    // Allow the Redis subscription acknowledgement to arrive before publishing.
    await new Promise((resolve) => setTimeout(resolve, 250));
    const received = [next(other, "node-move"), next(second, "node-move")];
    first.send(
      JSON.stringify({ type: "node-move", nodeId: "n", nodeX: 17, nodeY: 5 }),
    );
    for (const message of await Promise.all(received))
      expect(message.nodeX).toBe(17);
    first.close();
    await once(first, "close");
    const stillReceiving = next(second, "node-move");
    other.send(
      JSON.stringify({ type: "node-move", nodeId: "n", nodeX: 18, nodeY: 5 }),
    );
    expect((await stillReceiving).nodeX).toBe(18);
  } finally {
    for (const socket of sockets) socket.terminate();
    for (const child of children) child.kill();
    await Promise.all(
      children.map((child) =>
        child.exitCode === null ? once(child, "exit") : Promise.resolve(),
      ),
    );
  }
}, 30000);
