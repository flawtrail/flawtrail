<script setup lang="ts">
import { Icon, TextButton } from "@flawtrail/ui";

// What a file does to each asset in it, or did: those with something to say about them first.
const props = defineProps<{ state: ImportState }>();

const LOOK = {
  created: { icon: "plus", text: "text-success" },
  enriched: { icon: "pencil-line", text: "text-info" },
  unchanged: { icon: "check", text: "text-muted" },
  review: { icon: "clock", text: "text-warning" },
  rejected: { icon: "ban", text: "text-danger" },
} as const;

const FEW = 8;
const all = ref(false);
const shown = computed(() => (all.value ? props.state.rows : props.state.rows.slice(0, FEW)));
/** Eight, and the first one that was hidden takes the focus when somebody asks for the rest. */
const list = useTemplateRef<HTMLElement>("list");
async function showAll() {
  all.value = true;
  await nextTick();
  (list.value?.children[FEW] as HTMLElement | undefined)?.focus();
}

const MANY = 6;
/** One that is new says what it is. One that is known says what is different. */
function lines(r: ImportRowOnPage): string[] {
  if (r.result === "created") {
    const [ports, more] = [r.services.slice(0, MANY).join(", "), Math.max(0, r.services.length - MANY) + r.more];
    return [...r.changes.map(changeText), ports && (more ? $t("inventory.import.portsMore", { ports, count: formatNumber(more) }) : $t("inventory.import.ports", { ports }))].filter((x) => x !== "");
  }
  const more = Math.max(0, r.changes.length - MANY) + r.more;
  return [...r.changes.slice(0, MANY).map(changeText), ...(more ? [$t("inventory.import.moreChanges", { count: more })] : [])];
}
</script>

<template>
  <div v-if="state.rows.length">
    <ol ref="list" class="divide-y divide-line border-t border-line">
      <li v-for="(r, i) in shown" :key="i" tabindex="-1" class="grid gap-x-4 gap-y-1 px-4 py-2.5 text-sm outline-none @2xl/page:grid-cols-[minmax(0,15rem)_9.5rem_minmax(0,1fr)]">
        <p class="flex min-w-0 items-start gap-2 text-ink">
          <Icon :name="ASSET_ICONS[r.type as 'ip'] ?? 'circle-question-mark'" :size="15" class="mt-0.5 shrink-0 text-muted" />
          <NuxtLink v-if="r.assetId" :to="`/inventory/${r.assetId}`" target="_blank" class="min-w-0 font-mono text-[0.78125rem] leading-5 [overflow-wrap:anywhere] hover:underline">{{ r.what }}</NuxtLink>
          <span v-else class="min-w-0 font-mono text-[0.78125rem] leading-5 [overflow-wrap:anywhere]">{{ r.what }}</span>
        </p>
        <p v-if="r.result" class="flex items-center gap-1.5 self-start text-ink-2"><Icon :name="LOOK[r.result].icon" :size="14" :class="LOOK[r.result].text" />{{ $t(`inventory.import.result.${r.result}`) }}</p>
        <p v-else class="self-start text-muted">{{ $t("inventory.import.result.unseen") }}</p>
        <div class="min-w-0 space-y-0.5 text-ink-2 [overflow-wrap:anywhere]">
          <p v-for="(line, n) in lines(r)" :key="n">{{ line }}</p>
          <p v-for="(why, n) in r.why" :key="`w${n}`" class="text-muted">{{ why }}</p>
        </div>
      </li>
    </ol>
    <p v-if="state.total > shown.length" class="border-t border-line px-4 py-2.5 text-xs text-muted">
      <TextButton v-if="state.rows.length > shown.length" @click="showAll">{{ $t("inventory.import.showRows", { count: state.rows.length }) }}</TextButton>
      <span v-else>{{ $t("inventory.import.firstRows", { count: formatNumber(state.rows.length), total: formatNumber(state.total) }) }}</span>
    </p>
  </div>
</template>
