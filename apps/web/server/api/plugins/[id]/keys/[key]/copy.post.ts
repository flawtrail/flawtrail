import { writeKeyFile } from "@flawtrail/plugin-kit/keys";
import { requireKeys } from "../../../../../utils/plugins/key-route";
import { copyKeys } from "../../../../../utils/plugins/keys";

// A copy of the private keys, for a password manager. A POST, because it is written down who took one.
export default defineEventHandler(async (event) => {
  const { plugin, name, setting, done } = await requireKeys(event);
  let file: string;
  try {
    file = writeKeyFile(name, await copyKeys(plugin, setting.key));
  } catch {
    throw sayError(409, "plugin.keysUnread");
  }
  await recordActivity(event, { ...done, action: "copied_plugin_keys" });
  setHeader(event, "Cache-Control", "no-store");
  return { name: `${plugin.id}-${setting.key}.json`, file };
});
