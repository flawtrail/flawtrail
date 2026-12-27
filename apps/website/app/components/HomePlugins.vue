<script setup lang="ts">
// The plugins on the front page: four of them where they do their work, all of them on a
// shelf, what keeps them in check, and how one is written.
const t = useTexts("home");
const pictures = useTexts("plugins");
const groups = await usePlugins();
const names = computed(() => Object.fromEntries(groups.value.flatMap((g) => g.links.map((p) => [p.id, p.label]))));
const seen = (id: "bounty" | "attack" | "jira" | "scanners") => ({ id, name: names.value[id] ?? id, text: t(`plugins.seen.${id}`), alt: pictures(`pictures.${id}`) });
</script>

<template>
  <div>
    <section class="border-y border-line bg-panel" aria-labelledby="plugins">
      <div class="site-wide py-20 lg:py-32">
        <h2 id="plugins" class="site-h2 max-w-[20ch]">{{ t("plugins.title") }}</h2>
        <p class="mt-4 max-w-[58ch] text-lead text-ink-2">{{ t("plugins.text") }}</p>
        <!-- The wide pictures, and the narrow ones. On a phone, one after the other. -->
        <div class="mt-12 grid gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
          <div class="flex flex-col gap-12">
            <PluginSeen v-bind="seen('bounty')" picture="hunting" />
            <PluginSeen v-bind="seen('scanners')" />
          </div>
          <div class="flex flex-col gap-12 md:max-lg:grid md:max-lg:grid-cols-2 md:max-lg:items-start md:max-lg:gap-10">
            <PluginSeen v-bind="seen('attack')" />
            <PluginSeen v-bind="seen('jira')" />
          </div>
        </div>
        <div class="mt-16 border-t border-line pt-10 lg:mt-20">
          <h3 class="sr-only">{{ t("plugins.all") }}</h3>
          <PluginShelf />
          <p class="mt-9"><NuxtLink to="/plugins" class="site-link text-body">{{ t("plugins.link") }}</NuxtLink></p>
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-32" aria-labelledby="may">
      <div class="grid items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 id="may" class="site-h2">{{ t("plugins.may.title") }}</h2>
          <p class="mt-4 max-w-[46ch] text-body text-ink-2">{{ t("plugins.may.text") }}</p>
          <div v-for="p in ['shutIn', 'signed'] as const" :key="p" class="mt-6">
            <h3 class="site-h3">{{ t(`plugins.may.${p}.title`) }}</h3>
            <p class="mt-1 max-w-[48ch] text-body text-ink-2">{{ t(`plugins.may.${p}.text`) }}</p>
          </div>
          <p class="mt-6"><NuxtLink to="/docs/plugins" class="site-link text-body">{{ t("plugins.may.link") }}</NuxtLink></p>
        </div>
        <AppPicture name="permissions" :alt="pictures('pictures.permissions')" class="mx-auto w-full max-lg:max-w-lg" />
      </div>

      <div class="mt-20 lg:mt-28">
        <h2 class="site-h2">{{ t("plugins.write.title") }}</h2>
        <p class="mt-4 max-w-[62ch] text-body text-ink-2">{{ t("plugins.write.text") }}</p>
        <PluginCode class="mt-8" :label="t('plugins.write.title')" />
        <p class="mt-7 flex flex-wrap gap-x-8 gap-y-2"><NuxtLink to="/docs/plugin-development" class="site-link text-body">{{ t("plugins.write.link") }}</NuxtLink><NuxtLink to="/plugins/custom" class="site-link text-body">{{ t("plugins.write.made") }}</NuxtLink></p>
        <div class="mt-12 grid gap-x-14 gap-y-3 border-t border-line pt-8 md:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:mt-16 lg:pt-10">
          <h3 class="site-h3">{{ t("plugins.tools.title") }}</h3>
          <div>
            <p class="max-w-[62ch] text-body text-ink-2">{{ t("plugins.tools.text") }}</p>
            <p class="mt-3 flex flex-wrap gap-x-8 gap-y-2"><NuxtLink to="/features/your-own-tools" class="site-link text-body">{{ t("plugins.tools.commandLine") }}</NuxtLink><NuxtLink to="/docs/webhooks" class="site-link text-body">{{ t("plugins.tools.webhooks") }}</NuxtLink></p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
