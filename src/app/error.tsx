"use client";

import { Button } from "@/components/ui";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 pt-16">
      <h1 className="font-display text-2xl font-bold">The room records couldn&apos;t be loaded</h1>
      <p className="mt-2 text-sm text-ink-soft">The database may be unreachable. Check that DATABASE_URL is set and the database is running, then try again.</p>
      <Button className="mt-5" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
