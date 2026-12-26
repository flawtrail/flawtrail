import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { bookedIn, linesOf } from "./agents.ts";
import { attention } from "./attention.ts";
import { type Choice, readChoice, readSpan } from "./choice.ts";
import { type Span, today, touches } from "./days.ts";
import { DONE, type Engagement, OPEN, windowOf } from "./engagements.ts";
import { peopleOf, type Tester, type TimeAway } from "./people.ts";
import { widget } from "./widget.ts";

// Reads the engagements and the testers for the screen. Flawtrail only hands out
// what the person who is looking may see, so nothing here has to decide that.

export interface Plan {
  engagements: Engagement[];
  testers: Tester[];
  /** Empty where the organisation doesn't use it. */
  away: TimeAway[];
  /** False when there were more engagements than one run can read. */
  complete: boolean;
  /** What this person chose last time. */
  choice: Choice | null;
}

/** Pages of 200. A run may make 200 calls, and the choice needs one too. */
const PAGES = 130;
const PAGES_OF_PEOPLE = 30;

/** Everything that is still planned, because a clash can be later than the time on the screen; of the rest only what is in it, or nothing without a time. */
async function read(flawtrail: Flawtrail, shown: Span | null): Promise<Pick<Plan, "engagements" | "complete">> {
  const engagements: Engagement[] = [];
  let pages = PAGES;
  // The open ones first: if something has to be left out, then not those.
  for (const status of shown ? [OPEN, DONE] : [OPEN]) {
    let after: string | undefined;
    do {
      if (!pages--) return { engagements, complete: false };
      const page = await flawtrail.engagements.list({ status, team: true, limit: 200, after });
      for (const { id, code, title, type, status: now, customer, startDate, endDate, team, canManage } of page.items) {
        const e: Engagement = { id, code, title, type, status: now, customer, start: startDate?.slice(0, 10) ?? null, end: endDate?.slice(0, 10) ?? null, team: team.map((m) => ({ id: m.id, name: m.name, role: m.role })), canManage };
        const window = windowOf(e);
        if (status === OPEN || (window && shown && touches(window, shown))) engagements.push(e);
      }
      after = page.next ?? undefined;
    } while (after);
  }
  return { engagements, complete: true };
}

/** Whose role lets them test. What it is called is up to the organisation, so go by what it allows. */
async function readTesters(flawtrail: Flawtrail): Promise<Tester[]> {
  const testers: Tester[] = [];
  let after: string | undefined;
  for (let pages = PAGES_OF_PEOPLE; pages; pages--) {
    const page = await flawtrail.people.list({ limit: 200, after });
    for (const p of page.items) if (p.canTest) testers.push({ id: p.id, name: p.name, job: [p.role, p.vendor].filter(Boolean).join(", "), always: !p.canPlan });
    if (!page.next) break;
    after = page.next;
  }
  return testers;
}

async function readAway(flawtrail: Flawtrail): Promise<TimeAway[]> {
  const away: TimeAway[] = [];
  let after: string | undefined;
  for (let pages = PAGES_OF_PEOPLE; pages; pages--) {
    const page = await flawtrail.people.away({ limit: 200, after });
    away.push(...page.items.map((a) => ({ person: a.personId, kind: a.kind, name: a.name, start: a.startDate, end: a.endDate })));
    if (!page.next) break;
    after = page.next;
  }
  return away;
}

/** What is still planned, and what that means for each person. */
async function ahead(flawtrail: Flawtrail) {
  const now = today();
  const [{ engagements, complete }, testers, away] = await Promise.all([read(flawtrail, null), readTesters(flawtrail), readAway(flawtrail)]);
  return { now, engagements, people: peopleOf(engagements, testers, away, now), complete };
}

/** The time somebody asks about. */
function spanIn(input: unknown): Span {
  const shown = readSpan(input);
  if (!shown) throw new Error("Choose a first and a last day, at most a year apart.");
  return shown;
}

const choiceOf = (flawtrail: Flawtrail) => `choice:${flawtrail.person?.id ?? ""}`;

export default definePlugin({
  widgets: {
    async attention(_input, flawtrail) {
      const { now, engagements, people, complete } = await ahead(flawtrail);
      if (!engagements.length) return null;
      return widget(attention(engagements, people, now), complete);
    },
  },

  // For AI agents. Flawtrail shows them the engagements they are on and the teams of those, and not when anybody is away.
  tools: {
    async who_is_booked(input, flawtrail) {
      const shown = spanIn(input);
      return { people: bookedIn((await ahead(flawtrail)).people, shown) };
    },
    async needs_planning(_input, flawtrail) {
      const { now, engagements, people } = await ahead(flawtrail);
      return { needs: linesOf(attention(engagements, people, now)) };
    },
  },

  calls: {
    async plan({ input }, flawtrail): Promise<Plan> {
      const shown = spanIn(input);
      const [plan, testers, away, choice] = await Promise.all([read(flawtrail, shown), readTesters(flawtrail), readAway(flawtrail), flawtrail.storage.get(choiceOf(flawtrail))]);
      return { ...plan, testers, away, choice: readChoice(choice) };
    },

    /** How this person likes to see it, for the next time. */
    async remember({ input }, flawtrail) {
      const choice = readChoice(input);
      if (!choice) throw new Error("Choose people or engagements, and how much to show.");
      await flawtrail.storage.set(choiceOf(flawtrail), choice);
    },
  },
});
