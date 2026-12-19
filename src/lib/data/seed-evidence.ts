/**
 * Builds the 3:45 pm Evidence in memory. Used by tests and as the single recipe the database seed follows.
 */
import { parseSiteChat } from "../chat/parse-lines";
import type { ChatEvent, ChatMessage, Evidence } from "../domain/types";
import { BASELINE_AT, SEED_CHAT, SEED_CHAT_HEADER, SEED_INSPECTIONS, SEED_KITS, SEED_ROOMS } from "./case-files";

export interface SeedMessage {
  message: Omit<ChatMessage, "id" | "seq" | "appliedAt">;
  events: Omit<ChatEvent, "messageId">[];
}

export function seedMessages(): SeedMessage[] {
  const parsed = parseSiteChat([SEED_CHAT_HEADER, ...SEED_CHAT.map((c) => c.raw)].join("\n"));
  if (parsed.errors.length || parsed.lines.length !== SEED_CHAT.length) {
    throw new Error(`Seed chat failed to parse: ${JSON.stringify(parsed.errors)}`);
  }
  return parsed.lines.map((line, i) => ({
    message: {
      at: line.at,
      authorName: line.authorName,
      authorRole: line.authorRole,
      body: line.body,
      raw: line.raw,
      isSeed: true,
    },
    events: SEED_CHAT[i].events.map((e, idx) => ({ ...e, idx, interpreter: "seed" as const, corrected: false })),
  }));
}

export function buildSeedEvidence(): Evidence {
  const msgs = seedMessages();
  const messages: ChatMessage[] = msgs.map((m, i) => ({ ...m.message, id: `seed-${i + 1}`, seq: i + 1, appliedAt: BASELINE_AT }));
  const events: ChatEvent[] = msgs.flatMap((m, i) => m.events.map((e) => ({ ...e, messageId: `seed-${i + 1}` })));
  return {
    rooms: SEED_ROOMS,
    inspections: SEED_INSPECTIONS,
    kits: SEED_KITS,
    messages,
    events,
    baselineAt: BASELINE_AT,
  };
}
