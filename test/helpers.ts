import { parseSiteChat } from "@/lib/chat/parse-lines";
import { buildSeedEvidence } from "@/lib/data/seed-evidence";
import type { PendingMessage } from "@/lib/domain/diff";
import { withPending } from "@/lib/domain/diff";
import type { EventFields, Evidence } from "@/lib/domain/types";

export const ev = (e: Partial<EventFields> & Pick<EventFields, "type">): EventFields => ({
  defectRef: null,
  rooms: [],
  severity: null,
  ambiguous: false,
  disposition: null,
  kitStatus: null,
  summary: "test",
  ...e,
});

let counter = 0;
/** Build a pending message from a chat line and the events it should produce. */
export function msg(raw: string, events: EventFields[]): PendingMessage {
  const parsed = parseSiteChat(raw);
  if (parsed.lines.length !== 1) throw new Error(`Test line didn't parse: ${raw} ${JSON.stringify(parsed.errors)}`);
  const l = parsed.lines[0];
  return { tempId: `t-${++counter}`, at: l.at, authorName: l.authorName, authorRole: l.authorRole, body: l.body, raw: l.raw, events };
}

export function seedWith(...pending: PendingMessage[]): Evidence {
  return withPending(buildSeedEvidence(), pending);
}

export const PRACTICE_1 = "15:47 | Dev (QA) | P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.";
export const PRACTICE_2 = "15:50 | Ajay (installer) | I have adjusted the door in 305. It opens now. Can the front desk issue keys?";
