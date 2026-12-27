<script setup lang="ts">
import type { InternalApi } from "nitropack/types";
import { Button, Dialog, ErrorText, LoadingText } from "@flawtrail/ui";

// A newer version of a theme from elsewhere: what is new, what stays because
// it was changed here, and how it looks. It goes into the draft only.
const open = defineModel<boolean>("open", { default: false });
const props = defineProps<{ id: string; name: string; before?: () => Promise<unknown> }>();
const emit = defineEmits<{ updated: [r: { id: string; version: string; nothingNew: boolean }] }>();

const about = ref<InternalApi["/api/themes/:id/update"]["get"] | null>(null);
const problem = ref("");
const busy = ref(false);
async function look(v: boolean) {
  about.value = null;
  problem.value = "";
  if (!v) return;
  try {
    if ((await props.before?.()) === false) throw new Error("Your latest changes couldn't be saved. Try again.");
    about.value = await api(`/api/themes/${props.id}/update`, { quiet: true });
  } catch (e) {
    problem.value = errorMessage(e);
  }
}
// The list makes this when someone asks for a version, open from the start.
watch(open, look, { immediate: true });
async function take() {
  busy.value = true;
  problem.value = "";
  try {
    const version = about.value!.to;
    const { nothingNew } = await api<{ nothingNew: boolean }>(`/api/themes/${props.id}/update`, { method: "POST", body: { sha256: about.value!.sha256 }, quiet: true });
    open.value = false;
    emit("updated", { id: props.id, version, nothingNew });
  } catch (e) {
    problem.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="about ? `Version ${about.to} of ${name}` : name" size="md">
    <LoadingText v-if="!about && !problem" class="py-4">Looking at the new version…</LoadingText>
    <div v-if="about" class="flex flex-col gap-4 text-sm">
      <p class="flex flex-wrap items-center gap-2 text-muted">You have version {{ about.from }}. <PluginTrust :trust="about.trust" /></p>
      <section v-if="about.notes.length" aria-label="What is new" class="flex flex-col gap-3">
        <div v-for="n in about.notes" :key="n.version"><h3 class="font-semibold text-ink">New in {{ n.version }}</h3><p class="mt-0.5 whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ n.notes }}</p></div>
      </section>
      <section aria-label="What stays">
        <h3 class="font-semibold text-ink">What you changed stays</h3>
        <p class="mt-0.5 text-ink-2">Your name and logos<template v-if="about.changed.length">, and also: {{ listed(about.changed.slice(0, 12)) }}<template v-if="about.changed.length > 12"> and {{ about.changed.length - 12 }} more</template></template>. Everything else becomes as in the new version.</p>
      </section>
      <p class="text-ink-2">It goes into the draft, so you can see what changes on your pages, and undo it. Reports being worked on get it when you publish, delivered reports never do.</p>
    </div>
    <ErrorText v-if="problem" class="mt-3">{{ problem }}</ErrorText>
    <template #footer>
      <Button variant="ghost" @click="open = false">Not now</Button>
      <Button v-if="about" variant="primary" :loading="busy" @click="take">Put it in the draft</Button>
    </template>
  </Dialog>
</template>
