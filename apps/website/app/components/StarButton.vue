<script setup lang="ts">
import { SITE } from "#about";

// "Star us on GitHub", with how many did. It goes to the repository, where the button for it is.
const say = useSay();
const count = computed(() => shortNumber(STARS.stars, say(".", ",")));
const label = computed(() => say(`Star us on GitHub, ${count.value} so far`, `Gi oss en stjerne på GitHub, ${count.value} så langt`));
</script>

<template>
  <GoTo :to="SITE.repository" size="sm" class="pr-0!" :aria-label="label">
    <BrandLogo name="simple-icons:github" size="15" aria-hidden="true" />
    <span class="max-xl:hidden">{{ say("Star us on GitHub", "Gi oss en stjerne") }}</span>
    <span class="xl:hidden">{{ say("Star us", "Gi stjerne") }}</span>
    <StarCount class="h-full border-l border-line px-2" />
  </GoTo>
</template>
