import "server-only";

/** Free to use within Google's free-tier limits. Override with AI_MODEL. */
export const DEFAULT_AI_MODEL = "gemini-3.5-flash-lite";

/** Whether the AI reader has a key, and which Gemini model it uses. */
export function aiConfig(): { configured: boolean; model: string } {
  return { configured: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY), model: process.env.AI_MODEL || DEFAULT_AI_MODEL };
}
