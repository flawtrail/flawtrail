import { jsonIn, readPicture } from "../../../../../utils/inventory/images";

/** Adds a screenshot (multipart: file, and about, which is JSON). */
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "inventory");
  const { file, name, fields } = await readPicture(event, me);
  const about = agentPictureAbout.safeParse(jsonIn(fields.about));
  if (!about.success) throw createError({ statusCode: 400, statusMessage: `about: ${agentZodMessage(about.error)}` });
  const { audit, ...result } = await addAssetPicture(me, param(event), file, name, about.data);
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
