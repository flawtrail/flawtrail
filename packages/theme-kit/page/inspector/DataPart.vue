<script setup lang="ts">
import type { Inspection } from "../../src/inspection";
import ValueRow from "./ValueRow.vue";

// What was known where it was drawn. Only to read, and only a part of a long list or text.
defineProps<{ it: Inspection }>();
</script>

<template>
  <section aria-label="Data" class="flex min-w-0 flex-col gap-4 font-mono text-xs">
    <div v-if="it.data.component">
      <h3 class="mb-1 font-sans text-sm font-semibold">Given to {{ it.data.component.label }}</h3>
      <ValueRow v-for="v in it.data.component.props" :key="v.name" :value="v" />
      <p v-if="!it.data.component.props.length" class="font-sans text-sm text-muted">It has no properties.</p>
    </div>
    <div v-if="it.data.loops.length">
      <h3 class="mb-1 font-sans text-sm font-semibold">Loops around it</h3>
      <div v-for="(l, i) in it.data.loops" :key="i">
        <p class="font-sans text-muted">{{ l.n }} of {{ l.of }}</p>
        <ValueRow v-for="v in l.names" :key="v.name" :value="v" />
      </div>
    </div>
    <div v-if="it.data.values.length">
      <h3 class="mb-1 font-sans text-sm font-semibold">Read on this tag</h3>
      <ValueRow v-for="v in it.data.values" :key="v.name" :value="v" />
    </div>
    <p v-if="!it.data.component && !it.data.loops.length && !it.data.values.length" class="font-sans text-sm text-muted">This tag reads no values.</p>
  </section>
</template>
