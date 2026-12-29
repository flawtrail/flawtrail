<script setup lang="ts">
import { buttonClass } from "@flawtrail/design/button";
import { RotateCcw } from "@lucide/vue";
import { SITE } from "#about";
import { NOTHING_LOST } from "#site/utils/missing";

// A page that isn't there, written up as a finding with the parts of the app. "Retest"
// does what it says: it asks for the address again.
const route = useRoute();
const t = useTexts("missing");
const { at: to, locale } = useLanguage();
/** What each new try gives. With the last one the risk is accepted. */
const STILL = ["first", "second", "third", "fourth", "fifth", "sixth"] as const;
/** As it stands in the address, so with its odd characters written as %20 and the like. */
const path = route.path.length > 90 ? `${route.path.slice(0, 90)}…` : route.path;
const request = `GET ${path} HTTP/1.1
Host: ${new URL(SITE.url || "http://localhost").host}
Accept: text/html, hope/*;q=0.9`;
const response = `HTTP/1.1 404 Not Found
Content-Type: text/regret

${t("body")}`;

const search = useSearch();
const lost = useTemplateRef("lost");
const logo = useLogoDot();
const status = ref<"open" | "accepted" | "fixed">("open");
const tries = ref<{ text: string; at: string }[]>([]);
const asking = ref(false);
let gone = 0;

async function retest() {
  if (asking.value) return;
  asking.value = true;
  lost.value?.jump();
  const [answer] = await Promise.all([fetch(route.path, { method: "HEAD", cache: "no-store" }).then((r) => r.status, () => 0), new Promise((done) => setTimeout(done, 500))]);
  asking.value = false;
  const at = new Date().toLocaleTimeString(locale.value);
  if (answer >= 200 && answer < 300) {
    status.value = "fixed";
    tries.value.push({ text: t("here"), at });
  } else if (answer !== 404) tries.value.push({ text: t("silent"), at });
  else {
    const more = ++gone - STILL.length;
    if (more > 1) tries.value.pop();
    tries.value.push({ text: more > 0 ? t("same", { count: more }) : t(`still.${STILL[gone - 1]!}`), at });
    if (more >= 0) status.value = "accepted";
  }
  logo.value = status.value === "fixed" ? "fixed" : status.value === "accepted" ? "fixing" : "found";
}
const load = () => location.reload();
onBeforeUnmount(() => (logo.value = "found"));
</script>

<template>
  <div>
    <section class="site-wide grid grid-cols-1 items-center gap-x-14 gap-y-12 pb-14 pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:pb-20 lg:pt-20">
      <div class="max-lg:order-last">
        <h1 class="site-h1">{{ t("heading") }}</h1>
        <p class="mt-6 max-w-[44ch] text-lead text-ink-2">{{ t("lead") }}</p>
        <div class="mt-8 flex flex-wrap gap-3">
          <GoTo :to="to('/')" variant="primary">{{ t("home") }}</GoTo>
          <SearchButton class="h-9 min-w-40 sm:min-w-52" />
        </div>
      </div>
      <LostDot ref="lost" :dot="logo" @press="retest" />
    </section>

    <section class="site-wide grid items-start gap-6 pb-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:pb-28" aria-labelledby="finding">
      <div class="rounded-2xl border border-line bg-panel p-5 sm:p-8">
        <p class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted"><RefTag value="F-404" />{{ SITE.name }}</p>
        <h2 id="finding" class="site-h3 mt-1.5 sm:text-[1.375rem]">{{ t("title") }}</h2>
        <p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm" lang="en"><SeverityBadge severity="info" /><CvssBadge :cvss="NOTHING_LOST" /></p>

        <div class="mt-7 flex flex-col gap-6 text-body text-ink-2">
          <div v-for="k in ['description', 'impact'] as const" :key="k"><h3 class="font-semibold text-ink">{{ t(`${k}.title`) }}</h3><p class="mt-1 max-w-[62ch]">{{ t(`${k}.text`) }}</p></div>
          <div><h3 class="font-semibold text-ink">{{ t("steps.title") }}</h3><ol class="mt-1 list-decimal pl-5 marker:text-muted"><li v-for="s in ['first', 'second', 'third'] as const" :key="s">{{ t(`steps.${s}`) }}</li></ol></div>
          <div>
            <h3 class="font-semibold text-ink">{{ t("evidence") }}</h3>
            <div class="mt-2.5 overflow-hidden rounded-lg border border-line bg-sunken font-mono text-[0.8125rem] leading-relaxed">
              <pre class="whitespace-pre-wrap px-4 py-3 [overflow-wrap:anywhere]"><HttpMessage :text="request" /></pre>
              <pre class="whitespace-pre-wrap border-t border-line px-4 py-3 [overflow-wrap:anywhere]"><HttpMessage :text="response" /></pre>
            </div>
          </div>
          <div><h3 class="font-semibold text-ink">{{ t("recommendation.title") }}</h3><p class="mt-1 max-w-[62ch]">{{ t("recommendation.text") }} <SiteText :text="t('told')"><template #link="{ text }"><a :href="`${SITE.repository}/issues/new?template=bug.yml`" class="underline underline-offset-2 hover:text-ink">{{ text }}</a></template></SiteText></p></div>
        </div>
      </div>

      <div class="rounded-2xl border border-line bg-panel p-5 sm:p-6 lg:sticky lg:top-23">
        <h2 class="flex items-center justify-between gap-3 font-semibold text-ink">{{ t("remediation") }}<Badge :tone="status === 'open' ? 'warning' : status === 'accepted' ? 'neutral' : 'success'">{{ t(`status.${status}`) }}</Badge></h2>
        <dl class="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5 text-sm">
          <template v-for="f in ['found', 'fixing', 'due', 'weakness'] as const" :key="f"><dt class="text-muted">{{ t(`facts.${f}.name`) }}</dt><dd class="text-ink">{{ t(`facts.${f}.value`) }}</dd></template>
        </dl>
        <button v-if="status === 'fixed'" type="button" :class="[buttonClass({ variant: 'primary' }), 'mt-5 w-full']" @click="load">{{ t("open") }}</button>
        <button v-else type="button" :aria-disabled="asking" :class="[buttonClass({}), 'mt-5 w-full']" @click="retest"><RotateCcw :size="15" :class="asking && 'motion-safe:animate-spin [animation-direction:reverse]'" aria-hidden="true" />{{ t(status === "accepted" ? "again" : "retest") }}</button>
        <ol aria-live="polite" :class="['flex flex-col gap-3 text-sm', tries.length && 'mt-5 border-t border-line pt-4']">
          <li v-for="(x, i) in tries" :key="i"><span class="text-ink-2">{{ x.text }}</span> <span class="whitespace-nowrap text-xs tabular-nums text-muted">{{ x.at }}</span></li>
        </ol>
      </div>
    </section>
  </div>
</template>
