<script setup lang="ts">
import { Button, Dialog, Icon } from "@flawtrail/ui";

// Several suggestions at once: first what will happen, then how far it is, and at the end what couldn't be done and why.
export interface Chosen { id: string; mark: string; kind: Question["kind"]; reason: Question["reason"]; answers: Question["answers"]; name?: string }
const props = defineProps<{ items: Chosen[]; does: "accept" | "dismiss"; customer: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ done: [outcomes: Outcome[]] }>();

const KINDS = ["new", "value", "service", "exposure", "relation", "merge", "retire"] as const;
/** What can be answered without looking at each: one that asks which or who can't be accepted. */
const fits = computed(() => (props.does === "accept" ? props.items.filter((i) => yesTo(i) && i.answers.includes("accept")) : props.items));
const stay = computed(() => props.items.length - fits.value.length);
const what = computed(() => KINDS.map((k) => ({ k, n: fits.value.filter((i) => i.kind === k).length })).filter((x) => x.n));
const sent = ref(0);
const running = ref(false);
const failed = ref<{ id: string; name: string; why: string }[]>([]);
const error = ref("");
watch(open, (on) => on && ([sent.value, failed.value, error.value] = [0, [], ""]));

async function go() {
  if (running.value) return;
  running.value = true;
  error.value = "";
  const all: Outcome[] = [];
  try {
    // Leaving a value as it is, or not taking something in: one word for both.
    const parts = props.does === "accept" ? [{ do: "accept" as const, items: fits.value }] : (["keep", "dismiss"] as const).map((d) => ({ do: d, items: fits.value.filter((i) => noTo(i, false) === d) }));
    let before = 0;
    for (const part of parts) {
      if (!part.items.length) continue;
      all.push(...(await answerAll(props.customer, part.items, { do: part.do }, (n) => (sent.value = before + n))));
      before += part.items.length;
    }
    // One that somebody else answered meanwhile isn't in the way of anybody.
    const names = new Map(props.items.map((i) => [i.id, i.name ?? ""]));
    failed.value = all.flatMap((o) => ("error" in o && o.error !== "decided" && o.error !== "gone" ? [{ id: o.id, name: names.get(o.id) ?? "", why: refusedText(o) }] : []));
    if (!failed.value.length) open.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    running.value = false;
    emit("done", all);
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="sm" :title="$t(`inventory.review.many.${does}`, { count: fits.length || items.length })" :stay="running">
    <div v-if="failed.length" role="alert">
      <p class="text-sm text-ink">{{ $t("inventory.review.many.failed", { count: failed.length }) }}</p>
      <ul class="sk-scroll mt-2 max-h-64 divide-y divide-line overflow-y-auto rounded-md border border-line text-sm"><li v-for="f in failed" :key="f.id" class="px-3 py-2 [overflow-wrap:anywhere]"><span v-if="f.name" class="block font-medium text-ink">{{ f.name }}</span><span class="text-muted">{{ f.why }}</span></li></ul>
    </div>
    <div v-else-if="running" role="status" class="py-1">
      <p class="text-sm text-ink tabular-nums">{{ $t("inventory.review.many.progress", { done: formatNumber(sent), total: formatNumber(fits.length) }) }}</p>
      <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken"><div class="h-full rounded-full bg-accent transition-[width]" :style="{ width: `${Math.round((sent / Math.max(1, fits.length)) * 100)}%` }" /></div>
      <p class="mt-2 text-xs text-muted">{{ $t("inventory.review.many.stopHelp") }}</p>
    </div>
    <div v-else class="flex flex-col gap-3 text-sm text-ink-2">
      <p v-if="!fits.length">{{ $t("inventory.review.many.nothing") }}</p>
      <ul v-else-if="does === 'accept'" class="flex flex-col gap-1.5"><li v-for="x in what" :key="x.k" class="flex items-start gap-2"><Icon name="check" :size="15" class="mt-0.5 text-success" />{{ $t(`inventory.review.many.${x.k}`, { count: x.n }) }}</li></ul>
      <p v-else>{{ $t("inventory.review.many.dismissHelp") }}</p>
      <p v-if="stay && fits.length" class="text-muted">{{ $t("inventory.review.many.stay", { count: stay }) }}</p>
      <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <Button v-if="failed.length || !fits.length || running" @click="open = false">{{ $t("app.common.done") }}</Button>
      <template v-else>
        <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" data-many-go @click="go">{{ $t(`inventory.review.${does}Many`, { count: fits.length }) }}</Button>
      </template>
    </template>
  </Dialog>
</template>
