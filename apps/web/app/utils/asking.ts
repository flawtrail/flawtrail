import type { AskAnswer, AskQuestion } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// Tests that people ask for: what the server says about them, and the
// sentences that more than one page needs.

export type AskFormData = InternalApi["/api/test-requests/form"]["get"];
export type AskValues = AskFormData["values"];
export type AskItem = InternalApi["/api/test-requests"]["get"]["items"][number];
export type AskDetail = InternalApi["/api/test-requests/:id"]["get"];

const LONG = { day: "numeric", month: "long", year: "numeric" } as const;
/** "5 March", with the year when it isn't this one's. */
export const askDay = (day: string) => formatDate(day, day.slice(0, 4) === dayKey(clock().now).slice(0, 4) ? { day: "numeric", month: "long" } : LONG);

/** "8 to 19 February 2027" */
export function daysOf(start: string | null, end: string | null): string {
  if (!start || !end) return start ? `from ${formatDate(start, LONG)}` : end ? `until ${formatDate(end, LONG)}` : "";
  if (start === end) return formatDate(start, LONG);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${formatDate(start, { day: "numeric" })} to ${formatDate(end, LONG)}`;
  return `${formatDate(start, start.slice(0, 4) === end.slice(0, 4) ? { day: "numeric", month: "long" } : LONG)} to ${formatDate(end, LONG)}`;
}

/** When they wish for it: "From 1 February, needed by 5 March 2027". */
export function wishedFor(r: { readyFrom: string | null; neededBy: string | null }): string {
  const until = r.neededBy && formatDate(r.neededBy, LONG);
  if (!r.readyFrom) return until ? `Needed by ${until}` : "";
  const from = formatDate(r.readyFrom, until && r.readyFrom.slice(0, 4) === r.neededBy!.slice(0, 4) ? { day: "numeric", month: "long" } : LONG);
  return until ? `From ${from}, needed by ${until}` : `From ${from}`;
}

/** That a system should be tested again: "It should have been tested again by 14 January 2027." */
export function againText(name: string, by: string, state: "soon" | "late"): string {
  const day = formatDate(by, LONG);
  return state === "late" ? `${name} should have been tested again by ${day}.` : `${name} should be tested again by ${day}.`;
}

/** What says most about a request in a list: a question first, then the days, then that it was tested before. */
export function askLine(r: AskItem, side: "team" | "asker"): string {
  if (r.question) return side === "team" ? `You asked: ${r.question}` : `They ask: ${r.question}`;
  if (r.planned?.start) return `Tested ${daysOf(r.planned.start, r.planned.end)}`;
  if (r.testedAt) {
    const months = Math.round((Date.parse(r.sentAt ?? r.updatedAt) - Date.parse(r.testedAt)) / (30.44 * 86_400_000));
    return months > 0 ? `Test again after ${plural(months, "month")}` : "Test again";
  }
  return r.neededBy ? `Needed by ${askDay(r.neededBy)}` : "";
}

/** An answer for each question as it is asked now. One to other words stays behind. */
export const withAnswers = (questions: AskQuestion[], answers: AskAnswer[]): AskAnswer[] =>
  questions.map((q) => ({ id: q.id, question: q.question, answer: answers.find((a) => a.id === q.id && a.question === q.question)?.answer ?? "" }));
