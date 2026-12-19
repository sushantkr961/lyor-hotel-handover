import { Section } from "@/components/ui";
import { formatClock } from "@/lib/domain/time";
import type { ChatEvent, ChatMessage } from "@/lib/domain/types";
import { EVENT_LABELS } from "@/lib/domain/validation";

const INTERPRETER: Record<ChatEvent["interpreter"], string> = {
  seed: "Starting record",
  ai: "Read by AI",
  fallback: "Keyword reading",
  manual: "Entered by manager",
};

/** Every site message the board is built on, newest first, with how it was read. */
export function ShiftLog({ messages, events }: { messages: ChatMessage[]; events: ChatEvent[] }) {
  const byMessage = new Map<string, ChatEvent[]>();
  for (const e of events) byMessage.set(e.messageId, [...(byMessage.get(e.messageId) ?? []), e]);
  const sorted = [...messages].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.seq - a.seq);

  return (
    <Section title="Site chat on record" aside={<span className="text-sm text-ink-soft">{messages.length} messages</span>}>
      <ol className="divide-y divide-rule">
        {sorted.map((m) => {
          const evs = byMessage.get(m.id) ?? [];
          const corrected = evs.some((e) => e.corrected);
          return (
            <li key={m.id} className="grid grid-cols-[3rem_1fr] gap-x-3 py-2.5 text-sm">
              <span className="tabular-nums text-ink-soft">{formatClock(m.at)}</span>
              <div>
                <p>
                  <span className="font-semibold">{m.authorName}</span>
                  {m.authorRole && <span className="text-ink-soft"> ({m.authorRole})</span>}: {m.body}
                </p>
                <p className="mt-0.5 text-xs text-ink-soft">
                  {evs.length ? evs.map((e) => EVENT_LABELS[e.type]).join(", ") : "Nothing recorded"}
                  {" — "}
                  {evs[0] ? INTERPRETER[evs[0].interpreter] : INTERPRETER.manual}
                  {corrected && <span className="font-medium text-brass-deep">, corrected by manager</span>}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
