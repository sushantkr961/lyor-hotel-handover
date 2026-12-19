"use client";

import { useId } from "react";
import { Button, Field, Section, Textarea } from "@/components/ui";

const PLACEHOLDER = "16:05 | Dev (QA) | G19 is in 307. 306 is clear.\n16:12 | Meera (site stores) | Lamp for 304 received, full kit signed for.";

/** Where the manager pastes new site-chat messages. */
export function PastePanel({ text, onTextChange, onRead, reading, disabled }: { text: string; onTextChange: (t: string) => void; onRead: () => void; reading: boolean; disabled?: boolean }) {
  const id = useId();
  return (
    <Section title="New site messages">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRead();
        }}
        className="space-y-3"
      >
        <Field id={id} label="Paste one or more lines from the site chat" hint="Format: HH:MM | Name (Role) | message. The chat header line is optional.">
          <Textarea
            id={id}
            data-testid="paste-box"
            rows={6}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onRead();
            }}
            placeholder={PLACEHOLDER}
            maxLength={10_000}
            disabled={disabled}
            spellCheck={false}
          />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" loading={reading} disabled={!text.trim() || disabled}>
            Read messages
          </Button>
          <span className="text-xs text-ink-soft">Nothing changes until you review and apply.</span>
        </div>
      </form>
    </Section>
  );
}
