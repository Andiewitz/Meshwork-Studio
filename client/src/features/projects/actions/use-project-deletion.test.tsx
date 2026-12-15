import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectDeletion } from "./use-project-deletion";
const { mutateAsync, toast } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/features/projects/api/use-workspaces", () => ({
  useDeleteWorkspace: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
function renderHook() {
  let current: ReturnType<typeof useProjectDeletion>;
  root = createRoot(document.createElement("div"));
  function Probe() {
    current = useProjectDeletion();
    return null;
  }
  act(() => root.render(createElement(Probe)));
  return {
    get current() {
      return current;
    },
  };
}
afterEach(() => {
  act(() => root.unmount());
});
beforeEach(() => {
  vi.resetAllMocks();
});
describe("project deletion", () => {
  it("does not delete when cancelled", async () => {
    const result = renderHook();
    act(() => result.current.requestDeletion("1", "Example"));
    expect(result.current.request?.title).toBe("Example");
    act(() => result.current.cancelDeletion());
    expect(result.current.request).toBeNull();
    expect(mutateAsync).not.toHaveBeenCalled();
  });
  it("sends one request while deletion is pending", async () => {
    let finish!: () => void;
    mutateAsync.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const onSuccess = vi.fn();
    const result = renderHook();
    act(() => result.current.requestDeletion("1", "Example", onSuccess));
    await act(async () => {
      const first = result.current.confirmDeletion();
      await result.current.confirmDeletion();
      finish();
      await first;
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(result.current.request).toBeNull();
  });
  it("reports failure without closing or navigating", async () => {
    mutateAsync.mockRejectedValue(new Error("Offline"));
    const onSuccess = vi.fn();
    const result = renderHook();
    act(() => result.current.requestDeletion("1", "Example", onSuccess));
    await act(async () => result.current.confirmDeletion());
    expect(result.current.request?.id).toBe("1");
    expect(onSuccess).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Offline",
        variant: "destructive",
      }),
    );
  });
});
