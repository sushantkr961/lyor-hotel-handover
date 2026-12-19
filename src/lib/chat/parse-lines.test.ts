import { describe, expect, it } from "vitest";
import { fingerprintSource, MAX_INPUT_CHARS, MAX_LINES, parseAuthor, parseSiteChat, parseTime } from "./parse-lines";

describe("parseTime", () => {
  it.each([
    ["15:47", "15:47"],
    ["9:05", "09:05"],
    ["3:47 pm", "15:47"],
    ["3:47PM", "15:47"],
    ["12:10 am", "00:10"],
    ["12:10 pm", "12:10"],
    ["3.47 p.m.", "15:47"],
    ["15.47", "15:47"],
    ["00:00", "00:00"],
    ["23:59", "23:59"],
  ])("%s -> %s", (input, expected) => expect(parseTime(input)).toBe(expected));

  it.each(["24:00", "15:60", "13:00 pm", "0:30 am", "1547", "noon", "", "15:4", "-1:00"])("rejects %s", (input) => {
    expect(parseTime(input)).toBeNull();
  });
});

describe("parseAuthor", () => {
  it("splits name and role", () => expect(parseAuthor("Dev (QA)")).toEqual({ name: "Dev", role: "QA" }));
  it("accepts a name without a role", () => expect(parseAuthor("Meera")).toEqual({ name: "Meera", role: null }));
  it("keeps multi-word roles", () => expect(parseAuthor("Rohan (shift supervisor)")).toEqual({ name: "Rohan", role: "shift supervisor" }));
  it("treats empty brackets as no role", () => expect(parseAuthor("Dev ()")).toEqual({ name: "Dev", role: null }));
  it("rejects empty and broken authors", () => {
    expect(parseAuthor("")).toBeNull();
    expect(parseAuthor("(QA)")).toBeNull();
    expect(parseAuthor("Dev (QA")).toBeNull();
  });
});

describe("parseSiteChat", () => {
  it("parses the practice lines", () => {
    const r = parseSiteChat(
      "15:47 | Dev (QA) | P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.\n15:50 | Ajay (installer) | I have adjusted the door in 305. It opens now. Can the front desk issue keys?",
    );
    expect(r.errors).toEqual([]);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]).toMatchObject({ lineNo: 1, time: "15:47", at: "2027-02-09T15:47:00+05:30", authorName: "Dev", authorRole: "QA" });
    expect(r.lines[1].body).toBe("I have adjusted the door in 305. It opens now. Can the front desk issue keys?");
  });

  it("accepts the header and takes its date", () => {
    const r = parseSiteChat("Opening team | 10 Feb 2027 | Site chat through 16:20 IST\n16:05 | Dev (QA) | hello");
    expect(r.header).toContain("Opening team");
    expect(r.date).toBe("2027-02-10");
    expect(r.lines[0].at).toBe("2027-02-10T16:05:00+05:30");
  });

  it("defaults to 9 Feb 2027 without a header", () => {
    expect(parseSiteChat("16:05 | Dev (QA) | hello").lines[0].at).toBe("2027-02-09T16:05:00+05:30");
  });

  it("ignores blank lines, Windows line endings and extra spaces", () => {
    const r = parseSiteChat("\r\n\r\n  16:05  |  Dev (QA)  |  hello there  \r\n\r\n16:06|Meera|ok\r\n");
    expect(r.errors).toEqual([]);
    expect(r.lines.map((l) => [l.time, l.authorName, l.body])).toEqual([
      ["16:05", "Dev", "hello there"],
      ["16:06", "Meera", "ok"],
    ]);
  });

  it("keeps pipes that appear inside the message text", () => {
    expect(parseSiteChat("16:05 | Dev (QA) | 302 | 303 both fine").lines[0].body).toBe("302 | 303 both fine");
  });

  it("joins a wrapped line onto the message above", () => {
    const r = parseSiteChat("16:05 | Dev (QA) | G19 is\nin room 307");
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].body).toBe("G19 is in room 307");
    expect(r.lines[0].raw).toBe("16:05 | Dev (QA) | G19 is\nin room 307");
  });

  it("reports text that isn't a chat line", () => {
    const r = parseSiteChat("hello there");
    expect(r.lines).toEqual([]);
    expect(r.errors[0].message).toMatch(/isn't in the site chat format/);
  });

  it("reports a missing author", () => {
    const r = parseSiteChat("16:05 |  | hello");
    expect(r.errors[0].message).toMatch(/add who sent it/);
  });

  it("reports an empty message", () => {
    expect(parseSiteChat("16:05 | Dev (QA) |   ").errors[0].message).toMatch(/empty/);
  });

  it("reports an invalid time instead of guessing", () => {
    const r = parseSiteChat("25:05 | Dev (QA) | hello");
    expect(r.lines).toEqual([]);
    expect(r.errors).toHaveLength(1);
  });

  it("parses good lines even when others are bad", () => {
    const r = parseSiteChat("junk\n16:05 | Dev (QA) | fine\n16:06 | | nobody");
    expect(r.lines).toHaveLength(1);
    expect(r.errors).toHaveLength(2);
  });

  it("handles curly quotes, non-breaking spaces and full-width pipes", () => {
    const r = parseSiteChat("16:05\u00A0｜ Dev (QA) ｜ it\u2019s \u201Cfine\u201D");
    expect(r.errors).toEqual([]);
    expect(r.lines[0].body).toBe(`it's "fine"`);
  });

  it("rejects input that is too long", () => {
    const r = parseSiteChat("x".repeat(MAX_INPUT_CHARS + 1));
    expect(r.lines).toEqual([]);
    expect(r.errors[0].message).toMatch(/more than/);
  });

  it("caps the number of messages", () => {
    const text = Array.from({ length: MAX_LINES + 3 }, (_, i) => `16:${String(i % 60).padStart(2, "0")} | Dev (QA) | m${i}`).join("\n");
    const r = parseSiteChat(text);
    expect(r.lines).toHaveLength(MAX_LINES);
    expect(r.errors).toHaveLength(3);
  });

  it("returns nothing for empty input", () => {
    expect(parseSiteChat("")).toMatchObject({ lines: [], errors: [] });
    expect(parseSiteChat("   \n \n")).toMatchObject({ lines: [], errors: [] });
  });

  it("parses all of Site_chat_1545.txt", async () => {
    const fs = await import("node:fs");
    const text = fs.readFileSync("docs/assignment/Case_files/Site_chat_1545.txt", "utf8");
    const r = parseSiteChat(text);
    expect(r.errors).toEqual([]);
    expect(r.header).toMatch(/^Opening team/);
    expect(r.lines).toHaveLength(7);
  });
});

describe("fingerprintSource", () => {
  const base = { time: "15:47", authorName: "Dev", body: "Block 305 now" };
  it("is the same for the same message with different spacing or case", () => {
    expect(fingerprintSource("2027-02-09", base)).toBe(fingerprintSource("2027-02-09", { time: "15:47", authorName: " dev ", body: "block  305 now " }));
  });
  it("differs when the time, author, date or words differ", () => {
    const f = fingerprintSource("2027-02-09", base);
    expect(fingerprintSource("2027-02-09", { ...base, time: "15:48" })).not.toBe(f);
    expect(fingerprintSource("2027-02-09", { ...base, authorName: "Ajay" })).not.toBe(f);
    expect(fingerprintSource("2027-02-10", base)).not.toBe(f);
    expect(fingerprintSource("2027-02-09", { ...base, body: "Block 306 now" })).not.toBe(f);
  });
});
