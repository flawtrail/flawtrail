<script setup lang="ts">
import { SITE } from "#about";

// "Star us on GitHub", with how many did. It goes to the repository, where the button for it is.
const t = useTexts("frame");
</script>

<template>
  <GoTo :to="SITE.repository" size="sm" class="pr-0!">
    <BrandLogo name="simple-icons:github" size="15" aria-hidden="true" />
    <span class="max-xl:hidden">{{ t("star.long") }}</span>
    <span class="xl:hidden">{{ t("star.short") }}</span>
    <StarCount class="h-full border-l border-line px-2" />
  </GoTo>
</template>
