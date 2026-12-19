/**
 * Postgres tables (Drizzle). Facts are stored; decisions never are — they are
 * recalculated from these rows on every read, so they can't drift from the evidence.
 */
import { sql } from "drizzle-orm";
import { bigserial, boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { EventFields, SourceRef } from "../domain/types";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const rooms = pgTable("rooms", {
  room: integer("room").primaryKey(),
  floor: integer("floor").notNull(),
  clientScope: text("client_scope").notNull(),
  source: jsonb("source").$type<SourceRef>().notNull(),
});

export const inspections = pgTable(
  "inspections",
  {
    ref: text("ref").primaryKey(),
    room: integer("room").notNull(),
    inspectedAt: ts("inspected_at").notNull(),
    disposition: text("disposition").$type<"PASS" | "HOLD" | "FAIL">().notNull(),
    source: jsonb("source").$type<SourceRef>().notNull(),
  },
  (t) => [index("inspections_room_idx").on(t.room)],
);

export const kitReceipts = pgTable(
  "kit_receipts",
  {
    ref: text("ref").primaryKey(),
    room: integer("room").notNull(),
    receiver: text("receiver").notNull(),
    receivedAt: ts("received_at").notNull(),
    status: text("status").$type<"COMPLETE" | "PARTIAL">().notNull(),
    note: text("note").notNull().default(""),
    source: jsonb("source").$type<SourceRef>().notNull(),
  },
  (t) => [index("kit_receipts_room_idx").on(t.room)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    /** sha256 of date|time|author|normalised text — the duplicate guard */
    fingerprint: text("fingerprint").notNull(),
    batchId: uuid("batch_id"),
    eventAt: ts("event_at").notNull(),
    authorName: text("author_name").notNull(),
    authorRole: text("author_role"),
    body: text("body").notNull(),
    raw: text("raw").notNull(),
    isSeed: boolean("is_seed").notNull().default(false),
    appliedAt: ts("applied_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("messages_fingerprint_uq").on(t.fingerprint), index("messages_event_at_idx").on(t.eventAt)],
);

export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    fields: jsonb("fields").$type<EventFields>().notNull(),
    /** What the AI first proposed, kept for the audit trail when the manager corrected it. */
    aiFields: jsonb("ai_fields").$type<EventFields>(),
    interpreter: text("interpreter").$type<"seed" | "ai" | "fallback" | "manual">().notNull(),
    corrected: boolean("corrected").notNull().default(false),
    createdAt: ts("created_at").notNull().default(sql`now()`),
  },
  (t) => [uniqueIndex("events_message_idx_uq").on(t.messageId, t.idx)],
);

/** Single-row counters. `state` holds the version that every write bumps. */
export const appMeta = pgTable("app_meta", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<{ version: number }>().notNull(),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: ts("at").notNull().default(sql`now()`),
  action: text("action").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull(),
});
