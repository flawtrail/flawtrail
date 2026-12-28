import { sql } from "@flawtrail/db";

// Liveness for container health checks and load balancers: the server
// answers and the database is reachable. Says nothing else.
export default defineEventHandler(async (event) => {
  setHeader(event, "cache-control", "no-store");
  try {
    await db.run(sql`SELECT 1`);
    return { ok: true };
  } catch {
    setResponseStatus(event, 503);
    return { ok: false };
  }
});
