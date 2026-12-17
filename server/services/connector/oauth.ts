import type { OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTokenError,
  InvalidScopeError,
  InvalidTargetError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { randomUUID } from "node:crypto";
import {
  db,
  hash,
  secret,
  required,
  resource,
  studio,
  transaction,
  check,
} from "./db";

const callbacks = new Map<string, string>();
for (const [name, list] of Object.entries(
  JSON.parse(required("CONNECTOR_CALLBACKS")) as Record<string, string[]>,
)) {
  for (const url of list) {
    const u = new URL(url);
    if (
      !["https:", "http:"].includes(u.protocol) ||
      u.hash ||
      u.username ||
      u.password ||
      u.href !== url ||
      (u.protocol !== "https:" &&
        !["localhost", "127.0.0.1"].includes(u.hostname))
    )
      throw Error("Invalid callback");
    callbacks.set(url, name);
  }
}
function validate(target?: URL, scopes?: string[]) {
  if (target && target.href !== resource.href)
    throw new InvalidTargetError("Invalid OAuth request");
  if (scopes?.some((s) => s !== "diagrams" && s !== "offline_access"))
    throw new InvalidScopeError("Invalid OAuth request");
}
async function exchange(
  clientId: string,
  value: string,
  kind: "code" | "refresh",
  redirect?: string,
) {
  const result = await transaction(async (sql) => {
    const {
      rows: [t],
    } = await sql.query(
      `select t.* from connector.tokens t join connector.grants g on g.id=t.grant_id
 where digest=$1 and client_id=$2 and kind=$3 and expires>now() and not revoked for update`,
      [hash(value), clientId, kind],
    );
    if (!t || (kind === "code" && redirect !== t.params.redirectUri))
      throw new InvalidGrantError("Invalid OAuth request");
    if (t.spent) {
      await sql.query("update connector.grants set revoked=true where id=$1", [
        t.grant_id,
      ]);
      return null;
    }
    await sql.query("update connector.tokens set spent=true where digest=$1", [
      t.digest,
    ]);
    const access = secret(),
      refresh = secret();
    await sql.query(
      `insert into connector.tokens(digest,grant_id,kind,expires) values
 ($1,$2,'access',now()+interval '15 minutes'),($3,$2,'refresh',now()+interval '30 days')`,
      [hash(access), t.grant_id, hash(refresh)],
    );
    return {
      access_token: access,
      token_type: "Bearer",
      scope: "diagrams",
      expires_in: 900,
      refresh_token: refresh,
    };
  });
  if (!result) throw new InvalidGrantError("Invalid OAuth request");
  return result;
}
export const oauth: OAuthServerProvider = {
  clientsStore: {
    async registerClient(raw) {
      const client = raw as OAuthClientInformationFull;
      if (
        !client.redirect_uris.length ||
        client.redirect_uris.some((uri) => !callbacks.has(uri))
      )
        throw new InvalidClientMetadataError("Unregistered redirect URI");
      client.client_id = randomUUID();
      await db.query("insert into connector.clients values ($1,$2)", [
        client.client_id,
        client,
      ]);
      return client;
    },
    async getClient(id) {
      return (
        await db.query("select metadata from connector.clients where id=$1", [
          id,
        ])
      ).rows[0]?.metadata;
    },
  },
  async authorize(client, params, res) {
    validate(params.resource, params.scopes);
    if (
      !client.redirect_uris.includes(params.redirectUri) ||
      !callbacks.has(params.redirectUri)
    )
      throw new InvalidGrantError("Invalid OAuth request");
    const request = secret();
    await db.query(
      "insert into connector.requests(digest,client_id,params) values($1,$2,$3)",
      [hash(request), client.client_id, params],
    );
    res.redirect(studio + "/settings?tab=connectors&request=" + request);
  },
  async challengeForAuthorizationCode(client, code) {
    const {
      rows: [t],
    } = await db.query(
      `select params from connector.tokens join connector.grants on grant_id=id where digest=$1 and client_id=$2 and kind='code' and expires>now() and not revoked and not spent`,
      [hash(code), client.client_id],
    );
    if (!t) throw new InvalidGrantError("Invalid OAuth request");
    return t.params.codeChallenge;
  },
  async exchangeAuthorizationCode(client, code, _verifier, redirect, target) {
    validate(target);
    return exchange(client.client_id, code, "code", redirect);
  },
  async exchangeRefreshToken(client, token, scopes, target) {
    validate(target, scopes);
    return exchange(client.client_id, token, "refresh");
  },
  async verifyAccessToken(token) {
    const {
      rows: [t],
    } = await db.query(
      `select id,client_id,expires from connector.tokens join connector.grants on grant_id=id where digest=$1 and kind='access' and expires>now() and not revoked and not spent`,
      [hash(token)],
    );
    if (!t) throw new InvalidTokenError("Invalid OAuth request");
    return {
      token,
      clientId: t.client_id,
      scopes: ["diagrams"],
      resource,
      expiresAt: Math.floor(t.expires.getTime() / 1000),
      extra: { grant: t.id },
    };
  },
  async revokeToken(client, request) {
    await db.query(
      "update connector.grants set revoked=true where client_id=$1 and id=(select grant_id from connector.tokens where digest=$2)",
      [client.client_id, hash(request.token)],
    );
  },
};
export async function consent(
  owner: string,
  request: string,
  decision?: "allow" | "deny",
) {
  return transaction(async (sql) => {
    const {
      rows: [row],
    } = await sql.query(
      "select * from connector.requests where digest=$1 and expires>now() for update",
      [hash(request)],
    );
    check(
      row,
      "This connection request expired. Start again in your assistant.",
    );
    const { redirectUri, state } = row.params;
    const assistant = callbacks.get(redirectUri);
    check(assistant);
    if (!decision) return { assistant };
    await sql.query("delete from connector.requests where digest=$1", [
      row.digest,
    ]);
    const url = new URL(redirectUri);
    if (state) url.searchParams.set("state", state);
    if (decision === "deny") url.searchParams.set("error", "access_denied");
    else {
      const id = randomUUID(),
        code = secret();
      await sql.query(
        "insert into connector.grants(id,owner_id,client_id,assistant) values($1,$2,$3,$4)",
        [id, owner, row.client_id, assistant],
      );
      await sql.query(
        "insert into connector.tokens(digest,grant_id,kind,expires,params) values($1,$2,'code',now()+interval '2 minutes',$3)",
        [hash(code), id, row.params],
      );
      url.searchParams.set("code", code);
    }
    return { redirect: url.href };
  });
}
