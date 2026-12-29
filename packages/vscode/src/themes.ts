import { isAbsolute, relative, sep } from "node:path";

// Which folders are themes. Many projects have a theme.json of their own, and nothing
// in those is any of our business.

/** Whether a theme.json is one of Flawtrail's, also while somebody is in the middle of changing it. */
export function isThemeJson(text: string): boolean {
  if (/"\$schema"\s*:\s*"[^"]*\/theme-kit\/schemas\/theme\.schema\.json"/.test(text)) return true;
  return ["id", "version", "publisher", "license", "values"].every((key) => new RegExp(`"${key}"\\s*:`).test(text));
}

/** The path of a file in a folder, with forward slashes. Undefined when it is somewhere else. */
export function inside(folder: string, path: string): string | undefined {
  const from = relative(folder, path);
  return from === "" || from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from) ? undefined : from.split(sep).join("/");
}

/** The theme that a file belongs to: the nearest one around it. */
export const themeAround = (themes: Iterable<string>, path: string): string | undefined =>
  [...themes].filter((t) => t === path || inside(t, path) !== undefined).sort((a, b) => b.length - a.length)[0];

/** What starts with a dot is an editor's or Git's, and the kit doesn't read it. */
export const isPart = (file: string): boolean => !file.split("/").some((p) => p.startsWith("."));

/** A folder's name for a theme with this name. */
export const folderName = (name: string): string => name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "my-theme";
