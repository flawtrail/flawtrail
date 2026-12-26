import { type Day, toDay } from "../src/days.ts";
import type { Engagement } from "../src/engagements.ts";

// Made-up engagements for the tests.

export const d = (text: string): Day => toDay(text)!;
export const span = (from: string, to: string) => ({ from: d(from), to: d(to) });

/** `team`: "Ingrid lead, Jonas tester". The name is the id too. */
export function engagement(code: string, start: string | null, end: string | null, team = "", more: Partial<Engagement> = {}): Engagement {
  const members = team.split(", ").filter(Boolean).map((m) => {
    const [name = "", role = ""] = m.split(" ");
    return { id: name.toLowerCase(), name, role };
  });
  return { id: code.toLowerCase(), code, title: `Test ${code}`, type: "web_app", status: "planned", customer: null, start, end, team: members, canManage: false, ...more };
}
