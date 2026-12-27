<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";

// The page in another language, in the bar at the top. One other is a link, more are a list,
// which opens and closes without a script.
const t = useTexts("frame");
const { language } = useLanguage();
const route = useRoute();
const others = computed(() => otherLanguages(route.path).filter((l) => l.same));
const list = useTemplateRef("list");
watch(() => route.fullPath, () => list.value?.hidePopover());
</script>

<template>
  <NuxtLink v-if="others.length === 1" :to="others[0]!.to" :lang="others[0]!.code" :hreflang="others[0]!.code" class="rounded-md px-2 py-2 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink max-lg:hidden">{{ others[0]!.name }}</NuxtLink>
  <template v-else-if="others.length">
    <button type="button" class="flex items-center gap-1 rounded-md px-2 py-2 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink max-lg:hidden" :aria-label="`${t('language')}: ${language.name}`" popovertarget="languages">{{ language.name }}<ChevronDown :size="14" aria-hidden="true" /></button>
    <div id="languages" ref="list" popover class="site-languages">
      <NuxtLink v-for="l in others" :key="l.code" :to="l.to" :lang="l.code" :hreflang="l.code" class="block rounded-md px-3 py-2 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink">{{ l.name }}</NuxtLink>
    </div>
  </template>
</template>
