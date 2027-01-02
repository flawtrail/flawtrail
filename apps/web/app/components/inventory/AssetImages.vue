<script setup lang="ts">
import { Button, EmptyState, Icon, LoadingText, Select, Spinner, toast } from "@flawtrail/ui";

// What an asset looks like: the screenshots that people, agents and plugins added. A new one never takes the place of an
// older one, so any two of them can be put side by side. One picture that is pasted or dropped waits in a form, where
// something in it can be blacked out before it is sent. Several are sent at once.
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();

const { me } = useMe();
const { data, error, refresh, pending } = canFail(await useFetch(`/api/inventory/assets/${props.asset.id}/images`, { key: `asset-images-${props.asset.id}` }));
const items = computed(() => data.value?.items ?? []);
const mayAdd = computed(() => props.asset.may.edit && !me.value?.demo);
async function changed() {
  await refresh();
  emit("changed");
}

// ── Which ones ──
const service = ref("");
const days = ref("");
const ports = computed(() => [...new Map(items.value.flatMap((i) => (i.service ? [[i.service.id, i.service] as const] : []))).values()].sort((a, b) => a.port - b.port));
const services = computed(() => [{ value: "", label: $t("inventory.images.allServices") }, ...ports.value.map((s) => ({ value: s.id, label: [`${s.port}/${s.transport}`, serviceName(s.name)].filter(Boolean).join(" ") })), ...(items.value.some((i) => !i.service) ? [{ value: "none", label: $t("inventory.images.noService") }] : [])]);
const periods = computed(() => [{ value: "", label: $t("inventory.images.anyDate") }, ...["7", "30", "90", "365"].map((n) => ({ value: n, label: $t("inventory.images.lastDays", { count: Number(n) }) }))]);
const shown = computed(() => items.value.filter((i) => (!service.value || (i.service?.id ?? "none") === service.value) && (!days.value || Date.now() - Date.parse(imageAt(i)) < Number(days.value) * 86_400_000)));
const chosen = ref<string | null>(null);
const current = computed(() => shown.value.find((i) => i.id === chosen.value) ?? shown.value[0] ?? null);

// ── Looking ──
const viewing = ref(false);
function view(id: string) {
  chosen.value = id;
  viewing.value = true;
}
const comparing = ref<{ left: string; right: string } | null>(null);
/** What comparing starts with: a page that there is more than one of. */
const comparable = computed(() => [current.value, ...shown.value].find((i) => i && shown.value.some((x) => sameImagePlace(x, i))) ?? current.value);
function compare(i: AssetImage | null) {
  const before = i && imageBefore(i, items.value);
  if (!i || !before) return;
  viewing.value = false;
  const [left, right] = imageAt(before) <= imageAt(i) ? [before, i] : [i, before];
  comparing.value = { left: left.id, right: right.id };
}

// ── Adding ──
const adding = ref(false);
const picked = shallowRef<File | null>(null);
const sending = ref(0);
const dragging = ref(false);
async function add(files: File[]) {
  const rules = data.value?.rules;
  if (!files.length || !rules) return;
  if (me.value?.demo) return void toast.error(NO_UPLOADS);
  const ok = files.filter((f) => isImageFile(f, rules));
  const other = files.find((f) => !ok.includes(f));
  if (other) toast.error($t("inventory.images.notOne", { name: other.name }), { description: $t("inventory.images.formats", { formats: imageFormats(rules), max: rules.maxMb }) });
  if (!ok.length) return;
  if (ok.length === 1) {
    picked.value = ok[0]!;
    adding.value = true;
    return;
  }
  let added = 0;
  for (const f of ok) {
    sending.value++;
    try {
      const { already } = await sendImage(props.asset.id, f, { caption: captionFrom(f.name), serviceId: service.value && service.value !== "none" ? service.value : null, capturedAt: new Date(f.lastModified).toISOString() });
      if (!already) added++;
    } catch (e) {
      toast.error($t("inventory.images.notAdded", { name: f.name }), { description: errorMessage(e) });
    } finally {
      sending.value--;
    }
  }
  if (added) toast.success($t("inventory.images.added", { count: added }));
  await changed();
}
function onPaste(e: ClipboardEvent) {
  if (!mayAdd.value || isWriting(e.target) || hasOverlay()) return;
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  void add(files);
}
onMounted(() => window.addEventListener("paste", onPaste));
onBeforeUnmount(() => window.removeEventListener("paste", onPaste));
function onDrop(e: DragEvent) {
  dragging.value = false;
  if (mayAdd.value) void add([...(e.dataTransfer?.files ?? [])]);
}
function start() {
  picked.value = null;
  adding.value = true;
}
async function added(id: string) {
  service.value = days.value = "";
  chosen.value = id;
  await changed();
}

// ── Changing ──
const editing = ref<AssetImage | null>(null);
const sharing = ref<{ image: AssetImage; with: "finding" | "outside" } | null>(null);
function blackOut(i: AssetImage) {
  viewing.value = false;
  sharing.value = null;
  blackOutAssetImage(i, props.asset.may.originals, changed);
}
/** The viewer closes first: a dialog on a dialog hides what it is about. */
function instead(work: () => void) {
  viewing.value = false;
  work();
}
</script>

<template>
  <LoadFailed v-if="error" :title="$t('inventory.images.failed')" :again="refresh" />
  <LoadingText v-else-if="pending && !data">{{ $t("app.filter.loading") }}</LoadingText>
  <section
    v-else
    :aria-label="$t('inventory.asset.tabs.screenshots')"
    :class="['rounded-md transition-shadow', dragging && 'ring-2 ring-accent ring-offset-4 ring-offset-bg']"
    @dragover.prevent="mayAdd && (dragging = true)"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <EmptyState v-if="!items.length" icon="image" :title="$t('inventory.images.none')" :description="$t(mayAdd ? 'inventory.images.noneHelp' : 'inventory.images.noneSee')">
      <Button v-if="mayAdd" icon="plus" :loading="!!sending" @click="start">{{ $t("inventory.images.add") }}</Button>
    </EmptyState>
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <Select v-if="services.length > 2" v-model="service" :aria-label="$t('inventory.ports.service')" :options="services" class="min-w-36 flex-1 sm:w-44 sm:flex-none" />
        <Select v-if="items.length > 1" v-model="days" :aria-label="$t('inventory.images.date')" :options="periods" class="min-w-36 flex-1 sm:w-44 sm:flex-none" />
        <span class="ml-auto flex items-center gap-2">
          <Spinner v-if="sending" :size="14" />
          <Button v-if="shown.length > 1" variant="ghost" icon="columns-2" @click="compare(comparable)">{{ $t("inventory.images.compare") }}</Button>
          <Button v-if="mayAdd" variant="primary" icon="plus" @click="start">{{ $t("inventory.images.add") }}</Button>
        </span>
      </div>
      <p v-if="!shown.length" class="py-10 text-center text-sm text-muted">{{ $t("inventory.images.noMatch") }}</p>
      <ul v-else class="mt-4 grid gap-x-5 gap-y-6 @[26rem]/page:grid-cols-2 @[46rem]/page:grid-cols-3">
        <li v-for="i in shown" :key="i.id" class="min-w-0">
          <button type="button" :class="['relative block aspect-video w-full overflow-hidden rounded-md border bg-sunken outline-offset-2 transition-colors', current?.id === i.id ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong']" :aria-label="$t('inventory.images.open', { name: imageName(i) })" @focus="chosen = i.id" @click="view(i.id)">
            <img :src="assetImageUrl(i, { light: true })" alt="" loading="lazy" class="size-full object-cover object-left-top" />
          </button>
          <p class="mt-2 truncate text-sm font-medium text-ink" :title="imageName(i)">{{ imageName(i) }}</p>
          <p class="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 text-xs text-muted">
            <span v-if="imagePort(i)" class="font-mono">{{ imagePort(i) }}</span>
            <span v-if="i.source">{{ i.from?.ref ? $t("inventory.images.fromFinding", { ref: i.from.ref }) : sourceLabel(i.source) }}</span>
            <time :datetime="imageAt(i)" :title="fullDate(imageAt(i))">{{ timeAgo(imageAt(i)) }}</time>
            <span v-if="i.primary" class="inline-flex items-center gap-1 text-ink-2"><Icon name="star" :size="11" />{{ $t("inventory.images.main") }}</span>
            <span v-if="i.redacted" class="inline-flex items-center gap-1"><Icon name="eye-off" :size="11" />{{ $t("inventory.images.redacted") }}</span>
          </p>
        </li>
      </ul>
      <div v-if="current" class="mt-7 border-t border-line pt-5">
        <h2 class="text-sm font-semibold text-ink">{{ imageName(current) }}</h2>
        <AssetImageFacts :image="current" class="mt-3 max-w-2xl" />
      </div>
    </template>

    <AssetImageViewer v-model:open="viewing" v-model:shown="chosen" :images="shown" :asset="asset" :rules="data?.rules" @changed="changed" @compare="compare" @black-out="blackOut" @edit="(i) => instead(() => (editing = i))" @share="(i, w) => instead(() => (sharing = { image: i, with: w }))" />
    <AssetImageCompare v-if="comparing" v-model="comparing" :images="items" />
    <AssetImageForm v-if="adding && data" :asset="asset" :rules="data.rules" :picked="picked" :service="service === 'none' ? '' : service" @done="added" @closed="adding = false" />
    <AssetImageForm v-if="editing && data" :asset="asset" :rules="data.rules" :image="editing" @done="changed" @closed="editing = null" />
    <AssetImageShare v-if="sharing && data" :asset="asset" :image="sharing.image" :to="sharing.with" :check="data.rules.check" @done="changed" @closed="sharing = null" @black-out="blackOut" />
  </section>
</template>
