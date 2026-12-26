<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";

// A plugin someone could install. One from an untrusted repository says where
// it is from before it says its name.
const props = defineProps<{ plugin: AvailablePlugin }>();
const emit = defineEmits<{ look: [] }>();
const version = computed(() => props.plugin.newest ?? props.plugin.versions[0]);
const repository = computed(() => props.plugin.repository);
</script>

<template>
  <li :class="['sk-card flex min-w-0 flex-col gap-3 p-4', repository && 'border-danger!']">
    <p v-if="repository" class="-mx-4 -mt-4 flex items-start gap-2 rounded-t-[calc(var(--sk-radius-2xl)-1px)] bg-danger-soft px-4 py-2 text-xs font-medium text-danger [overflow-wrap:anywhere]"><Icon name="shield-alert" :size="14" class="mt-px shrink-0" /><span>Untrusted, from {{ shortAddress(repository.url) }}</span></p>
    <div class="flex items-start gap-3">
      <PluginIcon :plugin="plugin" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <h2 class="font-semibold text-ink">{{ plugin.name }}</h2>
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">{{ repository ? `Says it's by ${plugin.publisher}` : plugin.publisher }} <PluginTrust v-if="version && !repository" :trust="version.trust" /></p>
      </div>
    </div>
    <p class="flex-1 text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ plugin.description }}</p>
    <div class="flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
      <span class="min-w-0">{{ version?.version }}<template v-if="!plugin.newest && version?.refused">. {{ version.refused }}</template></span>
      <NuxtLink v-if="plugin.installed" :to="`/settings/plugins/${plugin.id}`" class="flex shrink-0 items-center gap-1 text-sm font-medium text-success hover:underline"><Icon name="circle-check" :size="14" />Installed</NuxtLink>
      <Button v-else size="sm" variant="secondary" :disabled="!plugin.newest" :aria-label="`Look at ${plugin.name}${repository ? `, untrusted, from ${shortAddress(repository.url)}` : ''}`" @click="emit('look')">Look at it</Button>
    </div>
  </li>
</template>
