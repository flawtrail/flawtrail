import { cleanUpWords, type CleanUp } from "@flawtrail/core";

/** What is going to happen to an old engagement, and when, in one sentence. */
export function cleanUpSentence(next: { what: CleanUp[]; dueAt: string; announced: boolean }, deliveredAt: string | null): string {
  const day = (iso: string) => formatDate(iso, { day: "numeric", month: "long", year: "numeric" });
  const deleted = next.what.filter((w) => w !== "remind");
  if (!deleted.length) return next.announced || daysFrom(next.dueAt) <= 0 ? `Your organisation wants this engagement locked away${deliveredAt ? `: its report was delivered on ${day(deliveredAt)}` : ""}.` : `On ${day(next.dueAt)} the lead and the administrators are reminded to lock it away.`;
  const what = deleted.includes("engagement") ? "this whole engagement, with everything in it" : cleanUpWords(deleted).replace(/^./, (c) => c.toLowerCase());
  return next.announced ? `Deleted on ${day(next.dueAt)}: ${what}.` : `Deleted after ${day(next.dueAt)}, and after 30 days' notice to the lead and the administrators: ${what}.`;
}
