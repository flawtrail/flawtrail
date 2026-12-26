import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { directUrl, getPrisma } from "./client";

// Messages between the servers that share this database, over LISTEN and NOTIFY.
// What is sent while a server isn't listening never reaches it: whoever uses this
// numbers what they send, notices what is missing and asks for it.

/** NOTIFY takes 8000 bytes. Anything longer waits in LiveMessage, and only its id is sent. */
const LONGEST = 7900;
const KEPT_MS = 60_000;

export interface Channel {
  /** Done when the database has taken it. */
  send(data: Uint8Array): Promise<void>;
  /** Start the listening connection again, when nothing comes through it any more. */
  restart(): void;
  close(): Promise<void>;
}

export interface ChannelListener {
  /** Listening from here on: at the start, and again after every break. */
  listening(): void;
  /** In the order they were sent. A server hears its own as well. */
  message(data: Uint8Array): void;
}

const tidy = () => getPrisma().$executeRaw`DELETE FROM "LiveMessage" WHERE "createdAt" < now() AT TIME ZONE 'utc' - interval '1 minute'`;
const complain = (what: string) => (e: unknown) => console.error(`[servers] ${what}`, e instanceof Error ? e.message : e);

/** `name`: letters and underscores. */
export function openChannel(name: string, on: ChannelListener): Channel {
  let client: Client | null = null;
  let failures = 0;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let tidying: ReturnType<typeof setTimeout> | undefined;

  async function read(c: Client, payload: string): Promise<Uint8Array | null> {
    if (payload[0] === "=") return Buffer.from(payload.slice(1), "base64");
    const { rows } = await c.query<{ data: Buffer }>(`SELECT "data" FROM "LiveMessage" WHERE "id" = $1`, [payload]);
    return rows[0]?.data ?? null;
  }

  async function connect() {
    const c = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000, keepAlive: true, application_name: "flawtrail servers" });
    client = c;
    let order: Promise<void> = Promise.resolve();
    c.on("notification", ({ payload = "" }) => {
      order = order.then(async () => {
        const data = await read(c, payload);
        if (data && client === c) on.message(data);
      }).catch(complain("could not read a message"));
    });
    c.on("error", (e) => lost(c, e));
    c.on("end", () => lost(c));
    try {
      await c.connect();
      await c.query(`LISTEN "${name}"`);
    } catch (e) {
      return lost(c, e);
    }
    if (client !== c) return;
    failures = 0;
    on.listening();
    tidy().catch(() => undefined);
  }

  function lost(c: Client, why?: unknown) {
    if (client !== c) return;
    client = null;
    c.end().catch(() => undefined);
    if (closed) return;
    // Once for each time it breaks, not for every try.
    if (!failures) complain("the connection that listens to the other servers is gone. Trying again")(why ?? "closed");
    retry = setTimeout(connect, Math.min(15_000, 250 * 2 ** failures++) * (0.75 + Math.random() / 2));
    retry.unref();
  }

  void connect();

  return {
    async send(data) {
      const text = Buffer.from(data).toString("base64");
      if (text.length < LONGEST) {
        await getPrisma().$executeRaw`SELECT pg_notify(${name}, ${`=${text}`})`;
        return;
      }
      const id = randomUUID();
      await getPrisma().$executeRaw`
        WITH kept AS (INSERT INTO "LiveMessage" ("id", "data", "createdAt") VALUES (${id}, ${data}, now() AT TIME ZONE 'utc') RETURNING "id")
        SELECT pg_notify(${name}, "id") FROM kept`;
      tidying ??= setTimeout(() => {
        tidying = undefined;
        tidy().catch(() => undefined);
      }, KEPT_MS + 1000).unref();
    },
    restart() {
      if (client) lost(client, "nothing came through it");
    },
    async close() {
      closed = true;
      clearTimeout(retry);
      clearTimeout(tidying);
      const c = client;
      client = null;
      await c?.end().catch(() => undefined);
    },
  };
}
