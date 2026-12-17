// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  matchWorkspaceShortcut,
  SHORTCUTS,
} from "@/features/canvas/shortcuts/shortcuts";
describe("workspace shortcuts", () => {
  it("has a single displayed definition per command", () => {
    expect(new Set(SHORTCUTS.map((item) => item.command)).size).toBe(
      SHORTCUTS.length,
    );
    expect(SHORTCUTS.every((item) => item.key && item.label)).toBe(true);
  });
  it.each([
    ["g", { ctrlKey: true }, "fold"],
    ["g", { metaKey: true }, "fold"],
    ["v", {}, "select"],
    ["h", {}, "pan"],
    ["i", {}, "infrastructure"],
    ["a", {}, "annotation"],
    ["a", { ctrlKey: true }, "selectAll"],
    ["?", { shiftKey: true }, "help"],
    ["k", { ctrlKey: true }, "search"],
    ["z", { metaKey: true }, "undo"],
    ["Z", { metaKey: true, shiftKey: true }, "redo"],
    ["y", { ctrlKey: true }, "redo"],
    ["s", { ctrlKey: true }, "save"],
    ["0", { metaKey: true }, "fit"],
    ["+", { ctrlKey: true, shiftKey: true }, "zoomIn"],
    ["-", { ctrlKey: true }, "zoomOut"],
    ["Delete", {}, "delete"],
    ["d", { metaKey: true }, "duplicate"],
    ["Escape", {}, "escape"],
  ])("recognizes %s", (key, options, expected) => {
    expect(
      matchWorkspaceShortcut(new KeyboardEvent("keydown", { key, ...options })),
    ).toBe(expected);
  });
  it("ignores browser and unsupported modifier combinations", () => {
    expect(
      matchWorkspaceShortcut(
        new KeyboardEvent("keydown", { key: "d", altKey: true, ctrlKey: true }),
      ),
    ).toBeUndefined();
    expect(
      matchWorkspaceShortcut(new KeyboardEvent("keydown", { key: "F11" })),
    ).toBeUndefined();
  });
  it.each(["input", "textarea", "select", "dialog", "editable"])(
    "ignores keystrokes originating in %s",
    (kind) => {
      const parent = document.createElement("div");
      const target = document.createElement(
        kind === "dialog" || kind === "editable" ? "div" : kind,
      );
      if (kind === "dialog") parent.setAttribute("role", "dialog");
      if (kind === "editable") target.setAttribute("contenteditable", "true");
      parent.append(target);
      document.body.append(parent);
      let result: ReturnType<typeof matchWorkspaceShortcut>;
      target.addEventListener("keydown", (event) => {
        result = matchWorkspaceShortcut(event);
      });
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true }),
      );
      expect(result).toBeUndefined();
      parent.remove();
    },
  );
});
