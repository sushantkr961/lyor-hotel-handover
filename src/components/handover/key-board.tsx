"use client";

import { LayoutGroup, motion } from "motion/react";
import type { RoomDecision } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

/**
 * The hotel key board: room tags hang on the "Send to client" rail when every condition is met,
 * hang lower with a slip saying what's missing when held, and sit apart when out of scope.
 * Tags move between rails (animated) when an applied message changes a decision.
 */
export function KeyBoard({ decisions, selected, onSelect }: { decisions: RoomDecision[]; selected: number | null; onSelect: (room: number) => void }) {
  const send = decisions.filter((d) => d.status === "send");
  const hold = decisions.filter((d) => d.status === "hold");
  const out = decisions.filter((d) => d.status === "out_of_scope");

  return (
    <LayoutGroup>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-7">
          <Rail title="Send to client" count={send.length} tone="send" empty="No room meets every condition yet.">
            {send.map((d) => (
              <KeyTag key={d.room} decision={d} selected={selected === d.room} onSelect={onSelect} />
            ))}
          </Rail>
          <Rail title="Held back" count={hold.length} tone="hold" empty="Nothing held.">
            {hold.map((d) => (
              <KeyTag key={d.room} decision={d} selected={selected === d.room} onSelect={onSelect} />
            ))}
          </Rail>
        </div>
        {out.length > 0 && (
          <Rail title="Not in tonight's scope" count={out.length} tone="out" empty="">
            {out.map((d) => (
              <KeyTag key={d.room} decision={d} selected={selected === d.room} onSelect={onSelect} />
            ))}
          </Rail>
        )}
      </div>
    </LayoutGroup>
  );
}

function Rail({ title, count, tone, empty, children }: { title: string; count: number; tone: "send" | "hold" | "out"; empty: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-ink">
        {title}
        <span className="font-normal text-ink-soft tabular-nums">{count}</span>
      </h3>
      <div
        className={cn(
          "relative flex min-h-[8.5rem] gap-4 overflow-x-auto pb-2 pt-3",
          // the rail itself: a brass bar the tags hang from
          "before:absolute before:inset-x-0 before:top-0 before:h-[5px] before:rounded-full",
          tone === "send" && "before:bg-brass",
          tone === "hold" && "before:bg-ink/70",
          tone === "out" && "before:bg-fog/50",
        )}
      >
        {count === 0 ? <p className="self-center pl-1 text-sm text-ink-soft">{empty}</p> : children}
      </div>
    </div>
  );
}

function KeyTag({ decision: d, selected, onSelect }: { decision: RoomDecision; selected: boolean; onSelect: (room: number) => void }) {
  const firstBlocker = d.blockers[0];
  const extra = d.blockers.length - 1;
  const statusText = d.status === "send" ? "ready to send" : d.status === "hold" ? `held: ${d.blockers.map((b) => b.missing).join("; ")}` : "not in tonight's scope";

  return (
    <motion.div layout layoutId={`tag-${d.room}`} transition={{ type: "spring", stiffness: 260, damping: 28 }} className="flex shrink-0 flex-col items-center">
      {/* peg */}
      <span aria-hidden className={cn("h-3 w-0.5", d.status === "out_of_scope" ? "bg-fog/60" : "bg-ink/60")} />
      <button
        type="button"
        onClick={() => onSelect(d.room)}
        aria-pressed={selected}
        aria-label={`Room ${d.room}, ${statusText}`}
        className={cn(
          "group relative flex h-24 w-[4.75rem] flex-col items-center justify-end rounded-[var(--radius-tag)] pb-2.5 transition-[transform,box-shadow]",
          "hover:-translate-y-0.5",
          d.status === "out_of_scope"
            ? "border-2 border-dashed border-fog/70 bg-transparent text-ink-soft"
            : "bg-brass text-paper shadow-[inset_0_0_0_2px_rgb(217_181_111/0.55),0_6px_14px_-8px_rgb(30_42_51/0.6)]",
          selected && "ring-2 ring-ink ring-offset-2 ring-offset-plaster",
        )}
      >
        {/* key ring hole */}
        <span aria-hidden className={cn("absolute top-2.5 size-3.5 rounded-full", d.status === "out_of_scope" ? "border-2 border-fog/70" : "bg-plaster shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]")} />
        <span className="font-display text-[1.9rem] leading-none font-extrabold tracking-tight tabular-nums">{d.room}</span>
        <span className={cn("mt-1 text-[0.7rem] font-medium", d.status === "out_of_scope" ? "text-ink-soft" : "text-paper/85")}>
          {d.status === "send" ? "Ready" : d.status === "hold" ? "Held" : "Mock-up"}
        </span>
      </button>
      {d.status === "hold" && firstBlocker && (
        <span className="mt-1.5 w-[6.5rem] rounded-sm border-l-[3px] border-hold bg-paper px-1.5 py-1 text-[0.7rem] leading-snug text-ink shadow-[0_2px_6px_-3px_rgb(30_42_51/0.4)]">
          {shortReason(firstBlocker.rule, firstBlocker.missing)}
          {extra > 0 && <span className="text-ink-soft"> +{extra} more</span>}
        </span>
      )}
    </motion.div>
  );
}

function shortReason(rule: string, missing: string): string {
  const ref = missing.match(/\b([A-Z]{1,3}\d{1,4}[A-Z]?|UNLABELLED[^:]*)\b/)?.[1];
  if (rule === "defects") return missing.includes("could be in") ? `${ref ?? "Defect"}: room unclear` : `${ref ?? "Defect"} open`;
  if (rule === "kit") return missing.startsWith("No kit") ? "No kit receipt" : "Kit partial";
  if (rule === "qa") return missing.startsWith("No QA") ? "No QA inspection" : "QA not passed";
  return "Out of scope";
}
