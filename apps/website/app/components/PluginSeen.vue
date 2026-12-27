<script setup lang="ts">
/** A plugin at work: a picture of the place in the app where it is, and what it does there. */
defineProps<{ id: string; name: string; text: string; alt: string; picture?: string }>();
</script>

<template>
  <div>
    <slot><AppPicture :name="picture ?? id" :alt="alt" plain /></slot>
    <div class="mt-4 flex gap-3">
      <PluginMark :id="id" :size="28" class="mt-0.5" />
      <div>
        <h3 class="site-h3"><NuxtLink :to="`/plugins/${id}`" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ name }}</NuxtLink></h3>
        <p class="mt-1 max-w-[56ch] text-body text-ink-2">{{ text }}</p>
      </div>
    </div>
  </div>
</template>
