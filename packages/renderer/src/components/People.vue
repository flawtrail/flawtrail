<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { peopleView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => peopleView(props.values));
</script>

<template>
  <div class="sk-c-people" :data-cols="view.columns">
    <div v-for="(p, i) in view.people" :key="i" class="sk-c-person">
      <span v-if="view.showInitials" class="sk-c-initials" aria-hidden="true">{{ p.initials }}</span>
      <div>
        <div class="sk-c-person-name">{{ p.name }}</div>
        <div v-if="p.role" class="sk-c-person-role">{{ p.role }}</div>
        <div v-if="p.contact" class="sk-c-person-contact">{{ p.contact }}</div>
      </div>
    </div>
    <p v-if="!view.people.length" class="sk-c-empty">{{ ctx.t("noData") }}</p>
  </div>
</template>
