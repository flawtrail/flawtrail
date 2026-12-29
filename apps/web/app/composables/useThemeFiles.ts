import type { ThemeIssue } from "@flawtrail/renderer";
import type { ThemeTokens } from "@flawtrail/core";

export type ThemeFiles = ReturnType<typeof useThemeFiles>;

/**
 * The files of the theme that is being edited, as text. What somebody types into
 * one goes into the draft. A JSON file with mistakes can't, so until they are gone
 * only this has it.
 */
export function useThemeFiles(tokens: Ref<ThemeTokens>) {
  const typed = ref<Record<string, string>>({});
  const files = computed(() => (tokens.value.code ? themeFiles(tokens.value.code) : []));

  function read(file: string): string {
    const code = tokens.value.code;
    if (!code) return "";
    const text = typed.value[file];
    return text !== undefined && standsFor(code, file, text) ? text : readThemeFile(code, file);
  }
  function write(file: string, text: string) {
    if (!tokens.value.code) return;
    typed.value = { ...typed.value, [file]: text };
    writeThemeFile(tokens.value.code, file, text);
  }

  /** The JSON files as they are typed: what a step back needs besides the draft. */
  const json = computed({
    get: () => Object.fromEntries(files.value.filter((f) => f.endsWith(".json")).map((f) => [f, read(f)])),
    set: (v) => (typed.value = v),
  });
  const errors = computed<ThemeIssue[]>(() => Object.entries(json.value).flatMap(([file, text]) => jsonErrors(file, text).map((e) => ({ file, ...e }))));
  /** The files with something in them that isn't in the draft. */
  const unsaved = computed(() => [...new Set(errors.value.map((e) => e.file))]);

  return { files, read, write, json, errors, unsaved, forget: () => (typed.value = {}) };
}
