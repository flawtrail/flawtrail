<script setup lang="ts">
import { Button, ErrorText, Icon, Select, SuggestField } from "@flawtrail/ui";

// Files into the asset inventory. Nothing is written before somebody has seen what a file would do.

const inventory = useInventory();
const { side } = inventory;
useHead({ title: () => `${$t("inventory.import.title")}, ${$t("inventory.title")}` });

const customer = ref(inventory.customer.value ?? "");
const { data: offer, error, refresh } = canFail(await useFetch("/api/inventory/import", { query: computed(() => ({ customer: customer.value })), immediate: !!customer.value && side.value.may.edit }));
const formats = computed(() => offer.value?.formats ?? []);
const max = computed(() => offer.value?.max ?? 0);
const networks = computed(() => offer.value?.networks ?? []);
const network = ref(networks.value[0] ?? "");
// Another customer has other networks. The column beside the page shows the one that is chosen here.
watch(customer, (c) => navigateTo({ path: "/inventory/import", query: { customer: c } }, { replace: true }));
watch(networks, (now, before) => (!network.value || before.includes(network.value)) && (network.value = now[0] ?? ""));
const whose = computed(() => side.value.customers.find((c) => c.id === customer.value)?.name || $t("inventory.side.own"));

const { files, add, remove, look, bring, setFormat, isCurrent } = useInventoryImport({ customer, network, formats, max });
const accept = computed(() => [...new Set([...formats.value.flatMap((f) => f.extensions), ".gz"])].join(","));
const names = computed(() => formats.value.map((f) => f.label).join(", "));

const input = useTemplateRef<HTMLInputElement>("input");
const over = ref(false);
function choose(list: FileList | null | undefined) {
  if (list?.length) void add([...list]);
  // The same file can be chosen again after it was taken away.
  if (input.value) input.value.value = "";
}
async function takeAway(f: ImportFile) {
  remove(f);
  await nextTick();
  input.value?.focus();
}

const waiting = computed(() => files.value.filter((f) => !f.result));
const ready = computed(() => waiting.value.filter((f) => f.format && f.doing !== "send"));
const busy = computed(() => files.value.some((f) => f.doing));
const allSeen = computed(() => ready.value.length > 0 && ready.value.every((f) => isCurrent(f) && f.preview?.state === "done"));
/** Files that were imported before have nothing more to give. */
const toBring = computed(() => ready.value.filter((f) => !f.preview?.again));
const working = ref(false);
/** One after the other: the second one is compared with what the first one brought. */
async function go() {
  if (working.value) return;
  working.value = true;
  try {
    if (!allSeen.value) for (const f of ready.value) !isCurrent(f) && (await look(f));
    else {
      for (const f of [...toBring.value]) await bring(f, repeated.has(f.key));
      await inventory.refresh();
    }
  } finally {
    working.value = false;
  }
}
/** Those that somebody wants to import once more. */
const repeated = new Set<number>();
function lookAgain(f: ImportFile) {
  repeated.add(f.key);
  void look(f, true);
}
const finished = computed(() => files.value.length > 0 && files.value.every((f) => f.result));
</script>

<template>
  <PageBody width="lg">
    <BackLink :to="listPath({ customer: customer || undefined })" :label="$t('inventory.title')" />
    <header class="pb-5">
      <h1 class="font-display text-[1.5rem] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[1.75rem]">{{ $t("inventory.import.title") }}</h1>
      <p class="mt-1 max-w-[42rem] text-sm text-muted">{{ $t("inventory.import.lead") }}</p>
    </header>
    <ErrorText v-if="!customer || !side.may.edit">{{ $t("errors.role") }}</ErrorText>
    <LoadFailed v-else-if="error && !offer" :title="$t('inventory.list.failed')" :again="refresh" />
    <div v-else class="flex flex-col gap-5">
      <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <Select v-if="side.customers.length > 1" v-model="customer" :label="$t('inventory.side.customer')" :disabled="busy" :options="side.customers.map((c) => ({ value: c.id, label: c.name || $t('inventory.side.own') }))" />
        <SuggestField v-model="network" :label="$t('inventory.import.network')" :suggestions="networks" :disabled="busy" :maxlength="120" :placeholder="$t('inventory.import.networkUsual')" :help="$t('inventory.import.networkHelp')" />
      </div>

      <label
        class="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-dashed px-4 py-8 text-center transition-colors focus-within:outline-2 focus-within:outline-accent"
        :class="over ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover'"
        @dragover.prevent="over = true"
        @dragleave="over = false"
        @drop.prevent="(over = false), choose($event.dataTransfer?.files)"
      >
        <Icon name="file-up" :size="22" class="text-faint" />
        <span class="text-sm font-medium text-ink">{{ $t(files.length ? "inventory.import.dropMore" : "inventory.import.drop") }}</span>
        <span class="max-w-[38rem] text-xs text-muted">{{ $t("inventory.import.takes", { formats: names, max: "256 MB" }) }}</span>
        <input ref="input" type="file" multiple class="sr-only" :accept="accept" @change="choose(($event.target as HTMLInputElement).files)" />
      </label>

      <ImportFileCard v-for="f in files" :key="f.key" :file="f" :formats="formats" :current="isCurrent(f)" :customer="whose" @remove="takeAway(f)" @format="(v) => setFormat(f, v)" @again="lookAgain(f)" />

      <footer v-if="files.length" class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <template v-if="finished">
          <Button variant="primary" @click="navigateTo(listPath({ customer }))">{{ $t("inventory.import.open") }}</Button>
          <Button variant="ghost" @click="files = []">{{ $t("inventory.import.more") }}</Button>
        </template>
        <template v-else>
          <Button v-if="!allSeen || toBring.length" variant="primary" :icon="allSeen ? 'file-input' : 'eye'" :loading="working" :disabled="!ready.length || (busy && !working)" @click="go">{{ allSeen ? $t("inventory.import.go", { count: toBring.length }) : $t("inventory.import.look") }}</Button>
          <p class="text-sm text-muted" role="status">{{ $t(allSeen ? (toBring.length ? "inventory.import.seen" : "inventory.import.nothingNew") : "inventory.import.firstLook") }}</p>
        </template>
      </footer>
    </div>
  </PageBody>
</template>
