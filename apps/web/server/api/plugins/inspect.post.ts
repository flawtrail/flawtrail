import { imageType } from "@flawtrail/plugin-kit/package";
import { z } from "zod";
import { openVersion } from "../../utils/plugins/active";
import { openChoice } from "../../utils/plugins/catalog";
import { choiceSchema } from "../../utils/plugins/choice";
import { describePlugin, findPlugin, newlyAsked } from "../../utils/plugins/manage";

// What a plugin is and asks for, before anything is installed. Stores nothing.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  await throttle(event, `plugin-inspect:${user.id}`, { limit: 60, windowMs: 60_000, lockMs: 60_000 });
  const { choice } = await readValid(event, z.object({ choice: choiceSchema }));
  const file = await openChoice(choice);
  const installed = await findPlugin(file.package.manifest.id);
  const before = installed?.version ? openVersion(installed.version) : null;
  return {
    // Nothing is stored yet, so there is no address for the pictures.
    ...describePlugin(file.package, file.sha256, Object.fromEntries(Object.entries(file.package.images).map(([path, data]) => [path, `data:${imageType(Buffer.from(data, "base64"))};base64,${data}`]))),
    source: file.source,
    repository: file.repository,
    trust: file.trust,
    replaces: installed?.version?.version ?? null,
    fresh: newlyAsked(file.package.manifest, before?.manifest ?? null),
  };
});
