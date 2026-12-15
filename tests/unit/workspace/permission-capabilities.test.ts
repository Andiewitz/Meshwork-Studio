import { describe, expect, it } from "vitest";
import {
  canDelete,
  canDuplicate,
  canEdit,
  canManage,
  canRetryCopy,
  canView,
  type WorkspaceRole,
} from "@shared/permissions";
import {
  canDeleteWorkspace,
  canDuplicateWorkspace,
  canEditWorkspace,
  canManageWorkspace,
  canRetryWorkspaceCopy,
  canViewWorkspace,
} from "@server/lib/permissions";

describe("workspace capabilities", () => {
  it.each([
    ["workspace-owner", true, true, true],
    ["owner", true, true, true],
    ["admin", true, true, true],
    ["editor", true, true, false],
    ["viewer", true, false, false],
    ["none", false, false, false],
  ] as [WorkspaceRole, boolean, boolean, boolean][])(
    "keeps %s consistent",
    (role, view, edit, manage) => {
      expect([
        canView(role),
        canEdit(role),
        canManage(role),
        canDelete(role),
        canDuplicate(role),
        canRetryCopy(role),
      ]).toEqual([view, edit, manage, manage, manage, manage]);
      expect([
        canViewWorkspace(role),
        canEditWorkspace(role),
        canManageWorkspace(role),
        canDeleteWorkspace(role),
        canDuplicateWorkspace(role),
        canRetryWorkspaceCopy(role),
      ]).toEqual([view, edit, manage, manage, manage, manage]);
    },
  );
  it("denies missing roles", () => {
    expect([
      canViewWorkspace(null),
      canEditWorkspace(null),
      canDeleteWorkspace(null),
      canDuplicateWorkspace(null),
      canRetryWorkspaceCopy(null),
    ]).toEqual([false, false, false, false, false]);
  });
});
