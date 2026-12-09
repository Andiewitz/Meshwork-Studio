import { useState } from "react";
import type {
  EdgeStyle,
  EdgeType,
} from "@/features/workspace/utils/canvasSettings";
import type { ConnectionPreset } from "@/features/workspace/utils/connectionStyles";

type DrawingMode = "select" | "pan" | "annotation" | "infrastructure";

/**
 * The settings a user picks in the canvas toolbar.
 * The toolbar changes them, and the canvas uses them when it draws a new
 * connection, so they live together and not among the page's other state.
 */
export function useCanvasToolSettings() {
  const [drawingMode, setDrawingMode] = useState<DrawingMode>("select");
  const [edgeType, setEdgeType] = useState<EdgeType>("step");
  const [edgeStyle, setEdgeStyle] = useState<EdgeStyle>("solid");
  const [hasArrow, setHasArrow] = useState(true);
  const [connectionPreset, setConnectionPreset] =
    useState<ConnectionPreset>("sync");

  return {
    drawingMode,
    setDrawingMode,
    edgeType,
    setEdgeType,
    edgeStyle,
    setEdgeStyle,
    hasArrow,
    setHasArrow,
    connectionPreset,
    setConnectionPreset,
  };
}
