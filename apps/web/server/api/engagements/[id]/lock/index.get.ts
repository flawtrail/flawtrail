// What locking this engagement away would mean, for the dialog that asks about it.
export default defineEventHandler(async (event) => {
  const a = await requireLocker(event);
  return beforeLocking(a.engagement.id);
});
