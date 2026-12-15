import { createHash } from "node:crypto";

type Item = Record<string, unknown>;
function bytes(value: unknown, version: 2 | 3): Buffer {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("invalid binary field");
  const record = value as Item;
  if (version === 3) {
    const encoded = record.base64;
    if (typeof encoded !== "string" || Object.keys(record).length !== 1)
      throw Error("expected base64");
    const result = Buffer.from(encoded, "base64");
    if (!result.length || result.toString("base64") !== encoded)
      throw Error("invalid base64");
    return result;
  }
  const keys = Object.keys(record);
  const data =
    record.type === "Buffer" && keys.length === 2 && Array.isArray(record.data)
      ? record.data
      : keys.map((key, i) => {
          if (key !== String(i)) throw Error("invalid legacy byte index");
          return record[key];
        });
  if (
    !data.length ||
    !data.every(
      (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255,
    )
  )
    throw Error("invalid legacy bytes");
  return Buffer.from(data as number[]);
}

export function decodeRecord(line: string, version: 2 | 3): Item {
  const item = JSON.parse(line) as Item;
  if (typeof item?.pk !== "string" || typeof item.sk !== "string")
    throw Error("Invalid canvas key");
  try {
    if (item.sk.startsWith("snapshot#"))
      item.chunk = bytes(item.chunk, version);
    if (item.sk === "doc" || item.sk.startsWith("copy#")) {
      const pointer = item.pointer as Item | undefined;
      if (pointer && "compressed" in pointer) {
        const binary = bytes(pointer.compressed, version);
        if (
          binary.length !== pointer.bytes ||
          createHash("sha256").update(binary).digest("hex") !== pointer.hash
        )
          throw Error("snapshot checksum mismatch");
        pointer.compressed = binary;
      }
    }
    return item;
  } catch (error) {
    throw Error(`Invalid canvas ${item.pk}/${item.sk}: ${String(error)}`);
  }
}

export function encodeRecord(item: Item): string {
  // Inspect the original value since Buffer.toJSON runs before a replacer.
  const line = JSON.stringify(item, function (key, value) {
    const raw = this[key];
    if (raw instanceof Uint8Array) {
      if (!(
        (key === "chunk" &&
          this === item &&
          String(item.sk).startsWith("snapshot#")) ||
        (key === "compressed" &&
          this === item.pointer &&
          (item.sk === "doc" || String(item.sk).startsWith("copy#")))
      ))
        throw Error("Unknown binary field in canvas");
      return { base64: Buffer.from(raw).toString("base64") };
    }
    if (raw instanceof Set) throw Error("Unsupported canvas set");
    return value;
  });
  decodeRecord(line, 3);
  return line;
}
