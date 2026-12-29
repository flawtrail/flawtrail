<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// Above everything in a demo: that others see what is written here, when it all goes,
// and the way to see it as somebody else.
const { me, user } = useMe();
const time = computed(() => (me.value?.demo ? formatTime(me.value.demo.resets) : ""));
</script>

<template>
  <aside class="flex min-h-10 shrink-0 items-center gap-x-4 bg-ink px-3 text-sm text-bg sm:px-6 print:hidden" :aria-label="$t('app.demo.label')">
    <p class="min-w-0 flex-1 truncate">
      <span class="sm:hidden">{{ $t("app.demo.sharedShort", { time }) }}</span>
      <span class="max-sm:hidden"><TextParts text="app.demo.shared" :values="{ time }"><template #part="{ text }"><span class="max-lg:hidden">{{ text }}</span></template></TextParts></span>
    </p>
    <p v-if="user" class="shrink-0 opacity-80 max-xl:hidden">{{ $t("app.demo.youAre", { name: user.name, role: user.roleName.toLowerCase() }) }}</p>
    <NuxtLink to="/login" class="inline-flex min-h-10 shrink-0 items-center gap-1.5 font-semibold hover:underline"><Icon name="users" :size="15" />{{ $t("app.demo.switch") }}</NuxtLink>
    <a href="https://flawtrail.com/self-host" target="_blank" rel="noopener" class="inline-flex min-h-10 shrink-0 items-center font-semibold hover:underline max-md:hidden">{{ $t("app.demo.runYourOwn") }}</a>
  </aside>
</template>
