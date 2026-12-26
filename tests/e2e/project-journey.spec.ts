import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const baseURL = process.env.BASE_URL || "http://localhost:5000";
const authLog = process.env.E2E_AUTH_LOG;

test.skip(
  !authLog && !process.env.CI,
  "requires a disposable identity service with its development email log",
);

async function register(page: Page, email: string) {
  const request: APIRequestContext = page.request;
  const csrf = await request.get("/api/v1/auth/csrf-token");
  expect(csrf.status()).toBe(200);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const headers = { Origin: baseURL, "X-CSRF-Token": csrfToken };
  const response = await request.post("/api/v1/auth/register", {
    headers,
    data: {
      email,
      password: `Journey-${Date.now()}-password!`,
      firstName: "Journey",
      lastName: "Tester",
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  let verificationUrl = "";
  await expect
    .poll(
      async () => {
        const log = await readFile(authLog!, "utf8");
        for (const line of log.split("\n")) {
          try {
            const entry = JSON.parse(line) as { to?: string; body?: string };
            if (entry.to === email)
              verificationUrl =
                entry.body?.match(
                  /https?:\/\/\S+\/verify-email\?token=\S+/,
                )?.[0] || "";
          } catch {
            /* Ignore non-JSON startup messages. */
          }
        }
        return !!verificationUrl;
      },
      { timeout: 15000 },
    )
    .toBe(true);
  const token = new URL(verificationUrl).searchParams.get("token");
  expect(token).toBeTruthy();
  const verified = await request.post("/api/v1/auth/verify-email", {
    headers,
    data: { token },
  });
  expect(verified.status(), await verified.text()).toBe(200);
}

test("@authenticated creates, saves, shares, and enforces viewer access", async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  const suffix = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const ownerEmail = `owner-${suffix}@example.test`;
  const editorEmail = `editor-${suffix}@example.test`;
  const editorContext = await browser.newContext({ baseURL });
  const editor = await editorContext.newPage();
  try {
    await register(page, ownerEmail);
    await register(editor, editorEmail);
    await page.goto("/home");
    await page.getByRole("button", { name: "New project" }).first().click();
    const title = `P${suffix.slice(-10)}`;
    await page.getByRole("textbox", { name: "Project name" }).fill(title);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/workspace\//);
    const createdToast = page
      .getByRole("status")
      .filter({ hasText: "Project created" });
    await createdToast
      .getByRole("button", { name: "Dismiss notification" })
      .click();
    const projectURL = page.url();
    await page.goto("/home");
    const projectCard = page
      .locator(".dashboard-workspace-card")
      .filter({ hasText: title });
    await projectCard.getByRole("button", { name: "Add to favorites" }).click();
    await expect(
      projectCard.getByRole("button", { name: "Remove from favorites" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    const persistedCard = page
      .locator(".dashboard-workspace-card")
      .filter({ hasText: title });
    await expect(
      persistedCard.getByRole("button", { name: "Remove from favorites" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.goto(projectURL);
    await page.getByRole("button", { name: "Essential only" }).click();
    const blank = page.getByRole("button", { name: "Start blank" });
    await blank.click();
    await expect(
      page.getByRole("region", { name: "Notifications (F8)" }).locator("ol"),
    ).toHaveCSS("pointer-events", "none");
    const ownerSave = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/api\/v1\/workspaces\/[^/]+\/canvas$/.test(
          new URL(response.url()).pathname,
        ),
      { timeout: 15000 },
    );
    await page.getByRole("button", { name: "Add sticky note" }).click();
    const ownerSaveResponse = await ownerSave;
    expect(ownerSaveResponse.status(), await ownerSaveResponse.text()).toBe(
      200,
    );
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.locator(".react-flow__node").first().click();
    await page.getByRole("button", { name: "Style Customization" }).click();
    await page.getByPlaceholder("e.g. #1E1E2F").fill("#ddeeff");
    await page.getByPlaceholder("e.g. #3A3A4F").fill("#123456");
    await expect(
      page.locator(".react-flow__node .node__paper .sheet-fill"),
    ).toHaveCSS("fill", "rgb(221, 238, 255)");
    await expect(
      page.locator(".react-flow__node .node__ink .pencil2"),
    ).toHaveCSS("stroke", "rgb(18, 52, 86)");
    const theme = page
      .getByText("Visual Theme")
      .locator("..")
      .locator("select");
    await theme.selectOption("glass");
    await expect(page.locator(".react-flow__node .node__paper")).toHaveCSS(
      "opacity",
      "0.45",
    );
    await theme.selectOption("minimal");
    await expect(page.locator(".react-flow__node .node__paper")).toHaveCSS(
      "opacity",
      "0",
    );
    await theme.selectOption("neon");
    await expect(page.locator(".react-flow__node .node__ink")).toHaveCSS(
      "filter",
      /drop-shadow/,
    );
    await theme.selectOption("default");
    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("button", { name: /Paste or edit JSON/ }).click();
    await page.getByRole("textbox", { name: "Diagram JSON" }).fill(
      JSON.stringify({
        title: "Inserted step",
        nodes: [
          {
            id: "imported-step",
            type: "workflow-task",
            position: { x: 0, y: 0 },
            data: { label: "Imported step" },
          },
        ],
        edges: [],
      }),
    );
    await page.getByRole("button", { name: "Validate and preview" }).click();
    await expect(page.getByText("1 nodes · 0 connections")).toBeVisible();
    await page
      .getByRole("button", { name: "Insert into this diagram" })
      .click();
    await page.getByRole("button", { name: "Import diagram" }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.locator(".react-flow__node").first().click();
    await page.keyboard.press("Control+d");
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.keyboard.press("Control+s");
    await expect(
      page.getByRole("status", { name: "All changes saved" }),
    ).toBeVisible({
      timeout: 15000,
    });
    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await expect(
      page.locator(".react-flow__node .node__paper .sheet-fill"),
    ).toHaveCSS("fill", "rgb(221, 238, 255)");
    await expect(
      page.locator(".react-flow__node .node__ink .pencil2"),
    ).toHaveCSS("stroke", "rgb(18, 52, 86)");
    let deleteRequests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "DELETE" &&
        /\/api\/v1\/workspaces\/[^/]+$/.test(new URL(request.url()).pathname)
      )
        deleteRequests++;
    });
    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("button", { name: "Delete Project" }).click();
    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog).toContainText(title);
    await deleteDialog.getByRole("button", { name: "Cancel" }).click();
    expect(deleteRequests).toBe(0);
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.getByRole("button", { name: "Share project" }).click();
    const inviteButton = page.getByRole("button", {
      name: "Invite",
      exact: true,
    });
    const access = page.getByLabel("Access for new collaborator");
    await expect(access).toHaveValue("view");
    await page.getByLabel("Email address").fill(editorEmail);
    await inviteButton.click();
    const cancelInvite = page.getByRole("button", { name: "Cancel invite" });
    await expect(cancelInvite).toBeVisible();
    const pending = await editor.request.get("/api/v1/project-invitations");
    const { invitations } = (await pending.json()) as {
      invitations: { id: string; permission: string }[];
    };
    expect(invitations).toHaveLength(1);
    expect(invitations[0].permission).toBe("view");
    await cancelInvite.click();
    await expect(cancelInvite).toHaveCount(0);
    const token = (await (
      await editor.request.get("/api/v1/auth/csrf-token")
    ).json()) as { csrfToken: string };
    const canceled = await editor.request.post(
      "/api/v1/project-invitations/" + invitations[0].id,
      {
        headers: { Origin: baseURL, "X-CSRF-Token": token.csrfToken },
        data: { decision: "accept" },
      },
    );
    expect(canceled.status()).toBe(404);
    await page.getByLabel("Email address").fill(editorEmail);
    await access.selectOption("edit");
    await inviteButton.click();
    await expect(page.getByText(editorEmail, { exact: true })).toBeVisible();
    await expect(access).toHaveValue("view");
    const projectPath = `/api/v1/workspaces/${new URL(projectURL).pathname.split("/").pop()}`;
    expect((await editor.request.get(projectPath + "/role")).status()).toBe(
      403,
    );
    await editor.goto("/home");
    await editor.getByRole("button", { name: "Essential only" }).click();
    const inbox = editor.getByRole("region", { name: "Project invitations" });
    await expect(inbox).toContainText(title);
    await expect(inbox).toContainText("Can edit");
    await inbox.getByRole("button", { name: "Accept and open" }).click();
    await expect(editor).toHaveURL(projectURL);
    await expect(editor.locator(".react-flow__node")).toHaveCount(1);
    await expect(
      editor.getByRole("button", { name: "Share project" }),
    ).toHaveCount(0);
    const canvasPoint = await editor.locator(".react-flow").evaluate((flow) => {
      const rect = flow.getBoundingClientRect();
      for (let y = rect.top + 80; y < rect.bottom - 80; y += 80)
        for (let x = rect.left + 80; x < rect.right - 80; x += 80) {
          const target = document.elementFromPoint(x, y);
          if (target?.classList.contains("react-flow__pane")) return { x, y };
        }
      return null;
    });
    expect(canvasPoint).toBeTruthy();
    let offset = 0;
    await expect
      .poll(
        async () => {
          offset = (offset + 8) % 40;
          await editor.mouse.move(canvasPoint!.x + offset, canvasPoint!.y);
          return page.locator("[data-collaborator-cursor]").count();
        },
        { timeout: 15000 },
      )
      .toBe(1);
    await editor.getByRole("button", { name: "Project menu" }).click();
    await expect(
      editor.getByRole("button", { name: "Duplicate Project" }),
    ).toHaveCount(0);
    await editor.keyboard.press("Escape");
    const editorSave = editor.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/api\/v1\/workspaces\/[^/]+\/canvas$/.test(
          new URL(response.url()).pathname,
        ) &&
        response.status() === 200,
    );
    await editor.getByRole("button", { name: "Add sticky note" }).click();
    await expect(editor.locator(".react-flow__node")).toHaveCount(2);
    await editorSave;
    await expect(
      editor.getByRole("status", { name: "All changes saved" }),
    ).toBeVisible({
      timeout: 15000,
    });
    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    const csrf = (await (
      await editor.request.get("/api/v1/auth/csrf-token")
    ).json()) as { csrfToken: string };
    for (const path of ["/collaborators", "/view-link"]) {
      expect(
        (
          await editor.request.post(projectPath + path, {
            headers: { Origin: baseURL, "X-CSRF-Token": csrf.csrfToken },
            data: { email: ownerEmail, permission: "edit", hours: 1 },
          })
        ).status(),
      ).toBe(403);
    }
    // Changing an editor to a viewer must block further changes on both sides.
    await page.getByRole("button", { name: "Share project" }).click();
    const collaborator = page
      .getByRole("listitem")
      .filter({ hasText: editorEmail });
    await collaborator.getByRole("combobox").selectOption("view");
    await expect(collaborator.getByRole("combobox")).toHaveValue("view");
    await expect(editor.getByText("View only", { exact: true })).toBeVisible({
      timeout: 22000,
    });
    await expect(editor.locator(".react-flow__node")).toHaveCount(2);
    await expect(
      editor.getByRole("button", { name: "Add sticky note" }),
    ).toBeDisabled();
    await expect(
      editor.getByRole("button", { name: "Infrastructure zone" }),
    ).toBeDisabled();
    await expect(
      editor.getByRole("button", { name: "Annotation tool" }),
    ).toBeDisabled();
    await editor.locator(".react-flow__node").first().click();
    await editor.keyboard.press("Delete");
    await expect(editor.locator(".react-flow__node")).toHaveCount(2);
    const viewerToken = (await (
      await editor.request.get("/api/v1/auth/csrf-token")
    ).json()) as { csrfToken: string };
    const canvasPath = `/api/v1/workspaces/${new URL(projectURL).pathname.split("/").pop()}/canvas`;
    const canvas = await (await editor.request.get(canvasPath)).json();
    const denied = await editor.request.post(canvasPath, {
      headers: { Origin: baseURL, "X-CSRF-Token": viewerToken.csrfToken },
      data: { nodes: [], edges: [], baseRevision: canvas.revision },
    });
    expect(denied.status()).toBe(403);
    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    // Copies use a valid title and retain their canvas. Confirmed deletion
    // should remove the copy without affecting the original project.
    await page.getByRole("button", { name: "Project menu" }).click();
    const duplicateResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/api\/v1\/workspaces\/[^/]+\/duplicate$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await page.getByRole("button", { name: "Duplicate Project" }).click();
    const duplicated = await duplicateResponse;
    expect(duplicated.status()).toBe(201);
    const copy = (await duplicated.json()) as { id: string; title: string };
    expect(copy.title.length).toBeLessThanOrEqual(16);
    expect(copy.title).toMatch(/^[a-zA-Z0-9\-_\s]+$/);
    await expect
      .poll(
        async () => {
          const response = await page.request.get(
            `/api/v1/workspaces/${copy.id}/canvas`,
          );
          if (!response.ok()) return -1;
          const value = (await response.json()) as { nodes: unknown[] };
          return value.nodes.length;
        },
        { timeout: 20000 },
      )
      .toBe(2);
    await page.goto(`/workspace/${copy.id}`);
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await page.getByRole("button", { name: "Project menu" }).click();
    await page.getByRole("button", { name: "Delete Project" }).click();
    const confirmedDelete = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        new URL(response.url()).pathname === `/api/v1/workspaces/${copy.id}`,
    );
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete project" })
      .click();
    expect((await confirmedDelete).status()).toBe(204);
    await expect(page).toHaveURL(/\/home$/);
    expect(deleteRequests).toBe(1);
    await page.goto(projectURL);
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    // The other account saved an edit while the owner was connected. If the
    // browser cached that remote update as a draft, use the two saved notes.
    const review = page.getByRole("button", { name: "Review", exact: true });
    if (await review.isVisible()) {
      await review.click();
      await page.getByRole("button", { name: "Load saved version" }).click();
      await page.getByRole("button", { name: "Discard and reload" }).click();
      await expect(review).toHaveCount(0);
    }
    // A viewer can inspect a folded drawing without changing the owner's view.
    await expect(
      page.getByRole("button", { name: "Add sticky note" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Select tool" }).click();
    await page.keyboard.press("Control+a");
    const foldSelection = page.getByRole("button", { name: "Fold selection" });
    await expect(foldSelection).toBeVisible();
    await foldSelection.click();
    await page.getByLabel("Stack name").fill("Notes");
    await page.getByRole("button", { name: "Fold", exact: true }).click();
    await page.keyboard.press("Control+s");
    await expect(
      page.getByRole("status", { name: "All changes saved" }),
    ).toBeVisible({ timeout: 15000 });
    await editor.reload();
    const openNotes = editor.getByRole("button", { name: "Open Notes stack" });
    await expect(openNotes).toBeVisible();
    await openNotes.click();
    await expect(editor.locator(".react-flow__node")).toHaveCount(2);
    await expect(
      editor.getByRole("button", { name: "Ungroup Notes" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Open Notes stack" }),
    ).toBeVisible();
    await editor.reload();
    await expect(openNotes).toBeVisible();
  } finally {
    await editorContext.close();
  }
});

test("@authenticated builds an order flow, edits a branch and saves the result", async ({
  page,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  const suffix = Date.now().toString(36);
  await register(page, `orders-${suffix}@example.test`);
  await page.goto("/home");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page
    .getByRole("textbox", { name: "Project name" })
    .fill(`Orders ${suffix}`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/workspace\//);
  await page.getByRole("button", { name: "Essential only" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const cards = page.getByRole("button", { name: /Order processing/ });
  await expect(cards).toBeVisible();
  await cards.click();
  const nodes = page.locator(".react-flow__node");
  const edges = page.locator(".react-flow__edge");
  await expect(nodes).toHaveCount(6);
  await expect(edges).toHaveCount(5);
  await page.keyboard.press("h");
  await expect(button("Pan canvas")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("v");
  await nodes.getByTitle("Fulfillment", { exact: true }).click();
  await button("Add connected step").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Search destinations").fill("redis");
  await dialog.getByLabel("Display name").fill("Job cache");
  await dialog.getByLabel("Arrow label").fill("SET");
  await button("Add and connect").click();
  await expect(nodes).toHaveCount(7);
  await expect(edges).toHaveCount(6);
  await button("Undo").click();
  await expect(nodes).toHaveCount(6);
  await expect(edges).toHaveCount(5);
  await button("Redo").click();
  await expect(nodes).toHaveCount(7);
  await expect(edges).toHaveCount(6);
  await nodes.filter({ hasText: "Job cache" }).click();
  const input = page.getByLabel("Display name");
  await input.fill("");
  await input.pressSequentially("Result cache");
  await button("Undo").click();
  await expect(nodes.filter({ hasText: "Job cache" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await nodes.getByTitle("Fulfillment", { exact: true }).click();
  await nodes
    .filter({ hasText: "Job cache" })
    .click({ modifiers: ["Control"] });
  await expect(button("Duplicate selection")).toBeVisible();
  await page.keyboard.press("Control+d");
  await expect(nodes).toHaveCount(9);
  await expect(edges).toHaveCount(7);
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(7);
  await expect(edges).toHaveCount(6);
  await page.keyboard.press("Control+s");
  await expect(
    page.getByRole("status", { name: "All changes saved" }),
  ).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(nodes).toHaveCount(7);
  await expect(nodes.filter({ hasText: "Job cache" })).toHaveCount(1);
  await expect(edges).toHaveCount(6);
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(0);
});

test("@authenticated maps GitHub and rotates a revocable guest link", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  await register(page, `maps-${Date.now()}@example.test`);
  if (!process.env.E2E_LIVE_GITHUB)
    await page.route("**/api/v1/github/map", (route) =>
      route.fulfill({
        json: {
          repo: "Andiewitz/Meshwork-Studio",
          tree: "a".repeat(40),
          files: 833,
          partial: false,
          modules: [
            { path: "client/package.json", dependencies: ["React"] },
            { path: "server/go.mod", dependencies: ["Redis"] },
          ],
        },
      }),
    );
  await page.goto("/home");
  await page.getByRole("link", { name: "See Your Project" }).first().click();
  await page.getByRole("button", { name: "Essential only" }).click();
  await page
    .getByLabel("GitHub repository", { exact: true })
    .fill("Andiewitz/Meshwork-Studio");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Map repository").click();
  await expect(page.getByText("Repository evidence")).toBeVisible({
    timeout: 22000,
  });
  const count = await page.locator(".react-flow__node").count();
  expect(count).toBeGreaterThan(2);
  await page.getByLabel("Preview", { exact: true }).selectOption("1");
  await expect(
    page.getByText("The project will include the full map."),
  ).toBeVisible();
  await button("Create editable project").click();
  await expect(page).toHaveURL(/\/workspace\//);
  // The preview stays mounted while the editor chunk loads. Count only
  // editable nodes so this cannot pass against a stale preview.
  const importedNodes = page.locator(".workspace-canvas .react-flow__node");
  await expect(importedNodes).toHaveCount(count, { timeout: 20000 });
  await page.reload();
  await expect(importedNodes).toHaveCount(count, { timeout: 20000 });
  await button("Project menu").click();
  await expect(page.getByText("Check GitHub for updates")).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Share project").click();
  await page.getByLabel("Link expires in").selectOption("1");
  await button("Create link").click();
  const url = page.getByLabel("View-only URL");
  const first = await url.inputValue();
  expect(new URL(first).hash.length).toBe(23);
  const guest = await browser.newPage({ baseURL });
  try {
    await guest.goto(first);
    await expect(guest.locator(".react-flow__node")).toHaveCount(count);
    await expect(
      guest.getByRole("button", { name: "Share project" }),
    ).toHaveCount(0);
    await button("Replace link").click();
    await expect(url).not.toHaveValue(first);
    const second = await url.inputValue();
    await guest.reload();
    await expect(guest.getByText(/expired or been revoked/)).toBeVisible();
    await guest.goto(second);
    await expect(guest.locator(".react-flow__node")).toHaveCount(count);
    await button("Revoke").click();
    await expect(page.getByText("Link revoked.")).toBeVisible();
    await guest.reload();
    await expect(guest.getByText(/expired or been revoked/)).toBeVisible();
  } finally {
    await guest.close();
  }
});

test("@authenticated opens Cleo over the canvas, asks a question, and searches without sending the canvas", async ({
  page,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  await register(page, `jenkos-${Date.now()}@example.test`);
  await page.goto("/home");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Orders");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Essential only" }).click();
  await page.getByRole("button", { name: /Order processing/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(6);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.route("**/api/v1/ai/chat", async (route) => {
    const body = route.request().postDataJSON();
    const message = body.webSearch
      ? {
          content: "Current documentation",
          sources: [{ url: "https://redis.io/", title: "Redis documentation" }],
        }
      : body.messages.at(-1).content.includes("Asynchronous")
        ? { content: "Queue selected." }
        : {
            content: "One decision first.",
            tool_calls: [
              {
                id: "ask-1",
                function: {
                  name: "ask_questions",
                  arguments: JSON.stringify({
                    questions: [
                      {
                        question: "How should jobs run?",
                        options: ["Asynchronous", "Synchronous"],
                      },
                    ],
                  }),
                },
              },
            ],
          };
    if (body.webSearch)
      expect(body.messages).toEqual([{ role: "user", content: "Redis TTL" }]);
    await route.fulfill({ json: { choices: [{ message }] } });
  });
  await button("Open AI chat").click();
  const dock = page.locator("#workspace-ai-chat");
  const canvas = page.locator(".workspace-visible-frame");
  await expect(dock).toBeVisible();
  const d = await dock.boundingBox(),
    c = await canvas.boundingBox();
  if (!c || !d) throw Error("Missing canvas or dock");
  expect(d.x + d.width).toBeLessThanOrEqual(c.x + 1);
  await button("Check diagram").click();
  await expect(page.getByText("Canvas check", { exact: false })).toBeVisible();
  const input = page.getByLabel("Message Cleo");
  await input.fill("Design a worker");
  await button("Send").click();
  await button("Asynchronous").click();
  await button("Continue with answers").click();
  await expect(
    page.getByText("Queue selected.", { exact: false }),
  ).toBeVisible();
  await button("Web search").click();
  await input.fill("Redis TTL");
  await dock.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Redis documentation" }),
  ).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(6);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileDock = await dock.boundingBox(),
    mobileCanvas = await canvas.boundingBox();
  if (!mobileCanvas || !mobileDock)
    throw Error("Missing mobile canvas or dock");
  expect(mobileCanvas.y + mobileCanvas.height).toBeLessThanOrEqual(
    mobileDock.y + 1,
  );
  await dock.getByRole("button", { name: "Close AI chat" }).click();
  await expect(dock).toBeHidden();
});

test("@authenticated presentation follows both branches without disturbing the editor", async ({
  page,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  await register(page, `presentation-${Date.now()}@example.test`);
  await page.goto("/home");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Checkout");
  await page.getByRole("button", { name: "Create project" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Essential only").click();
  await expect(button("Present diagram")).toBeDisabled();
  await page.getByRole("button", { name: /Order processing/ }).click();
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(6);
  await nodes.getByTitle("Storefront", { exact: true }).click();
  await page.getByLabel("Display name").fill("Web shop");
  await button("Present diagram").click();
  const talk = page.getByRole("dialog", { name: "Checkout" });
  const title = talk.locator(".talk-info h2");
  await expect(title).toHaveText("Web shop");
  const viewport = page.locator(".react-flow__viewport").first();
  const before = await viewport.getAttribute("style");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+d");
  await page.keyboard.press("ArrowRight");
  await expect(title).toHaveText("Gateway");
  await button("Next").click();
  await expect(title).toHaveText("Orders API");
  await expect(talk).toContainText("fulfillment can run separately");
  await expect(
    talk.getByRole("group", { name: "Choose a path" }),
  ).toBeVisible();
  await page.keyboard.press("1");
  await expect(title).toHaveText("Postgres");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("2");
  await expect(title).toHaveText("Order events");
  await button("Autoplay").click();
  await expect(title).toHaveText("Fulfillment", { timeout: 8000 });
  await button("Replay").click();
  await expect(title).toHaveText("Web shop");
  await page.keyboard.press("o");
  await expect(title).toHaveText("Choose a starting point");
  await talk
    .locator(".react-flow__node")
    .getByTitle("Orders API", { exact: true })
    .click();
  await expect(title).toHaveText("Orders API");
  await page.keyboard.press("Escape");
  await expect(talk).toHaveCount(0);
  await expect(nodes).toHaveCount(6);
  await expect(page.locator(".react-flow__edge")).toHaveCount(5);
  await expect(page.locator(".react-flow__node.selected")).toContainText(
    "Web shop",
  );
  expect(await viewport.getAttribute("style")).toEqual(before);
  await button("Undo").click();
  await expect(nodes.getByTitle("Storefront", { exact: true })).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 800 });
  await button("Project menu").click();
  await button("Presentation mode").click();
  await expect(talk).toBeVisible();
  await button("Exit presentation").click();
  await expect(talk).toHaveCount(0);
});

test("@authenticated folds a selection, moves the original components and opens locally in a presentation", async ({
  page,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  await register(page, `folds-${Date.now()}@example.test`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/home");
  await button("New project").first().click();
  await page
    .getByRole("textbox", { name: "Project name" })
    .fill("Order journey");
  await button("Create project").click();
  await button("Essential only").click();
  await page.getByRole("button", { name: /Order processing/ }).click();
  const nodes = page.locator(".react-flow__node");
  const edges = page.locator(".react-flow__edge");
  await expect(nodes).toHaveCount(6);
  const canvasPath = `/api/v1/workspaces/${new URL(page.url()).pathname.split("/").pop()}/canvas`;
  async function save() {
    await page.keyboard.press("Control+s");
    await expect(
      page.getByRole("status", { name: "All changes saved" }),
    ).toBeVisible({ timeout: 15000 });
    const response = await page.request.get(canvasPath);
    expect(response.ok()).toBe(true);
    return (await response.json()) as {
      nodes: {
        id: string;
        position: { x: number; y: number };
        data: { label: string; fold?: { label: string; closed: boolean } };
      }[];
      edges: {
        id: string;
        source: string;
        target: string;
        data: { label: string };
      }[];
    };
  }
  const before = await save();
  const names = ["Gateway", "Orders API", "Postgres"];
  for (const label of names) {
    await nodes
      .getByTitle(label, { exact: true })
      .click({ modifiers: label === names[0] ? [] : ["Control"] });
  }
  await expect(button("Fold selection")).toBeVisible();
  await page.keyboard.press("Control+g");
  await page.getByLabel("Stack name").fill("Checkout");
  await button("Fold").click();
  await expect(nodes).toHaveCount(4);
  await button("Undo").click();
  await expect(nodes).toHaveCount(6);
  await button("Redo").click();
  await expect(nodes).toHaveCount(4);
  await expect(edges).toHaveCount(3);
  const labels = page.locator(".react-flow__edgelabel-renderer");
  await expect(labels.getByText("OrderPlaced", { exact: true })).toBeVisible();
  await expect(labels.getByText("HTTPS", { exact: true })).toBeVisible();
  await expect(edges.locator("path.head")).toHaveCount(3);

  const card = page.locator(".fold-card");
  const box = await card.boundingBox();
  if (!box) throw Error("Missing stack");
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 16, y - 80, { steps: 12 });
  await page.mouse.up();
  const saved = await save();
  expect(saved.nodes).toHaveLength(6);
  expect(saved.edges).toEqual(before.edges);
  expect(saved.edges.find((e) => e.data.label === "OrderPlaced")?.source).toBe(
    before.nodes.find((n) => n.data.label === "Orders API")?.id,
  );
  const shifts = new Set<string>();
  for (const n of saved.nodes) {
    const original = before.nodes.find((item) => item.id === n.id);
    if (!original) throw Error("Unexpected synthetic node");
    if (names.includes(n.data.label)) {
      expect(n.data.fold).toMatchObject({ label: "Checkout", closed: true });
      const dy = n.position.y - original.position.y;
      expect(dy).toBeLessThan(-20);
      shifts.add(
        [n.position.x - original.position.x, dy]
          .map((v) => v.toFixed(4))
          .join(","),
      );
    } else expect(n.position).toEqual(original.position);
  }
  expect(shifts.size).toBe(1);
  await page.reload();
  await expect(nodes).toHaveCount(4);
  await button("Present diagram").click();
  const talk = page.getByRole("dialog", { name: "Order journey" });
  await expect(talk.locator(".react-flow__node")).toHaveCount(4);
  await talk.getByRole("button", { name: "Start", exact: true }).click();
  await button("Next").click();
  const title = talk.locator(".talk-info h2");
  await expect(title).toHaveText("Checkout");
  await talk.getByRole("button", { name: "Open Checkout stack" }).click();
  await expect(title).toHaveText("Gateway");
  await button("Next").click();
  await expect(title).toHaveText("Orders API");
  await expect(talk.locator(".react-flow__node")).toHaveCount(6);
  await expect(
    talk.getByRole("button", { name: "Ungroup Checkout" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(talk).toHaveCount(0);
  await expect(nodes).toHaveCount(4);
  await card.click();
  await expect(nodes).toHaveCount(6);
  await expect(edges).toHaveCount(5);
  await button("Rename Checkout stack").click();
  await page.getByLabel("Stack name").fill("Payments");
  await button("Rename").click();
  await button("Fold Payments back").click();
  await button("Open Payments stack").click();
  await button("Ungroup Payments").click();
  await expect(page.locator(".fold-frame")).toHaveCount(0);
  const released = await save();
  expect(released.nodes.every((n) => !n.data.fold)).toBe(true);
  expect(released.edges).toEqual(before.edges);
});

test("@authenticated browses and inserts illustrated components by keyboard and pointer", async ({
  page,
}) => {
  test.setTimeout(90000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(authLog).toBeTruthy();
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  await register(page, `library-${Date.now()}@example.test`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/home");
  await button("New project").first().click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Library");
  await button("Create project").click();
  await button("Essential only").click();
  await button("Start blank").click();
  const library = page.getByRole("dialog", { name: "Components" });
  const search = library.getByLabel("Search node catalog");
  await button("Add component").click();
  await expect(search).toBeFocused();
  await expect(
    library.getByRole("heading", { name: "Networking" }),
  ).toBeVisible();
  await search.fill("postgres");
  await search.press("ArrowDown");
  await expect(button("Database")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(library).toHaveCount(0);
  const nodes = page.locator(".react-flow__node");
  await expect(nodes.locator('[data-shape="database"]')).toBeVisible();
  await button("Add component").click();
  await search.fill("workflow decision");
  await search.press("Enter");
  await expect(nodes.locator('[data-shape="decision"]')).toBeVisible();
  const [a, b] = await nodes.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().toJSON()),
  );
  expect(a.bottom <= b.top || b.bottom <= a.top).toBe(true);
  await button("Undo").click();
  await expect(nodes).toHaveCount(1);
  const viewport = page.viewportSize();
  if (!viewport) throw Error("Missing viewport");
  await page.mouse.click(viewport.width - 18, 150, { button: "right" });
  await expect(button("Browse all nodes")).toBeVisible();
  await expect(library).toBeInViewport({ ratio: 1 });
  await button("Browse all nodes").click();
  await page.setViewportSize({ width: 360, height: 650 });
  await expect(library).toBeInViewport({ ratio: 1 });
  await library.getByLabel("Component group").selectOption("Data pipeline");
  await expect(library.locator("[data-component]")).toHaveCount(6);
  expect(await library.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await search.fill("unknown-xyz");
  await expect(library.getByText(/No matching components/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(library).toHaveCount(0);
  await expect(nodes).toHaveCount(1);
});

test("@authenticated connects a private MCP assistant and reviews destructive edits", async ({
  page,
}) => {
  test.skip(
    !process.env.E2E_CONNECTOR,
    "Requires Connector Service with Test assistant callback",
  );
  test.setTimeout(100000);
  expect(process.env.NODE_ENV).toBe("test");
  expect(new URL(baseURL).hostname).toBe("localhost");
  const origin = "http://localhost:5011",
    redirect_uri = "http://127.0.0.1:4911/callback",
    resource = origin + "/mcp";
  const bad = await fetch(origin + "/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      redirect_uris: ["https://invalid.example/callback"],
    }),
  });
  expect(bad.status).toBe(400);
  const client = await fetch(origin + "/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      redirect_uris: [redirect_uri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(client.status).toBe(201);
  const { client_id } = await client.json();
  const verifier = randomBytes(40).toString("base64url");
  const params = new URLSearchParams({
    response_type: "code",
    redirect_uri,
    client_id,
    resource,
    state: "test-state",
    scope: "diagrams",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const auth = await fetch(origin + "/authorize?" + params.toString(), {
    redirect: "manual",
  });
  expect(auth.status).toBe(302);
  const request = auth.headers.get("location");
  if (!request) throw Error("Missing consent redirect");
  await register(page, "connector-" + String(Date.now()) + "@example.test");
  await page.route(redirect_uri + "**", (route) =>
    route.fulfill({ body: "Connected" }),
  );
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(request);
  await button("Essential only").click();
  await button("Connect Test assistant").click({ timeout: 18000 });
  await page.waitForURL(redirect_uri + "**");
  const callback = new URL(page.url());
  expect(callback.searchParams.get("state")).toBe("test-state");
  const exchange = async (data: Record<string, string>) =>
    fetch(origin + "/token", {
      method: "POST",
      body: new URLSearchParams({ resource, client_id, ...data }),
    });
  const response = await exchange({
    code: callback.searchParams.get("code") ?? "",
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri,
  });
  expect(response.status).toBe(200);
  let token = (await response.json()) as {
    access_token: string;
    refresh_token: string;
  };
  let counter = 0;
  const rpc = async (method: string, params: unknown = {}) =>
    fetch(resource, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token.access_token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++counter, method, params }),
    });
  const init = await (
    await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "Test assistant", version: "1" },
    })
  ).json();
  expect(init.result.serverInfo.name).toBe("meshwork");
  const tools = await (await rpc("tools/list")).json();
  expect(tools.result.tools.map((t: { name: string }) => t.name)).toEqual(
    expect.arrayContaining([
      "list_projects",
      "get_diagram",
      "create_diagram",
      "get_component_catalog",
      "update_diagram",
      "preview_diagram",
      "inspect_diagram",
      "organize_diagram",
      "propose_destructive_change",
      "get_change_status",
      "list_artifacts",
      "read_artifact",
      "compare_artifact_versions",
      "propose_artifact_revision",
      "validate_patch",
      "preview_patch",
      "propose_patch",
      "trace_flow",
      "get_subgraph",
      "search_project_evidence",
      "read_project_evidence",
    ]),
  );
  const invoke = async (name: string, args: object, blocked = false) => {
    const result = await (
      await rpc("tools/call", { name, arguments: args })
    ).json();
    expect(
      !!result.result?.isError,
      result.result?.content?.[0]?.text?.slice(0, 180) ?? result.error?.message,
    ).toBe(blocked);
    return result.result.structuredContent;
  };
  const spec = {
    requestKey: "new-test-project",
    title: "Payment flow",
    components: [
      { id: "service", type: "server", label: "Checkout" },
      { id: "db", type: "database", label: "Postgres" },
    ],
    connections: [
      { id: "save", source: "service", target: "db", label: "Insert" },
    ],
  };
  await invoke("create_diagram", spec, true);
  expect((await invoke("list_projects", {})).projects).toEqual([]);
  expect(
    (await invoke("get_component_catalog", {})).catalog.length,
  ).toBeGreaterThan(70);
  await page.goto("/connectors");
  await page.getByLabel("Allow creating new projects").check();
  await button("Save access").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  const created = await invoke("create_diagram", spec);
  const { projectId } = created;
  expect((await invoke("create_diagram", spec)).projectId).toBe(projectId);
  const loaded = await invoke("get_diagram", { projectId });
  expect(loaded.components).toHaveLength(2);
  const base = { projectId, baseRevision: loaded.revision };
  const flow = await invoke("trace_flow", { ...base, ids: ["service"] });
  expect(flow.paths[0].edges).toEqual(["save"]);
  await invoke(
    "search_project_evidence",
    { projectId, query: "saveOrder" },
    true,
  );
  await invoke("list_artifacts", { projectId }, true);
  if (process.env.CLEO_MCP_PATCHES === "1") {
    const patch = {
      ...base,
      components: [{ id: "outbox", label: "Outbox", type: "server" }],
      connections: [],
    };
    const preview = await invoke("preview_patch", patch);
    expect(preview.diff.nodes.added).toEqual(["outbox"]);
    const pending = await invoke("propose_patch", {
      ...patch,
      digest: preview.digest,
      requestKey: "outbox-optional",
    });
    expect(pending.status).toBe("pending");
    await page.goto(pending.reviewUrl);
    await button("Reject").click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    expect((await invoke("get_diagram", { projectId })).revision).toBe(
      loaded.revision,
    );
  }
  expect((await invoke("inspect_diagram", { projectId })).overlaps).toEqual([]);
  expect((await invoke("list_projects", {})).projects).toHaveLength(1);
  const preview = await (
    await rpc("tools/call", {
      name: "preview_diagram",
      arguments: { projectId },
    })
  ).json();
  expect(preview.result?.content[1]?.mimeType).toBe("image/png");
  expect(preview.result?._meta?.preview?.image).toContain("data:image/svg+xml");
  const resourceResult = await (
    await rpc("resources/read", { uri: "ui://meshwork/diagram-v1.html" })
  ).json();
  const host = await page.context().newPage();
  await host.setViewportSize({ width: 700, height: 510 });
  await host.evaluate(
    ({ html, toolResult }) => {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.style.cssText = "border:none;width:100%;height:475px";
      window.addEventListener("message", (event) => {
        if (event.source !== frame.contentWindow) return;
        const msg = event.data;
        if (msg.method === "ui/initialize")
          frame.contentWindow?.postMessage(
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                protocolVersion: msg.params.protocolVersion,
                hostInfo: { name: "Test host", version: "1" },
                hostCapabilities: { openLinks: {} },
                hostContext: {},
              },
            },
            "*",
          );
        if (msg.method === "ui/notifications/initialized")
          frame.contentWindow?.postMessage(
            {
              jsonrpc: "2.0",
              method: "ui/notifications/tool-result",
              params: toolResult,
            },
            "*",
          );
        if (msg.method === "ui/open-link") document.title = msg.params.url;
      });
      frame.srcdoc = html;
      document.body.append(frame);
    },
    {
      html: resourceResult.result.contents[0].text,
      toolResult: preview.result,
    },
  );
  const widget = host.frameLocator("iframe");
  await expect(widget.getByText("Payment flow")).toBeVisible();
  await widget.getByLabel("Inspect component").selectOption("service");
  await expect(widget.getByText("server · Insert")).toBeVisible();
  await widget.getByLabel("Zoom in").click();
  await expect(widget.getByRole("img")).toHaveCSS("transform", /1.3/);
  await widget.getByText("Fit").click();
  if (process.env.CONNECTOR_SHOT)
    await host.screenshot({
      path: process.env.CONNECTOR_SHOT.replace("review.png", "widget.png"),
    });
  await widget.getByText("Open in Meshwork", { exact: false }).click();
  await expect(host).toHaveTitle(created.url);
  await host.close();
  const update = await invoke("update_diagram", {
    projectId,
    requestKey: "rename-first",
    baseRevision: loaded.revision,
    components: [],
    connections: [],
    edits: [{ id: "service", label: "Orders API" }],
  });
  expect(update.revision).toBe(Number(loaded.revision) + 1);
  const remove = {
    projectId,
    baseRevision: update.revision,
    requestKey: "remove-database",
    replaceAll: false,
    removeNodes: ["db"],
    removeEdges: [],
    components: [],
    connections: [],
  };
  await invoke("propose_destructive_change", remove, true);
  await page.reload();
  if (process.env.CLEO_MCP === "1")
    await page.getByLabel("Share indexed excerpts").check();
  if (process.env.E2E_ARTIFACTS === "1")
    await page.getByLabel("Artifacts in Payment flow").selectOption("propose");
  await page.getByLabel("Payment flow", { exact: true }).selectOption("full");
  await button("Save access").click();
  await expect(button("Enable full control")).toBeDisabled();
  await page.getByLabel(/understand the risks/).check();
  await button("Enable full control").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  const appPost = async (path: string, data: object) => {
    const { csrfToken } = await (
      await page.request.get("/api/v1/auth/csrf-token")
    ).json();
    const response = await page.request.post(path, {
      headers: { Origin: baseURL, "X-CSRF-Token": csrfToken },
      data,
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const research = "/api/v1/jenkos/workspaces/" + projectId + "/";
  const run = { baseRevision: update.revision, intent: "explain", sources: [] };
  if (process.env.CLEO_MCP === "1") {
    await appPost(research + "sources/publish", {
      run,
      source: {
        id: "save",
        revision: "fixture",
        expectedRevision: null,
        origin: "handler",
        path: "save.ts",
        text: "function saveOrder() { return 409 }",
      },
    });
    const results = await invoke("search_project_evidence", {
      projectId,
      query: "saveOrder",
    });
    expect(results.hits[0].excerpt).toContain("409");
    const evidence = await (
      await rpc("resources/read", { uri: results.hits[0].uri })
    ).json();
    expect(JSON.parse(evidence.result.contents[0].text).hits[0].id).toBe(
      results.hits[0].id,
    );
  }
  if (process.env.E2E_ARTIFACTS === "1") {
    const path = "/api/v1/workspaces/" + projectId + "/artifacts";
    const id = crypto.randomUUID();
    const document = {
      title: "Order design",
      kind: "markdown",
      source: "# Save order\nCheck the revision.",
    };
    const saved = await appPost(path, {
      id,
      expectedHead: null,
      requestKey: crypto.randomUUID(),
      document,
    });
    const pin = { id, revision: saved.version, kind: "artifact" };
    const selection = { ...run, sources: [pin] };
    const matches = await appPost(research + "evidence/search", {
      run: selection,
      query: "revision",
    });
    expect(matches.hits[0].revision).toBe(pin.revision);
    const listing = await invoke("list_artifacts", { projectId });
    const artifact = await (
      await rpc("resources/read", { uri: listing.items[0].uri })
    ).json();
    expect(JSON.parse(artifact.result.contents[0].text).document.source).toBe(
      document.source,
    );
    const draft = {
      projectId,
      id,
      expectedHead: saved.version,
      requestKey: crypto.randomUUID(),
      document: { ...document, source: "Proposed queue" },
    };
    const pending = await invoke("propose_artifact_revision", draft);
    expect(pending.pending).toBe(true);
    expect((await invoke("propose_artifact_revision", draft)).version).toBe(
      pending.version,
    );
    const history = await (await page.request.get(path + "/" + id)).json();
    expect(history.versions).toHaveLength(1);
    expect(history.drafts).toHaveLength(1);
    const accepted = await appPost(path, {
      id,
      requestKey: crypto.randomUUID(),
      expectedHead: saved.version,
      document: draft.document,
      acceptDraft: pending.version,
    });
    expect(accepted.history.versions).toHaveLength(2);
    const diff = await invoke("compare_artifact_versions", {
      projectId,
      id,
      from: saved.version,
      to: accepted.version,
    });
    expect(diff.lines[0].after).toBe("Proposed queue");
    const historical = await appPost(research + "evidence/read", {
      run: selection,
      id: matches.hits[0].id,
    });
    expect(historical.hits[0].path).toContain("historical");
    await appPost(research + "sources/promote", {
      run: { ...run, sources: [{ ...pin, revision: accepted.version }] },
      expectedRevision: null,
    });
    expect((await invoke("get_diagram", { projectId })).revision).toBe(
      update.revision,
    );
  }
  const proposal = await invoke("propose_destructive_change", remove);
  expect(proposal.status).toBe("pending");
  expect((await invoke("get_diagram", { projectId })).components).toHaveLength(
    2,
  );
  const editor = await page.context().newPage();
  await editor.goto(created.url);
  await expect(editor.locator(".react-flow__node")).toHaveCount(2, {
    timeout: 15000,
  });
  await page.goto(proposal.reviewUrl);
  await expect(page.getByText("Removed · Postgres")).toBeVisible();
  if (process.env.CONNECTOR_SHOT)
    await page.screenshot({ path: process.env.CONNECTOR_SHOT });
  await button("Approve changes").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(editor.locator(".react-flow__node")).toHaveCount(1, {
    timeout: 10000,
  });
  const applied = await invoke("get_change_status", {
    changeId: proposal.changeId,
  });
  expect(applied.status).toBe("applied");
  await invoke(
    "update_diagram",
    {
      projectId,
      requestKey: "stale-change",
      baseRevision: loaded.revision,
      components: [],
      connections: [],
      edits: [{ id: "service", label: "New" }],
    },
    true,
  );
  await button("Restore…").first().click();
  await button("Restore this version").click();
  await expect(editor.locator(".react-flow__node")).toHaveCount(2, {
    timeout: 10000,
  });
  const restored = await invoke("get_diagram", { projectId });
  const second = await invoke("propose_destructive_change", {
    ...remove,
    requestKey: "remove-again",
    baseRevision: restored.revision,
  });
  await page.goto(second.reviewUrl);
  await button("Reject").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  expect(
    (await invoke("get_change_status", { changeId: second.changeId })).status,
  ).toBe("rejected");
  const stale = await invoke("propose_destructive_change", {
    ...remove,
    baseRevision: restored.revision,
    requestKey: "stale-proposal",
  });
  const arranged = await invoke("organize_diagram", {
    projectId,
    requestKey: "layout-round",
    baseRevision: restored.revision,
    strategy: "grid",
  });
  await page.goto(stale.reviewUrl);
  await expect(button("Approve changes")).toBeDisabled();
  expect(
    (await invoke("get_change_status", { changeId: stale.changeId })).status,
  ).toBe("expired");
  await button("Close").click();
  await page.getByLabel("Payment flow", { exact: true }).selectOption("read");
  await button("Save access").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await invoke(
    "update_diagram",
    {
      projectId,
      requestKey: "denied-change",
      baseRevision: arranged.revision,
      edits: [{ id: "service", label: "Do not save" }],
      components: [],
      connections: [],
    },
    true,
  );
  const refreshed = await exchange({
    grant_type: "refresh_token",
    refresh_token: token.refresh_token,
  });
  expect(refreshed.status).toBe(200);
  token = await refreshed.json();
  await invoke("get_diagram", { projectId });
  await button("Disconnect").click();
  const disconnected = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/v1/connectors") &&
      r.request().postDataJSON()?.op === "disconnect",
  );
  await button("Confirm disconnect").click();
  expect((await disconnected).ok()).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button("Disconnect")).toHaveCount(0);
  expect((await rpc("tools/list")).status).toBe(401);
});
