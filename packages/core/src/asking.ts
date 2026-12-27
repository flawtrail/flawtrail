import { z } from "zod";
import type { EngagementType, Tone } from "./security";

// Asking for a test: what somebody fills in, where it stands, what the
// organisation asks of its own accord, and when a system should be tested again.

// ---------------------------------------------------------------------------
// The form

/** What kind of test somebody asks for, in words for people who don't plan tests, and what the team would plan for it. */
export const ASK_KINDS = {
  web_app: { label: "Web app", type: "web_app" },
  api: { label: "API", type: "api" },
  mobile_app: { label: "Mobile app", type: "mobile_app" },
  network: { label: "Network", type: "external_network" },
  unsure: { label: "Not sure", type: "web_app" },
} as const satisfies Record<string, { label: string; type: EngagementType }>;
export type AskKind = keyof typeof ASK_KINDS;
export const ASK_KIND_KEYS = Object.keys(ASK_KINDS) as [AskKind, ...AskKind[]];
export const isAskKind = (v: string): v is AskKind => Object.hasOwn(ASK_KINDS, v);

export const ASK_PLACES = {
  test: { label: "Test environment", inside: "in the test environment" },
  production: { label: "Production", inside: "in production" },
  both: { label: "Both", inside: "in the test environment and in production" },
} as const;
export type AskPlace = keyof typeof ASK_PLACES;
export const ASK_PLACE_KEYS = Object.keys(ASK_PLACES) as [AskPlace, ...AskPlace[]];
export const isAskPlace = (v: string): v is AskPlace => Object.hasOwn(ASK_PLACES, v);

/** "Web app, in the test environment"; "" when neither is known. */
export function askedKindText(kind: string, place: string): string {
  const what = kind === "unsure" ? "Not sure which kind" : isAskKind(kind) ? ASK_KINDS[kind].label : "";
  const where = isAskPlace(place) ? ASK_PLACES[place].inside : "";
  if (what && where) return `${what}, ${where}`;
  return what || (where && where[0]!.toUpperCase() + where.slice(1));
}

/** What an engagement of this type is in the words of the form, or "" for one that nobody asks for there. */
export function kindOfType(type: string): AskKind | "" {
  if (type === "internal_network") return "network";
  return ASK_KIND_KEYS.find((k) => k !== "unsure" && ASK_KINDS[k].type === type) ?? "";
}

export const ASK_LIMITS = {
  /** Systems in one request, with those that aren't in Flawtrail yet. */
  systems: 10,
  name: 120,
  text: 4000,
  line: 300,
  message: 2000,
  /** What is said back and forth about one request. */
  messages: 40,
  questions: 15,
  options: 12,
  /** What one person can have waiting for the security team, and in drafts. */
  waiting: 20,
  drafts: 10,
} as const;

/** What it is a test of, as one title: "Customer portal and Payments API". */
export function askTitle(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]} and ${names.length - 1} more`;
}

// ---------------------------------------------------------------------------
// Where it stands

export const ASK_STATES = ["draft", "waiting", "question", "planned", "declined", "withdrawn"] as const;
export type AskState = (typeof ASK_STATES)[number];
/** With the security team, and so not decided. `question` waits for whoever asked. */
export const OPEN_ASKS: AskState[] = ["waiting", "question"];
export const isOpenAsk = (state: string): boolean => (OPEN_ASKS as string[]).includes(state);

/** What happened last, for the team: it is new, was changed, or came back with an answer. */
export const ASK_NEWS = ["asked", "changed", "answered"] as const;
export type AskNews = (typeof ASK_NEWS)[number];

/** Where it stands, as each side reads it. `key`: its name in locales/en/inbox.json. */
export function askStateMeta(state: string, side: "team" | "asker", news = "asked") {
  switch (state) {
    case "waiting":
      if (side === "asker") return { key: "withTeam", tone: "info" } as const;
      return news === "answered" ? ({ key: "answered", tone: "accent" } as const) : news === "changed" ? ({ key: "changed", tone: "accent" } as const) : ({ key: "new", tone: "accent" } as const);
    case "question":
      return side === "team" ? ({ key: "waitsForThem", tone: "warning" } as const) : ({ key: "waitsForYou", tone: "warning" } as const);
    case "planned":
      return { key: "planned", tone: "success" } as const;
    case "declined":
      return { key: "declined", tone: "neutral" } as const;
    case "withdrawn":
      return { key: "withdrawn", tone: "muted" } as const;
    default:
      return { key: "draft", tone: "neutral" } as const;
  }
}

/** Something that was said about a request: a question from the team, or an answer to it. */
export interface AskMessage {
  id: string;
  from: "team" | "asker";
  userId: string;
  text: string;
  at: string;
}

// ---------------------------------------------------------------------------
// The organisation's own questions

export const ASK_QUESTION_TYPES = { choice: "A choice", short: "Short text", long: "Long text" } as const;
export type AskQuestionType = keyof typeof ASK_QUESTION_TYPES;
export const ASK_QUESTION_FOR = { everyone: "Everybody who asks", customers: "Only customers", own: "Only your own people" } as const;
export type AskQuestionFor = keyof typeof ASK_QUESTION_FOR;

export const askQuestionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    question: z.string().trim().min(1, "Write the question.").max(200),
    type: z.enum(Object.keys(ASK_QUESTION_TYPES) as [AskQuestionType, ...AskQuestionType[]]),
    options: z.array(z.string().trim().min(1).max(120)).max(ASK_LIMITS.options).default([]),
    required: z.boolean().default(false),
    for: z.enum(Object.keys(ASK_QUESTION_FOR) as [AskQuestionFor, ...AskQuestionFor[]]).default("everyone"),
  })
  .superRefine((q, ctx) => {
    if (q.type !== "choice") return;
    if (q.options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "Write at least two answers to choose from." });
    if (new Set(q.options).size !== q.options.length) ctx.addIssue({ code: "custom", path: ["options"], message: "The same answer is there twice." });
  });
export type AskQuestion = z.infer<typeof askQuestionSchema>;

export const askQuestionsSchema = z
  .array(askQuestionSchema)
  .max(ASK_LIMITS.questions)
  .refine((list) => new Set(list.map((q) => q.id)).size === list.length, "One of the questions is there twice.");

/** What was kept, as questions. Anything else in there is left out. */
export const readAskQuestions = (kept: unknown): AskQuestion[] => (Array.isArray(kept) ? kept : []).flatMap((q) => askQuestionSchema.safeParse(q).data ?? []);

/** Those somebody gets, whether they work at a customer or here. */
export const askQuestionsFor = (questions: AskQuestion[], outside: boolean): AskQuestion[] => questions.filter((q) => q.for === "everyone" || (q.for === "customers") === outside);

/** "A choice of 3. Has to be answered." */
export function askQuestionText(q: Pick<AskQuestion, "type" | "options" | "required" | "for">): string {
  return [
    q.type === "choice" ? `A choice of ${q.options.length}.` : `${ASK_QUESTION_TYPES[q.type]}.`,
    ...(q.required ? ["Has to be answered."] : []),
    ...(q.for === "customers" ? ["Only for customers."] : q.for === "own" ? ["Only for your own people."] : []),
  ].join(" ");
}

/** An answer, with the words of the question that was answered. */
export interface AskAnswer {
  id: string;
  question: string;
  answer: string;
}
export const askAnswersSchema = z.array(z.object({ id: z.string().max(40), question: z.string().max(200), answer: z.string().trim().max(ASK_LIMITS.message) })).max(ASK_LIMITS.questions * 2);
export const readAskAnswers = (kept: unknown): AskAnswer[] => (Array.isArray(kept) ? kept : []).filter((a): a is AskAnswer => !!a && ["id", "question", "answer"].every((k) => typeof (a as Record<string, unknown>)[k] === "string"));

const sameQuestion = (a: { id: string; question: string }) => (b: { id: string; question: string }) => a.id === b.id && a.question === b.question;

/**
 * What to keep of the answers somebody gave. `before` is what they said earlier:
 * an answer to a question that is gone, or has other words now, stays as it was
 * said until they answer the new one.
 */
export function takeAnswers(questions: AskQuestion[], given: AskAnswer[], before: AskAnswer[] = []): { answers: AskAnswer[]; missing: AskQuestion[]; wrong: AskQuestion[]; reworded: boolean } {
  const answers: AskAnswer[] = [];
  const missing: AskQuestion[] = [];
  const wrong: AskQuestion[] = [];
  let reworded = false;
  for (const q of questions) {
    const g = given.find((a) => a.id === q.id);
    if (g && g.question !== q.question) reworded = true;
    const answer = g?.answer ?? "";
    if (!answer) {
      if (q.required) missing.push(q);
    } else if (q.type === "choice" && !q.options.includes(answer)) wrong.push(q);
    else answers.push({ id: q.id, question: q.question, answer });
  }
  const kept = before.filter((b) => !questions.some(sameQuestion(b)) && !answers.some((a) => a.id === b.id));
  return { answers: [...answers, ...kept], missing, wrong, reworded };
}

/** An earlier answer to fill in again: only to the same words, and while it can still be chosen. */
export function earlierAnswer(q: AskQuestion, earlier: AskAnswer[]): string {
  const answer = earlier.find(sameQuestion(q))?.answer ?? "";
  return q.type === "choice" && !q.options.includes(answer) ? "" : answer;
}

/** What new and updated installations ask. An administrator can change or remove it. */
export const STANDARD_ASK_QUESTIONS: AskQuestion[] = [
  { id: "personal-data", question: "Does it hold personal data?", type: "choice", options: ["No", "Yes, names and contact details", "Yes, also sensitive data"], required: true, for: "everyone" },
];

// ---------------------------------------------------------------------------
// Again and again

/** How often a system can be tested, in months. */
export const RETEST_MONTHS = [3, 6, 12, 18, 24, 36] as const;
/** How long before the day the reminder comes, in weeks. */
export const RETEST_REMIND_WEEKS = [2, 4, 8, 12] as const;
const DAY = 86_400_000;

/** "Every 12 months" */
export const everyMonths = (n: number): string => (n === 1 ? "Every month" : `Every ${n} months`);

/** How often a system is tested: its own rhythm, or else the organisation's. 0: nobody is reminded. */
export const monthsBetween = (own: number | null | undefined, organisation: number | null | undefined): number => own ?? organisation ?? 0;

/** The same day so many months later, or the last one of a month that is shorter. At midnight UTC, like every day. */
export function monthsAfter(from: Date, months: number): Date {
  const first = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1));
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(from.getUTCDate(), days));
  return first;
}

export interface NextTest {
  /** The day by which it should be tested again. */
  by: Date;
  /** later: nobody has to do anything yet. soon: the reminder is due. late: the day has passed. */
  state: "later" | "soon" | "late";
}

/** When a system should be tested again, counted from its last delivered test. Null without one, or without a rhythm. */
export function nextTest(last: Date | null | undefined, months: number, remindWeeks: number, now = new Date()): NextTest | null {
  if (!last || months <= 0) return null;
  const by = monthsAfter(last, months);
  const left = by.getTime() - now.getTime();
  return { by, state: left + DAY <= 0 ? "late" : left <= remindWeeks * 7 * DAY ? "soon" : "later" };
}
