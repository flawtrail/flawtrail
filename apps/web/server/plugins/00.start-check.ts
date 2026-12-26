// A server that is open to others doesn't start with missing or example secrets,
// with half the settings for a bucket, or as a demo that doesn't know when to start over.
export default defineNitroPlugin(() => {
  if (import.meta.dev || import.meta.prerender) return;
  if (process.env.FLAWTRAIL_TEST_BUILD === "1") console.warn("This Flawtrail was built for its browser tests, and lets people guess ten times as often. Don't put it anywhere else.");
  const problem = secretsProblem(process.env) ?? storageProblem(process.env) ?? demoProblem(process.env);
  if (!problem) return;
  console.error(`\nFlawtrail can't start. ${problem}\n`);
  process.exit(1);
});
