export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  return { items: await feed({ findingId: id }, a, 100) };
});
