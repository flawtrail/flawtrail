import type { ComponentArg, FieldDefinition } from "@flawtrail/core";

// What the Components page lists: the organisation's own components, those of
// its themes and the built-in ones, in one shape.

/** A component of the organisation, as the list gets it. */
export interface OwnComponent {
  id: string;
  name: string;
  label: string;
  description: string;
  icon: string;
  inline: boolean;
  enabled: boolean;
  args: ComponentArg[];
  /** The plugin it comes with, while that is installed. */
  plugin: string | null;
  usedIn: number;
  updatedAt: string;
}

/** The components of one theme, as the list gets them. */
export interface ThemeOfComponents {
  id: string;
  name: string;
  /** false: nobody has published the theme yet, and these are its draft's. */
  published: boolean;
  components: { name: string; tag: string; label: string; description: string; icon: string; inline: boolean; args: ComponentArg[]; overrides: boolean }[];
}

export type ComponentKind = "block" | "inline" | "override";
export interface LibraryEntry {
  /** Its own among all of them, also in the address of the page. */
  key: string;
  source: "own" | "theme" | "builtin";
  /** What a report calls it. */
  tag: string;
  label: string;
  description: string;
  icon: string;
  inline: boolean;
  args: ComponentArg[];
  kind: ComponentKind;
  own?: OwnComponent;
  theme?: Pick<ThemeOfComponents, "id" | "name" | "published"> & { component: string };
}

export const ownEntry = (c: OwnComponent, icon: string): LibraryEntry => ({
  key: c.id,
  source: "own",
  tag: c.name,
  label: c.label,
  description: c.description,
  icon,
  inline: c.inline,
  args: c.args,
  kind: c.inline ? "inline" : "block",
  own: c,
});

export const themeEntries = (t: ThemeOfComponents): LibraryEntry[] =>
  t.components.map((c) => ({
    key: `${t.id}/${c.name}`,
    source: "theme",
    tag: c.tag,
    label: c.label,
    description: c.description,
    icon: c.icon,
    inline: c.inline,
    args: c.args,
    kind: c.overrides ? "override" : c.inline ? "inline" : "block",
    theme: { id: t.id, name: t.name, published: t.published, component: c.name },
  }));

export function findEntries(list: readonly LibraryEntry[], search: string, kind: ComponentKind | ""): LibraryEntry[] {
  const q = search.trim().toLowerCase();
  return list.filter((c) => (!kind || c.kind === kind) && (!q || [c.tag, c.label, c.description, c.theme?.name ?? ""].some((part) => part.toLowerCase().includes(q))));
}

/** Something in every field of an engagement, for components that show them. */
export const sampleFieldValues = (fields: readonly FieldDefinition[]) =>
  Object.fromEntries(
    fields.map((f) => [f.key, f.type === "number" ? 42 : f.type === "date" ? new Date().toISOString().slice(0, 10) : f.type === "select" ? (f.options[0] ?? "") : f.type === "boolean" ? true : f.label]),
  );

/** What a component with this name is called in a report. */
export const componentTag = (label: string) =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

/** The name, with a number behind it when another component has it. */
export function freeLabel(label: string, taken: (tag: string) => boolean): string {
  let free = label;
  for (let n = 2; taken(componentTag(free)); n++) free = `${label} ${n}`;
  return free;
}
