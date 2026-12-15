import { it, expect } from "vitest";
import { encodeRecord, decodeRecord } from "../../../scripts/canvas-codec";
const chunk = (value: unknown) =>
  JSON.stringify({ pk: "ws#1", sk: "snapshot#a#0", chunk: value });
it("recovers both legacy byte representations and rejects ambiguous maps", () => {
  for (const v of [Buffer.from([0, 255]), new Uint8Array([0, 255])])
    expect(decodeRecord(chunk(v), 2).chunk).toEqual(Buffer.from([0, 255]));
  for (const v of [{ 1: 4 }, { 0: 256 }, { 0: -1 }, { 0: "1" }, {}])
    expect(() => decodeRecord(chunk(v), 2)).toThrow("ws#1");
  expect(() => decodeRecord(chunk({ base64: "!!" }), 3)).toThrow("base64");
});
import { createHash, randomBytes } from "node:crypto";
it("round trips inline, pending, chunk and tombstone rows without interpreting user data", () => {
  const data = randomBytes(90000);
  const pointer = {
    compressed: data,
    bytes: data.length,
    hash: createHash("sha256").update(data).digest("hex"),
  };
  for (const item of [
    { sk: "doc", pointer },
    { sk: "copy#c", pointer },
    { sk: "snapshot#a#0", chunk: data },
    { sk: "doc", deleted: true },
    { sk: "node#n", body: { compressed: { 0: 99 } } },
  ]) {
    const row = { pk: "ws#1", ...item };
    expect(decodeRecord(encodeRecord(row), 3)).toEqual(row);
  }
  expect(() =>
    encodeRecord({
      pk: "ws#1",
      sk: "doc",
      pointer: { ...pointer, hash: "bad" },
    }),
  ).toThrow("checksum");
});
