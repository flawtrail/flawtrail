<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// What changed, newest first, a day at a time: what it was, what it is now, and who or what says so.
const props = defineProps<{ items: (ChangeOnPage & { asset?: { id: string; type: string; key: string; hostname: string } })[] }>();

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
      <h3 class="pb-2 text-xs font-semibold text-muted">{{ d.day }}</h3>
      <ol class="sk-card divide-y divide-line">
        <li v-for="c in d.items" :key="c.id" class="flex items-start gap-3 px-4 py-2.5 text-sm">
          <Icon :name="changeIcon(c)" :size="15" class="mt-0.5 shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <p class="text-ink-2 [overflow-wrap:anywhere]"><NuxtLink v-if="c.asset" :to="`/inventory/${c.asset.id}`" class="mr-2 font-mono text-[0.78125rem] font-medium text-ink hover:underline">{{ c.asset.key }}</NuxtLink>{{ changeText(c) }}</p>
            <p v-if="c.by || c.source" class="mt-0.5 text-xs text-muted">{{ c.by?.name ?? c.source?.name }}<span v-if="c.observedAt.slice(0, 10) !== c.at.slice(0, 10)" class="ml-3">{{ $t("inventory.changes.seen", { when: fullDate(c.observedAt) }) }}</span></p>
          </div>
          <time class="shrink-0 pt-0.5 text-xs text-muted tabular-nums" :datetime="c.at" :title="fullDate(c.at)">{{ formatTime(c.at) }}</time>
        </li>
      </ol>
    </section>
  </div>
</template>
