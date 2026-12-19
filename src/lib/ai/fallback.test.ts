import { describe, expect, it } from "vitest";
import { fallbackRead } from "./fallback";
import type { InterpretContext } from "./types";

const ctx: InterpretContext = {
  rooms: [301, 302, 303, 304, 305, 306, 307, 308].map((room) => ({ room, scope: "tonight" })),
  openDefects: [
    { ref: "B42", rooms: [302], severity: "blocking", ambiguous: false, summary: "Door closer" },
    { ref: "G19", rooms: [306, 307], severity: "blocking", ambiguous: true, summary: "Cracked glass" },
  ],
};
const read = (body: string) => fallbackRead(body, ctx)[0];

describe("keyword fallback reader", () => {
  it("practice line 1: blocking defect P71 on 305", () => {
    expect(read("P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.")).toMatchObject({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking" });
  });
  it("practice line 2: a release claim on 305", () => {
    expect(read("I have adjusted the door in 305. It opens now. Can the front desk issue keys?")).toMatchObject({ type: "defect_released", rooms: [305] });
  });
  it("cosmetic defect", () => {
    expect(read("C18: room 303 has a crooked maker's label. Cosmetic only")).toMatchObject({ type: "defect_opened", severity: "cosmetic", defectRef: "C18" });
  });
  it("ambiguous rooms", () => {
    expect(read("G20: cracked mirror in either 301 or 303")).toMatchObject({ type: "defect_opened", rooms: [301, 303], ambiguous: true });
  });
  it("forwards are information only", () => {
    expect(read("Forwarding Tara's 15:11 message: spare lamp for 304 left on van 2.")).toMatchObject({ type: "info_only" });
  });
  it("items in transit are information only", () => {
    expect(read("Spare lamp for 304 left the warehouse on van 2.")).toMatchObject({ type: "info_only" });
  });
  it("kit confirmed complete", () => {
    expect(read("Lamp received for 304, full kit now signed for")).toMatchObject({ type: "kit_confirmed", rooms: [304], kitStatus: "COMPLETE" });
  });
  it("kit partial", () => {
    expect(read("301 kit received but towels still missing")).toMatchObject({ type: "kit_confirmed", kitStatus: "PARTIAL" });
  });
  it("inspection pass", () => {
    expect(read("Re-inspected 302, pass")).toMatchObject({ type: "inspection_recorded", rooms: [302], disposition: "PASS" });
  });
  it("room identified", () => {
    expect(read("G19 is in 307")).toMatchObject({ type: "defect_room_identified", defectRef: "G19", rooms: [307] });
  });
  it("links a release to the open defect in that room when no reference is given", () => {
    expect(read("302 door is fine now")).toMatchObject({ type: "defect_released", defectRef: "B42" });
  });
  it("downgrade", () => {
    expect(read("B42 downgrade to cosmetic")).toMatchObject({ type: "defect_reclassified", defectRef: "B42", severity: "cosmetic" });
  });
  it("room numbers are never taken as defect references", () => {
    expect(read("room 305 broken lock").defectRef).toBeNull();
  });
  it("chit-chat is information only", () => {
    expect(read("Can someone bring tea?")).toMatchObject({ type: "info_only", rooms: [] });
  });
  it("'no longer blocking' is a release", () => {
    expect(read("B42 is no longer blocking")).toMatchObject({ type: "defect_released", defectRef: "B42" });
  });
});

import { shortSummary } from "./fallback";
describe("shortSummary", () => {
  it("drops the reference and keeps the first sentence", () => {
    expect(shortSummary("P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.")).toBe("The bathroom door in room 305 will not open from inside");
  });
  it("cuts long text at a word boundary", () => {
    const s = shortSummary("word ".repeat(40), 20);
    expect(s.length).toBeLessThanOrEqual(21);
    expect(s.endsWith("…")).toBe(true);
  });
  it("never returns empty", () => {
    expect(shortSummary("...")).toBe("...");
  });
});

describe("room identification with several rooms mentioned", () => {
  it("picks the room after 'is in'", () => {
    expect(read("G19 is in 307, 306 is clear")).toMatchObject({ type: "defect_room_identified", defectRef: "G19", rooms: [307] });
  });
  it("handles 'found in room'", () => {
    expect(read("G19 found in room 306")).toMatchObject({ type: "defect_room_identified", rooms: [306] });
  });
});

describe("negated messages never read as good news", () => {
  const cosmetic: InterpretContext = { ...ctx, openDefects: [...ctx.openDefects, { ref: "C18", rooms: [303], severity: "cosmetic", ambiguous: false, summary: "Crooked label" }] };

  it.each([
    "B42 is not released yet.",
    "B42 still not fixed, do not release 302.",
    "B42 isn't cleared.",
    "B42 isn’t cleared.",
    "B42 isnt fixed",
    "B42 cannot be released today.",
    "B42 has never been fixed",
    "B42 is yet to be released",
    "B42 released? Not yet.",
    "B42 is not unblocked",
    "302 door is not fixed",
  ])("keeps an open blocking defect open: %s", (body) => {
    expect(read(body)).toMatchObject({ type: "info_only" });
  });

  it("holds a room that has no open defect when told not to release it", () => {
    expect(read("Do not release 301")).toMatchObject({ type: "defect_opened", defectRef: null, rooms: [301], severity: "blocking" });
    expect(read("B42 not fixed, do not release 305")).toMatchObject({ type: "defect_opened", defectRef: "B42", rooms: [305], severity: "blocking" });
  });
  it("does not let a cosmetic defect in the room hide a 'not fixed' report", () => {
    expect(fallbackRead("303 shower is not fixed", cosmetic)[0]).toMatchObject({ type: "defect_opened", defectRef: null, rooms: [303], severity: "blocking" });
    expect(fallbackRead("C18 in 303 is not fixed yet", cosmetic)[0]).toMatchObject({ type: "info_only" });
  });

  it.each(["Room 301 has not passed inspection.", "Room 301 did not pass.", "301 inspection not done yet", "Re-inspected 301, not clear"])("is not an inspection pass: %s", (body) => {
    expect(read(body)).toMatchObject({ type: "inspection_recorded", rooms: [301], disposition: "HOLD" });
  });

  it.each(["Full kit for 304 has not arrived.", "304 kit isn't complete.", "Kit for 304 is incomplete", "Lamp for 304 not received", "Kit for 304 hasn't been signed for", "Full kit for 304? Not yet."])("is not a full kit: %s", (body) => {
    expect(read(body)).toMatchObject({ type: "kit_confirmed", rooms: [304], kitStatus: "PARTIAL" });
  });

  it("does not place a defect in a room it was ruled out of", () => {
    expect(read("G19 was not found in 306").type).toBe("info_only");
    expect(read("Not sure G19 is in 306").type).toBe("info_only");
  });
  it("does not downgrade on 'not cosmetic'", () => {
    expect(read("Do not downgrade B42 to cosmetic")).toMatchObject({ type: "defect_reclassified", severity: "blocking" });
    expect(read("D50: scratch in 301 is not cosmetic")).toMatchObject({ type: "defect_opened", severity: "blocking" });
  });

  it("still reads real good news when 'not' belongs to another part of the message", () => {
    expect(read("B42 did not close before, fixed now")).toMatchObject({ type: "defect_released", defectRef: "B42" });
    expect(read("B42 is not blocking any more")).toMatchObject({ type: "defect_released", defectRef: "B42" });
    expect(read("Was not ready earlier but 304 full kit received")).toMatchObject({ type: "kit_confirmed", kitStatus: "COMPLETE" });
    expect(read("Re-inspected 302, no issues, pass")).toMatchObject({ type: "inspection_recorded", disposition: "PASS" });
  });
});
