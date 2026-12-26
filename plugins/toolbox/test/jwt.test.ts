import { describe, expect, it } from "vitest";
import { fromBase64, fromText, toBase64Url } from "../src/bytes.ts";
import { hasSecret, checkSecret, readJwt, times, warnings } from "../src/jwt.ts";

// The example on jwt.io.
const EXAMPLE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
// RFC 7515, appendix A.1
const RFC = "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const RFC_KEY = "AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow";
// hashcat's example for mode 16500. The password is "hashcat".
const HASHCAT = "eyJhbGciOiJIUzI1NiJ9.eyIzNDM2MzQyMCI6NTc2ODc1NDd9.f1nXZ3V_Hrr6ee-AFCTLaHRnrkiKmio2t3JqwL32guY";

const NOW = Date.UTC(2026, 11, 22, 12) / 1000;
const encode = (v: unknown) => toBase64Url(fromText(typeof v === "string" ? v : JSON.stringify(v)));
const token = (header: unknown, payload: unknown, signature = "c2ln") => `${encode(header)}.${encode(payload)}.${signature}`;
const said = (header: object, payload: object = { aud: "a", exp: NOW, iat: NOW - 60 }, signature?: string) => warnings(readJwt(token(header, payload, signature))).map((w) => `${w.level}: ${w.text}`);

describe("reading", () => {
  it("shows the header and the payload", () => {
    const jwt = readJwt(EXAMPLE);
    expect(jwt.header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(jwt.payloadText).toBe('{\n  "sub": "1234567890",\n  "name": "John Doe",\n  "iat": 1516239022\n}');
  });
  it("takes it the way people copy it", () => {
    for (const text of [`Authorization: Bearer ${EXAMPLE}`, `bearer ${EXAMPLE}\n`, EXAMPLE.replace(/\./g, ".\r\n  ")]) expect(readJwt(text)).toEqual(readJwt(EXAMPLE));
  });
  it("reads only the header of an encrypted one", () => {
    const jwt = readJwt(`${encode({ alg: "RSA-OAEP", enc: "A256GCM", kid: "1" })}.a.b.c.d`);
    expect(jwt).toMatchObject({ encrypted: true, payloadText: "" });
    expect(warnings(jwt).map((w) => w.level)).toEqual(["Note", "Check"]);
  });
  it("shows a payload that isn't JSON as it is", () => {
    expect(readJwt(token({ alg: "HS256" }, "just text")).payloadText).toBe("just text");
  });
  it.each([
    ["hello", "This isn't a JWT."],
    ["a.b", "This isn't a JWT."],
    ["..", "The header can't be read. It isn't JSON."],
    ["!!.b.c", "The header can't be read. Character 1, “!”, isn't Base64url."],
    ["gICA.e30.c2ln", "The header can't be read. It isn't text."],
    [`${encode("nope")}.e30.c2ln`, "The header can't be read. It isn't JSON."],
    [`${encode({})}.gICA.c2ln`, "The payload can't be read. It isn't text."],
    [`${encode({})}.e30.a+b`, "The signature can't be read. Character 2, “+”, isn't Base64url. It looks like Base64."],
    [`${"a".repeat(100_000)}.b.c`, "This is too long for a JWT."],
  ])("says what is wrong with %.20s", (text, error) => {
    expect(() => readJwt(text)).toThrow(error);
  });
  it("survives headers and payloads that aren't objects", () => {
    for (const odd of ["null", "[]", "7", '"x"', "true"]) {
      const jwt = readJwt(token(odd, odd));
      expect(warnings(jwt)[0]!.text).toContain("no alg");
      expect(times(jwt, NOW)).toEqual([]);
      expect(hasSecret(jwt)).toBe(false);
    }
  });
});

describe("times", () => {
  const of = (payload: object) => times(readJwt(token({ alg: "HS256" }, payload)), NOW);
  it("are readable, and say whether it has expired", () => {
    expect(of({ iat: 1516239022, nbf: NOW - 90, exp: NOW - 3600 })).toEqual([
      { label: "Issued (iat)", value: expect.stringMatching(/^2018-01-18 01:30:22 UTC, 3260 days ago$/) },
      { label: "Valid from (nbf)", value: "2026-12-22 11:58:30 UTC, 1 minute ago" },
      { label: "Expires (exp)", value: "2026-12-22 11:00:00 UTC, 1 hour ago. It has expired.", tone: "error" },
    ]);
    expect(of({ exp: NOW + 86_400 * 2 })[0]).toEqual({ label: "Expires (exp)", value: "2026-12-24 12:00:00 UTC, in 2 days. It is still valid.", tone: "success" });
  });
  it("notice milliseconds and nonsense", () => {
    expect(of({ exp: NOW * 1000 })[0]!.value).toContain("looks like milliseconds");
    for (const exp of ["tomorrow", null, 1e300, -1e300, {}]) expect(of({ exp })[0]!.value).toContain("isn't a time");
  });
});

describe("what a tester looks at", () => {
  it("nothing much in a careful token", () => {
    expect(said({ alg: "HS256" })).toEqual([expect.stringMatching(/^Check: HS256 signs with one shared secret.*16500/)]);
  });
  it.each(["none", "None", "NONE"])("alg %s", (alg) => {
    expect(said({ alg }, undefined, "")[0]).toMatch(/^Problem: The token isn't signed/);
  });
  it("no alg, and no signature", () => {
    expect(said({})[0]).toMatch(/^Problem: .*no alg/);
    expect(said({ alg: "RS256" }, undefined, "")[0]).toMatch(/^Problem: The signature is missing/);
  });
  it.each(["RS256", "PS512", "ES384", "EdDSA"])("%s: algorithm confusion", (alg) => {
    expect(said({ alg })).toEqual([expect.stringContaining("algorithm confusion")]);
  });
  it("keys named in the header", () => {
    const all = said({ alg: "RS256", kid: "../../dev/null", jku: "https://example.com/k", jwk: {} }).join("\n");
    for (const s of ["(kid)", "(jku)", "(jwk)"]) expect(all).toContain(s);
    expect(said({ alg: "RS256", x5u: "https://example.com/k", x5c: [] }).join("\n")).toMatch(/\(x5u\)[^]*\(x5c\)/);
  });
  it("how long it lasts, and for whom it is", () => {
    const all = said({ alg: "HS256" }, {}).join("\n");
    expect(all).toContain("never expires (no exp)");
    expect(all).toContain("(no aud)");
    expect(said({ alg: "HS256" }, { aud: "a", iat: NOW, exp: NOW + 30 * 86_400 })[1]).toContain("valid for 30 days");
    expect(said({ alg: "HS256" }, { aud: "a", iat: NOW, exp: NOW + 86_400 })).toHaveLength(1);
  });
});

describe("checking a secret", () => {
  it("knows the right one from a wrong one", async () => {
    for (const [jwt, secret] of [[EXAMPLE, fromText("your-256-bit-secret")], [RFC, fromBase64(RFC_KEY, true)], [HASHCAT, fromText("hashcat")]] as const) {
      expect(await checkSecret(readJwt(jwt), secret)).toBe(true);
      expect(await checkSecret(readJwt(jwt), fromText("wrong"))).toBe(false);
    }
  });
  it("notices a changed token", async () => {
    const [header, , signature] = HASHCAT.split(".");
    expect(await checkSecret(readJwt(`${header}.${encode({ admin: true })}.${signature}`), fromText("hashcat"))).toBe(false);
  });
  it("works for 384 and 512 bits and an empty secret", async () => {
    for (const bits of [384, 512]) {
      const signed = `${encode({ alg: `HS${bits}` })}.${encode({ aud: "a" })}`;
      const key = await crypto.subtle.importKey("raw", new Uint8Array(1), { name: "HMAC", hash: `SHA-${bits}` }, false, ["sign"]);
      const signature = toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, fromText(signed))));
      expect(await checkSecret(readJwt(`${signed}.${signature}`), fromText(""))).toBe(true);
    }
  });
  it("is only offered for signatures with a secret", () => {
    expect(hasSecret(readJwt(EXAMPLE))).toBe(true);
    for (const jwt of [token({ alg: "RS256" }, {}), token({ alg: "HS256" }, {}, ""), token({ alg: "none" }, {}), token({ alg: "constructor" }, {}), token({ alg: ["HS256", 1] }, {})]) expect(hasSecret(readJwt(jwt))).toBe(false);
  });
});
