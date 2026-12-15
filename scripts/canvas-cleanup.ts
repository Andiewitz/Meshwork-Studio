import "dotenv/config";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { objectClient } from "./recovery-objects";
import { inventory, unreferenced, type Inventory } from "./canvas-inventory";

// Only offline, after reviewing two inventories and proving independent recovery.
async function main() {
  const table = process.env.CANVAS_DDB_TABLE;
  if (!table) throw Error("CANVAS_DDB_TABLE required");
  const bucket = process.env.CANVAS_S3_BUCKET;
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  const doc = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: process.env.AWS_REGION || "us-east-1",
      endpoint,
      ...(endpoint
        ? { credentials: { accessKeyId: "local", secretAccessKey: "local" } }
        : {}),
    }),
  );
  const s3 = objectClient(process.env.S3_ENDPOINT);
  try {
    const report = await inventory(doc, s3, table, bucket);
    const name = path.join(
      process.env.CANVAS_REPORT_DIR ?? ".",
      "inventory-" + report.observed + ".json",
    );
    await writeFile(name, JSON.stringify(report), { flag: "wx", mode: 0o600 });
    console.log({
      name,
      count: report.candidates.length,
      bytes: report.candidates.reduce((a, b) => a + b.bytes, 0),
      reservations: report.reservations.length,
    });
    if (process.env.CANVAS_CLEANUP !== "apply") return;
    if (
      process.env.BACKUP_WRITERS_STOPPED !== "1" ||
      !process.env.VERIFIED_DRILL_ID
    )
      throw Error("Require exclusive offline window and verified drill");
    const prior = JSON.parse(
      await readFile(process.env.REVIEWED_INVENTORY!, "utf8"),
    ) as Inventory;
    if (
      prior.table !== table ||
      prior.bucket !== bucket ||
      !Number.isSafeInteger(prior.observed) ||
      report.observed - prior.observed < 7 * 86400000
    )
      throw Error("Require matching report at least seven days old");
    const old = new Set(prior.candidates.map((c) => JSON.stringify(c)));
    for (const item of report.candidates
      .filter((c) => old.has(JSON.stringify(c)))
      .slice(0, 100)) {
      const rows: Record<string, unknown>[] = [];
      let cursor: Record<string, unknown> | undefined;
      do {
        const page = await doc.send(
          new QueryCommand({
            TableName: table,
            ConsistentRead: true,
            KeyConditionExpression: "pk = :pk",
            ExpressionAttributeValues: { ":pk": item.pk },
            ExclusiveStartKey: cursor,
          }),
        );
        rows.push(...(page.Items ?? []));
        cursor = page.LastEvaluatedKey;
      } while (cursor);
      const check = unreferenced(rows, item.key ? [item] : []);
      if (!check.candidates.some((c) => c.key === item.key && c.sk === item.sk))
        continue;
      if (item.key)
        await s3.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: item.key }),
        );
      else
        await doc.send(
          new DeleteCommand({
            TableName: table,
            Key: { pk: item.pk, sk: item.sk },
          }),
        );
      console.log("Retired", item);
    }
  } finally {
    s3.destroy();
    doc.destroy();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
