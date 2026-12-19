import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "w-full rounded-md border border-ink/25 bg-paper px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-fog",
        "hover:border-ink/50 focus-visible:border-ink aria-invalid:border-hold",
        className,
      )}
      {...props}
    />
  );
}
