import { describe, expect, it } from "vitest";
import { buildSeedEvidence } from "@/lib/data/seed-evidence";
import { ev, msg, PRACTICE_1, PRACTICE_2 } from "../../../test/helpers";
import { diffResults, previewBatch, withPending } from "./diff";
import { evaluate } from "./evaluate";

describe("previewBatch", () => {
  const seed = buildSeedEvidence();
  const p1 = msg(PRACTICE_1, [ev({ type: "defect_opened", defectRef: "P71", rooms: [305], severity: "blocking" })]);
  const p2 = msg(PRACTICE_2, [ev({ type: "defect_released", rooms: [305] })]);

  it("shows 305 moving from send to hold and being removed from the list", () => {
    const p = previewBatch(seed, [p1, p2]);
    expect(p.overall.removed).toEqual([305]);
    expect(p.overall.added).toEqual([]);
    expect(p.overall.after).toEqual([301, 303]);
    expect(p.overall.changes).toEqual([expect.objectContaining({ room: 305, from: "send", to: "hold" })]);
  });

  it("attributes the change to the message that caused it", () => {
    const p = previewBatch(seed, [p1, p2]);
    const first = p.perMessage.find((m) => m.tempId === p1.tempId)!;
    const second = p.perMessage.find((m) => m.tempId === p2.tempId)!;
    expect(first.diff.removed).toEqual([305]);
    expect(second.diff.removed).toEqual([]);
    expect(second.diff.changes).toEqual([]);
  });

  it("orders messages by event time even if pasted out of order", () => {
    const p = previewBatch(seed, [p2, p1]);
    expect(p.perMessage.map((m) => m.tempId)).toEqual([p1.tempId, p2.tempId]);
    expect(p.overall.after).toEqual([301, 303]);
  });

  it("shows additions", () => {
    const release = msg("16:00 | Dev (QA) | B42 cleared", [ev({ type: "defect_released", defectRef: "B42" })]);
    const p = previewBatch(seed, [release]);
    expect(p.overall.added).toEqual([302]);
    expect(p.overall.changes[0].clearedBlockers[0]).toContain("B42");
  });

  it("reports blocker changes even when the status stays the same", () => {
    const extra = msg("16:00 | Dev (QA) | X9: 302 shower leaking, blocking", [ev({ type: "defect_opened", defectRef: "X9", rooms: [302], severity: "blocking" })]);
    const p = previewBatch(seed, [extra]);
    expect(p.overall.changes).toHaveLength(1);
    expect(p.overall.changes[0]).toMatchObject({ room: 302, from: "hold", to: "hold" });
    expect(p.overall.changes[0].newBlockers[0]).toContain("X9");
  });

  it("an empty batch changes nothing", () => {
    const p = previewBatch(seed, []);
    expect(p.overall).toMatchObject({ added: [], removed: [], changes: [] });
  });

  it("info-only messages change nothing", () => {
    const p = previewBatch(seed, [msg("16:00 | Tara (warehouse) | van 2 stuck in traffic", [ev({ type: "info_only", rooms: [304] })])]);
    expect(p.overall.changes).toEqual([]);
  });

  it("matches a full evaluate of the combined evidence", () => {
    const p = previewBatch(seed, [p1, p2]);
    expect(p.after).toEqual(evaluate(withPending(seed, [p1, p2])));
  });
});

describe("diffResults", () => {
  it("is empty when comparing a result with itself", () => {
    const r = evaluate(buildSeedEvidence());
    expect(diffResults(r, r)).toMatchObject({ added: [], removed: [], changes: [] });
  });
});
