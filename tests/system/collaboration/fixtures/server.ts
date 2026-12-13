import http from "node:http";
import { initAuth } from "@server/auth";
import { initializeWebSocket } from "@services/collaboration/websocket/presence";
import { getRedis } from "@server/lib/redis";

initAuth();
const redis = getRedis();
if (redis && redis.status !== "ready") {
  await new Promise<void>((resolve, reject) => {
    redis.once("ready", resolve);
    redis.once("error", reject);
  });
}
const server = http.createServer();
initializeWebSocket(server, {
  canAccessWorkspace: async () => true,
  canAccessMany: async (_workspace, ids) => new Set(ids),
  getWorkspaceRole: async () => "workspace-owner",
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    process.send?.({ port: address.port });
});
