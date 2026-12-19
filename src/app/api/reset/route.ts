import { errorResponse } from "@/lib/server/errors";
import { resetDemo } from "@/lib/server/handover-service";
import { rateLimit } from "@/lib/server/rate-limit";

/** POST /api/reset — restore the 3:45 pm starting records. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "reset");
    return Response.json(await resetDemo());
  } catch (err) {
    return errorResponse(err);
  }
}
