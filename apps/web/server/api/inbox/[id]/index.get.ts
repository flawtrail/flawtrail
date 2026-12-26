export default defineEventHandler(async (event) => {
  const { user, item } = await requireInboxItem(event, param(event));
  return inboxDetail(user, item.id);
});
