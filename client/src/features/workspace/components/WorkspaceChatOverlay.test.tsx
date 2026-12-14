import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceChatOverlay } from "./WorkspaceChatOverlay";
vi.mock("./WorkspaceLeftSidebar", () => ({
  WorkspaceLeftSidebar: ({ isOpen }: { isOpen: boolean }) =>
    createElement("div", {
      "data-testid": "sidebar",
      "data-open": String(isOpen),
    }),
}));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});
it("opens the collapsed assistant and focuses its message field", async () => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onExpand = vi.fn();
  await act(async () =>
    root.render(
      createElement(WorkspaceChatOverlay, {
        visible: true,
        collapsed: true,
        expanded: false,
        collapsedRef: createRef<HTMLButtonElement>(),
        onClose: vi.fn(),
        onCollapse: vi.fn(),
        onExpand,
        onToggleWidth: vi.fn(),
        workspaceId: "p",
        planDisabled: false,
        onBeforePlanApply: vi.fn(),
        onPlanApplied: vi.fn(),
      }),
    ),
  );
  const input = document.createElement("textarea");
  input.setAttribute("aria-label", "Message Jenkos");
  host.querySelector("#workspace-ai-chat")!.append(input);
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="Open AI chat"]')!
      .click(),
  );
  expect(onExpand).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(input);
  expect(
    host.querySelector('[data-testid="sidebar"]')?.getAttribute("data-open"),
  ).toBe("false");
  await act(async () => root.unmount());
});
