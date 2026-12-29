<script setup lang="ts">
import { isOwnWidget, isPluginWidget, layoutCookie, sameLayout, widgetsIn, type DashboardLayout } from "@flawtrail/core";
import { Button, Icon, Notice } from "@flawtrail/ui";
import type { Component } from "vue";

// Home: a greeting with what waits for this person, and the widgets they chose,
// or the standard view of their kind of work (packages/core/src/dashboard.ts).
// They arrange it here too: HomeEditor.vue takes the place of the page meanwhile.

useHead({ title: $t("app.menu.home") });
const { me, user } = useMe();
const { brand } = useBrand();
const { public: config } = useRuntimeConfig();
const { data: home, error, refresh } = canFail(await useFetch<HomePage>("/api/home"));
// A plugin that was turned on since they opened Flawtrail.
const plugins = usePlugins();
const { fromPlugin } = useWidgets();
if (home.value?.offered.some((id) => isPluginWidget(id) && !fromPlugin(id))) await plugins.load(true);

const firstName = computed(() => user.value?.name.split(" ")[0] ?? "");
const today = computed(() => formatDate(clock().now, { weekday: "long", day: "numeric", month: "long" }));
const summary = computed(() => {
  const c = home.value?.counts;
  const parts: string[] = [];
  if (c?.inbox) parts.push($t("home.summary.inbox", { count: c.inbox }));
  if (home.value?.submissions) parts.push($t("home.summary.triage", { count: home.value.submissions }));
  if (c?.asks) parts.push($t("home.summary.asks", { count: c.asks }));
  if (c?.askedBack) parts.push($t("home.summary.askedBack", { count: c.askedBack }));
  if (c?.review) parts.push($t("home.summary.review", { count: c.review }));
  if (c?.changes) parts.push($t("home.summary.changes", { count: c.changes }));
  if (c?.retests) parts.push($t("home.summary.retests", { count: c.retests }));
  if (c?.mine) parts.push($t("home.summary.mine", { count: c.mine }), c.overdue ? $t("home.overdue", { count: c.overdue }) : $t("home.summary.noneOverdue"));
  return parts.length ? parts.map((part) => part.replace(/^(\d+) /, "$1\u00a0")).join(" · ") : $t("home.summary.nothing");
});

// ── Arranging it ──
// The code for that comes when somebody asks for it.
const Editor = shallowRef<Component | null>(null);
const opening = ref(false);
const editing = ref(false);
const editButton = useTemplateRef("editButton");
async function edit() {
  opening.value = true;
  Editor.value ??= await loadPart(async () => (await import("~/components/home/HomeEditor.vue")).default);
  opening.value = false;
  editing.value = !!Editor.value;
}
async function close() {
  editing.value = false;
  await nextTick();
  editButton.value?.$el.focus();
}

// In a demo the person is everybody's, so what a visitor arranges stays in their own browser.
const inBrowser = useCookie<DashboardLayout | null>(layoutCookie(user.value?.id ?? ""), { maxAge: 7 * 86_400, sameSite: "lax", default: () => null });
async function save(layout: DashboardLayout) {
  // Whoever goes back to the standard view also gets what it becomes later.
  const own = home.value && sameLayout(layout, home.value.standard) ? null : layout;
  if (me.value?.demo) inBrowser.value = own;
  else await api("/api/home/layout", { method: "PUT", body: { layout: own } });
}
async function done(layout: DashboardLayout, widgets: HomeData) {
  home.value = { ...home.value!, layout, widgets };
  await close();
  // One that was added a moment ago may still be on its way.
  if (widgetsIn(layout).filter(isOwnWidget).some((id) => widgets[id] === undefined)) await refresh();
}
const noted = (note: string) => (home.value = { ...home.value!, widgets: { ...home.value!.widgets, note } });
</script>

<template>
  <PageBody width="xl">
    <component :is="Editor" v-if="editing && home" :home="home" :save="save" @done="done" @cancel="close" />
    <template v-else>
      <Notice v-if="home?.security" tone="danger" icon="shield-alert" size="md" class="mb-4">
        <p class="font-semibold">{{ $t("home.security.title", { version: home.security.version }) }}</p>
        <p>{{ $t("home.security.text", { version: config.version }) }}</p>
        <p class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          <a href="https://flawtrail.com/docs/operations#update" target="_blank" rel="noopener noreferrer" class="font-semibold underline underline-offset-2">{{ $t("home.security.how") }}</a>
          <a :href="home.security.url" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">{{ $t("settings.update.whatsNew") }}</a>
        </p>
      </Notice>
      <header :class="['greeting', brand.accent && 'own-color']">
        <FjordLandscape class="view" />
        <div class="relative [overflow-wrap:anywhere]">
          <p class="flex items-center gap-2 text-sm font-medium text-ink-2 max-sm:pr-20">
            <Icon name="calendar-days" :size="15" />{{ today }}
          </p>
          <h1 class="mt-2 font-display text-[clamp(1.65rem,2.6vw,2.35rem)] font-extrabold leading-tight tracking-[-0.05em] text-ink">{{ $t(`home.greeting.${partOfDay()}`, { name: firstName }) }}</h1>
          <p v-if="!error" class="mt-2 text-balance text-[0.84375rem] leading-relaxed text-ink-2">{{ summary }}</p>
        </div>
        <Button v-if="home" ref="editButton" class="absolute top-3 right-3 max-sm:min-h-10" icon="sliders-horizontal" :loading="opening" @click="edit">{{ $t("app.common.edit") }}</Button>
      </header>
      <LoadFailed v-if="error" :title="$t('home.failed')" :again="refresh" />
      <HomeBoard v-if="home" :layout="home.layout" :data="home.widgets" @note="noted" />
    </template>
  </PageBody>
</template>

<style scoped>
.greeting {
  --sky: #eeedff;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  margin-bottom: 24px;
  padding: 29px 32px;
  border-radius: var(--sk-radius-2xl);
  background: var(--sky);
  box-shadow: inset 0 0 0 1px rgb(115 94 202 / .08);
}
.dark .greeting { --sky: #272744; }
.greeting.own-color { --sky: var(--sk-accent-soft); }
.view {
  position: absolute;
  z-index: -1;
  right: 0;
  bottom: 0;
  width: 62%;
  height: 100%;
  mask-image: linear-gradient(to right, transparent, black 46%);
}
.greeting > div { max-width: 57%; }
@media (max-width: 1220px) {
  .greeting { padding: 24px; }
  .greeting > div { max-width: 60%; }
  .view { width: 60%; mask-image: linear-gradient(to right, transparent 8%, black 56%); }
}
@media (max-width: 699px) {
  .greeting { padding: 20px 18px 100px; margin-bottom: 18px; }
  .greeting > div { max-width: none; }
  .view { width: 100%; height: 112px; mask-image: linear-gradient(transparent, black 42%); }
}
</style>
