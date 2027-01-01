import { flawtrail, type ViewContext } from "@flawtrail/plugin-kit/view";
import en from "./en.json";
import nb from "./nb.json";

export const context: ViewContext = await flawtrail.ready;
const words = /^(nb|no|nn)\b/.test(context.language) ? nb : en;
export function t(key: keyof typeof en, title = "") { return words[key].replace("{{title}}", () => title); }
export const errorMessage = (e: unknown) => e instanceof Error ? e.message : String(e);
export const records = <T,>(operation: Parameters<typeof flawtrail.documents>[1], options?: Parameters<typeof flawtrail.documents>[2]) =>
  flawtrail.documents<T>("default", operation, options);
export type Owner = { kind: "customer" | "engagement" | "finding"; id: string };
export type Card = { id: string; title: string; owner: Owner; engagementId: string | null; author: string; revision: number; finding?: string; updatedAt: string };
export type Place = Owner & { name: string; customerId?: string; writable: boolean };
export type Gallery = { items: Card[]; more: boolean; canCreate: boolean; places: Place[]; at: { owner: Owner; writable: boolean; label: string } | null };
