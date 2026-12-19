/** Browser-side calls to the API, with one error shape for the UI. */
import type { ApplyDTO, ApplyRequest, InterpretDTO, StateDTO } from "@/lib/server/types-public";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw new ApiError(0, "offline", "Couldn't reach the server. Check your connection and try again.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? "error", body?.error?.message ?? `The server answered ${res.status}.`, body?.error?.details);
  }
  return res.json() as Promise<T>;
}

export const api = {
  interpret: (text: string) => call<InterpretDTO>("/api/interpret", { method: "POST", body: JSON.stringify({ text }) }),
  apply: (body: ApplyRequest) => call<ApplyDTO>("/api/apply", { method: "POST", body: JSON.stringify(body) }),
  reset: () => call<StateDTO>("/api/reset", { method: "POST" }),
  /** Returns null when nothing changed since `version` (HTTP 304). */
  stateIfChanged: async (version: number): Promise<StateDTO | null> => {
    const res = await fetch("/api/state", { headers: { "If-None-Match": `W/"v${version}"` }, cache: "no-store" });
    if (res.status === 304) return null;
    if (!res.ok) throw new ApiError(res.status, "error", "Couldn't refresh the records.");
    return res.json();
  },
};
