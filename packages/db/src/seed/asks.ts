import { STANDARD_ASK_QUESTIONS, type AskQuestion } from "@flawtrail/core";
import type { Who } from "./engagements";

// Tests that people ask for: a new one, one for a system that was tested before,
// and one the security team has a question about. Days are relative to the seed run.

export const ASK_QUESTIONS: AskQuestion[] = [
  { ...STANDARD_ASK_QUESTIONS[0]!, options: ["No", "Yes, customers' names and addresses", "Yes, also sensitive data"] },
  { id: "cost-centre", question: "Cost centre", type: "short", options: [], required: true, for: "own" },
  { id: "rule", question: "Is there a rule that asks for this test?", type: "long", options: [], required: false, for: "customers" },
];

export interface AskSpec {
  by: Who;
  system: string;
  customer?: string;
  /** The delivered engagement that is tested again. */
  again?: string;
  kind: string;
  place: string;
  worries: string;
  readyFrom?: number;
  neededBy?: number;
  why?: string;
  notOn?: string;
  contact: Who;
  answers: Record<string, string>;
  /** What the security team asked back, and whoever asked hasn't answered yet. */
  question?: { by: Who; text: string; at: number };
  sent: number;
}

export const ASKS: AskSpec[] = [
  {
    by: "maria",
    system: "PORTAL",
    kind: "web_app",
    place: "test",
    worries: "We are about to launch a new payment page. We are worried about people who see somebody else's invoices.",
    readyFrom: 36,
    neededBy: 68,
    contact: "henrik",
    answers: { "personal-data": "Yes, customers' names and addresses", "cost-centre": "4410" },
    sent: -0.08,
  },
  {
    by: "kari",
    system: "FNWEB",
    customer: "FJELL",
    again: "FJELL-26-001",
    kind: "web_app",
    place: "production",
    worries: "People sign in with an app now, and the old password page is gone.",
    readyFrom: 60,
    contact: "kari",
    answers: { "personal-data": "Yes, customers' names and addresses" },
    sent: -1,
  },
  {
    by: "erik",
    system: "PAY",
    kind: "api",
    place: "both",
    worries: "Refunds become a part of the API.",
    readyFrom: 50,
    neededBy: 90,
    why: "The shops start to use refunds a week later.",
    notOn: "The last three days of each month, when we settle the accounts",
    contact: "tor",
    answers: { "personal-data": "No", "cost-centre": "2070" },
    question: { by: "ingrid", text: "Which environment has the refunds first? We would like to begin there.", at: -2 },
    sent: -3,
  },
];
