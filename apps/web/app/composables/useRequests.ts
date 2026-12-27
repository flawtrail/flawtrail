import type { InternalApi } from "nitropack/types";

// What agents want a plugin to do that needs a person's yes, and what people
// start themselves with the same tools. Both are read in one window
// (RequestDialog.vue).

export type AskedRow = InternalApi["/api/requests"]["get"][number];
export type ToRead = InternalApi["/api/requests/:id"]["get"];

/** An agent's request, or one of a plugin's tools with something filled in. */
export type Reading = { request: string } | { plugin: string; tool: string; input: Record<string, unknown> };
/** What the window shows. Only ever set in the browser. */
export const reading = shallowRef<{ what: Reading; done: (decided: boolean) => void } | null>(null);

/** Opens the window. Resolves when it closes, with whether it was decided, by them or by somebody else meanwhile. */
export function readFirst(what: Reading): Promise<boolean> {
  if (reading.value) throw new Error("That window is open already.");
  return new Promise((done) => (reading.value = { what, done }));
}
export const askedButton = (a: Pick<AskedRow, "button">) => (a.button ? `Read and ${a.button.charAt(0).toLowerCase()}${a.button.slice(1)}` : "Read and decide");

/** What waits at one finding or engagement. Asked for in the browser, and only when a plugin has such tools. */
export function useAsked(at: () => { finding?: string; engagement?: string }) {
  const { plugins } = usePlugins();
  const asked = ref<AskedRow[]>([]);
  const { load: ask } = usePluginAnswer(() => $fetch<AskedRow[]>("/api/requests", { query: at() }), asked as Ref<AskedRow[] | undefined>);
  async function load() {
    const { finding, engagement } = at();
    if ((finding || engagement) && plugins.value.some((p) => p.asks)) await ask();
    else asked.value = [];
  }
  onMounted(load);
  watch(at, load, { deep: true });
  return { asked, load };
}

/** The numbers beside plugins' screens in the menu. */
export function usePluginCounts() {
  const { views } = usePlugins();
  const counts = useState<Record<string, number>>("plugin-counts", () => ({}));
  const at = useState("plugin-counts-at", () => 0);
  /** `age`: only when the numbers are older than this. */
  async function load(age = 0) {
    if (import.meta.server || Date.now() - at.value < age) return;
    const counted = views("sidebar").filter((v) => v.view.count);
    if (!counted.length) return;
    at.value = Date.now();
    await Promise.all(
      counted.map(async ({ plugin, view }) => {
        // Without a number the menu just shows the name.
        const r = await runPlugin<{ value: unknown }>(plugin.id, "call", view.count!, {}).catch(() => null);
        counts.value = { ...counts.value, [`${plugin.id}/${view.id}`]: Math.max(0, Math.trunc(Number(r?.value) || 0)) };
      }),
    );
  }
  return { counts, load };
}
