import { z } from "zod";
import { activePlugins } from "../../../utils/plugins/active";
import { canRead, openPlace, placeInput } from "../../../utils/plugins/place";
import { PluginError, runPlugin } from "../../../utils/plugins/run";

// What plugins have to say before a finding goes to QA or a report is
// delivered. Advice only: it never stops anyone, also when a check fails.
const query = z.object({ at: z.enum(["qa", "delivery"]), findingId: z.string().max(64).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement } = await requireEngagement(event, id, "full");
  const { at, findingId } = queryValid(event, query);
  if (engagement.pluginsExcluded) return [];
  const place = await openPlace(user, { engagementId: id, findingId });
  if (place.engagement?.engagement.id !== id) notFound("That finding");
  await throttle(event, `plugin-checks:${user.id}`, { limit: 60, windowMs: 60_000, lockMs: 30_000 });
  const checks = (await activePlugins()).filter((p) => canRead(p, place)).flatMap((plugin) => plugin.package.manifest.checks.filter((c) => c.at === at).map((check) => ({ plugin, check })));
  const done = await Promise.all(
    checks.map(async ({ plugin, check }) => {
      const about = { plugin: plugin.id, name: plugin.package.manifest.name, label: check.label };
      try {
        const { engagementId, findingId: finding } = placeInput(place);
        return { ...about, error: "", messages: await runPlugin(plugin, { kind: "check", name: check.id, input: { engagementId: engagementId!, findingId: finding }, person: user, event }) };
      } catch (e) {
        if (e instanceof PluginError) return { ...about, error: e.message, messages: [] };
        throw e;
      }
    }),
  );
  return done.filter((d) => d.error || d.messages.length);
});
