import { and, count, holds } from "@flawtrail/db";

// What to know before a picture is replaced: where else it goes, and where the
// original stays whatever happens.
export default defineEventHandler(async (event) => {
  const { evidence, access } = await requirePicture(event);
  const { engagementId } = access.finding;
  const [uses, delivered, exports] = await Promise.all([
    pictureUses(access.user, evidence.assetId),
    deliveredWith(evidence.assetId),
    // Files of the report as it stood, made since the picture was there. Whoever made them has them.
    evidence.internal || evidence.retestId
      ? 0
      : count(db.Job.where((j) => and(j.type.in(["pdf", "docx"]), j.status.eq("done"), j.createdAt.gte(evidence.createdAt), holds(j.payload, { engagementId, version: null })))),
  ]);
  const others = uses.evidence.filter((e) => e.finding.id !== evidence.findingId).map((e) => e.finding);
  return {
    /** Delivered versions of this engagement's report that show it. */
    versions: delivered.filter((v) => v.engagementId === engagementId).map((v) => v.versionLabel || String(v.number)),
    /** Other findings where it is replaced too. */
    alsoOn: await findingNames(others),
    elsewhere: uses.elsewhere || delivered.some((v) => v.engagementId !== engagementId),
    exports,
  };
});
