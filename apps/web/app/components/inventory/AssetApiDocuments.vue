<script setup lang="ts">
import { Button, Dialog, Icon, LoadingText, Select, TextField, toast } from "@flawtrail/ui";
import type { apiDocuments, apiVersions } from "../../../server/utils/inventory/api-documents";

const props = defineProps<{ asset: AssetDetail }>();
type Documents = Awaited<ReturnType<typeof apiDocuments>>;
type Page = Awaited<ReturnType<typeof apiVersions>>;
const url = computed(() => "/api/inventory/assets/" + props.asset.id + "/schemas");
const docs = shallowRef<Documents>([]);
const apiId = ref("");
const current = computed(() => docs.value.find(d => d.id === apiId.value));
const history = shallowRef<Page>();
const version = ref("");
const selected = computed(() => history.value?.versions.find(v => String(v.version) === version.value));
const choices = computed(() => docs.value.map(d => ({ value: d.id, label: d.host + ":" + d.port + (d.transport === "tcp" ? "" : "/" + d.transport) })));
const options = computed(() => history.value?.versions.map(v => ({
  value: String(v.version), label: "v" + v.version + " · " + formatDate(v.at, { day: "numeric", month: "short", year: "numeric" }),
})) ?? []);
const loading = ref(false);
const failed = ref(false);
const comparing = ref(false);
let request = 0;
async function load(id?: string, more = false) {
  const seq = ++request;
  loading.value = true;
  failed.value = false;
  try {
    if (!more) {
      const list = await api<Documents>(url.value, { query: { part: "list" }, quiet: true });
      if (seq !== request) return;
      docs.value = list;
      apiId.value = list.find(d => d.id === id)?.id ?? list[0]?.id ?? "";
      history.value = undefined;
      version.value = "";
    }
    if (!apiId.value) return;
    const result = await api<Page>(url.value, { query: { part: "versions", apiId: apiId.value, before: more ? history.value?.nextBefore : undefined }, quiet: true });
    if (seq !== request) return;
    history.value = more && history.value ? { ...result, versions: [...history.value.versions, ...result.versions] } : result;
    if (!more) version.value = String(result.versions[0]!.version);
  } catch {
    if (seq === request) failed.value = true;
  } finally {
    if (seq === request) loading.value = false;
  }
}
watch(url, () => { comparing.value = false; void load(); }, { immediate: true });
function download() {
  if (selected.value) downloadFile(url.value + "?part=download&apiId=" + apiId.value + "&version=" + version.value);
}

const uploading = ref(false);
const busy = ref(false);
const service = ref("");
const file = shallowRef<File>();
const host = ref("");
const picker = ref<HTMLInputElement>();
const error = ref("");
const services = computed(() => props.asset.services.map(s => ({ value: s.id, label: s.port + "/" + s.transport + (s.name ? " · " + s.name : "") })));
const scope = computed(() => props.asset.services.find(s => s.id === service.value));
function suggestHost() {
  host.value = scope.value?.endpoints.find(e => e.host)?.host || props.asset.hostname || props.asset.key;
}
function start() {
  service.value = current.value?.serviceId ?? props.asset.services.find(s => s.endpoints.some(e => e.method))?.id ?? services.value[0]!.value;
  suggestHost();
  if (current.value) host.value = current.value.host;
  file.value = undefined;
  error.value = "";
  uploading.value = true;
}
async function save() {
  if (!scope.value || !file.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { port, transport } = scope.value;
    if (file.value.size > 5 * 1024 * 1024) throw new TypeError();
    const original = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.value.arrayBuffer());
    const result = await api<{ apiId: string; version: number; already: boolean }>(url.value, {
      method: "POST", body: { port, transport, host: host.value, original }, quiet: true,
    });
    uploading.value = false;
    toast.success(result.already ? $t("inventory.apiFiles.already") : $t("inventory.apiFiles.saved", { v: result.version }));
    await load(result.apiId);
  } catch (e) {
    error.value = e instanceof TypeError ? $t("inventory.apiFiles.uploadError") : errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section v-if="failed || docs.length || asset.may.edit || !asset.services.some(s => s.endpoints.some(e => e.method))" :aria-label="$t('inventory.apiFiles.title')" class="mb-4 rounded-xl border border-line bg-panel px-4 py-3">
    <div v-if="failed" class="flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
      {{ $t("inventory.apiFiles.loadError") }} <Button size="sm" variant="ghost" @click="load()">{{ $t("inventory.routes.again") }}</Button>
    </div>
    <LoadingText v-else-if="loading && !selected">{{ $t("app.filter.loading") }}</LoadingText>
    <div v-else class="flex flex-wrap items-center gap-3">
      <div class="flex min-w-0 flex-1 basis-48 items-center gap-3">
        <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-sunken text-accent-text"><Icon name="file-code-2" :size="19" /></span>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-ink">{{ $t("inventory.apiFiles.title") }}</p>
          <p v-if="selected" class="mt-0.5 truncate text-xs text-muted" :title="fullDate(selected.at)">
            <template v-if="choices.length === 1">{{ choices[0]?.label }} · </template>{{ selected.format.toUpperCase() }} · {{ $t("inventory.apiFiles.routeCount", { n: selected.routes }) }}
          </p>
          <p v-else class="mt-0.5 text-xs text-muted">{{ asset.may.edit ? $t("inventory.apiFiles.none") : $t("inventory.apiFiles.noUploads") }}</p>
        </div>
      </div>
      <Select v-if="choices.length > 1" v-model="apiId" :options="choices" :aria-label="$t('inventory.apiFiles.host')" class="min-w-0 max-w-full sm:max-w-64 max-sm:w-full" @update:model-value="load(apiId)" />
      <template v-if="selected">
        <Select v-model="version" :options="options" :aria-label="$t('inventory.apiFiles.version')" class="min-w-0 max-sm:w-full" />
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <Button v-if="options.length > 1" icon="git-compare" size="sm" @click="comparing = true">{{ $t("inventory.apiFiles.compareShort") }}</Button>
          <Button v-if="asset.may.export && asset.may.originals" icon="file-down" size="sm" @click="download">{{ $t("inventory.routes.saveVersion", { v: version }) }}</Button>
          <Button v-if="asset.may.edit" size="sm" variant="ghost" icon="upload" square :aria-label="$t('inventory.apiFiles.upload')" :title="$t('inventory.apiFiles.upload')" @click="start" />
        </div>
      </template>
      <Button v-else-if="asset.may.edit" size="sm" icon="upload" @click="start">{{ $t("inventory.apiFiles.save") }}</Button>
    </div>
    <Button v-if="history?.nextBefore" variant="ghost" size="sm" :loading="loading" @click="load(apiId, true)">{{ $t("inventory.apiFiles.older") }}</Button>

    <AssetApiChanges v-if="comparing && current" v-model:open="comparing" :url="url" :api-id="apiId" :name="current.host + ':' + current.port" :version="version" :options="options" />
    <Dialog v-model:open="uploading" :title="$t('inventory.apiFiles.save')" :description="$t('inventory.apiFiles.about')">
      <form id="upload-openapi" class="space-y-4" @submit.prevent="save">
        <Select v-model="service" :options="services" :label="$t('inventory.apiFiles.service')" @update:model-value="suggestHost" />
        <TextField v-model="host" :label="$t('inventory.apiFiles.host')" :maxlength="253" />
        <div class="rounded-lg border border-dashed border-line p-4 text-center">
          <input ref="picker" class="hidden" type="file" accept=".json,.yaml,.yml" @change="file = picker?.files?.[0]; error = ''" />
          <Button icon="file-code-2" type="button" @click="picker?.click()">{{ $t("inventory.apiFiles.pick") }}</Button>
          <p v-if="file" class="mt-2 text-sm font-medium break-all">{{ file.name }}</p>
          <p class="mt-2 text-xs text-muted">{{ $t("inventory.apiFiles.types") }}</p>
        </div>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="uploading = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" type="submit" form="upload-openapi" :disabled="!file || !host.trim()" :loading="busy">{{ $t("inventory.apiFiles.upload") }}</Button>
      </template>
    </Dialog>
  </section>
</template>
