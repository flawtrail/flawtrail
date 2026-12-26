import { TRUST_LEVELS } from "@flawtrail/plugin-kit/catalog";
import { catalogConfig, currentCatalog, newest, offers, trustLevel, updateFor } from "../../utils/plugins/catalog";
import { folderPlugins, pluginFolder } from "../../utils/plugins/folder";
import { pluginHost } from "../../utils/plugins/host";
import { installedRow } from "../../utils/plugins/manage";
import { repositories } from "../../utils/plugins/repositories";

// Settings → Plugins: what is installed, what can be, where it comes from, and the rules.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const org = await orgSettings();
  const [rows, available, list, catalog, host, folder, repos] = await Promise.all([
    prisma.plugin.findMany({ include: { version: true }, orderBy: { id: "asc" } }),
    offers(org),
    prisma.pluginCatalog.findUnique({ where: { id: "catalog" } }),
    currentCatalog(),
    prisma.serviceCheck.findFirst({ where: { service: "plugins" }, orderBy: { at: "desc" }, select: { ok: true, error: true } }),
    folderPlugins(),
    repositories(),
  ]);
  const config = catalogConfig();
  return {
    policy: { enabled: org.pluginsEnabled, trust: trustLevel(org), files: org.pluginFiles, repositories: org.pluginRepositories },
    trustLevels: TRUST_LEVELS,
    installed: rows.map((p) => {
      const row = installedRow(p);
      return { ...row, update: updateFor(row, available) };
    }),
    available: available.map((o) => ({ ...o, newest: newest(o) })),
    catalog: { configured: !!config, name: catalog?.name ?? "", host: config ? (URL.parse(config.url)?.host ?? "") : "", fetchedAt: list?.fetchedAt?.toISOString() ?? null, error: config ? (list?.error ?? "") : "" },
    folder: pluginFolder() ? { path: pluginFolder()!, plugins: folder.plugins.length, problems: folder.problems } : null,
    repositories: repos.map((r) => ({
      id: r.id, url: r.url, commit: r.commit, plugins: r.plugins.length, problems: r.problems, error: r.error, fetchedAt: r.fetchedAt?.toISOString() ?? null,
      installed: rows.filter((p) => p.version?.repository === r.url).length,
    })),
    host: { configured: !!pluginHost(), problem: host && !host.ok ? host.error : "" },
  };
});
