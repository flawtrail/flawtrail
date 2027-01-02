<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, LoadingText, TextField, toast } from "@flawtrail/ui";

// What a finding can tell the inventory, thing by thing, beside what is there now. Somebody ticks what goes; nothing is
// read out of the finding's text, and nothing else of it leaves.
const props = defineProps<{ findingId: string }>();
const emit = defineEmits<{ close: []; sent: [] }>();
const open = ref(true);
watch(open, (o) => !o && emit("close"));

const url = computed(() => `/api/findings/${props.findingId}/inventory`);
const load = () => $fetch(`/api/findings/${props.findingId}/inventory`);
type Offer = Awaited<ReturnType<typeof load>>;
const offer = ref<Offer | null>(null);
const failed = ref("");

interface Port { key: string; port: number; transport: "tcp" | "udp" | "sctp"; isNew: boolean; name: string; product: string; version: string; was: { product: string; version: string } }
interface Chosen { id: string; on: Record<string, boolean>; hostname: string; ports: Port[] }
const chosen = ref<Chosen[]>([]);
const fresh = ref<string[]>([]);
async function start() {
  failed.value = "";
  try {
    offer.value = await load();
    chosen.value = offer.value.assets.map((a) => ({
      id: a.id,
      // Tags on a finding say what kind of finding it is, and another value would take the place of one that is there:
      // those are for somebody to choose.
      on: Object.fromEntries([...a.values.map((v) => [v.field, v.field !== "tags" && !v.now]), ...a.ports.map((p) => [`${p.port}/${p.transport}`, true])]),
      hostname: String(a.values.find((v) => v.field === "hostname")?.value ?? ""),
      ports: [
        ...a.services.map((s) => ({ key: `${s.port}/${s.transport}`, port: s.port, transport: s.transport as "tcp", isNew: false, name: serviceName(s.name), product: s.product, version: s.version, was: { product: s.product, version: s.version } })),
        ...a.ports.map((p) => ({ key: `${p.port}/${p.transport}`, ...p, isNew: true, name: "", product: "", version: "", was: { product: "", version: "" } })),
      ],
    }));
  } catch (e) {
    failed.value = errorMessage(e);
  }
}
onMounted(start);

const isChanged = (p: Port) => p.product.trim() !== p.was.product || p.version.trim() !== p.was.version;
const goes = (c: Chosen, p: Port) => (p.isNew ? !!c.on[p.key] : isChanged(p));
const body = computed(() => ({
  assets: chosen.value.flatMap((c) => {
    const a = offer.value!.assets.find((x) => x.id === c.id)!;
    const tags = a.values.find((v) => v.field === "tags");
    const services = c.ports.filter((p) => goes(c, p)).map(({ port, transport, product, version }) => ({ port, transport, product: product.trim(), version: version.trim() }));
    const one = { id: c.id, ...(c.on.hostname && c.hostname.trim() && { hostname: c.hostname.trim() }), system: !!c.on.system, tags: c.on.tags && tags ? (tags.value as string[]) : [], services };
    return one.hostname || one.system || one.tags.length || services.length ? [one] : [];
  }),
  fresh: fresh.value,
}));
const some = computed(() => body.value.assets.length > 0 || fresh.value.length > 0);
const nothing = computed(() => !!offer.value && !offer.value.fresh.length && offer.value.assets.every((a) => !a.values.length && !a.ports.length && !a.services.length));

const busy = ref(false);
async function send() {
  if (!some.value || busy.value) return;
  busy.value = true;
  try {
    const r = await api<{ changed: number; waiting: number; why: string[] }>(url.value, { method: "POST", body: body.value });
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
const LABELS = { hostname: "inventory.facts.hostname", system: "inventory.facts.system" } as const;
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="$t('inventory.gives.title')" :description="$t('inventory.gives.help')">
    <LoadFailed v-if="failed" :title="failed" :again="start" />
    <LoadingText v-else-if="!offer" />
    <EmptyState v-else-if="nothing" icon="network" :title="$t('inventory.gives.nothing')" :description="$t('inventory.gives.nothingHelp')" />
    <form v-else id="finding-inventory" class="flex flex-col gap-5" @submit.prevent="send">
      <section v-for="(a, i) in offer.assets" v-show="a.values.length || chosen[i]?.ports.length" :key="a.id" :aria-labelledby="`gives-${a.id}`" class="border-b border-line pb-5 last-of-type:border-0 last-of-type:pb-0">
        <h3 :id="`gives-${a.id}`" class="mb-3 flex flex-wrap items-baseline gap-x-3 text-sm"><span class="font-mono font-medium text-ink [overflow-wrap:anywhere]">{{ a.key }}</span><span v-if="a.hostname" class="text-muted [overflow-wrap:anywhere]">{{ a.hostname }}</span></h3>
        <div v-if="chosen[i]" class="flex flex-col gap-3">
          <div v-for="v in a.values" :key="v.field" class="flex flex-col gap-1.5">
            <Checkbox v-model="chosen[i]!.on[v.field]" :label="v.field === 'hostname' ? $t(LABELS.hostname) : v.field === 'tags' ? $t('inventory.gives.addTags', { tags: v.text }) : `${$t(LABELS[v.field])}: ${v.text}`" :help="v.now && v.field !== 'tags' ? $t('inventory.gives.now', { value: v.now }) : undefined" />
            <TextField v-if="v.field === 'hostname'" v-model="chosen[i]!.hostname" class="ml-[1.625rem] max-w-md" :aria-label="$t(LABELS.hostname)" :disabled="!chosen[i]!.on.hostname" :maxlength="253" spellcheck="false" autocapitalize="off" />
          </div>
          <fieldset v-for="p in chosen[i]!.ports" :key="p.key" class="min-w-0">
            <legend v-if="!p.isNew" class="mb-1.5 text-sm text-ink">{{ $t("inventory.gives.softwareOf", { port: [p.key, p.name].filter(Boolean).join(" ") }) }}</legend>
            <Checkbox v-else v-model="chosen[i]!.on[p.key]" class="mb-1.5" :label="$t('inventory.gives.port', { port: p.key })" :help="$t('inventory.gives.portNew')" />
            <div class="grid max-w-md grid-cols-2 gap-3" :class="p.isNew && 'ml-[1.625rem]'">
              <TextField v-model="p.product" :label="$t('inventory.gives.product')" :disabled="p.isNew && !chosen[i]!.on[p.key]" :maxlength="200" />
              <TextField v-model="p.version" :label="$t('inventory.gives.version')" :disabled="p.isNew && !chosen[i]!.on[p.key]" :maxlength="100" />
            </div>
          </fieldset>
        </div>
      </section>
      <fieldset v-if="offer.fresh.length">
        <legend class="text-sm font-medium text-ink">{{ $t("inventory.gives.fresh") }}</legend>
        <p class="mt-0.5 mb-3 text-xs text-muted">{{ $t(offer.review ? "inventory.gives.freshNow" : "inventory.gives.freshLater") }}</p>
        <div class="flex flex-col gap-2"><Checkbox v-for="n in offer.fresh" :key="n.value" :model-value="fresh.includes(n.value)" :label="[n.value, n.hostname].filter(Boolean).join(' ')" @update:model-value="(on: boolean) => (fresh = on ? [...fresh, n.value] : fresh.filter((x) => x !== n.value))" /></div>
      </fieldset>
      <p class="flex items-start gap-2 text-xs text-muted"><Icon name="eye" :size="14" class="mt-px shrink-0" /><span>{{ offer.customer ? $t("inventory.gives.readersOf", { customer: offer.customer, roles: formatList(offer.readers) }) : $t("inventory.gives.readers", { roles: formatList(offer.readers) }) }}<template v-if="!offer.atOnce">{{ " " }}{{ $t("inventory.gives.waits") }}</template></span></p>
    </form>
    <template v-if="offer && !nothing" #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="finding-inventory" :disabled="!some" :loading="busy">{{ $t(offer.atOnce ? "inventory.gives.send" : "inventory.gives.sendForReview") }}</Button>
    </template>
  </Dialog>
</template>
