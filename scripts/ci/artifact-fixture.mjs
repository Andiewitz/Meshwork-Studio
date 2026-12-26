import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
// Isolated, in-memory subset of S3 for the authenticated browser journey.
// Bind exclusively to loopback and never forward a request to a cloud bucket.
if (process.env.CI !== "true" || process.env.NODE_ENV !== "test")
  throw Error("Test fixture only");
const files = new Map();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const key = url.pathname.split("/").slice(2).join("/");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4000000) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  const current = files.get(key);
  const error = (status, code) => {
    res.writeHead(status, { "Content-Type": "application/xml" });
    res.end("<Error><Code>" + code + "</Code></Error>");
  };
  if (
    !url.pathname.startsWith("/cleo-browser-fixtures/") ||
    !/^[a-zA-Z0-9./_-]*$/.test(key)
  )
    return error(403, "AccessDenied");
  if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
    const prefix = url.searchParams.get("prefix");
    res.setHeader("Content-Type", "application/xml");
    return res.end(
      '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>' +
        [...files.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((k) => "<Contents><Key>" + k + "</Key></Contents>")
          .join("") +
        "</ListBucketResult>",
    );
  }
  if (req.method === "GET" && current) {
    res.setHeader("ETag", current.etag);
    return res.end(current.body);
  }
  if (req.method === "PUT") {
    if (
      current
        ? req.headers["if-match"] !== current.etag
        : req.headers["if-none-match"] !== "*"
    )
      return error(412, "PreconditionFailed");

    const etag = '"' + randomUUID() + '"';
    files.set(key, { etag, body: Buffer.concat(chunks) });
    res.setHeader("ETag", etag);
    return res.end();
  }
  return error(404, "NoSuchKey");
});
server.listen(58111, "127.0.0.1");
