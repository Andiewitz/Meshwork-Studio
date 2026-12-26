import { connectorArtifact } from "./connector-artifacts";
import { readArtifact } from "./db/versioned-artifacts";
import { artifactId } from "@shared/artifacts";
import type { z } from "zod";
import type { canvasSnapshotSyncSchema } from "@shared/canvas";
import type { Express } from "express";
import { canvasStorage } from "./db/storage";
import {
  CanvasRevisionConflictError,
  ensureCanvasTable,
  canvasTableReady,
  closeCanvasDynamo,
} from "./db/dynamo";
import { closeCanvasS3 } from "./db/s3-objects";
import { cacheCanvas, invalidateCanvas } from "./cache";
import { registerCanvasRoutes } from "./routes/canvas-routes";
import { createChildLogger } from "@server/lib/logger";
import type { CanvasDependencies } from "./dependencies";
import { copyWorkspaceCanvas } from "./copy-workspace";
import { purgePlans } from "./purge-plans";
import { logTraceback } from "@server/lib/traceback";
import {
  architectureArtifacts,
  closeArchitectureArtifacts,
} from "./db/architecture-artifacts";
import { registerArchitectureArtifactRoutes } from "./routes/architecture-artifact-routes";

const log = createChildLogger("canvas-service");

let tableSetup: Promise<void> | undefined;

export class CanvasService {
  static connectorArtifact = connectorArtifact;
  static async readRunCanvas(workspaceId: string, includeIds: boolean) {
    if (!includeIds)
      return {
        revision: await canvasStorage.getCanvasRevision(workspaceId),
        nodes: [],
        edges: [],
      };
    const graph = await canvasStorage.getCanvas(workspaceId);
    return {
      revision: graph.revision,
      nodes: graph.nodes.map(({ id }) => ({ id })),
      edges: graph.edges.map(({ id }) => ({ id })),
    };
  }
  static async pinnedArtifact(
    workspaceId: string,
    id: string,
    revision: string,
  ) {
    if (
      !artifactId.safeParse(id).success ||
      !artifactId.safeParse(revision).success
    )
      return null;
    const history = await readArtifact(workspaceId, id);
    const version = history?.versions.find((v) => v.id === revision);
    return version && history
      ? { version, head: history.versions.at(-1)!.id }
      : null;
  }
  static async readPlanSource(workspaceId: string, id: string) {
    const plan = await architectureArtifacts.get(workspaceId, id);
    if (!plan) return null;
    return {
      workspaceId,
      kind: "plan" as const,
      id: plan.id,
      revision: plan.createdAt,
      visibility: "workspace" as const,
    };
  }
  static readConnectorDiagram(id: string) {
    return canvasStorage.getCanvas(id);
  }
  static async saveConnectorDiagram(
    id: string,
    graph: z.infer<typeof canvasSnapshotSyncSchema>,
  ) {
    try {
      const revision = await canvasStorage.syncCanvas(
        id,
        graph.nodes,
        graph.edges,
        graph.baseRevision,
      );
      await cacheCanvas(
        id,
        { nodes: graph.nodes, edges: graph.edges, revision },
        graph.baseRevision,
      );
      return revision;
    } catch (e) {
      if (e instanceof CanvasRevisionConflictError) return null;
      throw e;
    }
  }

  // A new workspace has exactly one logical copy, including outbox retries.
  static reserveCopy(source: string, target: string) {
    return canvasStorage.duplicateCanvas(
      source,
      target,
      "workspace:" + target,
      { reserve: true, expectedRevision: 0 },
    );
  }
  static async ready(): Promise<boolean> {
    return canvasTableReady();
  }
  static async shutdown(): Promise<void> {
    await tableSetup;
    closeCanvasDynamo();
    closeCanvasS3();
    closeArchitectureArtifacts();
  }
  static initialize(app: Express, context: CanvasDependencies) {
    registerCanvasRoutes(app, context);
    registerArchitectureArtifactRoutes(app, context);
    tableSetup = ensureCanvasTable();

    // Listen to external events
    context.eventBus.registerRequired(
      "workspace.deleted",
      async ({ id }, { operationId }) => {
        try {
          await canvasStorage.deleteWorkspaces([id]);
          await purgePlans(id);
          await context.purgeEvidence?.([id]);
          await invalidateCanvas(id);
          log.info(
            { workspaceId: id, operationId },
            "Canvas data deleted via event",
          );
          return { operationId, status: "completed" };
        } catch (err) {
          logTraceback(log, "Failed to delete canvas data", err, {
            workspaceId: id,
          });
          throw err;
        }
      },
    );

    context.eventBus.registerRequired(
      "workspace.duplicated",
      async ({ originalId, newId }, { operationId }) => {
        try {
          const outcome = await copyWorkspaceCanvas(
            context.workspaces,
            canvasStorage,
            originalId,
            newId,
            "workspace:" + newId,
          );
          if (outcome === "obsolete") {
            log.info(
              { originalId, newId },
              "Skipped obsolete canvas copy event",
            );
            return { operationId, status: "completed" };
          }
          await invalidateCanvas(newId);
          log.info(
            { originalId, newId, operationId },
            "Canvas data duplicated via event",
          );
          return { operationId, status: "completed" };
        } catch (err) {
          logTraceback(log, "Failed to duplicate canvas data", err, {
            originalId,
            newId,
          });
          throw err;
        }
      },
    );

    context.eventBus.registerRequired(
      "workspaces.deleted",
      async ({ ids }, { operationId }) => {
        if (ids.length === 0) return { operationId, status: "completed" };
        try {
          await canvasStorage.deleteWorkspaces(ids);
          await Promise.all(ids.map(purgePlans));
          await context.purgeEvidence?.(ids);
          await Promise.all(ids.map((id) => invalidateCanvas(id)));
          log.info(
            { count: ids.length, operationId },
            "User canvas data deleted via event",
          );
          return { operationId, status: "completed" };
        } catch (err) {
          logTraceback(log, "Failed to delete user canvas data", err);
          throw err;
        }
      },
    );

    log.info("Canvas service initialized");
  }
}

// Backward compatibility alias
export const CanvasModule = CanvasService;
