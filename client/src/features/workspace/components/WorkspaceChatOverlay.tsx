import type { RefObject } from "react";
import {
  WorkspaceLeftSidebar,
  type WorkspaceLeftSidebarProps,
} from "./WorkspaceLeftSidebar";

interface Props extends Pick<
  WorkspaceLeftSidebarProps,
  "workspaceId" | "planDisabled" | "onBeforePlanApply" | "onPlanApplied"
> {
  visible: boolean;
  collapsed: boolean;
  expanded: boolean;
  collapsedRef: RefObject<HTMLButtonElement>;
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
  planDisabled,
  onBeforePlanApply,
  onPlanApplied,
}: Props) {
  return (
    <div
      id="workspace-ai-chat"
      aria-hidden={!visible}
      className={`workspace-chat-overlay absolute left-0 z-50 max-w-[calc(100%-16px)] transition-[width] duration-200 ease-out motion-reduce:transition-none ${collapsed ? "top-[56px]" : "top-[56px] bottom-0"} ${visible ? "" : "hidden"}`}
      style={{ width: collapsed ? 160 : expanded ? 720 : 395 }}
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
                  '#workspace-ai-chat textarea[aria-label="Message Jenkos"]',
                )
                ?.focus(),
            );
          }}
        >
          <span aria-hidden="true" className="assistant-minimized-dot" />
          Jenkos <span className="assistant-minimized-action">Open</span>
        </button>
      )}
      <div className={collapsed ? "hidden" : "h-full"}>
        <WorkspaceLeftSidebar
          isOpen={visible && !collapsed}
          onClose={onClose}
          onCollapse={onCollapse}
          expanded={expanded}
          onToggleExpand={onToggleWidth}
          workspaceId={workspaceId}
          planDisabled={planDisabled}
          onBeforePlanApply={onBeforePlanApply}
          onPlanApplied={onPlanApplied}
        />
      </div>
    </div>
  );
}
