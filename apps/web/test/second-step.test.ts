import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proveSecondStep, readProof } from "../server/utils/second-step";
import { leftToDo } from "../server/utils/sessions";
import * as totp from "../server/utils/totp";
import { matchingStep, newTotpSecret, totpAddress, totpCode, totpStep } from "../server/utils/totp";
import * as limits from "./limits";
import { standIn } from "../../../packages/db/src/dev/stand-in";

// RFC 6238, appendix B, for SHA-1. Its codes have eight digits; six are the last six of those.
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
const RFC_CODES: [seconds: number, code: string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("codes from an authenticator app", () => {
  it.each(RFC_CODES)("at %i seconds is the RFC's %s", (seconds, code) => {
    expect(totpCode(RFC_SECRET, totpStep(seconds * 1000))).toBe(code.slice(2));
  });

  it("takes a clock one step off, and no more", () => {
    const at = 1_800_000_000_000;
    const now = totpStep(at);
    for (const d of [-1, 0, 1]) expect(matchingStep(RFC_SECRET, totpCode(RFC_SECRET, now + d), at)).toBe(now + d);
    for (const d of [-2, 2]) expect(matchingStep(RFC_SECRET, totpCode(RFC_SECRET, now + d), at)).toBeNull();
  });

  it.each(["", "12345", "1234567", "12345a", "١٢٣٤٥٦", "      "])("refuses %j without comparing", (code) => {
    expect(matchingStep(RFC_SECRET, code)).toBeNull();
  });

  it("makes secrets every app reads", () => {
    const secrets = Array.from({ length: 50 }, newTotpSecret);
    for (const s of secrets) expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(new Set(secrets).size).toBe(50);
    expect(totpAddress("ABC", "Pentest: portal", "ada+1@nordlys.example")).toBe(
      "otpauth://totp/Pentest%20%20portal:ada%2B1%40nordlys.example?secret=ABC&issuer=Pentest%20%20portal&algorithm=SHA1&digits=6&period=30",
    );
  });
});

it("reads a code however it is typed, and nothing that can't be one", () => {
  expect(readProof(" 123 456 ")).toEqual({ kind: "code", value: "123456" });
  expect(readProof("ABCD-efgh 2345-jkmn")).toEqual({ kind: "recovery_code", value: "abcdefgh2345jkmn" });
  for (const typed of ["", "12345", "1234567", "abcd-efgh", "abcd-efgh-2345-jkm!", "a".repeat(100)]) expect(readProof(typed), typed).toBeNull();
});

describe("what is left before someone is signed in", () => {
  const nobody = { passwordOnce: false, totpSince: null };
  const on = { passwordOnce: false, totpSince: new Date() };

  it("nothing, for a finished sign-in", () => {
    expect(leftToDo({ method: "password", waitsFor: "" }, nobody)).toBe("");
    for (const method of ["password+code", "passkey", "sso:microsoft"]) expect(leftToDo({ method, waitsFor: "" }, on), method).toBe("");
  });

  it("a code after the password, also in a session from before the second step", () => {
    expect(leftToDo({ method: "password", waitsFor: "code" }, on)).toBe("code");
    expect(leftToDo({ method: "password", waitsFor: "" }, on)).toBe("code");
    expect(leftToDo({ method: "password", waitsFor: "setup" }, on)).toBe("code");
    // Turned off while the session waited: it doesn't become a sign-in by itself.
    expect(leftToDo({ method: "password", waitsFor: "code" }, nobody)).toBe("code");
  });

  it("with a one-time password: the code, then a new password, then setting one up", () => {
    expect(leftToDo({ method: "password", waitsFor: "code" }, { ...on, passwordOnce: true })).toBe("code");
    expect(leftToDo({ method: "password+code", waitsFor: "" }, { ...on, passwordOnce: true })).toBe("password");
    expect(leftToDo({ method: "password", waitsFor: "setup" }, { ...nobody, passwordOnce: true })).toBe("password");
    expect(leftToDo({ method: "password", waitsFor: "setup" }, nobody)).toBe("setup");
    expect(leftToDo({ method: "passkey", waitsFor: "" }, { ...on, passwordOnce: true })).toBe("");
  });
});

describe("guessing", () => {
  const user = { totpSecret: RFC_SECRET, totpSince: new Date(), totpStep: null as number | null };
  let person = 0;
  let id = "";
  const code = (offset = 0) => ({ kind: "code" as const, value: totpCode(RFC_SECRET, totpStep() + offset) });
  const wrong = () => ({ kind: "code" as const, value: String((Number(code().value) + 500_000) % 1_000_000).padStart(6, "0") });
  const status = (p: Promise<boolean>) => p.catch((e: { statusCode: number }) => e.statusCode);

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    user.totpStep = null;
    id = `person-${++person}`;
    vi.stubGlobal("createError", (o: { statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
    vi.stubGlobal("decryptSecret", (s: string) => s);
    for (const [name, fn] of Object.entries({ ...limits, ...totp })) vi.stubGlobal(name, fn);
    // One step is taken once: what the database itself decides.
    const users = {
      where: () => users,
      select: () => users,
      first: async () => ({ ...user }),
      updateAndCount: async ({ totpStep }: { totpStep: number }) => {
        if (user.totpStep !== null && user.totpStep >= totpStep) return 0;
        user.totpStep = totpStep;
        return 1;
      },
    };
    vi.stubGlobal("db", { User: users, RecoveryCode: standIn({}).RecoveryCode });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a code works once, and an older one not after it", async () => {
    expect(await proveSecondStep(id, code(1))).toBe(true);
    expect(await proveSecondStep(id, code(1))).toBe(false);
    expect(await proveSecondStep(id, code(0))).toBe(false);
  });

  it("stops after ten, whatever comes next, and lets a recovery code be tried", async () => {
    for (let i = 0; i < 10; i++) expect(await proveSecondStep(id, wrong())).toBe(false);
    expect(await status(proveSecondStep(id, code()))).toBe(429);
    expect(await proveSecondStep(id, { kind: "recovery_code", value: "a".repeat(16) })).toBe(false);
    vi.advanceTimersByTime(31 * 60_000);
    expect(await proveSecondStep(id, code())).toBe(true);
  });

  it("has a limit per day that right codes in between don't reset", async () => {
    let tried = 0;
    let last: unknown;
    for (let round = 0; round < 10 && last !== 429; round++) {
      for (let i = 0; i < 9; i++) {
        last = await status(proveSecondStep(id, wrong()));
        if (last === 429) break;
        tried++;
      }
      if (last !== 429) await status(proveSecondStep(id, code()));
      vi.advanceTimersByTime(31 * 60_000);
    }
    expect(last).toBe(429);
    expect(tried).toBeLessThanOrEqual(50);
    vi.advanceTimersByTime(25 * 60 * 60_000);
    expect(await proveSecondStep(id, code())).toBe(true);
  });

  it("says so when the secret can't be read any more, instead of calling the code wrong", async () => {
    vi.stubGlobal("decryptSecret", () => {
      throw new Error("bad key");
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await status(proveSecondStep(id, code()))).toBe(503);
    expect(log).toHaveBeenCalledOnce();
  });
});
