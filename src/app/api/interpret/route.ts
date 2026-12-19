import { errorResponse, readJson } from "@/lib/server/errors";
import { interpret, interpretRequest } from "@/lib/server/handover-service";
import { rateLimit } from "@/lib/server/rate-limit";

/** POST /api/interpret { text } — read pasted site messages and preview their effect. Stores nothing. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "interpret");
    const { text } = interpretRequest.parse(await readJson(req, 50_000));
    return Response.json(await interpret(text));
  } catch (err) {
    return errorResponse(err);
  }
}
