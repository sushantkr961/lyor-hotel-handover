import "server-only";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { fingerprint } from "../chat/fingerprint";
import { BASELINE_AT, SEED_INSPECTIONS, SEED_KITS, SEED_ROOMS } from "../data/case-files";
import { seedMessages } from "../data/seed-evidence";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { SHIFT_DATE, toIstIso } from "../domain/time";
import type { ChatEvent, Evidence, EventFields, Interpreter } from "../domain/types";

/** All writes take this lock, so two managers applying at once are serialised, not interleaved. */
const WRITE_LOCK_KEY = 7_340_011;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

export async function lockWrites(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${WRITE_LOCK_KEY})`);
}

export async function getVersion(db: Conn): Promise<number | null> {
  const row = await db.select().from(t.appMeta).where(eq(t.appMeta.key, "state")).limit(1);
  return row[0]?.value.version ?? null;
}

export async function bumpVersion(tx: Tx): Promise<number> {
  const rows = await tx
    .insert(t.appMeta)
    .values({ key: "state", value: { version: 1 } })
    .onConflictDoUpdate({
      target: t.appMeta.key,
      set: { value: sql`jsonb_build_object('version', (${t.appMeta.value}->>'version')::int + 1)` },
    })
    .returning();
  return rows[0].value.version;
}

export async function loadEvidence(db: Conn): Promise<Evidence> {
  const [roomRows, inspRows, kitRows, msgRows, eventRows] = await Promise.all([
    db.select().from(t.rooms).orderBy(asc(t.rooms.room)),
    db.select().from(t.inspections),
    db.select().from(t.kitReceipts),
    db.select().from(t.messages).orderBy(asc(t.messages.eventAt), asc(t.messages.seq)),
    db.select().from(t.events).orderBy(asc(t.events.id)),
  ]);
  return {
    rooms: roomRows.map((r) => ({ room: r.room, floor: r.floor, scope: r.clientScope, source: r.source })),
    inspections: inspRows.map((r) => ({ ref: r.ref, room: r.room, at: toIstIso(r.inspectedAt), disposition: r.disposition, by: null, source: r.source })),
    kits: kitRows.map((r) => ({ ref: r.ref, room: r.room, receiver: r.receiver, at: toIstIso(r.receivedAt), status: r.status, note: r.note, source: r.source })),
    messages: msgRows.map((m) => ({
      id: m.id,
      seq: m.seq,
      at: toIstIso(m.eventAt),
      authorName: m.authorName,
      authorRole: m.authorRole,
      body: m.body,
      raw: m.raw,
      isSeed: m.isSeed,
      appliedAt: toIstIso(m.appliedAt),
    })),
    events: eventRows.map((e): ChatEvent => ({ ...e.fields, messageId: e.messageId, idx: e.idx, interpreter: e.interpreter, corrected: e.corrected })),
    baselineAt: BASELINE_AT,
  };
}

export async function findByFingerprints(db: Conn, fps: string[]): Promise<Map<string, { id: string; appliedAt: string }>> {
  if (fps.length === 0) return new Map();
  const rows = await db
    .select({ id: t.messages.id, fingerprint: t.messages.fingerprint, appliedAt: t.messages.appliedAt })
    .from(t.messages)
    .where(inArray(t.messages.fingerprint, fps));
  return new Map(rows.map((r) => [r.fingerprint, { id: r.id, appliedAt: toIstIso(r.appliedAt) }]));
}

export interface NewMessage {
  fingerprint: string;
  at: string;
  authorName: string;
  authorRole: string | null;
  body: string;
  raw: string;
  events: { fields: EventFields; aiFields: EventFields | null; interpreter: Interpreter; corrected: boolean }[];
}

/** Inserts messages that aren't stored yet. Returns the ones actually inserted. */
export async function insertMessages(tx: Tx, batchId: string, items: NewMessage[], isSeed = false): Promise<{ id: string; fingerprint: string }[]> {
  const inserted: { id: string; fingerprint: string }[] = [];
  for (const item of items) {
    const rows = await tx
      .insert(t.messages)
      .values({ fingerprint: item.fingerprint, batchId, eventAt: item.at, authorName: item.authorName, authorRole: item.authorRole, body: item.body, raw: item.raw, isSeed })
      .onConflictDoNothing({ target: t.messages.fingerprint })
      .returning({ id: t.messages.id, fingerprint: t.messages.fingerprint });
    if (rows.length === 0) continue; // already stored: replaying never duplicates work
    inserted.push(rows[0]);
    if (item.events.length) {
      await tx.insert(t.events).values(
        item.events.map((e, idx) => ({ messageId: rows[0].id, idx, fields: e.fields, aiFields: e.aiFields, interpreter: e.interpreter, corrected: e.corrected })),
      );
    }
  }
  return inserted;
}

export async function audit(tx: Conn, action: string, details: Record<string, unknown>): Promise<void> {
  await tx.insert(t.auditLog).values({ action, details });
}

/** Wipe the shift and load the 3:45 pm records. The version keeps counting up, so stale previews are rejected. */
export async function reseed(tx: Tx): Promise<void> {
  await tx.delete(t.events);
  await tx.delete(t.messages);
  await tx.delete(t.inspections);
  await tx.delete(t.kitReceipts);
  await tx.delete(t.rooms);

  await tx.insert(t.rooms).values(SEED_ROOMS.map((r) => ({ room: r.room, floor: r.floor, clientScope: r.scope, source: r.source })));
  await tx.insert(t.inspections).values(SEED_INSPECTIONS.map((i) => ({ ref: i.ref, room: i.room, inspectedAt: i.at, disposition: i.disposition, source: i.source })));
  await tx.insert(t.kitReceipts).values(SEED_KITS.map((k) => ({ ref: k.ref, room: k.room, receiver: k.receiver, receivedAt: k.at, status: k.status, note: k.note, source: k.source })));

  const seed = seedMessages().map(({ message, events }) => ({
    fingerprint: fingerprint(SHIFT_DATE, { time: message.at.slice(11, 16), authorName: message.authorName, body: message.body }),
    at: message.at,
    authorName: message.authorName,
    authorRole: message.authorRole,
    body: message.body,
    raw: message.raw,
    events: events.map((e) => ({ fields: stripMeta(e), aiFields: null, interpreter: "seed" as const, corrected: false })),
  }));
  await insertMessages(tx, crypto.randomUUID(), seed, true);
  // Seed messages count as applied at the baseline, not at wall-clock time.
  await tx.update(t.messages).set({ appliedAt: BASELINE_AT }).where(eq(t.messages.isSeed, true));
}

function stripMeta(e: EventFields & Partial<ChatEvent>): EventFields {
  const { type, defectRef, rooms, severity, ambiguous, disposition, kitStatus, summary } = e;
  return { type, defectRef, rooms, severity, ambiguous, disposition, kitStatus, summary };
}

export async function recentAudit(db: Conn, limit = 30) {
  return db.select().from(t.auditLog).orderBy(sql`${t.auditLog.id} desc`).limit(limit);
}
