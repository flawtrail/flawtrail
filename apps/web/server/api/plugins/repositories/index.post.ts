import { z } from "zod";
import { addRepository, repositoryProblem } from "../../../utils/plugins/repositories";

// Add a git repository to get plugins from. Nobody checks what is in it, so
// the organisation has to allow it, and whoever adds one has to say they know.
const body = z.object({ url: z.string().trim().min(1).max(500), untrusted: z.literal(true, { error: "Confirm that you know nobody reviews this repository." }) });

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const { url } = await readValid(event, body);
  if (!(await orgSettings()).pluginRepositories) throw createError({ statusCode: 403, statusMessage: "Your organisation doesn't allow untrusted repositories. An administrator can allow them under Rules." });
  await throttle(event, `plugin-repository:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  try {
    const r = await addRepository(url, user.id);
    await recordActivity(event, { actor: user, action: "added_plugin_repository", entityType: "plugin", entityId: r.id, metadata: { name: r.url, commit: r.commit } });
    return { id: r.id, url: r.url, plugins: (r.plugins as unknown[]).length };
  } catch (e) {
    const problem = repositoryProblem(e);
    if (problem) throw createError({ statusCode: 422, statusMessage: problem.slice(0, 300) });
    throw e;
  }
});
