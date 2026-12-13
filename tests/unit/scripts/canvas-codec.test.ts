import { it, expect } from "vitest";
import { decodeRecord } from "../../../scripts/canvas-codec";
const chunk = (value: unknown) =>
  JSON.stringify({ pk: "ws#1", sk: "snapshot#a#0", chunk: value });
it("recovers both legacy byte representations and rejects ambiguous maps", () => {
  for (const v of [Buffer.from([0, 255]), new Uint8Array([0, 255])])
    expect(decodeRecord(chunk(v), 2).chunk).toEqual(Buffer.from([0, 255]));
  for (const v of [{ 1: 4 }, { 0: 256 }, { 0: -1 }, { 0: "1" }, {}])
    expect(() => decodeRecord(chunk(v), 2)).toThrow("ws#1");
  expect(() => decodeRecord(chunk({ base64: "!!" }), 3)).toThrow("base64");
});
