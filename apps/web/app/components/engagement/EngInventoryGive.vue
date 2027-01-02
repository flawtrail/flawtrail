<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, LoadingText, toast } from "@flawtrail/ui";

// What the team corrected about its targets, for the inventory. Only what differs from it, and never what came from
// there. Somebody ticks what goes.
const props = defineProps<{ engagementId: string }>();
const emit = defineEmits<{ close: []; sent: [] }>();
const open = ref(true);
watch(open, (o) => !o && emit("close"));

const load = () => $fetch(`/api/engagements/${props.engagementId}/inventory/give`);
const offer = ref<Awaited<ReturnType<typeof load>> | null>(null);
const failed = ref("");
const on = reactive<Record<string, Record<string, boolean>>>({});
async function start() {
  failed.value = "";
  try {
    offer.value = await load();
    // What would take the place of something is for somebody to choose.
    for (const t of offer.value.targets) on[t.target] = Object.fromEntries(t.values.map((v) => [v.field, v.field === "tags" || !v.now]));
  } catch (e) {
    failed.value = errorMessage(e);
  }
}
onMounted(start);

const targets = computed(() => (offer.value?.targets ?? []).flatMap((t) => {
  const fields = t.values.map((v) => v.field).filter((f) => on[t.target]?.[f]);
  return fields.length ? [{ target: t.target, fields }] : [];
}));
const busy = ref(false);
async function send() {
  if (!targets.value.length || busy.value) return;
  busy.value = true;
  try {
    const r = await api<{ changed: number; waiting: number; why: string[] }>(`/api/engagements/${props.engagementId}/inventory/give`, { method: "POST", body: { targets: targets.value } });
    const said = r.changed && r.waiting ? "both" : r.waiting ? "sent" : r.changed ? "done" : "same";
    toast[said === "same" ? "info" : "success"]($t(`inventory.gives.${said}`), r.why.length ? { description: r.why.slice(0, 3).join(" ") } : undefined);
    emit("sent");
    open.value = false;
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="$t('inventory.gives.title')" :description="$t('inventory.scope.giveHelp')">
    <LoadFailed v-if="failed" :title="failed" :again="start" />
    <LoadingText v-else-if="!offer" />
    <EmptyState v-else-if="!offer.targets.length" icon="network" :title="$t('inventory.gives.nothing')" :description="$t('inventory.scope.giveNothing')" />
    <form v-else id="scope-give" class="flex flex-col gap-5" @submit.prevent="send">
      <section v-for="t in offer.targets" :key="t.target" :aria-label="t.asset.key" class="border-b border-line pb-5 last-of-type:border-0 last-of-type:pb-0">
        <h3 class="mb-3 flex flex-wrap items-baseline gap-x-3 text-sm"><span class="font-mono font-medium text-ink [overflow-wrap:anywhere]">{{ t.asset.key }}</span><span v-if="t.asset.hostname" class="text-muted [overflow-wrap:anywhere]">{{ t.asset.hostname }}</span></h3>
        <div class="flex flex-col gap-3">
          <Checkbox v-for="v in t.values" :key="v.field" v-model="on[t.target]![v.field]!" :label="v.field === 'tags' ? $t('inventory.gives.addTags', { tags: v.text }) : `${scopeFieldName(v.field, v.label)}: ${v.text}`" :help="v.now ? $t('inventory.gives.now', { value: v.now }) : undefined" />
        </div>
      </section>
      <p class="flex items-start gap-2 text-xs text-muted"><Icon name="eye" :size="14" class="mt-px shrink-0" /><span>{{ offer.customer ? $t("inventory.gives.readersOf", { customer: offer.customer, roles: formatList(offer.readers) }) : $t("inventory.gives.readers", { roles: formatList(offer.readers) }) }}<template v-if="!offer.atOnce">{{ ` ${$t("inventory.gives.waits")}` }}</template></span></p>
    </form>
    <template v-if="offer?.targets.length" #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="scope-give" :disabled="!targets.length" :loading="busy">{{ $t(offer.atOnce ? "inventory.gives.send" : "inventory.gives.sendForReview") }}</Button>
    </template>
  </Dialog>
</template>
