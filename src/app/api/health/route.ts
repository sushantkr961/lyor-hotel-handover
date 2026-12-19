import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/lib/db/client";

/** GET /api/health — for uptime checks and load balancers. */
export async function GET() {
  await connection();
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ ok: true, db: "up", ai: Boolean(process.env.ANTHROPIC_API_KEY) });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}
