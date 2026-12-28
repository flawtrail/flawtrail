<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";
import type { AgentChange } from "~/utils/finding-types";

// An agent, an app or an API key changed the text: who, when, and a way to read what changed.
// On findings, on reports in the inbox and on sections of the report.

defineProps<{ change: Pick<AgentChange, "by" | "via" | "at">; /** There was nothing before it. */ added?: boolean }>();
const emit = defineEmits<{ view: [] }>();
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-sunken px-3 py-2 text-sm text-ink-2">
    <!-- Where there is little room, the buttons go under the text instead of squeezing it. -->
    <p class="flex min-w-[min(100%,15rem)] flex-1 items-center gap-3 [overflow-wrap:anywhere]" :title="fullDate(change.at)">
      <Icon name="bot" :size="15" class="shrink-0 text-muted" />{{ added ? addedBy(change) : changedBy(change) }}
    </p>
    <span class="flex flex-wrap gap-2">
      <Button v-if="!added" size="xs" variant="secondary" icon="git-compare" @click="emit('view')">{{ $t("findings.changes.view") }}</Button>
      <slot />
    </span>
  </div>
</template>
