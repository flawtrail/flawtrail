// Set up the second step the organisation asks for, right after signing in
// with the password. Until it is done, that session can do nothing else.
export default defineEventHandler(async (event) => {
  const who = await unfinishedSignIn(event);
  if (who?.waitsFor !== "setup") throw createError({ statusCode: 401, statusMessage: "That took too long. Sign in again." });
  return startSecondStep(event, who);
});
