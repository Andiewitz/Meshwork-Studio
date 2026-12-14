import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
function renderHook() {
  let current: ReturnType<typeof useProjectDeletion>;
  const root = createRoot(document.createElement("div"));
  function Probe() {
    current = useProjectDeletion();
    return null;
  }
  act(() => root.render(createElement(Probe)));
  return {
    result: {
      get current() {
        return current;
      },
    },
  };
}
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectDeletion } from "./use-project-deletion";

const { mutateAsync, toast } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("./use-workspaces", () => ({
  useDeleteWorkspace: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("./use-toast", () => ({ useToast: () => ({ toast }) }));

describe("project deletion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  it("does not delete when confirmation is cancelled", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    const { result } = renderHook();
    await act(async () => {
      expect(await result.current.deleteProject("1", "Example")).toBe(false);
    });
    expect(mutateAsync).not.toHaveBeenCalled();
  });
  it("sends one request while deletion is pending", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    let finish!: () => void;
    mutateAsync.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderHook();
    await act(async () => {
      const first = result.current.deleteProject("1", "Example");
      expect(await result.current.deleteProject("1", "Example")).toBe(false);
      finish();
      expect(await first).toBe(true);
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
  });
  it("reports a failed request", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    mutateAsync.mockRejectedValue(new Error("Offline"));
    const { result } = renderHook();
    await act(async () => {
      expect(await result.current.deleteProject("1", "Example")).toBe(false);
    });
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Offline",
        variant: "destructive",
      }),
    );
  });
});
