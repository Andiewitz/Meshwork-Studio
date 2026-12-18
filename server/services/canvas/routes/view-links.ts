import { randomBytes, createHash } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { csrfProtect } from "../../../auth";
import { getRedis } from "@server/lib/redis";
import { getRouteParamId } from "@server/lib/workspace-access";
import { fail } from "@server/lib/error-envelope";
import { getWorkspaceSummary } from "@services/workspace/public";
import { canvasStorage } from "../db/storage";
import type { CanvasRouteDependencies } from "../dependencies";
import { publicDiagram } from "../public-diagram";

const active = (id: string) => "view:project:" + id;
const lookup = (hash: string) => "view:token:" + hash;
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const path = "/api/v1/workspaces/:id/view-link";
interface Grant {
  hash: string;
  owner: string;
  expiresAt: number;
}

export function registerViewLinks(
  app: Express,
  context: CanvasRouteDependencies,
) {
  const manage = async (req: Request, res: Response) => {
    const id = getRouteParamId(req);
    const owner = req.user?.id;
    if (!owner) return fail(req, res, "FORBIDDEN", "Sign in to manage links.");
    if ((await getWorkspaceSummary(context.workspaces, id))?.userId !== owner)
      return fail(
        req,
        res,
        "FORBIDDEN",
        "Only the project owner can manage links.",
      );
    const redis = getRedis();
    if (!redis)
      return fail(
        req,
        res,
        "SERVICE_UNAVAILABLE",
        "Link storage is unavailable.",
      );
    if (req.method === "GET") {
      const grant = JSON.parse(
        (await redis.get(active(id))) ?? "null",
      ) as Grant | null;
      return res.json({
        expiresAt:
          grant?.owner === owner && grant.expiresAt > Date.now()
            ? grant.expiresAt
            : null,
      });
    }
    if (req.method === "DELETE") {
      await redis.del(active(id));
      return res.status(204).end();
    }
    const ttl = (req.body as { hours?: unknown } | undefined)?.hours;
    if (typeof ttl !== "number" || ![1, 24, 168].includes(ttl))
      return fail(
        req,
        res,
        "VALIDATION_FAILED",
        "Choose 1 hour, 24 hours or 7 days.",
      );
    const token = randomBytes(16).toString("base64url");
    const hash = digest(token);
    const expiresAt = Date.now() + ttl * 3600000;
    // The reverse index expires independently. Only the active digest grants access.
    await redis.set(lookup(hash), id, "EX", ttl * 3600);
    await redis.set(
      active(id),
      JSON.stringify({ hash, owner, expiresAt }),
      "EX",
      ttl * 3600,
    );
    return res.status(201).json({ token, expiresAt });
  };
  const privateResponse = (
    _req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    res.set({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    });
    next();
  };
  app.get(path, privateResponse, context.isAuthenticated, manage);
  app.post(path, privateResponse, context.isAuthenticated, csrfProtect, manage);
  app.delete(
    path,
    privateResponse,
    context.isAuthenticated,
    csrfProtect,
    manage,
  );

  // Read only. A URL fragment and POST body keep bearer credentials out of access logs.
  app.post("/api/v1/view-diagram", privateResponse, async (req, res) => {
    const missing = () =>
      fail(req, res, "NOT_FOUND", "This link has expired or is unavailable.");
    const token = (req.body as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(token))
      return missing();
    const redis = getRedis();
    if (!redis)
      return fail(
        req,
        res,
        "SERVICE_UNAVAILABLE",
        "Link storage is unavailable.",
      );
    const hash = digest(token);
    const id = await redis.get(lookup(hash));
    if (!id) return missing();
    const raw = await redis.get(active(id));
    if (!raw) return missing();
    const grant = JSON.parse(raw) as Grant;
    if (grant.hash !== hash || grant.expiresAt <= Date.now()) return missing();
    const workspace = await getWorkspaceSummary(context.workspaces, id);
    if (workspace?.userId !== grant.owner) return missing();
    const graph = publicDiagram(await canvasStorage.getCanvas(id));
    if (grant.expiresAt <= Date.now() || (await redis.get(active(id))) !== raw)
      return missing();
    return res.json({ ...graph, expiresAt: grant.expiresAt });
  });
}
