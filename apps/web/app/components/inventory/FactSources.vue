<script setup lang="ts">
import { Button, Icon, Popover, toast } from "@flawtrail/ui";

// Who says so, and behind it what every source says about the same field: which one counts and why, and another one to use.
const props = defineProps<{ fact: AssetFact; name: string; asset: Pick<AssetDetail, "id" | "type" | "revision" | "may"> }>();
const emit = defineEmits<{ changed: [] }>();
const open = ref(false);
const busy = ref("");
type Said = AssetFact["said"][number];
const who = computed(() => (props.fact.held ? $t("inventory.asset.byHand") : props.fact.source));
const hidden = (s: Said) => props.fact.key === "system" && s.value === "";
const shown = (s: Said) => ({ key: props.fact.key, type: props.fact.type, unit: props.fact.unit, value: props.fact.key === "asn" ? `AS${String(s.value)}` : s.value });
/** The other assets of whoever or whatever this is. Other values are links where they stand. */
const { customer } = useInventory();
const same = computed(() => (props.fact.who ?? []).slice(0, 4).map((w) => ({ name: w.name, to: samePath(customer.value, props.asset.type, props.fact, ownerKey(w)) }))
  .concat(props.fact.key === "system" && props.fact.value ? [props.fact.value as { id: string; name: string }].map((s) => ({ name: s.name, to: samePath(customer.value, props.asset.type, props.fact, s.id) })) : []).filter((x) => x.to));
const canUse = (s: Said) => props.asset.may.edit && !s.counts && !hidden(s);

async function save(what: string, url: string, method: "POST" | "PATCH", body: object, done: string) {
  busy.value = what;
  try {
    await api(url, { method, body: { revision: props.asset.revision, ...body } });
    toast.success(done);
    open.value = false;
  } catch {
    // Said already. It may be that somebody else changed it: then it is shown as it is now.
  } finally {
    busy.value = "";
    emit("changed");
  }
}
const use = (s: Said) => save(s.id, `/api/inventory/assets/${props.asset.id}/facts`, "POST", { from: { fact: s.id } }, $t("inventory.form.saved"));
const letGo = () => save("let-go", `/api/inventory/assets/${props.asset.id}`, "PATCH", { release: [props.fact.key] }, $t("inventory.said.letGoDone", { name: props.name }));
</script>

<template>
  <Popover v-if="fact.said.length" v-model:open="open" placement="bottom-start" content-class="w-[22rem] p-0">
    <button type="button" class="inline-flex min-h-6 items-center rounded-xs text-left text-xs text-muted underline decoration-line-strong decoration-dotted underline-offset-3 hover:text-ink hover:decoration-current" :aria-label="$t('inventory.said.open', { source: who, name })">{{ who }}</button>
    <template #content>
      <p class="px-4 pt-3 pb-2 text-sm font-semibold text-ink">{{ name }}</p>
      <ul class="sk-scroll max-h-80 divide-y divide-line overflow-y-auto border-t border-line">
        <li v-for="s in fact.said" :key="s.id" class="px-4 py-2.5 text-sm">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">
              <span v-if="s.who" class="flex flex-wrap gap-x-3 gap-y-1"><span v-for="w in s.who" :key="w.id || w.name">{{ w.name }}</span><span v-if="!s.who.length" class="text-muted">{{ $t("inventory.review.empty") }}</span></span>
              <span v-else-if="hidden(s)" class="text-muted">{{ $t("inventory.review.hiddenValue") }}</span>
              <span v-else-if="fieldText(s.value) === ''" class="text-muted">{{ $t("inventory.review.empty") }}</span>
              <InventoryValue v-else :fact="shown(s)" />
            </div>
            <Button v-if="canUse(s)" size="xs" :loading="busy === s.id" :disabled="!!busy" :aria-label="$t('inventory.said.useOf', { source: s.source })" @click="use(s)">{{ $t("inventory.said.use") }}</Button>
          </div>
          <p class="mt-0.5 text-xs text-muted"><span>{{ s.held ? $t("inventory.asset.byHand") : s.source }}</span><time class="ml-3" :datetime="s.observedAt" :title="fullDate(s.observedAt)">{{ timeAgo(s.observedAt) }}</time><OldMark v-if="s.old" class="ml-3 align-bottom" /></p>
          <p v-if="s.counts" class="mt-1 flex items-center gap-1.5 text-xs font-medium text-ink-2"><Icon name="check" :size="13" class="text-success" />{{ $t(`inventory.said.counts.${s.counts}`) }}</p>
        </li>
      </ul>
      <div v-if="same.length" class="flex flex-col items-start gap-1 border-t border-line px-4 py-2.5 text-sm"><NuxtLink v-for="x in same" :key="x.to!" :to="x.to!" class="sk-link min-h-6">{{ $t("inventory.asset.sameOf", { name: x.name }) }}</NuxtLink></div>
      <div v-if="fact.held && asset.may.edit && othersSay(fact)" class="border-t border-line px-4 py-2.5">
        <Button size="xs" variant="ghost" class="-ml-2" :loading="busy === 'let-go'" :disabled="!!busy" @click="letGo">{{ $t("inventory.form.letGo") }}</Button>
      </div>
    </template>
  </Popover>
  <span v-else-if="who" class="text-xs text-muted">{{ who }}</span>
</template>
