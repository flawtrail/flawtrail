<script setup lang="ts">
import { Icon, Tooltip } from "@flawtrail/ui";
import { NuxtLink } from "#components";

// How many TODOs are left in a text, in the lists of those who write it. It goes to the first one.
defineOptions({ inheritAttrs: false });
const props = defineProps<{ count: number; to?: string }>();
const label = computed(() => $t("findings.todos.count", { count: props.count }));
</script>

<template>
  <Tooltip :content="label">
    <component
      :is="to ? NuxtLink : 'button'"
      v-bind="$attrs"
      :to="to"
      :type="to ? undefined : 'button'"
      :aria-label="label"
      class="relative inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--sk-attention-soft)] px-1.5 text-2xs font-semibold leading-4 tabular-nums text-warning hover:underline focus-visible:outline-2 focus-visible:outline-accent before:absolute before:-inset-1 pointer-coarse:before:-inset-3"
    >
      <Icon name="list-todo" :size="10" />{{ count }}
    </component>
  </Tooltip>
</template>
