import { CHECK_EVERY_MS } from "@flawtrail/core";
import { checksPlugins, spellingServer } from "../utils/checked";
import { checkPluginHost } from "../utils/plugins/host";
import { checkFiles, checkHttp, recordCheck, sql } from "@flawtrail/db";

// What the web app depends on, checked once a minute for Settings → Status.
export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return;
  async function check() {
    await recordCheck(db, "database", () => db.run(sql`SELECT 1`));
    await recordCheck(db, "storage", checkFiles);
    const spelling = spellingServer();
    if (await checksPlugins()) await recordCheck(db, "plugins", checkPluginHost);
    if (spelling) await recordCheck(db, "spelling", () => checkHttp(`${spelling}/v2/healthcheck`));
  }
  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  void check();
  nitro.hooks.hook("close", () => clearInterval(timer));
});
