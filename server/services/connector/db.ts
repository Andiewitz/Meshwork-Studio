import pg from "pg";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function required(name: string) {
  const value = process.env[name];
  if (!value) throw Error("Missing " + name);
  return value;
}
export function origin(name: string) {
  const u = new URL(required(name));
  if (
    u.origin !== required(name) ||
    (u.protocol !== "https:" &&
      !(
        u.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(u.hostname)
      ))
  )
    throw Error("Invalid public origin " + name);
  return u.origin;
}
export const issuer = origin("CONNECTOR_ORIGIN"),
  studio = origin("STUDIO_ORIGIN");
export const resource = new URL("/mcp", issuer);
export const bridgeKey = required("CONNECTOR_INTERNAL_KEY");
if (bridgeKey.length < 32) throw Error("Use a strong connector key");
export const db = new pg.Pool({
  connectionString: required("CONNECTOR_DATABASE_URL"),
  connectionTimeoutMillis: 4000,
  statement_timeout: 10000,
});
db.on("error", () => console.error("Connector database unavailable"));
export const secret = () => randomBytes(32).toString("base64url");
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const trusted = (value: string) =>
  timingSafeEqual(Buffer.from(hash(value)), Buffer.from(hash(bridgeKey)));
export class Problem extends Error {}
export function check(
  condition: unknown,
  message = "Access denied",
): asserts condition {
  if (!condition) throw new Problem(message);
}
export async function transaction<T>(
  run: (client: pg.PoolClient) => Promise<T>,
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export async function cleanup() {
  await db.query(`DELETE FROM connector.requests WHERE expires<now();
 DELETE FROM connector.tokens WHERE expires<now();
 UPDATE connector.changes SET status='rejected' WHERE status='pending' AND grant_id in (SELECT id FROM connector.grants WHERE revoked);
 UPDATE connector.changes SET status='expired' WHERE status='pending' AND created<now()-interval '24 hours';
 UPDATE connector.changes SET before_doc=null,after_doc=null WHERE created<now()-interval '30 days' AND before_doc IS NOT NULL;`);
}
