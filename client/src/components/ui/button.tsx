import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { useHandOutline } from "@/lib/sketch/Hand";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[8px] text-xs font-semibold font-sans focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 transition-all duration-150 active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "btn btn--primary bg-primary text-primary-foreground font-bold hover:bg-primary-hover shadow-sm",
        secondary:
          "btn bg-secondary text-secondary-foreground border border-secondary-border hover:bg-surface-highest",
        ghost:
          "btn bg-transparent text-muted-foreground hover:bg-surface-high hover:text-foreground [&]:border-transparent [&]:shadow-none",
        destructive:
          "btn bg-destructive text-destructive-foreground hover:bg-destructive/90",
        mosh: "btn bg-mosh-subtle text-mosh-primary border border-mosh-border hover:brightness-110",
        outline:
          "btn border border-border bg-transparent text-foreground hover:bg-surface-high",
      },
      // Heights are set as "min" heights, because sometimes Ai will place large amount of content
      // inside buttons. With a min-height they will look appropriate with small amounts of content,
      // but will expand to fit large amounts of content.
      size: {
        default: "min-h-9 px-4 py-2",
        sm: "min-h-8 rounded-md px-3 text-xs",
        lg: "min-h-10 rounded-md px-8",
        icon: "h-9 w-9 tool",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * Sketch hand outline (R-14). Defaults to true except on ghost buttons,
   * which sit inside docks/menus where a full outline would fight the
   * surface. Pass hand={false} to opt out explicitly; the real CSS border
   * stays as the fallback.
   */
  hand?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, hand, type, ...props },
    forwardedRef,
  ) => {
    const drawHand = hand ?? variant !== "ghost";
    const innerRef = useHandOutline<HTMLButtonElement>({
      enabled: drawHand && !asChild,
    });
    const setRef = React.useCallback(
      (node: HTMLButtonElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef && typeof forwardedRef === "object")
          forwardedRef.current = node;
      },
      [forwardedRef, innerRef],
    );
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        type={asChild ? undefined : (type ?? "button")}
        data-hand={drawHand && !asChild ? "" : undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={setRef}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
