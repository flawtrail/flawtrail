<script setup lang="ts">
import { Button, Dialog, LoadingText, TextField } from "@flawtrail/ui";

// Before a version of a theme is published: which reports get it, which stay as
// they are, and a way to see what changes on their pages first.
const open = defineModel<boolean>("open", { default: false });
const props = defineProps<{ id: string; next: number; suggestion?: string; compare?: boolean; /** False when it wasn't published after all. */ publish: (note: string) => Promise<boolean> }>();
const emit = defineEmits<{ compare: [] }>();

const reports = ref<ThemeReports | null>(null);
const note = ref("");
const busy = ref(false);
watch(open, async (v) => {
  if (!v) return;
  note.value = props.suggestion ?? "";
  reports.value = null;
  reports.value = await api<ThemeReports>(`/api/themes/${props.id}/reports`).catch(() => null);
});
const SHOWN = 6;
const count = (of: ThemeReports["change"]) => of.items.length + of.more;
async function publish() {
  busy.value = true;
  try {
    if (await props.publish(note.value)) open.value = false;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Publish version ${next}?`" size="md">
    <div class="flex flex-col gap-4 text-sm">
      <LoadingText v-if="!reports">Looking for the reports that use it…</LoadingText>
      <template v-else>
        <section v-for="g in [{ of: reports.change, title: `${plural(count(reports.change), 'report')} being worked on will look like version ${next}` }, { of: reports.stay, title: `${count(reports.stay)} ${count(reports.stay) === 1 ? 'stays' : 'stay'} on the version ${count(reports.stay) === 1 ? 'it has' : 'they have'}` }].filter((g) => count(g.of))" :key="g.title">
          <h3 class="font-semibold text-ink">{{ g.title }}</h3>
          <ul class="mt-1 flex flex-col text-ink-2">
            <li v-for="e in g.of.items.slice(0, SHOWN)" :key="e.id" class="flex min-w-0 gap-2 py-0.5">
              <NuxtLink :to="`/engagements/${e.id}/settings#theme`" class="min-w-0 truncate text-accent hover:underline">{{ e.code }} {{ e.title }}</NuxtLink>
              <span v-if="e.version" class="shrink-0 text-muted">version {{ e.version }}</span>
            </li>
            <li v-if="count(g.of) > Math.min(SHOWN, g.of.items.length)" class="py-0.5 text-muted">
              {{ [g.of.items.length > SHOWN && `${g.of.items.length - SHOWN} more`, g.of.more && `${g.of.more} that you can't open`].filter(Boolean).join(", and ") }}
            </li>
          </ul>
        </section>
        <p v-if="!count(reports.change)" class="text-ink-2">No report being worked on will change.</p>
        <p class="text-muted">
          <template v-if="count(reports.change)">To leave one as it is, turn on Keep this version in its settings first. </template>Delivered reports never change.
        </p>
      </template>
      <div v-if="compare"><Button variant="secondary" size="sm" icon="eye" @click="((open = false), emit('compare'))">See what changes on the pages</Button></div>
      <TextField v-model="note" label="What changed" placeholder="e.g. New logo and warmer accent" size="sm" @keydown.enter="publish" />
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :loading="busy" @click="publish">Publish version {{ next }}</Button>
    </template>
  </Dialog>
</template>
