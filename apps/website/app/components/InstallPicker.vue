<script setup lang="ts">
const at = ref(0);
const way = computed(() => INSTALLS[at.value]!);
</script>

<template>
  <div>
    <LogoPick v-model="at" label="How you install it" :items="INSTALLS" />
    <div class="mt-4 min-h-[7.5rem] sm:min-h-[6rem]" aria-live="polite">
      <CommandBlock :key="way.name" :code="way.code" label="the command that installs it" />
      <p class="mt-3 text-body text-ink-2">{{ way.says }}</p>
    </div>
  </div>
</template>
