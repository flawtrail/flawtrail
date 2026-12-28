<script setup lang="ts">
import { fileSize } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";
import { Button, Checkbox, Dialog, ErrorText, Field, Icon, LoadingText, Notice, Select, TextArea, TextField } from "@flawtrail/ui";

// Share a theme with other organisations: say what it is, look at the exact
// file with an invented company in it, save it, hand it in.
const theme = defineModel<{ id: string; name: string } | null>("theme", { default: null });

type Form = InternalApi["/api/themes/:id/share"]["get"];
interface Shared {
  file: string;
  name: string;
  sha256: string;
  size: number;
  changes: { label: string; to: string }[];
  mentions: { file: string; line: number; text: string }[];
  upload: string | null;
  preview: ThemeLook;
}

const open = computed({ get: () => !!theme.value, set: (v) => !v && (theme.value = null) });
const form = ref<Form | null>(null);
const details = reactive({ id: "", name: "", version: "", description: "", publisher: "", license: "MIT", source: "", fonts: {} as Record<string, string>, pictures: [] as string[] });
const result = shallowRef<Shared | null>(null);
const looked = ref(false);
const saved = ref(false);
const busy = ref(false);
const problem = ref("");

watch(theme, async (t) => {
  form.value = null;
  result.value = null;
  problem.value = "";
  if (!t) return;
  try {
    const f = await api<Form>(`/api/themes/${t.id}/share`, { quiet: true });
    if (theme.value?.id !== t.id) return;
    // Fonts and pictures that are gone since last time are no question any more.
    Object.assign(details, f.details, { fonts: Object.fromEntries(f.fonts.map((x) => [x, f.details.fonts[x] ?? ""])), pictures: f.details.pictures.filter((p) => f.pictures.some((x) => x.path === p)) });
    form.value = f;
  } catch (e) {
    problem.value = errorMessage(e);
  }
});

const next = useTemplateRef<HTMLElement>("next");
const keep = (path: string, on: boolean) => (details.pictures = on ? [...details.pictures, path] : details.pictures.filter((p) => p !== path));
async function make() {
  busy.value = true;
  problem.value = "";
  try {
    const fonts = Object.fromEntries(Object.entries(details.fonts).filter(([, license]) => license));
    result.value = await api<Shared>(`/api/themes/${theme.value!.id}/share`, { method: "POST", body: { ...details, fonts }, quiet: true });
    looked.value = !result.value.mentions.length;
    saved.value = false;
  } catch (e) {
    problem.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
function download() {
  saveFile(new Blob([result.value!.file], { type: "application/json" }), result.value!.name);
  saved.value = true;
  void nextTick(() => next.value?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
}
/** The places of one kind together: "footer.vue, line 2". */
const places = computed(() => {
  const by = new Map<string, string[]>();
  for (const m of result.value?.mentions ?? []) by.set(m.text, [...(by.get(m.text) ?? []), `${m.file}, line ${m.line}`]);
  return [...by].map(([text, where]) => ({ text, where: where.length > 3 ? `${where.slice(0, 3).join("; ")} and ${where.length - 3} more` : where.join("; ") }));
});
</script>

<template>
  <Dialog v-model:open="open" :title="result ? `Check ${details.name}` : 'Share this theme'" :description="result ? undefined : 'Makes a file other organisations can use. Your company is taken out of it, and nothing is sent anywhere.'" :size="result ? '2xl' : 'lg'" :body-class="result ? 'px-0 flex max-lg:flex-col lg:overflow-hidden!' : 'px-5 pb-5'">
    <LoadingText v-if="!form && !problem" class="py-6">Reading the theme…</LoadingText>

    <form v-else-if="form && !result" id="share-theme" class="flex flex-col gap-4" @submit.prevent="make">
      <Notice v-if="form.madeBy">This started as {{ form.madeBy.name }} by {{ form.madeBy.publisher }} ({{ form.madeBy.license }}). Keep to that licence, and name them in the description.</Notice>
      <div class="grid gap-4 sm:grid-cols-2">
        <TextField v-model="details.name" label="Name" :help="form.namedAfterUs ? 'Yours is named after your company, so give it another name here.' : undefined" required :maxlength="60" />
        <TextField v-model="details.publisher" label="Made by" placeholder="You, or your company" required :maxlength="80" />
      </div>
      <TextArea v-model="details.description" label="What it is like" :rows="2" placeholder="e.g. A quiet serif theme with a dark cover, made for long reports" :maxlength="300" />
      <div class="grid gap-4 sm:grid-cols-2">
        <TextField v-model="details.id" label="Short id" help="Stays the same for every version." required :maxlength="40" />
        <TextField v-model="details.version" label="Version" :help="form.before ? `The last file you made was ${form.before}.` : undefined" required />
      </div>
      <Select v-model="details.license" label="Licence of the theme" :options="themeLicenses" />
      <TextField v-model="details.source" label="Web page (optional)" type="url" placeholder="https://" />
      <Field v-if="form.fonts.length" label="Uploaded fonts" help="Many fonts may not be passed on. Choose the licence that allows it, or leave the font out and the theme uses a built-in one.">
        <ul class="flex flex-col gap-2">
          <li v-for="f in form.fonts" :key="f" class="flex items-center gap-3"><span class="min-w-0 flex-1 truncate text-sm text-ink">{{ f }}</span><Select :model-value="details.fonts[f] ?? ''" :options="fontLicenses" :aria-label="`Licence of ${f}`" class="w-56" @update:model-value="(v) => (details.fonts[f] = v ?? '')" /></li>
        </ul>
      </Field>
      <Field v-if="form.pictures.length" label="Pictures" help="A drawn picture takes the place of those you don't tick.">
        <ul class="flex flex-col gap-2">
          <li v-for="p in form.pictures" :key="p.path" class="flex items-center gap-3">
            <img :src="`/api/assets/${p.assetId}`" alt="" class="h-10 w-14 shrink-0 rounded-xs border border-line bg-sunken object-cover" />
            <Checkbox :model-value="details.pictures.includes(p.path)" :label="`Share ${p.label}. Everyone may use it, and it shows nothing private`" @update:model-value="(v) => keep(p.path, v)" />
          </li>
        </ul>
      </Field>
      <p v-if="form.components.length" class="text-sm text-muted">Goes along because the theme uses {{ form.components.length === 1 ? "it" : "them" }}: {{ listed(form.components) }}.</p>
    </form>

    <template v-else-if="result">
      <div class="min-w-0 flex-1 border-line bg-sunken px-4 py-5 sm:px-8 lg:h-[72dvh] lg:overflow-y-auto lg:border-t" tabindex="0" aria-label="The theme as others get it">
        <LazyThemePages :look="result.preview" class="mx-auto max-w-[540px]" />
      </div>
      <div class="flex shrink-0 flex-col gap-5 border-line px-5 pt-1 pb-5 text-sm max-lg:order-first lg:h-[72dvh] lg:w-[23rem] lg:overflow-y-auto lg:border-t lg:border-l lg:pt-5">
        <section v-if="places.length" aria-labelledby="share-check">
          <h3 id="share-check" class="flex items-center gap-2 font-semibold text-ink"><Icon name="triangle-alert" :size="15" class="text-warning" />Look at these yourself</h3>
          <p class="mt-1 text-muted">They are still in the file. If one gives your company away, go back or change the theme's code first.</p>
          <ul class="mt-2 divide-y divide-line border-y border-line">
            <li v-for="p in places" :key="p.text" class="py-2 [overflow-wrap:anywhere]"><p class="font-medium text-ink">{{ p.text }}</p><p class="text-xs text-muted">{{ p.where }}</p></li>
          </ul>
          <Checkbox v-model="looked" class="mt-3" label="Everyone may see these" />
        </section>
        <section aria-labelledby="share-changes">
          <h3 id="share-changes" class="font-semibold text-ink">Replaced</h3>
          <dl class="mt-2 flex flex-col gap-2">
            <div v-for="(c, i) in result.changes" :key="i" class="[overflow-wrap:anywhere]"><dt class="text-xs text-muted">{{ c.label }}</dt><dd class="text-ink">{{ c.to }}</dd></div>
          </dl>
          <p class="mt-3 text-xs leading-relaxed text-muted">Whoever adds the theme gets their own name and logo there. Notes inside picture files, such as where a photo was taken, are removed.</p>
        </section>
        <section v-if="saved" ref="next" role="status" aria-labelledby="share-next" class="rounded-lg bg-accent-soft px-4 py-3">
          <h3 id="share-next" class="font-semibold text-ink">Hand it in</h3>
          <p class="mt-1 leading-relaxed text-ink-2 [overflow-wrap:anywhere]">Saved. Put {{ result.name }} in the <code class="font-mono text-xs">themes</code> folder of the list, as a pull request. Someone looks at it before it is listed.</p>
          <Button v-if="result.upload" as="a" :href="result.upload" target="_blank" rel="noopener noreferrer" size="sm" variant="secondary" icon="external-link" class="mt-2">Open the folder on GitHub</Button>
        </section>
      </div>
    </template>
    <ErrorText v-if="problem" class="mt-3 px-5">{{ problem }}</ErrorText>

    <template #footer>
      <template v-if="result">
        <span class="mr-auto text-xs text-muted">{{ fileSize(result.size) }}</span>
        <Button variant="ghost" @click="result = null">Back</Button>
        <Button :variant="saved ? 'secondary' : 'primary'" icon="download" :disabled="!looked" @click="download">{{ saved ? "Save again" : "Save the file" }}</Button>
        <Button v-if="saved" variant="primary" @click="open = false">Done</Button>
      </template>
      <template v-else>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button v-if="form" variant="primary" type="submit" form="share-theme" :loading="busy">Make the file</Button>
      </template>
    </template>
  </Dialog>
</template>
