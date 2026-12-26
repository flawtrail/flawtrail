<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// Above everything in a demo: that others see what is written here, and the way
// to see it as somebody else.
const { user } = useMe();
</script>

<template>
  <aside class="flex min-h-10 shrink-0 items-center gap-x-4 bg-ink px-3 text-sm text-bg sm:px-6 print:hidden" aria-label="About this demo">
    <p class="min-w-0 flex-1 truncate">
      <span class="sm:hidden">Shared demo, starts over every night</span>
      <span class="max-sm:hidden">Everyone shares this demo, and it starts over every night. <span class="max-lg:hidden">Don't write anything real in it.</span></span>
    </p>
    <p v-if="user" class="shrink-0 opacity-80 max-xl:hidden">You are {{ user.name }}, {{ user.roleName.toLowerCase() }}</p>
    <NuxtLink to="/login" class="inline-flex min-h-10 shrink-0 items-center gap-1.5 font-semibold hover:underline"><Icon name="users" :size="15" />Switch person</NuxtLink>
    <a href="https://flawtrail.com/self-host" target="_blank" rel="noopener" class="inline-flex min-h-10 shrink-0 items-center font-semibold hover:underline max-md:hidden">Run your own</a>
  </aside>
</template>
