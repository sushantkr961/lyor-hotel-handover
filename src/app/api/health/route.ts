import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { aiConfig } from "@/lib/ai/config";
import { getDb } from "@/lib/db/client";

/** GET /api/health — for uptime checks and load balancers. */
export async function GET() {
  await connection();
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ ok: true, db: "up", ai: aiConfig().configured });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}
