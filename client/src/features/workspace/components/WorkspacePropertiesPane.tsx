import type { ComponentProps } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { PropertiesSidebar } from "./PropertiesSidebar";

type PropertiesSidebarProps = ComponentProps<typeof PropertiesSidebar>;

/**
 * The right pane frame: width, slide animation, scroll container, and the
 * properties sidebar inside it. The page decides *what* is selected; this file
 * decides how the pane appears and how it leaves.
 */
export function WorkspacePropertiesPane(props: PropertiesSidebarProps) {
  const { selectedNode, selectedEdge } = props;

  return (
    <AnimatePresence>
      {(selectedNode || selectedEdge) && (
        <motion.div
          initial={{ opacity: 0, width: 0 }}
          animate={{ opacity: 1, width: 320 }}
          exit={{ opacity: 0, width: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="sheet paper workspace-properties-frame max-md:absolute mt-16 max-md:top-0 max-md:right-0 max-md:z-20 max-md:max-w-[85vw] h-[calc(100%-4rem)] min-h-0 border-l border-t ws-border shrink-0"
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
