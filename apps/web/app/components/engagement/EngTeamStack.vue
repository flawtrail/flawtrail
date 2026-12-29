<script setup lang="ts">
import { MEMBER_ROLE_META, type MemberRole } from "@flawtrail/core";
import { Avatar, Icon, Tooltip } from "@flawtrail/ui";

// The people (and agents) on an engagement as overlapping faces. Agents get
// the bot mark so a glance tells who is human.
const props = withDefaults(defineProps<{ people: { id: string; name: string; kind?: string | null; role?: string | null }[]; max?: number; size?: number }>(), { max: 4, size: 22 });
const shown = computed(() => props.people.slice(0, props.max));
const extra = computed(() => props.people.length - shown.value.length);
const roleLabel = (r: string | null | undefined) => (r ? (MEMBER_ROLE_META[r as MemberRole]?.label ?? r) : "");
const summary = computed(() => props.people.map((p) => `${p.name}${p.role ? ` (${roleLabel(p.role)})` : ""}`).join(", "));
</script>

<template>
  <Tooltip :content="summary" :disabled="!people.length">
    <span class="inline-flex items-center" role="img" :aria-label="summary">
      <span v-for="p in shown" :key="p.id" class="-ml-1 first:ml-0 rounded-full ring-2 ring-panel">
        <span v-if="p.kind === 'agent'" class="grid place-items-center rounded-full bg-accent-soft text-accent" :style="{ width: `${size}px`, height: `${size}px` }">
          <Icon name="bot" :size="Math.round(size * 0.62)" />
        </span>
        <Avatar v-else :name="p.name" :size="size" />
      </span>
      <span v-if="extra > 0" class="-ml-1 grid place-items-center rounded-full bg-active text-2xs font-semibold text-ink-2 ring-2 ring-panel" :style="{ width: `${size}px`, height: `${size}px` }">+{{ extra }}</span>
    </span>
  </Tooltip>
</template>
