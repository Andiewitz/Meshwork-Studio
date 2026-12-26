// Browser regression fixture. Only the browser and UI run live. Use synthetic
// provider and storage responses so the test never calls a paid API.
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const project = randomUUID();
const server = await createServer({
  server: { host: "127.0.0.1", port: 15428 },
  plugins: [
    {
      name: "fixture",
      enforce: "pre",
      load(id) {
        if (id.endsWith("/client/src/main.tsx"))
          return `
import {createRoot} from 'react-dom/client'
import "./lib/sketch/sketch.css";
import "./lib/sketch/sketch-chrome.css";
import "./index.css";
import "./app-chrome-theme.css";
import "./workspace-theme.css";
import "@xyflow/react/dist/style.css";
import {ProjectResearch} from "./features/workspace/components/ProjectResearch"
createRoot(document.getElementById("root")!).render(<div className="paper p-4"><ProjectResearch workspaceId="${project}" graph={{nodes:[],edges:[],revision:3}} revisionRef={{current:3}} prompt="How does a save conflict work?" model="gemini-4-helium" disabled={false} review={result=>window.review=result}/></div>)
`;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath: process.env.CLEO_CHROMIUM,
  });
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    const errors = [];
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.log(err.message);
    });
    await page.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1"
        ? route.continue()
        : route.abort(),
    );
    let versions = [];
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let json;
      if (path.endsWith("csrf-token")) json = { csrfToken: "ok" };
      else if (path.endsWith("sources/list"))
        json = { owner: true, sources: [] };
      else if (path.endsWith("/runs"))
        json = {
          result: {
            answer: "**Two outcomes** are possible.",
            revision: 3,
            sources: [],
            claims: [],
            components: [
              { id: "api", label: "Save API", type: "server" },
              { id: "store", type: "database", label: "Store" },
            ],
            connections: [
              { id: "write", source: "api", target: "store", label: "Save" },
              { id: "ok", source: "store", target: "api", label: "200 OK" },
              {
                id: "conflict",
                source: "store",
                target: "api",
                label: "409 Conflict",
              },
            ],
          },
        };
      else if (
        path.endsWith("/artifacts") &&
        route.request().method() === "GET"
      )
        json = { items: [] };
      else if (path.endsWith("/artifacts")) {
        const { id, document, expectedHead } = route.request().postDataJSON();
        versions.push({
          id: randomUUID(),
          author: "Owner",
          createdAt: new Date().toISOString(),
          parent: expectedHead,
          schemaVersion: 1,
          contentHash: "a".repeat(64),
          document,
        });
        json = { history: { id, versions, drafts: [] } };
      } else return route.abort();
      return route.fulfill({ json });
    });
    await page.goto(server.resolvedUrls.local[0]);
    page.setDefaultTimeout(14000);
    const click = async (name) =>
      page.getByRole("button", { name, exact: true }).click();
    try {
      await click("Project sources");
      await click("Ask Cleo");
      await click("Open artifact");
      await page
        .locator(".react-flow__edge")
        .first()
        .waitFor({ state: "attached" });
      await page.waitForFunction(() => {
        const frame = document
          .querySelector(".react-flow")
          .getBoundingClientRect();
        const labels = [
          ...document.querySelectorAll(".react-flow__edgelabel-renderer div"),
        ];
        const nodes = [...document.querySelectorAll(".react-flow__node")];
        const boxes = [...labels, ...nodes].map((el) =>
          el.getBoundingClientRect(),
        );
        return (
          labels.length === 3 &&
          nodes.length === 2 &&
          boxes.every(
            (b, i) =>
              b.left >= frame.left &&
              b.right <= frame.right &&
              b.top >= frame.top &&
              b.bottom <= frame.bottom &&
              boxes
                .slice(i + 1)
                .every(
                  (c) =>
                    b.bottom <= c.top ||
                    b.top >= c.bottom ||
                    b.right <= c.left ||
                    b.left >= c.right,
                ),
          )
        );
      });
      assert.equal(await page.locator(".react-flow__edge").count(), 3);
      if (process.env.CLEO_SCREENSHOTS)
        await page.screenshot({
          animations: "disabled",
          path: process.env.CLEO_SCREENSHOTS + "/cleo-" + width + ".png",
        });
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        click("Export preview JSON"),
      ]);
      const exported = JSON.parse(await readFile(await file.path(), "utf8"));
      assert.deepEqual(
        exported.edges.map((e) => e.id),
        ["write", "ok", "conflict"],
      );
      assert.equal(exported.version, 1);
      const box = await page
        .getByRole("button", { name: "Save version" })
        .boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      await click("Save version");
      await page
        .getByRole("button", { name: "Attach v1 to research" })
        .waitFor();
      await click("Source");
      const area = page.getByLabel("Artifact source");
      const source = await area.inputValue();
      await area.fill(source.replace("Store", "Durable store"));
      await click("Back to research");
      await click("Artifacts");
      assert.match(await area.inputValue(), /Durable store/);
      await click("Save version");
      await click("Compare");
      await page.locator("pre").filter({ hasText: "Durable store" }).waitFor();
      await click("Attach v2 to research");
      await page.getByText(/Attached ·/).waitFor();
      await click("Artifacts");
      await click("Back to research");
      await click("Ask Cleo");
      await click("Revise attached version");
      await page.locator("pre").filter({ hasText: "Durable store" }).waitFor();
      await click("Preview");
      await click("Review before applying");
      assert.equal(
        await page.evaluate(() => window.review.connections.length),
        3,
      );
      assert.deepEqual(errors, []);
      console.log("passed", width);
    } catch (error) {
      console.log((await page.locator("body").innerText()).slice(-800));
      throw error;
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
