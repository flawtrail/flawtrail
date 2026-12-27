<script setup lang="ts">
import { REPORT_LINK_DAYS, type ReportLinkState } from "@flawtrail/core";
import { Button, DatePicker, Dialog, Icon, Notice, Spinner, TextField } from "@flawtrail/ui";

// A delivered version by link, for somebody without an account. The address and the
// password of a new one are shown once; the list says what became of the others.
interface LinkRow {
  id: string;
  version: number;
  recipient: string;
  by: string;
  createdAt: string;
  endsAt: string;
  state: ReportLinkState;
  opened: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
}
const props = defineProps<{ engagement: EngagementDetail }>();
const version = defineModel<{ number: number; versionLabel: string } | null>("version", { default: null });
const open = computed({ get: () => !!version.value, set: (v) => !v && (version.value = null) });
const base = computed(() => `/api/engagements/${props.engagement.id}/links`);
const delivered = computed(() => ["delivered", "closed"].includes(props.engagement.status));

const links = ref<LinkRow[] | null>(null);
const longest = ref(REPORT_LINK_DAYS);
const failed = ref("");
const here = computed(() => links.value?.filter((l) => l.version === version.value?.number) ?? []);
async function load() {
  failed.value = "";
  try {
    const r = await $fetch<{ items: LinkRow[]; days: number }>(base.value);
    links.value = r.items;
    longest.value = r.days;
  } catch (e) {
    failed.value = errorMessage(e, "The links couldn't be loaded.");
  }
}

// ── A new one ──
const recipient = ref("");
const until = ref("");
const day = (ahead: number) => dayKey(new Date(Date.now() + ahead * 86_400_000));
const made = ref<{ address: string; password: string; link: LinkRow } | null>(null);
const busy = ref(false);
const error = ref("");
watch(
  version,
  async (v) => {
    if (!v) return;
    made.value = null;
    error.value = "";
    recipient.value = "";
    links.value = null;
    await load();
    until.value = day(Math.min(REPORT_LINK_DAYS, longest.value));
  },
  { immediate: true },
);
async function make() {
  const end = dayEdge(until.value ?? "", "end");
  if (busy.value || !recipient.value.trim() || !end) return;
  busy.value = true;
  error.value = "";
  try {
    const r = await api<{ link: LinkRow; origin: string | null; path: string; password: string }>(base.value, { method: "POST", body: { version: version.value!.number, recipient: recipient.value, until: end.toISOString() }, quiet: true });
    made.value = { address: (r.origin ?? window.location.origin) + r.path, password: r.password, link: r.link };
    recipient.value = "";
    await load();
  } catch (e) {
    error.value = errorMessage(e, "The link couldn't be made.");
  } finally {
    busy.value = false;
  }
}

// ── Those there are ──
const ending = ref("");
async function end(l: LinkRow) {
  ending.value = l.id;
  try {
    await api(`${base.value}/${l.id}`, { method: "DELETE" });
    if (made.value?.link.id === l.id) made.value = null;
    toast.success(`The link for ${l.recipient} has ended`);
    await load();
  } catch {
    // api() said why.
  } finally {
    ending.value = "";
  }
}
const long = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
const stateOf = (l: LinkRow): string =>
  ({
    open: `Works until ${long(l.endsAt)}`,
    ended: `Ended ${long(l.endsAt)}`,
    expired: `Ended ${long(l.endsAt)}`,
    off: "Off for the whole organisation",
    undelivered: "Doesn't work while the report is being worked on",
    orphaned: `Doesn't work: ${l.by || "whoever made it"} has no account here any more`,
  })[l.state];
/** It doesn't come back. */
const over = (l: LinkRow) => l.state === "ended" || l.state === "expired";
const useOf = (l: LinkRow) => (l.opened ? `Downloaded ${l.opened === 1 ? "once" : `${l.opened} times`}, last ${timeAgo(l.lastOpenedAt)}` : over(l) ? "Never used" : "Not used yet");
</script>

<template>
  <Dialog v-model:open="open" :title="`Share version ${version?.versionLabel || version?.number} by link`" description="For somebody without an account. They get the PDF of this version and nothing else from here." size="md">
    <div class="flex flex-col gap-5 text-sm">
      <section v-if="made" class="flex flex-col gap-3 rounded-lg border border-line p-4" aria-live="polite">
        <div>
          <h3 class="font-semibold text-ink [overflow-wrap:anywhere]">The link for {{ made.link.recipient }}</h3>
          <p class="mt-0.5 text-xs text-muted">Copy both now: you can't see them again.</p>
        </div>
        <SecretToCopy label="Address" :value="made.address" />
        <SecretToCopy label="Password for the link" :value="made.password" whole />
        <p class="flex gap-2 text-xs text-ink-2"><Icon name="info" :size="14" class="mt-px shrink-0 text-muted" />Send the password another way than the link: by phone or text message, not in the same email.</p>
        <template v-if="engagement.pdf.protected">
          <PdfPassword :engagement-id="engagement.id" />
          <p class="text-xs text-ink-2">The PDF has a password of its own. They need that one too, to open the file.</p>
        </template>
      </section>

      <Notice v-else-if="!delivered">The report is being worked on again, so its links don't work. They do again once you deliver it.</Notice>

      <form v-else id="report-link" class="flex flex-col gap-3" @submit.prevent="make">
        <TextField v-model="recipient" label="Who it is for" placeholder="e.g. Ingrid Solberg, Mossgate" help="A note for you and your colleagues. They don't see it." :maxlength="120" autofocus autocomplete="off" />
        <DatePicker v-model="until" label="Works until" :min="day(0)" :max="day(longest)" required :help="`At most ${plural(longest, 'day')} from today.`" />
        <p v-if="engagement.pdf.protected" class="flex gap-2 text-xs text-ink-2"><Icon name="lock" :size="14" class="mt-px shrink-0 text-muted" />The PDF keeps the password of this engagement. Whoever gets the link needs both.</p>
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>

      <section aria-labelledby="links-made">
        <h3 id="links-made" class="mb-1 text-xs font-medium text-muted">Links to this version</h3>
        <p v-if="failed" class="py-2 text-danger">{{ failed }}</p>
        <div v-else-if="!links" class="grid place-items-center py-4"><Spinner :size="16" /></div>
        <p v-else-if="!here.length" class="py-1 text-faint">None yet.</p>
        <ul v-else class="flex flex-col divide-y divide-line">
          <li v-for="l in here" :key="l.id" class="flex items-start gap-3 py-2.5">
            <Icon :name="l.state === 'open' ? 'link' : 'link-2-off'" :size="15" :class="['mt-0.5 shrink-0', l.state === 'open' ? 'text-accent' : 'text-faint']" />
            <div class="min-w-0 flex-1">
              <p :class="['font-medium [overflow-wrap:anywhere]', l.state === 'open' ? 'text-ink' : 'text-muted']">{{ l.recipient }}</p>
              <p class="text-xs text-muted">{{ stateOf(l) }}. {{ useOf(l) }}.</p>
              <p class="text-xs text-faint" :title="fullDate(l.createdAt)">Made {{ timeAgo(l.createdAt) }}<template v-if="l.by"> by {{ l.by }}</template></p>
            </div>
            <Button v-if="!over(l)" size="xs" variant="secondary" :loading="ending === l.id" :aria-label="`End the link for ${l.recipient} now`" @click="end(l)">End now</Button>
          </li>
        </ul>
      </section>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">Close</Button>
      <Button v-if="made" variant="secondary" icon="plus" @click="made = null">Make another</Button>
      <Button v-else-if="delivered" type="submit" form="report-link" variant="primary" icon="link" :loading="busy" :disabled="!recipient.trim() || !until">Make the link</Button>
    </template>
  </Dialog>
</template>
