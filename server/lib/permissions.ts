/**
 * Server-side permission helpers.
 *
 * Wraps shared/permissions with null-safe variants used by the server routes,
 * where getWorkspaceRole() can return null (no membership) in addition to
 * the WorkspaceRole union values.
 *
 * When individual modules are extracted to microservices, this becomes
 * a shared library package (e.g., @meshwork/permissions).
 */
import {
  ROLE_RANK,
  rank as sharedRank,
  canDelete,
  canManage,
  canEdit,
  canView,
  canDuplicate,
  canRetryCopy,
  isOwner as sharedIsOwner,
  type WorkspaceRole,
} from "@shared/permissions";

export type { WorkspaceRole };
export type EffectiveRole = WorkspaceRole | null;
export { ROLE_RANK };

function toRole(role: EffectiveRole): WorkspaceRole {
  return role ?? "none";
}

export function rank(role: EffectiveRole): number {
  return sharedRank(toRole(role));
}

export function canDeleteWorkspace(role: EffectiveRole): boolean {
  return canDelete(toRole(role));
}

export function canManageWorkspace(role: EffectiveRole): boolean {
  return canManage(toRole(role));
}

export function canEditWorkspace(role: EffectiveRole): boolean {
  return canEdit(toRole(role));
}

export function canViewWorkspace(role: EffectiveRole): boolean {
  return canView(toRole(role));
}

export function isOwner(role: EffectiveRole): boolean {
  return sharedIsOwner(toRole(role));
}

export function canDuplicateWorkspace(role: EffectiveRole): boolean {
  return canDuplicate(toRole(role));
}
export function canRetryWorkspaceCopy(role: EffectiveRole): boolean {
  return canRetryCopy(toRole(role));
}
