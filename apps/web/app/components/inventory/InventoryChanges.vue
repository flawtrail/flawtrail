<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// What changed, newest first, a day at a time: what it was, what it is now, and who or what says so. On the page of an
// asset each line opens with the whole of it.
const props = defineProps<{ items: (ChangeOnPage & { asset?: { id: string; type: string; key: string; hostname: string }; then?: string })[]; asset?: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
const open = ref(new Set<string>());
const flip = (id: string) => (open.value = new Set(open.value.has(id) ? [...open.value].filter((x) => x !== id) : [...open.value, id]));

/** Who changed it by hand, or the source that said so. */
const from = (c: ChangeOnPage) => (c.source && c.source.kind !== "manual" ? c.source.name : (c.by?.name ?? c.source?.name));

const days = computed(() => {
  const out: { day: string; items: typeof props.items }[] = [];
  for (const c of props.items) {
    const day = formatDate(c.at, { day: "numeric", month: "long", year: "numeric" });
    if (out.at(-1)?.day === day) out.at(-1)!.items.push(c);
    else out.push({ day, items: [c] });
  }
  return out;
});
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-for="d in days" :key="d.day" :aria-label="d.day">
      <h2 class="pb-2 text-xs font-semibold text-muted">{{ d.day }}</h2>
      <ol class="sk-card divide-y divide-line">
        <li v-for="c in d.items" :key="c.id">
          <component :is="asset ? 'button' : 'div'" v-bind="asset && { type: 'button', 'aria-expanded': open.has(c.id) }" :class="['flex w-full items-start gap-3 px-4 py-2.5 text-left text-sm', asset && 'hover:bg-hover focus-visible:-outline-offset-2']" @click="asset && flip(c.id)">
            <Icon :name="changeIcon(c)" :size="15" class="mt-0.5 shrink-0 text-muted" />
            <span class="block min-w-0 flex-1">
              <span class="block text-ink-2 [overflow-wrap:anywhere]"><NuxtLink v-if="c.asset" :to="`/inventory/${c.asset.id}`" class="mr-2 font-mono text-[0.78125rem] font-medium text-ink hover:underline">{{ c.asset.key }}</NuxtLink>{{ changeText(c) }}</span>
              <span v-if="c.by || c.source || c.then" class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted"><span v-if="c.by || c.source">{{ from(c) }}</span><span v-if="c.observedAt.slice(0, 10) !== c.at.slice(0, 10)">{{ $t("inventory.changes.seen", { when: fullDate(c.observedAt) }) }}</span><span v-if="c.then">{{ $t("inventory.history.then", { name: c.then }) }}</span></span>
            </span>
            <time class="shrink-0 pt-0.5 text-xs text-muted tabular-nums" :datetime="c.at" :title="fullDate(c.at)">{{ formatTime(c.at) }}</time>
            <Icon v-if="asset" name="chevron-down" :size="14" :class="['mt-0.5 shrink-0 text-muted transition-transform', open.has(c.id) && 'rotate-180']" />
          </component>
          <ChangeDetails v-if="asset && open.has(c.id)" :change="c.id" :asset="asset" class="border-t border-line bg-sunken/40 px-4 py-3 sm:pl-11" @changed="emit('changed')" />
        </li>
      </ol>
    </section>
  </div>
</template>
