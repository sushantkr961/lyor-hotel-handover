"use client";

import { Check } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";
import { Label } from "./label";

export function Checkbox({ id, checked, onCheckedChange, label, className }: { id: string; checked: boolean; onCheckedChange: (checked: boolean) => void; label: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <CheckboxPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={(c) => onCheckedChange(c === true)}
        className="grid size-4 place-items-center rounded-[3px] border border-ink/40 bg-paper data-[state=checked]:border-ink data-[state=checked]:bg-ink"
      >
        <CheckboxPrimitive.Indicator>
          <Check className="size-3 text-paper" strokeWidth={3} aria-hidden />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}
