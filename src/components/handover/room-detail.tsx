"use client";

import { Check, ChevronRight, X } from "lucide-react";
import { useState } from "react";
import { Section, StatusBadge } from "@/components/ui";
import { formatClock } from "@/lib/domain/time";
import type { Check as CheckT, EvidenceItem, RoomDecision } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { SourceQuote } from "./source-quote";

/** Everything behind one room's decision: what's missing, who can fix it, and the original evidence. */
export function RoomDetail({ decision: d }: { decision: RoomDecision }) {
  return (
    <Section title={`Room ${d.room}`} aside={<StatusBadge status={d.status} />} aria-live="polite">
      {d.status === "send" && <p className="text-sm text-ink">Meets every condition. Safe to give to guests.</p>}

      {d.blockers.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{d.status === "out_of_scope" ? "Why it's not on the list" : "What's holding it"}</h3>
          <ol className="space-y-3">
            {d.blockers.map((b, i) => (
              <li key={i} className="border-l-[3px] border-hold bg-paper px-3 py-2.5">
                <p className="text-sm font-semibold text-ink">{b.missing}</p>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                  <dt className="text-ink-soft">Who can resolve</dt>
                  <dd>{b.who}</dd>
                  <dt className="text-ink-soft">Released when</dt>
                  <dd>{b.release}</dd>
                </dl>
              </li>
            ))}
          </ol>
        </div>
      )}

      <h3 className="mt-5 text-sm font-semibold">Conditions from the client email</h3>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {d.checks.map((c) => (
          <CheckRow key={c.rule} check={c} />
        ))}
      </ul>

      {d.punchList.length > 0 && (
        <>
          <h3 className="mt-5 text-sm font-semibold">Punch list (doesn&apos;t block)</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {d.punchList.map((p) => (
              <li key={p.defectRef}>
                <span className="font-semibold">{p.defectRef}</span>: {p.summary}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="mt-5 text-sm font-semibold">Evidence, oldest first</h3>
      <ol className="mt-2 space-y-1">
        {d.evidence.map((e, i) => (
          <EvidenceRow key={i} item={e} />
        ))}
      </ol>
    </Section>
  );
}

function CheckRow({ check: c }: { check: CheckT }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} disabled={c.sources.length === 0} className="flex w-full items-start gap-2 text-left text-sm disabled:cursor-default">
        {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-cleared" strokeWidth={3} aria-label="Met" /> : <X className="mt-0.5 size-4 shrink-0 text-hold" strokeWidth={3} aria-label="Not met" />}
        <span className="flex-1">
          <span className="font-medium">{c.label}</span>
          <span className="block text-ink-soft">{c.detail}</span>
        </span>
        {c.sources.length > 0 && <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-ink-soft transition-transform", open && "rotate-90")} aria-hidden />}
      </button>
      {open && (
        <div className="pl-6">
          {c.sources.map((s, i) => (
            <SourceQuote key={i} source={s} />
          ))}
        </div>
      )}
    </li>
  );
}

function EvidenceRow({ item: e }: { item: EvidenceItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-baseline gap-2 rounded px-1 py-1 text-left text-sm hover:bg-plaster-deep">
        <span className="w-11 shrink-0 tabular-nums text-ink-soft">{e.at ? formatClock(e.at) : ""}</span>
        <span className={cn("flex-1", !e.counted && "text-ink-soft")}>
          {e.label}
          {e.note && <span className={cn("block text-xs", e.rejected ? "text-hold" : "text-ink-soft")}>{e.note}</span>}
        </span>
        <ChevronRight className={cn("size-3.5 shrink-0 self-center text-ink-soft transition-transform", open && "rotate-90")} aria-hidden />
      </button>
      {open && (
        <div className="pb-1 pl-14">
          <SourceQuote source={e.source} />
        </div>
      )}
    </li>
  );
}
