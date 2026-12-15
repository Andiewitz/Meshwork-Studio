import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useProjectMutations } from "./use-project-mutations";
const { update, duplicate, retry, toast } = vi.hoisted(() => ({
  update: vi.fn(),
  duplicate: vi.fn(),
  retry: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/features/projects/api/use-workspaces", () => ({
  useUpdateWorkspace: () => ({ mutateAsync: update }),
  useDuplicateWorkspace: () => ({ mutateAsync: duplicate }),
  useRetryCanvasCopy: () => ({ mutateAsync: retry }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
function renderHook() {
  let result: ReturnType<typeof useProjectMutations>;
  root = createRoot(document.createElement("div"));
  function Probe() {
    result = useProjectMutations("project");
    return null;
  }
  act(() => root.render(createElement(Probe)));
  return {
    get current() {
      return result;
    },
  };
}
afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
});
it("does not duplicate the same project twice while the first request is pending", async () => {
  let finish!: (value: { title: string }) => void;
  duplicate.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const action = renderHook();
  await act(async () => {
    const first = action.current.duplicate();
    expect(await action.current.duplicate()).toBe(false);
    finish({ title: "Copy" });
    expect(await first).toBe(true);
  });
  expect(duplicate).toHaveBeenCalledOnce();
  expect(duplicate).toHaveBeenCalledWith({ id: "project" });
});
it("reports rename failure and preserves the server message", async () => {
  update.mockRejectedValue(new Error("Name is invalid"));
  const action = renderHook();
  await act(async () => {
    expect(await action.current.rename("bad")).toBe(false);
  });
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "Rename failed",
      description: "Name is invalid",
      variant: "destructive",
    }),
  );
});
