import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { parseSiteChat } from "../chat/parse-lines";
import { buildPrompt, interpretLines } from "./interpret";
import type { InterpretContext } from "./types";

const ctx: InterpretContext = {
  rooms: [301, 302, 303, 304, 305, 306, 307, 308].map((room) => ({ room, scope: room === 308 ? "mock-up only" : "tonight" })),
  openDefects: [
    { ref: "B42", rooms: [302], severity: "blocking", ambiguous: false, summary: "Door closer has failed" },
    { ref: "G19", rooms: [306, 307], severity: "blocking", ambiguous: true, summary: "Cracked wardrobe glass" },
  ],
};

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 20, text: 20, reasoning: undefined } };
const modelReturning = (json: unknown) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({ content: [{ type: "text", text: JSON.stringify(json) }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
  });
const failingModel = () =>
  new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error("network down");
    },
  });

const lines = (text: string) => parseSiteChat(text).lines;

describe("interpretLines with an AI model", () => {
  it("returns validated events from the model", async () => {
    const model = modelReturning({
      lines: [{ lineNo: 1, confidence: 0.9, reason: "Dev located G19", events: [{ type: "defect_room_identified", defectRef: "g19", rooms: [307, 307], severity: null, ambiguous: false, disposition: null, kitStatus: null, summary: "G19 is in 307" }] }],
    });
    const r = await interpretLines(lines("16:05 | Dev (QA) | the G19 crack is in 307 btw"), ctx, { model });
    expect(r[0]).toMatchObject({ interpreter: "ai", confidence: 0.9, note: "Dev located G19" });
    expect(r[0].events[0]).toMatchObject({ type: "defect_room_identified", defectRef: "G19", rooms: [307] }); // upper-cased, de-duplicated
  });

  it("fills in a defect reference the model left out, but never guesses between two", async () => {
    const opened = { type: "defect_opened", defectRef: null, rooms: [305], severity: "blocking", ambiguous: false, disposition: null, kitStatus: null, summary: "Door won't open" };
    const model = modelReturning({ lines: [{ lineNo: 1, confidence: 1, reason: "x", events: [opened, { ...opened, type: "info_only" }] }] });
    const one = await interpretLines(lines("15:47 | Dev (QA) | P71: door in room 305 will not open"), ctx, { model });
    expect(one[0].events.map((e) => e.defectRef)).toEqual(["P71", null]);
    const two = await interpretLines(lines("15:47 | Dev (QA) | P71 and P72: door in room 305 will not open"), ctx, { model });
    expect(two[0].events[0].defectRef).toBeNull();
  });

  it("drops invalid events and falls back when none are valid", async () => {
    const model = modelReturning({ lines: [{ lineNo: 1, confidence: 0.8, reason: "x", events: [{ type: "defect_opened", defectRef: null, rooms: [], severity: null, ambiguous: false, disposition: null, kitStatus: null, summary: "?" }] }] });
    const r = await interpretLines(lines("16:05 | Dev (QA) | room 301 window won't lock, blocking"), ctx, { model });
    expect(r[0].interpreter).toBe("fallback");
    expect(r[0].note).toMatch(/incomplete/);
    expect(r[0].events[0]).toMatchObject({ type: "defect_opened", rooms: [301], severity: "blocking" });
  });

  it("falls back for a line the model skipped", async () => {
    const model = modelReturning({ lines: [] });
    const r = await interpretLines(lines("16:05 | Dev (QA) | B42 cleared"), ctx, { model });
    expect(r[0]).toMatchObject({ interpreter: "fallback", note: expect.stringMatching(/skipped/) });
  });

  it("falls back when the AI request fails", async () => {
    const r = await interpretLines(lines("16:05 | Dev (QA) | B42 cleared"), ctx, { model: failingModel() });
    expect(r[0].interpreter).toBe("fallback");
    expect(r[0].note).toMatch(/failed/);
    expect(r[0].events[0]).toMatchObject({ type: "defect_released", defectRef: "B42" });
  });

  it("falls back when the model returns non-JSON", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({ content: [{ type: "text", text: "Sorry, I can't help" }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
    });
    const r = await interpretLines(lines("16:05 | Dev (QA) | B42 cleared"), ctx, { model });
    expect(r[0].interpreter).toBe("fallback");
  });

  it("an empty event list from the model becomes information only", async () => {
    const model = modelReturning({ lines: [{ lineNo: 1, confidence: 0.7, reason: "chit-chat", events: [] }] });
    const r = await interpretLines(lines("16:05 | Rohan (shift supervisor) | tea is here"), ctx, { model });
    expect(r[0]).toMatchObject({ interpreter: "ai", events: [expect.objectContaining({ type: "info_only" })] });
  });

  it("uses the keyword reader when no model is configured", async () => {
    const r = await interpretLines(lines("16:05 | Dev (QA) | B42 cleared"), ctx, { model: null });
    expect(r[0].note).toMatch(/no AI key/);
  });

  it("does nothing for no lines", async () => {
    expect(await interpretLines([], ctx, { model: failingModel() })).toEqual([]);
  });
});

describe("buildPrompt", () => {
  it("includes rooms, open defects and numbered lines", () => {
    const p = buildPrompt(lines("16:05 | Dev (QA) | hello"), ctx);
    expect(p).toContain("308 (mock-up only)");
    expect(p).toContain("G19: rooms 306 or 307, blocking, room not yet identified");
    expect(p).toContain("[line 1] 16:05 | Dev (QA) | hello");
  });
  it("says none when there are no open defects", () => {
    expect(buildPrompt(lines("16:05 | Dev | hi"), { ...ctx, openDefects: [] })).toContain("Open defects:\n- none");
  });
});
