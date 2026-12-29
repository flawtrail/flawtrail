// "Stay signed in": they are there, though they did nothing for a while. Never beyond the
// longest a session can last.
export default defineEventHandler(async (event) => {
  await requireUser(event);
  await staySignedIn(event);
  return sessionLeft(event);
});
