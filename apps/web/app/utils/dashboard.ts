import { WIDGETS, isPluginWidget, type Column, type DashboardLayout, type OwnWidgetId, type WidgetId } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// The home page as somebody arranges it: every change gives a new layout, so
// Cancel only has to forget it.

export type HomePage = Extract<InternalApi["/api/home"]["get"], { layout: unknown }>;
/** What the widgets show, by the widget. Those that aren't on the page aren't in it. */
export type HomeData = HomePage["widgets"];
export type WidgetOf<K extends OwnWidgetId> = NonNullable<HomeData[K]>;

export const columnOf = (layout: DashboardLayout, id: WidgetId): Column => (layout.side.some((w) => w.id === id) ? "side" : "main");

export const removeWidget = (layout: DashboardLayout, id: WidgetId): DashboardLayout => ({ main: layout.main.filter((w) => w.id !== id), side: layout.side.filter((w) => w.id !== id) });

/** Puts a widget somewhere, on the page already or not. `at` counts without the widget itself; left out, it goes last. */
export function placeWidget(layout: DashboardLayout, id: WidgetId, column: Column, at = Infinity): DashboardLayout {
  const rest = removeWidget(layout, id);
  const half = column === "main" && layout.main.some((w) => w.id === id && w.half);
  return { ...rest, [column]: rest[column].toSpliced(at, 0, { id, ...(half && { half }) }) };
}

/** One place up or down. The narrow column follows the wide one, as it does on a phone. */
export function stepWidget(layout: DashboardLayout, id: WidgetId, by: 1 | -1): DashboardLayout {
  const column = columnOf(layout, id);
  const to = layout[column].findIndex((w) => w.id === id) + by;
  if (to >= 0 && to < layout[column].length) return placeWidget(layout, id, column, to);
  if (by > 0 && column === "main") return placeWidget(layout, id, "side", 0);
  if (by < 0 && column === "side") return placeWidget(layout, id, "main");
  return layout;
}

export const resizeWidget = (layout: DashboardLayout, id: WidgetId, half: boolean): DashboardLayout => ({ ...layout, main: layout.main.map((w) => (w.id === id ? { id, ...(half && { half }) } : w)) });

/** Those that only show up while there is something in them. */
export const nothingIn = (id: WidgetId, data: HomeData): boolean => {
  if (isPluginWidget(id)) return false;
  const shown = data[id];
  return !!WIDGETS[id].quiet && Array.isArray(shown) && !shown.length;
};
