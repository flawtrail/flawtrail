import { PLUGIN_PAUSES, signToken, type Row } from "@flawtrail/db";

// Starts plugins for events and schedules. The web app runs them, since it
// answers their calls; this only says which job, with a token good for that
// one job.

/** A little longer than a plugin may take. */
const TIMEOUT_MS = 150_000;

/** The pause after a failed attempt. */
export const pluginPause = (attempt: number) => PLUGIN_PAUSES[Math.min(attempt, PLUGIN_PAUSES.length) - 1]!;

/** One attempt. Throws when it should be tried again. */
export async function startPlugin(origin: string, job: Pick<Row<"Job">, "id">): Promise<object> {
  const r = await fetch(`${origin}/api/plugins/jobs/${encodeURIComponent(job.id)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${signToken(`plugin-job:${job.id}`, TIMEOUT_MS)}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  const answer = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; again?: boolean } | null;
  if (!r.ok || !answer) throw new Error(`The web app answered with status ${r.status}.`);
  if (answer.again) throw new Error(answer.error || "The plugin failed.");
  return answer;
}
