import { pluginHost } from "./plugins/host";
import { count } from "@flawtrail/db";

// What is only checked while it is used (plugins/service-checks.ts), and has no state on
// the status page otherwise.

export const spellingServer = () => process.env.LANGUAGETOOL_URL?.trim().replace(/\/+$/, "");

/** Without a plugin that is on, nobody needs the host. */
export const checksPlugins = async () => !!pluginHost() && (await count(db.Plugin.where({ enabled: true }))) > 0;
