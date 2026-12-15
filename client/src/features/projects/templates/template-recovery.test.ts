import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PENDING_TEMPLATE_KEY,
  readPendingTemplate,
  saveTemplateCanvas,
  writePendingTemplate,
} from "./template-recovery";
import { PRELOADED_TEMPLATES } from "@/features/workspace/utils/preloaded-templates";
import { secureFetch } from "@/lib/secure-fetch";
vi.mock("@/lib/secure-fetch", () => ({ secureFetch: vi.fn() }));
const pending = {
  template: PRELOADED_TEMPLATES[0],
  userId: "owner",
  projectId: "project",
};
afterEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
});
describe("template recovery", () => {
  it("persists the project and rejects another account", () => {
    writePendingTemplate(pending);
    expect(readPendingTemplate("owner")).toEqual(pending);
    expect(() => readPendingTemplate("other")).toThrow("another account");
  });
  it("retains an ambiguous project-creation attempt across reloads", () => {
    writePendingTemplate({
      template: pending.template,
      userId: "owner",
      creationStarted: true,
    });
    expect(readPendingTemplate("owner")?.creationStarted).toBe(true);
  });
  it("keeps recovery state after a failed canvas write and retries the same project", async () => {
    writePendingTemplate(pending);
    vi.mocked(secureFetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ revision: 0, nodes: [], edges: [] })),
      )
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(saveTemplateCanvas(pending)).rejects.toThrow("Could not save");
    expect(localStorage.getItem(PENDING_TEMPLATE_KEY)).toBeTruthy();
    vi.mocked(secureFetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ revision: 0, nodes: [], edges: [] })),
      )
      .mockResolvedValueOnce(new Response("{}"));
    await saveTemplateCanvas(readPendingTemplate("owner")!);
    expect(vi.mocked(secureFetch).mock.calls[3][0]).toBe(
      "/api/v1/workspaces/project/canvas",
    );
  });
  it("never overwrites a changed canvas", async () => {
    vi.mocked(secureFetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ revision: 1, nodes: [], edges: [] })),
    );
    await expect(saveTemplateCanvas(pending)).rejects.toThrow(
      "already has canvas changes",
    );
    expect(secureFetch).toHaveBeenCalledTimes(1);
  });
});
