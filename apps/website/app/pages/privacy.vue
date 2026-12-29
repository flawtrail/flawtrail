<script setup lang="ts">
import { COMPANY } from "#about";

const t = useTexts("privacy");
const frame = useTexts("frame");
const { at, locale, own } = useLanguage();
/** The end of its address is in the language too. */
const section = (name: "who" | "website" | "contributors" | "mail" | "demo" | "hosted" | "yours" | "helpers" | "rights") => ({ id: t(`${name}.id`), text: t(`${name}.title`) });
const SECTIONS = [section("who"), section("website"), section("contributors"), section("mail"), section("demo"), section("hosted"), section("yours"), section("helpers"), section("rights")] as const;
const [who, website, contributors, mail, demo, hosted, yours, helpers, rights] = SECTIONS;
/** When what it says was changed last, in any language. */
const changed = new Date("2026-12-29").toLocaleDateString(locale.value, { dateStyle: "long", timeZone: "UTC" });
/** The data protection authority in Norway, in the languages it has. */
const DATATILSYNET = own({ en: "https://www.datatilsynet.no/en/", nb: "https://www.datatilsynet.no/" });

usePage({ title: t("title"), description: t("description"), name: t("name") });
</script>

<template>
  <PlainPage :title="t('heading')" :sections="[...SECTIONS]">
    <p>{{ t("lead") }}</p>

    <h2 :id="who.id">{{ who.text }}</h2>
    <p><SiteText :text="t('who.text', { number: COMPANY.number, address: `${COMPANY.address}, ${frame('country')}` })"><template #mail="{ text }"><a :href="writeTo(t('subject'))">{{ text }}</a></template></SiteText></p>

    <h2 :id="website.id">{{ website.text }}</h2>
    <ul>
      <li v-for="k in ['browser', 'log', 'cloudflare'] as const" :key="k"><SiteText :text="t(`website.${k}`)" /></li>
    </ul>
    <p>{{ t("website.others") }}</p>

    <h2 :id="contributors.id">{{ contributors.text }}</h2>
    <p><SiteText :text="t('contributors.shown')"><template #link="{ text }"><NuxtLink :to="at('/contributors')">{{ text }}</NuxtLink></template></SiteText></p>
    <p><SiteText :text="t('contributors.sponsors')"><template #link="{ text }"><NuxtLink :to="at('/sponsors')">{{ text }}</NuxtLink></template></SiteText></p>
    <p><SiteText :text="t('contributors.off')"><template #mail="{ text }"><a :href="writeTo(t('contributors.subject'))">{{ text }}</a></template></SiteText></p>

    <h2 :id="mail.id">{{ mail.text }}</h2>
    <p>{{ t("mail.kept") }}</p>
    <p>{{ t("mail.lists") }}</p>

    <h2 :id="demo.id">{{ demo.text }}</h2>
    <p><SiteText :text="t('demo.shared')" /></p>
    <p>{{ t("demo.cookie") }}</p>

    <h2 :id="hosted.id">{{ hosted.text }}</h2>
    <p><SiteText :text="t('hosted.decides')"><template #link="{ text }"><NuxtLink :to="at('/data-processing')">{{ text }}</NuxtLink></template></SiteText></p>
    <p>{{ t("hosted.agreement") }}</p>

    <h2 :id="yours.id">{{ yours.text }}</h2>
    <p>{{ t("yours.text") }}</p>

    <h2 :id="helpers.id">{{ helpers.text }}</h2>
    <ul>
      <li v-for="k in ['gigahost', 'cloudflare', 'google'] as const" :key="k"><SiteText :text="t(`helpers.${k}`)" /></li>
    </ul>
    <p>{{ t("helpers.abroad") }}</p>

    <h2 :id="rights.id">{{ rights.text }}</h2>
    <p><SiteText :text="t('rights.ask')"><template #mail="{ text }"><a :href="writeTo(t('subject'))">{{ text }}</a></template></SiteText></p>
    <p><SiteText :text="t('rights.complain')"><template #link="{ text }"><a :href="DATATILSYNET">{{ text }}</a></template></SiteText></p>
    <p class="text-muted">{{ t("changed", { date: changed }) }}</p>
  </PlainPage>
</template>
