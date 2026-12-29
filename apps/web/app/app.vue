<script setup lang="ts">
import { Toaster } from "@flawtrail/ui";

await useBrand().load();
const { app, look } = usePageHead();

if (import.meta.server && app.value) {
  const { fontPreloads } = await import("~/utils/font-preloads");
  useHead({ link: fontPreloads(look.value.typeface) });
}
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtLoadingIndicator color="var(--sk-accent)" error-color="var(--sk-danger)" :height="2" />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <Toaster />
</template>
