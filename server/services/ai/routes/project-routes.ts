import { artifactPublication } from "../evidence/artifact";
import { research } from "../research";
import { BudgetExceeded, ToolFailure } from "../run-loop";
import { resolveProviderForRequest } from "../resolver";
import { createGeminiChatCompletion } from "../providers/gemini";
import { allowFunding } from "../rate-limit/rate-limit";
import { searchEvidence, querySchema } from "../evidence/search";
import { traceFlow, traversal } from "../../../../diagram/trace";
import type { Router, Request, Response } from "express";
import { z } from "zod";
import { csrfProtect } from "../../../auth";
import { fail } from "@server/lib/error-envelope";
import type { AIRouteDependencies } from "../dependencies";
import { aiChatLimiter } from "../rate-limit/rate-limit";
import { publication, UnsafeSource } from "../evidence/store";
import {
  resolveWorkspaceRun,
  RunConflict,
  RunDenied,
  workspaceRunRequest,
} from "../run-access";

export type Run = Awaited<ReturnType<typeof resolveWorkspaceRun>>;
export function registerProjectRoutes(
  router: Router,
  context: AIRouteDependencies,
) {
  const route = <T extends z.ZodType>(
    path: string,
    schema: T,
    handler: (args: {
      run: Run;
      input: z.infer<T>;
      check: () => Promise<Run>;
      req: Request;
      res: Response;
    }) => Promise<unknown>,
  ) => {
    router.post(
      "/workspaces/:workspaceId/" + path,
      context.isAuthenticated,
      csrfProtect,
      aiChatLimiter,
      async (req, res) => {
        res.set("Cache-Control", "no-store");
        const ws = req.params.workspaceId,
          user = req.user?.id;
        if (
          !context.runs ||
          !context.evidence ||
          process.env.CLEO_RETRIEVAL !== "1"
        )
          return fail(
            req,
            res,
            "AI_UNAVAILABLE",
            "Project retrieval is disabled.",
          );
        const parsed = schema.safeParse(req.body);
        if (
          !user ||
          typeof ws !== "string" ||
          !/^[\w-]{1,128}$/.test(ws) ||
          !parsed.success
        )
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            "Check the project request.",
          );
        const request = workspaceRunRequest.safeParse(
          (parsed.data as { run: unknown }).run,
        );
        if (!request.success)
          return fail(req, res, "VALIDATION_FAILED", "Invalid run context.");
        try {
          const resolve = () =>
            resolveWorkspaceRun(context.runs!, ws, user, request.data);
          const run = await resolve();
          const check = async () => {
            const fresh = await resolve();
            if (fresh.role !== run.role || fresh.epoch !== run.epoch)
              throw new RunDenied();
            return fresh;
          };
          const data = await handler({
            run,
            input: parsed.data,
            check,
            req,
            res,
          });
          if (res.headersSent || res.destroyed) return;
          await check();
          res.json(data);
        } catch (error) {
          if (res.headersSent || res.destroyed) return;
          if (error instanceof BudgetExceeded)
            return fail(
              req,
              res,
              "RATE_LIMITED",
              "Cleo reached the run budget. Narrow the request.",
            );
          if (error instanceof ToolFailure)
            return fail(
              req,
              res,
              "UNPROCESSABLE_ENTITY",
              "The proposal failed validation. No changes were made.",
            );
          if (error instanceof RunDenied)
            return fail(
              req,
              res,
              "FORBIDDEN",
              "Project or source access denied.",
            );
          if (error instanceof RunConflict)
            return fail(
              req,
              res,
              "CONFLICT",
              "Reload the canvas and sources before retrying.",
            );
          if (error instanceof UnsafeSource)
            return fail(
              req,
              res,
              "VALIDATION_FAILED",
              "Choose a smaller, reviewed source without credentials or generated content.",
            );
          return fail(
            req,
            res,
            "SERVICE_UNAVAILABLE",
            "Project service unavailable. Try again.",
          );
        }
      },
    );
  };
  const run = workspaceRunRequest;
  route("sources/list", z.strictObject({ run }), async ({ run }) => ({
    owner: run.role === "owner",
    sources: await context.evidence!.list(run.workspaceId),
  }));
  route(
    "sources/publish",
    z.strictObject({ run, source: publication }),
    async ({ run, input, check }) => {
      if (run.role !== "owner" || run.input.sources.length)
        throw new RunDenied();
      return context.evidence!.publish(
        run.workspaceId,
        run.userId,
        input.source,
        async () => {
          await check();
        },
      );
    },
  );
  route(
    "sources/promote",
    z.strictObject({ run, expectedRevision: z.string().max(128).nullable() }),
    async ({ run, input, check }) => {
      const [ref] = run.input.sources;
      if (
        run.role !== "owner" ||
        run.input.sources.length !== 1 ||
        ref.kind !== "artifact"
      )
        throw new RunDenied();
      const pinned = await context.runs!.artifact?.(
        run.workspaceId,
        ref.id,
        ref.revision,
      );
      if (!pinned || pinned.head !== ref.revision) throw new RunConflict();
      return context.evidence!.publish(
        run.workspaceId,
        run.userId,
        artifactPublication(ref.id, pinned.version, input.expectedRevision),
        async () => {
          await check();
        },
      );
    },
  );
  route(
    "sources/revoke",
    z.strictObject({
      run,
      id: z.string().max(128),
      revision: z.string().max(128),
    }),
    async ({ run, input }) => {
      if (run.role !== "owner" || run.input.sources.length)
        throw new RunDenied();
      await context.evidence!.revoke(run.workspaceId, input.id, input.revision);
      return { revoked: true };
    },
  );
  route(
    "evidence/search",
    z.strictObject({
      run,
      query: querySchema,
      hybrid: z.boolean().optional(),
      trace: traversal.optional(),
    }),
    async ({ run, input }) => {
      const evidence = await searchEvidence(
        context.evidence!,
        run.workspaceId,
        run.input.sources,
        input.query,
        {
          artifact: context.runs!.artifact,
          canvasRevision: run.canvas.revision,
          hybrid: input.hybrid,
        },
      );
      if (!input.trace) return evidence;
      const graph = await context.runs!.drawing!(run.workspaceId);
      if (graph.revision !== run.input.baseRevision) throw new RunConflict();
      return { ...evidence, graph: traceFlow(graph, input.trace) };
    },
  );
  route(
    "evidence/read",
    z.strictObject({ run, id: z.string().regex(/^[a-f0-9]{64}$/) }),
    async ({ run, input }) =>
      searchEvidence(
        context.evidence!,
        run.workspaceId,
        run.input.sources,
        "",
        {
          artifact: context.runs!.artifact,
          canvasRevision: run.canvas.revision,
          id: input.id,
        },
      ),
  );
  route(
    "runs",
    z.strictObject({
      run,
      question: z.string().trim().min(1).max(4000),
      funding: z.enum(["app", "byok"]),
      hybrid: z.boolean().default(false),
    }),
    async ({ input, run, check, req, res }) => {
      if (
        process.env.CLEO_RUNS !== "1" ||
        (run.input.intent === "propose" &&
          process.env.CLEO_PROPOSALS !== "1") ||
        run.input.selection
      )
        throw new RunDenied();
      const scope = new AbortController();
      const signal = AbortSignal.any([
        scope.signal,
        AbortSignal.timeout(30000),
      ]);
      const cancel = () => scope.abort();
      res.once("close", cancel);
      try {
        const provider = await resolveProviderForRequest(
          run.userId,
          "gemini",
          "gemini-4-helium",
          input.funding,
        );
        if (
          provider.provider !== "gemini" ||
          provider.model !== "gemini-4-helium"
        )
          throw new RunDenied();
        const graph = await context.runs!.drawing!(run.workspaceId);
        if (graph.revision !== run.input.baseRevision) throw new RunConflict();
        return await research({
          graph,
          question: input.question,
          intent: run.input.intent,
          signal,
          search: async (query) => {
            signal.throwIfAborted();
            await check();
            return searchEvidence(
              context.evidence!,
              run.workspaceId,
              run.input.sources,
              query,
              {
                artifact: context.runs!.artifact,
                canvasRevision: run.canvas.revision,
                generation: true,
                hybrid: input.hybrid,
              },
            );
          },
          complete: async (request) => {
            await check();
            signal.throwIfAborted();
            if (!(await allowFunding(req, res, provider.source)))
              throw new BudgetExceeded();
            return createGeminiChatCompletion(provider.apiKey, {
              ...request,
              model: provider.model,
              pinnedRun: true,
              temperature: 0.1,
              tool_choice: "required",
            });
          },
        });
      } finally {
        res.off("close", cancel);
      }
    },
  );
}
