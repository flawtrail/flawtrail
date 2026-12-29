<script setup lang="ts">
const t = useTexts("accessibility");
const { at, locale } = useLanguage();
/** The end of its address is in the language too. */
const section = (name: "follow" | "checked" | "missing" | "tell") => ({ id: t(`${name}.id`), text: t(`${name}.title`) });
const SECTIONS = [section("follow"), section("checked"), section("missing"), section("tell")] as const;
const [follow, checked, missing, tell] = SECTIONS;
/** When the pages were gone through last. Whoever changes this has done it again. */
const changed = new Date("2026-12-29").toLocaleDateString(locale.value, { dateStyle: "long", timeZone: "UTC" });

usePage({ title: t("title"), description: t("description"), name: t("name") });
</script>

<template>
  <PlainPage :title="t('heading')" :sections="[...SECTIONS]">
    <p>{{ t("lead") }}</p>

    <h2 :id="follow.id">{{ follow.text }}</h2>
    <p><SiteText :text="t('follow.standard')"><template #link="{ text }"><a href="https://www.w3.org/TR/WCAG22/">{{ text }}</a></template></SiteText></p>
    <p>{{ t("follow.app") }}</p>

    <h2 :id="checked.id">{{ checked.text }}</h2>
    <ul>
      <li v-for="k in ['machine', 'hand', 'nobody'] as const" :key="k"><SiteText :text="t(`checked.${k}`)" /></li>
    </ul>

    <h2 :id="missing.id">{{ missing.text }}</h2>
    <ul>
      <li v-for="k in ['reader', 'film', 'wide'] as const" :key="k"><SiteText :text="t(`missing.${k}`)" /></li>
      <li><SiteText :text="t('missing.english')"><template #link="{ text }"><NuxtLink :to="at('/docs')">{{ text }}</NuxtLink></template></SiteText></li>
    </ul>

    <h2 :id="tell.id">{{ tell.text }}</h2>
    <p><SiteText :text="t('tell.write')"><template #mail="{ text }"><a :href="writeTo(t('subject'))">{{ text }}</a></template></SiteText></p>
    <p class="text-muted">{{ t("changed", { date: changed }) }}</p>
  </PlainPage>
</template>
