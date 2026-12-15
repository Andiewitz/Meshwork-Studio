import * as React from "react";
import { Sketch } from "./sketch";
import { useSketchiness } from "./sketch-settings";

/**
 * useHandOutline — R-14/D6.
 *
 * Attaches the generator's `hand()` pencil outline to a `data-hand`
 * element. The generator owns drawing + its own ResizeObserver; this hook
 * owns mount/unmount so React cleanup disconnects the observer and removes
 * the SVG (no leak, no reseed on re-render).
 *
 * Why not a global `handAll` scan: it reseeds from changing textContent and
 * leaks observers for unmounted nodes. The seed is fixed once per mount
 * from `seed` prop -> data-seed -> element id -> text fallback.
 *
 * K changes redraw the same element with the same seed: `Sketch.hand`
 * returns early if the element already has `_redraw`, so re-calling it
 * after `setK` is a same-seed redraw, never a reseed.
 */
export function useHandOutline<T extends HTMLElement>(options?: {
  seed?: string;
  r?: number;
  enabled?: boolean;
}) {
  const ref = React.useRef<T | null>(null);
  const k = useSketchiness();
  const seedRef = React.useRef<string | null>(null);
  const firstK = React.useRef(true);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || options?.enabled === false) return;
    if (seedRef.current === null) {
      seedRef.current =
        options?.seed ??
        el.dataset.seed ??
        el.id ??
        "hand-" + Math.abs(Sketch.hash(el.textContent ?? "") % 100000);
    }
    const draw = Sketch.hand(el, { seed: seedRef.current, r: options?.r });
    return () => {
      draw?.destroy?.();
    };
    // Mount-only plus K redraw: size changes are handled by the
    // generator's own ResizeObserver, so `r`/`enabled` stay mount-time.
  }, []);

  React.useEffect(() => {
    if (firstK.current) {
      firstK.current = false;
      return;
    }
    const el = ref.current;
    if (!el || options?.enabled === false) return;
    // Same seed, new amplitude (setK already ran in the store).
    Sketch.hand(el, { seed: seedRef.current ?? undefined, r: options?.r });
  }, [k]);

  return ref;
}

export interface HandProps {
  children: React.ReactElement;
  seed?: string;
  r?: number;
  /** Set false for ghost buttons and other controls that must not draw. */
  hand?: boolean;
}

function childWithRef(
  child: React.ReactElement,
  ref: React.Ref<unknown>,
): React.ReactElement {
  // React 18: element.ref is not a public API and is null in React 19
  // elements; read the forwarded ref from props instead. The composed
  // callback handles both a callback ref and a ref object. A null
  // existing ref means "just our ref", which is the common case here
  // (Hand wraps a plain element, not a forwardRef component).
  const childProps = child.props as Record<string, unknown>;
  const existing = (childProps.ref ?? null) as React.Ref<unknown> | null;
  const composed = ((node: unknown) => {
    if (typeof ref === "function") ref(node);
    else if (ref && typeof ref === "object")
      (ref as React.MutableRefObject<unknown>).current = node;
    if (typeof existing === "function") existing(node);
    else if (existing && typeof existing === "object")
      (existing as React.MutableRefObject<unknown>).current = node;
  }) as React.Ref<unknown>;
  return React.cloneElement(child, {
    ref: composed,
  } as Record<string, unknown>);
}

/**
 * Hand — wrapper form of the hook (task 4.1). Renders its single child
 * with `data-hand` and the outline. Use `useHandOutline` directly when the
 * element is already in hand (e.g. Button forwards its own ref).
 */
export function Hand({ children, seed, r, hand = true }: HandProps) {
  const ref = useHandOutline<HTMLElement>({ seed, r, enabled: hand });
  const child = React.Children.only(children);
  if (!hand) return child;
  const existingProps = child.props as Record<string, unknown>;
  return childWithRef(
    React.cloneElement(child, {
      "data-hand": "",
      "data-seed": seed ?? existingProps["data-seed"],
      className:
        ((existingProps.className as string) ?? "") + " sketch-hand-host",
    } as Record<string, unknown>),
    ref,
  );
}
