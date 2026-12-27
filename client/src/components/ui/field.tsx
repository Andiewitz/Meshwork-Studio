import * as React from "react";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { SketchBareInputContext } from "@/components/ui/input";

/**
 * Field — the `.field` wrapper for bare inputs (R-15, task 4.2).
 *
 * A native <input> cannot hold the Sketch pencil outline, so the field is
 * a wrapper: `.field` (well background, real border fallback, `:focus-within`
 * ring) around a bare input. Use this wherever an Input is used bare today;
 * `Input` itself stays bare so existing wrapped/native usages do not break.
 *
 * Props: label (rendered as a caps Sketch label above the field), htmlFor
 * links label->input; when label is given and the child input has no id, a
 * stable one is generated and injected. Failure mode: a non-input child
 * (e.g. a select) still gets the wrapper; pass `inputClassName` to size it.
 */
export interface FieldProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: React.ReactNode;
  htmlFor?: string;
  inputClassName?: string;
  children: React.ReactElement<{ id?: string; className?: string }>;
}

export function Field({
  label,
  htmlFor,
  className,
  inputClassName,
  children,
  ...rest
}: FieldProps) {
  const autoId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const child = React.Children.only(children);
  const childProps = child.props;
  const inputId =
    (typeof childProps.id === "string" && childProps.id) || htmlFor || autoId;
  const labelTarget: string = htmlFor ?? inputId;

  const input = React.cloneElement(child, {
    id: inputId,
    className: cn(childProps.className, inputClassName),
  } as Record<string, unknown>);

  return (
    <div {...rest} className={className}>
      {label !== undefined && (
        <Label htmlFor={labelTarget} className="label">
          {label}
        </Label>
      )}
      <div className="field">
        <SketchBareInputContext.Provider value={true}>
          {input}
        </SketchBareInputContext.Provider>
      </div>
    </div>
  );
}
