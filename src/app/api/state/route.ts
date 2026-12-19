import { connection } from "next/server";
import { errorResponse } from "@/lib/server/errors";
import { getState, getVersionOnly } from "@/lib/server/handover-service";

/**
 * GET /api/state — the current records, decisions and client list.
 * Sends an ETag of the state version; a client that already has it gets 304 without the
 * evidence being reloaded, which keeps polling cheap when many people have the page open.
 */
export async function GET(req: Request) {
  await connection();
  try {
    const etag = `W/"v${await getVersionOnly()}"`;
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ETag: etag } });
    const state = await getState();
    return Response.json(state, { headers: { ETag: `W/"v${state.version}"`, "Cache-Control": "no-cache" } });
  } catch (err) {
    return errorResponse(err);
  }
}
