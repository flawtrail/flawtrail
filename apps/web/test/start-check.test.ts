import { describe, expect, it } from "vitest";
import { secretsProblem, storageProblem } from "../server/utils/start-check";

const a = "a".repeat(32);
const b = "b".repeat(32);

describe("secrets a server starts with", () => {
  it("accepts two long, different ones", () => {
    expect(secretsProblem({ NUXT_APP_SECRET: a, SECRETS_KEY: b })).toBeNull();
  });

  it.each([
    ["missing", { SECRETS_KEY: b }, "NUXT_APP_SECRET"],
    ["empty", { NUXT_APP_SECRET: a, SECRETS_KEY: "  " }, "SECRETS_KEY"],
    ["short", { NUXT_APP_SECRET: a.slice(1), SECRETS_KEY: b }, "NUXT_APP_SECRET"],
    ["an example", { NUXT_APP_SECRET: a, SECRETS_KEY: "change-me-another-long-random-string-for-secrets" }, "SECRETS_KEY"],
    ["both missing", {}, "NUXT_APP_SECRET and SECRETS_KEY"],
    ["the same", { NUXT_APP_SECRET: a, SECRETS_KEY: a }, "are the same"],
  ])("refuses %s, and never repeats a value", (_, env, words) => {
    const problem = secretsProblem(env as Record<string, string>);
    expect(problem).toContain(words);
    for (const v of Object.values(env)) if (v.trim()) expect(problem).not.toContain(v);
  });
});

describe("where a server is to keep files", () => {
  const bucket = { S3_ENDPOINT: "https://s3.example.com", S3_REGION: "eu-1", S3_BUCKET: "files", S3_ACCESS_KEY_ID: "id-1234", S3_SECRET_ACCESS_KEY: "secret-1234" };

  it("is a folder or a whole bucket", () => {
    expect(storageProblem({ UPLOADS_DIR: "/data/uploads" })).toBeNull();
    expect(storageProblem(bucket)).toBeNull();
  });

  it("is never half a bucket, and the message names what is missing without repeating a value", () => {
    for (const name of Object.keys(bucket)) {
      const problem = storageProblem({ ...bucket, [name]: "" });
      expect(problem).toContain(`${name} isn't set`);
      expect(problem).not.toMatch(/1234|example\.com/);
    }
    expect(storageProblem({ S3_BUCKET: "files" })).toContain("S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY aren't set");
  });
});
