<script setup lang="ts">
import { componentTitle } from "@flawtrail/core";
import { Icon } from "@flawtrail/ui";
import type { MissingInText } from "~/utils/report-components";

// The texts that use a component the report doesn't have, or wouldn't have with another
// theme. It stops nobody, and nothing in the texts changes.
defineProps<{ items: MissingInText[]; title: string; note: string; /** Each can be opened. */ links?: boolean }>();
defineEmits<{ go: [item: MissingInText] }>();

const SHOWN = 5;
const names = (item: MissingInText) => item.names.map(componentTitle).join(", ");
</script>

<template>
  <section v-if="items.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-sm text-warning" :aria-label="title">
    <Icon name="puzzle" :size="15" class="mt-0.5 shrink-0" />
    <div class="min-w-0">
      <p>{{ title }}. {{ note }}</p>
      <ul class="mt-1 flex flex-col gap-1">
        <li v-for="item in items.slice(0, SHOWN)" :key="item.id" class="[overflow-wrap:anywhere]">
          <button v-if="links" type="button" class="text-left font-medium underline underline-offset-2" @click="$emit('go', item)">{{ item.where }}</button>
          <span v-else class="font-medium">{{ item.where }}</span>
          <span class="ml-1.5 text-xs">{{ names(item) }}</span>
        </li>
        <li v-if="items.length > SHOWN" class="text-xs">{{ $t("writing.missing.more", { count: items.length - SHOWN }) }}</li>
      </ul>
    </div>
  </section>
</template>
