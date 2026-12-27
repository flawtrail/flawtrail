/** Which plugins have a newer version, for whoever can get it. Never holds up the page. */
export function usePluginUpdates() {
  const { can } = useMe();
  const { data, refresh } = useFetch<{ id: string; version: string }[]>("/api/plugins/updates", { key: "plugin-updates", lazy: true, server: false, immediate: can("plugins.manage"), default: () => [] });
  const count = computed(() => data.value.length);
  return { count, refresh, /** Read after the number. */ label: computed(() => $t(count.value === 1 ? "app.menu.pluginUpdate" : "app.menu.pluginUpdates")) };
}
