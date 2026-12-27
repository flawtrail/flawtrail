import { describe, expect, it } from "vitest";
import { stillOpen, syncLanguage, type LookAgain } from "../src/sync.ts";

const sync = (english: object, last: object, theirs: object, marked: LookAgain = {}, language = "nb") => syncLanguage(language, { home: english } as never, { home: last } as never, { home: theirs } as never, marked);

describe("bringing a language in line with English", () => {
  it("adds what is new without a translation, and takes away what is gone", () => {
    const r = sync({ a: "A", b: "B", n_one: "1", n_other: "2" }, { a: "A", old: "Old" }, { a: "Å", old: "Gammel" });
    expect(r.files).toEqual({ home: { a: "Å", b: "", n_one: "", n_other: "" } });
    expect(r.added).toEqual(["home.b", "home.n"]);
    expect(r.removed).toEqual(["home.old"]);
  });
  it("gives a language its own plural forms", () => {
    expect(sync({ n_one: "1", n_other: "2" }, {}, {}, {}, "pl").files.home).toEqual({ n_one: "", n_few: "", n_many: "", n_other: "" });
    expect(sync({ n_one: "1", n_other: "2" }, {}, {}, {}, "ja").files.home).toEqual({ n_other: "" });
  });
  it("keeps the translation of a text that got another name", () => {
    expect(sync({ greeting: "Hello" }, { hello: "Hello" }, { hello: "Hei" }).files.home).toEqual({ greeting: "Hei" });
  });
  it("marks what has to be looked at again, until somebody has", () => {
    const first = sync({ a: "New" }, { a: "Old" }, { a: "Gammel" });
    expect(first.files.home).toEqual({ a: "Gammel" });
    expect(first.lookAgain).toEqual({ "home.a": { was: "Old", translation: "Gammel" } });

    // Still open the next time, although English is in line by then.
    const again = sync({ a: "New" }, { a: "New" }, { a: "Gammel" }, first.lookAgain);
    expect(again.lookAgain).toEqual(first.lookAgain);
    expect(stillOpen({ home: { a: "Gammel" } }, { home: { a: "New" } }, first.lookAgain)).toEqual(["home.a"]);

    const done = sync({ a: "New" }, { a: "New" }, { a: "Ny" }, first.lookAgain);
    expect(done.lookAgain).toEqual({});
    expect(stillOpen({ home: { a: "Ny" } }, { home: { a: "New" } }, first.lookAgain)).toEqual([]);
  });
  it("forgets the mark when English goes back to what it was", () => {
    expect(sync({ a: "Old" }, { a: "New" }, { a: "Gammel" }, { "home.a": { was: "Old", translation: "Gammel" } }).lookAgain).toEqual({});
  });
  it("doesn't mark what was never translated", () => {
    expect(sync({ a: "New" }, { a: "Old" }, { a: "" }).lookAgain).toEqual({});
  });
});
