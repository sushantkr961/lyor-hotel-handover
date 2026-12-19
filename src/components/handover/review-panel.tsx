"use client";

import { ArrowRight, Pencil, Plus, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Checkbox, Section, StatusBadge } from "@/components/ui";
import { previewBatch, type ListDiff, type PendingMessage } from "@/lib/domain/diff";
import { formatClock } from "@/lib/domain/time";
import type { EventFields, Evidence } from "@/lib/domain/types";
import { blankEvent, eventErrors } from "@/lib/domain/validation";
import type { InterpretDTO, InterpretedLine } from "@/lib/server/types-public";
import { cn } from "@/lib/utils";
import { describeEvent, EventEditor } from "./event-editor";

export interface ReviewedLine {
  line: InterpretedLine;
  include: boolean;
  events: EventFields[];
}

export function initialReview(dto: InterpretDTO): ReviewedLine[] {
  return dto.lines.map((line) => ({ line, include: line.status === "new", events: line.reading?.events ?? [] }));
}

export function toPending(reviewed: ReviewedLine[]): PendingMessage[] {
  return reviewed
    .filter((r) => r.include && r.line.status === "new")
    .map((r) => ({ tempId: `line-${r.line.lineNo}`, at: r.line.at, authorName: r.line.authorName, authorRole: r.line.authorRole, body: r.line.body, raw: r.line.raw, events: r.events }));
}

/**
 * Review screen: each pasted line, how it was read, what it will change, and a form to correct it.
 * The preview is recalculated in the browser with the same rules the server uses, on every edit.
 */
export function ReviewPanel({
  dto,
  evidence,
  reviewed,
  onReviewedChange,
  onApply,
  onDiscard,
  onReread,
  applying,
  stale,
}: {
  dto: InterpretDTO;
  evidence: Evidence;
  reviewed: ReviewedLine[];
  onReviewedChange: (r: ReviewedLine[]) => void;
  onApply: () => void;
  onDiscard: () => void;
  onReread: () => void;
  applying: boolean;
  stale: boolean;
}) {
  const pending = useMemo(() => toPending(reviewed), [reviewed]);
  const preview = useMemo(() => previewBatch(evidence, pending), [evidence, pending]);
  const registerRooms = evidence.rooms.map((r) => r.room);
  const invalid = reviewed.some((r) => r.include && r.line.status === "new" && r.events.some((e) => Object.keys(eventErrors(e)).length > 0));
  const toApply = pending.length;

  const update = (i: number, patch: Partial<ReviewedLine>) => onReviewedChange(reviewed.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Section title="Check before applying" aside={<span className="text-sm text-ink-soft">{reviewed.length} line{reviewed.length === 1 ? "" : "s"} read</span>}>
      {dto.errors.length > 0 && (
        <div role="alert" className="mb-4 border-l-[3px] border-hold bg-hold-wash px-3 py-2 text-sm">
          <p className="font-semibold">Some lines couldn&apos;t be read and were skipped:</p>
          <ul className="mt-1 list-disc pl-5">
            {dto.errors.map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
          </ul>
        </div>
      )}

      {stale && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 border-l-[3px] border-brass bg-paper px-3 py-2 text-sm">
          <span>The records changed since you pasted these. Read them again to see the current effect.</span>
          <Button size="sm" variant="outline" onClick={onReread}>
            <RotateCcw aria-hidden /> Read again
          </Button>
        </div>
      )}

      <ol className="space-y-4">
        {reviewed.map((r, i) => (
          <LineCard
            key={r.line.lineNo}
            r={r}
            diff={preview.perMessage.find((p) => p.tempId === `line-${r.line.lineNo}`)?.diff ?? null}
            rooms={registerRooms}
            onChange={(patch) => update(i, patch)}
          />
        ))}
      </ol>

      <div className="sticky bottom-0 mt-5 border-t-2 border-ink bg-plaster pb-3 pt-3">
        <OverallDiff diff={preview.overall} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="brass" onClick={onApply} loading={applying} disabled={toApply === 0 || invalid || stale} data-testid="apply-button">
            Apply {toApply} message{toApply === 1 ? "" : "s"}
          </Button>
          <Button variant="outline" onClick={onDiscard} disabled={applying}>
            Discard
          </Button>
          {invalid && <span className="text-sm text-hold">Fix the highlighted fields first.</span>}
          {toApply === 0 && !invalid && <span className="text-sm text-ink-soft">Nothing new to apply.</span>}
        </div>
      </div>
    </Section>
  );
}

function LineCard({ r, diff, rooms, onChange }: { r: ReviewedLine; diff: ListDiff | null; rooms: number[]; onChange: (p: Partial<ReviewedLine>) => void }) {
  const [editing, setEditing] = useState(false);
  const { line } = r;
  const isNew = line.status === "new";
  const reading = line.reading;
  const changed = reading ? JSON.stringify(reading.events) !== JSON.stringify(r.events) : false;

  return (
    <li className={cn("border border-ink/15 bg-paper", !isNew && "opacity-75")} data-testid="review-line">
      <div className="border-b border-ink/10 px-3 py-2.5">
        <p className="text-sm">
          <span className="tabular-nums text-ink-soft">{line.time}</span> <span className="font-semibold">{line.authorName}</span>
          {line.authorRole && <span className="text-ink-soft"> ({line.authorRole})</span>}
        </p>
        <blockquote className="mt-1 text-sm leading-relaxed">{line.body}</blockquote>
      </div>

      {!isNew ? (
        <p className="px-3 py-2.5 text-sm text-ink-soft">
          {line.status === "already_applied" ? `Already applied${line.appliedAt ? ` at ${formatClock(line.appliedAt)}` : ""}. Nothing to do.` : "Same message as an earlier line in this paste. Skipped."}
        </p>
      ) : (
        <div className="space-y-3 px-3 py-3">
          {reading && (
            <p className="text-xs text-ink-soft">
              {reading.interpreter === "ai" ? `Read by AI, ${Math.round(reading.confidence * 100)}% sure: ` : ""}
              {reading.note}
              {changed && <span className="font-medium text-brass-deep"> You corrected this reading.</span>}
            </p>
          )}

          {!editing ? (
            <ul className="space-y-1">
              {r.events.length === 0 && <li className="text-sm text-ink-soft">No readings. This message will be recorded as seen and change nothing.</li>}
              {r.events.map((e, j) => (
                <li key={j} className={cn("text-sm", Object.keys(eventErrors(e)).length > 0 && "text-hold")}>
                  {describeEvent(e)}
                  {e.summary && <span className="text-ink-soft">: {e.summary}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="space-y-3">
              {r.events.map((e, j) => (
                <EventEditor
                  key={j}
                  id={`l${line.lineNo}-e${j}`}
                  value={e}
                  rooms={rooms}
                  onChange={(next) => onChange({ events: r.events.map((x, k) => (k === j ? next : x)) })}
                  onRemove={() => onChange({ events: r.events.filter((_, k) => k !== j) })}
                />
              ))}
              <Button variant="outline" size="sm" onClick={() => onChange({ events: [...r.events, blankEvent("defect_opened")] })}>
                <Plus aria-hidden /> Add a reading
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant="link" size="sm" onClick={() => setEditing(!editing)}>
              <Pencil aria-hidden /> {editing ? "Done correcting" : "Correct this reading"}
            </Button>
            {changed && reading && (
              <Button variant="link" size="sm" onClick={() => onChange({ events: reading.events })}>
                Undo my corrections
              </Button>
            )}
            <Checkbox id={`include-${line.lineNo}`} checked={r.include} onCheckedChange={(c) => onChange({ include: c })} label="Apply this message" />
          </div>

          {r.include && diff && <LineEffect diff={diff} />}
        </div>
      )}
    </li>
  );
}

function LineEffect({ diff }: { diff: ListDiff }) {
  if (diff.changes.length === 0) return <p className="text-sm text-ink-soft">Effect: no room changes.</p>;
  return (
    <div className="text-sm">
      <p className="font-semibold">Effect</p>
      <ul className="mt-1 space-y-1.5">
        {diff.changes.map((c) => (
          <li key={c.room}>
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span className="font-semibold tabular-nums">{c.room}</span>
              <StatusBadge status={c.from} />
              <ArrowRight className="size-3.5 text-ink-soft" aria-label="becomes" />
              <StatusBadge status={c.to} />
            </span>
            {c.newBlockers.map((b) => (
              <span key={b} className="block text-ink-soft">
                Adds: {b}
              </span>
            ))}
            {c.clearedBlockers.map((b) => (
              <span key={b} className="block text-ink-soft">
                Clears: {b}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OverallDiff({ diff }: { diff: ListDiff }) {
  const removed = new Set(diff.removed);
  const shown = [...new Set([...diff.after, ...diff.removed])].sort((a, b) => a - b);
  return (
    <div data-testid="overall-diff">
      <p className="text-sm text-ink-soft">Client list after applying</p>
      <p className="mt-0.5 font-display text-2xl font-bold tabular-nums">
        {shown.length === 0 && <span className="text-lg font-semibold text-ink-soft">None</span>}
        {shown.map((room, i) => (
          <span key={room}>
            {i > 0 && <span className="text-ink-soft">, </span>}
            <span className={cn(removed.has(room) && "text-hold line-through decoration-2", diff.added.includes(room) && "text-cleared underline decoration-2 underline-offset-4")}>{room}</span>
          </span>
        ))}
      </p>
      <p className="mt-0.5 text-sm">
        {diff.added.length === 0 && diff.removed.length === 0 ? (
          <span className="text-ink-soft">No change to the list.</span>
        ) : (
          <>
            {diff.added.length > 0 && <span className="mr-3 font-semibold text-cleared">Added {diff.added.join(", ")}</span>}
            {diff.removed.length > 0 && <span className="font-semibold text-hold">Removed {diff.removed.join(", ")}</span>}
          </>
        )}
      </p>
    </div>
  );
}
