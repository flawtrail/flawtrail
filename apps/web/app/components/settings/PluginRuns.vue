<script setup lang="ts">
import { Button, Icon, StatusMark } from "@flawtrail/ui";

// The latest times a plugin ran, with what it logged.
const props = defineProps<{ pluginId: string }>();
const { data: runs, refresh, status } = useLazyFetch<PluginRunRow[]>(() => `/api/plugins/${props.pluginId}/runs`, { default: () => [], server: false });
const openId = ref<string | null>(null);
const KIND: Record<string, string> = { event: "Event", schedule: "Schedule", action: "Button", panel: "Panel", widget: "Widget", call: "Page", check: "Check", importer: "Import", exporter: "Export", hook: "Incoming webhook" };
defineExpose({ refresh });
</script>

<template>
  <div>
    <p v-if="status === 'error'" class="text-sm text-danger" role="alert">The runs couldn't be loaded.</p>
    <p v-else-if="!runs.length" class="text-sm text-muted">{{ status === "success" ? "It hasn't run yet." : "Loading…" }}</p>
    <ul v-else class="divide-y divide-line border-y border-line">
      <li v-for="r in runs" :key="r.id">
        <button type="button" class="flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-hover" :aria-expanded="openId === r.id" @click="openId = openId === r.id ? null : r.id">
          <Icon :name="openId === r.id ? 'chevron-down' : 'chevron-right'" :size="14" class="shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-ink">{{ KIND[r.kind] ?? r.kind }} <span class="text-muted">{{ r.name }}</span></span>
          <StatusMark :tone="r.ok ? 'success' : 'danger'" :label="r.ok ? 'Done' : 'Failed'" class="shrink-0" />
          <time :datetime="r.createdAt" :title="fullDate(r.createdAt)" class="w-20 shrink-0 text-right text-xs tabular-nums text-muted">{{ timeAgo(r.createdAt) }}</time>
        </button>
        <div v-if="openId === r.id" class="flex flex-col gap-2 pb-3 pl-7 text-xs text-muted">
          <p>{{ r.person ? `Started by ${r.person}` : "Started by itself" }}, took {{ r.ms < 1000 ? `${r.ms} ms` : `${(r.ms / 1000).toFixed(1)} s` }}</p>
          <p v-if="r.error" class="text-sm text-danger [overflow-wrap:anywhere]">{{ r.error }}</p>
          <pre v-if="r.log.length" tabindex="0" class="sk-scroll max-h-56 overflow-auto rounded-md bg-sunken px-3 py-2 font-mono leading-relaxed whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]"><template v-for="(l, i) in r.log" :key="i">{{ `${l.level}: ${l.message}\n` }}</template></pre>
        </div>
      </li>
    </ul>
    <Button size="sm" variant="ghost" icon="refresh-cw" class="mt-2" @click="refresh()">Reload</Button>
  </div>
</template>
