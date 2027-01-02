<script setup lang="ts">
import { Badge, Button, CodeEditor, LoadingText } from "@flawtrail/ui";
import type { routeHistory } from "../../../server/utils/inventory/route-history";

const props = defineProps<{ url: string; route: string; mayExport: boolean }>();
const comparing = ref(false);
type Page = Awaited<ReturnType<typeof routeHistory>>;
const timeline = shallowRef<Page>();
const older = ref<number[]>([]);
const comparable = computed(() => !!older.value.length || !!timeline.value?.nextBefore ||
  new Set(timeline.value?.revisions.map(r => r.schemaVersion).filter(Boolean)).size > 1);
function eventLabel(change: string) {
  switch (change) {
    case "added": case "restored": case "removed": case "missing": case "schema": case "cleared": case "status": case "baseline":
      return $t(`inventory.routes.events.${change}`);
    default: return $t("inventory.routes.events.details");
  }
}
const version = ref<number>();
const code = shallowRef<string>();
const failed = ref(false);
let request = 0;

async function load() {
  const id = ++request;
  failed.value = false;
  code.value = undefined;
  try {
    if (version.value) {
      const file = await api<{ text: string }>(props.url, { query: { part: "schema", version: version.value }, quiet: true });
      if (id === request) code.value = file.text;
    } else {
      timeline.value = undefined;
      const page = await api<Page>(props.url, { query: { part: "history", before: older.value.at(-1) }, quiet: true });
      if (id === request) timeline.value = page;
    }
  } catch {
    if (id === request) failed.value = true;
  }
}
function open(value?: number) {
  version.value = value;
  if (value) void load();
  else {
    request++;
    failed.value = false;
    code.value = undefined;
  }
}
onMounted(load);
</script>

<template>
  <div class="p-4">
    <div v-if="version" class="mb-3 flex items-center justify-between gap-2">
      <Button size="sm" variant="ghost" icon="arrow-left" @click="open()">{{ $t("inventory.routes.history") }}</Button>
      <Button v-if="mayExport && code" size="sm" icon="file-down" @click="downloadFile(url + '?part=download&version=' + version)">{{ $t("inventory.routes.saveVersion", { v: version }) }}</Button>
      <Badge v-else tone="accent">{{ $t("inventory.routes.specAt", { v: version }) }}</Badge>
    </div>
    <p v-if="failed" role="alert" class="text-sm text-danger">
      {{ $t("inventory.routes.loadError") }}
      <Button variant="ghost" size="sm" @click="load">{{ $t("inventory.routes.again") }}</Button>
    </p>
    <CodeEditor v-else-if="version && code" :model-value="code" language="json" readonly min-height="6rem" :aria-label="$t('inventory.routes.operation')" class="sk-scroll max-h-[min(48dvh,28rem)]" />
    <template v-else-if="!version && timeline">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p class="flex-1 basis-44 text-xs leading-relaxed text-muted">{{ $t("inventory.routes.evidence") }}</p>
        <Button v-if="comparable" size="sm" icon="git-compare" @click="comparing = true">{{ $t("inventory.routes.compare") }}</Button>
      </div>
      <AssetSchemaDiff v-if="comparable" v-model:open="comparing" :url="url" :route="route" :may-export="mayExport" />
      <ol class="sk-scroll max-h-[min(55dvh,31rem)] overflow-auto">
        <li v-for="r in timeline.revisions" :key="r.version" class="relative flex items-start gap-3 pb-5 last:pb-0">
          <span class="flex w-9 shrink-0 justify-center rounded-md bg-sunken py-1 font-mono text-xs font-semibold text-ink-2">v{{ r.version }}</span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center justify-between gap-1">
              <span class="text-[0.8125rem] font-semibold" :class="r.state === 'removed' ? 'text-danger' : r.state === 'missing' ? 'text-warning' : 'text-ink'">
                {{ r.changes.map(eventLabel).join(' · ') }}
              </span>
              <Badge v-if="r.status" :tone="r.status >= 400 ? 'warning' : 'neutral'">{{ r.status }}</Badge>
            </div>
            <p class="mt-1 text-xs text-muted [overflow-wrap:anywhere]">{{ fullDate(r.observedAt) }}</p>
            <p v-if="r.source" class="mt-1 text-xs text-muted [overflow-wrap:anywhere]">{{ r.source }}</p>
            <Button v-if="r.schemaVersion" variant="ghost" size="sm" class="mt-1 -ml-2" icon="file-code-2" @click="open(r.schemaVersion)">
              {{ $t("inventory.routes.specAt", { v: r.schemaVersion }) }}
            </Button>
          </div>
        </li>
      </ol>
      <div v-if="older.length || timeline.nextBefore" class="mt-3 flex justify-between gap-3 border-t border-line pt-3">
        <Button variant="ghost" size="sm" :disabled="!older.length" @click="older.pop(); load()">{{ $t("inventory.routes.newer") }}</Button>
        <Button variant="ghost" size="sm" :disabled="!timeline.nextBefore" @click="timeline.nextBefore && older.push(timeline.nextBefore); load()">{{ $t("inventory.routes.older") }}</Button>
      </div>
    </template>
    <LoadingText v-else>{{ $t("app.filter.loading") }}</LoadingText>
  </div>
</template>
