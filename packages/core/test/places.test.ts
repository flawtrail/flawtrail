import { describe, expect, it } from "vitest";
import { matchPlaces, type Place } from "../src";
import { stopwatch } from "./worked";

const place = (id: string, targets: string[], names: string[] = []): Place => ({ id, targets, names });
const ids = (affected: string[], places: Place[], words = "") => matchPlaces({ affected, words }, places).map((m) => m.id);

describe("where a report may belong", () => {
  const portal = place("portal", ["https://portal.example.com/login"], ["PORTAL", "Customer portal"]);
  const pay = place("pay", ["https://api.example.com/v2 (OpenAPI attached)"], ["PAY", "Payments API"]);
  const all = place("all", ["*.example.com"]);
  const office = place("office", ["10.20.0.0/22"]);
  const everything = [portal, pay, all, office];

  it("goes by the host, however the address is written", () => {
    for (const a of ["https://portal.example.com/reset?x=1", "portal.example.com:8443", "PORTAL.example.com", "GET https://portal.example.com/api/me", "https://kari@portal.example.com/"]) expect(ids([a], [portal, pay]), a).toEqual(["portal"]);
  });

  it("puts the same host before a wildcard, and a wildcard before a host above", () => {
    expect(ids(["api.example.com"], [all, pay])).toEqual(["pay", "all"]);
    const above = place("above", ["example.com"]);
    expect(ids(["api.example.com"], [above, all, pay])).toEqual(["pay", "all", "above"]);
  });

  it("knows which addresses are in a range", () => {
    expect(ids(["10.20.3.255"], everything)).toEqual(["office"]);
    expect(ids(["10.20.4.0"], everything)).toEqual([]);
    expect(ids(["http://10.20.1.7:8080/admin"], everything)).toEqual(["office"]);
    expect(ids(["999.1.1.1"], [place("x", ["999.1.1.1"])])).toEqual([]);
    expect(ids(["8.8.8.8"], [place("all", ["0.0.0.0/0"])])).toEqual(["all"]);
  });

  it("doesn't take one host for another that ends the same way", () => {
    expect(ids(["https://notexample.com/"], [all, place("above", ["example.com"])])).toEqual([]);
    expect(ids(["https://portal.example.com.attacker.test/"], everything)).toEqual([]);
    expect(ids(["https://example.com"], [all])).toEqual([]);
  });

  it("goes by a name in the words, as a word of its own", () => {
    expect(matchPlaces({ affected: [], words: "I think this is the customer portal" }, everything)).toEqual([{ id: "portal", because: "Customer portal" }]);
    expect(ids([], everything, "Probably PAY")).toEqual(["pay"]);
    expect(ids([], everything, "they pay for it, or Prepay")).toEqual([]);
    expect(ids([], [place("x", [], ["C++ (old)"])], "It is the C++ (old) one")).toEqual(["x"]);
  });

  it("finds an address between the words too, and says what it went by", () => {
    expect(matchPlaces({ affected: [], words: "Seen on api.example.com, while testing" }, everything)[0]).toEqual({ id: "pay", because: "api.example.com" });
  });

  it("has nothing to say when nothing fits", () => {
    expect(ids(["src/login.ts:14", "", "localhost"], everything, "No idea.")).toEqual([]);
  });

  it("takes no time on a long line", () => {
    const worked = stopwatch();
    ids(Array.from({ length: 500 }, (_, i) => `${"a-".repeat(5000)}${i}`), everything, `${"a.".repeat(20_000)} ${"1.".repeat(20_000)}`);
    expect(worked()).toBeLessThan(1500);
  });
});
