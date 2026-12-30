import { inventoryPolicy } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { importInventory, networksOf, type ImportState } from "./import";

// Reading scan results for the findings of an engagement can also fill the asset inventory of its customer. Only for
// people: a key that was let in to an engagement isn't let in to an inventory with that.

export interface ScanOffer {
  /** "" for the organisation's own. */
  customer: string;
  ticked: boolean;
  networks: string[];
}
/** Whether to offer it, by the inventory's rules and what this person may do there. */
export async function scanOffer(user: SessionUser, customerId: string | null): Promise<ScanOffer | null> {
  if (!inventoryMay(user).edit || !inInventory(user, customerId)) return null;
  const { scans } = await inventoryPolicy(db, customerId);
  if (!scans.offer) return null;
  const customer = customerId ? await db.Customer.where({ id: customerId }).where(inventoryCustomers(user)).select("name").first() : { name: "" };
  return customer && { customer: customer.name, ticked: scans.ticked, networks: await networksOf(user, customerId) };
}

export type Problem = NonNullable<ImportState["problem"]>;
export type ScanAssets = Pick<ImportState, "state" | "label" | "counts" | "total" | "refused" | "runId" | "again"> & {
  /** Why the first of those that were left out was. */
  why: string;
};

/** What the file says about hosts, whatever became of its findings. */
export async function addScanAssets(event: H3Event, user: SessionUser, about: { engagementId: string; customerId: string | null; network?: string; format?: string; fileName: string; file: Buffer }): Promise<ScanAssets> {
  const { audit, ...s } = await importInventory(event, { ...about, user });
  if (audit) await recordActivity(event, { actor: user, ...audit });
  return { state: s.state, label: s.label, counts: s.counts, total: s.total, refused: s.refused, runId: s.runId, again: s.again, why: s.rows.find((r) => r.result === "rejected")?.why[0] ?? "" };
}

/** One of the two can fail and the other not, so what went wrong is part of the answer. */
export async function orProblem<T>(work: () => Promise<T>): Promise<T | { problem: Problem }> {
  try {
    return await work();
  } catch (e) {
    const { statusCode = 500, statusMessage = "", data } = e as Partial<ReturnType<typeof sayError>>;
    if (statusCode >= 500) {
      console.error("[imports]", e);
      // The page has its own words for what nobody foresaw.
      return { problem: { statusMessage: "" } };
    }
    return { problem: { statusMessage, data: data as Problem["data"] } };
  }
}
