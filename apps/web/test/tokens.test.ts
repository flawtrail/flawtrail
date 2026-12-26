import { beforeAll, describe, expect, it, vi } from "vitest";

// Print tokens let the PDF worker open one document's print page.
let tokens: typeof import("../../../packages/db/src/tokens");
beforeAll(async () => {
  process.env.SECRETS_KEY = "test-secret-key-that-is-long-enough-123";
  tokens = await import("../../../packages/db/src/tokens");
});

describe("signed tokens", () => {
  it("round-trips the payload", () => {
    expect(tokens.verifyToken(tokens.signToken("doc_123", 60_000))).toBe("doc_123");
  });

  it("rejects tampered and malformed tokens", () => {
    const t = tokens.signToken("doc_123", 60_000);
    const [p, exp, sig] = t.split(".") as [string, string, string];
    expect(tokens.verifyToken(`${Buffer.from("doc_999").toString("base64url")}.${exp}.${sig}`)).toBeNull();
    expect(tokens.verifyToken(`${p}.${Number(exp) + 1000}.${sig}`)).toBeNull();
    expect(tokens.verifyToken(`${p}.${exp}`)).toBeNull();
    expect(tokens.verifyToken("")).toBeNull();
    expect(tokens.verifyToken(null)).toBeNull();
  });

  it("expires", () => {
    vi.useFakeTimers();
    const t = tokens.signToken("doc_123", 1_000);
    vi.advanceTimersByTime(1_001);
    expect(tokens.verifyToken(t)).toBeNull();
    vi.useRealTimers();
  });
});
