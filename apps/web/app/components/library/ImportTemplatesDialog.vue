<script setup lang="ts">
import { NARRATIVE_FIELDS, placePictures } from "@flawtrail/core";
import { languageName } from "@flawtrail/i18n";
import { Select, TextField } from "@flawtrail/ui";
import type { FoundFinding } from "~/utils/finding-files";

// Finding templates from files into the library. All are made at once.

const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ imported: [] }>();

/** For templates that don't say. A category of their own shows which are still to be sorted. */
const UNSORTED = "Imported";
const category = ref(UNSORTED);
const { me } = useMe();
const language = ref("en");
const languages = computed(() => (me.value?.reportLanguages ?? []).map((l) => ({ value: l, label: languageName(l) })));

/** The whole library, also what is archived: the list on the page has one of them. */
const library = shallowRef<{ title: string; language: string; archived: boolean }[]>([]);
const same = (title: string) => title.trim().toLowerCase();
const byTitle = computed(() => Map.groupBy(library.value, (t) => same(t.title)));
watch(open, (o) => {
  if (!o) return;
  category.value = UNSORTED;
  language.value = "en";
});
async function ready() {
  const lists = await Promise.all(["0", "1"].map((archived) => api<{ templates: typeof library.value }>("/api/finding-templates", { query: { archived }, quiet: true })));
  library.value = lists.flatMap((l) => l.templates);
}
function known(f: FoundFinding): string {
  const there = byTitle.value.get(same(f.title))?.filter((t) => !f.language || t.language === f.language);
  if (!there?.length) return "";
  return there.every((t) => t.archived) ? "The library has an archived template with this title." : "The library already has a template with this title.";
}

async function save(list: FoundFinding[], uploaded: (f: FoundFinding, path: string, kind: "image") => string | null) {
  const { created } = await api<{ created: number }>("/api/finding-templates/import", {
    method: "POST",
    quiet: true,
    body: {
      templates: list.map((f) => {
        const { title, severity, cvssVector, cwe, owasp, references, tags } = f;
        return {
          title, severity, cvssVector, cwe, owasp, references, tags,
          category: f.category || category.value.trim() || UNSORTED,
          language: f.language ?? language.value,
          ...Object.fromEntries(NARRATIVE_FIELDS.map(({ key }) => [key, placePictures(f[key], (path) => uploaded(f, path, "image"))])),
        };
      }),
    },
  });
  emit("imported");
  toast.success(`Imported ${plural(created, "template")}`);
}
</script>

<template>
  <FindingFilesDialog v-model:open="open" into="library" :ready="ready" :known="known" :about="(f) => [f.category, f.language ? languageName(f.language) : ''].filter(Boolean)" :save="save">
    <template #options="{ disabled, findings }">
      <div v-if="findings.some((f) => !f.category || !f.language)" class="grid gap-3 sm:grid-cols-2">
        <TextField v-if="findings.some((f) => !f.category)" v-model="category" label="Category" :maxlength="60" :disabled="disabled" help="For templates that don't have one." />
        <Select v-if="findings.some((f) => !f.language)" v-model="language" label="Language" :options="languages" :disabled="disabled" help="The files don't specify a language." />
      </div>
    </template>
  </FindingFilesDialog>
</template>
