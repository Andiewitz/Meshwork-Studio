/** Commands shown in the editor and recognized by its keyboard listener. */
export type WorkspaceCommand =
  | "search"
  | "undo"
  | "redo"
  | "save"
  | "fit"
  | "zoomIn"
  | "zoomOut"
  | "delete"
  | "duplicate"
  | "escape";
export interface ShortcutDefinition {
  command: WorkspaceCommand;
  label: string;
  key: string;
  matches: (event: KeyboardEvent) => boolean;
}
const mod = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && !event.altKey;
const plain = (event: KeyboardEvent) =>
  !event.ctrlKey && !event.metaKey && !event.altKey;
const keyIs = (event: KeyboardEvent, key: string) =>
  event.key.toLowerCase() === key;
export const SHORTCUTS: ShortcutDefinition[] = [
  {
    command: "search",
    label: "Search",
    key: "Ctrl/⌘ K",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "k"),
  },
  {
    command: "undo",
    label: "Undo",
    key: "Ctrl/⌘ Z",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "z"),
  },
  {
    command: "redo",
    label: "Redo",
    key: "Ctrl/⌘ Shift Z or Ctrl/⌘ Y",
    matches: (e) =>
      mod(e) &&
      ((e.shiftKey && keyIs(e, "z")) || (!e.shiftKey && keyIs(e, "y"))),
  },
  {
    command: "save",
    label: "Save",
    key: "Ctrl/⌘ S",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "s"),
  },
  {
    command: "fit",
    label: "Fit canvas",
    key: "Ctrl/⌘ 0",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "0"),
  },
  {
    command: "zoomIn",
    label: "Zoom in",
    key: "Ctrl/⌘ +",
    matches: (e) => mod(e) && (keyIs(e, "=") || keyIs(e, "+")),
  },
  {
    command: "zoomOut",
    label: "Zoom out",
    key: "Ctrl/⌘ −",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "-"),
  },
  {
    command: "delete",
    label: "Delete selection",
    key: "Delete or Backspace",
    matches: (e) => plain(e) && (keyIs(e, "delete") || keyIs(e, "backspace")),
  },
  {
    command: "duplicate",
    label: "Duplicate selected node",
    key: "Ctrl/⌘ D",
    matches: (e) => mod(e) && !e.shiftKey && keyIs(e, "d"),
  },
  {
    command: "escape",
    label: "Exit nested canvas",
    key: "Esc",
    matches: (e) => plain(e) && keyIs(e, "escape"),
  },
];
export function matchWorkspaceShortcut(
  event: KeyboardEvent,
): WorkspaceCommand | undefined {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]',
      ))
  )
    return undefined;
  return SHORTCUTS.find((shortcut) => shortcut.matches(event))?.command;
}
