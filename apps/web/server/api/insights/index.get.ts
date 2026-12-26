// Remediation statistics (see utils/insights.ts), scoped to what the person
// may see.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "insights.view");
  const { range, customer } = queryValid(event, insightsQuery);
  return computeInsights(user, range, customer);
});
