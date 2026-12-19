"use client";

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** Multi-select chips, e.g. choosing which rooms an event is about. */
export function MultiToggle<T extends string>({
  value,
  onValueChange,
  options,
  label,
  invalid,
  className,
}: {
  value: T[];
  onValueChange: (value: T[]) => void;
  options: { value: T; label: string; muted?: boolean }[];
  label: string;
  invalid?: boolean;
  className?: string;
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="multiple"
      value={value}
      onValueChange={(v) => onValueChange(v as T[])}
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          aria-label={o.label}
          className={cn(
            "h-8 min-w-12 rounded-md border px-2 text-sm tabular-nums transition-colors",
            "border-ink/20 bg-paper text-ink hover:border-ink/60",
            "data-[state=on]:border-ink data-[state=on]:bg-ink data-[state=on]:text-paper",
            o.muted && "text-fog",
            invalid && "border-hold/60",
          )}
        >
          {o.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
