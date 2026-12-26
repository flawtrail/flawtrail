import { describe, expect, it } from "vitest";
import { SoftPasskey, type Tamper } from "../e2e/soft-authenticator";
import { authenticationResponse, passkeySite, registrationResponse, verifyNewPasskey, verifyPasskeySignIn } from "../server/utils/passkeys";

describe("the site passkeys belong to", () => {
  const request = (url: string) => new URL(url);

  it("comes from the configured origin, whatever the request says", () => {
    expect(passkeySite("https://flawtrail.example.com/", request("https://evil.example"))).toEqual({ rpId: "flawtrail.example.com", origin: "https://flawtrail.example.com" });
    expect(passkeySite("https://flawtrail.example.com:8443", null)).toEqual({ rpId: "flawtrail.example.com", origin: "https://flawtrail.example.com:8443" });
  });

  it("falls back to the request only on localhost, and never without one (production)", () => {
    expect(passkeySite("", request("http://localhost:3102/login"))).toEqual({ rpId: "localhost", origin: "http://localhost:3102" });
    expect(passkeySite("", request("https://evil.example"))).toBeNull();
    expect(passkeySite("", request("http://localhost.evil.example"))).toBeNull();
    expect(passkeySite("", null)).toBeNull();
  });

  it.each(["not a url", "http://flawtrail.example.com", "https://10.0.0.5", "https://[::1]", "ftp://localhost"])("refuses %s", (origin) => {
    expect(passkeySite(origin, null)).toBeNull();
  });
});

const site = { rpId: "flawtrail.example.com", origin: "https://flawtrail.example.com" };
const challenge = "Y2hhbGxlbmdl";
const other = "b3RoZXI";

describe("adding a passkey", () => {
  const add = (t: Tamper = {}, expected = challenge) => verifyNewPasskey(site, expected, registrationResponse.parse(new SoftPasskey(site, "ada").register(challenge, t)));

  it("accepts a correct answer", async () => {
    expect(await add()).toMatchObject({ counter: 0, transports: ["internal"], synced: false });
  });

  it("refuses another challenge, origin or site, and a missing user check", async () => {
    expect(await add({}, other)).toBeNull();
    expect(await add({ origin: "https://evil.example" })).toBeNull();
    expect(await add({ rpId: "evil.example" })).toBeNull();
    expect(await add({ userVerified: false })).toBeNull();
  });
});

describe("signing in with a passkey", () => {
  async function signIn(t: Tamper = {}, o: { stored?: number; expected?: string } = {}) {
    const passkey = new SoftPasskey(site, "ada");
    const added = (await verifyNewPasskey(site, challenge, registrationResponse.parse(passkey.register(challenge))))!;
    const stored = { ...added, publicKey: Buffer.from(added.publicKey), userId: "ada", counter: BigInt(o.stored ?? 0) };
    return verifyPasskeySignIn(site, o.expected ?? challenge, authenticationResponse.parse(passkey.signIn(challenge, t)), stored);
  }

  it("accepts a correct answer and reports the new counter", async () => {
    expect(await signIn({ counter: 6 }, { stored: 5 })).toBe(6);
  });

  it("accepts passkeys that never count, and refuses a counter that didn't grow", async () => {
    expect(await signIn({ counter: 0 })).toBe(0);
    expect(await signIn({ counter: 5 }, { stored: 5 })).toBeNull();
    expect(await signIn({ counter: 4 }, { stored: 5 })).toBeNull();
    expect(await signIn({ counter: 0 }, { stored: 5 })).toBeNull();
  });

  it("refuses another challenge, origin, site or person, and a missing user check", async () => {
    expect(await signIn({}, { expected: other })).toBeNull();
    expect(await signIn({ origin: "https://evil.example" })).toBeNull();
    expect(await signIn({ rpId: "evil.example" })).toBeNull();
    expect(await signIn({ userId: "eve" })).toBeNull();
    expect(await signIn({ userVerified: false })).toBeNull();
  });
});
