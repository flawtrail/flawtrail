<script setup lang="ts">
// Every plugin's panels for one place. `full` is off for people who only see
// what was released; `released` is off for a finding that still is a draft.
const props = withDefaults(defineProps<{ at: "finding" | "engagement"; place?: PluginPlace; full?: boolean; released?: boolean }>(), { place: () => ({}), full: true, released: true });
const emit = defineEmits<{ changed: [] }>();
const { plugins, panels } = usePlugins();
const shown = computed(() => panels(props.at, props.full).filter((p) => props.released || p.plugin.drafts));

// What agents ask to do here stands with the plugin it is for.
const { asked, load } = useAsked(() => (props.at === "finding" ? { finding: props.place.findingId } : { engagement: props.place.engagementId }));
const mine = computed(() => asked.value.filter((a) => props.at === "finding" || !a.finding));
const askedOf = (id: string) => mine.value.filter((a) => a.plugin.id === id);
const first = (p: (typeof shown.value)[number]) => shown.value.find((x) => x.plugin.id === p.plugin.id) === p;
const others = computed(() => plugins.value.filter((p) => askedOf(p.id).length && !shown.value.some((x) => x.plugin.id === p.id)));
function changed() {
  emit("changed");
  void load();
}
</script>

<template>
  <PluginPanel v-for="p in shown" :key="`${p.plugin.id}/${p.panel.id}`" :plugin="p.plugin" :panel="p.panel" :place="place" :asked="first(p) ? askedOf(p.plugin.id) : []" @changed="changed" />
  <PluginPanel v-for="p in others" :key="p.id" :plugin="p" :place="place" :asked="askedOf(p.id)" @changed="changed" />
</template>
