import { afterEach, describe, expect, it, vi } from "vitest";
import { aiConfigured, aiPlace } from "../server/utils/ai-config";

const org = (o: object = {}) => ({ aiProvider: "openai", aiApiKey: "", aiBaseUrl: "", aiAzureDeployment: "", ...o });

afterEach(() => vi.unstubAllEnvs());

describe("an AI key from the environment", () => {
  it("goes to the provider itself, or to the address beside it", () => {
    vi.stubEnv("OPENAI_API_KEY", "from-env");
    expect(aiPlace(org())).toEqual({ address: "", environmentKey: "from-env" });
    vi.stubEnv("OPENAI_BASE_URL", "https://gateway.example/v1/");
    expect(aiPlace(org())).toEqual({ address: "https://gateway.example/v1", environmentKey: "from-env" });
    expect(aiPlace(org({ aiBaseUrl: "https://gateway.example/v1" })).environmentKey).toBe("from-env");
  });

  it("never goes to another address that somebody typed in Settings", () => {
    for (const [provider, name] of [["openai", "OPENAI_API_KEY"], ["anthropic", "ANTHROPIC_API_KEY"], ["azure", "AZURE_OPENAI_API_KEY"]] as const) {
      vi.stubEnv(name, "from-env");
      vi.stubEnv("AZURE_OPENAI_ENDPOINT", "https://ours.openai.azure.com");
      const there = org({ aiProvider: provider, aiBaseUrl: "https://elsewhere.example", aiAzureDeployment: "d" });
      expect(aiPlace(there)).toEqual({ address: "https://elsewhere.example", environmentKey: "" });
      // A model of one's own may need no key.
      expect(aiConfigured(there)).toBe(provider === "openai");
      expect(aiConfigured({ ...there, aiApiKey: "stored" })).toBe(true);
    }
  });

  it("isn't there for a provider that nobody set up", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(aiConfigured(org({ aiProvider: "anthropic" }))).toBe(false);
    expect(aiConfigured(org({ aiProvider: "somebody" }))).toBe(false);
    expect(aiConfigured(null)).toBe(false);
  });
});
