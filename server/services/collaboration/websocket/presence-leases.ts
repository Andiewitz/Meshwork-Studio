import { createHash } from "node:crypto";
import type { Redis } from "ioredis";

export interface PresenceMember {
  connectionId: string;
  userId: string;
  name: string;
  color: string;
}

// Redis time avoids differences between server clocks. Expired process leases
// disappear on the next refresh. The key itself expires after the last refresh.
const REFRESH = `
local now = redis.call('TIME')
local ms = now[1] * 1000 + math.floor(now[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ms)
if ARGV[1] ~= '' then redis.call('ZREM', KEYS[1], ARGV[1]) end
for i=2,#ARGV do redis.call('ZADD', KEYS[1], ms + 30000, ARGV[i]) end
redis.call('PEXPIRE', KEYS[1], 35000)
return redis.call('ZRANGE', KEYS[1], 0, -1)
`;

export async function refreshPresence(
  redis: Pick<Redis, "eval">,
  workspaceId: string,
  members: PresenceMember[],
  removed?: PresenceMember,
): Promise<PresenceMember[]> {
  const key =
    "presence:room:" + createHash("sha256").update(workspaceId).digest("hex");
  const values = await redis.eval(
    REFRESH,
    1,
    key,
    removed ? JSON.stringify(removed) : "",
    ...members.map((member) => JSON.stringify(member)),
  );
  if (!Array.isArray(values)) throw Error("Invalid presence response");
  return values.map((value) => {
    const member = JSON.parse(String(value)) as PresenceMember;
    if (!member.connectionId || !member.userId || !member.name || !member.color)
      throw Error("Invalid presence member");
    return member;
  });
}
