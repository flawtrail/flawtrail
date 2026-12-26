import type { InternalApi } from "nitropack/types";

export type PluginCheck = InternalApi["/api/engagements/:id/plugin-checks"]["get"][number];

/** Runs the checks plugins have for one moment. Without any, nothing is asked. */
export function usePluginChecks(at: "qa" | "delivery", engagementId: () => string) {
  const { plugins } = usePlugins();
  const checks = ref<PluginCheck[]>([]);
  const loading = ref(false);
  const any = computed(() => plugins.value.some((p) => p.checks.some((c) => c.at === at)));
  async function run(findingId?: string): Promise<PluginCheck[]> {
    checks.value = [];
    if (!any.value) return [];
    loading.value = true;
    try {
      checks.value = await $fetch<PluginCheck[]>(`/api/engagements/${engagementId()}/plugin-checks`, { query: { at, findingId } });
    } catch {
      // Advice that didn't come must not get in the way.
      checks.value = [];
    } finally {
      loading.value = false;
    }
    return checks.value;
  }
  return { checks, loading, run };
}
