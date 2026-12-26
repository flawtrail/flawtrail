<script setup lang="ts">
// Who made a plugin, where it is from and which exact file it is.
defineProps<{ about: PluginAsks; repository: string }>();
</script>

<template>
  <dl class="grid grid-cols-[5rem_minmax(0,1fr)] gap-y-1.5 text-xs [overflow-wrap:anywhere]">
    <template v-if="repository"><dt class="text-muted">Repository</dt><dd class="text-ink-2"><PluginLink :href="repository"><TechText :text="shortAddress(repository)" /></PluginLink></dd></template>
    <dt class="text-muted">{{ repository ? "Says it's by" : "Publisher" }}</dt><dd class="text-ink-2">{{ about.publisher }}</dd>
    <dt class="text-muted">Licence</dt><dd class="text-ink-2">{{ about.license }}</dd>
    <template v-if="about.homepage"><dt class="text-muted">Website</dt><dd><PluginLink :href="about.homepage"><TechText :text="shortAddress(about.homepage)" /></PluginLink></dd></template>
    <template v-if="about.code"><dt class="text-muted">Source code</dt><dd><PluginLink :href="about.code"><TechText :text="shortAddress(about.code)" /></PluginLink></dd></template>
    <dt class="text-muted">File hash</dt><dd class="font-mono text-2xs leading-5 text-muted">{{ about.sha256 }}</dd>
  </dl>
</template>
