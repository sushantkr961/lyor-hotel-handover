"use client";

import { Check, ChevronDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/** The one dropdown used across the app. Options in, value out. */
export function Select<T extends string>({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Choose…",
  invalid,
  className,
  "aria-describedby": describedBy,
}: {
  id?: string;
  value: T | null;
  onValueChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  "aria-describedby"?: string;
}) {
  return (
    <SelectPrimitive.Root value={value ?? undefined} onValueChange={(v) => onValueChange(v as T)}>
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn(
          "inline-flex h-9 w-full items-center justify-between gap-2 rounded-md border border-ink/25 bg-paper px-3 text-left text-sm text-ink",
          "hover:border-ink/50 data-[placeholder]:text-fog aria-invalid:border-hold",
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <ChevronDown className="size-4 text-ink-soft" aria-hidden />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4} className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-ink/20 bg-paper shadow-[0_8px_24px_-12px_rgb(30_42_51/0.35)]">
          <SelectPrimitive.Viewport className="p-1">
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-default select-none items-center rounded px-2 py-1.5 pl-7 text-sm text-ink outline-none data-[highlighted]:bg-plaster-deep"
              >
                <SelectPrimitive.ItemIndicator className="absolute left-2 inline-flex">
                  <Check className="size-3.5" aria-hidden />
                </SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
