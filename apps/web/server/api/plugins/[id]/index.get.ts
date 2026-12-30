import { isSecret } from "@flawtrail/plugin-kit";
import { openVersion } from "../../../utils/plugins/active";
import { laterVersion, offers, updateFor } from "../../../utils/plugins/catalog";
import { fromEnvironment } from "../../../utils/plugins/environment";
import { keyFacts } from "../../../utils/plugins/keys";
import { describePlugin, findPlugin, hookAddress, installedRow, storedImages } from "../../../utils/plugins/manage";

// One installed plugin: what it is, its settings, versions and addresses.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const p = await findPlugin(param(event));
  if (!p) notFound("That plugin");
  const pkg = p.version && openVersion(p.version);
  const versions = await db.PluginVersion.where({ pluginId: p.id }).orderBy((p) => p.createdAt.desc()).select("id", "version", "sha256", "source", "trust", "createdAt").all();
  const secrets = p.secrets as Record<string, string>;
  const row = installedRow(p);
  const available = await offers(await orgSettings());
  return {
    ...row,
    update: updateFor(row, available),
    waiting: laterVersion(row, available),
    about: pkg ? describePlugin(pkg, p.version!.sha256, storedImages(p.id, p.versionId!, pkg.images)) : null,
    fields: pkg?.manifest.settings ?? [],
    /** Its pages of its own in Settings. */
    screens: (pkg?.manifest.views ?? []).filter((v) => v.place === "settings").map(({ id, title, about }) => ({ id, title, about: about ?? "" })),
    settings: p.settings as Record<string, string | number | boolean | null>,
    /** The end of each secret that is set. */
    secrets: Object.fromEntries((pkg?.manifest.settings ?? []).filter((s) => isSecret(s) && secrets[s.key]).map((s) => [s.key, maskSecret(secrets[s.key])])),
    /** Which are in the server's environment, by the name they have there. They count while nobody has typed one. */
    environment: pkg ? fromEnvironment(pkg.manifest, p.version).names : {},
    /** What others may know of its keys, and when they were made. Also of those that the version in use has no setting for. */
    keys: Object.fromEntries(await Promise.all(Object.entries(p.keys as Record<string, string>).map(async ([key, stored]) => [key, await keyFacts(stored)] as const))),
    hooks: (pkg?.manifest.hooks ?? []).map((h) => ({ id: h.id, label: h.label, help: h.help ?? "", methods: h.methods, address: hookAddress(p, h.id) })),
    versions: versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString(), current: v.id === p.versionId })),
    installedAt: p.createdAt.toISOString(),
  };
});
