import { describe, expect, it } from "vitest";
import {
  PASSPHRASE_GROUPS,
  PASSPHRASE_LETTERS,
  canBeLockedAway,
  cleanUpFor,
  cleanUpRule,
  cleanUpWords,
  isAway,
  lockedWords,
  monthsAfter,
  passphraseGroup,
  passphraseProblem,
  tidyPassphrase,
  type CleanUpState,
} from "../src/index";

const made = (seed = 7) => Array.from({ length: PASSPHRASE_GROUPS }, (_, at) => passphraseGroup(at, [seed + at, seed * 3 + at, seed * 5, seed * 7 + at].map((n) => n % PASSPHRASE_LETTERS))).join("-");

describe("a passphrase", () => {
  it("is right in every group, and stays so however it is typed", () => {
    for (let seed = 0; seed < 200; seed++) expect(passphraseProblem(made(seed))).toBeNull();
    const p = made();
    expect(p).toMatch(/^([a-z2-9]{5}-){6}[a-z2-9]{5}$/);
    for (const typed of [p.toUpperCase(), p.replaceAll("-", " "), p.replaceAll("-", ""), ` ${p.replaceAll("-", " - ")}\n`]) {
      expect(tidyPassphrase(typed)).toBe(p);
      expect(passphraseProblem(typed)).toBeNull();
    }
  });

  it("tells every wrong letter, every two that changed places, and every two groups that did", () => {
    const p = made();
    const letters = "abcdefghjkmnpqrstuvwxyz23456789";
    for (let i = 0; i < p.length; i++) {
      if (p[i] === "-") continue;
      for (const c of letters) if (c !== p[i]) expect(passphraseProblem(p.slice(0, i) + c + p.slice(i + 1)), `${i} ${c}`).not.toBeNull();
      const next = p[i + 1];
      if (next && next !== "-" && next !== p[i]) expect(passphraseProblem(p.slice(0, i) + next + p[i] + p.slice(i + 2))).not.toBeNull();
    }
    const groups = p.split("-");
    [groups[1], groups[2]] = [groups[2]!, groups[1]!];
    expect(passphraseProblem(groups.join("-"))).toMatch(/^Group 2, /);
  });

  it("says what is missing rather than that it is wrong", () => {
    const p = made();
    expect(passphraseProblem("")).toMatch(/7 groups of 5\. Some characters are missing/);
    expect(passphraseProblem(p.slice(0, 20))).toMatch(/Some characters are missing/);
    expect(passphraseProblem(`${p}-${passphraseGroup(7, [1, 2, 3, 4])}`)).toMatch(/too many characters/);
    // Letters that aren't on the paper because they look like others.
    expect(passphraseProblem(p.replace(/^./, "0"))).toMatch(/^Group 1, /);
  });
});

it("only what is delivered can be locked away", () => {
  expect(["planned", "active", "reporting", "delivered", "closed", "cancelled"].filter(canBeLockedAway)).toEqual(["delivered", "closed"]);
  expect(["", "locking", "locked", "unlocking", "reading"].filter(isAway)).toEqual(["locked", "unlocking"]);
});

it("says how much is in it, without what there is none of", () => {
  expect(lockedWords({ findings: 1, evidence: 1200, files: 0, log: 2, reports: 2 })).toEqual(["1 finding", "1,200 pieces of evidence", "2 activity log entries", "2 delivered reports"]);
  expect(cleanUpWords(["activity", "evidence", "nonsense"])).toBe("Evidence and audit log details");
});

it("counts months as people do", () => {
  const at = (s: string) => monthsAfter(new Date(`${s}T12:00:00Z`), 1).toISOString().slice(0, 10);
  expect([at("2026-01-31"), at("2028-01-31"), at("2026-12-15"), at("2026-02-28")]).toEqual(["2026-02-28", "2028-02-29", "2027-01-15", "2026-03-28"]);
});

describe("what is deleted after a time", () => {
  const org = { cleanUpMonths: 12, cleanUpWhat: ["evidence", "activity"] };
  const e = (o: Partial<CleanUpState> = {}): CleanUpState => ({ status: "closed", lock: "", deliveredAt: new Date("2026-03-12T00:00:00Z"), keepUntil: null, done: [], doneAt: null, ...o });
  const rule = cleanUpRule(org, null);

  it("follows the customer's own time, also when that is never", () => {
    expect(rule).toEqual({ months: 12, what: ["evidence", "activity"] });
    expect(cleanUpRule(org, { cleanUpMonths: null, cleanUpWhat: ["engagement"] })).toEqual(rule);
    expect(cleanUpRule(org, { cleanUpMonths: 0, cleanUpWhat: [] })).toEqual({ months: 0, what: [] });
    expect(cleanUpRule(org, { cleanUpMonths: 3, cleanUpWhat: ["engagement", "comments", "remind", "x"] })).toEqual({ months: 3, what: ["engagement", "remind"] });
  });

  it("counts from the delivery, or from the date somebody keeps it to", () => {
    expect(cleanUpFor(e(), rule)).toEqual({ what: ["evidence", "activity"], from: new Date("2027-03-12T00:00:00Z") });
    expect(cleanUpFor(e({ keepUntil: new Date("2028-01-01T00:00:00Z") }), rule)?.from).toEqual(new Date("2028-01-01T00:00:00Z"));
    expect(cleanUpFor(e({ keepUntil: new Date("2026-05-01T00:00:00Z") }), rule)?.from).toEqual(new Date("2027-03-12T00:00:00Z"));
  });

  it("is nothing for an engagement that isn't delivered, or when it is off or done", () => {
    for (const status of ["planned", "active", "reporting", "cancelled"]) expect(cleanUpFor(e({ status }), rule)).toBeNull();
    expect(cleanUpFor(e({ deliveredAt: null }), rule)).toBeNull();
    expect(cleanUpFor(e(), { months: 0, what: ["evidence"] })).toBeNull();
    expect(cleanUpFor(e({ done: ["evidence", "activity"], doneAt: new Date("2027-04-01T00:00:00Z") }), rule)).toBeNull();
    // Delivered again after that.
    expect(cleanUpFor(e({ done: ["evidence", "activity"], doneAt: new Date("2026-02-01T00:00:00Z") }), rule)?.what).toEqual(["evidence", "activity"]);
  });

  it("is only the whole of one that is locked away", () => {
    expect(cleanUpFor(e({ lock: "locked" }), rule)).toBeNull();
    expect(cleanUpFor(e({ lock: "locked" }), { months: 12, what: ["engagement", "remind"] })?.what).toEqual(["engagement"]);
  });
});
