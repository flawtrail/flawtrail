// An engagement's scope, systems, templates and existing findings. Read the
// scope before testing: only in-scope targets, only in the test period.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return engagementBrief(me, param(event));
});
