<script setup lang="ts">
import { CLEAN_UP_MONTHS_MAX, cleanUpWords, type CleanUp } from "@flawtrail/core";
import { Button, EmptyState, Icon, Notice, StatusMark, Switch, toast } from "@flawtrail/ui";

// Deleting parts of old engagements after a time, and what is coming up. Off unless an
// administrator turns it on, and nothing goes that wasn't announced for 30 days.

useHead({ title: "Old engagements" });
definePageMeta({ middleware: [() => (useMe().can("settings.manage") ? undefined : navigateTo("/settings"))] });

interface Row {
  what: CleanUp[];
  dueAt: string;
  announced: boolean;
  waits: string;
  engagement: { id: string; code: string; title: string; customer: string | null; lock: string; deliveredAt: string; keepUntil: string | null; keepReason: string };
}
interface Data {
  cleanUpMonths: number;
  cleanUpWhat: CleanUp[];
  customers: { id: string; name: string; cleanUpMonths: number; cleanUpWhat: string[] }[];
  locked: number;
  total: number;
  comingUp: Row[];
}
const { data, refresh } = await useFetch<Data>("/api/settings/old-engagements");
const { me } = useMe();

const form = reactive({ on: false, months: 24, what: [] as CleanUp[] });
const fromSaved = () => ({ on: !!data.value?.cleanUpMonths, months: data.value?.cleanUpMonths || 24, what: data.value?.cleanUpWhat.length ? [...data.value.cleanUpWhat] : (["evidence"] as CleanUp[]) });
Object.assign(form, fromSaved());
const dirty = computed(() => (form.on ? JSON.stringify(form) !== JSON.stringify(fromSaved()) : !!data.value?.cleanUpMonths));
const wrong = computed(() => {
  if (!form.on) return null;
  if (!(form.months >= 1 && form.months <= CLEAN_UP_MONTHS_MAX)) return `Between 1 and ${CLEAN_UP_MONTHS_MAX} months.`;
  return form.what.length ? null : "Choose at least one thing.";
});
const saving = ref(false);
async function save() {
  if (wrong.value || saving.value) return;
  saving.value = true;
  try {
    await api("/api/settings", { method: "PATCH", body: form.on ? { cleanUpMonths: Math.round(form.months), cleanUpWhat: form.what } : { cleanUpMonths: 0 } });
    await refresh();
    Object.assign(form, fromSaved());
    toast.success("Settings saved", { description: form.on ? "Nothing is deleted before it has been announced for 30 days." : "What was announced isn't deleted." });
  } catch {
    // api() said why.
  } finally {
    saving.value = false;
  }
}

const day = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
const deletes = (r: Row) => r.what.some((w) => w !== "remind");
const keeping = ref<Row["engagement"] | null>(null);
const keepOpen = computed({ get: () => !!keeping.value, set: (v) => !v && (keeping.value = null) });
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Old engagements" description="Engagements from years ago still hold ways into your systems. Lock them away with a passphrase, and have what nobody needs deleted after a time." />

    <template v-if="data">
      <SettingsSection title="Lock away" description="One at a time, by somebody who keeps the passphrase.">
        <p class="text-sm leading-relaxed text-ink-2">Open an engagement whose report is delivered, and choose “Lock away” under its three dots. Everything secret in it becomes one encrypted file, and only the passphrase opens it again. Whoever leads it can do that, and whoever manages all engagements, if their role allows it.</p>
        <p class="text-sm text-ink-2">{{ data.locked ? `${plural(data.locked, "engagement")} ${data.locked === 1 ? "is" : "are"} locked away now.` : "None is locked away yet." }}</p>
      </SettingsSection>

      <SettingsSection title="Delete after a time" description="Off unless you turn it on. The lead and the administrators hear of it 30 days before, and 7 days before once more. A customer can have its own time, on its page.">
        <Notice v-if="me?.demo">This is off in the demo.</Notice>
        <form v-else class="flex flex-col gap-5" @submit.prevent="save">
          <Switch v-model="form.on" label="Delete parts of old engagements automatically" />
          <CleanUpFields v-if="form.on" v-model:months="form.months" v-model:what="form.what" />
          <Notice v-if="form.on && form.what.some((w) => w !== 'remind')" tone="danger">
            What is deleted can't be brought back, except from a backup that still has it. The first is deleted 30 days after you save this at the earliest.
          </Notice>
          <div class="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" size="sm" :loading="saving" :disabled="!dirty || !!wrong">Save</Button>
            <span v-if="wrong" class="text-xs text-danger">{{ wrong }}</span>
            <span v-else-if="dirty" class="text-xs text-muted">Unsaved changes</span>
          </div>
        </form>
        <div v-if="data.customers.length" class="border-t border-line pt-4">
          <h3 class="mb-2 text-xs font-medium text-ink-2">Customers with their own time</h3>
          <ul class="flex flex-col gap-1.5 text-sm">
            <li v-for="c in data.customers" :key="c.id" class="flex flex-wrap items-baseline gap-x-2">
              <NuxtLink :to="`/customers/${c.id}`" class="font-medium text-ink hover:underline">{{ c.name }}</NuxtLink>
              <span class="text-muted">{{ c.cleanUpMonths ? `${plural(c.cleanUpMonths, "month")}: ${cleanUpWords(c.cleanUpWhat).toLowerCase()}` : "Never" }}</span>
            </li>
          </ul>
        </div>
      </SettingsSection>

      <SettingsSection stacked title="Coming up" description="What is deleted next, and what is kept longer.">
        <ul v-if="data.comingUp.length" class="divide-y divide-line">
          <li v-for="r in data.comingUp" :id="r.engagement.id" :key="r.engagement.id" class="flex scroll-mt-6 flex-wrap items-start gap-x-6 gap-y-2 py-3.5 first:pt-0 last:pb-0">
            <div class="min-w-56 flex-1">
              <p class="flex flex-wrap items-baseline gap-x-2.5"><RefTag :value="r.engagement.code" muted /><NuxtLink :to="`/engagements/${r.engagement.id}`" class="text-sm font-medium text-ink [overflow-wrap:anywhere] hover:underline">{{ r.engagement.title }}</NuxtLink></p>
              <p class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                <span v-if="r.engagement.customer">{{ r.engagement.customer }}</span>
                <span>Delivered {{ day(r.engagement.deliveredAt) }}</span>
                <LockedMark v-if="r.engagement.lock" />
              </p>
              <p v-if="r.engagement.keepReason" class="mt-1.5 flex gap-1.5 text-xs text-ink-2 [overflow-wrap:anywhere]"><Icon name="calendar-clock" :size="13" class="mt-px shrink-0 text-muted" />Kept longer: {{ r.engagement.keepReason }}</p>
            </div>
            <div class="w-60 text-sm">
              <p class="text-ink">{{ cleanUpWords(r.what) }}</p>
              <p class="mt-1 text-xs text-muted">{{ deletes(r) ? (r.announced ? "On" : "From") : "From" }} {{ day(r.dueAt) }}</p>
              <p v-if="r.waits" class="mt-1 text-xs text-warning">It waits: {{ r.waits }}</p>
            </div>
            <div class="flex items-center justify-between gap-3 max-sm:w-full sm:w-52">
              <StatusMark :tone="r.announced ? 'warning' : 'neutral'" :label="r.announced ? 'Announced' : 'Not yet'" size="xs" />
              <Button v-if="!me?.demo" size="xs" variant="secondary" @click="keeping = r.engagement">Keep longer</Button>
            </div>
          </li>
        </ul>
        <EmptyState v-else compact icon="calendar-clock" title="Nothing is deleted" :description="data.cleanUpMonths ? 'No delivered engagement has reached its time.' : 'Turn it on above, or give a customer its own time.'" />
        <p v-if="data.total > data.comingUp.length" class="text-xs text-muted">These are the first {{ data.comingUp.length }} of {{ data.total }}.</p>
      </SettingsSection>
    </template>

    <EngKeepDialog v-model:open="keepOpen" :engagement="keeping" @saved="refresh()" />
  </PageBody>
</template>
