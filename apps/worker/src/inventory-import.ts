import { signToken, type Db, type Row } from "@flawtrail/db";
import { runImportJob } from "@flawtrail/db/inventory";

const TIMEOUT_MS = 30_000;

/** Reads a large file into the asset inventory. What a key may do is the web app's to say, so it is asked again now. */
export const runInventoryImport = (db: Db, origin: string, job: Row<"Job">): Promise<object> =>
  runImportJob(db, job, async () => {
    const r = await fetch(`${origin}/api/inventory/import/${encodeURIComponent(job.id)}/key`, {
      headers: { authorization: `Bearer ${signToken(`inventory-import:${job.id}`, TIMEOUT_MS)}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
    const answer = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    if (!r.ok || typeof answer?.ok !== "boolean") throw new Error(`The web app answered with status ${r.status}.`);
    return answer.ok;
  });
