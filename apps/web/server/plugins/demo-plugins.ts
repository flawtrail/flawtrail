import { demoOn } from "@flawtrail/db";
import { installDemoPlugins } from "../utils/plugins/demo";

// A demo is emptied again and again, and its plugins with it. They are back soon after.
const EVERY_MS = 10_000;

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender || !demoOn()) return;
  let busy = false;
  const install = async () => {
    if (busy) return;
    busy = true;
    await installDemoPlugins().catch((e) => console.error("[demo] Could not install the plugins. Trying again soon.", e));
    busy = false;
  };
  void install();
  const timer = setInterval(install, EVERY_MS);
  nitro.hooks.hook("close", () => clearInterval(timer));
});
