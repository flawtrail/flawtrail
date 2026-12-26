<script setup lang="ts">
import type { PanelResult } from "@flawtrail/plugin-kit";
import { Icon } from "@flawtrail/ui";

// One panel of a plugin, beside a finding or an engagement, with what agents
// ask to do with it here. It stays away when there is nothing to show.
const props = withDefaults(defineProps<{ plugin: PluginUi; /** A plugin without one still shows what agents ask for. */ panel?: PluginUi["panels"][number]; place: PluginPlace; asked?: AskedRow[] }>(), { panel: undefined, asked: () => [] });
const emit = defineEmits<{ changed: [] }>();

const data = ref<PanelResult>();
const { error, loading, load } = usePluginAnswer(() => runPlugin<PanelResult>(props.plugin.id, "panel", props.panel!.id, props.place), data);
const look = () => (props.panel ? load() : undefined);
onMounted(look);
watch(() => [props.place.engagementId, props.place.findingId], () => {
  data.value = undefined;
  void look();
});
defineExpose({ load });

function changed() {
  emit("changed");
  void look();
}
const headingId = useId();
</script>

<template>
  <section v-if="data || error || asked.length" :aria-labelledby="headingId" :aria-busy="loading" class="border-t border-line py-4">
    <div class="mb-2 flex items-center gap-2">
      <PluginIcon v-if="plugin.iconImage" :plugin="plugin" :size="20" :title="`From ${pluginOrigin(plugin)}`" />
      <h2 :id="headingId" class="min-w-0 flex-1 text-[0.8125rem] font-semibold text-ink">{{ panel?.title ?? plugin.name }}</h2>
      <PluginTrust v-if="plugin.repository" trust="untrusted" :title="`From ${pluginOrigin(plugin)}`" />
      <Icon v-else-if="!plugin.iconImage" name="blocks" :size="13" class="text-faint" :title="`From ${pluginOrigin(plugin)}`" />
    </div>
    <p v-if="error" class="text-sm text-muted [overflow-wrap:anywhere]">{{ error }} <button type="button" class="font-medium text-accent hover:underline" @click="load">Try again</button></p>
    <PluginBlocks v-if="data || asked.length" :blocks="data?.blocks ?? []" :actions="data?.actions ?? []" :plugin="plugin" :place="place" :asked="asked" @changed="changed" />
  </section>
</template>
