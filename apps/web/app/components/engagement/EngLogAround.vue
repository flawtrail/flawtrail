<script setup lang="ts">
import { addressesIn, isZone, timeIn } from "@flawtrail/core";
import { Button, DatePicker, Dialog, ErrorText, Icon, Select, SuggestField, TextButton, TextField, TimeField } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// "Was this us?" Somebody saw something at 14:05 and asks. Their clock can be in
// another country, so the time zone is part of the question.
const props = defineProps<{ engagementId: string }>();
const open = defineModel<boolean>("open", { default: false });

type Around = InternalApi["/api/engagements/:id/log/around"]["get"];
const mine = myZone();
const zones = computed(() => (open.value ? allZones() : []));
const now = wallParts(new Date().toISOString());
const day = ref(now.day);
const time = ref("");
const zone = ref(mine);
const address = ref("");
const minutes = ref("15");
const MINUTES = [
  { value: "5", label: "Within 5 minutes" },
  { value: "15", label: "Within 15 minutes" },
  { value: "60", label: "Within an hour" },
  { value: "240", label: "Within 4 hours" },
];

const busy = ref(false);
const error = ref("");
const answer = ref<Around | null>(null);
/** The moment that was asked about, and the second one when the clocks showed it twice. */
const asked = ref<{ at: string; again: string | null; address: string; zone: string; time: string } | null>(null);

async function look(second?: string) {
  if (busy.value) return;
  error.value = "";
  const name = zone.value.trim();
  if (!isZone(name)) return void (error.value = "Choose a time zone from the list, such as Europe/Oslo.");
  if (!day.value || !time.value) return void (error.value = "Enter the day and time.");
  const then = timeIn(name, `${day.value}T${time.value}`);
  if (!then) return void (error.value = "That time doesn't exist, because the clocks were set forward. Check the time and time zone.");
  busy.value = true;
  const at = second ?? then.at.toISOString();
  try {
    answer.value = await api<Around>(`/api/engagements/${props.engagementId}/log/around`, { query: { at, minutes: minutes.value, address: address.value.trim() }, quiet: true });
    asked.value = { at, again: second ? null : (then.again?.toISOString() ?? null), address: address.value.trim(), zone: name, time: time.value };
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

const LOOKS = {
  yes: { icon: "circle-check", tone: "bg-accent-soft text-accent" },
  working: { icon: "clock", tone: "bg-accent-soft text-accent" },
  maybe: { icon: "circle-alert", tone: "bg-warning-soft text-warning" },
  other: { icon: "circle-alert", tone: "bg-warning-soft text-warning" },
  nothing: { icon: "circle-slash", tone: "bg-sunken text-muted" },
} as const;
const lists = computed(() => {
  const a = answer.value;
  if (!a) return [];
  const about = !!asked.value?.address;
  return [
    { title: about ? `About ${asked.value!.address}` : "Around that time", items: about ? a.matching : a.others },
    { title: "Started earlier, no end time", items: a.open },
    { title: "Other entries around that time", items: about ? a.others : [] },
    { title: "Last entry before", items: a.before ? [a.before] : [] },
    { title: "First entry after", items: a.after ? [a.after] : [] },
  ].filter((l) => l.items.length);
});
/** The same moment on the reader's own clock, when it was asked in another zone. */
const forMe = computed(() => (asked.value && asked.value.zone !== mine ? wallParts(asked.value.at) : null));
const unread = computed(() => !!address.value.trim() && !addressesIn(address.value).length);
</script>

<template>
  <Dialog v-model:open="open" title="Was this us?" description="When somebody asks about suspicious activity, check whether your team was active at that time." size="lg">
    <form class="flex flex-col gap-3" @submit.prevent="look()">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_7.5rem_1.2fr]">
        <DatePicker v-model="day" label="Day" />
        <TimeField v-model="time" label="Time" autofocus required />
        <SuggestField v-model="zone" label="Time zone" :suggestions="zones" class="max-sm:col-span-2" />
      </div>
      <div class="grid items-start gap-3 sm:grid-cols-[1fr_13rem]">
        <TextField v-model="address" label="Address (optional)" placeholder="Source or target IP address or host" autocomplete="off" :help="unread ? 'This isn\'t an address, so it is searched for as text.' : undefined" />
        <Select v-model="minutes" label="Time range" :options="MINUTES" />
      </div>
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <div class="flex justify-end"><Button type="submit" variant="primary" icon="search" :loading="busy">Search the log</Button></div>
    </form>

    <section v-if="answer && asked" class="@container/page mt-4 border-t border-line pt-4" :class="busy && 'opacity-60'" aria-label="Result">
      <div class="flex items-start gap-3" role="status">
        <span :class="['grid size-8 shrink-0 place-items-center rounded-lg', LOOKS[answer.answer.verdict].tone]"><Icon :name="LOOKS[answer.answer.verdict].icon" :size="16" /></span>
        <div class="min-w-0">
          <h3 class="text-md font-semibold text-ink">{{ answer.answer.title }}</h3>
          <p class="mt-0.5 text-sm text-ink-2">{{ answer.answer.text }}</p>
          <p v-if="forMe" class="mt-1 text-sm text-muted">{{ asked.time }} in {{ asked.zone }} is {{ forMe.time }} on {{ formatDate(`${forMe.day}T00:00:00Z`, { day: "numeric", month: "long" }) }} for you. Times below are in your time zone.</p>
          <p v-if="asked.again" class="mt-1 text-sm text-muted">The clocks were set back, so {{ asked.time }} happened twice. These results are for the first. <TextButton @click="look(asked!.again!)">Show the second</TextButton></p>
        </div>
      </div>
      <div v-for="l in lists" :key="l.title" class="mt-4">
        <h4 class="mb-1 px-2 text-xs font-medium text-muted">{{ l.title }}</h4>
        <EngLogEntry v-for="e in l.items" :key="e.id" :entry="e" :engagement-id="engagementId" quiet with-day />
      </div>
      <p v-if="answer.left" class="mt-3 px-2 text-sm text-muted">And {{ plural(answer.left, "more entry", "more entries") }}. Choose a shorter time range to see fewer.</p>
    </section>
  </Dialog>
</template>
