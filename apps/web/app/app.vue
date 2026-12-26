<script setup lang="ts">
import { lookCss } from "@flawtrail/core";
import { Toaster } from "@flawtrail/ui";

const { brand, look, title, icon, load } = useBrand();
const { me } = useMe();
await load();

// A report on its way to paper looks the same for everyone, everywhere.
const route = useRoute();
const app = computed(() => !route.path.startsWith("/print/"));
const unlessUsual = (v: string | undefined, usual: string) => (app.value && v !== usual ? v : undefined);
const display = computed(() => me.value?.display);

if (import.meta.server && app.value) {
  const { fontPreloads } = await import("~/utils/font-preloads");
  useHead({ link: fontPreloads(look.value.typeface) });
}
useHead({
  titleTemplate: (t) => (t ? `${t} · ${title.value}` : title.value),
  htmlAttrs: {
    "data-text-size": () => unlessUsual(display.value?.textSize, "standard"),
    "data-density": () => unlessUsual(display.value?.density, "comfortable"),
    "data-contrast": () => unlessUsual(display.value?.contrast, "standard"),
  },
  link: () => [{ key: "icon", rel: "icon", type: brand.value.icon ? undefined : "image/svg+xml", href: icon.value }],
  style: () => (app.value ? [{ key: "look", innerHTML: lookCss(look.value) }] : []),
  script: () => (app.value ? [{ key: "start-mode", tagPriority: "critical", innerHTML: startModeScript(look.value.colorMode) }] : []),
});
</script>

<template>
  <NuxtLoadingIndicator color="var(--sk-accent)" error-color="var(--sk-danger)" :height="2" />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <Toaster />
</template>
