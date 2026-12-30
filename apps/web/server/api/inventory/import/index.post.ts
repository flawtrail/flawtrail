import { z } from "zod";
import { importInventory } from "../../../utils/inventory/import";

const body = z.object({
  customer: z.string().min(1).max(64),
  /** From files/index.post.ts. */
  file: z.string().min(1).max(64),
  fileName: z.string().min(1).max(300),
  network: z.string().trim().max(120).optional(),
  format: z.string().max(200).optional(),
  scanned: z.string().trim().max(2000).optional(),
  seenAt: z.iso.datetime({ offset: true }).optional(),
  review: z.boolean().default(false),
  preview: z.boolean().default(false),
  repeat: z.boolean().default(false),
});

/** What a file would do to an inventory, or does it. A large one goes on in the worker: [id].get.ts says how far it is. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const { customer, ...b } = await readValid(event, body);
  const customerId = await requireInventoryOf(user, customer);
  const { audit, ...state } = await importInventory(event, { ...b, network: b.network || undefined, scanned: b.scanned || undefined, user, customerId });
  if (audit) await recordActivity(event, { actor: user, ...audit });
  return state;
});
