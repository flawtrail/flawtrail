<script setup lang="ts">
import { Icon, Spinner } from "@flawtrail/ui";

// What plugins have to say before a delivery or QA. Advice: nothing waits for it.
defineProps<{ checks: PluginCheck[]; loading?: boolean }>();
</script>

<template>
  <p v-if="loading" class="flex items-center gap-2 text-xs text-muted" role="status"><Spinner :size="13" />Running plugin checks…</p>
  <div v-else-if="checks.length" class="flex flex-col gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-sm text-ink-2" role="status">
    <div v-for="c in checks" :key="`${c.plugin}/${c.label}`">
      <p class="text-xs font-medium text-muted">{{ c.name }}: {{ c.label }}</p>
      <p v-if="c.error" class="text-xs text-muted">This check failed to run. {{ c.error }}</p>
      <ul class="mt-0.5 flex flex-col gap-1">
        <li v-for="(m, i) in c.messages" :key="i" class="flex gap-2 [overflow-wrap:anywhere]">
          <Icon :name="m.tone === 'info' ? 'info' : 'triangle-alert'" :size="14" :class="['mt-0.5 shrink-0', m.tone === 'info' ? 'text-info' : 'text-warning']" />
          <PluginLink v-if="m.href" :href="m.href">{{ m.message }}</PluginLink><span v-else>{{ m.message }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
