import { describe, expect, it } from "vitest";
import {
  ASK_STATES, STANDARD_ASK_QUESTIONS, askQuestionText, askQuestionsFor, askQuestionsSchema, askStateMeta, askTitle, askedKindText, earlierAnswer, isOpenAsk, kindOfType, monthsAfter, monthsBetween, nextTest,
  readAskQuestions, takeAnswers, type AskQuestion,
} from "../src";

const q = (over: Partial<AskQuestion> = {}): AskQuestion => ({ id: "data", question: "Does it contain personal data?", type: "choice", options: ["No", "Yes"], required: true, for: "everyone", ...over });
const cost = q({ id: "cost", question: "Cost centre", type: "short", options: [], required: false });
const said = (of: AskQuestion, answer: string) => ({ id: of.id, question: of.question, answer });

describe("what somebody asks for, in words", () => {
  it("says the kind and the place in one sentence, and only what is known", () => {
    expect(askedKindText("web_app", "test")).toBe("Web app, in the test environment");
    expect(askedKindText("unsure", "both")).toBe("Not sure which type, in the test environment and in production");
    expect(askedKindText("api", "")).toBe("API");
    expect(askedKindText("", "production")).toBe("In production");
    expect(askedKindText("toString", "constructor")).toBe("");
  });
  it("finds the kind of an earlier engagement, or leaves it open", () => {
    expect(["web_app", "internal_network", "external_network", "red_team", "nonsense"].map(kindOfType)).toEqual(["web_app", "network", "network", "", ""]);
  });
  it("makes one title of several systems", () => {
    expect([["Portal"], ["Portal", "Payments"], ["Portal", "Payments", "Grid"], []].map(askTitle)).toEqual(["Portal", "Portal and Payments", "Portal and 2 more", ""]);
  });
  it("says where it stands to each side", () => {
    expect(ASK_STATES.map((s) => askStateMeta(s, "asker").key)).toEqual(["draft", "withTeam", "waitsForYou", "planned", "declined", "withdrawn"]);
    expect(["asked", "changed", "answered"].map((news) => askStateMeta("waiting", "team", news).key)).toEqual(["new", "changed", "answered"]);
    expect(askStateMeta("question", "team").key).toBe("waitsForThem");
    expect(ASK_STATES.filter(isOpenAsk)).toEqual(["waiting", "question"]);
  });
});

describe("the organisation's own questions", () => {
  it("start with the one about personal data, which is a valid one", () => {
    expect(askQuestionsSchema.parse(STANDARD_ASK_QUESTIONS)).toEqual(STANDARD_ASK_QUESTIONS);
  });
  it("need answers to choose from, each of them once", () => {
    for (const bad of [[q({ options: ["Yes"] })], [q({ options: ["Yes", "Yes"] })], [q({ question: " " })], [q(), q()], [q({ id: "No spaces" })], Array.from({ length: 16 }, (_, i) => q({ id: `q${i}` }))]) expect(askQuestionsSchema.safeParse(bad).success).toBe(false);
    expect(askQuestionsSchema.safeParse([q(), cost]).success).toBe(true);
  });
  it("leaves out what isn't a question when it reads what was kept", () => {
    expect(readAskQuestions([q(), { id: "x" }, null, "text"])).toEqual([q()]);
    expect(readAskQuestions({ no: "list" })).toEqual([]);
  });
  it("asks customers and the own people what is for them", () => {
    const all = [q(), q({ id: "rule", for: "customers" }), q({ id: "budget", for: "own" })];
    expect(askQuestionsFor(all, true).map((x) => x.id)).toEqual(["data", "rule"]);
    expect(askQuestionsFor(all, false).map((x) => x.id)).toEqual(["data", "budget"]);
  });
  it("describes a question in the settings", () => {
    expect(askQuestionText(q())).toBe("Multiple choice, 2 options. Required.");
    expect(askQuestionText(q({ type: "long", required: false, for: "customers" }))).toBe("Long text. Only for customers.");
  });
});

describe("answers", () => {
  it("are kept with the words of the question", () => {
    expect(takeAnswers([q(), cost], [said(q(), "Yes"), said(cost, "")])).toEqual({ answers: [said(q(), "Yes")], missing: [], wrong: [], reworded: false });
  });
  it("tells what is missing, what can't be chosen, and that a question has other words now", () => {
    expect(takeAnswers([q(), cost], []).missing).toEqual([q()]);
    expect(takeAnswers([q()], [said(q(), "Maybe")]).wrong).toEqual([q()]);
    expect(takeAnswers([q({ question: "Is it free of personal data?" })], [said(q(), "Yes")]).reworded).toBe(true);
  });
  it("drops what nobody asked", () => {
    expect(takeAnswers([cost], [said(cost, "4410"), { id: "other", question: "Other", answer: "x" }]).answers).toEqual([said(cost, "4410")]);
  });
  it("stay as they were said when the question changes or goes away, until the new one is answered", () => {
    const now = q({ question: "Is it free of personal data?", required: false });
    const before = [said(q(), "Yes"), said(cost, "4410")];
    expect(takeAnswers([now], [], before).answers).toEqual(before);
    expect(takeAnswers([now], [said(now, "No")], before).answers).toEqual([said(now, "No"), said(cost, "4410")]);
    // Taken away again by whoever wrote it.
    expect(takeAnswers([cost], [said(cost, "")], before).answers).toEqual([said(q(), "Yes")]);
  });
  it("are only filled in again under the same words", () => {
    expect(earlierAnswer(q(), [said(q(), "Yes")])).toBe("Yes");
    expect(earlierAnswer(q({ question: "Is it free of personal data?" }), [said(q(), "Yes")])).toBe("");
    expect(earlierAnswer(q({ options: ["No", "Yes, names"] }), [said(q(), "Yes")])).toBe("");
  });
});

describe("the next test of a system", () => {
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  const next = (last: string, months: number, now: string, weeks = 8) => {
    const n = nextTest(day(last), months, weeks, day(now));
    return n && [n.by.toISOString().slice(0, 10), n.state];
  };
  it("is the same day some months later, or the last one of a shorter month", () => {
    expect(monthsAfter(new Date("2026-01-14T15:30:00Z"), 12).toISOString()).toBe("2027-01-14T15:30:00.000Z");
    expect(monthsAfter(day("2026-08-31"), 6).toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(monthsAfter(day("2027-08-31"), 6).toISOString().slice(0, 10)).toBe("2028-02-29");
    expect(monthsAfter(day("2026-11-30"), 3).toISOString().slice(0, 10)).toBe("2027-02-28");
  });
  it("counts from the day of the last test, whatever the time was then", () => {
    expect(nextTest(new Date("2026-01-14T15:30:00Z"), 12, 8)!.by.toISOString()).toBe("2027-01-14T00:00:00.000Z");
  });
  it("comes up when the reminder is due, and is late once the day has passed", () => {
    expect(next("2026-01-14", 12, "2026-11-18")).toEqual(["2027-01-14", "later"]);
    expect(next("2026-01-14", 12, "2026-11-19")).toEqual(["2027-01-14", "soon"]);
    expect(next("2026-01-14", 12, "2027-01-14")).toEqual(["2027-01-14", "soon"]);
    expect(next("2026-01-14", 12, "2027-01-15")).toEqual(["2027-01-14", "late"]);
  });
  it("isn't there without a test before it, or without a rhythm", () => {
    expect(nextTest(null, 12, 8)).toBeNull();
    expect(nextTest(new Date(), 0, 8)).toBeNull();
  });
  it("follows the system's own rhythm before the organisation's, also when that is never", () => {
    expect([monthsBetween(null, 12), monthsBetween(6, 12), monthsBetween(0, 12), monthsBetween(6, null), monthsBetween(null, null)]).toEqual([12, 6, 0, 6, 0]);
  });
});
