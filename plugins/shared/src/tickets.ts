import type { FindingSummary, Flawtrail, WidgetAnswer } from "@flawtrail/plugin-kit";

// How the fixes and their tickets stand, for the home page. It asks only
// Flawtrail, never the other system: what the tickets say is what the plugin
// remembered the last time it looked.

const SHOWN = 5;
/** Pages of 200 findings. */
const PAGES = 50;
const WORST = ["critical", "high", "medium", "low", "info"];

interface About {
  /** "Jira", "GitHub". */
  site: string;
  /** What it calls a ticket. */
  word: "ticket" | "issue";
  /** Its ticket is in this system. One in another tracker counts for nothing here. */
  ours: (finding: FindingSummary) => boolean;
  /** The ticket is done, as far as the plugin knows. */
  done: (finding: FindingSummary) => boolean;
  /** It would get one. */
  wanted?: (finding: FindingSummary) => boolean;
}

export async function ticketWidget(flawtrail: Flawtrail, { site, word, ours, done, wanted = () => true }: About): Promise<WidgetAnswer> {
  const open: FindingSummary[] = [];
  let after: string | undefined;
  for (let pages = PAGES; pages; pages--) {
    const page = await flawtrail.findings.list({ status: ["open", "in_progress"], limit: 200, after });
    open.push(...page.items.filter((f) => f.released));
    if (!page.next) break;
    after = page.next;
  }
  const sorted = open.sort((a, b) => WORST.indexOf(a.severity) - WORST.indexOf(b.severity));
  const has = sorted.filter((f) => f.ticket && ours(f));
  const without = sorted.filter((f) => !f.ticket && wanted(f));
  const over = has.filter(done);
  const one = word === "issue" ? "an issue" : "a ticket";
  const list = (title: string, findings: FindingSummary[]) =>
    findings.length
      ? [
          {
            type: "list" as const,
            title: findings.length > SHOWN ? `${title}, the ${SHOWN} most serious` : title,
            items: findings.slice(0, SHOWN).map((f) => ({ text: f.title.slice(0, 300), detail: [f.ref, f.system?.name].filter(Boolean).join(", ").slice(0, 300), href: `/findings/${f.id}` })),
          },
        ]
      : [];
  return {
    blocks: [
      {
        type: "numbers",
        items: [
          { value: has.length, label: `With ${one}` },
          { value: without.length, label: `Without ${one}`, tone: "warning" },
          { value: over.length, label: `Done in ${site}, open here`, tone: "warning" },
        ],
      },
      ...list(`Done in ${site}, but still open here`, over),
      ...list(`No ${word} yet`, without),
    ],
  };
}
