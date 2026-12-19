/**
 * HTTP tests against a running server: API_BASE_URL=http://localhost:3100 pnpm test:api
 * Covers status codes, error bodies and the edge cases a browser or reviewer could hit.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { PRACTICE_1, PRACTICE_2 } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any -- loose JSON bodies in HTTP tests */
const BASE = process.env.API_BASE_URL;
const d = BASE ? describe : describe.skip;

let ipCounter = 0;
/** Each test gets its own client address so rate limits don't leak between tests. */
const ip = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip(), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text, headers: res.headers };
}

d("API over HTTP", () => {
  beforeEach(async () => {
    const r = await post("/api/reset", {});
    expect(r.status).toBe(200);
  });

  describe("GET /api/state", () => {
    it("returns the board with an ETag", async () => {
      const res = await fetch(`${BASE}/api/state`);
      expect(res.status).toBe(200);
      expect(res.headers.get("etag")).toMatch(/^W\/"v\d+"$/);
      const body = await res.json();
      expect(body.result.clientList).toEqual([301, 303, 305]);
      expect(body.evidence.rooms).toHaveLength(8);
    });

    it("answers 304 when the client already has this version", async () => {
      const etag = (await fetch(`${BASE}/api/state`)).headers.get("etag")!;
      const res = await fetch(`${BASE}/api/state`, { headers: { "If-None-Match": etag } });
      expect(res.status).toBe(304);
    });

    it("answers 200 for an old version", async () => {
      const res = await fetch(`${BASE}/api/state`, { headers: { "If-None-Match": 'W/"v0"' } });
      expect(res.status).toBe(200);
    });
  });

  describe("POST /api/interpret", () => {
    it("previews the practice lines", async () => {
      const r = await post("/api/interpret", { text: `${PRACTICE_1}\n${PRACTICE_2}` });
      expect(r.status).toBe(200);
      expect(r.json.preview.overall.after).toEqual([301, 303]);
      expect(r.json.lines.every((l: any) => l.reading.events.length > 0)).toBe(true);
    });

    it.each([
      ["empty text", { text: "" }, 400, "empty"],
      ["whitespace only", { text: "   \n  " }, 400, "empty"],
      ["missing text", {}, 400, "invalid_request"],
      ["text is a number", { text: 42 }, 400, "invalid_request"],
      ["text too long", { text: "x".repeat(10_001) }, 400, "invalid_request"],
    ])("%s -> %i", async (_, body, status, code) => {
      const r = await post("/api/interpret", body);
      expect(r.status).toBe(status);
      expect(r.json.error.code).toBe(code);
      expect(typeof r.json.error.message).toBe("string");
    });

    it("malformed JSON -> 400 invalid_json", async () => {
      const r = await post("/api/interpret", "{not json");
      expect(r.status).toBe(400);
      expect(r.json.error.code).toBe("invalid_json");
    });

    it("empty body -> 400", async () => {
      const r = await post("/api/interpret", "");
      expect(r.status).toBe(400);
    });

    it("oversized body -> 413", async () => {
      const r = await post("/api/interpret", JSON.stringify({ text: "y".repeat(60_000) }));
      expect(r.status).toBe(413);
    });

    it("text with no chat lines returns 200 with errors, not a crash", async () => {
      const r = await post("/api/interpret", { text: "hello, is this thing on?" });
      expect(r.status).toBe(200);
      expect(r.json.lines).toEqual([]);
      expect(r.json.errors.length).toBe(1);
    });

    it("unicode, emoji and HTML in messages are treated as plain text", async () => {
      const r = await post("/api/interpret", { text: '16:00 | Dev (QA) | <script>alert(1)</script> 302 नमस्ते 🚪 broken, blocking' });
      expect(r.status).toBe(200);
      expect(r.json.lines[0].body).toContain("<script>");
    });

    it("GET is not allowed", async () => {
      const res = await fetch(`${BASE}/api/interpret`);
      expect(res.status).toBe(405);
    });
  });

  describe("POST /api/apply", () => {
    async function practiceBody() {
      const i = await post("/api/interpret", { text: `${PRACTICE_1}\n${PRACTICE_2}` });
      return {
        baseVersion: i.json.version,
        date: i.json.date,
        messages: i.json.lines.map((l: any) => ({ raw: l.raw, events: l.reading.events, aiEvents: l.reading.events, interpreter: l.reading.interpreter })),
      };
    }

    it("applies, then replays without duplicating", async () => {
      const body = await practiceBody();
      const first = await post("/api/apply", body);
      expect(first.status).toBe(200);
      expect(first.json.applied).toBe(2);
      expect(first.json.state.result.clientList).toEqual([301, 303]);
      const again = await post("/api/apply", body);
      expect(again.status).toBe(200);
      expect(again.json).toMatchObject({ applied: 0, alreadyApplied: 2 });
    });

    it("parallel identical requests store the message once", async () => {
      const body = await practiceBody();
      const results = await Promise.all(Array.from({ length: 5 }, () => post("/api/apply", body)));
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(results.reduce((n, r) => n + r.json.applied, 0)).toBe(2);
      const state = await (await fetch(`${BASE}/api/state`)).json();
      expect(state.evidence.messages).toHaveLength(9);
    });

    it("a stale preview -> 409 with the current version", async () => {
      const body = await practiceBody();
      await post("/api/reset", {});
      const r = await post("/api/apply", body);
      expect(r.status).toBe(409);
      expect(r.json.error.code).toBe("stale_preview");
      expect(r.json.error.details.currentVersion).toBeGreaterThan(body.baseVersion);
    });

    it.each([
      ["no messages", { baseVersion: 1, messages: [] }],
      ["missing events", { baseVersion: 1, messages: [{ raw: PRACTICE_1, interpreter: "ai" }] }],
      ["invalid event", { baseVersion: 1, messages: [{ raw: PRACTICE_1, events: [{ type: "defect_opened" }], interpreter: "ai" }] }],
      ["rooms as strings", { baseVersion: 1, messages: [{ raw: PRACTICE_1, events: [{ type: "info_only", defectRef: null, rooms: ["305"], severity: null, ambiguous: false, disposition: null, kitStatus: null, summary: "x" }], interpreter: "ai" }] }],
      ["array body", []],
      ["null body", null],
    ])("%s -> 400", async (_, body) => {
      const r = await post("/api/apply", body);
      expect(r.status).toBe(400);
      expect(r.json.error).toBeTruthy();
    });

    it("raw text that isn't a chat line -> 400 invalid_message", async () => {
      const state = await (await fetch(`${BASE}/api/state`)).json();
      const r = await post("/api/apply", { baseVersion: state.version, messages: [{ raw: "DROP TABLE messages;", events: [], interpreter: "manual" }] });
      expect(r.status).toBe(400);
      expect(r.json.error.code).toBe("invalid_message");
    });

    it("SQL-looking text is stored as plain text", async () => {
      const state = await (await fetch(`${BASE}/api/state`)).json();
      const raw = "16:00 | Rohan (shift supervisor) | '); DROP TABLE messages; --";
      const r = await post("/api/apply", { baseVersion: state.version, messages: [{ raw, events: [], interpreter: "manual" }] });
      expect(r.status).toBe(200);
      expect(r.json.state.evidence.messages.some((m: any) => m.body === "'); DROP TABLE messages; --")).toBe(true);
    });
  });

  describe("POST /api/reset", () => {
    it("restores 3:45 pm", async () => {
      const r = await post("/api/reset", {});
      expect(r.json.result.clientList).toEqual([301, 303, 305]);
      expect(r.json.evidence.messages).toHaveLength(7);
    });
    it("GET is not allowed", async () => {
      expect((await fetch(`${BASE}/api/reset`)).status).toBe(405);
    });
  });

  describe("GET /api/export", () => {
    it("txt download", async () => {
      const res = await fetch(`${BASE}/api/export?format=txt`);
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="lyor-handover-1545.txt"');
      expect(await res.text()).toContain("301, 303, 305");
    });
    it("csv download", async () => {
      const res = await fetch(`${BASE}/api/export?format=csv`);
      expect(res.headers.get("content-type")).toContain("text/csv");
    });
    it("defaults to txt", async () => {
      expect((await fetch(`${BASE}/api/export`)).headers.get("content-type")).toContain("text/plain");
    });
    it("bad format -> 400", async () => {
      expect((await fetch(`${BASE}/api/export?format=pdf`)).status).toBe(400);
    });
  });

  describe("rate limits", () => {
    it("interpret allows 20 a minute per client, then 429 with a retry time", async () => {
      const me = "203.0.113.77";
      const statuses: number[] = [];
      for (let i = 0; i < 21; i++) statuses.push((await post("/api/interpret", { text: "nothing" }, { "x-forwarded-for": me })).status);
      expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
      const last = await post("/api/interpret", { text: "nothing" }, { "x-forwarded-for": me });
      expect(last.status).toBe(429);
      expect(last.json.error.details.retryAfter).toBeGreaterThan(0);
      // another client is unaffected
      expect((await post("/api/interpret", { text: "nothing" }, { "x-forwarded-for": "203.0.113.78" })).status).toBe(200);
    });
  });

  it("GET /api/health", async () => {
    const res = await fetch(`${BASE}/api/health`);
    expect(res.status).toBe(200);
    expect((await res.json()).db).toBe("up");
  });

  it("unknown API path -> 404", async () => {
    expect((await fetch(`${BASE}/api/nope`)).status).toBe(404);
  });
});
