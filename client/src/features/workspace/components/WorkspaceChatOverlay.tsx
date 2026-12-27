import { CleoIndicator } from "./CleoActivity";
import type { RefObject } from "react";
import {
  WorkspaceLeftSidebar,
  type WorkspaceLeftSidebarProps,
} from "./WorkspaceLeftSidebar";

interface Props extends Pick<
  WorkspaceLeftSidebarProps,
  | "workspaceId"
  | "rootCanvas"
  | "revisionRef"
  | "saveStatus"
  | "planDisabled"
  | "onBeforePlanApply"
  | "onPlanApplied"
> {
  visible: boolean;
  collapsed: boolean;
  expanded: boolean;
  collapsedRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCollapse: () => void;
  onExpand: () => void;
  onToggleWidth: () => void;
}

/** Positions the assistant and owns the focus transition when it expands. */
export function WorkspaceChatOverlay({
  visible,
  collapsed,
  expanded,
  collapsedRef,
  onClose,
  onCollapse,
  onExpand,
  onToggleWidth,
  workspaceId,
  rootCanvas,
  revisionRef,
  saveStatus,
  planDisabled,
  onBeforePlanApply,
  onPlanApplied,
}: Props) {
  return (
    <div
      id="workspace-ai-chat"
      aria-hidden={!visible}
      className={`workspace-chat-overlay ${collapsed ? "assistant-collapsed" : "assistant-panel"} ${visible ? "" : "hidden"}`}
      data-expanded={expanded}
    >
      {collapsed && (
        <button
          ref={collapsedRef}
          type="button"
          className="assistant-minimized"
          aria-label="Open AI chat"
          onClick={() => {
            onExpand();
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLTextAreaElement>(
                  '#workspace-ai-chat textarea[aria-label="Message Cleo"]',
                )
                ?.focus(),
            );
          }}
        >
          <CleoIndicator />
          Cleo <span className="assistant-minimized-action">Open</span>
        </button>
      )}
      <div className={collapsed ? "hidden" : "h-full"}>
        <WorkspaceLeftSidebar
          key={workspaceId}
          isOpen={visible && !collapsed}
          onClose={onClose}
          onCollapse={onCollapse}
          expanded={expanded}
          onToggleExpand={onToggleWidth}
          workspaceId={workspaceId}
          rootCanvas={rootCanvas}
          revisionRef={revisionRef}
          saveStatus={saveStatus}
          planDisabled={planDisabled}
          onBeforePlanApply={onBeforePlanApply}
          onPlanApplied={onPlanApplied}
        />
      </div>
    </div>
  );
}
