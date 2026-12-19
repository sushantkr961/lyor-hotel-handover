import { connection } from "next/server";
import { Suspense } from "react";
import { HandoverDesk } from "@/components/handover/handover-desk";
import { getState } from "@/lib/server/handover-service";

/** Records are read fresh on every request (inside Suspense, as Cache Components requires). */
async function Desk() {
  await connection();
  const state = await getState();
  return <HandoverDesk initial={state} />;
}

function Loading() {
  return (
    <div className="mx-auto max-w-[84rem] px-4 pt-8 sm:px-6 lg:px-10" aria-busy="true">
      <p className="font-display text-sm font-extrabold tracking-tight text-hold">lyor</p>
      <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Opening day handover</h1>
      <p className="mt-2 text-sm text-ink-soft">Loading the room records…</p>
    </div>
  );
}

export default function Page() {
  return (
    <main>
      <Suspense fallback={<Loading />}>
        <Desk />
      </Suspense>
    </main>
  );
}
