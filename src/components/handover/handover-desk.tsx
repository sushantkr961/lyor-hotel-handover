"use client";

import { MotionConfig } from "motion/react";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, ConfirmDialog } from "@/components/ui";
import { ApiError, api } from "@/lib/client/api";
import { diffResults } from "@/lib/domain/diff";
import { formatClock12 } from "@/lib/domain/time";
import type { InterpretDTO, StateDTO } from "@/lib/server/types-public";
import { ClientListPanel } from "./client-list-panel";
import { KeyBoard } from "./key-board";
import { PastePanel } from "./paste-panel";
import { initialReview, ReviewPanel, type ReviewedLine } from "./review-panel";
import { RoomDetail } from "./room-detail";
import { ShiftLog } from "./shift-log";

const POLL_MS = 15_000;

function firstHeld(state: StateDTO): number | null {
  return state.result.decisions.find((d) => d.status === "hold")?.room ?? state.result.decisions[0]?.room ?? null;
}

/** The whole handover screen. Holds the client-side state; all decisions come from the server's records. */
export function HandoverDesk({ initial }: { initial: StateDTO }) {
  const [state, setState] = useState(initial);
  const [selected, setSelected] = useState<number | null>(firstHeld(initial));
  const [text, setText] = useState("");
  const [review, setReview] = useState<{ dto: InterpretDTO; reviewed: ReviewedLine[]; text: string } | null>(null);
  const [busy, setBusy] = useState<"read" | "apply" | "reset" | null>(null);

  const stale = review !== null && review.dto.version !== state.version;

  // Pick up changes made by other people (cheap: the server answers 304 when nothing changed).
  useEffect(() => {
    const id = setInterval(async () => {
      if (document.hidden) return;
      try {
        const next = await api.stateIfChanged(state.version);
        if (next) setState(next);
      } catch {
        /* offline for a moment; try again next tick */
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [state.version]);

  const fail = useCallback((err: unknown) => {
    const message = err instanceof ApiError ? err.message : "Something went wrong. Try again.";
    toast.error(message);
  }, []);

  async function read(source = text) {
    if (!source.trim()) return;
    setBusy("read");
    try {
      const [dto, fresh] = await Promise.all([api.interpret(source), api.stateIfChanged(state.version)]);
      if (fresh) setState(fresh);
      setReview({ dto, reviewed: initialReview(dto), text: source });
      if (dto.lines.length === 0) toast.error("No site-chat lines found. Check the format: HH:MM | Name (Role) | message");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function applyReview() {
    if (!review) return;
    setBusy("apply");
    try {
      const messages = review.reviewed
        .filter((r) => r.include && r.line.status === "new")
        .map((r) => ({ raw: r.line.raw, events: r.events, aiEvents: r.line.reading?.events ?? null, interpreter: r.line.reading?.interpreter ?? ("manual" as const) }));
      const res = await api.apply({ baseVersion: review.dto.version, date: review.dto.date, messages });
      const diff = diffResults(state.result, res.state.result);
      setState(res.state);
      setReview(null);
      setText("");
      if (diff.changes[0]) setSelected(diff.changes[0].room);
      const parts = [diff.added.length && `Added ${diff.added.join(", ")}`, diff.removed.length && `Removed ${diff.removed.join(", ")}`].filter(Boolean);
      toast.success(res.applied ? `Applied ${res.applied} message${res.applied === 1 ? "" : "s"}` : "Already applied. Nothing changed.", {
        description: parts.length ? parts.join(". ") + "." : "The client list didn't change.",
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === "stale_preview") {
        const fresh = await api.stateIfChanged(state.version).catch(() => null);
        if (fresh) setState(fresh);
      }
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    setBusy("reset");
    try {
      const next = await api.reset();
      setState(next);
      setReview(null);
      setSelected(firstHeld(next));
      toast.success("Demo reset to 3:45 pm", { description: `Client list: ${next.result.clientList.join(", ")}` });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  const decision = state.result.decisions.find((d) => d.room === selected) ?? null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto w-full max-w-[84rem] px-4 pb-16 sm:px-6 lg:px-10">
        <header className="flex flex-wrap items-end justify-between gap-4 pb-6 pt-6 sm:pt-8">
          <div>
            <p className="font-display text-sm font-extrabold tracking-tight text-hold">lyor</p>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Opening day handover</h1>
            <p className="mt-1 text-sm text-ink-soft">
              Hotel floor 3, Tuesday 9 February 2027. Records up to <strong className="font-semibold text-ink">{formatClock12(state.result.asOf)}</strong>.
            </p>
          </div>
          <ConfirmDialog
            title="Reset the demo to 3:45 pm?"
            description="This removes every message applied after 3:45 pm and restores the original case files. Anyone else using the demo will see the reset."
            confirmLabel="Reset to 3:45 pm"
            tone="danger"
            onConfirm={reset}
            trigger={
              <Button variant="outline" loading={busy === "reset"}>
                <RotateCcw aria-hidden /> Reset to 3:45 pm
              </Button>
            }
          />
        </header>

        {state.result.warnings.length > 0 && (
          <div role="status" className="mb-6 border-l-[3px] border-brass bg-paper px-3 py-2 text-sm">
            {state.result.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        )}

        <section aria-label="Room key board" className="mb-10">
          <KeyBoard decisions={state.result.decisions} selected={selected} onSelect={setSelected} />
        </section>

        <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-10">
            <ClientListPanel rooms={state.result.clientList} asOf={state.result.asOf} />
            {review ? (
              <ReviewPanel
                dto={review.dto}
                evidence={state.evidence}
                reviewed={review.reviewed}
                onReviewedChange={(reviewed) => setReview({ ...review, reviewed })}
                onApply={applyReview}
                onDiscard={() => setReview(null)}
                onReread={() => read(review.text)}
                applying={busy === "apply"}
                stale={stale}
              />
            ) : (
              <PastePanel text={text} onTextChange={setText} onRead={() => read()} reading={busy === "read"} />
            )}
            {!state.ai.configured && (
              <p className="text-xs text-ink-soft">
                No AI key is set on this server, so new messages are read with simple keyword rules. Every reading can still be checked and corrected before it&apos;s applied.
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-10 lg:sticky lg:top-6 lg:self-start">
            {decision ? <RoomDetail decision={decision} /> : <p className="text-sm text-ink-soft">Choose a room tag to see why it&apos;s on or off the list.</p>}
          </div>
        </div>

        <div className="mt-12">
          <ShiftLog messages={state.evidence.messages} events={state.evidence.events} />
        </div>
      </div>
    </MotionConfig>
  );
}
