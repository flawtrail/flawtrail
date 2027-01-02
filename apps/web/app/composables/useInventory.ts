import { providerName } from "@flawtrail/core/inventory";
import { toast } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";
import type { InjectionKey } from "vue";
import type { ListQuery } from "~/utils/inventory";

// What the list, the page of an asset and the tree beside them share. The page around them (pages/inventory.vue) loads it
// once per customer, so that going from a list to a host and back changes only the part in the middle.

export type InventorySide = InternalApi["/api/inventory"]["get"];
export type NetNode = InternalApi["/api/inventory/networks"]["get"]["items"][number];
/** Its name is empty when it comes with Flawtrail. */
export type SavedView = InternalApi["/api/inventory/views"]["get"]["items"][number];
export type AssetRow = InternalApi["/api/inventory/assets"]["get"]["items"][number];
export type AssetDetail = NonNullable<InternalApi["/api/inventory/assets/:id"]["get"]["asset"]>;
export type AssetFact = AssetDetail["facts"][number];
export type AssetService = AssetDetail["services"][number];
export type ReviewPage = InternalApi["/api/inventory/review"]["get"];
export type ReviewGroup = ReviewPage["groups"][number];
export type Question = ReviewGroup["items"][number];
export type SourceOnPage = InternalApi["/api/inventory/sources"]["get"]["items"][number];
export type RunOnPage = SourceOnPage["runs"][number];
export type ChangeOnPage = InternalApi["/api/inventory/assets/:id/history"]["get"]["items"][number];
export interface Inventory {
  side: Ref<InventorySide>;
  /** Whose it is: an id, or "own". Null when there is no inventory they can see. */
  customer: Ref<string | null>;
  views: Ref<SavedView[]>;
  /** After something was added, changed or deleted. */
  refresh: () => Promise<void>;
  /** The networks under those that are open, by "<space> <network>". */
  children: Ref<Record<string, NetNode[]>>;
  toggle: (space: string, net: string) => Promise<void>;
  opened: Ref<Set<string>>;
  /** What is chosen in the tree: what the list is about, also while one asset from it is on the page. */
  chosen: Ref<ListQuery>;
  /** A list says whose it is, for when somebody comes back to it from another customer's. */
  opens: (q: ListQuery) => Promise<void>;
  /** The page of an asset says whose it is and where, for when somebody came straight there. */
  stands: (at: { id: string; customer: string; key: string; type: string; space: string | null; registered: string; provider: string; region: string }) => Promise<void>;
}
const KEY: InjectionKey<Inventory> = Symbol("inventory");
export const provideInventory = (inventory: Inventory) => provide(KEY, inventory);
export function useInventory(): Inventory {
  const found = inject(KEY);
  if (!found) throw new Error("This belongs on a page of the asset inventory."); // stays English: for whoever writes the page
  return found;
}

/** The list as somebody left it, for when they come back from an asset. */
export const useLastList = () => useState<{ customer: string | null; query: ListQuery; scroll: number; chosen: string[] } | null>("inventory-list", () => null);

export const viewName = (v: Pick<SavedView, "id" | "name">): string => v.name || (v.id === "exposed" || v.id === "unassigned" || v.id === "changed" ? $t(`inventory.views.${v.id}`) : v.id);

/** What somebody may do with a saved view, wherever it is shown. Those that come with Flawtrail stay as they are. */
export function useSavedViews() {
  const { side, refresh } = useInventory();
  const route = useRoute();
  async function remove(v: SavedView) {
    try {
      await api(`/api/inventory/views/${v.id}`, { method: "DELETE" });
    } catch {
      return; // Said already.
    }
    toast.success($t("inventory.views.deleted"), { description: v.name });
    // Its filters stay: only its name is gone.
    if (route.query.view === v.id) await navigateTo({ path: route.path, query: { ...route.query, view: undefined } }, { replace: true });
    await refresh();
  }
  return { mayChange: (v: SavedView): boolean => !!v.name && (v.mine || side.value.may.manage), remove };
}

/** A saved view opens as the filters that it stands for, so that they can be seen and changed. */
export function viewPath(v: Pick<SavedView, "id" | "query">, customer: string | null): string {
  const { kind, ...rest } = v.query;
  const tab = LIST_TABS.find((t) => t in KIND_OF && KIND_OF[t as keyof typeof KIND_OF] === kind);
  return listPath({ customer: customer ?? undefined, view: v.id, ...(tab && tab !== "hosts" && { tab }), ...rest });
}

/** What a part of the inventory is called: 10.42.0.0/16, Amazon AWS, aster.example. Empty for all of it. */
export function placeName(q: ListQuery, side: InventorySide): string {
  if (q.net) return q.net;
  if (q.registered) return q.registered;
  if (q.provider) return [q.provider === "none" ? $t("inventory.side.noHost") : providerName(q.provider), q.region === "none" ? "" : q.region].filter(Boolean).join(", ");
  if (q.space) return side.overview?.spaces.find((s) => s.id === q.space)?.name ?? (side.overview?.public.id === q.space ? $t("inventory.side.public") : "");
  return "";
}
