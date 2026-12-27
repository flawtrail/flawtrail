<script setup lang="ts">
import { addressesIn, isZone, timeIn } from "@flawtrail/core";
import { Button, DatePicker, Dialog, ErrorText, Icon, Select, TextButton, TextField } from "@flawtrail/ui";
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
  { value: "5", label: "5 minutes around it" },
  { value: "15", label: "15 minutes around it" },
  { value: "60", label: "An hour around it" },
  { value: "240", label: "Four hours around it" },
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
  if (!day.value || !time.value) return void (error.value = "Say which day and what time it was.");
  const then = timeIn(name, `${day.value}T${time.value}`);
  if (!then) return void (error.value = "The clocks there were set forward past that time, so it never was. Check the time zone.");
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
    { title: "Started before, without an end", items: a.open },
    { title: "Something else around that time", items: about ? a.others : [] },
    { title: "The last before", items: a.before ? [a.before] : [] },
    { title: "The first after", items: a.after ? [a.after] : [] },
  ].filter((l) => l.items.length);
});
/** The same moment on the reader's own clock, when it was asked in another zone. */
const forMe = computed(() => (asked.value && asked.value.zone !== mine ? wallParts(asked.value.at) : null));
const unread = computed(() => !!address.value.trim() && !addressesIn(address.value).length);
</script>

<template>
  <Dialog v-model:open="open" title="Was this us?" description="Somebody saw something and asks. See what the team had going on around that time." size="lg">
    <form class="flex flex-col gap-3" @submit.prevent="look()">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_7.5rem_1.2fr]">
        <DatePicker v-model="day" label="Day" />
        <TextField v-model="time" label="Time" type="time" autofocus required />
        <TextField v-model="zone" label="Time zone" :suggestions="zones" class="max-sm:col-span-2" autocomplete="off" />
      </div>
      <div class="grid items-start gap-3 sm:grid-cols-[1fr_13rem]">
        <TextField v-model="address" label="Address, if they have one" placeholder="Where it came from, or what it hit" autocomplete="off" :help="unread ? 'That is no address, so it looks for the words.' : undefined" />
        <Select v-model="minutes" label="How close" :options="MINUTES" />
      </div>
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <div class="flex justify-end"><Button type="submit" variant="primary" icon="search" :loading="busy">Look in the log</Button></div>
    </form>

    <section v-if="answer && asked" class="@container/page mt-4 border-t border-line pt-4" :class="busy && 'opacity-60'" aria-label="The answer">
      <div class="flex items-start gap-3" role="status">
        <span :class="['grid size-8 shrink-0 place-items-center rounded-lg', LOOKS[answer.answer.verdict].tone]"><Icon :name="LOOKS[answer.answer.verdict].icon" :size="16" /></span>
        <div class="min-w-0">
          <h3 class="text-md font-semibold text-ink">{{ answer.answer.title }}</h3>
          <p class="mt-0.5 text-sm text-ink-2">{{ answer.answer.text }}</p>
          <p v-if="forMe" class="mt-1 text-sm text-muted">{{ asked.time }} in {{ asked.zone }} is {{ forMe.time }} on {{ formatDate(`${forMe.day}T00:00:00Z`, { day: "numeric", month: "long" }) }} for you. The times below are yours.</p>
          <p v-if="asked.again" class="mt-1 text-sm text-muted">The clocks were set back then, so {{ asked.time }} came twice. This is about the first. <TextButton @click="look(asked!.again!)">Look at the second</TextButton></p>
        </div>
      </div>
      <div v-for="l in lists" :key="l.title" class="mt-4">
        <h4 class="mb-1 px-2 text-xs font-medium text-muted">{{ l.title }}</h4>
        <EngLogEntry v-for="e in l.items" :key="e.id" :entry="e" :engagement-id="engagementId" quiet with-day />
      </div>
      <p v-if="answer.left" class="mt-3 px-2 text-sm text-muted">And {{ plural(answer.left, "more entry", "more entries") }}. Look closer to the time to see fewer.</p>
    </section>
  </Dialog>
</template>
