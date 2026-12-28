import type { Db } from "../client";
import { sql } from "../sql";

/** Until the transaction ends, nobody else adds a record for this file or deletes it. */
export const holdPath = (db: Db, path: string) => db.run(sql`SELECT pg_advisory_xact_lock(hashtext(${path}))`);
