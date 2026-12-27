<script setup lang="ts">
import { THEME_PRESETS, parseThemeTokens } from "@flawtrail/core";
import { Button, Dialog, EmptyState, ErrorText, LoadingText, Notice, TextField, toast } from "@flawtrail/ui";

// Report themes → Browse: the themes that come with the app and those other
// organisations share, each on real pages before anyone chooses one.
const emit = defineEmits<{ start: [preset: string]; added: [] }>();
const appName = useRuntimeConfig().public.appName;

const { data, refresh } = await useFetch<ThemeMarket>("/api/themes/market");
const search = ref("");
const matches = (...text: string[]) => text.some((t) => t.toLowerCase().includes(search.value.trim().toLowerCase()));
const shared = computed(() => (data.value?.themes ?? []).filter((t) => matches(t.name, t.description, t.publisher)));
const builtin = computed(() => THEME_PRESETS.filter((p) => matches(p.name, p.description)));

const looks = new Map<string, Promise<ThemeLook>>();
/** The address is the hash of the file, so an answer is good for as long as the page is open. */
function lookOf(sha256: string): Promise<ThemeLook> {
  const known = looks.get(sha256);
  if (known) return known;
  const look = $fetch<ThemeLook>(`/api/themes/market/${sha256}` as string);
  looks.set(sha256, look);
  look.catch(() => looks.delete(sha256));
  return look;
}
const presets = new Map(THEME_PRESETS.map((p) => [p.key, presetLook(parseThemeTokens({ ...(p.tokens as object), identity: { companyName: "Fjellvakt Security" } }))]));

// ── One theme ──
type Choice = { preset: (typeof THEME_PRESETS)[number] } | { offer: ThemeOffer };
const choice = shallowRef<Choice | null>(null);
const open = computed({ get: () => !!choice.value, set: (v) => !v && (choice.value = null) });
const offer = computed(() => (choice.value && "offer" in choice.value ? choice.value.offer : null));
const preset = computed(() => (choice.value && "preset" in choice.value ? choice.value.preset : null));
const look = shallowRef<ThemeLook | null>(null);
const problem = ref("");
watch(choice, async (c) => {
  look.value = null;
  problem.value = "";
  if (!c) return;
  if ("preset" in c) return void (look.value = presets.get(c.preset.key)!);
  try {
    const l = await lookOf(c.offer.sha256);
    if (choice.value === c) look.value = l;
  } catch (e) {
    if (choice.value === c) problem.value = errorMessage(e, "This theme couldn't be fetched.");
  }
});

const busy = ref(false);
async function add() {
  busy.value = true;
  problem.value = "";
  try {
    const t = await api<{ id: string; name: string; todo: string[] }>("/api/themes/market/install", { method: "POST", body: { sha256: offer.value!.sha256 }, quiet: true });
    choice.value = null;
    toast.success(`${t.name} is ready to use`, { description: t.todo.length ? "It has your name on it. A few things are left to fill in." : "It has your organisation's name on it." });
    emit("added");
    await navigateTo(`/settings/themes/${t.id}`);
  } catch (e) {
    problem.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
function start() {
  const key = preset.value!.key;
  choice.value = null;
  emit("start", key);
}

const refreshing = ref(false);
async function lookAgain() {
  refreshing.value = true;
  try {
    await api("/api/themes/market/refresh", { method: "POST" });
    await refresh();
    if (data.value?.error) toast.error("The list couldn't be read", { description: data.value.error });
    else toast.success("The list is up to date");
  } finally {
    refreshing.value = false;
  }
}
</script>

<template>
  <section class="flex flex-col gap-8 pt-5" aria-label="Themes to use">
    <div class="flex flex-wrap items-center gap-2">
      <TextField v-model="search" icon="search" type="search" placeholder="Search themes" aria-label="Search themes" class="w-full sm:w-72" />
      <span class="flex-1" />
      <Button v-if="data?.on" size="sm" variant="ghost" icon="refresh-cw" :loading="refreshing" @click="lookAgain">Check for new themes</Button>
    </div>
    <Notice v-if="data?.error" size="md" role="status">{{ data.error }}</Notice>

    <section v-if="shared.length" aria-labelledby="shared-themes">
      <h2 id="shared-themes" class="text-md font-semibold text-ink">Shared by others</h2>
      <p class="mt-0.5 mb-3 max-w-2xl text-sm text-muted">Made for another company, with an invented one in its place. Yours is put in when you add the theme.</p>
      <ul class="grid gap-4 @xl/page:grid-cols-2 @5xl/page:grid-cols-3">
        <ThemeCard v-for="t in shared" :key="t.sha256" :name="t.name" :by="t.publisher" :description="t.description" :look="() => lookOf(t.sha256)" :installed="!!t.installed.length" @open="choice = { offer: t }"><PluginTrust :trust="t.trust" /></ThemeCard>
      </ul>
    </section>

    <section v-if="builtin.length" aria-labelledby="builtin-themes">
      <h2 id="builtin-themes" class="text-md font-semibold text-ink">Comes with {{ appName }}</h2>
      <p class="mt-0.5 mb-3 max-w-2xl text-sm text-muted">Starting points for a theme of your own.</p>
      <ul class="grid gap-4 @xl/page:grid-cols-2 @5xl/page:grid-cols-3">
        <ThemeCard v-for="p in builtin" :key="p.key" :name="p.name" by="Built in" :description="p.description" :look="() => presets.get(p.key)!" @open="choice = { preset: p }" />
      </ul>
    </section>
    <EmptyState v-if="!shared.length && !builtin.length" icon="search" title="No themes match" compact />
    <p v-if="data && !data.on" class="text-xs text-muted">Themes from other organisations are on the same list as plugins, and that is turned off here. See Settings → Plugins → Sources.</p>

    <Dialog v-model:open="open" :title="offer?.name ?? preset?.name" size="2xl" body-class="px-0 flex max-lg:flex-col lg:overflow-hidden!">
      <div class="min-w-0 flex-1 border-line bg-sunken px-4 py-5 sm:px-8 lg:h-[76dvh] lg:overflow-y-auto lg:border-t" tabindex="0" aria-label="A sample report in this theme">
        <LazyThemePages v-if="look" :look="look" class="mx-auto max-w-[540px]" />
        <LoadingText v-else-if="!problem">Fetching the theme…</LoadingText>
      </div>
      <div class="flex shrink-0 flex-col gap-4 border-line px-5 pt-1 pb-5 text-sm max-lg:order-first lg:w-80 lg:overflow-y-auto lg:border-t lg:border-l lg:pt-5">
        <p class="leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ offer?.description ?? preset?.description }}</p>
        <template v-if="offer">
          <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&>dd]:text-ink [&>dd]:[overflow-wrap:anywhere] [&>dt]:text-muted">
            <dt>Made by</dt><dd>{{ offer.publisher }}</dd>
            <dt>Trust</dt><dd><PluginTrust :trust="offer.trust" /></dd>
            <dt>Version</dt><dd>{{ offer.version }}, {{ formatDate(offer.published, { day: "numeric", month: "short", year: "numeric" }) }}</dd>
            <dt>Licence</dt><dd>{{ offer.license || "Not given" }}</dd>
            <template v-if="look?.fonts.length"><dt>Fonts</dt><dd><p v-for="f in look.fonts" :key="f.family">{{ f.family }}, {{ f.license }}</p></dd></template>
            <template v-if="look?.includes.length"><dt>Components</dt><dd>{{ listed(look.includes) }}</dd></template>
            <template v-if="offer.url"><dt>Source</dt><dd><a :href="offer.url" target="_blank" rel="noopener noreferrer nofollow" class="text-accent hover:underline">{{ shortAddress(offer.url) }}</a></dd></template>
          </dl>
          <p v-if="offer.notes" class="rounded-md bg-sunken px-3 py-2 whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ offer.notes }}</p>
          <p class="text-xs leading-relaxed text-muted">A theme only decides how pages look. It can't run code, read your findings or contact anything.</p>
          <p v-if="offer.installed.length" class="text-ink-2">You have this as <template v-for="(t, i) in offer.installed" :key="t.id"><template v-if="i">, </template><NuxtLink :to="`/settings/themes/${t.id}`" class="font-medium text-accent hover:underline">{{ t.name }}</NuxtLink></template>.</p>
        </template>
        <ErrorText v-if="problem || offer?.refused">{{ problem || offer?.refused }}</ErrorText>
        <Button v-if="offer" variant="primary" class="w-full" :loading="busy" :disabled="!look || !!offer.refused" @click="add">{{ offer.installed.length ? "Add another copy" : "Add to your themes" }}</Button>
        <Button v-else variant="primary" class="w-full" @click="start">Start from this</Button>
      </div>
    </Dialog>
  </section>
</template>
