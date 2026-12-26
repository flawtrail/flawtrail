<script setup lang="ts">
import type { PluginWidgetId } from "@flawtrail/core";
import type { WidgetResult } from "@flawtrail/plugin-kit";
import { Icon, LoadingText } from "@flawtrail/ui";

// One widget of a plugin on the home page. It stays where it was put, also
// when there is nothing in it now, so the page doesn't jump about.
const props = defineProps<{ id: PluginWidgetId }>();
const { fromPlugin } = useWidgets();
const from = computed(() => fromPlugin(props.id));
const { user } = useMe();

/** What it showed is kept, so it is there at once after coming back to the page or moving the widget. */
const FRESH = 30_000;
const kept = useState<Record<string, { at: number; shown: WidgetResult }>>(`plugin-widgets-${user.value?.id ?? ""}`, () => ({}));
const shown = computed({
  get: () => kept.value[props.id]?.shown,
  set: (now) => now !== undefined && (kept.value = { ...kept.value, [props.id]: { at: Date.now(), shown: now } }),
});
const { error, loading, load } = usePluginAnswer(async () => {
  if (!from.value) throw new Error("The plugin this is from isn't there any more.");
  // "Nothing to show" comes as an empty reply, which isn't the same as no reply yet.
  return (await runPlugin<WidgetResult | undefined>(from.value.plugin.id, "widget", from.value.widget.id, {})) ?? null;
}, shown);
onMounted(() => Date.now() - (kept.value[props.id]?.at ?? 0) > FRESH && load());
const headingId = useId();
</script>

<template>
  <section class="sk-card overflow-hidden p-5" :aria-labelledby="headingId" :aria-busy="loading">
    <div class="mb-3 flex items-center gap-2">
      <PluginIcon v-if="from?.plugin.iconImage" :plugin="from.plugin" :size="20" :title="`From ${pluginOrigin(from.plugin)}`" />
      <h2 :id="headingId" class="sk-card-title min-w-0 [overflow-wrap:anywhere]">{{ from?.widget.title ?? "From a plugin" }}</h2>
      <PluginTrust v-if="from?.plugin.repository" trust="untrusted" :title="`From ${pluginOrigin(from.plugin)}`" />
      <Icon v-else-if="from && !from.plugin.iconImage" name="blocks" :size="13" class="text-faint" :title="`From ${pluginOrigin(from.plugin)}`" />
      <PluginLink v-if="shown?.href" :href="shown.href" class="ml-auto shrink-0 text-[0.78rem] font-medium">View all</PluginLink>
    </div>
    <p v-if="error" class="text-sm text-muted [overflow-wrap:anywhere]">{{ error }} <button type="button" class="font-medium text-accent hover:underline" @click="load">Try again</button></p>
    <LoadingText v-else-if="shown === undefined" class="min-h-24 items-start">Loading…</LoadingText>
    <PluginBlocks v-else-if="shown && (shown.blocks.length || shown.actions.length)" :blocks="shown.blocks" :actions="shown.actions" :plugin="from!.plugin" @changed="load" />
    <p v-else class="text-sm text-muted">There is nothing here now.</p>
  </section>
</template>
