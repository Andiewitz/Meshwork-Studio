"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Sketch } from "@/lib/sketch/sketch";
import {
  clampSketchiness,
  getSketchiness,
  setSketchiness,
  useSketchiness,
} from "@/lib/sketch/sketch-settings";

/**
 * Sketch chrome primitives (task 4.3, R-15). These are the workspace/shared
 * controls the inspector, header and Settings use today — not a new design
 * system. Each one follows the Appendix A recipe exactly (`.seg`,
 * `.toggle`, `.slider`, `.swatches`) and the §10/§13 keyboard model:
 * segmented arrows/Home/End, slider arrows/PageUp/PageDown/Home/End,
 * radiogroup arrows with selection following focus. While the old HSL
 * theme is still in place (commits 1-6, plan D1-A), these render next to
 * the old classes; commit 5 swaps the surfaces.
 */

// ---------------------------------------------------------------------------
// SegmentedControl — `.seg` (28px buttons in a well track)
// ---------------------------------------------------------------------------

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  "aria-label"?: string;
  className?: string;
  id?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  className,
  id,
  ...rest
}: SegmentedControlProps<T>) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options
    .map((option, index) => ({ option, index }))
    .filter((entry) => !entry.option.disabled);

  const selectAt = (position: number) => {
    const target = enabled[position];
    if (!target) return;
    onChange(target.option.value);
    refs.current[target.index]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    const position = enabled.findIndex((entry) => entry.index === index);
    if (position < 0) return;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        event.preventDefault();
        selectAt((position + 1) % enabled.length);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        event.preventDefault();
        selectAt((position - 1 + enabled.length) % enabled.length);
        break;
      case "Home":
        event.preventDefault();
        selectAt(0);
        break;
      case "End":
        event.preventDefault();
        selectAt(enabled.length - 1);
        break;
    }
  };

  return (
    <div
      className={cn("seg", className)}
      role="group"
      aria-label={rest["aria-label"]}
      id={id}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SketchToggle — `.toggle` (46x26, 19px knob, role=switch)
// ---------------------------------------------------------------------------

export interface SketchToggleProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function SketchToggle({
  checked,
  onCheckedChange,
  disabled,
  className,
  id,
  ...rest
}: SketchToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={rest["aria-label"]}
      aria-labelledby={rest["aria-labelledby"]}
      disabled={disabled}
      id={id}
      className={cn("toggle", className)}
      onClick={() => onCheckedChange(!checked)}
    />
  );
}

// ---------------------------------------------------------------------------
// SketchSlider — `.slider` (groove/fill/knob, role=slider)
// ---------------------------------------------------------------------------

export interface SketchSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-valuetext"?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

function clampToRange(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function SketchSlider({
  min,
  max,
  step = 1,
  value,
  onChange,
  disabled,
  className,
  id,
  ...rest
}: SketchSliderProps) {
  const sliderRef = React.useRef<HTMLDivElement | null>(null);
  const clamped = clampToRange(value, min, max);
  const fraction = max === min ? 0 : (clamped - min) / (max - min);

  const commit = (next: number) => {
    onChange(clampToRange(next, min, max));
  };

  const valueFromPointer = (clientX: number) => {
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return clamped;
    const ratio = clampToRange((clientX - rect.left) / rect.width, 0, 1);
    const raw = min + ratio * (max - min);
    const stepped = Math.round(raw / step) * step;
    return clampToRange(Number(stepped.toFixed(10)), min, max);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    let handled = true;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowUp":
        commit(clamped + step);
        break;
      case "ArrowLeft":
      case "ArrowDown":
        commit(clamped - step);
        break;
      case "PageUp":
        commit(clamped + step * 10);
        break;
      case "PageDown":
        commit(clamped - step * 10);
        break;
      case "Home":
        commit(min);
        break;
      case "End":
        commit(max);
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  };

  return (
    <div
      ref={sliderRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={rest["aria-label"]}
      aria-labelledby={rest["aria-labelledby"]}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={rest["aria-valuetext"]}
      aria-disabled={disabled || undefined}
      id={id}
      className={cn("slider", className)}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => {
        if (disabled) return;
        (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
        commit(valueFromPointer(event.clientX));
        sliderRef.current?.focus();
      }}
      onPointerMove={(event) => {
        if (disabled || event.buttons === 0) return;
        commit(valueFromPointer(event.clientX));
      }}
    >
      <span className="slider__groove" />
      <span className="slider__fill" style={{ width: `${fraction * 100}%` }} />
      <span className="slider__knob" style={{ left: `${fraction * 100}%` }} />
    </div>
  );
}

/** Inspector/Settings K slider bound to the shared store (R-13/R-18). */
export function SketchinessSlider(props: {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
  id?: string;
}) {
  const k = useSketchiness();
  const {
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    ...rest
  } = props;
  return (
    <SketchSlider
      {...rest}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-valuetext={`${k.toFixed(1)} of 3`}
      min={0}
      max={3}
      step={0.1}
      value={k}
      onChange={(value) => setSketchiness(value)}
    />
  );
}

// ---------------------------------------------------------------------------
// SwatchGroup — `.swatches` radiogroup; chosen = --ring hand circle + tick
// ---------------------------------------------------------------------------

export interface SwatchOption {
  value: string;
  label: string;
}

export interface SwatchGroupProps {
  options: readonly SwatchOption[];
  value: string | undefined;
  onChange: (value: string) => void;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
}

export function SwatchGroup({
  options,
  value,
  onChange,
  className,
  ...rest
}: SwatchGroupProps) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    refs.current[index]?.focus();
  };

  return (
    <div
      className={cn("swatches", className)}
      role="radiogroup"
      aria-label={rest["aria-label"]}
      aria-labelledby={rest["aria-labelledby"]}
      onKeyDown={(event) => {
        const count = options.length;
        if (!count) return;
        switch (event.key) {
          case "ArrowRight":
          case "ArrowDown":
            event.preventDefault();
            choose((selectedIndex + 1) % count);
            break;
          case "ArrowLeft":
          case "ArrowUp":
            event.preventDefault();
            choose((selectedIndex - 1 + count) % count);
            break;
          case "Home":
            event.preventDefault();
            choose(0);
            break;
          case "End":
            event.preventDefault();
            choose(count - 1);
            break;
        }
      }}
    >
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
              // Sketch hand outline only on the chosen swatch: its pencil
              // turns --ring (sketch.css). The CSS ::after tick carries the
              // state with the ring, never colour alone (H10).
              if (el && checked) Sketch.hand(el);
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.label}
            // Roving tabindex: only the chosen swatch is tabbable.
            tabIndex={checked ? 0 : -1}
            className="swatch"
            data-hand={checked ? "" : undefined}
            style={{ "--c": option.value } as React.CSSProperties}
            onClick={() => onChange(option.value)}
          />
        );
      })}
    </div>
  );
}

// Keep the clamp helper reachable for tests/callers that bind K directly.
export { clampSketchiness, getSketchiness };
