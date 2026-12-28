import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { person, offered } = await awayPerson(event, queryValid(event, z.object({ person: z.string().max(64).optional() })).person);
  const items = offered ? await awayOf((u) => u.id.eq(person.id)) : [];
  return { offered, items: items.map(({ personId: _, ...a }) => a) };
});
