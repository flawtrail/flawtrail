import { there } from "@flawtrail/db";
import { pluginHost } from "./host";
import { bundledPlugins } from "./catalog";
import { installPlugin } from "./manage";

// The plugins a demo has (docs/OPERATIONS.md, "A public demo"). They come with
// Flawtrail, and none of them reaches another host. Visitors use them, but can't
// install, set up or remove any.
export const DEMO_PLUGINS: readonly string[] = ["planner", "toolbox", "markdown-export"];

/** Puts back what a new night took away, and the version this Flawtrail comes with after an update. */
export async function installDemoPlugins(): Promise<void> {
  if (!pluginHost() || (await demoIs()) !== "ready") return;
  const inUse = await db.Plugin.where((p) => p.id.in([...DEMO_PLUGINS])).select("enabled").include("version", (p) => p.select("sha256")).all();
  const due = (await bundledPlugins()).filter((b) => DEMO_PLUGINS.includes(b.package.manifest.id) && !inUse.some((p) => p.enabled && p.version?.sha256 === b.sha256));
  if (!due.length) return;
  const by = there(await db.User.where((u) => u.role.some({ key: "admin" })).orderBy((u) => u.createdAt.asc()).select("id").first());
  for (const file of due) await installPlugin({ ...file, source: "bundled", repository: "", trust: "official" }, by.id);
}
