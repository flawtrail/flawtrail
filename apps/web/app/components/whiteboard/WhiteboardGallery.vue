<script setup lang="ts">
import { Button, Dialog, Icon, Menu, toast } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";
import { endpoint, importDrawing, starter, templates, thumbnail } from "./drawing";

type Gallery = InternalApi["/api/whiteboards"]["get"];
type Card = Gallery["items"][number];
const props = defineProps<{ engagementId?: string; findingId?: string; compact?: boolean; picker?: boolean }>();
const emit = defineEmits<{ pick: [id: string] }>();
const route = useRoute();
const router = useRouter();
const data = shallowRef<Gallery>();
const failure = ref("");
const query = ref("");
const filter = ref("");
const customer = computed(() => !props.engagementId && !props.findingId && typeof route.query.customer === "string" ? route.query.customer : undefined);
const board = computed(() => !props.picker && typeof route.query.board === "string" ? route.query.board : "");
const scope = computed(() => ({ customer: customer.value, engagement: props.engagementId, finding: props.findingId }));
const places = computed(() => new Map(data.value?.places.map(p => [p.id, p])));
const at = computed(() => data.value?.at);
const labels = { customer: $t('plugins.boards.customer'), engagement: $t('plugins.boards.engagement'), finding: $t('plugins.boards.finding') };
const tabs = { "": $t('plugins.boards.all'), customer: $t('plugins.boards.customers'), engagement: $t('plugins.boards.engagements'), finding: $t('plugins.boards.findings') };
const nameOf = (b: Card) => b.finding || places.value.get(b.owner.id)?.name || "";
const items = computed(() => (data.value?.items ?? []).filter(b => {
  if (props.findingId) return b.owner.kind === "finding" && b.owner.id === props.findingId;
  if (props.engagementId) return b.engagementId === props.engagementId;
  if (customer.value) return b.owner.kind === "customer" && b.owner.id === customer.value;
  return true;
}));
const filtered = computed(() => items.value.filter(b =>
  (!filter.value || b.owner.kind === filter.value) &&
  (b.title + " " + nameOf(b) + " " + b.author).toLowerCase().includes(query.value.trim().toLowerCase()),
));

let request = 0;
async function load() {
  const key = ++request;
  failure.value = "";
  try {
    const result = await $fetch(endpoint, { query: scope.value });
    if (key === request) data.value = result;
  } catch (e) {
    if (key === request) failure.value = errorMessage(e);
  }
}
onMounted(load);
watch(scope, () => { data.value = undefined; filter.value = ""; void load(); });
watch(board, (id) => { if (!id) void load(); });
function open(id: string) {
  if (props.picker) return emit("pick", id);
  void router.push({ query: { ...route.query, board: id }, hash: route.hash });
}
function close() {
  void router.replace({ query: { ...route.query, board: undefined }, hash: route.hash });
}

const creating = ref(false);
const title = ref("");
const template = ref(0);
const target = ref("");
const source = ref<Card>();
const file = shallowRef<File>();
const removing = ref<Card>();
const confirmOpen = computed({ get: () => !!removing.value, set: v => { if (!v) removing.value = undefined; } });
const busy = ref(false);
const issue = ref("");
const targets = computed(() => {
  const copy = source.value;
  const owner = copy?.owner ?? at.value?.owner;
  const options = (data.value?.places ?? []).filter(p => p.writable && (!owner || owner.id === p.id ||
    (copy && owner.kind === "customer" && p.kind === "engagement" && p.customerId === owner.id)));
  const choices = options.map(p => ({ ...p, label: labels[p.kind] + " · " + p.name }));
  if (owner?.kind === "finding" && (at.value?.writable ?? places.value.get(copy?.engagementId ?? "")?.writable)) {
    return [{ ...owner, label: labels.finding + " · " + (copy?.finding || at.value?.label) }];
  }
  return choices;
});
const canCreate = computed(() => at.value ? at.value.writable : data.value?.places.some(p => p.writable));
function begin(copy?: Card) {
  source.value = copy;
  title.value = copy ? $t('plugins.boards.copyTitle', { title: copy.title }).slice(0, 120) : "";
  target.value = copy || at.value || targets.value.length === 1 ? targets.value[0]?.id || "" : "";
  file.value = undefined;
  template.value = 0;
  issue.value = "";
  creating.value = true;
}
function choose(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0];
  if (file.value && !title.value) title.value = file.value.name.replace(/\.excalidraw$/i, "").slice(0, 120);
}
async function create() {
  const owner = targets.value.find(p => p.id === target.value);
  if (!owner || busy.value) return;
  busy.value = true;
  issue.value = "";
  try {
    const scene = file.value ? await importDrawing(file.value) : template.value ? await starter(template.value) : undefined;
    const result = await $fetch(endpoint, { method: "POST", body: {
      owner: { id: owner.id, kind: owner.kind }, title: title.value.trim() || $t('plugins.boards.untitled'), copy: source.value?.id,
      scene, preview: scene ? await thumbnail(scene) : undefined,
    } });
    creating.value = false;
    query.value = "";
    filter.value = "";
    open(result.id);
  } catch (e) { issue.value = e instanceof Error && !("data" in e) ? e.message : errorMessage(e); }
  finally { busy.value = false; }
}
async function remove() {
  if (!removing.value) return;
  busy.value = true;
  try {
    await $fetch(endpoint + "/" + removing.value.id, { method: "DELETE", query: { revision: removing.value.revision } });
    removing.value = undefined;
    await load();
  } catch (e) { toast.error(errorMessage(e)); }
  finally { busy.value = false; }
}
function writable(b: Card) {
  return props.findingId ? at.value?.writable : places.value.get(b.engagementId ?? b.owner.id)?.writable;
}
</script>

<template>
  <section :class="!compact && 'py-6 sm:py-8'">
    <header v-if="!picker" class="flex flex-wrap items-center justify-between gap-3">
      <div v-if="!compact">
        <NuxtLink v-if="customer" to="/plugins/whiteboards/boards" class="text-xs font-medium text-accent">{{ $t('plugins.boards.allBoards') }}</NuxtLink>
        <h1 class="text-2xl font-semibold tracking-tight text-ink">{{ customer ? at?.label : $t('plugins.boards.title') }}</h1>
        <p class="mt-1 text-sm text-ink-2">{{ at ? (at.owner.kind === 'engagement' ? $t('plugins.boards.forEngagement') : at.owner.kind === 'customer' ? $t('plugins.boards.forCustomer') : $t('plugins.boards.forFinding')) : $t('plugins.boards.intro') }}</p>
      </div>
      <Button v-if="canCreate" variant="primary" icon="plus" @click="begin()">{{ $t('plugins.boards.newBoard') }}</Button>
    </header>
    <div v-if="items.length" class="flex flex-wrap items-center justify-between gap-3" :class="picker ? 'mb-4' : 'mt-6 mb-4'">
      <div v-if="!at" class="flex gap-1 overflow-x-auto">
        <button v-for="(label, tab) in tabs" :key="tab" type="button" :aria-pressed="filter === tab"
          class="rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-sunken"
          :class="filter === tab ? 'bg-accent-soft text-accent' : 'text-ink-2'" @click="filter = tab">{{ label }}</button>
      </div>
      <label class="sk-input flex h-9 w-full items-center gap-2 px-3 text-sm sm:max-w-64">
        <Icon name="search" class="text-muted" />
        <input v-model="query" type="search" :placeholder="$t('plugins.boards.search')" :aria-label="$t('plugins.boards.search')" class="min-w-0 flex-1 bg-transparent outline-none" />
      </label>
    </div>
    <div v-if="failure" class="py-8 text-sm">{{ failure }} <Button @click="load">{{ $t('plugins.boards.retry') }}</Button></div>
    <div v-else-if="!data" class="mt-6 h-40 animate-pulse rounded-xl bg-sunken" :aria-label="$t('plugins.boards.loading')" />
    <div v-else-if="!filtered.length" class="mt-5 grid justify-items-center gap-2 rounded-xl border border-dashed border-line px-5 py-10 text-center">
      <Icon name="shapes" :size="26" class="mb-1 text-accent" />
      <p class="text-sm font-medium text-ink">{{ items.length ? $t('plugins.boards.noMatch') : $t('plugins.boards.empty') }}</p>
      <p class="text-sm text-ink-2">{{ items.length ? $t('plugins.boards.another') : picker ? $t('plugins.boards.first') : canCreate ? $t('plugins.boards.start') : $t('plugins.boards.shared') }}</p>
    </div>
    <div v-else class="grid gap-4" :class="compact ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))]' : 'sm:grid-cols-2 xl:grid-cols-3'">
      <article v-for="b in filtered" :key="b.id" class="sk-card group relative min-w-0 overflow-hidden transition hover:border-accent hover:shadow-sm focus-within:border-accent">
        <div class="grid aspect-[2/1] place-items-center overflow-hidden border-b border-line bg-white p-4">
          <Icon name="shapes" :size="32" class="col-start-1 row-start-1 text-slate-300" />
          <img :src="endpoint + '/' + b.id + '/thumbnail?v=' + b.revision" loading="lazy" alt="" class="col-start-1 row-start-1 h-0 min-h-full w-full bg-white object-contain transition-transform duration-200 motion-safe:group-hover:scale-[1.025]" @error="($event.target as HTMLImageElement).hidden = true" @load="($event.target as HTMLImageElement).hidden = false" />
        </div>
        <div class="p-4">
          <div class="flex items-center gap-2 text-xs text-ink-2">
            <span class="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent">{{ labels[b.owner.kind] }}</span>
            <span class="truncate" :title="nameOf(b)">{{ nameOf(b) }}</span>
          </div>
          <h3 class="mt-2 truncate pr-7 font-semibold text-ink">
            <button type="button" class="max-w-full truncate text-left after:absolute after:inset-0" @click="open(b.id)">{{ b.title }}</button>
          </h3>
          <p class="mt-1 truncate pr-6 text-xs text-muted">{{ b.author }} · {{ timeAgo(b.updatedAt) }}</p>
          <div v-if="!picker && writable(b)" class="absolute right-2 bottom-5">
            <Menu :items="[{ label: $t('plugins.boards.copyAction'), icon: 'copy', onSelect: () => begin(b) }, { label: $t('plugins.boards.deleteAction'), icon: 'trash-2', danger: true, onSelect: () => removing = b }]" placement="bottom-end">
              <Button square icon="ellipsis" variant="ghost" :aria-label="$t('plugins.boards.options', { title: b.title })" />
            </Menu>
          </div>
        </div>
      </article>
    </div>
  </section>

  <Dialog v-model:open="creating" :title="source ? $t('plugins.boards.duplicate') : $t('plugins.boards.newBoard')">
    <form id="create-whiteboard" class="grid gap-4 text-sm" @submit.prevent="create">
      <label class="grid gap-1.5">{{ $t('plugins.boards.name') }}<input v-model="title" autofocus maxlength="120" :placeholder="$t('plugins.boards.untitled')" class="sk-input h-10 w-full px-3" /></label>
      <label class="grid gap-1.5">{{ $t('plugins.boards.target') }}
        <select v-model="target" class="sk-input h-10 w-full min-w-0 px-2" required>
          <option disabled value="">{{ $t('plugins.boards.pickScope') }}</option>
          <option v-for="o in targets" :key="o.id" :value="o.id">{{ o.label }}</option>
        </select>
      </label>
      <p v-if="source" class="text-ink-2">{{ $t('plugins.boards.independent') }}</p>
      <template v-else>
        <div class="grid grid-cols-2 gap-2">
          <button v-for="(t, i) in templates()" :key="i" type="button" :aria-pressed="!file && template === i" class="flex items-center gap-2 rounded-lg border p-3 text-left transition"
            :class="!file && template === i ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-sunken'" @click="template = i; file = undefined">
            <Icon :name="t.icon" />{{ t.name }}
          </button>
        </div>
        <label class="relative flex cursor-pointer items-center gap-2 truncate text-accent focus-within:underline">
          <Icon name="upload" />{{ file?.name || $t('plugins.boards.importFile') }}
          <input class="sr-only" type="file" accept=".excalidraw" @change="choose" />
        </label>
      </template>
      <p v-if="issue" role="alert" class="text-danger">{{ issue }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="creating = false">{{ $t('plugins.boards.cancel') }}</Button>
      <Button variant="primary" type="submit" form="create-whiteboard" :loading="busy" :disabled="!target">{{ source ? $t('plugins.boards.copy') : $t('plugins.boards.create') }}</Button>
    </template>
  </Dialog>
  <Dialog v-model:open="confirmOpen" :title="$t('plugins.boards.confirm')" size="sm">
    <p class="text-sm">{{ $t('plugins.boards.confirmText', { title: removing?.title || '' }) }}</p>
    <template #footer>
      <Button variant="ghost" @click="confirmOpen = false">{{ $t('plugins.boards.cancel') }}</Button>
      <Button variant="danger" :loading="busy" @click="remove">{{ $t('plugins.boards.delete') }}</Button>
    </template>
  </Dialog>
  <LazyWhiteboardEditor v-if="board" :key="board" :id="board" @close="close" />
</template>
