import { cleanUpWords, type CleanUp } from "@flawtrail/core";

/** What is going to happen to an old engagement, and when, in one sentence. */
export function cleanUpSentence(next: { what: CleanUp[]; dueAt: string; announced: boolean }, deliveredAt: string | null): string {
  const day = (iso: string) => formatDate(iso, { day: "numeric", month: "long", year: "numeric" });
  const deleted = next.what.filter((w) => w !== "remind");
  if (!deleted.length) return next.announced || daysFrom(next.dueAt) <= 0 ? `This engagement is due to be locked${deliveredAt ? `. Its report was delivered on ${day(deliveredAt)}` : ""}.` : `On ${day(next.dueAt)} the lead and the administrators get a reminder to lock it.`;
  const what = deleted.includes("engagement") ? "the entire engagement and everything in it" : cleanUpWords(deleted).replace(/^./, (c) => c.toLowerCase());
  return next.announced ? `Will be deleted on ${day(next.dueAt)}: ${what}.` : `Will be deleted after ${day(next.dueAt)}: ${what}. The lead and the administrators get 30 days' notice.`;
}
