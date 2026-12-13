import { it, expect } from "vitest";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { AtomicCanvasStorage } from "@services/canvas/db/snapshots";
import { MemoryDynamo } from "../../helpers/memory-dynamo";
it("counts head reads for twenty inline edits", async () => {
  const db = new MemoryDynamo();
  const store = new AtomicCanvasStorage(db, "test");
  await store.syncCanvas("cost", [], [], 0);
  db.send.mockClear();
  const started = performance.now();
  for (let i = 1; i <= 20; i++) {
    await store.syncCanvasChanges(
      "cost",
      { upsertNodes: [{ id: "a", position: { x: i, y: 0 }, data: {} }] },
      i,
    );
  }
  const reads = db.send.mock.calls.filter(
    ([cmd]) => cmd instanceof GetCommand,
  ).length;
  console.info({ edits: 20, reads, elapsedMs: performance.now() - started });
  expect(reads).toBe(40);
});
