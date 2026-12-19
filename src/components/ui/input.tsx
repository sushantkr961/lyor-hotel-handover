import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-md border border-ink/25 bg-paper px-3 text-sm text-ink placeholder:text-fog",
        "hover:border-ink/50 focus-visible:border-ink aria-invalid:border-hold",
        className,
      )}
      {...props}
    />
  );
}
