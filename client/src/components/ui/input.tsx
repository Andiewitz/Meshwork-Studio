import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Set by `Field` so a wrapped Input renders bare (no own border/ring).
 * Exported for `field.tsx`; not part of the public API.
 */
export const SketchBareInputContext = React.createContext(false);

/**
 * Input (task 4.2, R-15). Bare by default (`sketch-input-bare`): the Sketch
 * field pattern is the `.field` wrapper (see `ui/field.tsx`), because a
 * native input cannot hold the pencil outline and a bare input must not
 * carry its own ring. Existing call sites that rely on the old bordered
 * look keep working visually until commit 5 wraps them in `Field`; the
 * `data-skin="boxed"` escape hatch restores the old classes for those.
 * h-9 height stays so buttons/fields line up.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const inField = React.useContext(SketchBareInputContext);
    const skin = (props as { "data-skin"?: string })["data-skin"];
    if (skin === "boxed" && !inField) {
      return (
        <input
          type={type}
          className={cn(
            "flex h-9 w-full rounded-[8px] border border-border bg-input px-3 py-2 text-xs font-sans text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[rgba(240,82,30,0.25)] focus-visible:border-[rgba(240,82,30,0.5)] transition-all disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          ref={ref}
          {...props}
        />
      );
    }
    return (
      <input
        type={type}
        // Inside .field the wrapper carries border + ring, so the input
        // itself stays bare (all: unset via .field > input in sketch.css).
        // Outside a field it is still bare in commit 4; commit 5 wraps
        // every bare usage in Field.
        className={cn(inField ? undefined : "sketch-input-bare", className)}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
