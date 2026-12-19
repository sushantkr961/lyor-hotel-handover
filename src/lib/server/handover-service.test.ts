/** Integration tests: the real service against a real Postgres test database. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type postgres from "postgres";
import { freshTestDb } from "../../../test/db";
import { ev, PRACTICE_1, PRACTICE_2 } from "../../../test/helpers";
import type { Db } from "../db/client";
import { AppError } from "./errors";
import { apply, formatClientList, getState, interpret, resetDemo } from "./handover-service";

let db: Db;
let sql: postgres.Sql;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, sql, close } = await freshTestDb());
});
afterAll(async () => close());
beforeEach(async () => {
  await resetDemo(db);
});

const noAi = { model: null }; // keyword reader, deterministic

const practiceApply = (baseVersion: number) => ({
  baseVersion,
  messages: [
    { raw: PRACTICE_1, events: [ev({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking", summary: "Bathroom door won't open" })], aiEvents: null, interpreter: "ai" as const },
    { raw: PRACTICE_2, events: [ev({ type: "defect_released", rooms: [305], summary: "Installer adjusted door" })], aiEvents: null, interpreter: "ai" as const },
  ],
});

async function expectAppError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
  expect((err as AppError).code).toBe(code);
}

describe("first start", () => {
  it("seeds itself on an empty database (reviewer never runs a script)", async () => {
    const fresh = await freshTestDb();
    try {
      const s = await getState(fresh.db);
      expect(s.result.clientList).toEqual([301, 303, 305]);
      expect(s.version).toBe(1);
    } finally {
      await fresh.close();
    }
  });

  it("seeds only once when many requests arrive at the same moment", async () => {
    const fresh = await freshTestDb();
    try {
      const states = await Promise.all(Array.from({ length: 8 }, () => getState(fresh.db)));
      expect(new Set(states.map((s) => s.version))).toEqual(new Set([1]));
      const [{ count }] = await fresh.sql`select count(*)::int as count from messages`;
      expect(count).toBe(7);
    } finally {
      await fresh.close();
    }
  });
});

describe("getState", () => {
  it("returns the 3:45 pm board with evidence and version", async () => {
    const s = await getState(db);
    expect(s.result.clientList).toEqual([301, 303, 305]);
    expect(s.evidence.messages).toHaveLength(7);
    expect(s.evidence.events).toHaveLength(7);
    expect(s.evidence.inspections).toHaveLength(9);
    expect(s.evidence.messages[0].at).toBe("2027-02-09T14:40:00+05:30");
    expect(s.result.asOf).toBe("2027-02-09T15:45:00+05:30");
  });
});

describe("interpret", () => {
  it("reads the practice lines and previews 305 being removed", async () => {
    const r = await interpret(`${PRACTICE_1}\n${PRACTICE_2}`, db, noAi);
    expect(r.errors).toEqual([]);
    expect(r.lines.map((l) => l.status)).toEqual(["new", "new"]);
    expect(r.lines[0].reading?.events[0]).toMatchObject({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking" });
    expect(r.lines[1].reading?.events[0]).toMatchObject({ type: "defect_released", rooms: [305] });
    expect(r.preview.overall.removed).toEqual([305]);
    expect(r.preview.overall.after).toEqual([301, 303]);
  });

  it("stores nothing", async () => {
    const before = await getState(db);
    await interpret(PRACTICE_1, db, noAi);
    const after = await getState(db);
    expect(after.version).toBe(before.version);
    expect(after.evidence.messages).toHaveLength(7);
  });

  it("recognises 3:45 pm lines as already applied, with or without the header", async () => {
    const r = await interpret("Opening team | 09 Feb 2027 | Site chat through 15:45 IST\n14:40 | Dev (QA) | B42: room 302 door closer has failed. Blocking for guest handover.", db, noAi);
    expect(r.header).toMatch(/Opening team/);
    expect(r.lines[0].status).toBe("already_applied");
    expect(r.lines[0].reading).toBeNull();
    expect(r.preview.overall.changes).toEqual([]);
  });

  it("marks a line repeated within the same paste", async () => {
    const r = await interpret(`${PRACTICE_1}\n${PRACTICE_1}`, db, noAi);
    expect(r.lines.map((l) => l.status)).toEqual(["new", "repeated_in_paste"]);
  });

  it("treats the same words with different spacing or case as the same message", async () => {
    const r = await interpret(`${PRACTICE_1}\n${PRACTICE_1.toUpperCase().replace("DEV (QA)", "dev (QA)").replace(/ /g, "  ").replace("15:47", "15:47")}`, db, noAi);
    expect(r.lines[1].status).toBe("repeated_in_paste");
  });

  it("returns line errors alongside good lines", async () => {
    const r = await interpret(`garbage\n${PRACTICE_1}`, db, noAi);
    expect(r.lines).toHaveLength(1);
    expect(r.errors).toHaveLength(1);
  });

  it("rejects empty input", async () => {
    await expectAppError(interpret("   ", db, noAi), 400, "empty");
  });
});

describe("apply", () => {
  it("applies the practice lines: list becomes 301, 303", async () => {
    const s0 = await getState(db);
    const r = await apply(practiceApply(s0.version), db);
    expect(r.applied).toBe(2);
    expect(r.state.result.clientList).toEqual([301, 303]);
    expect(r.state.version).toBe(s0.version + 1);
  });

  it("replaying the same request never duplicates work (T10)", async () => {
    const s0 = await getState(db);
    await apply(practiceApply(s0.version), db);
    const again = await apply(practiceApply(s0.version), db); // same, now-stale base version
    expect(again.applied).toBe(0);
    expect(again.alreadyApplied).toBe(2);
    expect(again.state.version).toBe(s0.version + 1);
    const [{ count }] = await sql`select count(*)::int as count from messages`;
    expect(count).toBe(9);
    const [{ ev }] = await sql`select count(*)::int as ev from events`;
    expect(ev).toBe(9);
  });

  it("rejects a stale preview after someone else applied (409) and stores nothing", async () => {
    const s0 = await getState(db);
    await apply({ baseVersion: s0.version, messages: [{ raw: "16:00 | Dev (QA) | B42 cleared", events: [ev({ type: "defect_released", defectRef: "B42" })], interpreter: "manual" }] }, db);
    await expectAppError(apply(practiceApply(s0.version), db), 409, "stale_preview");
    const s = await getState(db);
    expect(s.evidence.messages).toHaveLength(8);
  });

  it("rejects a stale preview after a reset", async () => {
    const s0 = await getState(db);
    await resetDemo(db);
    await expectAppError(apply(practiceApply(s0.version), db), 409, "stale_preview");
  });

  it("two managers applying different messages at once: one wins, the other is asked to re-read", async () => {
    const s0 = await getState(db);
    const a = apply({ baseVersion: s0.version, messages: [{ raw: "16:00 | Dev (QA) | B42 cleared", events: [ev({ type: "defect_released", defectRef: "B42" })], interpreter: "manual" }] }, db);
    const b = apply({ baseVersion: s0.version, messages: [{ raw: "16:01 | Meera (stores) | 304 full kit", events: [ev({ type: "kit_confirmed", rooms: [304], kitStatus: "COMPLETE" })], interpreter: "manual" }] }, db);
    const results = await Promise.allSettled([a, b]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((rejected.reason as AppError).status).toBe(409);
  });

  it("two managers applying the SAME message at once store it once", async () => {
    const s0 = await getState(db);
    const body = { baseVersion: s0.version, messages: [{ raw: "16:00 | Dev (QA) | B42 cleared", events: [ev({ type: "defect_released", defectRef: "B42" })], interpreter: "manual" as const }] };
    const results = await Promise.all([apply(body, db), apply(body, db), apply(body, db)]);
    expect(results.map((r) => r.applied).sort()).toEqual([0, 0, 1]);
    const [{ count }] = await sql`select count(*)::int as count from messages where raw like '16:00%'`;
    expect(count).toBe(1);
  });

  it("re-reads time and sender on the server; the browser can't change them", async () => {
    const s0 = await getState(db);
    const r = await apply({ baseVersion: s0.version, messages: [{ raw: "16:30 | Ajay (installer) | B42 cleared", events: [ev({ type: "defect_released", defectRef: "B42" })], interpreter: "manual" }] }, db);
    const m = r.state.evidence.messages.find((x) => x.raw.startsWith("16:30"))!;
    expect(m.authorName).toBe("Ajay");
    expect(r.state.result.decisions.find((d) => d.room === 302)?.status).toBe("hold"); // Ajay can't release
  });

  it("records corrections and keeps the AI's original reading", async () => {
    const s0 = await getState(db);
    const aiReading = ev({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "cosmetic", summary: "door" });
    const corrected = { ...aiReading, severity: "blocking" as const };
    await apply({ baseVersion: s0.version, messages: [{ raw: PRACTICE_1, events: [corrected], aiEvents: [aiReading], interpreter: "ai" }] }, db);
    const [row] = await sql`select fields, ai_fields, corrected from events e join messages m on m.id = e.message_id where m.raw = ${PRACTICE_1}`;
    expect(row.corrected).toBe(true);
    expect(row.fields.severity).toBe("blocking");
    expect(row.ai_fields.severity).toBe("cosmetic");
  });

  it("marks an unchanged AI reading as not corrected", async () => {
    const s0 = await getState(db);
    const reading = ev({ type: "info_only", rooms: [304], summary: "van" });
    await apply({ baseVersion: s0.version, messages: [{ raw: "16:00 | Tara (warehouse) | van 2 late", events: [reading], aiEvents: [reading], interpreter: "ai" }] }, db);
    const [row] = await sql`select corrected from events e join messages m on m.id = e.message_id where m.raw like '16:00 | Tara%'`;
    expect(row.corrected).toBe(false);
  });

  it("writes an audit entry for each apply", async () => {
    const s0 = await getState(db);
    const [{ last }] = await sql`select coalesce(max(id), 0)::int as last from audit_log`;
    await apply(practiceApply(s0.version), db);
    const rows = await sql`select action, details from audit_log where id > ${last}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe("apply");
    expect(rows[0].details.messages).toHaveLength(2);
  });

  it("keeps the audit history across resets", async () => {
    const [{ before }] = await sql`select count(*)::int as before from audit_log`;
    await resetDemo(db);
    const [{ after }] = await sql`select count(*)::int as after from audit_log`;
    expect(after).toBe(before + 1);
  });

  it("accepts a message with no events (recorded as seen, changes nothing)", async () => {
    const s0 = await getState(db);
    const r = await apply({ baseVersion: s0.version, messages: [{ raw: "16:00 | Rohan (shift supervisor) | tea break", events: [], interpreter: "manual" }] }, db);
    expect(r.applied).toBe(1);
    expect(r.state.result.clientList).toEqual([301, 303, 305]);
  });

  it("uses the header date when one is sent", async () => {
    const s0 = await getState(db);
    const r = await apply({ baseVersion: s0.version, date: "2027-02-10", messages: [{ raw: "09:00 | Dev (QA) | next morning", events: [], interpreter: "manual" }] }, db);
    expect(r.state.evidence.messages.at(-1)?.at).toBe("2027-02-10T09:00:00+05:30");
  });

  describe("rejects bad input without storing anything", () => {
    const cases: [string, unknown][] = [
      ["no body", undefined],
      ["no messages", { baseVersion: 1, messages: [] }],
      ["missing baseVersion", { messages: [{ raw: PRACTICE_1, events: [], interpreter: "ai" }] }],
      ["negative baseVersion", { baseVersion: -1, messages: [{ raw: PRACTICE_1, events: [], interpreter: "ai" }] }],
      ["bad interpreter", { baseVersion: 1, messages: [{ raw: PRACTICE_1, events: [], interpreter: "magic" }] }],
      ["event missing rooms", { baseVersion: 1, messages: [{ raw: PRACTICE_1, events: [ev({ type: "defect_opened", severity: "blocking" })], interpreter: "ai" }] }],
      ["unknown event type", { baseVersion: 1, messages: [{ raw: PRACTICE_1, events: [{ ...ev({ type: "info_only" }), type: "teleport" }], interpreter: "ai" }] }],
      ["bad date", { baseVersion: 1, date: "9 Feb", messages: [{ raw: PRACTICE_1, events: [], interpreter: "ai" }] }],
      ["too many messages", { baseVersion: 1, messages: Array.from({ length: 51 }, () => ({ raw: PRACTICE_1, events: [], interpreter: "ai" })) }],
    ];
    it.each(cases)("%s -> 400", async (_, body) => {
      const err = await apply(body, db).then(() => null, (e) => e);
      expect(err?.name === "ZodError" || err?.status === 400).toBe(true);
      const [{ count }] = await sql`select count(*)::int as count from messages`;
      expect(count).toBe(7);
    });

    it("raw text that isn't one chat line -> 400 invalid_message", async () => {
      const s0 = await getState(db);
      await expectAppError(apply({ baseVersion: s0.version, messages: [{ raw: "not a chat line", events: [], interpreter: "manual" }] }, db), 400, "invalid_message");
      await expectAppError(apply({ baseVersion: s0.version, messages: [{ raw: `${PRACTICE_1}\n${PRACTICE_2}`, events: [], interpreter: "manual" }] }, db), 400, "invalid_message");
    });

    it("rolls back the whole batch if one message is invalid", async () => {
      const s0 = await getState(db);
      await expectAppError(
        apply({ baseVersion: s0.version, messages: [{ raw: PRACTICE_1, events: [], interpreter: "manual" }, { raw: "nonsense", events: [], interpreter: "manual" }] }, db),
        400,
        "invalid_message",
      );
      const [{ count }] = await sql`select count(*)::int as count from messages`;
      expect(count).toBe(7);
    });
  });
});

describe("reset", () => {
  it("restores 3:45 pm after changes and keeps the version climbing", async () => {
    const s0 = await getState(db);
    await apply(practiceApply(s0.version), db);
    const r = await resetDemo(db);
    expect(r.result.clientList).toEqual([301, 303, 305]);
    expect(r.evidence.messages).toHaveLength(7);
    expect(r.version).toBeGreaterThan(s0.version + 1);
  });

  it("can be run twice in a row", async () => {
    await resetDemo(db);
    const r = await resetDemo(db);
    expect(r.result.clientList).toEqual([301, 303, 305]);
  });

  it("practice lines can be applied again after a reset", async () => {
    let s = await getState(db);
    await apply(practiceApply(s.version), db);
    s = await resetDemo(db);
    const r = await apply(practiceApply(s.version), db);
    expect(r.applied).toBe(2);
  });
});

describe("export", () => {
  it("txt lists the rooms and every held room's reason", async () => {
    const f = formatClientList(await getState(db), "txt");
    expect(f.filename).toBe("lyor-handover-1545.txt");
    expect(f.body).toContain("301, 303, 305");
    expect(f.body).toContain("302:");
    expect(f.body).toContain("Dev releases B42");
    expect(f.body).not.toContain("308:");
  });

  it("csv has one row per blocker and escapes commas and quotes", async () => {
    const f = formatClientList(await getState(db), "csv");
    const rows = f.body.trim().split("\n");
    expect(rows[0]).toBe("room,decision,what_is_missing,who_can_resolve,what_releases_it");
    expect(rows.some((r) => r.startsWith("301,send,"))).toBe(true);
    expect(rows.some((r) => r.startsWith("308,not in tonight's scope,"))).toBe(true);
    expect(rows).toContain("304,hold,Kit is partial: Bedside lamp outstanding (K04),Meera (site stores),Meera confirms the full kit for 304");
    expect(rows.filter((r) => r.startsWith("306,hold"))).toHaveLength(1);
  });

  it("csv quotes fields with commas, quotes and line breaks", async () => {
    const s = await getState(db);
    const tricky = { rule: "defects" as const, missing: 'Door "won\'t" lock, at all\nreally', who: "Dev (QA lead)", release: "Dev releases X", sources: [] };
    const fake = { ...s, result: { ...s.result, decisions: s.result.decisions.map((d) => (d.room === 302 ? { ...d, blockers: [tricky] } : d)) } };
    const body = formatClientList(fake, "csv").body;
    expect(body).toContain(`302,hold,"Door ""won't"" lock, at all\nreally",Dev (QA lead),Dev releases X`);
  });

  it("txt says 'None' when nothing is held", async () => {
    const s = await getState(db);
    const fake = { ...s, result: { ...s.result, decisions: s.result.decisions.filter((d) => d.status !== "hold") } };
    expect(formatClientList(fake, "txt").body).toMatch(/Held back:\nNone/);
  });
});

describe("export punctuation", () => {
  it("never doubles full stops", async () => {
    const s0 = await getState(db);
    await apply({ baseVersion: s0.version, messages: [{ raw: PRACTICE_1, events: [ev({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking", summary: "Door won't open." })], interpreter: "manual" }] }, db);
    const body = formatClientList(await getState(db), "txt").body;
    expect(body).not.toMatch(/\.\./);
    expect(body).toContain("Door won't open. Dev (QA lead). Released when: Dev releases P71.");
  });
});
