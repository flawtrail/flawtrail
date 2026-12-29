<script setup lang="ts">
import { toast } from "@flawtrail/ui";

// A theme from a file. When it is here already, the file can go into the draft of that
// one instead: somebody who makes a theme in a folder does this again and again.
const emit = defineEmits<{ added: [] }>();

interface Row {
  id: string;
  name: string;
  unpublished: boolean;
  version: { number: number } | null;
  origin: { id: string } | null;
}
/** What a file says about itself. Only a shared one has an id. */
interface About {
  name: string;
  id?: string;
  version?: string;
  publisher?: string;
}
const input = ref<HTMLInputElement>();
const file = shallowRef<{ about: About; body: Record<string, unknown> } | null>(null);
const themes = shallowRef<Row[]>([]);
const chosen = ref("");
const theme = computed(() => themes.value.find((t) => t.id === chosen.value));
const open = ref(false);

async function choose(e: Event) {
  const el = e.target as HTMLInputElement;
  const [sent] = el.files ?? [];
  el.value = "";
  if (!sent) return;
  const body = await sent.text().then(JSON.parse).catch(() => null) as (Record<string, unknown> & About) | null;
  if (typeof body?.name !== "string") return void toast.error($t("themes.import.notATheme"));
  const { id, name, version, publisher } = body;
  const shared = typeof id === "string";
  // By its id when it is known where the theme came from, and otherwise by its name.
  const here = (await api<Row[]>("/api/themes")).filter((t) => (shared && t.origin ? t.origin.id === id : t.name === name));
  if (!here.length) return add(body);
  themes.value = here;
  chosen.value = here[0]!.id;
  file.value = { about: { name, ...(shared && { id, version, publisher }) }, body };
  problem.value = "";
  open.value = true;
}

const busy = ref<"add" | "update" | null>(null);
const problem = ref("");
watch(chosen, () => (problem.value = ""));
async function run(what: "add" | "update", work: () => Promise<unknown>) {
  busy.value = what;
  try {
    await work();
    open.value = false;
  } catch (e) {
    // Without the dialog, api() has said it.
    if (open.value) problem.value = errorMessage(e);
  } finally {
    busy.value = null;
  }
}

const add = (body: Record<string, unknown>) =>
  run("add", async () => {
    const t = await api<Row>("/api/themes/import", { method: "POST", body, quiet: open.value });
    if (t.version) toast.success($t("themes.import.added", { name: t.name }));
    else toast.warning($t("themes.import.addedBroken", { name: t.name }), { description: $t("themes.import.addedBrokenAbout") });
    emit("added");
  });
const update = () =>
  run("update", async () => {
    const t = theme.value!;
    const r = await api<{ same: boolean; nothingNew: boolean }>(`/api/themes/${t.id}/import`, { method: "POST", body: file.value!.body, quiet: true });
    if (r.same) return toast.info($t("themes.import.nothingNew"), { description: $t("themes.import.nothingNewAbout", { name: t.name }) });
    await navigateTo({ path: `/settings/themes/${t.id}`, query: r.nothingNew || !t.version ? {} : { compare: "1" } });
  });
</script>

<template>
  <Button variant="secondary" icon="upload" :loading="!!busy && !open" @click="input?.click()">{{ $t("themes.import.open") }}</Button>
  <input ref="input" type="file" accept=".json,application/json" class="hidden" @change="choose" />
  <Dialog v-model:open="open" :title="$t('themes.import.title', { name: file?.about.name ?? '' })" size="md">
    <div class="flex flex-col gap-3 text-sm text-ink-2 [overflow-wrap:anywhere]">
      <p>{{ file?.about.id ? $t("themes.import.about", { version: file.about.version ?? "", publisher: file.about.publisher ?? "" }) : $t("themes.import.aboutExport") }}</p>
      <Select v-if="themes.length > 1" v-model="chosen" :label="$t('themes.import.which')" :options="themes.map((t) => ({ label: t.name, value: t.id }))" />
      <p>{{ $t(file?.about.id && theme?.origin ? "themes.import.keeps" : theme?.unpublished ? "themes.import.replacesUnpublished" : "themes.import.replaces") }} {{ $t("themes.import.publishAfter") }}</p>
      <ErrorText v-if="problem">{{ problem }}</ErrorText>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="secondary" :loading="busy === 'add'" :disabled="!!busy" @click="add(file!.body)">{{ $t("themes.import.add") }}</Button>
      <Button variant="primary" class="max-w-full" :loading="busy === 'update'" :disabled="!!busy" @click="update">{{ $t("themes.import.update", { name: theme?.name ?? "" }) }}</Button>
    </template>
  </Dialog>
</template>
