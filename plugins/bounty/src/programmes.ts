import type { Flawtrail } from "@flawtrail/plugin-kit";
import { acceptHandedIn, bringIn, type Loose, lookFor, platformOf, type Room } from "./collect.ts";
import { type Unfiled, type Ways, waysOf } from "./kept.ts";
import { PLATFORMS } from "./platform.ts";
import { bringScope, stopFollowing } from "./scope.ts";

// What happens by itself with the reports of a programme, and setting one up
// with a single click. All of it can be changed again on the screen, in the
// engagement, and through the tools.

/** Changes only what is given. An agent can have reports imported, but not decide that nobody looks at them, or that it tests by an old scope. */
export async function setWays(flawtrail: Flawtrail, engagement: string, { auto, accept, scope }: Partial<Ways>): Promise<void> {
  const at = { engagement };
  const before = await waysOf(flawtrail, engagement);
  if (accept && !before.accept && flawtrail.person?.agent) throw new Error("Only a person can turn off triage for reports. Leave accept out.");
  if (scope === false && before.scope && flawtrail.person?.agent) throw new Error("Only a person can stop the scope from following the programme. Leave scope out.");
  const now = { at: new Date().toISOString(), by: flawtrail.person?.name ?? "" };
  for (const [key, on] of [["auto", auto], ["accept", accept]] as const) {
    if (on === undefined || on === before[key]) continue;
    if (on) await flawtrail.storage.set(key, now, at);
    else await flawtrail.storage.delete(key, at);
  }
  if (scope === undefined || scope === before.scope) return;
  if (scope) {
    await flawtrail.storage.delete("noScope", at);
    await flawtrail.schedules.start("fetch");
  } else {
    await flawtrail.storage.set("noScope", now, at);
    await stopFollowing(flawtrail, engagement);
  }
}

/** Accepts what waits, where that is wanted. An agent leaves it to the next fetch. */
export const acceptWaiting = async (flawtrail: Flawtrail, engagement: string): Promise<number> =>
  !flawtrail.person?.agent && (await waysOf(flawtrail, engagement)).accept ? acceptHandedIn(flawtrail, engagement) : 0;

/** Makes findings of the next reports that have none. */
export async function bringNext(flawtrail: Flawtrail, engagement: string, room: Room): Promise<{ added: number; accepted: number; left: number }> {
  const at = { engagement };
  const unfiled = await flawtrail.storage.get<Unfiled>("unfiled", at);
  if (!unfiled?.reports.length) return { added: 0, accepted: await acceptWaiting(flawtrail, engagement), left: 0 };
  const platform = await platformOf(flawtrail, unfiled.programme.platform);
  if (!platform) throw new Error(`Flawtrail has no token for ${PLATFORMS[unfiled.programme.platform]} any more.`);
  const { added, left } = await bringIn(flawtrail, platform, engagement, unfiled.reports, room);
  if (left.length) await flawtrail.storage.set("unfiled", { ...unfiled, reports: left } satisfies Unfiled, at);
  else await flawtrail.storage.delete("unfiled", at);
  return { added, accepted: await acceptWaiting(flawtrail, engagement), left: left.length };
}

export const looseKey = ({ programme }: Loose): string => `${programme.platform}:${programme.id}`;
/** Makes the engagement for a programme somebody has reports at. Its reports come in from then on, and nobody has to accept what is already submitted. */
export async function setUp(flawtrail: Flawtrail, key: string): Promise<{ engagement: string; code: string; reports: number }> {
  if (!flawtrail.person?.canPlan) throw new Error("Only people who can create engagements can do this.");
  const loose = (await flawtrail.storage.get<Loose[]>("loose")) ?? [];
  const found = loose.find((l) => looseKey(l) === key);
  const platform = found && (await platformOf(flawtrail, found.programme.platform));
  if (!platform) throw new Error("That programme isn't on the list any more. Load the page again.");
  // Two clicks, or two people, make one engagement.
  if (!(await flawtrail.storage.add(`making:${key}`, true, { ttl: 60 }))) throw new Error(`${found.programme.name} is being set up right now.`);
  // A private programme that somebody left still has their reports, but no page for them.
  const programme = (await platform.programme(found.programme.id)) ?? found.programme;
  const unfiled = await lookFor(flawtrail, platform, programme);
  const { id: engagement, code } = await flawtrail.engagements.create({ title: programme.name, type: "bug_bounty", status: "active" });
  const at = { engagement };
  await flawtrail.storage.set("programme", programme, at);
  await setWays(flawtrail, engagement, { auto: true, accept: true });
  if (unfiled.reports.length) await flawtrail.storage.set("unfiled", unfiled, at);
  await flawtrail.storage.set("loose", loose.filter((l) => l !== found));
  await bringScope(flawtrail, platform, engagement, programme);
  return { engagement, code, reports: unfiled.reports.length };
}
