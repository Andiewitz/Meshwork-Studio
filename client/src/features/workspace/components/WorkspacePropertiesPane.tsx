import type { ComponentProps } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { PropertiesSidebar } from "./PropertiesSidebar";

type PropertiesSidebarProps = ComponentProps<typeof PropertiesSidebar>;

/**
 * The right pane frame: width, slide animation, scroll container, and the
 * properties sidebar inside it. The page decides *what* is selected; this file
 * decides how the pane appears and how it leaves.
 */
export function WorkspacePropertiesPane(props: PropertiesSidebarProps) {
  const { selectedNode, selectedEdge } = props;
  const reducedMotion = useReducedMotion();

  return (
    <AnimatePresence>
      {(selectedNode || selectedEdge) && (
        <motion.div
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 12 }}
          transition={{ duration: reducedMotion ? 0 : 0.18, ease: "easeOut" }}
          className="sheet paper workspace-properties-frame min-h-0 border ws-border"
        >
          <div
            className="h-full overflow-y-auto"
            style={{ scrollbarWidth: "none", borderRadius: "inherit" }}
          >
            <PropertiesSidebar
              key={selectedNode?.id ?? selectedEdge?.id}
              {...props}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
