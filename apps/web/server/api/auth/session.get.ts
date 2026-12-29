// How long this session still lasts. Asking doesn't make it last longer (see onlyAsks in
// server/utils/sessions.ts), so a page can ask on its own.
export default defineEventHandler(async (event) => {
  await requireUser(event);
  return sessionLeft(event);
});
