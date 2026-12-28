<script setup lang="ts">
import { Button, Icon, Spinner } from "@flawtrail/ui";

// Under the header of an engagement: that it is on its way out, open for reading only, or
// that something in it is deleted soon. One line, whichever of these matters most.
const props = defineProps<{ engagement: EngagementDetail; overview: boolean }>();
const emit = defineEmits<{ changed: []; keepOpen: []; keepLonger: [] }>();
const e = computed(() => props.engagement);
const lock = computed(() => e.value.lock);
const busy = ref(false);
async function again() {
  busy.value = true;
  try {
    await api(`/api/engagements/${e.value.id}/lock/again`, { method: "POST" });
    emit("changed");
  } catch {
    // api() said why.
  } finally {
    busy.value = false;
  }
}

const next = computed(() => e.value.cleanUp?.next ?? null);
/** Early enough to do something about it, and not for years. */
const soon = computed(() => !!next.value && (next.value.announced || daysFrom(next.value.dueAt) <= 60));
</script>

<template>
  <div v-if="lock.state === 'locking'" class="flex items-start gap-2.5 border-b border-line bg-sunken px-4 py-2.5 text-sm text-ink-2 sm:px-6 xl:px-9" role="status">
    <Spinner class="mt-0.5 shrink-0" /><p>This engagement is being locked, so nobody can change it. This can take a few minutes, and you can close this page.<template v-if="lock.error"> The last attempt failed and will be retried: {{ lock.error }}</template></p>
  </div>
  <div v-else-if="lock.state === 'reading'" class="flex items-center gap-x-4 gap-y-2 border-b border-line bg-info-soft max-sm:flex-col max-sm:items-start px-4 py-2.5 text-sm text-ink-2 sm:px-6 xl:px-9">
    <p class="flex min-w-0 flex-1 gap-2.5"><Icon name="lock-open" :size="16" class="mt-0.5 shrink-0 text-info" /><span>Unlocked as read-only until {{ lock.readUntil ? fullDate(lock.readUntil) : "it is locked again" }}. Nobody can make changes, and it locks again automatically.</span></p>
    <div v-if="lock.canUnlock" class="flex shrink-0 gap-2 max-sm:ml-6">
      <Button size="xs" variant="ghost" @click="$emit('keepOpen')">Keep unlocked</Button>
      <Button size="xs" variant="secondary" icon="lock-keyhole" :loading="busy" @click="again">Lock now</Button>
    </div>
  </div>
  <div v-else-if="!lock.state && lock.error && overview" class="flex items-start gap-2.5 border-b border-line bg-danger-soft px-4 py-2.5 text-sm text-ink-2 sm:px-6 xl:px-9">
    <Icon name="triangle-alert" :size="16" class="mt-0.5 shrink-0 text-danger" /><p>Couldn't lock this engagement: {{ lock.error }} Nothing was deleted. The passphrase you got isn't valid.</p>
  </div>
  <div v-if="soon && (overview || lock.away)" class="flex items-center gap-x-4 gap-y-2 border-b border-line bg-warning-soft max-sm:flex-col max-sm:items-start px-4 py-2.5 text-sm text-ink-2 sm:px-6 xl:px-9">
    <p class="flex min-w-0 flex-1 gap-2.5"><Icon name="calendar-clock" :size="16" class="mt-0.5 shrink-0 text-warning" /><span>{{ cleanUpSentence(next!, e.deliveredAt) }}<template v-if="next!.waits"> On hold: {{ next!.waits }}</template></span></p>
    <Button v-if="e.cleanUp!.canKeep" size="xs" variant="secondary" class="shrink-0 max-sm:ml-6" @click="$emit('keepLonger')">Keep longer</Button>
  </div>
</template>
