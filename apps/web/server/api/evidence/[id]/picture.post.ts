import { z } from "zod";
import { and } from "@flawtrail/db";

// A picture with parts blacked out or marked up takes the place of the
// original, wherever this person may change it, and the original is deleted for
// good. A report that was delivered with the original keeps it.
const body = z.object({
  /** The new picture, uploaded to /api/assets as evidence. */
  assetId: z.string().max(64),
  /** The one it was made from. When somebody else replaced that in the meantime, this would bring back what they hid. */
  replaces: z.string().max(64),
});

export default defineEventHandler(async (event) => {
  const { evidence, access } = await requirePicture(event);
  const { user } = access;
  const { assetId, replaces } = await readValid(event, body);
  const changed = () => createError({ statusCode: 409, statusMessage: "Somebody else just changed this picture. Close the editor and open it again." });
  if (evidence.assetId !== replaces) throw changed();
  await assertEvidence(user.id, [evidenceSchema.parse({ kind: "image", assetId })]);
  // The very same picture: there is nothing to replace, and nothing to delete.
  if (assetId === replaces) return { original: "same" as const, versions: [] };

  const uses = await pictureUses(user, replaces);
  const findings = new Map(uses.evidence.map((e) => [e.finding.id, e.finding]));
  await db.transaction(async (tx) => {
    const count = await tx.Evidence.where({ id: evidence.id, assetId: replaces }).updateAndCount({ assetId });
    if (!count) throw changed();
    await tx.Evidence.where((ev) => and(ev.id.in(uses.evidence.map((e) => e.id)), ev.assetId.eq(replaces))).updateAndCount({ assetId });
    await tx.InboxEvidence.where((i) => and(i.id.in(uses.inbox.map((e) => e.id)), i.assetId.eq(replaces))).updateAndCount({ assetId });
    await tx.Finding.where((f) => f.id.in([...findings.keys()])).updateAndCount({ lastEditedAt: new Date(), lastEditedById: user.id });
  });

  const original = await deleteUnusedEvidence(replaces).then(
    (gone) => (gone ? ("deleted" as const) : ("kept" as const)),
    (e) => {
      console.error("[evidence] the original of a replaced picture could not be deleted", replaces, e);
      return "failed" as const;
    },
  );
  for (const f of findings.values()) {
    await recordActivity(event, { actor: user, action: "marked_picture", entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, original } });
  }
  const versions = original === "kept" ? (await deliveredWith(replaces)).filter((v) => v.engagementId === access.finding.engagementId) : [];
  return { original, versions: versions.map((v) => v.versionLabel || String(v.number)) };
});
