import "server-only";
import { z } from "zod";

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return Response.json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status });
  }
  if (err instanceof z.ZodError) {
    return Response.json(
      { error: { code: "invalid_request", message: "Some fields are missing or invalid.", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
      { status: 400 },
    );
  }
  console.error("[api] unexpected error:", err);
  return Response.json({ error: { code: "server_error", message: "Something went wrong on the server. Try again; if it keeps happening, reset the demo." } }, { status: 500 });
}

export async function readJson(req: Request, maxBytes = 200_000): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new AppError(413, "too_large", "That request is too large.");
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError(413, "too_large", "That request is too large.");
  if (!text.trim()) throw new AppError(400, "invalid_json", "The request body is empty.");
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "The request body isn't valid JSON.");
  }
}
