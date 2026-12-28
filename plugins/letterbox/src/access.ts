import type { FindingDetail, Flawtrail, InboxReport } from "@flawtrail/plugin-kit";
import { ruleOf } from "./kept.ts";

// Who sees what. A report that is new belongs to the people who triage the
// inbox. Once it is a finding, it belongs to everybody who works on that
// finding too. Owners of a system see the finding when it is released, never
// the conversation: the reporter's name and address may be in it.

type Person = NonNullable<Flawtrail["person"]>;
export function personOf(f: Flawtrail): Person {
  if (!f.person) throw new Error("Only for people.");
  return f.person;
}
/** Sees everything that comes in. An agent only gets what a person has accepted, whatever its role allows. */
export const triages = (f: Flawtrail): boolean => personOf(f).canTriage && !personOf(f).agent;
export interface Access {
  /** What became of it in the inbox. Null when somebody deleted it there. */
  item: InboxReport | null;
  finding: FindingDetail | null;
  /** May reply, and write notes. */
  writes: boolean;
}

const refuse = () => new Error("This report doesn't exist, or you can't open it.");
export async function openReport(f: Flawtrail, box: string): Promise<Access> {
  const all = triages(f);
  const item = (await f.inbox.list({ report: ruleOf(box) })).items[0] ?? null;
  const finding = item?.finding ? await f.findings.get(item.finding).catch(() => null) : null;
  // Only the team hears where a finding is in QA.
  const works = !!finding && finding.state !== null;
  if (!all && !works) throw refuse();
  return { item, finding: works ? finding : null, writes: all || (works && finding.canEdit) };
}
export async function openToWrite(f: Flawtrail, box: string): Promise<Access> {
  const access = await openReport(f, box);
  if (!access.writes) throw new Error("You can read this report, but not reply to it.");
  return access;
}
/** For what can't be undone, and for what never became a finding. */
export function needsTriage(f: Flawtrail): void {
  if (!triages(f)) throw new Error("Only people who triage the inbox can do this.");
}
export function needsManager(f: Flawtrail): void {
  if (!personOf(f).managesPlugins) throw new Error("Only people who manage plugins can do this.");
}

/** All reports in the inbox, by their box. */
export async function inboxItems(f: Flawtrail): Promise<Map<string, InboxReport>> {
  const all = new Map<string, InboxReport>();
  for (let after: string | undefined, pages = 0; pages < 30; pages++) {
    const { items, next } = await f.inbox.list({ limit: 200, ...(after && { after }) });
    for (const i of items) all.set(i.group, i);
    if (!next) break;
    after = next;
  }
  return all;
}
