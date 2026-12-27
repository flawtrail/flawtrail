import type { PluginDefinition } from "@flawtrail/plugin-kit";
import type { Importer } from "../issues.ts";
import { readFile } from "./findings.ts";
import { checkedFormat, type Format, idFor, keyOf, plain, PREFIX } from "./format.ts";

// The formats in the plugin's storage, and importing with them. Flawtrail lets
// only whoever manages plugins change them, and writes it in the audit log.

type Calls = NonNullable<PluginDefinition["calls"]>;
type Context = Parameters<Calls[string]>[1];

export interface Kept {
  id: string;
  format: Format;
}

const all = async ({ storage }: Context): Promise<Kept[]> =>
  (await storage.list<Format>(`${PREFIX}:`)).map(({ key, value }) => ({ id: key.slice(PREFIX.length + 1), format: value })).sort((a, b) => a.format.label.localeCompare(b.format.label));

const idIn = (input: unknown): string | null => {
  const id = (input as { id?: unknown } | null)?.id;
  return typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id) ? id : null;
};
const gone = () => new Error("Somebody deleted this format. Go back to the list to see what is there now.");

export const calls: Calls = {
  listFormats: (_, flawtrail) => all(flawtrail),

  /** Without an id it is a new one. Gives the id. */
  async saveFormat({ input }, flawtrail) {
    const format = checkedFormat((input as { format?: unknown } | null)?.format);
    const kept = await all(flawtrail);
    const id = idIn(input) ?? idFor(format.label, kept.map((k) => k.id));
    if (idIn(input) && !kept.some((k) => k.id === id)) throw gone();
    if (kept.some((k) => k.id !== id && plain(k.format.label) === plain(format.label))) throw new Error(`There is a format with the name “${format.label}” already. Give this one another name.`);
    await flawtrail.storage.set(keyOf(id), { ...format });
    return id;
  },

  async switchFormat({ input }, flawtrail) {
    const id = idIn(input);
    const format = id && (await flawtrail.storage.get<Format>(keyOf(id)));
    if (!format) throw gone();
    await flawtrail.storage.set(keyOf(id), { ...format, off: (input as { off?: unknown }).off === true });
    return null;
  },

  async deleteFormat({ input }, flawtrail) {
    const id = idIn(input);
    if (id) await flawtrail.storage.delete(keyOf(id));
    return null;
  },
};

export const csv: Importer = async ({ text, format: id, includeInformational }, flawtrail) => {
  const format = id && (await flawtrail.storage.get<Format>(keyOf(id)));
  if (!format) throw new Error("This format isn't there any more. Choose another scanner.");
  return readFile(text, checkedFormat(format), id, includeInformational);
};
