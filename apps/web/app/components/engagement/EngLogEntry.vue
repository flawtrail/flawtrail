<script setup lang="ts">
import { secretsIn } from "@flawtrail/core";
import { Button, Icon, Menu, Notice, Tag, TextButton } from "@flawtrail/ui";

// One line of the activity log. The rest of it opens below.
const props = defineProps<{ entry: LogItem; engagementId: string; /** Only to read, such as in an answer. */ quiet?: boolean; /** The day in front of the time. */ withDay?: boolean }>();
const emit = defineEmits<{ edit: []; remove: []; end: []; clean: [] }>();

const open = ref(false);
const id = useId();
const when = computed(() => wallParts(props.entry.startedAt));
const until = computed(() => endOf(props.entry));
const day = computed(() => new Date(`${when.value.day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }));
const holds = computed(() => (open.value ? secretsIn(props.entry) : []));
/** What it was, when nobody named a tool. */
const title = computed(() => props.entry.tool || props.entry.description.split("\n")[0] || "Work");
const facts = computed(() =>
  (
    [
      ["From", props.entry.source, true],
      ["Against", props.entry.target, true],
      ["Account", props.entry.account, true],
      ["Outcome", props.entry.outcome, false],
    ] as const
  ).filter(([, v]) => v),
);
const writtenBy = computed(() => {
  const e = props.entry;
  const by = e.author && e.author.name !== e.who ? e.author.name : null;
  return [e.imported ? `Imported${by ? ` by ${by}` : ""}` : by ? `Logged by ${by}` : "", e.app ? `Logged with ${e.app}` : "", e.editedAt ? `Changed by ${e.editedBy ?? "somebody"} on ${fullDate(e.editedAt)}` : ""].filter(Boolean);
});
const actions = computed(() => [
  ...(props.entry.endedAt ? [] : [{ label: "Set end time to now", icon: "timer", onSelect: () => emit("end") }]),
  { label: "Edit", icon: "pencil-line", onSelect: () => emit("edit") },
  { label: "Delete", icon: "trash-2", danger: true, onSelect: () => emit("remove") },
]);
</script>

<template>
  <div class="group/entry">
    <div class="relative flex items-start gap-2 rounded-md px-2 py-2 hover:bg-hover">
      <button type="button" class="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 text-left text-sm after:absolute after:inset-0 after:rounded-md @2xl/page:grid @2xl/page:grid-cols-[6.5rem_9.5rem_minmax(0,1fr)]" :aria-expanded="open" :aria-controls="id" @click="open = !open">
        <span class="pt-px font-mono text-xs leading-5 tabular-nums text-muted">
          <span v-if="withDay" class="whitespace-nowrap">{{ `${day} ` }}</span><time :datetime="entry.startedAt" class="whitespace-nowrap">{{ when.time }}<template v-if="until">–</template></time><time v-if="until" :datetime="entry.endedAt!" class="inline-block whitespace-nowrap">{{ until }}</time>
        </span>
        <span class="flex min-w-0 items-start gap-1.5 text-ink-2">
          <Icon v-if="entry.author?.kind === 'agent' && entry.author.name === entry.who" name="bot" :size="14" class="mt-[3px] shrink-0 text-accent" aria-hidden="true" />
          <span class="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{{ entry.who }}</span>
          <span v-if="entry.author?.kind === 'agent' && entry.author.name === entry.who" class="sr-only">, an agent</span>
        </span>
        <span class="w-full min-w-0">
          <span class="block [overflow-wrap:anywhere]">
            <span class="font-medium text-ink">{{ title }}</span>
            <template v-if="entry.target"><span class="text-muted">{{ " on " }}</span><span class="font-mono text-xs text-ink-2">{{ entry.target }}</span></template>
          </span>
          <span v-if="entry.command && !open" class="block truncate font-mono text-xs leading-5 text-muted">{{ entry.command }}</span>
          <span v-if="entry.outcome && !open" class="block truncate text-xs leading-5 text-ink-2">{{ entry.outcome }}</span>
        </span>
      </button>
      <NuxtLink v-if="entry.finding" :to="`/engagements/${engagementId}/findings/${entry.finding.id}`" class="relative z-[1] inline-flex shrink-0 items-center gap-1 pt-0.5 text-xs text-muted hover:text-ink" :title="entry.finding.title" :aria-label="`Finding ${entry.finding.ref ?? ''} ${entry.finding.title}`">
        <Icon name="bug" :size="12" /><RefTag v-if="entry.finding.ref" :value="entry.finding.ref" /><span v-else>Finding</span>
      </NuxtLink>
      <Menu v-if="entry.canChange && !quiet" :items="actions" placement="bottom-end">
        <Button variant="ghost" size="xs" icon="ellipsis" square class="relative z-[1] -my-0.5 sm:opacity-0 focus-visible:opacity-100 group-hover/entry:opacity-100 pointer-coarse:opacity-100" aria-label="Actions for this entry" />
      </Menu>
    </div>
    <div v-if="open" :id="id" class="flex flex-col gap-3 px-2 pt-1 pb-4 @2xl/page:pl-[7.75rem]">
      <Notice v-if="holds.length">
        This may contain {{ inWords(holds) }}. Everybody in the security team can read it.
        <TextButton v-if="entry.canChange && !quiet" class="ml-1" @click="emit('clean')">Remove</TextButton>
      </Notice>
      <p v-if="entry.description" class="whitespace-pre-wrap text-sm text-ink-2 [overflow-wrap:anywhere]">{{ entry.description }}</p>
      <FindingEvidenceText v-if="entry.command" :model-value="entry.command" label="Command" />
      <dl v-if="facts.length" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <template v-for="[name, value, mono] in facts" :key="name">
          <dt class="text-muted">{{ name }}</dt>
          <dd :class="['text-ink-2 [overflow-wrap:anywhere]', mono && 'font-mono text-xs leading-5']">{{ value }}</dd>
        </template>
      </dl>
      <FindingEvidenceText v-if="entry.output" :model-value="entry.output" label="Output" fold />
      <p v-if="entry.tags.length || writtenBy.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span v-if="entry.tags.length" class="flex flex-wrap gap-1"><Tag v-for="t in entry.tags" :key="t">{{ t }}</Tag></span>
        <span v-for="w in writtenBy" :key="w">{{ w }}</span>
      </p>
      <p v-if="!entry.description && !entry.command && !facts.length && !entry.output" class="text-sm text-muted">No other details.</p>
    </div>
  </div>
</template>
