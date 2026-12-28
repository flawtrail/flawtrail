import { demoOn } from "@flawtrail/db";
import { TOO_MUCH, type CollabTicket } from "../utils/collab";

/** What one tab may send in a demo until it connects again. */
const DEMO_BYTES = 4 * 1024 * 1024;

// The collaboration websocket. Clients get a single-use ticket from
// POST /api/collab (cookie auth + access check) and connect
// with ?ticket=… — the upgrade never runs the API middleware, so the ticket
// is the whole credential here.
export default defineWebSocketHandler({
  async upgrade(request) {
    // An error here would leave the connection open without an answer.
    const ticket = await consumeCollabTicket(new URL(request.url).searchParams.get("ticket")).catch((e: unknown) => {
      console.error("[collab] could not look at a ticket", e);
      return new Response("Unavailable", { status: 503 });
    });
    if (ticket instanceof Response) return ticket;
    if (!ticket) return new Response("Unauthorized", { status: 401 });
    request.context.collabTicket = ticket;
  },
  async open(peer) {
    const t = peer.context.collabTicket as CollabTicket | undefined;
    if (!t) return peer.close(4401, "Unauthorized");
    try {
      await collabRooms.join(t, peer);
    } catch (e) {
      console.error("[collab] join failed", e);
      peer.close(4500, "Unavailable");
    }
  },
  message(peer, message) {
    const data = message.uint8Array();
    if (demoOn()) {
      const sent = ((peer.context.sent as number | undefined) ?? 0) + data.length;
      if (sent > DEMO_BYTES) return peer.close(TOO_MUCH, "Too large for the demo");
      peer.context.sent = sent;
    }
    try {
      collabRooms.handle(peer, data);
    } catch (e) {
      console.error("[collab] bad message", e);
    }
  },
  close(peer) {
    collabRooms.leave(peer);
  },
  error(peer) {
    collabRooms.leave(peer);
  },
});
