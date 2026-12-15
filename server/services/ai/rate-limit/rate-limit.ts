import type { Request, Response, RequestHandler } from "express";
import { aiFreeTierLimiter } from "../../../middleware/rate-limit";
export { aiChatLimiter } from "../../../middleware/rate-limit";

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
          if (error)
            reject(
              error instanceof Error ? error : new Error("Rate limiter failed"),
            );
          else resolve(!res.headersSent && !res.destroyed);
        }),
      ).catch((error) => {
        cleanup();
        reject(
          error instanceof Error ? error : new Error("Rate limiter failed"),
        );
      });
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error("Rate limiter failed"));
    }
  });
}
