import { Check, CircleSlash, X } from "lucide-react";
import type { RoomStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const STYLES: Record<RoomStatus, { label: string; className: string; Icon: typeof Check }> = {
  send: { label: "Send", className: "bg-cleared-wash text-cleared", Icon: Check },
  hold: { label: "Hold", className: "bg-hold-wash text-hold", Icon: X },
  out_of_scope: { label: "Not tonight", className: "bg-plaster-deep text-ink-soft", Icon: CircleSlash },
};

/** Room status, always shown with an icon and a word, never colour alone. */
export function StatusBadge({ status, className }: { status: RoomStatus; className?: string }) {
  const s = STYLES[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold", s.className, className)}>
      <s.Icon className="size-3" strokeWidth={3} aria-hidden />
      {s.label}
    </span>
  );
}

export function statusWord(status: RoomStatus): string {
  return STYLES[status].label;
}
