import { WIDGETS, isPluginWidget, pluginWidget, type Column, type WidgetGroup, type WidgetId } from "@flawtrail/core";

export interface WidgetAbout {
  group: WidgetGroup;
  label: string;
  about: string;
  icon: string;
  column: Column;
  /** The plugin it is from. */
  plugin?: PluginUi;
}

/** What the widgets of the home page are called and where they go: Flawtrail's own, and those of plugins. */
export function useWidgets() {
  const { plugins } = usePlugins();
  const theirs = computed(() => new Map(plugins.value.flatMap((plugin) => plugin.widgets.map((widget) => [pluginWidget(plugin.id, widget.id), { plugin, widget }] as const))));
  const fromPlugin = (id: WidgetId) => (isPluginWidget(id) ? theirs.value.get(id) : undefined);

  function about(id: WidgetId): WidgetAbout {
    if (!isPluginWidget(id)) return { ...WIDGETS[id], label: $t(`home.widgets.${id}.label`), about: $t(`home.widgets.${id}.about`) };
    const { plugin, widget } = theirs.value.get(id) ?? {};
    return { group: "plugins", label: widget?.title ?? $t("home.edit.fromPlugin"), about: widget?.about ?? "", icon: widget?.icon ?? "blocks", column: widget?.column ?? "side", plugin };
  }
  return { about, fromPlugin };
}
