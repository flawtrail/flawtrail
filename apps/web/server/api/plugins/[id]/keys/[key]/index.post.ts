import { z } from "zod";
import { keyHttp, requireKeys } from "../../../../../utils/plugins/key-route";
import { changeKeys } from "../../../../../utils/plugins/keys";

// A new key for encryption, or the keys in a saved copy.
const body = z.object({ file: z.string().max(200_000).nullable() });

export default defineEventHandler(async (event) => {
  const { plugin, setting, done } = await requireKeys(event);
  const { file } = await readValid(event, body);
  await changeKeys(plugin, setting.key, file).catch(keyHttp);
  await recordActivity(event, { ...done, action: "changed_plugin_keys", metadata: { ...done.metadata, how: file ? "copy" : "new" } });
  return { ok: true };
});
