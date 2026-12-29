import { describe, expect, it } from "vitest";
import { inOneLine, paragraphs, writer } from "../app/utils/discussion";
import type { FindingThread } from "../app/utils/finding-types";

const person = (name: string, kind = "human") => ({ id: name, name, kind });
const thread = (id: string, visibility: "internal" | "shared", said: [time: string, name: string][]): FindingThread => ({
  id, findingId: "f1", field: "", quote: "", visibility, resolved: false, resolvedAt: null, canResolve: true, outside: false, createdAt: "", createdBy: person(said[0]![1]),
  comments: said.map(([time, name], i) => ({ id: `${id}${i + 1}`, body: "Text", author: person(name), from: "", answersId: null, answersInternal: false, createdAt: `2026-12-23T${time}:00.000Z`, editedAt: null, sharedAt: null, mine: false })),
});
const line = (...threads: FindingThread[]) => inOneLine(threads).map((s) => [s.comment.id, s.apart ? s.answers!.id : "", s.first ? "first" : "", s.last ? "last" : ""].join(" ").trimEnd());

describe("one line through all conversations", () => {
  it("is in the order things were said, whoever may read them", () => {
    const seen = inOneLine([thread("a", "internal", [["09:00", "Aisha"], ["11:00", "Jonas"]]), thread("b", "shared", [["10:00", "Henrik"]])]);
    expect(seen.map((s) => `${s.comment.id} ${s.thread.visibility}`)).toEqual(["a1 internal", "b1 shared", "a2 internal"]);
  });
  it("says what an answer belongs to only when something came in between", () => {
    expect(line(thread("a", "internal", [["09:00", "Aisha"], ["09:05", "Jonas"], ["11:00", "Aisha"]]), thread("b", "shared", [["10:00", "Henrik"]]))).toEqual(["a1  first", "a2", "b1  first last", "a3 a2  last"]);
  });
  it("keeps the order of what was said at once", () => {
    expect(line(thread("a", "internal", [["09:00", "Aisha"], ["09:00", "Jonas"]]))).toEqual(["a1  first", "a2   last"]);
  });
  it("follows an answer out of the conversation it was in, also when what it answers isn't shown", () => {
    const [a, b] = [thread("a", "internal", [["09:00", "Aisha"], ["11:00", "Jonas"]]), thread("b", "shared", [["10:00", "Ingrid"]])];
    b!.comments[0]!.answersId = "a1";
    a!.comments[1]!.answersId = "b1";
    expect(inOneLine([a!, b!]).map((s) => [s.comment.id, s.answers?.id, s.apart])).toEqual([["a1", undefined, false], ["b1", "a1", false], ["a2", "b1", false]]);
    expect(inOneLine([b!], [a!, b!]).map((s) => [s.answers?.id, s.apart])).toEqual([["a1", true]]);
    expect(inOneLine([b!]).map((s) => [s.answers, s.apart])).toEqual([[null, false]]);
  });
  it("is empty without anything said", () => {
    expect(inOneLine([])).toEqual([]);
  });
});

describe("who wrote it", () => {
  const plugin = person("Bug bounty", "plugin");
  it("is the person, or whoever a plugin says it was and where", () => {
    expect(writer({ from: "", author: person("Aisha Rahman") })).toEqual({ name: "Aisha Rahman", place: "" });
    expect(writer({ from: "mira-triage, on HackerOne", author: plugin })).toEqual({ name: "mira-triage", place: "on HackerOne, through Bug bounty" });
  });
  it("keeps a name with a comma whole", () => {
    expect(writer({ from: "Berg, Mira", author: plugin })).toEqual({ name: "Berg, Mira", place: "through Bug bounty" });
    expect(writer({ from: "Berg, Mira, on HackerOne", author: plugin })).toEqual({ name: "Berg, Mira", place: "on HackerOne, through Bug bounty" });
  });
});

it("makes one gap of several empty lines, and leaves the rest alone", () => {
  expect(paragraphs("Hi,\n\n\n  \nThanks.\nBest\n\n    indented\r\n\r\nEnd\n")).toEqual(["Hi,", "Thanks.\nBest", "    indented", "End"]);
  expect(paragraphs("One line")).toEqual(["One line"]);
});
