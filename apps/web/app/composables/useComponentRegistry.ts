import { BUILTIN_COMPONENTS, type ComponentDef } from "@flawtrail/renderer";
import { buildComponentRegistry } from "@flawtrail/renderer/custom";

/**
 * Every component a document can use: the built-in ones and the organisation's
 * own. Apart from useWorkspace, because it brings the report engine with it and
 * most pages show no documents.
 */
export function useComponentRegistry() {
  const { data } = useWorkspace();
  return computed<ComponentDef[]>(() => buildComponentRegistry(BUILTIN_COMPONENTS, data.value?.components ?? []));
}
