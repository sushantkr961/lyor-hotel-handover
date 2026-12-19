import { errorResponse, readJson } from "@/lib/server/errors";
import { apply } from "@/lib/server/handover-service";
import { rateLimit } from "@/lib/server/rate-limit";

/** POST /api/apply { baseVersion, date?, messages: [{ raw, events, aiEvents, interpreter }] } — store reviewed messages. Idempotent. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "apply");
    return Response.json(await apply(await readJson(req)));
  } catch (err) {
    return errorResponse(err);
  }
}
