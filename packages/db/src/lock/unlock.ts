import { escapeIdentifier as quoted } from "pg";
import { READING_HOURS } from "@flawtrail/core";
import { AssetError } from "../files/error";
import { getPrisma } from "../client";
import { putAssetFile } from "../storage";
import { decrypted } from "./crypt";
import { dropLock } from "./door";
import { LockError } from "./error";
import { readRecords, unpacked, type TableEnd, type Tail } from "./file";
import { ONE_AT_A_TIME, deleteRemovedFiles, partsOf, say, type Options } from "./lock";
import { Scratch, connected, copyOut, digestOf, mustMatch, pointBack, putBack, rowsOf, shapeOf, transaction, type PutBack } from "./rows";
import { inFile } from "./tables";

// Unlocks one engagement: "Unlocking" under "Locking away" in docs/ARCHITECTURE.md. The
// uploads come back first, while nothing shows them yet, and with that every byte of the file
// was checked. The rows come back in one transaction, and the locked file only goes with that.

export interface Unlock {
  engagementId: string;
  /** Of this one file. */
  key: Buffer;
  /** Only for reading, and only for a day. */
  reading: boolean;
  /** Who gave the passphrase. */
  by: string | null;
  /** The job that has the key: it loses it in the same transaction. */
  jobId?: string;
}

export async function unlockAgain(u: Unlock, o: Options = {}): Promise<{ event: string | null; back: PutBack | null }> {
  return connected(async (db) => {
    await db.query(ONE_AT_A_TIME);
    const prisma = getPrisma();
    const e = await prisma.engagement.findUnique({ where: { id: u.engagementId }, select: { lock: true, code: true, locked: { select: { parts: true } } } });
    let event: string | null = null;
    let back: PutBack | null = null;
    if (e?.lock === "unlocking" && e.locked) {
      const { parts } = e.locked;
      const read = () => unpacked(decrypted(u.key, partsOf(parts)));

      const { contents, pointers } = (await readRecords(read(), {
        head(h) {
          if (h.engagement.id !== u.engagementId) throw new LockError("This file is from another engagement.");
        },
        async table(_t, rows) {
          for await (const _ of rows);
        },
        async file(f, content) {
          // Until its record is back it is on the list of what is to be deleted, so it doesn't stay when this stops for good.
          await prisma.removedFile.createMany({ data: [{ path: f.path }], skipDuplicates: true });
          try {
            await putAssetFile(f.path, content);
          } catch (e) {
            if (e instanceof AssetError) throw new LockError("The file storage didn't accept a file.", true, { cause: e });
            throw e;
          }
          await o.at?.("put file");
        },
      })) as Tail;
      await o.at?.("files are back");

      ({ event, back } = await transaction(db, "ISOLATION LEVEL READ COMMITTED", async () => {
        // Not while an update is changing the same tables.
        await db.query("SELECT pg_advisory_xact_lock(hashtext('flawtrail-migrate'))");
        await mustMatch(db, o.known?.names);
        const now = (await db.query<{ lock: string }>(`SELECT lock FROM "Engagement" WHERE id = $1 FOR UPDATE`, [u.engagementId])).rows[0];
        if (now?.lock !== "unlocking") throw new LockError("This engagement is no longer being unlocked.");
        const shape = await shapeOf(db);
        const scratch = new Scratch(db, o.known);
        const were = new Map<string, { columns: string[]; end: TableEnd | null }>();
        await readRecords(read(), {
          tablesOnly: true,
          head: (h) => scratch.make(h.migrations),
          async table(t, rows) {
            await scratch.fill(t.name, t.columns, rows);
            // As they are in there, to compare with once they are back.
            const end = scratch.isOlder ? null : await digestOf(copyOut(db, quoted(t.name), t.columns, shape.keys.get(t.name)!, "true"));
            were.set(t.name, { columns: t.columns, end });
          },
          file: async () => undefined,
        });
        await scratch.update();
        await scratch.back(shape.schema);

        // Open first: a locked engagement takes no rows.
        await db.query(`UPDATE "Engagement" SET lock = $2 WHERE id = $1`, [u.engagementId, u.reading ? "reading" : ""]);
        const put = await putBack(db, scratch.schema, shape, u.engagementId, u.by);
        await pointBack(db, shape, pointers);
        await db.query(`DELETE FROM "LockedFinding" WHERE "engagementId" = $1`, [u.engagementId]);
        // To the letter, except where something it needs was deleted meanwhile.
        for (const t of scratch.isOlder ? [] : inFile.filter((x) => x.fate === "file" && !put.touched.has(x.name))) {
          const w = were.get(t.name)!;
          const got = await digestOf(copyOut(db, quoted(t.name), w.columns, shape.keys.get(t.name)!, `(${rowsOf(t.rows, u.engagementId)})`));
          if (got.rows !== w.end?.rows || got.sha256 !== w.end.sha256) throw new LockError("The unlocked data couldn't be verified, so the engagement stays locked.");
        }
        await scratch.drop();

        if (u.reading) {
          await db.query(`UPDATE "EngagementLock" SET "readUntil" = now() AT TIME ZONE 'UTC' + $2 * interval '1 hour', "openedById" = $3, error = '' WHERE "engagementId" = $1`, [u.engagementId, READING_HOURS, u.by]);
        } else await dropLock(db, u.engagementId);
        // These have their records again.
        await db.query(`DELETE FROM "RemovedFile" r WHERE EXISTS (SELECT 1 FROM "Asset" a WHERE a.path = r.path)`);
        if (u.jobId) await db.query(`UPDATE "Job" SET payload = payload - 'key' WHERE id = $1`, [u.jobId]);
        const event = await say(db, {
          action: u.reading ? "opened_locked" : "unlocked_engagement",
          engagementId: u.engagementId,
          actorId: u.by,
          metadata: { code: e.code, ...contents, ...(put.leftOut && { leftOut: put.leftOut }), ...(put.standIn && { standIn: put.standIn }) },
        });
        await o.at?.("opening");
        return { event, back: put };
      }));
      await o.at?.("opened");
    }
    await deleteRemovedFiles(o);
    return { event, back };
  });
}
