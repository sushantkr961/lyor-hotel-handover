import "server-only";
import { AppError } from "./errors";

/**
 * Sliding-window rate limit per client and route. In-memory, so it limits per server instance;
 * enough to stop one browser hammering the AI on a demo. With many instances, swap the Map for
 * Redis/Upstash behind the same function.
 */
const hits = new Map<string, number[]>();
const MAX_KEYS = 10_000;

export const LIMITS = {
  interpret: { max: 20, windowMs: 60_000 },
  apply: { max: 60, windowMs: 60_000 },
  reset: { max: 10, windowMs: 60_000 },
} as const;

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

export function rateLimit(req: Request, bucket: keyof typeof LIMITS, now = Date.now()): void {
  if (process.env.DISABLE_RATE_LIMIT === "1") return;
  const { max, windowMs } = LIMITS[bucket];
  const key = `${bucket}:${clientKey(req)}`;
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    const retryAfter = Math.ceil((windowMs - (now - recent[0])) / 1000);
    throw new AppError(429, "rate_limited", `Too many requests. Try again in ${retryAfter} seconds.`, { retryAfter });
  }
  recent.push(now);
  if (hits.size > MAX_KEYS) hits.clear();
  hits.set(key, recent);
}

export function resetRateLimits(): void {
  hits.clear();
}
