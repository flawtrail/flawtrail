import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Arg, Component, Own } from "./suggest";

/** What a theme brings along, for completion. A file that somebody is in the middle of changing counts as empty. */
export async function ownOf(folder: string): Promise<Own> {
  const names = async (part: string) => (await readdir(join(folder, part)).catch(() => [])).flatMap((f) => /^([\w-]+)\.vue$/.exec(f)?.[1] ?? []);
  const json = async <T>(file: string): Promise<Partial<T>> => {
    try {
      return (JSON.parse(await readFile(join(folder, file), "utf8")) as T | null) ?? {};
    } catch {
      return {};
    }
  };
  const [components, templates, settings] = await Promise.all([names("components"), names("templates"), json<{ groups: { fields?: Partial<Arg & { type: string }>[] }[] }>("settings.json")]);
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    components: await Promise.all(
      components.map(async (name): Promise<Component> => {
        const { label, description, properties } = await json<{ label: string; description: string; properties: Partial<Arg>[] }>(`components/${name}.json`);
        return { name, label: String(label ?? name), description: String(description ?? ""), args: list<Partial<Arg>>(properties).flatMap(argOf) };
      }),
    ),
    templates,
    settings: list<{ fields?: unknown }>(settings.groups).flatMap((g) => list<Partial<Arg & { type: string }>>(g?.fields).flatMap((f) => argOf({ ...f, kind: f?.type }))),
  };
}

function argOf(a: Partial<Arg> | null): Arg[] {
  if (typeof a?.key !== "string") return [];
  const options = Array.isArray(a.options) ? a.options.filter((o) => typeof o?.value === "string").map((o) => ({ value: o.value, label: String(o.label ?? "") })) : undefined;
  return [{ key: a.key, label: String(a.label ?? a.key), kind: String(a.kind ?? "text"), help: a.help && String(a.help), default: a.default, options }];
}
