export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "engagements.manage");
  const { id, code, audit } = await createEngagement(user, await readValid(event, newEngagementSchema));
  await recordActivity(event, { actor: user, ...audit });
  return { id, code };
});
