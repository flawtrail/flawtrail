import { logChange } from "@flawtrail/db/inventory";
import { there } from "@flawtrail/db";
import { z } from "zod";
import { asEvidence, assertMayShare, requireImage, type Shared } from "../../../../utils/inventory/images";

const body = z.object({
  findingId: z.string().min(1).max(64),
  caption: z.string().trim().max(500).default(""),
  /** Not in the report, and not for owners. */
  internal: z.boolean().default(true),
  /** They looked at it, and nothing in it has to be hidden. */
  checked: z.boolean().default(false),
  /** The copy they looked at. */
  copy: z.string().max(64).default(""),
});

/** Puts a copy of the picture on a finding of the same customer, as evidence. Never the original when something was blacked out. */
export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event, "edit");
  const b = await readValid(event, body);
  const access = await requireFinding(event, b.findingId);
  if (!access.canEdit) throw sayError(403, "inventory.image.evidenceNotYours");
  if (access.engagement.engagement.customerId !== asset.customerId) throw sayError(400, "inventory.image.otherCustomer");
  if (b.copy !== (image.redactedId ?? "")) throw sayError(409, "inventory.image.changed");
  await assertMayShare(image, asset.customerId, b.checked);
  const file = await asEvidence(image, `${asset.key.replace(/[^\w.-]+/g, "-")}.png`, user.id);
  const by = await byPerson(user);
  const { finding } = access;
  const evidence = await db.transaction(async (tx) => {
    const { last } = await tx.Evidence.where({ findingId: finding.id }).aggregate((all) => ({ last: all.max("order") }));
    const e = await tx.Evidence.create({ findingId: finding.id, kind: "image", caption: b.caption || image.caption, assetId: file.id, internal: b.internal, order: (last ?? 0) + 1, createdById: user.id });
    const now = there(await tx.InventoryImage.where({ id: image.id }).select("sharedAs").first());
    await tx.InventoryImage.where({ id: image.id }).updateAndCount({ sharedAs: [...((now.sharedAs ?? []) as Shared[]), { findingId: finding.id, evidenceId: e.id, at: new Date().toISOString(), byId: user.id } satisfies Shared] });
    there(await tx.Finding.where({ id: finding.id }).updateFirst({ lastEditedAt: new Date(), lastEditedById: user.id }));
    // The number of the finding isn't in it: not everybody who sees the asset may know of that.
    await logChange(tx, asset, by, "image", "sent", null, null);
    return e;
  });
  await recordActivity(event, { actor: user, action: "added_evidence", entityType: "finding", entityId: finding.id, engagementId: finding.engagementId, findingId: finding.id, systemId: finding.systemId, metadata: { number: finding.number, title: finding.title, kind: "image", internal: b.internal, retest: false } });
  return { evidenceId: evidence.id };
});
