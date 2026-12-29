<script setup lang="ts">
import { Button, Dialog, EmptyState, ErrorText, LoadingText, Notice, TextField, toast } from "@flawtrail/ui";

// Report themes → Browse: the themes of Flawtrail itself and those other
// organisations share, each on real pages before anyone chooses one.
const emit = defineEmits<{ start: [preset: string]; changed: [] }>();
const appName = useRuntimeConfig().public.appName;

const { data, error, refresh } = canFail(await useFetch<ThemeMarket>("/api/themes/market"));
const search = ref("");
const matches = (...text: string[]) => text.some((t) => t.toLowerCase().includes(search.value.trim().toLowerCase()));
const found = computed(() => (data.value?.themes ?? []).filter((t) => matches(t.name, t.description, t.publisher)));
const ours = (t: ThemeOffer) => t.builtIn || t.trust === "official";
const groups = computed(() =>
  [
    { key: "shared-themes", title: "Shared by others", about: "Themes from other organisations. Your name and logo are added when you add the theme.", themes: found.value.filter((t) => !ours(t)) },
    { key: "official-themes", title: `Made by ${appName}`, about: "Add one as it is, or start your own theme from it.", themes: found.value.filter(ours) },
  ].filter((g) => g.themes.length),
);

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

// ── One theme ──
const offer = shallowRef<ThemeOffer | null>(null);
const open = computed({ get: () => !!offer.value, set: (v) => !v && (offer.value = null) });
const look = shallowRef<ThemeLook | null>(null);
const problem = ref("");
watch(offer, async (o) => {
  look.value = null;
  problem.value = "";
  if (!o) return;
  try {
    const l = await lookOf(o.sha256);
    if (offer.value === o) look.value = l;
  } catch (e) {
    if (offer.value === o) problem.value = errorMessage(e, "This theme couldn't be fetched.");
  }
});

const busy = ref(false);
async function add() {
  busy.value = true;
  problem.value = "";
  try {
    const t = await addTheme(offer.value!);
    offer.value = null;
    emit("changed");
    await navigateTo(`/settings/themes/${t.id}`);
  } catch (e) {
    problem.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
// From its card, one after the other, without leaving the page.
const adding = ref(new Set<string>());
async function onCard(t: ThemeOffer, what: () => Promise<unknown>) {
  adding.value.add(t.sha256);
  try {
    await what();
    emit("changed");
    await refresh();
  } catch (e) {
    toast.error(`${t.name} couldn't be added`, { description: errorMessage(e) });
  } finally {
    adding.value.delete(t.sha256);
  }
}
async function restore({ archived: [t] }: ThemeOffer) {
  await api(`/api/themes/${t!.id}/archive`, { method: "POST", body: { archived: false }, quiet: true });
  toast.success(`Restored ${t!.name}`);
}
function start() {
  const { id } = offer.value!;
  offer.value = null;
  emit("start", id);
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

    <section v-for="g in groups" :key="g.key" :aria-labelledby="g.key">
      <h2 :id="g.key" class="text-md font-semibold text-ink">{{ g.title }}</h2>
      <p class="mt-0.5 mb-3 max-w-2xl text-sm text-muted">{{ g.about }}</p>
      <ul class="grid gap-4 @xl/page:grid-cols-2 @5xl/page:grid-cols-3">
        <ThemeCard v-for="t in g.themes" :key="t.sha256" :name="t.name" :by="t.builtIn ? `Comes with ${appName}` : t.publisher" :description="t.description" :look="() => lookOf(t.sha256)" :installed="t.installed" :archived="!!t.archived.length" :refused="t.refused" :busy="adding.has(t.sha256)" @open="offer = t" @add="onCard(t, () => addTheme(t))" @restore="onCard(t, () => restore(t))"><PluginTrust v-if="!t.builtIn" :trust="t.trust" /></ThemeCard>
      </ul>
    </section>
    <LoadFailed v-if="error" title="Couldn't load the themes" :again="refresh" compact />
    <EmptyState v-else-if="!groups.length" icon="search" title="No themes match" compact />
    <p v-if="data && !data.on" class="text-xs text-muted">Themes from other organisations are turned off, because the plugin list is off. Turn it on under Settings → Plugins → Sources.</p>

    <Dialog v-model:open="open" :title="offer?.name" size="2xl" body-class="px-0 flex max-lg:flex-col lg:overflow-hidden!">
      <div class="min-w-0 flex-1 border-line bg-sunken px-4 py-5 sm:px-8 lg:h-[76dvh] lg:overflow-y-auto lg:border-t" tabindex="0" aria-label="Sample report with this theme">
        <LazyThemePages v-if="look" :look="look" class="mx-auto max-w-[540px]" />
        <LoadingText v-else-if="!problem">Loading the theme…</LoadingText>
      </div>
      <div class="flex shrink-0 flex-col gap-4 border-line px-5 pt-1 pb-5 text-sm max-lg:order-first lg:w-80 lg:overflow-y-auto lg:border-t lg:border-l lg:pt-5">
        <p class="leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ offer?.description }}</p>
        <template v-if="offer">
          <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&>dd]:text-ink [&>dd]:[overflow-wrap:anywhere] [&>dt]:text-muted">
            <dt>Made by</dt><dd>{{ offer.publisher }}</dd>
            <dt>Trust</dt><dd><PluginTrust :trust="offer.trust" /></dd>
            <dt>Version</dt><dd>{{ offer.version }}<template v-if="offer.published">, {{ formatDate(offer.published, { day: "numeric", month: "short", year: "numeric" }) }}</template></dd>
            <dt>Licence</dt><dd>{{ offer.license || "Not specified" }}</dd>
            <template v-if="look?.fonts.length"><dt>Fonts</dt><dd><p v-for="f in look.fonts" :key="f.family">{{ f.family }}, {{ f.license }}</p></dd></template>
            <template v-if="look?.includes.length"><dt>Components</dt><dd>{{ listed(look.includes) }}</dd></template>
            <template v-if="offer.url"><dt>Source</dt><dd><a :href="offer.url" target="_blank" rel="noopener noreferrer nofollow" class="sk-link">{{ shortAddress(offer.url) }}</a></dd></template>
          </dl>
          <PluginNews v-if="offer.notes" :notes="offer.notes" class="rounded-md bg-sunken px-3 py-2" />
          <p class="text-xs leading-relaxed text-muted">Themes only change how reports look. They can't run code, read your findings or connect to other systems.</p>
          <p v-if="offer.installed.length" class="text-ink-2">Already added as <template v-for="(t, i) in offer.installed" :key="t.id"><template v-if="i">, </template><NuxtLink :to="`/settings/themes/${t.id}`" class="font-medium sk-link">{{ t.name }}</NuxtLink></template>.</p>
        </template>
        <ErrorText v-if="problem || offer?.refused">{{ problem || offer?.refused }}</ErrorText>
        <div v-if="offer" class="flex flex-col gap-2">
          <Button v-if="!(offer.builtIn && offer.installed.length)" variant="primary" class="w-full" :loading="busy" :disabled="!look || !!offer.refused" @click="add">{{ offer.installed.length ? "Add another copy" : "Add to your themes" }}</Button>
          <Button v-if="offer.builtIn" :variant="offer.installed.length ? 'primary' : 'secondary'" class="w-full" :disabled="!!offer.refused" @click="start">Start your own from it</Button>
        </div>
      </div>
    </Dialog>
  </section>
</template>
