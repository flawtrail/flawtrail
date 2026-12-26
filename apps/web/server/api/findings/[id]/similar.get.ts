// The same problem in earlier engagements, for whoever writes this finding.
export default defineEventHandler(async (event) => {
  const a = await requireFinding(event, param(event));
  if (a.view !== "full") notFound("That finding");
  return { items: await similarFindings(a.user, a.engagement.engagement, a.finding) };
});
