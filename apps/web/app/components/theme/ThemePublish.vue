<script setup lang="ts">
import { Button, Checkbox, Dialog, LoadingText, TextField } from "@flawtrail/ui";

// Before a version of a theme is published: which reports get it, which stay as
// they are, and a way to see what changes on their pages first.
const open = defineModel<boolean>("open", { default: false });
const props = defineProps<{ id: string; next: number; suggestion?: string; compare?: boolean; /** `keep` are the engagements that stay on the version they have. False when it wasn't published after all. */ publish: (note: string, keep: string[]) => Promise<boolean> }>();
const emit = defineEmits<{ compare: [] }>();

const reports = ref<ThemeReports | null>(null);
const keep = ref<string[]>([]);
const note = ref("");
const busy = ref(false);
const failed = ref(false);
async function look() {
  reports.value = null;
  keep.value = [];
  reports.value = await api<ThemeReports>(`/api/themes/${props.id}/reports`, { quiet: true }).catch(() => null);
  failed.value = !reports.value;
}
watch(open, (v) => {
  if (!v) return;
  note.value = props.suggestion ?? "";
  failed.value = false;
  void look();
});
const SHOWN = 6;
const count = (of: ThemeReports["change"]) => of.items.length + of.more;
const changing = computed(() => (reports.value ? count(reports.value.change) - keep.value.length : 0));
const staying = computed(() => reports.value?.stay ?? { items: [], more: 0 });
// The first version has nothing before it to stay on.
const choose = computed(() => props.next > 1);
const get = (id: string, on: boolean) => (keep.value = on ? keep.value.filter((k) => k !== id) : [...keep.value, id]);
async function publish() {
  busy.value = true;
  try {
    if (await props.publish(note.value, keep.value)) open.value = false;
  } catch (e) {
    // One of them was delivered or changed in the meantime.
    if (keep.value.length) await look();
    throw e;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Publish version ${next}?`" size="md">
    <div class="flex flex-col gap-4 text-sm">
      <LoadFailed v-if="failed" title="Couldn't load the reports that use this theme" :again="look" compact />
      <LoadingText v-else-if="!reports">Finding reports that use this theme…</LoadingText>
      <template v-else>
        <section v-if="count(reports.change)">
          <h3 aria-live="polite" class="font-semibold text-ink">{{ changing ? `${plural(changing, "draft report")} will switch to version ${next}` : "No draft reports will change" }}</h3>
          <p v-if="choose && reports.change.items.some((e) => e.may)" class="mt-0.5 text-muted">Untick a report to keep its current version. You can switch it later.</p>
          <ul class="sk-scroll -mx-1 mt-2 flex max-h-56 flex-col gap-1.5 overflow-y-auto px-1 py-0.5">
            <li v-for="e in reports.change.items" :key="e.id">
              <Checkbox v-if="choose" :model-value="!keep.includes(e.id)" :disabled="!e.may" :label="`${e.code} ${e.title}`" :help="e.may ? undefined : 'Only the engagement lead can change this'" @update:model-value="(on) => get(e.id, on)" />
              <template v-else>{{ e.code }} {{ e.title }}</template>
            </li>
          </ul>
          <p v-if="reports.change.more" class="mt-1.5 text-muted">{{ reports.change.items.length ? `And ${reports.change.more} you don't have access to` : "You don't have access to any of them" }}</p>
        </section>
        <p v-else class="text-ink-2">No draft reports will change.</p>
        <section v-if="count(staying)">
          <h3 class="font-semibold text-ink">{{ count(staying) === 1 ? "1 report keeps its version" : `${count(staying)} reports keep their version` }}</h3>
          <ul class="mt-1 flex flex-col text-ink-2">
            <li v-for="e in staying.items.slice(0, SHOWN)" :key="e.id" class="flex min-w-0 gap-2 py-0.5">
              <NuxtLink :to="`/engagements/${e.id}/settings#theme`" class="min-w-0 truncate sk-link">{{ e.code }} {{ e.title }}</NuxtLink>
              <span class="shrink-0 text-muted">version {{ e.version }}</span>
            </li>
            <li v-if="count(staying) > Math.min(SHOWN, staying.items.length)" class="py-0.5 text-muted">
              {{ [staying.items.length > SHOWN && `${staying.items.length - SHOWN} more`, staying.more && `${staying.more} you don't have access to`].filter(Boolean).join(", and ") }}
            </li>
          </ul>
        </section>
        <p class="text-muted">Delivered reports don't change.</p>
      </template>
      <div v-if="compare"><Button variant="secondary" size="sm" icon="eye" @click="((open = false), emit('compare'))">Compare pages</Button></div>
      <TextField v-model="note" label="What changed" placeholder="e.g. New logo and warmer accent" size="sm" @keydown.enter="publish" />
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :loading="busy" :disabled="!reports" @click="publish">Publish version {{ next }}</Button>
    </template>
  </Dialog>
</template>
