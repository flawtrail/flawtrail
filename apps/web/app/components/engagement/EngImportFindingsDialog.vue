<script setup lang="ts">
import { NARRATIVE_FIELDS, placePictures } from "@flawtrail/core";
import { Select } from "@flawtrail/ui";
import type { FoundFinding } from "~/utils/finding-files";

// Findings from files into this engagement, as drafts. All are made at once.

const props = defineProps<{ engagementId: string; systems: { id: string; key: string; name: string }[]; existing: { ref: string | null; title: string }[] }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ imported: [] }>();

const systemId = ref("none");
watch(open, (o) => o && (systemId.value = props.systems.length === 1 ? props.systems[0]!.id : "none"), { immediate: true });
const systemOptions = computed(() => [{ value: "none", label: "Not tied to a system" }, ...props.systems.map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))]);
const systemOf = (f: FoundFinding) => props.systems.find((s) => [s.key, s.name].some((n) => n.toLowerCase() === f.system.toLowerCase()));

const same = (title: string) => title.trim().toLowerCase();
const here = computed(() => new Map(props.existing.map((f) => [same(f.title), f.ref])));
function known(f: FoundFinding): string {
  if (!here.value.has(same(f.title))) return "";
  const ref = here.value.get(same(f.title));
  return ref ? `${ref} already has this title.` : "There is a result with this title in triage.";
}

async function save(list: FoundFinding[], uploaded: (f: FoundFinding, path: string, kind: "evidence" | "image") => string | null) {
  const { created } = await api<{ created: { id: string; number: number }[] }>(`/api/engagements/${props.engagementId}/findings/import`, {
    method: "POST",
    quiet: true,
    body: {
      findings: list.map((f) => {
        const { title, severity, cvssVector, cwe, owasp, affected, references, tags } = f;
        return {
          title, severity, cvssVector, cwe, owasp, affected, references, tags,
          ...Object.fromEntries(NARRATIVE_FIELDS.map(({ key }) => [key, placePictures(f[key], (path) => uploaded(f, path, "image"))])),
          systemId: systemOf(f)?.id ?? (systemId.value === "none" ? null : systemId.value),
          evidence: f.evidence.map(({ file, ...e }) => ({ ...e, assetId: file ? uploaded(f, file, "evidence") : null })),
          file: f.from.slice(-300),
        };
      }),
    },
  });
  emit("imported");
  // Closed in the meantime: then the message is all there is to say it.
  toast.success(created.length === 1 ? `Imported as F-${String(created[0]!.number).padStart(2, "0")}` : `Imported ${created.length} findings as drafts`);
  return () => created.length === 1 && navigateTo(`/engagements/${props.engagementId}/findings/${created[0]!.id}`);
}
</script>

<template>
  <FindingFilesDialog
    v-model:open="open"
    into="engagement"
    :engagement-id="engagementId"
    :known="known"
    :about="(f) => [systemOf(f)?.key ?? ''].filter(Boolean)"
    :warn="(f) => (f.system && !systemOf(f) ? [`“${f.system}” isn't a system of this engagement.`] : [])"
    :save="save"
  >
    <template #options="{ disabled }">
      <Select v-if="systems.length" v-model="systemId" label="System" :options="systemOptions" :disabled="disabled" help="For findings that don't name a system of this engagement themselves." />
    </template>
  </FindingFilesDialog>
</template>
