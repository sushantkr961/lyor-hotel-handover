/**
 * Before/after comparisons, so the manager sees exactly what a message will change.
 * Uses the same evaluate() as the real decision, so preview and result can't disagree.
 */
import { evaluate } from "./evaluate";
import type { ChatEvent, ChatMessage, EvaluationResult, EventFields, Evidence, RoomStatus } from "./types";

export interface RoomChange {
  room: number;
  from: RoomStatus;
  to: RoomStatus;
  /** Blockers that appear after the change */
  newBlockers: string[];
  /** Blockers that are gone after the change */
  clearedBlockers: string[];
}

export interface ListDiff {
  before: number[];
  after: number[];
  added: number[];
  removed: number[];
  changes: RoomChange[];
}

export function diffResults(before: EvaluationResult, after: EvaluationResult): ListDiff {
  const prev = new Map(before.decisions.map((d) => [d.room, d]));
  const changes: RoomChange[] = [];
  for (const next of after.decisions) {
    const old = prev.get(next.room);
    if (!old) continue;
    const oldB = new Set(old.blockers.map((b) => b.missing));
    const newB = new Set(next.blockers.map((b) => b.missing));
    const newBlockers = [...newB].filter((b) => !oldB.has(b));
    const clearedBlockers = [...oldB].filter((b) => !newB.has(b));
    if (old.status !== next.status || newBlockers.length || clearedBlockers.length) {
      changes.push({ room: next.room, from: old.status, to: next.status, newBlockers, clearedBlockers });
    }
  }
  const beforeSet = new Set(before.clientList);
  const afterSet = new Set(after.clientList);
  return {
    before: before.clientList,
    after: after.clientList,
    added: after.clientList.filter((r) => !beforeSet.has(r)),
    removed: before.clientList.filter((r) => !afterSet.has(r)),
    changes,
  };
}

/** A message the manager is about to apply, with the events as currently reviewed (maybe corrected). */
export interface PendingMessage {
  /** Temporary id; the server assigns the real one on apply. */
  tempId: string;
  at: string;
  authorName: string;
  authorRole: string | null;
  body: string;
  raw: string;
  events: EventFields[];
}

export function withPending(evidence: Evidence, pending: PendingMessage[]): Evidence {
  const maxSeq = evidence.messages.reduce((m, x) => Math.max(m, x.seq), 0);
  const messages: ChatMessage[] = pending.map((p, i) => ({
    id: p.tempId,
    seq: maxSeq + i + 1,
    at: p.at,
    authorName: p.authorName,
    authorRole: p.authorRole,
    body: p.body,
    raw: p.raw,
    isSeed: false,
    appliedAt: null,
  }));
  const events: ChatEvent[] = pending.flatMap((p) =>
    p.events.map((e, idx) => ({ ...e, messageId: p.tempId, idx, interpreter: "manual" as const, corrected: false })),
  );
  return { ...evidence, messages: [...evidence.messages, ...messages], events: [...evidence.events, ...events] };
}

export interface BatchPreview {
  overall: ListDiff;
  /** What each message changes on its own, applied in order after the ones before it. */
  perMessage: { tempId: string; diff: ListDiff }[];
  after: EvaluationResult;
}

export function previewBatch(evidence: Evidence, pending: PendingMessage[]): BatchPreview {
  const start = evaluate(evidence);
  // Apply in event-time order, the same order evaluate() uses.
  const ordered = [...pending].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const perMessage: BatchPreview["perMessage"] = [];
  let prev = start;
  for (let i = 0; i < ordered.length; i++) {
    const next = evaluate(withPending(evidence, ordered.slice(0, i + 1)));
    perMessage.push({ tempId: ordered[i].tempId, diff: diffResults(prev, next) });
    prev = next;
  }
  return { overall: diffResults(start, prev), perMessage, after: prev };
}
