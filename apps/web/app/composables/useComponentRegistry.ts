import type { ThemeTokens } from "@flawtrail/core";
import { reportComponents, type ComponentDef } from "@flawtrail/renderer";

/**
 * Every component a document can use: the built-in ones, the organisation's own
 * and those of the document's theme. Apart from useWorkspace, because it brings
 * the report engine with it and most pages show no documents.
 *
 * `plain`: built-in components that are drawn as they come, whatever the theme makes of them.
 */
export function useComponentRegistry(tokens: MaybeRefOrGetter<ThemeTokens | null | undefined> = null, plain: MaybeRefOrGetter<readonly string[]> = []) {
  const { data } = useWorkspace();
  return computed<ComponentDef[]>(() => reportComponents(toValue(tokens), data.value?.components, { without: toValue(plain) }));
}
