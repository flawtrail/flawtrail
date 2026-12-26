import { CHECK_EVERY_MS } from "@flawtrail/core";
import { checksPlugins, spellingServer } from "../utils/checked";
import { checkPluginHost } from "../utils/plugins/host";
import { checkFiles, checkHttp, recordCheck } from "@flawtrail/db";

// What the web app depends on, checked once a minute for Settings → Status.
export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return;
  async function check() {
    await recordCheck(prisma, "database", () => prisma.$queryRaw`SELECT 1`);
    await recordCheck(prisma, "storage", checkFiles);
    const spelling = spellingServer();
    if (await checksPlugins()) await recordCheck(prisma, "plugins", checkPluginHost);
    if (spelling) await recordCheck(prisma, "spelling", () => checkHttp(`${spelling}/v2/healthcheck`));
  }
  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  void check();
  nitro.hooks.hook("close", () => clearInterval(timer));
});
