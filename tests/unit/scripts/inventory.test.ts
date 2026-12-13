import { it, expect } from "vitest";
import { unreferenced } from "../../../scripts/canvas-inventory";
it("keeps live and pending generations and inventories all superseded bodies", () => {
  const pk = "ws#1";
  const objects = Array.from({ length: 5 }, (_, i) => ({
    pk,
    key: String(i),
    bytes: 1,
  }));
  const rows = [
    { pk, sk: "doc", pointer: { objectKey: "4" } },
    { pk, sk: "copy#test", status: "pending", pointer: { generation: "abc" } },
    { pk, sk: "snapshot#abc#0", chunk: Buffer.from("a") },
  ];
  expect(unreferenced(rows, objects).candidates).toEqual(objects.slice(0, 4));
  expect(() => unreferenced([{ pk, sk: "doc" }], objects)).toThrow();
});
