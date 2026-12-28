<script setup lang="ts">
import { CLEAN_UP_MONTHS_MAX, cleanUpWords, type CleanUp } from "@flawtrail/core";
import { Button, EmptyState, Icon, Notice, StatusMark, Switch, toast } from "@flawtrail/ui";

// Deleting parts of old engagements after a time, and what is coming up. Off unless an
// administrator turns it on, and nothing goes that wasn't announced for 30 days.

useHead({ title: "Data retention" });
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
    toast.success("Settings saved", { description: form.on ? "Nothing is deleted until 30 days after the first notice." : "Nothing will be deleted, including what was already scheduled." });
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
  <AppPage title="Data retention" description="Old engagements still describe how to get into your systems. Lock them with a passphrase, or delete their data automatically after a set time.">

    <template v-if="data">
      <SettingsSection title="Lock engagements" description="Done by hand, one engagement at a time.">
        <p class="text-sm leading-relaxed text-ink-2">Open an engagement whose report is delivered and choose “Lock” in its ⋯ menu. Its findings, evidence and report are encrypted, and can only be opened with the passphrase you get. The engagement lead and people who manage all engagements can do this, if their role allows it.</p>
        <p class="text-sm text-ink-2">{{ data.locked ? `${plural(data.locked, "engagement")} ${data.locked === 1 ? "is" : "are"} locked.` : "No engagements are locked." }}</p>
      </SettingsSection>

      <SettingsSection title="Automatic deletion" description="The engagement lead and administrators are notified 30 days and 7 days before anything is deleted. You can set a different time for a customer on the customer's page.">
        <Notice v-if="me?.demo">This is off in the demo.</Notice>
        <form v-else class="flex flex-col gap-5" @submit.prevent="save">
          <Switch v-model="form.on" label="Delete data from old engagements automatically" />
          <CleanUpFields v-if="form.on" v-model:months="form.months" v-model:what="form.what" />
          <Notice v-if="form.on && form.what.some((w) => w !== 'remind')" tone="danger">
            Deleted data can only be recovered from a backup that still has it. The first deletion is at the earliest 30 days after you save this.
          </Notice>
          <div class="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" size="sm" :loading="saving" :disabled="!dirty || !!wrong">Save</Button>
            <span v-if="wrong" class="text-xs text-danger">{{ wrong }}</span>
            <span v-else-if="dirty" class="text-xs text-muted">Unsaved changes</span>
          </div>
        </form>
        <div v-if="data.customers.length" class="border-t border-line pt-4">
          <h3 class="mb-2 text-xs font-medium text-ink-2">Customers with a different time</h3>
          <ul class="flex flex-col gap-1.5 text-sm">
            <li v-for="c in data.customers" :key="c.id" class="flex flex-wrap items-baseline gap-x-2">
              <NuxtLink :to="`/settings/customers/${c.id}`" class="font-medium text-ink hover:underline">{{ c.name }}</NuxtLink>
              <span class="text-muted">{{ c.cleanUpMonths ? `${plural(c.cleanUpMonths, "month")}: ${cleanUpWords(c.cleanUpWhat).toLowerCase()}` : "Never" }}</span>
            </li>
          </ul>
        </div>
      </SettingsSection>

      <SettingsSection stacked title="Upcoming" description="What will be deleted next, and what is kept longer.">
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
              <p v-if="r.waits" class="mt-1 text-xs text-warning">On hold: {{ r.waits }}</p>
            </div>
            <div class="flex items-center justify-between gap-3 max-sm:w-full sm:w-52">
              <StatusMark :tone="r.announced ? 'warning' : 'neutral'" :label="r.announced ? 'Notice sent' : 'Notice not sent yet'" size="xs" />
              <Button v-if="!me?.demo" size="xs" variant="secondary" @click="keeping = r.engagement">Keep longer</Button>
            </div>
          </li>
        </ul>
        <EmptyState v-else compact icon="calendar-clock" title="No upcoming deletions" :description="data.cleanUpMonths ? 'No delivered engagement is old enough yet.' : 'Turn on automatic deletion above, or set a time for a customer.'" />
        <p v-if="data.total > data.comingUp.length" class="text-xs text-muted">Showing the first {{ data.comingUp.length }} of {{ data.total }}.</p>
      </SettingsSection>
    </template>

    <EngKeepDialog v-model:open="keepOpen" :engagement="keeping" @saved="refresh()" />
  </AppPage>
</template>
