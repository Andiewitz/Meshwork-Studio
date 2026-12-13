import type { Request, Response, RequestHandler } from "express";
import { aiFreeTierLimiter } from "../../../middleware/rateLimit";
export { aiChatLimiter } from "../../../middleware/rateLimit";

// Rate limit middleware may terminate the response without calling next.
export function allowFunding(
  req: Request,
  res: Response,
  source: "byok" | "fallback",
  limit: RequestHandler = aiFreeTierLimiter,
) {
  if (source === "byok") return Promise.resolve(true);
  return new Promise<boolean>((resolve, reject) => {
    function cleanup() {
      res.off("finish", done);
      res.off("close", done);
    }
    function done() {
      cleanup();
      resolve(false);
    }
    res.once("finish", done);
    res.once("close", done);
    try {
      Promise.resolve(
        limit(req, res, (error) => {
          cleanup();
          if (error) reject(error);
          else resolve(!res.headersSent && !res.destroyed);
        }),
      ).catch((error) => {
        cleanup();
        reject(error);
      });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
