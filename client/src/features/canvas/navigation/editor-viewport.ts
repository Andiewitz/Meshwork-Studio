import { getViewportForBounds, type ReactFlowInstance } from "@xyflow/react";
import { useMemo } from "react";

// The flow surface stays full size. CSS lays out this unobstructed rectangle
// alongside floating panels. Read it at action time, including after a resize.
export function editorFrame() {
  const frame = document.querySelector<HTMLElement>(".workspace-visible-frame");
  const bounds = frame?.getBoundingClientRect();
  if (!frame || !bounds?.width || !bounds.height) return null;
  return {
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
    x: frame.offsetLeft,
    y: frame.offsetTop,
  };
}

export function editorCenter() {
  const frame = editorFrame();
  return frame
    ? { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 }
    : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

export function useEditorViewport(flow: ReactFlowInstance) {
  return useMemo(() => {
    const fitView: ReactFlowInstance["fitView"] = (options = {}) => {
      const frame = editorFrame();
      if (!frame) return flow.fitView(options);
      const targets = options.nodes ?? flow.getNodes();
      const ids = targets
        .map(({ id }) => id)
        .filter((id) => {
          const node = flow.getInternalNode(id);
          return node && (options.includeHiddenNodes || !node.hidden);
        });
      if (!ids.length) return Promise.resolve(false);

      const bounds = flow.getNodesBounds(ids);
      if (!bounds.width || !bounds.height) return flow.fitView(options);
      const viewport = getViewportForBounds(
        bounds,
        frame.width,
        frame.height,
        options.minZoom ?? 0.05,
        options.maxZoom ?? 2,
        options.padding ?? 0.1,
      );
      return flow.setViewport(
        {
          x: viewport.x + frame.x,
          y: viewport.y + frame.y,
          zoom: viewport.zoom,
        },
        {
          duration: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? 0
            : options.duration,
          ease: options.ease,
          interpolate: options.interpolate,
        },
      );
    };
    return { ...flow, fitView };
  }, [flow]);
}
