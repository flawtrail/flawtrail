import { createServer } from "node:http";

// As much of a Jira of one's own as one ticket needs, on this computer. The plugin, its
// questions and its answers are the real ones: only the other end of the line isn't.

/** Flawtrail has to be started with this in PLUGIN_ALLOWED_HOSTS. */
export const STAND_IN = process.env.STAND_IN ?? "localhost:3166";
export const TICKET = "SEC-142";

export async function jira() {
  let made = false;
  const issue = { id: "10142", key: TICKET, fields: { status: { name: "To do", statusCategory: { key: "new" } }, resolution: null, assignee: { displayName: "Nina Pedersen" } } };
  const server = createServer((req, res) => {
    req.resume();
    const path = req.url!.split("?")[0]!;
    const makes = req.method === "POST" && path.endsWith("/issue");
    made ||= makes;
    const answer = path.endsWith("/search") ? { issues: made ? [issue] : [] } : path.endsWith("/comment") ? { id: "1" } : made ? issue : null;
    res.writeHead(answer ? (makes ? 201 : 200) : 404, { "content-type": "application/json" }).end(JSON.stringify(answer ?? {}));
  });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(Number(STAND_IN.split(":")[1]), done));
  return { close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))) };
}
