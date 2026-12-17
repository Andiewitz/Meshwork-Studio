import React from "react";
import { Node, Edge } from "@xyflow/react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  TrashIcon as Trash2,
  CubeIcon as Box,
  XMarkIcon as X,
  ArrowPathIcon as RotateCcw,
  ChevronDownIcon as ChevronDown,
  ChevronUpIcon as ChevronUp,
  SparklesIcon as Sparkles,
  SwatchIcon as Palette,
  TagIcon as Tag,
  ArrowRightIcon as ArrowRight,
} from "@heroicons/react/24/outline";
import {
  nodeTextColor,
  nodePresentation,
  nodeLayerColors,
  darkNodeLayerColors,
} from "@/features/canvas/nodes/node-presentation";
import { nodeBrands } from "@/features/canvas/nodes/SystemNode";
import {
  hasLegacyDefaultAppearance,
  legacyFallbackBrand,
} from "@/features/canvas/nodes/legacy-node-appearance";
import { nodeTypesList } from "@/features/canvas/nodes/node-types";
import {
  NODE_DEFINITIONS,
  resolveNodeType,
} from "@/features/canvas/nodes/node-registry";
import { getNodeIdentity } from "@/features/canvas/nodes/node-identity";
import {
  getNodeDimensions,
  getNodeMinimumDimensions,
} from "@/features/canvas/nodes/node-geometry";
import type { NodeData, EdgeData, NodeStyle } from "@/types/canvas";
import { useSketchiness } from "@/lib/sketch/sketch-settings";
import {
  SketchinessSlider as SketchSliderControl,
  SwatchGroup,
} from "@/components/ui/sketch-controls";

/** Live K readout for the inspector slider (R-13). */
function SketchinessValue() {
  const k = useSketchiness();
  return (
    <span className="text-[11px] ws-dim tabular-nums">{k.toFixed(1)}</span>
  );
}

/**
 * Sketchiness slider (R-13/R-18, task 4.3). Shared `SketchSlider` bound to
 * the persisted K store: sketch.css `.slider` recipe, arrows/Home/End/
 * PageUp/PageDown keyboard model, fill fraction exact.
 */
function SketchinessSlider() {
  return <SketchSliderControl aria-labelledby="sketchiness-label" />;
}

interface PropertiesSidebarProps {
  workspaceTheme?: "dark" | "light";
  selectedNode: Node<NodeData> | null;
  selectedEdge?: Edge<EdgeData> | null;
  updateNodeData: (id: string, data: Partial<NodeData>) => void;
  updateNodeStyle: (id: string, style: Partial<NodeStyle>) => void;
  updateNodeType: (id: string, type: string) => void;
  updateNodePin: (id: string, pinned: boolean) => void;
  layoutPinDisabled: boolean;
  updateEdgeData?: (id: string, data: Partial<EdgeData>) => void;
  deleteNode: (id: string) => void;
  deleteEdge?: (id: string) => void;
  onExtend?: (id: string) => void;
  onClose?: () => void;
}

const ACCENT_COLORS = [
  "#3B82F6", // Blue
  "#6366F1", // Indigo
  "#8B5CF6", // Violet
  "#EC4899", // Pink
  "#EF4444", // Red
  "#F97316", // Orange
  "#F59E0B", // Amber
  "#10B981", // Emerald
  "#06B6D4", // Cyan
  "#64748B", // Slate
];

export const PropertiesSidebar: React.FC<PropertiesSidebarProps> = ({
  workspaceTheme = "dark",
  selectedNode,
  selectedEdge,
  updateNodeData,
  updateNodeStyle,
  updateNodeType,
  updateNodePin,
  layoutPinDisabled,
  updateEdgeData,
  deleteNode,
  deleteEdge,
  onClose,
  onExtend,
}) => {
  const [styleExpanded, setStyleExpanded] = React.useState(false);
  const [aiExpanded, setAiExpanded] = React.useState(false);
  const [newTag, setNewTag] = React.useState("");

  // Handle when nothing is selected
  if (!selectedNode && !selectedEdge) {
    return null;
  }

  // --- NODE PROPERTIES SIDEBAR MODE ---
  if (selectedNode) {
    const dimensions = getNodeDimensions(selectedNode);
    const minimumDimensions = getNodeMinimumDimensions(selectedNode.type);
    const nodeInfo = nodeTypesList.find((n) => n.type === selectedNode.type);
    const NodeIcon = nodeInfo?.icon || Box;
    const currentAccent = selectedNode.data?.accentColor;
    const identity = getNodeIdentity(selectedNode.type, selectedNode.data);
    const roleLabel =
      NODE_DEFINITIONS.find((entry) => entry.id === identity.role)?.palette
        ?.label ?? identity.role;

    const tags = selectedNode.data?.tags ?? [];
    const legacyDefault = hasLegacyDefaultAppearance(
      selectedNode,
      nodeBrands[selectedNode.type || ""] || legacyFallbackBrand,
    );
    const nodeStyle = (
      legacyDefault ? {} : (selectedNode.style ?? {})
    ) as NodeStyle;
    const palette = (
      workspaceTheme === "light" ? nodeLayerColors : darkNodeLayerColors
    )[nodePresentation(selectedNode.type || "generic").layer];
    const backgroundColor = nodeStyle.backgroundColor ?? "";
    const borderColor = nodeStyle.borderColor ?? "";
    const borderRadius =
      nodeStyle.borderRadius !== undefined ? nodeStyle.borderRadius : 8;
    const opacity = nodeStyle.opacity !== undefined ? nodeStyle.opacity : 1;
    const fontColor = legacyDefault ? "" : (selectedNode.data?.fontColor ?? "");
    const fontSize = nodeStyle.fontSize !== undefined ? nodeStyle.fontSize : 13;
    const customIcon = selectedNode.data?.icon ?? "";
    const theme = selectedNode.data?.theme ?? "default";

    const ai = selectedNode.data?.ai || {
      summary: "",
      notes: "",
      lastAnalyzed: null,
    };

    const handleStyleChange = (
      key: keyof NodeStyle,
      value: NodeStyle[keyof NodeStyle],
    ) => {
      updateNodeStyle(selectedNode.id, { [key]: value });
    };

    const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const trimmed = newTag.trim();
        if (trimmed && !tags.includes(trimmed)) {
          updateNodeData(selectedNode.id, { tags: [...tags, trimmed] });
        }
        setNewTag("");
      }
    };

    const handleAddTagClick = () => {
      const trimmed = newTag.trim();
      if (trimmed && !tags.includes(trimmed)) {
        updateNodeData(selectedNode.id, { tags: [...tags, trimmed] });
      }
      setNewTag("");
    };

    const handleRemoveTag = (tagToRemove: string) => {
      updateNodeData(selectedNode.id, {
        tags: tags.filter((t) => t !== tagToRemove),
      });
    };

    const handleAiNotesChange = (val: string) => {
      updateNodeData(selectedNode.id, {
        ai: {
          ...ai,
          notes: val,
        },
      });
    };

    return (
      <div className="p-4 space-y-5">
        {/* ── Node Type Header ── */}
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{
              backgroundColor: currentAccent
                ? `${currentAccent}20`
                : "rgba(255,255,255,0.06)",
            }}
          >
            <NodeIcon
              className="w-4 h-4"
              style={{ color: currentAccent || "rgba(255,255,255,0.6)" }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold ws-ink truncate">
              {selectedNode.data?.label ?? "Untitled"}
            </div>
            <div className="text-[11px] uppercase tracking-[0.1em] font-bold ws-dim">
              {roleLabel}
            </div>
          </div>
          {onClose && (
            <button
              aria-label="Close properties"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-lg ws-dim ws-hover-ink ws-hover-surface transition-all flex-shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="h-px ws-surface-soft" />

        {onExtend && (
          <button
            type="button"
            className="btn w-full justify-center"
            onClick={() => onExtend(selectedNode.id)}
          >
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
            Add connected step
          </button>
        )}
        <label className="flex items-start gap-2 text-xs ws-ink">
          <input
            type="checkbox"
            checked={selectedNode.data?.layoutPinned === true}
            disabled={layoutPinDisabled}
            onChange={(event) =>
              updateNodePin(selectedNode.id, event.target.checked)
            }
            className="mt-0.5 accent-blue-500"
          />
          <span>
            Keep position during layout
            <span className="block mt-1 ws-muted">
              Applies when arranging nodes.
            </span>
          </span>
        </label>

        {((selectedNode.type === "generic" &&
          selectedNode.data?.originalType) ||
          (selectedNode.type &&
            resolveNodeType(selectedNode.type).originalType)) && (
          <div className="space-y-2">
            <p className="text-xs ws-muted break-words">
              Original type:{" "}
              {selectedNode.data?.originalType || selectedNode.type}. This node
              uses the generic appearance; its data is preserved.
            </p>
            <label
              className="block text-xs ws-muted"
              htmlFor="unknown-node-type"
            >
              Map to a known type
            </label>
            <select
              id="unknown-node-type"
              value=""
              onChange={(event) => {
                if (event.target.value)
                  updateNodeType(selectedNode.id, event.target.value);
              }}
              className="w-full rounded border ws-border ws-surface-soft ws-ink px-2 py-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              <option value="">Choose a type…</option>
              {nodeTypesList
                .filter((entry) => !entry.type.startsWith("template:"))
                .map((entry) => (
                  <option key={entry.type} value={entry.type}>
                    {entry.label}
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* ── Name & Description ── */}
        <section className="space-y-4">
          {selectedNode.type === "note" ? (
            <div className="space-y-1.5">
              <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
                Note Content
              </Label>
              <Textarea
                data-property-input="true"
                value={selectedNode.data?.label ?? ""}
                onChange={(e) =>
                  updateNodeData(selectedNode.id, { label: e.target.value })
                }
                className="min-h-[160px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[12px] resize-none"
                placeholder="Type your note here..."
              />
            </div>
          ) : (
            <div className="space-y-4">
              {identity.role !== "generic" && (
                <div className="space-y-1.5">
                  <Label
                    htmlFor="node-role"
                    className="text-[11px] uppercase tracking-widest font-bold ws-dim"
                  >
                    Role
                  </Label>
                  <select
                    id="node-role"
                    value={identity.role}
                    onChange={(event) => {
                      if (event.target.value !== identity.role)
                        updateNodeType(selectedNode.id, event.target.value);
                    }}
                    className="w-full rounded border ws-border ws-surface-soft ws-ink px-2 py-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                  >
                    {!NODE_DEFINITIONS.some(
                      (entry) =>
                        entry.id === identity.role &&
                        [
                          "Core",
                          "Infrastructure",
                          "Workflow",
                          "Data pipeline",
                          "Kubernetes",
                        ].includes(entry.palette?.category ?? ""),
                    ) && <option value={identity.role}>{roleLabel}</option>}
                    {NODE_DEFINITIONS.filter((entry) =>
                      [
                        "Core",
                        "Infrastructure",
                        "Workflow",
                        "Data pipeline",
                        "Kubernetes",
                      ].includes(entry.palette?.category ?? ""),
                    )
                      .sort(
                        (a, b) =>
                          (a.palette?.order ?? 0) - (b.palette?.order ?? 0),
                      )
                      .map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.palette?.label}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
                  Display Name
                </Label>
                <Textarea
                  data-property-input="true"
                  aria-label="Display name"
                  data-node-label-input={selectedNode.id}
                  value={selectedNode.data?.label ?? ""}
                  onChange={(e) =>
                    updateNodeData(selectedNode.id, { label: e.target.value })
                  }
                  className="min-h-[40px] max-h-[80px] py-1.5 rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[12px] scrollbar-thin"
                  placeholder="Node Name..."
                  rows={2}
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="node-technology"
                  className="text-[11px] uppercase tracking-widest font-bold ws-dim"
                >
                  Technology or product
                </Label>
                <Input
                  data-skin="boxed"
                  id="node-technology"
                  value={identity.technology ?? ""}
                  onChange={(event) =>
                    updateNodeData(selectedNode.id, {
                      technology: event.target.value,
                    })
                  }
                  placeholder="e.g. PostgreSQL"
                  className="ws-surface-soft ws-border ws-ink text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="node-provider"
                  className="text-[11px] uppercase tracking-widest font-bold ws-dim"
                >
                  Provider
                </Label>
                <Input
                  data-skin="boxed"
                  id="node-provider"
                  value={selectedNode.data?.provider ?? ""}
                  onChange={(event) =>
                    updateNodeData(selectedNode.id, {
                      provider: event.target.value,
                    })
                  }
                  placeholder="e.g. AWS"
                  className="ws-surface-soft ws-border ws-ink text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
                  Description
                </Label>
                <Textarea
                  value={selectedNode.data?.description ?? ""}
                  onChange={(e) =>
                    updateNodeData(selectedNode.id, {
                      description: e.target.value,
                    })
                  }
                  className="min-h-[60px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[11px] resize-none"
                  placeholder="Add notes about this component..."
                />
              </div>
            </div>
          )}
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Tags Section ── */}
        <section className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 ws-dim" />
            <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
              Tags
            </Label>
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md ws-surface-soft border ws-border text-[11px] ws-ink ws-hover-surface transition-colors"
                >
                  {t}
                  <button
                    onClick={() => handleRemoveTag(t)}
                    className="w-3.5 h-3.5 flex items-center justify-center ws-dim ws-hover-ink rounded transition-colors"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <Input
              data-skin="boxed"
              type="text"
              placeholder="Add tag... (Press Enter)"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={handleAddTag}
              className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px]"
            />
            <button
              onClick={handleAddTagClick}
              className="h-8 px-2.5 rounded-md border ws-border ws-surface-soft ws-hover-surface ws-hover-border ws-ink text-[11px] font-bold transition-all"
            >
              +
            </button>
          </div>
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Size (Width/Height) ── */}
        <section className="space-y-3">
          <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
            Size
          </Label>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[11px] ws-dim uppercase font-bold">W</div>
              <Input
                data-skin="boxed"
                type="number"
                min={minimumDimensions.width}
                aria-label="Node width"
                value={Math.round(dimensions.width)}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val) && val > 0) {
                    updateNodeStyle(selectedNode.id, {
                      width: Math.max(minimumDimensions.width, val),
                    });
                  }
                }}
                className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px]"
              />
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] ws-dim uppercase font-bold">H</div>
              <Input
                data-skin="boxed"
                type="number"
                min={minimumDimensions.height}
                aria-label="Node height"
                value={Math.round(dimensions.height)}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val) && val > 0) {
                    updateNodeStyle(selectedNode.id, {
                      height: Math.max(minimumDimensions.height, val),
                    });
                  }
                }}
                className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px]"
              />
            </div>
          </div>
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Sketchiness (R-13): one persisted K for the whole board ── */}
        <section className="space-y-2" aria-labelledby="sketchiness-label">
          <div className="flex items-baseline justify-between">
            <Label
              id="sketchiness-label"
              className="text-[11px] uppercase tracking-widest font-bold ws-dim"
            >
              Sketchiness
            </Label>
            <SketchinessValue />
          </div>
          <SketchinessSlider />
          <p className="text-[10px] ws-dim">
            0 = ruler-straight · 1 = default · 3 = shaky. Applies to every node
            and connector on this board.
          </p>
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Style Customization Section (Collapsible) ── */}
        <section className="space-y-2">
          <button
            onClick={() => setStyleExpanded(!styleExpanded)}
            className="w-full flex items-center justify-between py-1 ws-muted ws-hover-ink transition-colors"
          >
            <div className="flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" />
              <span className="text-[11px] uppercase tracking-widest font-bold">
                Style Customization
              </span>
            </div>
            {styleExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {styleExpanded && (
            <div className="space-y-4 pt-2 border-t ws-border">
              {/* Theme select */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Visual Theme
                </Label>
                <select
                  value={theme}
                  onChange={(e) =>
                    updateNodeData(selectedNode.id, { theme: e.target.value })
                  }
                  className="w-full h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px] focus-visible:ring-2 focus-visible:ring-blue-500 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  <option value="default" className="sketch-select">
                    Default (Solid)
                  </option>
                  <option value="neon" className="sketch-select">
                    Neon Glow
                  </option>
                  <option value="glass" className="sketch-select">
                    Glassmorphism
                  </option>
                  <option value="minimal" className="sketch-select">
                    Minimal Outline
                  </option>
                </select>
              </div>

              {/* Background Color */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Background Color
                </Label>
                <div className="flex gap-2">
                  <Input
                    data-skin="boxed"
                    type="text"
                    placeholder="e.g. #1E1E2F"
                    value={backgroundColor}
                    onChange={(e) =>
                      handleStyleChange("backgroundColor", e.target.value)
                    }
                    className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px] font-mono flex-1"
                  />
                  <input
                    type="color"
                    value={
                      backgroundColor.startsWith("#") &&
                      backgroundColor.length === 7
                        ? backgroundColor
                        : palette.background
                    }
                    onChange={(e) =>
                      handleStyleChange("backgroundColor", e.target.value)
                    }
                    className="w-8 h-8 rounded-md border ws-border bg-transparent p-0 cursor-pointer flex-shrink-0"
                  />
                </div>
              </div>

              {/* Border Color */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Border Color
                </Label>
                <div className="flex gap-2">
                  <Input
                    data-skin="boxed"
                    type="text"
                    placeholder="e.g. #3A3A4F"
                    value={borderColor}
                    onChange={(e) =>
                      handleStyleChange("borderColor", e.target.value)
                    }
                    className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px] font-mono flex-1"
                  />
                  <input
                    type="color"
                    value={
                      borderColor.startsWith("#") && borderColor.length === 7
                        ? borderColor
                        : palette.border
                    }
                    onChange={(e) =>
                      handleStyleChange("borderColor", e.target.value)
                    }
                    className="w-8 h-8 rounded-md border ws-border bg-transparent p-0 cursor-pointer flex-shrink-0"
                  />
                </div>
              </div>

              {/* Border Radius */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] uppercase font-bold ws-dim">
                    Border Radius
                  </Label>
                  <span className="text-[11px] ws-dim font-mono">
                    {nodeStyle.borderRadius === undefined
                      ? "Default"
                      : `${borderRadius}px`}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="32"
                  step="1"
                  value={borderRadius}
                  onChange={(e) =>
                    handleStyleChange("borderRadius", parseInt(e.target.value))
                  }
                  className="w-full h-1 rounded-full appearance-none ws-surface-soft accent-white/60"
                />
              </div>

              {/* Opacity */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] uppercase font-bold ws-dim">
                    Opacity
                  </Label>
                  <span className="text-[11px] ws-dim font-mono">
                    {Math.round(opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={opacity}
                  onChange={(e) =>
                    handleStyleChange("opacity", parseFloat(e.target.value))
                  }
                  className="w-full h-1 rounded-full appearance-none ws-surface-soft accent-white/60"
                />
              </div>

              {/* Font Color */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Font Color
                </Label>
                <div className="flex gap-2">
                  <Input
                    data-skin="boxed"
                    type="text"
                    placeholder="e.g. #FFFFFF"
                    value={fontColor}
                    onChange={(e) =>
                      updateNodeData(selectedNode.id, {
                        fontColor: e.target.value,
                      })
                    }
                    className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px] font-mono flex-1"
                  />
                  <input
                    type="color"
                    value={
                      fontColor.startsWith("#") && fontColor.length === 7
                        ? fontColor
                        : nodeTextColor(
                            backgroundColor || palette.background,
                            false,
                          )
                    }
                    onChange={(e) =>
                      updateNodeData(selectedNode.id, {
                        fontColor: e.target.value,
                      })
                    }
                    className="w-8 h-8 rounded-md border ws-border bg-transparent p-0 cursor-pointer flex-shrink-0"
                  />
                </div>
              </div>

              {/* Font Size */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Font Size
                </Label>
                <Input
                  data-skin="boxed"
                  type="number"
                  min={8}
                  max={36}
                  value={fontSize}
                  onChange={(e) =>
                    handleStyleChange(
                      "fontSize",
                      parseInt(e.target.value) || 12,
                    )
                  }
                  className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px]"
                />
              </div>

              {/* Custom Icon Name */}
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  Custom Icon
                </Label>
                <Input
                  data-skin="boxed"
                  type="text"
                  placeholder="e.g. Server, Database, Globe"
                  value={customIcon}
                  onChange={(e) =>
                    updateNodeData(selectedNode.id, {
                      icon: e.target.value || null,
                    })
                  }
                  className="h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px]"
                />
                <span className="text-[11px] ws-dim block leading-normal">
                  Use a Heroicons name, such as ServerIcon or GlobeAltIcon.
                </span>
              </div>
            </div>
          )}
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Brand Accent Color ── */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
              Brand Color Accent
            </Label>
            {currentAccent && (
              <button
                onClick={() =>
                  updateNodeData(selectedNode.id, { accentColor: undefined })
                }
                className="text-[11px] ws-dim ws-hover-ink transition-colors flex items-center gap-1 uppercase font-bold tracking-wider"
                title="Reset to default brand color"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
          <SwatchGroup
            aria-label="Brand color accent"
            value={currentAccent}
            options={ACCENT_COLORS.map((color) => ({
              value: color,
              label: color,
            }))}
            onChange={(color) =>
              updateNodeData(selectedNode.id, { accentColor: color })
            }
          />
        </section>

        {/* ── Database Collections (the one useful technical field) ── */}
        {selectedNode.type === "database" && (
          <>
            <div className="h-px ws-surface-soft" />
            <section className="space-y-3">
              <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
                Collections / Tables
              </Label>
              <Textarea
                placeholder={"users\norders\nproducts"}
                value={(selectedNode.data?.collections ?? []).join("\n")}
                onChange={(e) => {
                  const colls = e.target.value
                    .split("\n")
                    .filter((s) => s.trim() !== "");
                  updateNodeData(selectedNode.id, { collections: colls });
                }}
                className="min-h-[80px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border resize-none text-[11px] font-mono"
              />
            </section>
          </>
        )}

        {/* ── K8s Status (only for k8s nodes) ── */}
        {selectedNode.type?.startsWith("k8s-") && (
          <>
            <div className="h-px ws-surface-soft" />
            <section className="space-y-3">
              <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
                Status
              </Label>
              <select
                value={selectedNode.data?.status ?? ""}
                onChange={(e) =>
                  updateNodeData(selectedNode.id, {
                    status: e.target.value || undefined,
                  })
                }
                className="w-full h-8 rounded-md ws-surface-soft ws-border ws-ink text-[11px] focus-visible:ring-2 focus-visible:ring-blue-500 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <option value="" className="sketch-select">
                  Default
                </option>
                <option value="healthy" className="sketch-select">
                  ✅ Healthy
                </option>
                <option value="error" className="sketch-select">
                  ❌ Error
                </option>
                <option value="pending" className="sketch-select">
                  ⏳ Pending
                </option>
              </select>
            </section>
          </>
        )}

        <div className="h-px ws-surface-soft" />

        {/* ── AI Context (Collapsible) ── */}
        <section className="space-y-2">
          <button
            onClick={() => setAiExpanded(!aiExpanded)}
            className="w-full flex items-center justify-between py-1 ws-muted ws-hover-ink transition-colors"
          >
            <div className="flex items-center gap-1.5">
              <Sparkles className="ws-ai-icon w-3.5 h-3.5 text-[#8ab4f8]" />
              <span className="text-[11px] uppercase tracking-widest font-bold">
                AI Metadata
              </span>
            </div>
            {aiExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {aiExpanded && (
            <div className="space-y-3 pt-2 border-t ws-border text-[11px]">
              {/* Summary */}
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  AI Analysis Summary
                </Label>
                <div className="p-2.5 rounded-md ws-surface-soft border ws-border ws-ink italic text-[11px] leading-relaxed max-h-[140px] overflow-y-auto scrollbar-thin">
                  {ai.summary ||
                    "No AI analysis summary generated yet. Ask AI Chat to analyze your canvas."}
                </div>
              </div>

              {/* AI Notes */}
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold ws-dim">
                  AI Collaboration Notes
                </Label>
                <Textarea
                  value={ai.notes || ""}
                  onChange={(e) => handleAiNotesChange(e.target.value)}
                  className="min-h-[80px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[11px] resize-none"
                  placeholder="Enter instructions, notes or rules for the AI about this component..."
                />
              </div>

              {/* Last Analyzed */}
              <div className="flex items-center justify-between text-[11px] ws-dim mt-1 font-mono">
                <span>LAST ANALYZED:</span>
                <span>
                  {ai.lastAnalyzed
                    ? new Date(ai.lastAnalyzed).toLocaleString()
                    : "NEVER"}
                </span>
              </div>
            </div>
          )}
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Delete Node ── */}
        <section className="pb-4">
          <button
            onClick={() => deleteNode(selectedNode.id)}
            className="w-full h-10 flex items-center justify-center gap-2 rounded-lg ws-danger-action border border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-red-400 transition-all font-bold text-[11px] uppercase tracking-widest"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Component
          </button>
        </section>
      </div>
    );
  }

  // --- EDGE PROPERTIES SIDEBAR MODE ---
  if (selectedEdge) {
    const edgeLabel = selectedEdge.data?.label || selectedEdge.label || "";
    const edgeDesc = selectedEdge.data?.description || "";
    const edgeAi = selectedEdge.data?.ai || { notes: "" };

    const handleEdgeFieldChange = (key: string, value: string) => {
      if (updateEdgeData) {
        updateEdgeData(selectedEdge.id, { [key]: value });
      }
    };

    const handleEdgeAiChange = (val: string) => {
      if (updateEdgeData) {
        updateEdgeData(selectedEdge.id, {
          ai: {
            ...edgeAi,
            notes: val,
          },
        });
      }
    };

    return (
      <div className="p-4 space-y-5">
        {/* ── Connection Header ── */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center ws-surface-soft flex-shrink-0">
            <ArrowRight className="w-4 h-4 ws-muted" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold ws-ink truncate">
              {(edgeLabel as string) || "Connection Line"}
            </div>
            <div className="text-[11px] uppercase tracking-[0.1em] font-bold ws-dim">
              Flow Edge
            </div>
          </div>
          {onClose && (
            <button
              aria-label="Close properties"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-lg ws-dim ws-hover-ink ws-hover-surface transition-all flex-shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="h-px ws-surface-soft" />

        {/* ── Name & Description ── */}
        <section className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
              Connection Label
            </Label>
            <Input
              data-skin="boxed"
              type="text"
              data-property-input="true"
              value={edgeLabel as string}
              onChange={(e) => handleEdgeFieldChange("label", e.target.value)}
              className="h-9 rounded-md ws-surface-soft ws-border ws-ink text-[12px]"
              placeholder="e.g. JSON/HTTPS, gRPC, Queue Event"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
              Description
            </Label>
            <Textarea
              value={edgeDesc}
              onChange={(e) =>
                handleEdgeFieldChange("description", e.target.value)
              }
              className="min-h-[80px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[11px] resize-none"
              placeholder="What does this connection represent or transmit?"
            />
          </div>
          {(
            [
              [
                "relationshipType",
                "Relationship",
                "e.g. triggers or depends on",
              ],
              ["protocol", "Protocol", "e.g. HTTPS or gRPC"],
              ["dataExchanged", "Data or event", "e.g. order created"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key} className="space-y-1.5">
              <Label
                htmlFor={`edge-${key}`}
                className="text-[11px] uppercase tracking-widest font-bold ws-dim"
              >
                {label}
              </Label>
              <Input
                data-skin="boxed"
                id={`edge-${key}`}
                value={selectedEdge.data?.[key] ?? ""}
                onChange={(event) =>
                  handleEdgeFieldChange(key, event.target.value)
                }
                placeholder={placeholder}
                className="h-9 rounded-md ws-surface-soft ws-border ws-ink text-xs"
              />
            </div>
          ))}
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── AI Notes Section ── */}
        <section className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Sparkles className="ws-ai-icon w-3.5 h-3.5 text-[#8ab4f8]" />
            <Label className="text-[11px] uppercase tracking-widest font-bold ws-dim">
              AI Collaboration Notes
            </Label>
          </div>
          <Textarea
            value={edgeAi.notes || ""}
            onChange={(e) => handleEdgeAiChange(e.target.value)}
            className="min-h-[100px] rounded-md focus-visible:ring-2 focus-visible:ring-blue-500 ws-surface-soft ws-border ws-ink ws-focus-border text-[11px] resize-none"
            placeholder="Provide details about security policies, protocol requirements, data formats, or bandwidth settings for the AI..."
          />
        </section>

        <div className="h-px ws-surface-soft" />

        {/* ── Delete Connection ── */}
        {deleteEdge && (
          <section className="pb-4">
            <button
              onClick={() => deleteEdge(selectedEdge.id)}
              className="w-full h-10 flex items-center justify-center gap-2 rounded-lg ws-danger-action border border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-red-400 transition-all font-bold text-[11px] uppercase tracking-widest"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Connection
            </button>
          </section>
        )}
      </div>
    );
  }

  return null;
};
