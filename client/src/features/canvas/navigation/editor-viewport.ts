import {
  getViewportForBounds,
  type ReactFlowInstance,
  type Rect,
  type FitViewOptions,
} from "@xyflow/react";
import { useMemo, useRef } from "react";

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

function motionDuration(duration?: number) {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : duration;
}

export function useEditorViewport(flow: ReactFlowInstance) {
  const lastFrame = useRef<Rect | null>(null);
  return useMemo(() => {
    function fit(frame: Rect, bounds: Rect, options: FitViewOptions) {
      lastFrame.current = frame;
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
          duration: motionDuration(options.duration),
          ease: options.ease,
          interpolate: options.interpolate,
        },
      );
    }

    const fitBounds: ReactFlowInstance["fitBounds"] = (
      bounds,
      options = {},
    ) => {
      const frame = editorFrame();
      return frame
        ? fit(frame, bounds, options)
        : flow.fitBounds(bounds, options);
    };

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
      return fit(frame, bounds, options);
    };

    const zoomTo: ReactFlowInstance["zoomTo"] = (level, options) => {
      const frame = editorFrame();
      if (!frame) return flow.zoomTo(level, options);
      const previous = flow.getViewport();
      const zoom = Math.min(2, Math.max(0.05, level));
      const x = frame.x + frame.width / 2;
      const y = frame.y + frame.height / 2;
      return flow.setViewport(
        {
          x: x - ((x - previous.x) * zoom) / previous.zoom,
          y: y - ((y - previous.y) * zoom) / previous.zoom,
          zoom,
        },
        { ...options, duration: motionDuration(options?.duration) },
      );
    };
    const zoomIn: ReactFlowInstance["zoomIn"] = (options) =>
      zoomTo(flow.getZoom() * 1.2, options);
    const zoomOut: ReactFlowInstance["zoomOut"] = (options) =>
      zoomTo(flow.getZoom() / 1.2, options);

    // A search or an explicit Fit may have already handled this resize.
    function reframe() {
      const frame = editorFrame();
      if (!frame) return;
      const previous = lastFrame.current;
      lastFrame.current = frame;
      if (
        previous &&
        previous.x === frame.x &&
        previous.y === frame.y &&
        previous.width === frame.width &&
        previous.height === frame.height
      )
        return;

      const nodes = flow.getNodes().filter((node) => !node.hidden);
      if (!nodes.length) return;
      const bounds = flow.getNodesBounds(nodes);
      if (!bounds.width || !bounds.height) return;
      const { x, y, zoom } = flow.getViewport();
      // Preserve a close-up when the board was already partly out of view.
      if (
        previous &&
        (x + bounds.x * zoom < previous.x ||
          y + bounds.y * zoom < previous.y ||
          x + (bounds.x + bounds.width) * zoom > previous.x + previous.width ||
          y + (bounds.y + bounds.height) * zoom > previous.y + previous.height)
      ) {
        void flow.setViewport(
          {
            x: x + frame.x - previous.x + (frame.width - previous.width) / 2,
            y: y + frame.y - previous.y + (frame.height - previous.height) / 2,
            zoom,
          },
          { duration: motionDuration(180) },
        );
        return;
      }
      void fit(frame, bounds, { padding: 0.12, maxZoom: 1.2, duration: 220 });
    }

    return { ...flow, fitView, fitBounds, zoomIn, zoomOut, zoomTo, reframe };
  }, [flow]);
}
