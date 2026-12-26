<script setup lang="ts">
import { Plus } from "@lucide/vue";
import type { Contributor } from "#site/utils/contributors";

// A straight piece of the trail on /contributors: the first few who helped, the free
// place after them, and the finding at the end. The words beside it say the same.
defineProps<{ people: Contributor[] }>();
const PLACES = 8;
</script>

<template>
  <div class="flex items-center gap-[3%]" aria-hidden="true">
    <div class="flex min-w-0 flex-1 gap-[1.2%] rounded-full bg-(--sk-mark) p-[1.2%]">
      <template v-for="n in PLACES" :key="n">
        <PersonFace v-if="n < PLACES && people[n - 1]" :person="people[n - 1]!" :size="56" fill lazy class="aspect-square min-w-0 flex-1 [--letters:1rem]" :title="nameOf(people[n - 1]!)" />
        <span v-else-if="n === Math.min(PLACES, people.length + 1)" class="grid aspect-square flex-1 place-items-center rounded-full bg-accent-ink text-(--sk-mark)"><Plus class="size-1/2" :stroke-width="2.5" /></span>
        <span v-else class="aspect-square flex-1 rounded-full bg-white/13 dark:bg-bg/12" />
      </template>
    </div>
    <span class="aspect-square w-[14%] shrink-0 rounded-full bg-(--sk-mark-found)" />
  </div>
</template>
