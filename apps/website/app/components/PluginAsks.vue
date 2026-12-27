<script setup lang="ts">
// What every plugin asks for, out of their plugin.json. A table on a wide screen; on a
// phone each plugin is a small list, with the names of the columns in it.
const COLUMNS = [{ key: "reads", label: "Reads" }, { key: "changes", label: "Changes" }, { key: "reaches", label: "Reaches outside" }] as const;
const { data } = await useAsyncData("plugin-asks", () => queryCollection("plugins").select("path", "name", "permissions", "hosts").all());
const rows = computed(() => (data.value ?? []).map((p) => ({ id: p.path.slice("/plugins/".length), to: p.path, name: p.name, ...asksOf(p.permissions, p.hosts) })));
</script>

<template>
  <table role="table" class="block w-full border-t border-line text-left text-sm md:table">
    <thead role="rowgroup" class="sr-only md:not-sr-only md:table-header-group">
      <tr role="row"><th role="columnheader" scope="col" class="py-3 pr-6 font-medium text-muted">Plugin</th><th v-for="c in COLUMNS" :key="c.key" role="columnheader" scope="col" class="py-3 pr-6 font-medium text-muted">{{ c.label }}</th></tr>
    </thead>
    <tbody role="rowgroup" class="block md:table-row-group">
      <tr v-for="r in rows" :key="r.id" role="row" class="block border-b border-line py-4 md:table-row md:border-b-0 md:border-t md:py-0">
        <th role="rowheader" scope="row" class="mb-2 flex items-center gap-2.5 whitespace-nowrap font-semibold text-ink md:mb-0 md:py-3 md:pr-6"><PluginMark :id="r.id" :size="22" /><NuxtLink :to="r.to" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ r.name }}</NuxtLink></th>
        <td v-for="c in COLUMNS" :key="c.key" role="cell" class="grid grid-cols-[8rem_1fr] gap-x-3 py-0.5 align-top text-ink-2 md:table-cell md:py-3.5 md:pr-6">
          <span class="text-muted md:hidden" aria-hidden="true">{{ c.label }}</span>
          <span v-if="c.key === 'reaches' && r.reaches.length" class="[overflow-wrap:anywhere]"><span v-for="h in r.reaches" :key="h" :class="['block', h.includes('.') && 'font-mono text-[0.8125rem]']">{{ h }}</span></span>
          <template v-else-if="c.key !== 'reaches' && r[c.key]">{{ r[c.key] }}</template>
          <span v-else class="text-muted">Nothing</span>
        </td>
      </tr>
    </tbody>
  </table>
</template>
