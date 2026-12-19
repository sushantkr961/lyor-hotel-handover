import { connection, type NextRequest } from "next/server";
import { AppError, errorResponse } from "@/lib/server/errors";
import { formatClientList, getState } from "@/lib/server/handover-service";

/** GET /api/export?format=txt|csv — download the client list with reasons for held rooms. */
export async function GET(req: NextRequest) {
  await connection();
  try {
    const format = req.nextUrl.searchParams.get("format") ?? "txt";
    if (format !== "txt" && format !== "csv") throw new AppError(400, "invalid_format", 'Use format=txt or format=csv.');
    const file = formatClientList(await getState(), format);
    return new Response(file.body, {
      headers: { "Content-Type": file.contentType, "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
