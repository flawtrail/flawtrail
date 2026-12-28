// My own API keys, and whether I may make more.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [rules, items] = await Promise.all([connectionRules(), listOwnKeys((t) => t.userId.eq(me.id), me)]);
  return { may: mayHaveKeys(me, rules), items };
});
