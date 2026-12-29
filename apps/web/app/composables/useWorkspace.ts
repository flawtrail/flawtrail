import type { CustomComponentSource } from "@flawtrail/renderer/custom";
import { searchVariants, type DocNode, type FieldDefinition, type SlaDays } from "@flawtrail/core";

export interface WorkspaceData {
  components: (CustomComponentSource & { id: string; enabled: boolean })[];
  fields: (FieldDefinition & { id: string; entity: "engagement" | "finding" | "system" })[];
  themes: { id: string; name: string; description: string; isDefault: boolean; latestVersionId: string | null; asks: string[] }[];
  snippets: { id: string; name: string; description: string; content: DocNode; tags: string[] }[];
  /** Finding templates (only for people who write findings). */
  templates: { id: string; title: string; category: string; severity: string }[];
  /** Groups of search terms that mean the same. */
  synonyms: string[][];
  systems: { id: string; key: string; name: string; criticality: string; customerId: string | null }[];
  /** Who the organisation tests for, besides itself. */
  customers: { id: string; key: string; name: string; themeId: string | null }[];
  /** Only for the security team. */
  people: { id: string; name: string; title: string; kind: string; role: { key: string; name: string }; vendor: string | null; /** The only customers they work for; null: everyone. */ customers: string[] | null }[];
  agents: { id: string; name: string }[];
  sla: SlaDays;
  riskAcceptanceMaxDays: number;
  /** Which words in a text say that something is still to be written. Empty for those who don't write. */
  todoWords: string[];
}

/** How long the lists are taken as they are. Then the next page that needs them asks again, for what colleagues and agents changed. */
const FRESH = 60_000;

/** Library data shared by every editing view; fetched once, refreshed after library edits and now and then. */
export function useWorkspace() {
  const data = useState<WorkspaceData | null>("workspace", () => null);
  const loading = useState("workspace-loading", () => false);
  const since = useState<number | null>("workspace-since", () => null);

  async function load(force = false) {
    if (data.value && !force) {
      if (import.meta.client) {
        since.value ??= Date.now();
        // Nobody waits for it, and what is there still works without it.
        if (Date.now() - since.value > FRESH && !loading.value) void fetchAgain();
      }
      return data.value;
    }
    loading.value = true;
    try {
      const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
      data.value = await $fetch<WorkspaceData>("/api/workspace", { headers });
      if (import.meta.client) since.value = Date.now();
    } catch (e) {
      if (data.value) sayStale(e as { statusCode?: number });
      // After a change it is only brought up to date. Whoever needs it later asks again.
      else if (!force) throw pageError(e as { statusCode?: number });
    } finally {
      loading.value = false;
    }
    return data.value;
  }
  async function fetchAgain() {
    since.value = Date.now();
    const was = data.value;
    const now = await $fetch<WorkspaceData>("/api/workspace").catch(() => null);
    // Somebody's own change came in meanwhile, and that is newer.
    if (now && data.value === was && JSON.stringify(now) !== JSON.stringify(was)) data.value = now;
  }

  /** A search and its synonym variants, for lists that are filtered in the browser. */
  const searchTerms = (q: string) => searchVariants(q, data.value?.synonyms ?? []);
  return { data, load, loading, searchTerms };
}
