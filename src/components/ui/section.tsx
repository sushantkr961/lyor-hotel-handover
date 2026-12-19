import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A titled region of the page. A rule above, not a floating card. */
export function Section({ title, aside, children, className, ...props }: { title: string; aside?: ReactNode } & ComponentProps<"section">) {
  const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={cn("border-t-2 border-ink pt-3", className)} {...props}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="font-display text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
