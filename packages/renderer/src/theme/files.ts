import { ownFields, type ThemeTokens } from "@flawtrail/core";
import { jsonLine } from "@flawtrail/plugin-kit/json-line";
import { PackageError } from "@flawtrail/plugin-kit/package";
import { readTheme, writeTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { ThemeFileError, themeFromFiles } from "@flawtrail/plugin-kit/theme-files";
import { themeProblems, type CheckedTheme, type ThemeProblem } from "./shared";

type Files = Record<string, string>;
type Problem = Omit<ThemeProblem, "path">;

export interface CheckedFiles {
  /** Everything wrong that keeps the theme from working. */
  problems: Problem[];
  /** What does nothing: it works without, but whoever wrote it meant something. */
  notes: Problem[];
  /** Its values with everything filled in, and its components from the library. There when a report can be shown with it. */
  checked?: CheckedTheme;
}

/** The same problem with its line in the file, for one that knows which value it is about. */
export function placeProblem(files: Files, { path, ...p }: ThemeProblem): Problem {
  if (p.line || !path || !p.file.endsWith(".json") || !files[p.file]) return p;
  try {
    return { ...p, line: jsonLine(files[p.file]!, path) };
  } catch {
    return p;
  }
}

/** Whether what themeFromFiles read from these files works. What is in assets/ isn't looked at. */
export function checkReadTheme(files: Files, read: Pick<SharedTheme, "tokens" | "components" | "assets">): CheckedFiles {
  const { theme: checked, problems } = themeProblems(read);
  const placed = (p: ThemeProblem) => placeProblem(files, p);
  return { problems: problems.map(placed), notes: checked ? unknownValues(read.tokens, checked.tokens).map(placed) : [], checked };
}

/** Whether these files are a theme that works, by their path in its folder: text as text, what is in assets/ as base64. `theme` is what they are, when they are one. */
export function checkThemeFiles(files: Files): CheckedFiles & { theme?: SharedTheme } {
  let read: ReturnType<typeof themeFromFiles>;
  try {
    read = themeFromFiles(files);
  } catch (e) {
    if (e instanceof ThemeFileError) return { problems: [placeProblem(files, { file: e.file, line: e.line, path: e.path, message: e.message })], notes: [] };
    throw e;
  }
  const { problems, ...found } = checkReadTheme(files, read);
  try {
    return { ...found, problems, theme: readTheme(writeTheme(read)).theme };
  } catch (e) {
    if (!(e instanceof PackageError)) throw e;
    return { ...found, problems: [{ file: "theme.json", message: e.message }, ...problems] };
  }
}

/** Values nobody reads: with a typing error in the name, or of a setting that isn't there. */
function unknownValues(said: Record<string, unknown>, known: ThemeTokens): ThemeProblem[] {
  const out: ThemeProblem[] = [];
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const look = (a: Record<string, unknown>, b: Record<string, unknown>, path: string[]) => {
    for (const [k, v] of Object.entries(a)) {
      if (!Object.hasOwn(b, k)) out.push({ file: "theme.json", path: ["values", ...path, k], message: `There is no value called ${[...path, k].join(".")}. It does nothing.` });
      else if (isObject(v) && isObject(b[k])) look(v, b[k], [...path, k]);
    }
  };
  const { code: _, settings, ...values } = said;
  look(values, known as unknown as Record<string, unknown>, []);
  const own = new Set(ownFields(known.code).map((f) => f.key));
  if (isObject(settings)) for (const k of Object.keys(settings)) if (!own.has(k)) out.push({ file: "theme.json", path: ["values", "settings", k], message: `settings.json has no setting called ${k}. It does nothing.` });
  return out;
}
