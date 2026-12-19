import { describe, expect, it } from "vitest";
import { buildSeedEvidence } from "@/lib/data/seed-evidence";
import { ev, msg, PRACTICE_1, PRACTICE_2, seedWith } from "../../../test/helpers";
import { evaluate } from "./evaluate";
import type { Evidence, RoomDecision } from "./types";

const decision = (r: ReturnType<typeof evaluate>, room: number): RoomDecision => {
  const d = r.decisions.find((x) => x.room === room);
  if (!d) throw new Error(`no decision for ${room}`);
  return d;
};
const failing = (d: RoomDecision) => d.checks.filter((c) => !c.ok).map((c) => c.rule);

describe("3:45 pm starting state (T1)", () => {
  const r = evaluate(buildSeedEvidence());

  it("sends exactly 301, 303, 305", () => {
    expect(r.clientList).toEqual([301, 303, 305]);
  });

  it("holds 302, 304, 306, 307 and keeps 308 out of scope", () => {
    expect([302, 304, 306, 307].map((n) => decision(r, n).status)).toEqual(["hold", "hold", "hold", "hold"]);
    expect(decision(r, 308).status).toBe("out_of_scope");
  });

  it("is as of 15:45", () => {
    expect(r.asOf).toBe("2027-02-09T15:45:00+05:30");
  });

  it("302 is held only by B42, with Dev as the person who can release it", () => {
    const d = decision(r, 302);
    expect(failing(d)).toEqual(["defects"]);
    expect(d.blockers).toHaveLength(1);
    expect(d.blockers[0].missing).toContain("B42");
    expect(d.blockers[0].who).toBe("Dev (QA lead)");
    expect(d.blockers[0].release).toBe("Dev releases B42");
  });

  it("302: Ajay's 'sorted' message is shown but does not count", () => {
    const ajay = decision(r, 302).evidence.find((e) => e.label.startsWith("Ajay"));
    expect(ajay?.counted).toBe(false);
    expect(ajay?.note).toMatch(/only Dev/);
  });

  it("303 is sent and its cosmetic C18 goes on the punch list", () => {
    const d = decision(r, 303);
    expect(d.status).toBe("send");
    expect(d.punchList.map((p) => p.defectRef)).toEqual(["C18"]);
  });

  it("304 is held for the partial kit, which only Meera can clear", () => {
    const d = decision(r, 304);
    expect(failing(d)).toEqual(["kit"]);
    expect(d.blockers[0].missing).toContain("Bedside lamp outstanding");
    expect(d.blockers[0].who).toBe("Meera (site stores)");
  });

  it("304: the lamp on the van (Tara, forwarded by Ajay) is information only", () => {
    const notes = decision(r, 304).evidence.filter((e) => e.source.kind === "chat");
    expect(notes.length).toBeGreaterThanOrEqual(2);
    expect(notes.every((n) => !n.counted)).toBe(true);
  });

  it("305 uses the latest inspection by time, not the last row in the file (T2)", () => {
    const d = decision(r, 305);
    expect(d.status).toBe("send");
    expect(d.checks.find((c) => c.rule === "qa")?.detail).toContain("Q05B");
  });

  it("306 and 307 are both held by the unidentified G19", () => {
    for (const n of [306, 307]) {
      const d = decision(r, n);
      expect(failing(d)).toEqual(["defects"]);
      expect(d.blockers[0].missing).toMatch(/G19 could be in 306 or 307/);
      expect(d.blockers[0].release).toMatch(/Dev says which room G19 is in/);
    }
  });

  it("Rohan's 'all eight look ready' changes nothing", () => {
    for (const d of r.decisions) {
      const rohan = d.evidence.find((e) => e.label.startsWith("Rohan"));
      expect(rohan?.counted).toBe(false);
    }
  });

  it("evidence links back to the original CSV rows and chat lines", () => {
    const d = decision(r, 305);
    const qaSource = d.checks.find((c) => c.rule === "qa")!.sources[0];
    expect(qaSource).toMatchObject({ kind: "csv", file: "Inspection_export.csv", row: 6 });
    const b42 = decision(r, 302).blockers[0].sources[0];
    expect(b42.kind === "chat" && b42.line.startsWith("14:40 | Dev (QA) | B42")).toBe(true);
  });

  it("is deterministic: the same evidence gives the same answer", () => {
    expect(evaluate(buildSeedEvidence())).toEqual(evaluate(buildSeedEvidence()));
  });
});

describe("authority rules", () => {
  it("T3: a non-QA release of B42 keeps 302 held", () => {
    const r = evaluate(seedWith(msg("16:00 | Ajay (installer) | B42 is done", [ev({ type: "defect_released", defectRef: "B42", rooms: [302] })])));
    expect(decision(r, 302).status).toBe("hold");
  });

  it("T4: Dev releasing B42 sends 302", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42", rooms: [302] })])));
    expect(decision(r, 302).status).toBe("send");
    expect(r.clientList).toEqual([301, 302, 303, 305]);
  });

  it("Dev releasing by room alone works when the room has exactly one open defect", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | 302 door is fine now", [ev({ type: "defect_released", rooms: [302] })])));
    expect(decision(r, 302).status).toBe("send");
  });

  it("a release that can't tell which of two open defects it means doesn't count", () => {
    const r = evaluate(
      seedWith(
        msg("15:50 | Dev (QA) | X1: 302 tap leaking, blocking", [ev({ type: "defect_opened", defectRef: "X1", rooms: [302], severity: "blocking" })]),
        msg("16:00 | Dev (QA) | 302 is fixed", [ev({ type: "defect_released", rooms: [302] })]),
      ),
    );
    const d = decision(r, 302);
    expect(d.status).toBe("hold");
    expect(d.blockers.map((b) => b.missing).join()).toMatch(/B42.*X1|X1.*B42/);
  });

  it("releasing an unknown defect reference changes nothing", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | Z99 released", [ev({ type: "defect_released", defectRef: "Z99" })])));
    expect(r.clientList).toEqual([301, 303, 305]);
  });

  it("defect references match regardless of case", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | b42 cleared", [ev({ type: "defect_released", defectRef: "b42" })])));
    expect(decision(r, 302).status).toBe("send");
  });

  it("names are matched without regard to case or spaces", () => {
    const r = evaluate(seedWith(msg("16:00 |  dev  (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42" })])));
    expect(decision(r, 302).status).toBe("send");
  });

  it("someone else called 'Devendra' cannot release a defect", () => {
    const r = evaluate(seedWith(msg("16:00 | Devendra (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42" })])));
    expect(decision(r, 302).status).toBe("hold");
  });

  it("T5: Tara saying the kit arrived doesn't clear 304", () => {
    const r = evaluate(seedWith(msg("16:00 | Tara (warehouse) | lamp delivered to 304, kit complete", [ev({ type: "kit_confirmed", rooms: [304], kitStatus: "COMPLETE" })])));
    expect(decision(r, 304).status).toBe("hold");
  });

  it("T6: Meera confirming the full kit sends 304", () => {
    const r = evaluate(seedWith(msg("16:00 | Meera (stores) | 304 lamp received, full kit signed for", [ev({ type: "kit_confirmed", rooms: [304], kitStatus: "COMPLETE" })])));
    expect(decision(r, 304).status).toBe("send");
  });

  it("Meera confirming a partial kit keeps the room held", () => {
    const r = evaluate(seedWith(msg("16:00 | Meera (stores) | 301 missing a towel set", [ev({ type: "kit_confirmed", rooms: [301], kitStatus: "PARTIAL", summary: "Towel set missing" })])));
    expect(decision(r, 301).status).toBe("hold");
    expect(decision(r, 301).blockers[0].missing).toMatch(/partial/i);
  });

  it("a kit message without a clear status is treated as not complete", () => {
    const r = evaluate(seedWith(msg("16:00 | Meera (stores) | about 304", [{ ...ev({ type: "kit_confirmed", rooms: [304] }), kitStatus: null }])));
    expect(decision(r, 304).status).toBe("hold");
  });

  it("T7: Dev identifying G19 in 307 releases 306 and keeps 307", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | G19 is in 307", [ev({ type: "defect_room_identified", defectRef: "G19", rooms: [307] })])));
    expect(decision(r, 306).status).toBe("send");
    expect(decision(r, 307).status).toBe("hold");
    expect(decision(r, 307).blockers[0].missing).toMatch(/^Blocking defect G19 open/);
  });

  it("only Dev can identify the room of an ambiguous defect", () => {
    const r = evaluate(seedWith(msg("16:00 | Ajay (installer) | G19 is in 307", [ev({ type: "defect_room_identified", defectRef: "G19", rooms: [307] })])));
    expect(decision(r, 306).status).toBe("hold");
  });

  it("Dev releasing an ambiguous defect clears both rooms", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | G19 was a reflection, no crack", [ev({ type: "defect_released", defectRef: "G19" })])));
    expect(decision(r, 306).status).toBe("send");
    expect(decision(r, 307).status).toBe("send");
  });

  it("T8: a cosmetic defect does not hold a room", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | C20: scuff on 301 skirting, cosmetic", [ev({ type: "defect_opened", defectRef: "C20", rooms: [301], severity: "cosmetic" })])));
    expect(decision(r, 301).status).toBe("send");
    expect(decision(r, 301).punchList[0].defectRef).toBe("C20");
  });

  it("a blocking report from someone other than Dev still holds the room (safer)", () => {
    const r = evaluate(seedWith(msg("16:00 | Ajay (installer) | 301 window won't lock", [ev({ type: "defect_opened", rooms: [301], severity: "blocking" })])));
    expect(decision(r, 301).status).toBe("hold");
    expect(decision(r, 301).evidence.some((e) => e.note?.includes("Held to be safe"))).toBe(true);
  });

  it("an unlabelled defect gets a readable name", () => {
    const r = evaluate(seedWith(msg("16:00 | Ajay (installer) | 301 window won't lock", [ev({ type: "defect_opened", rooms: [301], severity: "blocking" })])));
    expect(decision(r, 301).blockers[0].missing).toContain("UNLABELLED 16:00 AJAY");
  });

  it("a defect with unknown severity is treated as blocking", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | D1 on 301", [{ ...ev({ type: "defect_opened", defectRef: "D1", rooms: [301] }), severity: null }])));
    expect(decision(r, 301).status).toBe("hold");
  });

  it("Dev can downgrade a defect to cosmetic, others cannot", () => {
    const byAjay = evaluate(seedWith(msg("16:00 | Ajay (installer) | B42 is only cosmetic", [ev({ type: "defect_reclassified", defectRef: "B42", severity: "cosmetic" })])));
    expect(decision(byAjay, 302).status).toBe("hold");
    const byDev = evaluate(seedWith(msg("16:00 | Dev (QA) | B42 downgrade to cosmetic", [ev({ type: "defect_reclassified", defectRef: "B42", severity: "cosmetic" })])));
    expect(decision(byDev, 302).status).toBe("send");
  });

  it("anyone can upgrade a cosmetic defect to blocking", () => {
    const r = evaluate(seedWith(msg("16:00 | Ajay (installer) | C18 label is actually loose glass, blocking", [ev({ type: "defect_reclassified", defectRef: "C18", severity: "blocking" })])));
    expect(decision(r, 303).status).toBe("hold");
  });

  it("a reopened defect holds the room again", () => {
    const r = evaluate(
      seedWith(
        msg("16:00 | Dev (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42" })]),
        msg("16:10 | Dev (QA) | B42 failed again, blocking", [ev({ type: "defect_opened", defectRef: "B42", rooms: [302], severity: "blocking" })]),
      ),
    );
    expect(decision(r, 302).status).toBe("hold");
  });
});

describe("inspections and event time", () => {
  it("T12: a later HOLD inspection by Dev holds 301", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | Re-inspected 301, hold", [ev({ type: "inspection_recorded", rooms: [301], disposition: "HOLD" })])));
    expect(decision(r, 301).status).toBe("hold");
  });

  it("an inspection reported by someone other than Dev doesn't count", () => {
    const r = evaluate(seedWith(msg("16:00 | Rohan (shift supervisor) | 301 inspection fail", [ev({ type: "inspection_recorded", rooms: [301], disposition: "FAIL" })])));
    expect(decision(r, 301).status).toBe("send");
  });

  it("a message with an earlier time than existing records is ordered by its own time (corrections)", () => {
    // Dev posts at 16:20 a correction that the real re-inspection happened at 12:00 (earlier than Q01 at 13:25).
    const r = evaluate(seedWith(msg("12:00 | Dev (QA) | 301 hold", [ev({ type: "inspection_recorded", rooms: [301], disposition: "HOLD" })])));
    // Q01 PASS at 13:25 is later, so it stays the latest inspection.
    expect(decision(r, 301).status).toBe("send");
  });

  it("two inspections at the same minute that disagree hold the room", () => {
    const r = evaluate(
      seedWith(
        msg("16:00 | Dev (QA) | 301 pass", [ev({ type: "inspection_recorded", rooms: [301], disposition: "PASS" })]),
        msg("16:00 | Dev (QA) | 301 hold", [ev({ type: "inspection_recorded", rooms: [301], disposition: "HOLD" })]),
      ),
    );
    expect(decision(r, 301).status).toBe("hold");
    expect(decision(r, 301).blockers[0].missing).toMatch(/disagree/);
  });

  it("an inspection with no result counts as not passed", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | 301 inspected", [{ ...ev({ type: "inspection_recorded", rooms: [301] }), disposition: null }])));
    expect(decision(r, 301).status).toBe("hold");
  });

  it("a later pass by Dev clears a HOLD inspection", () => {
    const e: Evidence = buildSeedEvidence();
    e.inspections = e.inspections.filter((i) => i.ref !== "Q05B"); // pretend only the HOLD exists
    expect(decision(evaluate(e), 305).status).toBe("hold");
    const r = evaluate({ ...e, ...seedWith(msg("16:00 | Dev (QA) | 305 re-inspected, pass", [ev({ type: "inspection_recorded", rooms: [305], disposition: "PASS" })])), inspections: e.inspections });
    expect(decision(r, 305).status).toBe("send");
  });

  it("T11: release at 16:10 doesn't help if Dev's 16:05 inspection is HOLD", () => {
    const r = evaluate(
      seedWith(
        msg("16:05 | Dev (QA) | 302 re-inspected: hold", [ev({ type: "inspection_recorded", rooms: [302], disposition: "HOLD" })]),
        msg("16:10 | Dev (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42" })]),
      ),
    );
    expect(decision(r, 302).status).toBe("hold");
    expect(failing(decision(r, 302))).toEqual(["qa"]);
  });

  it("a room with no inspection is held", () => {
    const e = buildSeedEvidence();
    e.inspections = e.inspections.filter((i) => i.room !== 301);
    const d = decision(evaluate(e), 301);
    expect(d.status).toBe("hold");
    expect(d.blockers[0].missing).toBe("No QA inspection recorded");
  });

  it("a room with no kit receipt is held", () => {
    const e = buildSeedEvidence();
    e.kits = e.kits.filter((k) => k.room !== 301);
    expect(decision(evaluate(e), 301).blockers[0].missing).toBe("No kit receipt from Meera");
  });

  it("a kit row signed by someone other than Meera is ignored", () => {
    const e = buildSeedEvidence();
    e.kits = e.kits.map((k) => (k.room === 301 ? { ...k, receiver: "Tara" } : k));
    const d = decision(evaluate(e), 301);
    expect(d.status).toBe("hold");
    expect(d.evidence.some((x) => x.note?.includes("only Meera"))).toBe(true);
  });
});

describe("scope and odd input", () => {
  it("308 stays out of scope even if everything else passes", () => {
    const d = decision(evaluate(buildSeedEvidence()), 308);
    expect(d.status).toBe("out_of_scope");
    expect(evaluate(buildSeedEvidence()).clientList).not.toContain(308);
  });

  it("scope text is matched without regard to case or spaces", () => {
    const e = buildSeedEvidence();
    e.rooms = e.rooms.map((r) => (r.room === 308 ? { ...r, scope: "  Tonight " } : r));
    expect(decision(evaluate(e), 308).status).toBe("send");
  });

  it("a message about a room not on the register is ignored for that room and warned about", () => {
    const r = evaluate(seedWith(msg("16:00 | Dev (QA) | 309 has a broken lock, blocking", [ev({ type: "defect_opened", rooms: [309], severity: "blocking" })])));
    expect(r.decisions.map((d) => d.room)).not.toContain(309);
    expect(r.warnings.join()).toMatch(/309/);
    expect(r.clientList).toEqual([301, 303, 305]);
  });

  it("an event whose message is missing is never counted", () => {
    const e = buildSeedEvidence();
    e.events.push({ ...ev({ type: "defect_released", defectRef: "B42" }), messageId: "ghost", idx: 0, interpreter: "ai", corrected: false });
    expect(decision(evaluate(e), 302).status).toBe("hold");
  });

  it("empty evidence produces an empty list without crashing", () => {
    const r = evaluate({ rooms: [], inspections: [], kits: [], messages: [], events: [], baselineAt: "2027-02-09T15:45:00+05:30" });
    expect(r.clientList).toEqual([]);
    expect(r.decisions).toEqual([]);
  });

  it("asOf moves forward with the latest message", () => {
    const r = evaluate(seedWith(msg("16:20 | Dev (QA) | hi", [ev({ type: "info_only" })])));
    expect(r.asOf).toBe("2027-02-09T16:20:00+05:30");
  });
});

describe("practice messages (T9)", () => {
  const r = evaluate(
    seedWith(
      msg(PRACTICE_1, [ev({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking", summary: "Bathroom door won't open from inside" })]),
      msg(PRACTICE_2, [ev({ type: "defect_released", rooms: [305], summary: "Installer adjusted the door" })]),
    ),
  );
  it("holds 305 because Ajay can't release P71", () => {
    expect(r.clientList).toEqual([301, 303]);
    expect(decision(r, 305).blockers[0].missing).toContain("P71");
  });
});

describe("evidence tone", () => {
  const r = evaluate(buildSeedEvidence());
  it("a claim from the wrong person is marked rejected", () => {
    expect(decision(r, 302).evidence.find((e) => e.label.startsWith("Ajay"))?.rejected).toBe(true);
  });
  it("information-only messages are not marked rejected", () => {
    expect(decision(r, 304).evidence.filter((e) => e.label.startsWith("Tara")).every((e) => !e.rejected && !e.counted)).toBe(true);
  });
  it("counted evidence is never rejected", () => {
    expect(r.decisions.flatMap((d) => d.evidence).filter((e) => e.counted).every((e) => !e.rejected)).toBe(true);
  });
});

describe("a release that names only some of a defect's rooms", () => {
  const identified = ev({ type: "defect_room_identified", defectRef: "G19", rooms: [307] });
  const clear306 = ev({ type: "defect_released", defectRef: "G19", rooms: [306] });

  it.each([
    ["identified first", [identified, clear306]],
    ["released first", [clear306, identified]],
  ])("'G19 is in 307, 306 is clear' releases 306 and keeps 307 held (%s)", (_name, events) => {
    const r = evaluate(seedWith(msg("16:05 | Dev (QA) | the G19 crack is in 307, 306 is clear", events)));
    expect(r.clientList).toEqual([301, 303, 305, 306]);
    expect(decision(r, 307).blockers[0].missing).toContain("G19");
  });
  it("'306 is clear' alone doesn't close G19, and says why", () => {
    const r = evaluate(seedWith(msg("16:05 | Dev (QA) | 306 is cleared", [ev({ type: "defect_released", rooms: [306] })])));
    expect(r.clientList).toEqual([301, 303, 305]);
    expect(decision(r, 307).evidence.at(-1)?.note).toBe("Doesn't count: G19 could still affect 307, which this message doesn't release.");
  });
  it("a release naming every room still counts", () => {
    const r = evaluate(seedWith(msg("16:05 | Dev (QA) | G19 cleared in 306 and 307", [ev({ type: "defect_released", defectRef: "G19", rooms: [306, 307] })])));
    expect(r.clientList).toEqual([301, 303, 305, 306, 307]);
  });
});
