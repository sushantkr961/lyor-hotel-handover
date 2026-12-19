"use client";

import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button, Section } from "@/components/ui";
import { formatClock } from "@/lib/domain/time";

export function clientListText(rooms: number[]): string {
  return rooms.join(", ");
}

/** The list the front desk sends to the client, with copy and download. */
export function ClientListPanel({ rooms, asOf }: { rooms: number[]; asOf: string }) {
  async function copy() {
    const text = clientListText(rooms);
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${rooms.length} room${rooms.length === 1 ? "" : "s"}`, { description: text });
    } catch {
      toast.error("Couldn't copy automatically. Select the room numbers and copy them by hand.");
    }
  }

  return (
    <Section title="Rooms to send the client" aside={<span className="text-sm text-ink-soft">as of {formatClock(asOf)} IST</span>}>
      <p data-testid="client-list" className="font-display text-4xl font-bold tracking-tight tabular-nums text-ink select-all">
        {rooms.length ? clientListText(rooms) : <span className="text-2xl font-semibold text-ink-soft">None yet</span>}
      </p>
      <p className="mt-1 text-sm text-ink-soft">
        Each room meets every condition in the client&apos;s email. Front desk can issue keys for these.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={copy} disabled={rooms.length === 0}>
          <Copy aria-hidden /> Copy list
        </Button>
        <Button variant="outline" asChild>
          <a href="/api/export?format=txt" download>
            <Download aria-hidden /> Download with reasons (.txt)
          </a>
        </Button>
        <Button variant="ghost" asChild>
          <a href="/api/export?format=csv" download>
            CSV
          </a>
        </Button>
      </div>
    </Section>
  );
}
