import "server-only";
import { google } from "@ai-sdk/google";
import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { ParsedLine } from "../chat/parse-lines";
import { EVENT_TYPES, type EventFields } from "../domain/types";
import { eventFieldsSchema } from "../domain/validation";
import { aiConfig } from "./config";
import { fallbackRead, fallbackReadAll, onlyRef } from "./fallback";
import type { InterpretContext, LineReading } from "./types";

/**
 * Loose schema for what the model returns. Kept flat and permissive (no per-type rules) so the
 * model can always produce it; strict per-type validation happens afterwards in code.
 */
const modelEvent = z.object({
  type: z.enum(EVENT_TYPES),
  defectRef: z.string().nullable().describe("Defect reference like B42, or null"),
  rooms: z.array(z.number().int()).describe("Room numbers this event is about"),
  severity: z.enum(["blocking", "cosmetic"]).nullable(),
  ambiguous: z.boolean().describe("True when the defect could be in more than one of the listed rooms"),
  disposition: z.enum(["PASS", "HOLD", "FAIL"]).nullable(),
  kitStatus: z.enum(["COMPLETE", "PARTIAL"]).nullable(),
  summary: z.string().describe("Under 15 words, plain English"),
});

export const modelOutputSchema = z.object({
  lines: z.array(
    z.object({
      lineNo: z.number().int(),
      events: z.array(modelEvent),
      confidence: z.number().min(0).max(1),
      reason: z.string().describe("One short sentence on how you read the message"),
    }),
  ),
});

export const SYSTEM_PROMPT = `You read site-chat messages from a hotel opening and turn each one into structured events.
You only record what a message says. You never decide whether a room can be handed over, and you never judge whether the sender is allowed to do something: that is checked later in code. Record the sender's claim even if they may lack authority.

Event types:
- defect_opened: someone reports a problem in a room. severity "blocking" if it stops guest handover, "cosmetic" if it can go on the punch list. If the message says the room is uncertain ("306 or 307"), list every possible room and set ambiguous true.
- defect_released: someone says a defect is fixed, cleared, sorted, or no longer blocking.
- defect_room_identified: someone says which single room an ambiguous defect is actually in.
- defect_reclassified: someone changes a defect's severity (blocking <-> cosmetic).
- inspection_recorded: a QA inspection result for a room: PASS, HOLD or FAIL.
- kit_confirmed: someone confirms receipt of a room's kit: COMPLETE or PARTIAL. Items in transit ("on the van", "20 minutes away") are NOT a confirmation: use info_only.
- info_only: anything else: forwards of earlier messages, status claims ("all rooms look ready"), questions, logistics, chit-chat.

Rules:
- Always copy the defect reference if the message gives one, such as "P71" in "P71: the door is stuck". If it doesn't but clearly refers to an open defect listed below (same room, same issue), use that reference. Otherwise null.
- Only use room numbers that appear in the message or that belong to the referenced defect. Never invent rooms.
- When a message says which room an ambiguous defect is in, record only defect_room_identified for it. "G19 is in 307, 306 is clear" is not a release: G19 is still open in 307.
- A forwarded or repeated message is info_only.
- One message can hold several events (e.g. a release and a new defect).
- If you are unsure, say so with a low confidence rather than guessing.`;

export function buildPrompt(lines: Pick<ParsedLine, "lineNo" | "time" | "authorName" | "authorRole" | "body">[], ctx: InterpretContext): string {
  const rooms = ctx.rooms.map((r) => `${r.room} (${r.scope})`).join(", ");
  const defects = ctx.openDefects.length
    ? ctx.openDefects.map((d) => `- ${d.ref}: rooms ${d.rooms.join(" or ")}, ${d.severity}${d.ambiguous ? ", room not yet identified" : ""}: ${d.summary}`).join("\n")
    : "- none";
  const msgs = lines.map((l) => `[line ${l.lineNo}] ${l.time} | ${l.authorName}${l.authorRole ? ` (${l.authorRole})` : ""} | ${l.body}`).join("\n");
  return `Rooms on the register: ${rooms}\n\nOpen defects:\n${defects}\n\nMessages:\n${msgs}\n\nReturn one entry per line number.`;
}

function defaultModel(): LanguageModel | null {
  const { configured, model } = aiConfig();
  return configured ? google(model) : null;
}

export interface InterpretOptions {
  model?: LanguageModel | null;
  timeoutMs?: number;
}

/**
 * Read new lines with the AI. Never throws: if the AI is missing, slow or wrong, the affected
 * lines fall back to the keyword reader and say why.
 */
export async function interpretLines(lines: ParsedLine[], ctx: InterpretContext, opts: InterpretOptions = {}): Promise<LineReading[]> {
  if (lines.length === 0) return [];
  const model = opts.model === undefined ? defaultModel() : opts.model;
  if (!model) return fallbackReadAll(lines, ctx, "Keyword reading: no AI key is configured on the server.");

  let output: z.infer<typeof modelOutputSchema>;
  try {
    const result = await generateText({
      model,
      system: SYSTEM_PROMPT,
      prompt: buildPrompt(lines, ctx),
      output: Output.object({ schema: modelOutputSchema }),
      maxRetries: 3, // the free Gemini tier sometimes answers 503 "high demand" for a few seconds
      abortSignal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    output = result.output;
  } catch (err) {
    const why = err instanceof Error && err.name === "TimeoutError" ? "the AI took too long" : "the AI request failed";
    console.error("[interpret] AI error:", err);
    return fallbackReadAll(lines, ctx, `Keyword reading: ${why}.`);
  }

  return lines.map((line) => {
    const entry = output.lines.find((l) => l.lineNo === line.lineNo);
    if (!entry) {
      return { lineNo: line.lineNo, events: fallbackRead(line.body, ctx), interpreter: "fallback", confidence: 0.4, note: "Keyword reading: the AI skipped this line." };
    }
    const valid: EventFields[] = [];
    for (const raw of entry.events) {
      const parsed = eventFieldsSchema.safeParse({ ...raw, defectRef: raw.defectRef ?? (raw.type.startsWith("defect_") ? onlyRef(line.body) : null), rooms: [...new Set(raw.rooms)].sort((a, b) => a - b), summary: raw.summary?.trim() || line.body.slice(0, 120) });
      if (parsed.success) valid.push(parsed.data);
    }
    if (entry.events.length > 0 && valid.length === 0) {
      return { lineNo: line.lineNo, events: fallbackRead(line.body, ctx), interpreter: "fallback", confidence: 0.4, note: "Keyword reading: the AI's answer was incomplete." };
    }
    if (valid.length === 0) {
      valid.push({ type: "info_only", defectRef: null, rooms: [], severity: null, ambiguous: false, disposition: null, kitStatus: null, summary: line.body.slice(0, 120) });
    }
    return { lineNo: line.lineNo, events: valid, interpreter: "ai", confidence: entry.confidence, note: entry.reason };
  });
}
