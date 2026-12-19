import "server-only";
import { z } from "zod";
import { interpretLines, type InterpretOptions } from "../ai/interpret";
import type { InterpretContext, LineReading } from "../ai/types";
import { fingerprint } from "../chat/fingerprint";
import { parseSiteChat, type LineError } from "../chat/parse-lines";
import { getDb, type Db } from "../db/client";
import { previewBatch, type BatchPreview, type PendingMessage } from "../domain/diff";
import { evaluate } from "../domain/evaluate";
import { formatClock } from "../domain/time";
import type { EvaluationResult, EventFields, Evidence } from "../domain/types";
import { eventFieldsSchema } from "../domain/validation";
import { AppError } from "./errors";
import * as repo from "./repository";

export interface StateDTO {
  version: number;
  evidence: Evidence;
  result: EvaluationResult;
  ai: { configured: boolean; model: string };
}

function aiInfo() {
  return { configured: Boolean(process.env.ANTHROPIC_API_KEY), model: process.env.AI_MODEL || "claude-haiku-5-5" };
}

/** First visit on an empty database loads the 3:45 pm records, so a reviewer never has to run a script. */
async function ensureSeeded(db: Db): Promise<number> {
  const v = await repo.getVersion(db);
  if (v !== null) return v;
  return db.transaction(async (tx) => {
    await repo.lockWrites(tx);
    const again = await repo.getVersion(tx);
    if (again !== null) return again;
    await repo.reseed(tx);
    await repo.audit(tx, "seed", { reason: "first start" });
    return repo.bumpVersion(tx);
  });
}

export async function getState(db: Db = getDb()): Promise<StateDTO> {
  await ensureSeeded(db);
  // Read version and evidence in one snapshot so they always match.
  return db.transaction(
    async (tx) => {
      const version = (await repo.getVersion(tx)) ?? 0;
      const evidence = await repo.loadEvidence(tx);
      return { version, evidence, result: evaluate(evidence), ai: aiInfo() };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function getVersionOnly(db: Db = getDb()): Promise<number> {
  return ensureSeeded(db);
}

function contextFor(evidence: Evidence, result: EvaluationResult): InterpretContext {
  return {
    rooms: evidence.rooms.map((r) => ({ room: r.room, scope: r.scope })),
    openDefects: result.defects.filter((d) => d.open).map((d) => ({ ref: d.ref, rooms: d.rooms, severity: d.severity, ambiguous: d.ambiguous, summary: d.summary })),
  };
}

export type LineStatus = "new" | "already_applied" | "repeated_in_paste";

export interface InterpretedLine {
  lineNo: number;
  raw: string;
  time: string;
  at: string;
  authorName: string;
  authorRole: string | null;
  body: string;
  status: LineStatus;
  appliedAt: string | null;
  reading: LineReading | null;
}

export interface InterpretDTO {
  version: number;
  date: string;
  header: string | null;
  lines: InterpretedLine[];
  errors: LineError[];
  preview: BatchPreview;
}

export const interpretRequest = z.object({ text: z.string().max(10_000, "Paste at most 10,000 characters at a time.") });

/** Read pasted text and propose changes. Stores nothing. */
export async function interpret(text: string, db: Db = getDb(), aiOpts: InterpretOptions = {}): Promise<InterpretDTO> {
  if (!text.trim()) throw new AppError(400, "empty", "Paste at least one site message.");
  const parsed = parseSiteChat(text);
  const state = await getState(db);

  const fps = parsed.lines.map((l) => fingerprint(parsed.date, l));
  const existing = await repo.findByFingerprints(db, fps);
  const seen = new Set<string>();

  const lines: InterpretedLine[] = parsed.lines.map((l, i) => {
    const fp = fps[i];
    const stored = existing.get(fp);
    let status: LineStatus = "new";
    if (stored) status = "already_applied";
    else if (seen.has(fp)) status = "repeated_in_paste";
    seen.add(fp);
    return { lineNo: l.lineNo, raw: l.raw, time: l.time, at: l.at, authorName: l.authorName, authorRole: l.authorRole, body: l.body, status, appliedAt: stored?.appliedAt ?? null, reading: null };
  });

  const fresh = parsed.lines.filter((_, i) => lines[i].status === "new");
  const readings = await interpretLines(fresh, contextFor(state.evidence, state.result), aiOpts);
  for (const r of readings) {
    const line = lines.find((l) => l.lineNo === r.lineNo);
    if (line) line.reading = r;
  }

  const pending: PendingMessage[] = lines
    .filter((l) => l.status === "new" && l.reading)
    .map((l) => ({ tempId: `line-${l.lineNo}`, at: l.at, authorName: l.authorName, authorRole: l.authorRole, body: l.body, raw: l.raw, events: l.reading!.events }));

  return { version: state.version, date: parsed.date, header: parsed.header, lines, errors: parsed.errors, preview: previewBatch(state.evidence, pending) };
}

const applyMessage = z.object({
  raw: z.string().min(1).max(2_000),
  events: z.array(eventFieldsSchema).max(10),
  aiEvents: z.array(z.unknown()).max(10).nullable().optional(),
  interpreter: z.enum(["ai", "fallback", "manual"]),
});

export const applyRequest = z.object({
  baseVersion: z.number().int().nonnegative(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  messages: z.array(applyMessage).min(1, "Choose at least one message to apply.").max(50),
});
export type ApplyRequest = z.input<typeof applyRequest>;

export interface ApplyDTO {
  applied: number;
  alreadyApplied: number;
  state: StateDTO;
}

const sameEvents = (a: EventFields[], b: EventFields[]) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Store reviewed messages. Safe to retry: a message already stored is skipped.
 * If the records changed since the manager's preview (someone else applied or reset), nothing is
 * stored and the manager is asked to review again, so what they saw is what they get.
 */
export async function apply(input: unknown, db: Db = getDb()): Promise<ApplyDTO> {
  const req = applyRequest.parse(input);
  await ensureSeeded(db);

  // Re-read each line on the server: never trust times or senders sent by the browser.
  const items: repo.NewMessage[] = req.messages.map((m, i) => {
    const parsed = parseSiteChat(m.raw, req.date);
    if (parsed.lines.length !== 1 || parsed.errors.length) {
      throw new AppError(400, "invalid_message", `Message ${i + 1} isn't a single site-chat line.`, parsed.errors);
    }
    const l = parsed.lines[0];
    const aiEvents = m.aiEvents ? z.array(eventFieldsSchema).safeParse(m.aiEvents) : null;
    const ai = aiEvents?.success ? aiEvents.data : null;
    const corrected = m.interpreter === "manual" || (ai !== null && !sameEvents(ai, m.events));
    return {
      fingerprint: fingerprint(parsed.date, l),
      at: l.at,
      authorName: l.authorName,
      authorRole: l.authorRole,
      body: l.body,
      raw: l.raw,
      events: m.events.map((fields, idx) => ({ fields, aiFields: ai?.[idx] ?? null, interpreter: m.interpreter, corrected })),
    };
  });

  const result = await db.transaction(async (tx) => {
    await repo.lockWrites(tx);
    const unique = [...new Map(items.map((it) => [it.fingerprint, it])).values()];
    const existing = await repo.findByFingerprints(tx, unique.map((u) => u.fingerprint));
    const fresh = unique.filter((u) => !existing.has(u.fingerprint));
    if (fresh.length === 0) return { applied: 0, alreadyApplied: items.length };

    const version = await repo.getVersion(tx);
    if (version !== req.baseVersion) {
      throw new AppError(409, "stale_preview", "The records changed after you read these messages (someone applied an update or reset the demo). Read them again to see the current effect.", { currentVersion: version });
    }
    const batchId = crypto.randomUUID();
    const inserted = await repo.insertMessages(tx, batchId, fresh);
    const newVersion = await repo.bumpVersion(tx);
    await repo.audit(tx, "apply", {
      batchId,
      version: newVersion,
      messages: fresh.map((f) => ({ at: formatClock(f.at), author: f.authorName, raw: f.raw, corrected: f.events.some((e) => e.corrected), interpreter: f.events[0]?.interpreter ?? null })),
    });
    return { applied: inserted.length, alreadyApplied: items.length - inserted.length };
  });

  return { ...result, state: await getState(db) };
}

export async function resetDemo(db: Db = getDb()): Promise<StateDTO> {
  await db.transaction(async (tx) => {
    await repo.lockWrites(tx);
    await repo.reseed(tx);
    const v = await repo.bumpVersion(tx);
    await repo.audit(tx, "reset", { version: v });
  });
  return getState(db);
}

/** End a phrase with exactly one full stop. */
function stop(s: string): string {
  return /[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`;
}

export function formatClientList(state: StateDTO, format: "txt" | "csv"): { body: string; filename: string; contentType: string } {
  const { result } = state;
  const stamp = formatClock(result.asOf).replace(":", "");
  if (format === "csv") {
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const rows = [["room", "decision", "what_is_missing", "who_can_resolve", "what_releases_it"].join(",")];
    for (const d of result.decisions) {
      const decision = d.status === "send" ? "send" : d.status === "hold" ? "hold" : "not in tonight's scope";
      if (d.blockers.length === 0) rows.push([String(d.room), decision, "", "", ""].join(","));
      for (const b of d.blockers) rows.push([String(d.room), decision, esc(b.missing), esc(b.who), esc(b.release)].join(","));
    }
    return { body: rows.join("\n") + "\n", filename: `lyor-handover-${stamp}.csv`, contentType: "text/csv; charset=utf-8" };
  }
  const held = result.decisions.filter((d) => d.status === "hold");
  const lines = [
    `Rooms ready for guests (as of ${formatClock(result.asOf)} IST, 9 Feb 2027):`,
    result.clientList.length ? result.clientList.join(", ") : "None yet",
    "",
    "Held back:",
    ...(held.length
      ? held.flatMap((d) => [`${d.room}:`, ...d.blockers.map((b) => `  - ${stop(b.missing)} ${b.who}. Released when: ${stop(b.release)}`)])
      : ["None"]),
  ];
  return { body: lines.join("\n") + "\n", filename: `lyor-handover-${stamp}.txt`, contentType: "text/plain; charset=utf-8" };
}
