<script setup lang="ts">
import type { InternalApi } from "nitropack/types";
import { Button, Checkbox, Dialog, Icon, LoadingText } from "@flawtrail/ui";

// Every theme with a new version in one place: what is new in each, and all of
// them, or those someone ticks, into their drafts. Nothing is published here.
const open = defineModel<boolean>("open", { default: false });
const props = defineProps<{ themes: { id: string; name: string }[] }>();
const emit = defineEmits<{ updated: [] }>();

type About = InternalApi["/api/themes/:id/update"]["get"];
interface Row {
  id: string;
  name: string;
  about: About | null;
  chosen: boolean;
  state: "" | "busy" | "done" | "nothing" | "failed";
  problem: string;
}
const rows = ref<Row[]>([]);
const loading = ref(false);
async function look(v: boolean) {
  if (!v) return;
  loading.value = true;
  const found = await Promise.all(
    props.themes.map(async ({ id, name }): Promise<Row> => {
      try {
        return { id, name, about: await api<About>(`/api/themes/${id}/update`, { quiet: true }), chosen: true, state: "", problem: "" };
      } catch (e) {
        return { id, name, about: null, chosen: false, state: "failed", problem: errorMessage(e) };
      }
    }),
  );
  rows.value = found;
  loading.value = false;
}
watch(open, look, { immediate: true });

const waiting = computed(() => rows.value.filter((r) => r.chosen && !r.state));
const finished = computed(() => rows.value.some((r) => r.state === "done" || r.state === "nothing"));
const busy = ref(false);
async function take() {
  busy.value = true;
  // One after the other: two that bring the same component would both add it.
  for (const r of [...waiting.value]) {
    r.state = "busy";
    try {
      const done = await api<{ nothingNew: boolean }>(`/api/themes/${r.id}/update`, { method: "POST", body: { sha256: r.about!.sha256 }, quiet: true });
      r.state = done.nothingNew ? "nothing" : "done";
    } catch (e) {
      r.state = "failed";
      r.problem = errorMessage(e);
    }
  }
  busy.value = false;
  emit("updated");
}
</script>

<template>
  <Dialog v-model:open="open" title="Theme updates" description="Updates are added to the theme drafts, and your own changes are kept. Reports don't change until you publish." size="lg">
    <LoadingText v-if="loading" class="py-4">Loading updates…</LoadingText>
    <ul v-else class="divide-y divide-line border-y border-line text-sm">
      <li v-for="r in rows" :key="r.id" class="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
        <component :is="r.state ? 'div' : Checkbox" v-model="r.chosen" class="min-w-0 flex-1">
          <span class="font-medium text-ink [overflow-wrap:anywhere]">{{ r.name }}</span>
          <span v-if="r.about" class="mt-0.5 block text-ink-2">Version {{ r.about.from }} to {{ r.about.to }}</span>
          <span v-for="n in r.about?.notes" :key="n.version" class="mt-1 block whitespace-pre-line text-muted [overflow-wrap:anywhere]"><template v-if="r.about!.notes.length > 1">{{ n.version }}: </template>{{ n.notes.replace(/^[-*] /gm, "• ") }}</span>
        </component>
        <p v-if="r.state" role="status" :class="['flex items-center gap-1.5', r.state === 'failed' ? 'text-danger' : 'text-ink-2']">
          <Spinner v-if="r.state === 'busy'" :size="12" />
          <Icon v-else :name="r.state === 'failed' ? 'circle-alert' : 'circle-check'" :size="14" :class="r.state !== 'failed' && 'text-success'" />
          <template v-if="r.state === 'busy'">Updating draft</template>
          <NuxtLink v-else-if="r.state === 'done'" :to="`/settings/themes/${r.id}?compare=1`" class="font-medium sk-link">View changes</NuxtLink>
          <template v-else>{{ r.state === "nothing" ? "No changes: you have already changed everything this version updates" : r.problem }}</template>
        </p>
      </li>
    </ul>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ finished ? "Close" : "Cancel" }}</Button>
      <Button v-if="!finished || waiting.length" variant="primary" :loading="busy" :disabled="!waiting.length" @click="take">{{ waiting.length === 1 ? "Update draft" : `Update ${waiting.length} drafts` }}</Button>
    </template>
  </Dialog>
</template>
