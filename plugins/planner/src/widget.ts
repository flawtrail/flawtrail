import type { WidgetAnswer } from "@flawtrail/plugin-kit";
import type { Item, Matter } from "./attention.ts";

// What needs attention, for the home page: the first few of each, and the way
// to the time line for the rest.

export const SCREEN = "/plugins/planner/planning";
const SHOWN = 3;

function line({ who, text, engagements }: Item) {
  const codes = engagements.map((e) => e.code).join(" and ");
  // A clash is sorted out on the time line, anything else on the engagement itself.
  return who ? { text: who, detail: `${text}: ${codes}`.slice(0, 300), href: SCREEN } : { text: engagements[0]!.title.slice(0, 300), detail: `${codes}: ${text}`, href: `/engagements/${engagements[0]!.id}` };
}

export function widget(matters: Matter[], complete: boolean): WidgetAnswer {
  return {
    href: SCREEN,
    blocks: [
      ...matters.map(({ title, items }) => ({
        type: "list" as const,
        title,
        items: [...items.slice(0, SHOWN).map(line), ...(items.length > SHOWN ? [{ text: `${items.length - SHOWN} more`, href: SCREEN }] : [])],
      })),
      ...(matters.length ? [] : [{ type: "text" as const, text: "Every test that is coming has its dates and a tester, and nobody is booked twice." }]),
      ...(complete ? [] : [{ type: "text" as const, text: "There are more engagements than this could read, so something may be missing." }]),
    ],
  };
}
