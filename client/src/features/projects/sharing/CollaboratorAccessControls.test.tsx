import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CollaboratorAccessControls } from "./CollaboratorAccessControls";
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
it.each([false, true])(
  "updates and removes a collaborator in both layouts (compact=%s)",
  async (compact) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onChange = vi.fn();
    await act(async () =>
      root.render(
        createElement(CollaboratorAccessControls, {
          member: {
            userId: "u",
            permission: "view",
            profile: {
              id: "u",
              name: "Alex",
              email: "alex@example.test",
              profileImageUrl: null,
            },
          },
          pending: false,
          compact,
          onChange,
        }),
      ),
    );
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = "edit";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({
      method: "PATCH",
      userId: "u",
      data: { permission: "edit" },
    });
    vi.stubGlobal(
      "confirm",
      vi.fn(() => false),
    );
    await act(async () => host.querySelector("button")!.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );
    await act(async () => host.querySelector("button")!.click());
    expect(onChange).toHaveBeenCalledWith({ method: "DELETE", userId: "u" });
    await act(async () => root.unmount());
    host.remove();
  },
);
afterEach(() => vi.unstubAllGlobals());
