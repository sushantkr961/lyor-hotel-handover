import { afterEach, describe, expect, it, vi } from "vitest";
import { aiConfig, DEFAULT_AI_MODEL } from "./config";

afterEach(() => vi.unstubAllEnvs());

describe("aiConfig", () => {
  it("is off without a key and uses the default model", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    vi.stubEnv("AI_MODEL", "");
    expect(aiConfig()).toEqual({ configured: false, model: DEFAULT_AI_MODEL });
  });
  it("is on with a key and respects AI_MODEL", () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
    vi.stubEnv("AI_MODEL", "gemini-other");
    expect(aiConfig()).toEqual({ configured: true, model: "gemini-other" });
  });
});
