import { publicOrigin } from "@flawtrail/db";

// How an app finds out by itself where to sign in (utils/oauth.ts). Anything
// else here is a plain 404: programs look for more than there is, and the
// sign-in page is no answer to them.
export default defineEventHandler((event) => {
  const origin = publicOrigin();
  const found = origin && wellKnown(origin)[event.path.split("?")[0]!];
  if (!found) throw createError({ statusCode: 404, statusMessage: "Nothing here." });
  return found;
});
