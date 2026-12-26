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
const viewer = new URLSearchParams(location.search).has("viewer")
createRoot(document.getElementById("root")!).render(<div className="paper p-4 assistant-tools"><ProjectResearch researchEnabled={!viewer} readOnly={viewer} workspaceId="${project}" rootCanvas={()=>({title:"Order processing",nodes:[
{id:"orders-api",type:"server",position:{x:80,y:140},data:{label:"Orders API"}},
{id:"store",type:"database",position:{x:400,y:140},data:{label:"Order store"}}],edges:[{id:"write",source:"orders-api",target:"store"}]})} graph={{nodes:[],edges:[],revision:3}} revisionRef={{current:3}} prompt="How does a save conflict work?" model="gemini-4-helium" disabled={false} review={result=>window.review=result}/></div>)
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
    const files = new Map();
    function saveFile(id, document, parent = null) {
      const versions = files.get(id)?.versions ?? [];
      versions.push({
        id: randomUUID(),
        author: "Owner",
        createdAt: new Date().toISOString(),
        parent,
        schemaVersion: 1,
        contentHash: "a".repeat(64),
        document,
      });
      files.set(id, { id, versions, drafts: [] });
    }
    for (const [folder, title, source] of [
      [
        "plans",
        "API migration",
        "# API migration\n\nSwitch writers to the new orders endpoint.",
      ],
      [
        "documents",
        "Save and restore",
        `# Save and restore

Every save includes the last revision the editor saw. This keeps two people working on the same diagram from overwriting each other’s changes.

## When a save succeeds

The API writes the new canvas and returns **200 OK** with an updated revision. The editor uses that revision for the next save.

## When edits conflict

If another person saved first, the API returns \`409 Conflict\`. Keep the local changes until the author has reviewed both versions.

1. Download the current **root.json** as a backup.
2. Open the latest saved canvas and compare the changed nodes.
3. Reapply the edits you want to keep and save again.`,
      ],
      [
        "instructions",
        "Canvas guidelines",
        "# Canvas guidelines\n\nLabel all connections.",
      ],
    ])
      saveFile(randomUUID(), {
        folder,
        title,
        kind: "markdown",
        source,
        references: [],
      });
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
        json = {
          items: [...files.values()].map(({ id, versions }) => {
            const { kind, folder, title } = versions.at(-1).document;
            return { id, kind, folder, title, drafts: 0 };
          }),
        };
      else if (path.includes("/artifacts/"))
        json = files.get(path.split("/").at(-1));
      else if (path.endsWith("/artifacts")) {
        const { id, document, expectedHead } = route.request().postDataJSON();
        saveFile(id, document, expectedHead);
        json = { history: files.get(id) };
      } else return route.abort();
      return route.fulfill({ json });
    });
    await page.goto(server.resolvedUrls.local[0]);
    page.setDefaultTimeout(14000);
    const click = async (name) =>
      page.getByRole("button", { name, exact: true }).click();
    try {
      const shot = async (name) => {
        if (process.env.CLEO_SCREENSHOTS)
          await page.getByRole("dialog").screenshot({
            animations: "disabled",
            path:
              process.env.CLEO_SCREENSHOTS + "/" + name + "-" + width + ".png",
          });
      };
      const browse = async () => {
        if (width < 720) await click("Browse files");
      };
      await page.evaluate(
        () => (document.documentElement.dataset.theme = "dark"),
      );
      await click("Artifacts");
      await page.getByText("Save and restore.md").waitFor();
      await shot("tree");
      await click("root.json");
      await page.getByText('"Orders API"', { exact: true }).waitFor();
      await shot("root");
      const [root] = await Promise.all([
        page.waitForEvent("download"),
        click("Download file"),
      ]);
      assert.equal(root.suggestedFilename(), "root.json");
      const data = JSON.parse(await readFile(await root.path(), "utf8"));
      assert.equal(data.version, 1);
      assert.equal(data.title, "Order processing");
      assert.equal(data.edges[0].source, data.nodes[0].id);
      await browse();
      await click("Plans");
      assert.equal(await page.getByText("API migration.md").count(), 0);
      await click("Plans");
      await click("Save and restore.md");
      await page
        .getByRole("heading", { name: "When edits conflict" })
        .waitFor();
      assert.ok(
        await page
          .locator(".file-body")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      await shot("files");
      await page.evaluate(
        () => (document.documentElement.dataset.theme = "light"),
      );
      await shot("light");
      await browse();
      await page.getByLabel("Filter files").fill("guidelines");
      assert.equal(
        await page
          .locator(".file-tree")
          .getByText("Save and restore.md")
          .count(),
        0,
      );
      await click("Canvas guidelines.md");
      await page.getByRole("heading", { name: "Canvas guidelines" }).waitFor();
      await browse();
      await click("New file in Instructions");
      await page.getByLabel("File name").fill("Naming rules");
      const body = page.getByRole("textbox", { name: "File contents" });
      await body.fill("Use **short names**.");
      await click("Save file");
      await page.getByText("File saved.").filter({ visible: true }).waitFor();
      await browse();
      await click("root.json");
      await browse();
      await click("API migration.md");
      await page.getByRole("heading", { name: "API migration" }).waitFor();
      await browse();
      await click("Naming rules.md");
      await page.getByText("short names", { exact: true }).waitFor();
      await browse();
      const importFile = async (name, source) => {
        const [picker] = await Promise.all([
          page.waitForEvent("filechooser"),
          click("Import file"),
        ]);
        await picker.setFiles({
          name,
          mimeType: "text/plain",
          buffer: Buffer.from(source),
        });
      };
      await importFile("bad.json", "[");
      await page
        .getByText("This file contains invalid JSON.")
        .filter({ visible: true })
        .waitFor();
      const beforeImport = files.size;
      const config = '{"version":1,"region":"local"}';
      await importFile("config.json", config);
      await page.getByText('"region"', { exact: true }).waitFor();
      assert.equal(files.size, beforeImport);
      await click("Edit file");
      assert.equal(await body.inputValue(), config);
      await page.getByLabel("Folder", { exact: true }).selectOption("plans");
      await click("Save file");
      await page.getByText("File saved.").filter({ visible: true }).waitFor();
      assert.equal(
        [...files.values()].at(-1).versions[0].document.folder,
        "plans",
      );
      await click("Close");
      await click("Project sources");
      await click("Ask Cleo");
      await click("Open artifact");
      await page
        .locator(".file-prose strong")
        .filter({ hasText: "Two outcomes" })
        .waitFor();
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
        .getByRole("button", { name: "Save file" })
        .boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      await click("Save file");
      await page.getByRole("button", { name: "Attach to Cleo" }).waitFor();
      await click("Edit file");
      const area = body;
      const source = await area.inputValue();
      await area.fill(source.replace("Store", "Durable store"));
      await click("Back to research");
      await click("Artifacts");
      assert.match(await area.inputValue(), /Durable store/);
      await click("Save file");
      await page.getByText("File saved.").filter({ visible: true }).waitFor();
      await click("File options");
      await page.getByRole("menuitem", { name: "Compare versions" }).click();
      await page.locator("pre").filter({ hasText: "Durable store" }).waitFor();
      await click("Attach to Cleo");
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
      await page.goto(server.resolvedUrls.local[0] + "?viewer");
      await click("Artifacts");
      assert.equal(
        await page.locator('[aria-label="Project sources"]').count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("button", { name: /New file in|Import file/ })
          .count(),
        0,
      );
      await click("Naming rules.md");
      await page.getByText("short names", { exact: true }).waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: /Edit file|Attach to Cleo|Save file/ })
          .count(),
        0,
      );
      await click("File options");
      await page.getByRole("menuitem", { name: "Source" }).click();
      await page.getByText("Use **short names**.", { exact: true }).waitFor();
      assert.equal(await page.locator(".file-reader textarea").count(), 0);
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
