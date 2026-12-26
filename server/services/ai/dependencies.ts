import type { RequestHandler } from "express";
import type { EventBus } from "@server/lib/events";

import type {
  WorkspaceAccessReader,
  WorkspaceSummaryReader,
} from "@services/workspace/public";
export interface SourceRef {
  kind: "plan" | "evidence" | "artifact";
  id: string;
  revision: string;
}

export interface RunReaders {
  artifact?(
    workspaceId: string,
    id: string,
    revision: string,
  ): Promise<{
    version: import("@shared/artifacts").ArtifactVersion;
    head: string;
  } | null>;
  drawing?(
    workspaceId: string,
  ): Promise<import("../../../diagram/patch").Graph>;
  eligible(userId: string): Promise<boolean>;
  workspaces: WorkspaceSummaryReader;
  directAccess: WorkspaceAccessReader;
  canvas(
    workspaceId: string,
    includeIds: boolean,
  ): Promise<{
    revision: number;
    nodes: { id: string }[];
    edges: { id: string }[];
  }>;
  /** Only current, explicitly available sources. Never return excerpts or raw prompts. */
  source(
    workspaceId: string,
    ref: SourceRef,
  ): Promise<
    | null
    | (SourceRef & {
        workspaceId: string;
      } & (
          | { visibility: "workspace" }
          | { visibility: "private"; userId: string }
        ))
  >;
}

export interface AIRouteDependencies {
  runs?: RunReaders;
  evidence?: import("./evidence/store").EvidenceStore;
  isAuthenticated: RequestHandler;
  eventBus?: Pick<EventBus, "registerRequired">;
}
