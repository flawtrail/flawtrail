// Liveness for container health checks and load balancers: the server
// answers and the database is reachable. Says nothing else.
export default defineEventHandler(async (event) => {
  setHeader(event, "cache-control", "no-store");
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  } catch {
    setResponseStatus(event, 503);
    return { ok: false };
  }
});
