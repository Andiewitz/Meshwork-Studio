import {
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { decodeRecord } from "./canvas-codec";

export function objectClient(endpoint?: string) {
  return new S3Client({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint,
    forcePathStyle: Boolean(endpoint),
    ...(endpoint
      ? {
          credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID || "local",
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "local",
          },
        }
      : {}),
  });
}
export const digest = (body: Uint8Array) =>
  createHash("sha256").update(body).digest("hex");
export function lines(file: string) {
  return readline.createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  });
}
export async function captureObjects(
  directory: string,
  client = objectClient(process.env.S3_ENDPOINT),
) {
  const filePath = path.join(directory, "objects.ndjson");
  const output = await open(filePath, "wx", 0o600);
  const plans = process.env.ARTIFACT_S3_BUCKET;
  const canvas = process.env.CANVAS_S3_BUCKET;
  let count = 0;
  const seen = new Set<string>();
  async function capture(
    kind: "canvas" | "plan",
    bucket: string | undefined,
    key: string,
    expected?: string,
  ) {
    if (!bucket) throw Error("Missing " + kind + " source bucket");
    if (seen.has(kind + ":" + key)) return;
    const object = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    const body = await object.Body?.transformToByteArray();
    if (
      !body ||
      !body.length ||
      (object.ContentLength !== undefined &&
        object.ContentLength !== body.length)
    )
      throw Error("Incomplete " + key);
    const sha256 = digest(body);
    if (expected && sha256 !== expected) throw Error("Digest mismatch " + key);
    await output.writeFile(
      JSON.stringify({
        kind,
        bucket,
        key,
        sha256,
        bytes: body.length,
        body: Buffer.from(body).toString("base64"),
      }) + "\n",
    );
    seen.add(kind + ":" + key);
    count++;
  }
  try {
    for await (const line of lines(path.join(directory, "canvas.ndjson"))) {
      const row = decodeRecord(line, 3);
      if (row.sk === "plan-storage" && row.bucket !== plans)
        throw Error(
          "Cannot back up a different plan bucket for " + String(row.pk),
        );
      if (String(row.sk).startsWith("plan-upload#"))
        throw Error("Reconcile unfinished plan upload for " + String(row.pk));
      const pointer = row.pointer as
        { objectKey?: string; hash?: string } | undefined;
      if (pointer?.objectKey)
        await capture("canvas", canvas, pointer.objectKey, pointer.hash);
    }
    if (!plans && process.env.BACKUP_PLANS_DISABLED !== "1")
      throw Error(
        "Configure ARTIFACT_S3_BUCKET or confirm no plans with BACKUP_PLANS_DISABLED=1",
      );
    if (plans) {
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: plans,
            Prefix: "projects/",
            ContinuationToken: token,
          }),
        );
        for (const object of page.Contents ?? []) {
          if (
            object.Key &&
            /^projects\/[^/]+\/plans\/[^/]+\.json$/.test(object.Key)
          )
            await capture("plan", plans, object.Key);
        }
        if (
          page.IsTruncated &&
          (!page.NextContinuationToken || page.NextContinuationToken === token)
        )
          throw Error("Incomplete plan listing");
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
    }
    return { filePath, count };
  } finally {
    await output.close();
    client.destroy();
  }
}

import { PutObjectCommand } from "@aws-sdk/client-s3";
import { artifactArchive } from "../server/shared/artifacts";
import { createArchitectureArtifactSchema } from "../server/shared/architecture-plan";
import type pg from "pg";

export async function workspaceFingerprint(client: pg.Client) {
  // Hash stable fields only. Timestamp rendering depends on the session timezone.
  const { rows } = await client.query(
    `SELECT id,user_id,canvas_copy_status,canvas_copy_source_id FROM workspaces ORDER BY id`,
  );
  const grants = await client.query(
    "SELECT workspace_id,user_id,permission FROM workspace_collaborators ORDER BY workspace_id,user_id",
  );
  const pending = await client.query(
    "SELECT id,event_type,payload FROM workspace_outbox_events WHERE processed_at IS NULL ORDER BY id",
  );
  return digest(Buffer.from(JSON.stringify([rows, grants.rows, pending.rows])));
}

export async function restoreObjects(directory: string, count: number) {
  const client = objectClient(process.env.RESTORE_S3_ENDPOINT);
  const drill = process.env.RESTORE_DRILL_ID!;
  const allowed = new Set<string>();
  try {
    for await (const line of lines(path.join(directory, "objects.ndjson"))) {
      const row = JSON.parse(line);
      const plan = row.kind === "plan";
      const Bucket = plan
        ? process.env.RESTORE_ARTIFACT_S3_BUCKET
        : process.env.RESTORE_CANVAS_S3_BUCKET;
      if (
        !Bucket ||
        !Bucket.includes("restore-" + drill) ||
        [
          row.bucket,
          process.env.ARTIFACT_S3_BUCKET,
          process.env.CANVAS_S3_BUCKET,
        ].includes(Bucket)
      )
        throw Error("Isolated restore bucket required");
      const Key = row.key;
      const Body = Buffer.from(row.body, "base64");
      if (
        !["plan", "canvas"].includes(row.kind) ||
        !Key ||
        Body.length !== row.bytes ||
        digest(Body) !== row.sha256
      )
        throw Error("Invalid recovery object");
      if (plan)
        (Key.includes("/plans/versions-")
          ? artifactArchive
          : createArchitectureArtifactSchema
        ).parse(JSON.parse(Body.toString()));
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body,
          IfNoneMatch: "*",
          ContentType: "application/json",
          ...(!plan ? { ContentEncoding: "gzip" } : {}),
        }),
      );
      const check = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (
        !check.Body ||
        digest(await check.Body.transformToByteArray()) !== row.sha256
      )
        throw Error("Object readback failed " + Key);
      allowed.add(row.kind + ":" + Key);
    }
    if (allowed.size !== count) throw Error("Incomplete object archive");
    return allowed;
  } finally {
    client.destroy();
  }
}
