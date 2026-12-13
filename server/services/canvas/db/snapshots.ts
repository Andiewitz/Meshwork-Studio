import { createHash, randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import type {
  CanvasEdge,
  CanvasNode,
  CanvasSnapshot,
  ICanvasStorage,
} from "./model";
import {
  CanvasDeletedError,
  CanvasRevisionConflictError,
  CanvasWriteIncompleteError,
} from "./errors";
import { createChildLogger } from "@server/lib/logger";
import {
  applyCanvasChanges,
  canvasSnapshotSyncSchema,
  type CanvasChanges,
} from "@shared/canvas";
import { CanvasDocConfigError, CanvasInvalidGraphError } from "./errors";

const log = createChildLogger("canvas-snapshots");
const PART_BYTES = 280 * 1024;
const MAX_SNAPSHOT_BYTES = 6 * 1024 * 1024;
const pk = (id: string) => `ws#${id}`;
const partKey = (generation: string, index: number) =>
  `snapshot#${generation}#${String(index).padStart(6, "0")}`;
interface Pointer {
  hash: string;
  bytes: number;
  compressed?: Uint8Array;
  generation?: string;
  parts?: number;
  objectKey?: string;
}

/** Immutable objects remain private until the DynamoDB head is committed. */
export interface CanvasObjectStore {
  put(workspaceId: string, body: Uint8Array): Promise<string>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
  purge(workspaceId: string, required: boolean): Promise<void>;
}

export interface AtomicCanvasOptions {
  objects?: CanvasObjectStore;
  useObjects?: () => boolean;
  inlineLimit?: () => number;
}
interface Head {
  token: string;
  revision: number;
  deleted?: boolean;
  hadObjects?: boolean;
  pointer?: Pointer;
}
interface CopyIntent {
  sourceId: string;
  sourceRevision: number;
  expectedToken: string | null;
  expectedRevision: number;
  pointer: Pointer;
  hadObjects?: boolean;
  status: "pending" | "completed";
}
interface Row {
  sk: string;
  body?: Record<string, unknown>;
  revision?: number;
  chunk?: Uint8Array;
}

function isConditional(error: unknown): boolean {
  const e = error as {
    name?: string;
    CancellationReasons?: { Code?: string }[];
  };
  return (
    e.name === "ConditionalCheckFailedException" ||
    (e.name === "TransactionCanceledException" &&
      e.CancellationReasons?.some(
        (reason) => reason.Code === "ConditionalCheckFailed",
      ) === true)
  );
}

/** Immutable payloads plus a conditional document head: no partial revision is visible. */
export class AtomicCanvasStorage implements ICanvasStorage {
  constructor(
    private readonly doc: Pick<DynamoDBDocumentClient, "send">,
    private readonly table: string,
    private readonly options: AtomicCanvasOptions = {},
  ) {}

  private async head(id: string): Promise<Head | undefined> {
    const result = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: pk(id), sk: "doc" },
        ConsistentRead: true,
      }),
    );
    if (
      result.Item &&
      (result.Item.format !== 2 || typeof result.Item.token !== "string")
    ) {
      throw new CanvasDocConfigError(
        "Canvas uses an older document format; migrate it before opening",
      );
    }
    return result.Item as Head | undefined;
  }

  private guard(id: string, token: string | undefined) {
    const names: Record<string, string> = token
      ? { "#token": "token", "#deleted": "deleted" }
      : { "#pk": "pk" };
    return {
      TableName: this.table,
      Key: { pk: pk(id), sk: "doc" },
      ConditionExpression: token
        ? "#token = :token AND attribute_not_exists(#deleted)"
        : "attribute_not_exists(#pk)",
      ExpressionAttributeNames: names,
      ...(token ? { ExpressionAttributeValues: { ":token": token } } : {}),
    };
  }

  private async rows(id: string, prefix?: string): Promise<Row[]> {
    const out: Row[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          ConsistentRead: true,
          KeyConditionExpression: prefix
            ? "#pk = :pk AND begins_with(#sk, :prefix)"
            : "#pk = :pk",
          ExpressionAttributeNames: {
            "#pk": "pk",
            ...(prefix ? { "#sk": "sk" } : {}),
          },
          ExpressionAttributeValues: {
            ":pk": pk(id),
            ...(prefix ? { ":prefix": prefix } : {}),
          },
          ExclusiveStartKey: cursor,
        }),
      );
      out.push(...((page.Items ?? []) as Row[]));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return out;
  }

  private async readPointer(
    id: string,
    pointer: Pointer,
  ): Promise<{ nodes: CanvasNode[]; edges: CanvasEdge[] }> {
    const bytes = pointer.compressed
      ? Buffer.from(pointer.compressed)
      : pointer.objectKey
        ? Buffer.from(await this.readObject(pointer.objectKey))
        : Buffer.concat(
            (await this.rows(id, `snapshot#${pointer.generation}#`)).map(
              (row) => Buffer.from(row.chunk ?? []),
            ),
          );
    if (
      bytes.length !== pointer.bytes ||
      createHash("sha256").update(bytes).digest("hex") !== pointer.hash
    ) {
      throw new CanvasWriteIncompleteError(1, 1);
    }
    const value = JSON.parse(
      gunzipSync(bytes, { maxOutputLength: MAX_SNAPSHOT_BYTES }).toString(
        "utf8",
      ),
    ) as { nodes: CanvasNode[]; edges: CanvasEdge[] };
    if (!Array.isArray(value.nodes) || !Array.isArray(value.edges))
      throw new CanvasWriteIncompleteError(1, 1);
    return value;
  }

  private async readObject(key: string): Promise<Uint8Array> {
    if (!this.options.objects)
      throw new CanvasDocConfigError("S3 canvas storage is unavailable");
    return this.options.objects.get(key);
  }

  private async read(
    id: string,
  ): Promise<{ snapshot: CanvasSnapshot; head?: Head }> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.head(id);
      if (head?.deleted)
        return {
          head,
          snapshot: { nodes: [], edges: [], revision: head.revision },
        };
      if (head?.pointer) {
        try {
          return {
            head,
            snapshot: {
              ...(await this.readPointer(id, head.pointer)),
              revision: head.revision,
            },
          };
        } catch (error) {
          // A concurrent publication may have retired the old overflow chunks.
          if ((await this.head(id))?.token !== head.token) continue;
          throw error;
        }
      }
      // Legacy items are read-only after rollout. Never run mixed old/new writers.
      const legacy = await this.rows(id);
      if (await this.head(id)) continue;
      const nodes = legacy
        .filter((row) => row.sk.startsWith("node#"))
        .map((row) => ({ ...row.body, id: row.sk.slice(5) }) as CanvasNode);
      const edges = legacy
        .filter((row) => row.sk.startsWith("edge#"))
        .map((row) => ({ ...row.body, id: row.sk.slice(5) }) as CanvasEdge);
      return {
        snapshot: {
          nodes,
          edges,
          revision: legacy.find((row) => row.sk === "meta")?.revision ?? 0,
        },
      };
    }
    throw new CanvasWriteIncompleteError(1, 3);
  }

  /** A drill must prove pending work can read its payload without committing it. */
  async verifyPendingCopy(id: string, operationId: string) {
    const { Item } = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: pk(id), sk: "copy#" + operationId },
        ConsistentRead: true,
      }),
    );
    const intent = Item as CopyIntent | undefined;
    if (!intent?.pointer || intent.status !== "pending")
      throw Error("Missing pending copy for " + id);
    const graph = await this.readPointer(id, intent.pointer);
    canvasSnapshotSyncSchema.parse({
      ...graph,
      baseRevision: intent.sourceRevision,
    });
  }

  async getCanvas(id: string): Promise<CanvasSnapshot> {
    return (await this.read(id)).snapshot;
  }
  async getNodes(id: string): Promise<CanvasNode[]> {
    return (await this.getCanvas(id)).nodes;
  }
  async getEdges(id: string): Promise<CanvasEdge[]> {
    return (await this.getCanvas(id)).edges;
  }
  async getCanvasRevision(id: string): Promise<number> {
    const head = await this.head(id);
    if (head?.deleted) throw new CanvasDeletedError();
    return head?.revision ?? (await this.read(id)).snapshot.revision;
  }

  private async prepare(
    id: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    head?: Head,
  ): Promise<Pointer> {
    const order = (a: { id: string }, b: { id: string }) =>
      Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));
    const json = JSON.stringify({
      nodes: nodes
        .map(({ workspaceId: _workspaceId, ...node }) => node)
        .sort(order),
      edges: edges
        .map(({ workspaceId: _workspaceId, ...edge }) => edge)
        .sort(order),
    });
    if (Buffer.byteLength(json) > MAX_SNAPSHOT_BYTES)
      throw new CanvasWriteIncompleteError(1, 0);
    const bytes = gzipSync(json);
    const pointer: Pointer = {
      hash: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    };
    const configuredLimit = this.options.inlineLimit?.() ?? PART_BYTES;
    const inlineLimit =
      Number.isFinite(configuredLimit) && configuredLimit > 0
        ? Math.min(configuredLimit, PART_BYTES)
        : PART_BYTES;
    if (bytes.length <= inlineLimit) return { ...pointer, compressed: bytes };
    if (this.options.useObjects?.()) {
      if (!this.options.objects)
        throw new CanvasDocConfigError("S3 canvas storage is unavailable");
      const objectKey = await this.options.objects.put(id, bytes);
      const current = await this.head(id);
      if (current?.deleted || current?.token !== head?.token) {
        await this.options.objects.remove(objectKey);
        await this.conflict(id, head?.revision ?? 0);
      }
      return { ...pointer, objectKey };
    }
    const generation = randomUUID();
    const parts = Math.ceil(bytes.length / PART_BYTES);
    // At most nine 280 KiB payloads + a head check per transaction (<4 MiB).
    for (let offset = 0; offset < parts; offset += 9) {
      const puts = Array.from(
        { length: Math.min(9, parts - offset) },
        (_, index) => {
          const part = offset + index;
          return {
            Put: {
              TableName: this.table,
              Item: {
                pk: pk(id),
                sk: partKey(generation, part),
                chunk: bytes.subarray(
                  part * PART_BYTES,
                  (part + 1) * PART_BYTES,
                ),
              },
              ConditionExpression: "attribute_not_exists(pk)",
            },
          };
        },
      );
      try {
        await this.doc.send(
          new TransactWriteCommand({
            TransactItems: [
              { ConditionCheck: this.guard(id, head?.token) },
              ...puts,
            ],
          }),
        );
      } catch (error) {
        if (isConditional(error)) await this.conflict(id, head?.revision ?? 0);
        throw error;
      }
    }
    return { ...pointer, generation, parts };
  }

  private async conflict(id: string, expected: number): Promise<never> {
    const head = await this.head(id);
    if (head?.deleted) throw new CanvasDeletedError();
    throw new CanvasRevisionConflictError(expected, head?.revision ?? expected);
  }

  private async removeKeys(id: string, keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 25) {
      let pending = keys
        .slice(i, i + 25)
        .map((sk) => ({ DeleteRequest: { Key: { pk: pk(id), sk } } }));
      for (let attempt = 0; pending.length && attempt < 6; attempt++) {
        const result = await this.doc.send(
          new BatchWriteCommand({ RequestItems: { [this.table]: pending } }),
        );
        pending = (result.UnprocessedItems?.[this.table] ??
          []) as typeof pending;
        if (pending.length)
          await new Promise((resolve) =>
            setTimeout(resolve, 25 * 2 ** attempt),
          );
      }
      if (pending.length)
        throw new CanvasWriteIncompleteError(pending.length, 6);
    }
  }

  private async retire(id: string, head?: Head): Promise<void> {
    try {
      if (head?.pointer?.generation) {
        await this.removeKeys(
          id,
          Array.from({ length: head.pointer.parts ?? 0 }, (_, i) =>
            partKey(head.pointer!.generation!, i),
          ),
        );
      } else if (!head) {
        const legacy = await this.rows(id);
        await this.removeKeys(
          id,
          legacy
            .filter(
              (row) =>
                row.sk.startsWith("node#") ||
                row.sk.startsWith("edge#") ||
                row.sk === "meta" ||
                row.sk === "meta#lock",
            )
            .map((row) => row.sk),
        );
      }
    } catch (error) {
      log.warn(
        { err: error, workspaceId: id },
        "Committed snapshot cleanup deferred",
      );
    }
  }

  async syncCanvas(
    id: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    expectedRevision?: number,
  ): Promise<number> {
    const current = await this.read(id);
    if (current.head?.deleted) throw new CanvasDeletedError();
    const expected = expectedRevision ?? current.snapshot.revision;
    if (expected !== current.snapshot.revision)
      throw new CanvasRevisionConflictError(
        expected,
        current.snapshot.revision,
      );
    return this.commitSnapshot(id, nodes, edges, expected, current.head);
  }

  // Only commit a head verified by read(). The token condition still fences concurrent writes.
  private async commitSnapshot(
    id: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    expected: number,
    head?: Head,
  ) {
    const pointer = await this.prepare(id, nodes, edges, head);
    const { Key, ...condition } = this.guard(id, head?.token);
    try {
      await this.doc.send(
        new PutCommand({
          ...condition,
          Item: {
            ...Key,
            format: 2,
            token: randomUUID(),
            revision: expected + 1,
            pointer,
            hadObjects: Boolean(
              head?.hadObjects || head?.pointer?.objectKey || pointer.objectKey,
            ),
          },
        }),
      );
    } catch (error) {
      if (isConditional(error)) {
        if (pointer.objectKey)
          await this.options.objects?.remove(pointer.objectKey);
        await this.conflict(id, expected);
      }
      throw error;
    }
    await this.retire(id, head);
    return expected + 1;
  }

  async syncCanvasChanges(
    id: string,
    changes: CanvasChanges,
    expectedRevision?: number,
  ): Promise<CanvasSnapshot> {
    const current = await this.read(id);
    if (current.head?.deleted) throw new CanvasDeletedError();
    const expected = expectedRevision ?? current.snapshot.revision;
    if (current.snapshot.revision !== expected)
      throw new CanvasRevisionConflictError(
        expected,
        current.snapshot.revision,
      );
    const merged = applyCanvasChanges(
      current.snapshot.nodes,
      current.snapshot.edges,
      changes,
    );
    const parsed = canvasSnapshotSyncSchema.safeParse({
      ...merged,
      baseRevision: expected,
    });
    if (!parsed.success) {
      throw new CanvasInvalidGraphError(
        parsed.error.issues.slice(0, 10).map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }
    const { nodes, edges } = parsed.data;
    const revision = await this.commitSnapshot(
      id,
      nodes,
      edges,
      expected,
      current.head,
    );
    return { nodes, edges, revision };
  }

  /** Offline backfill preserves the legacy revision and leaves old rows in place. */
  async backfillCanvas(id: string): Promise<"created" | "exists" | "empty"> {
    const current = await this.read(id);
    if (current.head) return "exists";
    if (
      !current.snapshot.nodes.length &&
      !current.snapshot.edges.length &&
      current.snapshot.revision === 0
    )
      return "empty";
    const pointer = await this.prepare(
      id,
      current.snapshot.nodes,
      current.snapshot.edges,
    );
    const { Key, ...condition } = this.guard(id, undefined);
    try {
      await this.doc.send(
        new PutCommand({
          ...condition,
          Item: {
            ...Key,
            format: 2,
            token: randomUUID(),
            revision: current.snapshot.revision,
            pointer,
            hadObjects: Boolean(pointer.objectKey),
          },
        }),
      );
      return "created";
    } catch (error) {
      if (isConditional(error)) {
        if (pointer.objectKey)
          await this.options.objects?.remove(pointer.objectKey);
        return "exists";
      }
      throw error;
    }
  }

  /** Run only with all writers stopped. The atomic head remains authoritative
   * until a complete legacy copy has been written and verified. */
  async restoreLegacyFromDoc(
    id: string,
  ): Promise<"restored" | "skipped" | "empty"> {
    const current = await this.read(id);
    if (!current.head)
      return current.snapshot.nodes.length || current.snapshot.edges.length
        ? "skipped"
        : "empty";
    if (current.head.deleted) return "empty";
    const rowKeys = (await this.rows(id))
      .filter(
        (row) =>
          row.sk.startsWith("node#") ||
          row.sk.startsWith("edge#") ||
          row.sk === "meta" ||
          row.sk === "meta#lock",
      )
      .map((row) => row.sk);
    const items = [
      ...current.snapshot.nodes.map(
        ({ id: nodeId, workspaceId: _workspaceId, ...body }) => ({
          pk: pk(id),
          sk: `node#${nodeId}`,
          body,
        }),
      ),
      ...current.snapshot.edges.map(
        ({ id: edgeId, workspaceId: _workspaceId, ...body }) => ({
          pk: pk(id),
          sk: `edge#${edgeId}`,
          body,
        }),
      ),
      { pk: pk(id), sk: "meta", revision: current.snapshot.revision },
    ];
    if (new Set(items.map((item) => item.sk)).size !== items.length)
      throw new CanvasWriteIncompleteError(1, 0);
    await this.removeKeys(id, rowKeys);
    for (let offset = 0; offset < items.length; offset += 25) {
      let pending = items
        .slice(offset, offset + 25)
        .map((item) => ({ PutRequest: { Item: item } }));
      for (let attempt = 0; pending.length && attempt < 6; attempt++) {
        const result = await this.doc.send(
          new BatchWriteCommand({ RequestItems: { [this.table]: pending } }),
        );
        pending = (result.UnprocessedItems?.[this.table] ??
          []) as typeof pending;
        if (pending.length)
          await new Promise((resolve) =>
            setTimeout(resolve, 25 * 2 ** attempt),
          );
      }
      if (pending.length)
        throw new CanvasWriteIncompleteError(pending.length, 6);
    }
    const actual = await this.rows(id);
    const order = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id);
    const actualNodes = actual
      .filter((row) => row.sk.startsWith("node#"))
      .map((row) => ({ ...row.body, id: row.sk.slice(5) }))
      .sort(order);
    const actualEdges = actual
      .filter((row) => row.sk.startsWith("edge#"))
      .map((row) => ({ ...row.body, id: row.sk.slice(5) }))
      .sort(order);
    const expectedNodes = current.snapshot.nodes
      .map(({ workspaceId: _workspaceId, ...node }) => node)
      .sort(order);
    const expectedEdges = current.snapshot.edges
      .map(({ workspaceId: _workspaceId, ...edge }) => edge)
      .sort(order);
    if (
      actual.find((row) => row.sk === "meta")?.revision !==
        current.snapshot.revision ||
      !isDeepStrictEqual(actualNodes, expectedNodes) ||
      !isDeepStrictEqual(actualEdges, expectedEdges)
    ) {
      throw new CanvasWriteIncompleteError(1, 0);
    }
    try {
      await this.doc.send(
        new DeleteCommand(this.guard(id, current.head.token)),
      );
    } catch (error) {
      if (isConditional(error))
        await this.conflict(id, current.snapshot.revision);
      throw error;
    }
    return "restored";
  }

  async duplicateCanvas(
    sourceId: string,
    targetId: string,
    operationId: string = randomUUID(),
    options: { reserve?: boolean; expectedRevision?: number } = {},
  ): Promise<void> {
    if (sourceId === targetId) return;
    const key = { pk: pk(targetId), sk: `copy#${operationId}` };
    const receipt = async () =>
      (
        await this.doc.send(
          new GetCommand({
            TableName: this.table,
            Key: key,
            ConsistentRead: true,
          }),
        )
      ).Item as CopyIntent | undefined;
    let intent = await receipt();
    if (!intent) {
      const source = await this.read(sourceId);
      const target = await this.read(targetId);
      if (
        options.expectedRevision !== undefined &&
        target.snapshot.revision !== options.expectedRevision
      )
        throw new CanvasRevisionConflictError(
          options.expectedRevision,
          target.snapshot.revision,
        );
      if (source.head?.deleted || target.head?.deleted)
        throw new CanvasDeletedError();
      const graph = canvasSnapshotSyncSchema.safeParse({
        ...source.snapshot,
        baseRevision: source.snapshot.revision,
      });
      if (!graph.success)
        throw new CanvasInvalidGraphError(
          graph.error.issues
            .slice(0, 10)
            .map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
        );
      const pointer = await this.prepare(
        targetId,
        source.snapshot.nodes,
        source.snapshot.edges,
        target.head,
      );
      intent = {
        sourceId,
        sourceRevision: source.snapshot.revision,
        expectedToken: target.head?.token ?? null,
        expectedRevision: target.snapshot.revision,
        pointer,
        hadObjects: Boolean(
          target.head?.hadObjects ||
          target.head?.pointer?.objectKey ||
          pointer.objectKey,
        ),
        status: "pending",
      };
      try {
        await this.doc.send(
          new TransactWriteCommand({
            TransactItems: [
              { ConditionCheck: this.guard(sourceId, source.head?.token) },
              { ConditionCheck: this.guard(targetId, target.head?.token) },
              {
                Put: {
                  TableName: this.table,
                  Item: { ...key, ...intent },
                  ConditionExpression: "attribute_not_exists(pk)",
                },
              },
            ],
          }),
        );
      } catch (error) {
        if (!isConditional(error)) throw error;
        const winner = await receipt();
        if (
          pointer.objectKey &&
          winner?.pointer?.objectKey !== pointer.objectKey
        )
          await this.options.objects?.remove(pointer.objectKey);
        if (!winner) await this.conflict(targetId, target.snapshot.revision);
        intent = winner;
      }
    }
    if (!intent || intent.sourceId !== sourceId)
      throw new CanvasWriteIncompleteError(1, 0);
    if (
      options.expectedRevision !== undefined &&
      intent.expectedRevision !== options.expectedRevision
    )
      throw new CanvasRevisionConflictError(
        options.expectedRevision,
        intent.expectedRevision,
      );
    if (intent.status === "completed" || options.reserve) return;
    const { Key, ...condition } = this.guard(
      targetId,
      intent.expectedToken ?? undefined,
    );
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                ...condition,
                Item: {
                  ...Key,
                  format: 2,
                  token: randomUUID(),
                  revision: intent.expectedRevision + 1,
                  pointer: intent.pointer,
                  hadObjects: Boolean(
                    intent.hadObjects || intent.pointer.objectKey,
                  ),
                },
              },
            },
            {
              Update: {
                TableName: this.table,
                Key: key,
                UpdateExpression: "SET #status = :done REMOVE #pointer",
                ConditionExpression: "#status = :pending",
                ExpressionAttributeNames: {
                  "#status": "status",
                  "#pointer": "pointer",
                },
                ExpressionAttributeValues: {
                  ":done": "completed",
                  ":pending": "pending",
                },
              },
            },
          ],
        }),
      );
    } catch (error) {
      if (!isConditional(error)) throw error;
      if ((await receipt())?.status === "completed") return;
      await this.conflict(targetId, intent.expectedRevision);
    }
    // Old destination payloads cannot leak into the committed copy.
    // The intent doesn't retain the previous editable document body. Old
    // overflow chunks from a copy replacement are harmless deferred garbage.
    if (!intent.expectedToken) await this.retire(targetId);
  }

  async withPlanUpload<T>(id: string, upload: () => Promise<T>): Promise<T> {
    const Key = { pk: pk(id), sk: "plan-upload#" + randomUUID() };
    await this.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            ConditionCheck: {
              TableName: this.table,
              Key: { pk: pk(id), sk: "doc" },
              ConditionExpression: "attribute_not_exists(deleted)",
            },
          },
          {
            Put: {
              TableName: this.table,
              Item: { ...Key, started: Date.now() },
            },
          },
          {
            Put: {
              TableName: this.table,
              Item: {
                pk: pk(id),
                sk: "plan-storage",
                bucket: process.env.ARTIFACT_S3_BUCKET ?? "",
              },
              ConditionExpression:
                "attribute_not_exists(pk) OR #bucket=:bucket",
              ExpressionAttributeNames: { "#bucket": "bucket" },
              ExpressionAttributeValues: {
                ":bucket": process.env.ARTIFACT_S3_BUCKET ?? "",
              },
            },
          },
        ],
      }),
    );
    // A failed request can still have reached S3. Keep its reservation until
    // an offline reconciliation confirms that in-flight uploads have settled.
    const result = await upload();
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key }));
    return result;
  }

  async planBucket(id: string): Promise<string | undefined> {
    const marker = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: pk(id), sk: "plan-storage" },
        ConsistentRead: true,
      }),
    );
    return marker.Item?.bucket;
  }

  async deleteWorkspaces(ids: string[]): Promise<void> {
    for (const id of ids) {
      const previous = await this.head(id);
      // Permanent tombstone fences saves, copy commits, intents and chunk writes.
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            pk: pk(id),
            sk: "doc",
            format: 2,
            token: randomUUID(),
            revision: 0,
            deleted: true,
            hadObjects: Boolean(
              previous?.hadObjects || previous?.pointer?.objectKey,
            ),
          },
        }),
      );
      if ((await this.rows(id, "plan-upload#")).length)
        throw Error("Pending plan upload. Retry cleanup after it settles.");
      if (this.options.objects) {
        await this.options.objects.purge(
          id,
          Boolean(previous?.hadObjects || previous?.pointer?.objectKey),
        );
      }
      await this.removeKeys(
        id,
        (await this.rows(id))
          .filter((row) => row.sk !== "doc" && row.sk !== "plan-storage")
          .map((row) => row.sk),
      );
    }
  }
}
