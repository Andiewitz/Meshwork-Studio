import { request as httpsRequest } from "node:https";
import "dotenv/config";
import "./lib/zodLegacyErrors";
import { logger, createChildLogger } from "./lib/logger";
import { coreReady } from "./lib/readiness";
import { drainApplication } from "./lib/drain";
const log = createChildLogger("server");
log.info("Starting initialization phase 0...");

import express, { type Request, Response, NextFunction } from "express";
import {
  db as workspaceDb,
  pool as workspacePool,
} from "./services/workspace/db/connection";
import { sql } from "drizzle-orm";
import {
  registerRoutes,
  canvasReady,
  shutdownRouteResources,
  shutdownCollaboration,
  shutdownCanvas,
  shutdownTeam,
} from "./routes";
import { serveStatic } from "./static";
import { createServer, request as httpRequest } from "http";
import { requireAuth } from "./auth";
import { WorkspaceService } from "@services/workspace";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { requestIdMiddleware } from "./middleware/requestId";
import { fail, failStatus } from "./lib/errorEnvelope";
import { apiErrorHandler, apiNotFoundHandler } from "./middleware/errorHandler";
import { JSON_BODY_LIMIT } from "./lib/bodyLimits";
import { logTraceback } from "./lib/traceback";
import { disconnectRedis, isRedisAvailable } from "./lib/redis";
import { metricsMiddleware } from "./middleware/metricsMiddleware";
import { startMetricsServer } from "./lib/metricsServer";
import path from "path";
import { fileURLToPath } from "url";

const moduleDir =
  typeof __dirname === "string"
    ? __dirname
    : typeof import.meta !== "undefined" && import.meta.url
      ? path.dirname(fileURLToPath(import.meta.url))
      : process.cwd();
import fs from "fs";

let isAppReady = false;
let isShuttingDown = false;
let metricsServer: import("http").Server | undefined;

const app = express();
const httpServer = createServer(app);

async function closeHttpServer(): Promise<void> {
  await new Promise<void>((resolve) => {
    httpServer.close((err) => {
      if (
        err &&
        (err as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
      ) {
        log.warn({ err }, "HTTP server did not close cleanly");
      }
      resolve();
    });
  });
}

async function shutdown(reason: string, exitCode: number): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  isAppReady = false;
  log.info({ reason }, "Starting graceful shutdown");
  const forceTimer = setTimeout(() => {
    log.error({ reason }, "Graceful shutdown timed out");
    process.exit(exitCode || 1);
  }, 15_000);
  forceTimer.unref();
  const closeMetrics = async () => {
    if (!metricsServer) return;
    const server = metricsServer;
    metricsServer = undefined;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  const results = await drainApplication(
    [
      closeHttpServer,
      () => WorkspaceService.shutdown(),
      shutdownCollaboration,
      closeMetrics,
    ],
    [
      shutdownRouteResources,
      disconnectRedis,
      () => workspacePool.end(),
      shutdownTeam,
      shutdownCanvas,
    ],
  );
  const failures = results.filter((result) => result.status === "rejected");
  if (failures.length) {
    log.error({ failures }, "Some resources did not shut down cleanly");
    exitCode = 1;
  }
  log.info({ reason }, "Graceful shutdown complete");
  process.exit(exitCode);
}

process.once("SIGTERM", () => void shutdown("SIGTERM", 0));
process.once("SIGINT", () => void shutdown("SIGINT", 0));
process.once("uncaughtException", (err) => {
  log.fatal({ err }, "Uncaught exception");
  void shutdown("uncaughtException", 1);
});
process.once("unhandledRejection", (reason) => {
  log.fatal({ err: reason }, "Unhandled rejection");
  void shutdown("unhandledRejection", 1);
});

// SECURITY: Trust the NGINX reverse proxy so rate limiting works per user IP, not proxy IP
app.set("trust proxy", 1);

// Traceability: mint/adopt a request ID first so every log line and error
// body downstream can carry it. See server/middleware/requestId.ts.
app.use(requestIdMiddleware);
app.use((req, res, next) => {
  if (isShuttingDown && req.path !== "/live" && req.path !== "/ready") {
    return fail(req, res, "SERVICE_UNAVAILABLE", "Server is shutting down");
  }
  next();
});

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

// CORS / CSP need frontendUrl — declare it first
const frontendUrl =
  process.env.FRONTEND_URL ||
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");

// SECURITY: Add security headers with CSP for external resources
const cspConfig = {
  directives: {
    ...helmet.contentSecurityPolicy.getDefaultDirectives(),
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      "https://www.google.com",
      "https://www.gstatic.com",
      "https://cdn.jsdelivr.net",
    ],
    "frame-src": [
      "'self'",
      "https://www.google.com",
      "https://recaptcha.google.com",
    ],
    "connect-src": [
      "'self'",
      frontendUrl,
      "https://www.google.com",
      "https://www.gstatic.com",
    ],
    "img-src": [
      "'self'",
      "data:",
      "https://www.gstatic.com",
      "https://*.googleusercontent.com",
      "https://lh3.googleusercontent.com",
      "https://lh4.googleusercontent.com",
      "https://lh5.googleusercontent.com",
    ],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
  },
};

if (process.env.NODE_ENV === "production") {
  app.use(
    helmet({
      contentSecurityPolicy: cspConfig,
    }),
  );
} else {
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...cspConfig.directives,
          "script-src": [
            "'self'",
            "'unsafe-inline'",
            "localhost",
            "https://www.google.com",
            "https://www.gstatic.com",
          ],
          "connect-src": [
            "'self'",
            "localhost:*",
            "ws://localhost:*",
            "https://www.google.com",
            "https://www.gstatic.com",
          ],
        },
      },
    }),
  );
}

// CORS configuration (for all environments)
if (frontendUrl) {
  app.use(
    cors({
      origin: frontendUrl,
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-CSRF-Token",
        "X-Request-Id",
      ],
    }),
  );
} else if (process.env.NODE_ENV !== "production") {
  app.use(cors({ origin: true, credentials: true }));
}

// API Versioning Compatibility Layer
app.use((req, res, next) => {
  if (req.url.startsWith("/api/") && !req.url.startsWith("/api/v1/")) {
    req.url = req.url.replace("/api/", "/api/v1/");
  }
  next();
});

// DEV ONLY: proxy the Go auth service surface. In production NGINX routes
// these paths straight to :8081 and Express never sees them; locally there
// is no NGINX, so mirror that split here. Registered BEFORE body parsers so
// requests stream through untouched (cookies + raw body preserved).
if (process.env.NODE_ENV !== "production") {
  const upstreamUrl = new URL(
    process.env.AUTH_SERVICE_URL || "http://127.0.0.1:8081",
  );
  const AUTH_UPSTREAM_HOST = process.env.AUTH_DEV_HOST || upstreamUrl.hostname;
  const AUTH_UPSTREAM_PORT =
    process.env.AUTH_DEV_PORT ||
    upstreamUrl.port ||
    (upstreamUrl.protocol === "https:" ? "443" : "80");
  app.use((req, res, next) => {
    if (!/^\/api\/v1\/(auth|user)\//.test(req.url)) return next();

    const upstream = (
      upstreamUrl.protocol === "https:" ? httpsRequest : httpRequest
    )(
      {
        host: AUTH_UPSTREAM_HOST,
        port: AUTH_UPSTREAM_PORT,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: `${AUTH_UPSTREAM_HOST}:${AUTH_UPSTREAM_PORT}`,
        },
      },
      (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.on("error", () => {
      fail(
        req,
        res,
        "AUTH_SERVICE_UNAVAILABLE",
        "Auth service is not running. Start it with: make -C server/services/auth run",
      );
    });
    req.pipe(upstream);
  });
}

// SECURITY: Add request size limits to prevent DoS.
// Single source of truth — the 413 message in the global error handler
// derives its "under X" wording from server/lib/bodyLimits.ts.
app.use(
  express.json({
    limit: JSON_BODY_LIMIT,
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: JSON_BODY_LIMIT }));

// Prometheus metrics middleware
app.use(metricsMiddleware);

// SECURITY: CSRF Protection - Setup cookie parser before CSRF middleware
app.use(cookieParser());

// Note: CSRF protection is applied per-route in auth routes,
// not globally, because it needs session middleware to be initialized first.
// Session middleware is initialized by setupAuth() in registerRoutes()

async function dependencyChecks() {
  const checks = { postgres: false, redis: false };
  try {
    await workspaceDb.execute(sql`SELECT 1`);
    checks.postgres = true;
  } catch (err) {
    logTraceback(log, "Postgres health check failed", err);
  }
  checks.redis = await isRedisAvailable();
  return checks;
}

// Liveness intentionally makes no downstream call; readiness is below.
app.get("/live", (_req, res) => {
  res.status(200).json({ status: "live" });
});

// Real Health Check endpoint
app.get(["/health", "/healthz"], async (_req, res) => {
  try {
    const checks = await dependencyChecks();

    const isHealthy =
      checks.postgres && (!process.env.REDIS_URL || checks.redis);
    const status = isHealthy ? "healthy" : "degraded";
    const statusCode = isHealthy ? 200 : 503;

    res.status(statusCode).json({
      status,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      checks,
    });
  } catch (err) {
    logTraceback(log, "Health check endpoint error", err, {
      requestId: _req.requestId ?? "unscoped",
    });
    res.status(500).json({
      status: "error",
      message: "Internal health check error",
      code: "INTERNAL",
      requestId: _req.requestId ?? "unscoped",
    });
  }
});

// Readiness Probe
app.get("/ready", async (_req, res) => {
  const checks = await dependencyChecks();
  const ready = await coreReady({
    started: isAppReady,
    postgres: checks.postgres,
    redisRequired: Boolean(process.env.REDIS_URL),
    redis: checks.redis,
    canvas: canvasReady,
  });
  if (ready) {
    res
      .status(200)
      .json({ status: "ready", timestamp: new Date().toISOString(), checks });
  } else {
    res.status(503).json({ status: "not_ready", checks });
  }
});

// Prometheus exposition lives ONLY on a loopback listener
// (server/lib/metricsServer.ts). There is deliberately no /metrics route on
// the public app and no bearer token anywhere: binding to 127.0.0.1 IS the
// access control, and SSH (`-L 9090:127.0.0.1:9090`) is the only path in.
// No secret to leak, no misconfiguration mode that exposes it.

// Admin dashboard: session-authenticated admin users only. The old
// secret-in-URL gate leaked via logs/history/Referer and had no authz.
// Production serves the bundled copy (build.ts copies it to dist/);
// local dev (tsx) falls back to the source file so /admin works pre-build.
const adminHtmlPath = fs.existsSync(path.resolve(moduleDir, "admin.html"))
  ? path.resolve(moduleDir, "admin.html")
  : path.resolve(moduleDir, "public/admin/index.html");
app.get("/admin", requireAuth, (_req, res) => {
  const user = (_req as { user?: { isAdmin?: boolean } }).user;
  if (!user?.isAdmin) {
    return failStatus(_req, res, 404, "Not Found", { code: "NOT_FOUND" });
  }
  try {
    if (fs.existsSync(adminHtmlPath)) {
      res.type("html").send(fs.readFileSync(adminHtmlPath, "utf-8"));
    } else {
      failStatus(_req, res, 404, "Admin dashboard not found", {
        code: "NOT_FOUND",
      });
    }
  } catch (err) {
    logTraceback(log, "Admin dashboard load failed", err, {
      requestId: _req.requestId ?? "unscoped",
    });
    failStatus(_req, res, 500, "Error loading dashboard", {
      code: "INTERNAL",
    });
  }
});

(async () => {
  const port = parseInt(process.env.PORT || "5000", 10);

  try {
    // Database schema is owned per-service: server/services/<svc>/db/migrations
    // is applied by each service during registerRoutes. Nothing here.

    log.info("Starting module initialization...");
    await registerRoutes(httpServer, app);
    if (isShuttingDown) return;
    log.info("All modules initialized successfully");

    // Unmatched API paths must never fall through to the SPA shell: a client
    // asking for a typoed endpoint gets JSON 404, not 200 text/html.
    app.use("/api", apiNotFoundHandler);

    // Importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    if (process.env.NODE_ENV !== "production") {
      const { setupVite } = await import("./vite");
      await setupVite(httpServer, app);
    }

    // Global error boundary — MUST be registered AFTER all routes (and after
    // Vite in dev so its middleware errors are caught too). It normalizes
    // middleware/body-parser/driver failures into the same envelope every
    // route writes. See server/middleware/errorHandler.ts.
    app.use(apiErrorHandler);

    // Serve static files LAST so the SPA catch-all doesn't swallow API routes.
    if (process.env.NODE_ENV === "production") {
      log.info("Serving static frontend files from /public");
      serveStatic(app);
    }

    await new Promise<void>((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(port, "0.0.0.0", () => {
        httpServer.off("error", reject);
        resolve();
      });
    });
    metricsServer = startMetricsServer();
    isAppReady = true;
    log.info(`Server fully ready and serving on port ${port}`);
  } catch (error) {
    log.fatal({ err: error }, "CRITICAL FAILURE DURING SERVER INITIALIZATION");
    await shutdown("initialization failure", 1);
  }
})();
