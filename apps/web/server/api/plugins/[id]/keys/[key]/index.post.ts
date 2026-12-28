import { z } from "zod";
import { keyHttp, requireKeys } from "../../../../../utils/plugins/key-route";
import { changeKeys } from "../../../../../utils/plugins/keys";

// A new key for encryption, or the keys in a saved copy.
const body = z.object({ file: z.string().max(200_000).nullable() });

export default defineEventHandler(async (event) => {
  const { id, key, used, done } = await requireKeys(event);
  if (!used) throw sayError(404, "plugin.noKeys");
  const { file } = await readValid(event, body);
  await changeKeys(id, key, file).catch(keyHttp);
  await recordActivity(event, { ...done, action: "changed_plugin_keys", metadata: { ...done.metadata, how: file ? "copy" : "new" } });
  return { ok: true };
});
