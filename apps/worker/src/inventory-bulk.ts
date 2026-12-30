import { signToken, type Row } from "@flawtrail/db";

// Changes to a great many assets. The web app does them, a part at a time, since only it knows what somebody sees and
// what the filters of a list mean. This asks for one part after the other.

/** A part takes some seconds. The web app gives up on its own after two minutes. */
const TIMEOUT_MS = 150_000;
const TRIES = 5;

async function next(origin: string, id: string): Promise<{ more: boolean; far: object }> {
  const r = await fetch(`${origin}/api/inventory/bulk/${encodeURIComponent(id)}/next`, {
    method: "POST",
    headers: { authorization: `Bearer ${signToken(`inventory-bulk:${id}`, TIMEOUT_MS)}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  const answer = (await r.json().catch(() => null)) as { more?: boolean; far?: object } | null;
  if (!r.ok || typeof answer?.more !== "boolean" || !answer.far) throw new Error(`The web app answered with status ${r.status}.`);
  return { more: answer.more, far: answer.far };
}

/** Until all are changed. How far it is stands in the job, so another attempt goes on from there. */
export async function runInventoryBulk(origin: string, job: Pick<Row<"Job">, "id">, wait = 2000): Promise<object> {
  for (let failed = 0; ; ) {
    try {
      const { more, far } = await next(origin, job.id);
      failed = 0;
      if (!more) return far;
    } catch (e) {
      // The web app starts anew, as when it is updated. That takes some seconds.
      if (++failed === TRIES) throw e;
      await new Promise((r) => setTimeout(r, wait * failed));
    }
  }
}
