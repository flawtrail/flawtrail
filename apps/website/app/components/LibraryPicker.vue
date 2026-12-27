<script setup lang="ts">
const at = ref(0);
</script>

<template>
  <div>
    <LogoPick v-model="at" label="The language you write in" :items="LIBRARIES" />
    <!-- Both are on the page, so that changing between them fetches nothing. -->
    <div v-for="(l, i) in LIBRARIES" v-show="i === at" :key="l.name" class="mt-4">
      <CommandBlock :code="l.install" :label="`the command that adds the library for ${l.name}`" />
      <GuideCode class="mt-3" guide="/docs/command-line" :language="l.language" />
      <p class="mt-3 text-body text-ink-2">{{ l.says }} <a :href="l.to" class="site-link">All of the library for {{ l.name }}</a></p>
    </div>
  </div>
</template>
